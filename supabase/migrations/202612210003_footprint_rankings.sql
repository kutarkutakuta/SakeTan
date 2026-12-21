-- Seed the recent ranking with the historical views previously imported
-- into totals. Existing daily views are subtracted to avoid double counting.
insert into saketan_private.footprint_daily(entity_type,entity_id,viewed_on,views)
select t.entity_type,t.entity_id,(now() at time zone 'Asia/Tokyo')::date,
  t.views-coalesce(d.views,0)
from saketan_private.footprint_totals t
left join (
  select entity_type,entity_id,sum(views) as views
  from saketan_private.footprint_daily group by entity_type,entity_id
) d using(entity_type,entity_id)
where t.entity_type in ('brand','shop') and t.views>coalesce(d.views,0)
on conflict(entity_type,entity_id,viewed_on) do update
set views=footprint_daily.views+excluded.views;

create or replace function public.record_footprint(p_type text,p_id uuid,p_viewer_hash text)
returns boolean
language plpgsql security definer set search_path='' as $$
declare
  v_now timestamptz := clock_timestamp();
  v_day date := (v_now at time zone 'Asia/Tokyo')::date;
begin
  if p_viewer_hash is null or p_viewer_hash !~ '^[0-9a-f]{64}$' then return false; end if;
  if p_type='brand' then
    if not exists(select 1 from public.brands where id=p_id and is_active
      and registration_status in ('pending','approved')) then return false; end if;
  elsif p_type='shop' then
    if not exists(select 1 from public.shops where id=p_id and is_active) then return false; end if;
  else return false;
  end if;

  delete from saketan_private.footprint_recent where expires_at<=v_now;
  insert into saketan_private.footprint_recent(entity_type,entity_id,viewer_hash,expires_at)
    values(p_type,p_id,p_viewer_hash,v_now+interval '1 hour')
    on conflict(entity_type,entity_id,viewer_hash) do update
    set expires_at=excluded.expires_at
    where footprint_recent.expires_at<=v_now;
  if not found then return false; end if;

  insert into saketan_private.footprint_daily(entity_type,entity_id,viewed_on,views)
    values(p_type,p_id,v_day,1)
    on conflict(entity_type,entity_id,viewed_on) do update set views=footprint_daily.views+1;
  insert into saketan_private.footprint_totals(entity_type,entity_id,views)
    values(p_type,p_id,1)
    on conflict(entity_type,entity_id) do update set views=footprint_totals.views+1;
  return true;
end;
$$;
revoke execute on function public.record_footprint(text,uuid,text) from public,anon,authenticated;
grant execute on function public.record_footprint(text,uuid,text) to service_role;

-- Rank increased recent activity by its displayed view count.
create or replace function public.footprint_rankings(p_type text)
returns table(
  ranking text, rank_number bigint, id uuid, name text, name_kana text,
  subtitle text, views bigint, recent_views bigint, previous_views bigint,
  carrying_shop_count bigint, sakenowa_rank integer, sakenowa_area_rank integer,
  sakenowa_area_name text
)
language sql stable security definer set search_path='' as $$
  with period as (
    select (now() at time zone 'Asia/Tokyo')::date as today
  ), recent as (
    select d.entity_id,
      coalesce(sum(d.views) filter(where d.viewed_on>=p.today-29),0)::bigint as recent_views,
      coalesce(sum(d.views) filter(where d.viewed_on<p.today-29),0)::bigint as previous_views
    from saketan_private.footprint_daily d cross join period p
    where d.entity_type=p_type and d.viewed_on between p.today-59 and p.today
    group by d.entity_id
  ), entities as (
    select b.id,b.name,b.name_kana,
      concat_ws('・',w.name,w.prefecture) as subtitle,
      b.sakenowa_rank,b.sakenowa_area_rank,b.sakenowa_area_name
    from public.brands b left join public.breweries w on w.id=b.brewery_id and w.is_active
    where p_type='brand' and b.is_active and b.registration_status in ('pending','approved')
    union all
    select s.id,s.name,s.name_kana,concat_ws(' ',s.prefecture,s.city),null::integer,null::integer,null::text
    from public.shops s where p_type='shop' and s.is_active
  ), scored as materialized (
    select e.*,t.views,
      coalesce(r.recent_views,0) as recent_views,
      coalesce(r.previous_views,0) as previous_views
    from saketan_private.footprint_totals t
    join entities e on e.id=t.entity_id
    left join recent r on r.entity_id=t.entity_id
    where t.entity_type=p_type
  ), ranked as (
    select 'trend'::text as ranking,
      rank() over(order by recent_views desc) as rank_number,scored.*
    from scored where recent_views>previous_views
    union all
    select 'total'::text,
      rank() over(order by views desc),scored.*
    from scored
  ), top_rows as materialized (
    (select * from ranked where ranking='trend' order by rank_number,id limit 50)
    union all
    (select * from ranked where ranking='total' order by rank_number,id limit 50)
  ), brand_counts as (
    select sb.brand_id,count(distinct sb.shop_id) as shop_count
    from public.shop_brands sb
    join public.shops s on s.id=sb.shop_id and s.is_active
    where p_type='brand' and sb.is_active and sb.status='available'
      and sb.brand_id in (select id from top_rows)
    group by sb.brand_id
  )
  select r.ranking,r.rank_number,r.id,r.name,r.name_kana,r.subtitle,r.views,
    r.recent_views,r.previous_views,
    case when p_type='brand' then coalesce(b.shop_count,0) end,
    r.sakenowa_rank,r.sakenowa_area_rank,r.sakenowa_area_name
  from top_rows r left join brand_counts b on b.brand_id=r.id
  order by r.ranking,r.rank_number,r.id;
$$;
revoke execute on function public.footprint_rankings(text) from public,anon,authenticated;
grant execute on function public.footprint_rankings(text) to anon,authenticated;
notify pgrst, 'reload schema';

