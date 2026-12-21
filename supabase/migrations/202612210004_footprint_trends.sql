-- Preserve the latest observed view for deterministic ranking ties.
alter table saketan_private.footprint_totals
  add column last_viewed_at timestamptz;

-- Recover the latest known day and any exact timestamps still in the deduplication cache.
with daily as (
  select entity_type,entity_id,max(viewed_on)::timestamp at time zone 'Asia/Tokyo' as viewed_at
  from saketan_private.footprint_daily
  group by entity_type,entity_id
), recent as (
  select entity_type,entity_id,max(expires_at)-interval '1 hour' as viewed_at
  from saketan_private.footprint_recent
  group by entity_type,entity_id
), latest as (
  select entity_type,entity_id,max(viewed_at) as viewed_at
  from (select * from daily union all select * from recent) v
  group by entity_type,entity_id
)
update saketan_private.footprint_totals t
set last_viewed_at=l.viewed_at
from latest l
where t.entity_type=l.entity_type and t.entity_id=l.entity_id;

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
  insert into saketan_private.footprint_totals(entity_type,entity_id,views,last_viewed_at)
    values(p_type,p_id,1,v_now)
    on conflict(entity_type,entity_id) do update
    set views=footprint_totals.views+1,
        last_viewed_at=greatest(footprint_totals.last_viewed_at,excluded.last_viewed_at);
  return true;
end;
$$;
revoke execute on function public.record_footprint(text,uuid,text) from public,anon,authenticated;
grant execute on function public.record_footprint(text,uuid,text) to service_role;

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
  ), candidates as materialized (
    select e.*,t.views,t.last_viewed_at,
      coalesce(r.recent_views,0) as recent_views,
      coalesce(r.previous_views,0) as previous_views
    from saketan_private.footprint_totals t
    join entities e on e.id=t.entity_id
    left join recent r on r.entity_id=t.entity_id
    where t.entity_type=p_type
  ), shop_inventory as materialized (
    select sb.shop_id,sb.brand_id
    from candidates c
    join public.shop_brands sb on sb.shop_id=c.id and sb.is_active and sb.status='available'
    join public.brands b on b.id=sb.brand_id and b.is_active
      and b.registration_status in ('pending','approved')
    where p_type='shop'
  ), candidate_brands as (
    select c.id as brand_id from candidates c where p_type='brand'
    union
    select i.brand_id from shop_inventory i
  ), brand_counts as materialized (
    select sb.brand_id,count(distinct sb.shop_id) as shop_count
    from candidate_brands cb
    join public.shop_brands sb on sb.brand_id=cb.brand_id and sb.is_active and sb.status='available'
    join public.shops s on s.id=sb.shop_id and s.is_active
    group by sb.brand_id
  ), shop_rarity as (
    select i.shop_id,avg(1::numeric/b.shop_count) as rarity
    from shop_inventory i
    join brand_counts b on b.brand_id=i.brand_id
    group by i.shop_id
  ), scored as materialized (
    select c.*,
      case when p_type='brand' then coalesce(b.shop_count,0) end as shop_count,
      -- Smooth the growth score, then give a small bonus for known limited availability.
      (c.recent_views-c.previous_views)::numeric * c.recent_views
        / (c.recent_views::numeric+c.previous_views+5)
        * (1+0.25*coalesce(
          case when p_type='brand' then 1::numeric/nullif(b.shop_count,0)
            else s.rarity end,0)) as trend_score
    from candidates c
    left join brand_counts b on p_type='brand' and b.brand_id=c.id
    left join shop_rarity s on p_type='shop' and s.shop_id=c.id
  ), ranked as (
    select 'trend'::text as ranking,
      row_number() over(order by trend_score desc,recent_views desc,shop_count desc nulls last,last_viewed_at desc nulls last,id) as rank_number,
      scored.*
    from scored where trend_score>0
    union all
    select 'total'::text,
      row_number() over(order by views desc,shop_count desc nulls last,last_viewed_at desc nulls last,id),
      scored.*
    from scored
  )
  select r.ranking,r.rank_number,r.id,r.name,r.name_kana,r.subtitle,r.views,
    r.recent_views,r.previous_views,r.shop_count,
    r.sakenowa_rank,r.sakenowa_area_rank,r.sakenowa_area_name
  from ranked r where r.rank_number<=50
  order by r.ranking,r.rank_number;
$$;
revoke execute on function public.footprint_rankings(text) from public,anon,authenticated;
grant execute on function public.footprint_rankings(text) to anon,authenticated;
notify pgrst, 'reload schema';


