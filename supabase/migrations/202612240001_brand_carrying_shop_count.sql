-- The migration runner executes this file in one transaction.
set local lock_timeout='5s';
lock table public.shops, public.shop_brands in share row exclusive mode;

alter table public.brands
  add column carrying_shop_count integer not null default 0
  check (carrying_shop_count >= 0);

create or replace function public.audit_master() returns trigger
language plpgsql security definer set search_path='' as $$
declare previous jsonb; current_data jsonb; verb text; kind text;
begin
  if current_setting('saketan.account_transfer',true)='true' then
    return new;
  end if;
  -- A derived count is not an edit to the brand master or its SEO timestamp.
  if tg_table_name='brands' and tg_op='UPDATE' then
    if new.carrying_shop_count is distinct from old.carrying_shop_count
      and (to_jsonb(new)-'carrying_shop_count')=(to_jsonb(old)-'carrying_shop_count')
    then return new; end if;
  end if;
  new.updated_at=now();
  if auth.uid() is null then return new; end if;
  current_data=to_jsonb(new)-'carrying_shop_count';
  previous=case when tg_op='UPDATE' then to_jsonb(old)-'carrying_shop_count' else null end;
  if previous is not null
    and (previous-'updated_at')=(current_data-'updated_at')
    and coalesce(current_setting('saketan.restore',true),'')<>'true'
  then return new; end if;
  kind=case tg_table_name
    when 'breweries' then 'brewery'
    when 'brands' then 'brand'
    when 'shops' then 'shop'
    else 'shop_brand'
  end;
  verb=case
    when current_setting('saketan.restore',true)='true' then 'restore'
    when tg_op='INSERT' then 'create'
    when tg_table_name<>'shop_brands' and old.is_active and not new.is_active then 'deactivate'
    else 'update'
  end;
  insert into public.change_histories(
    entity_type,entity_id,action,before_data,after_data,changed_by,reason
  ) values(
    kind,new.id,verb,previous,current_data,auth.uid(),
    nullif(current_setting('saketan.reason',true),'')
  );
  return new;
end $$;

with counts as (
  select sb.brand_id, count(distinct sb.shop_id)::integer as shop_count
  from public.shop_brands sb
  join public.shops s on s.id=sb.shop_id and s.is_active
  where sb.is_active and sb.status='available'
  group by sb.brand_id
)
update public.brands b set carrying_shop_count=c.shop_count
from counts c where b.id=c.brand_id;

do $$
declare total bigint; mismatches bigint;
begin
  with legacy as materialized (
    select public.brand_carrying_shop_counts(array(select id from public.brands)) as counts
  )
  select count(*),count(*) filter (
    where b.carrying_shop_count<>coalesce((legacy.counts->>b.id::text)::integer,0)
  ) into total,mismatches
  from public.brands b cross join legacy;
  if mismatches<>0 then
    raise exception '取扱店舗数が旧集計と一致しません (% / %)', mismatches,total;
  end if;
  raise notice '取扱店舗数の旧集計との照合: % 銘柄、差分 %',total,mismatches;
end $$;

create function saketan_private.refresh_brand_carrying_shop_counts(p_brand_ids uuid[])
returns void language plpgsql security definer set search_path='' as $$
begin
  if coalesce(cardinality(p_brand_ids),0)=0 then return; end if;

  -- Serialize changes to the same brand. The aggregate below is a separate
  -- statement, so it can see the commit of any transaction this lock waited for.
  perform b.id from public.brands b
  where b.id=any(p_brand_ids)
  order by b.id for no key update of b;

  with counts as (
    select sb.brand_id,count(distinct sb.shop_id)::integer as shop_count
    from public.shop_brands sb
    join public.shops s on s.id=sb.shop_id and s.is_active
    where sb.brand_id=any(p_brand_ids) and sb.is_active and sb.status='available'
    group by sb.brand_id
  ), totals as (
    select id,coalesce(c.shop_count,0) as shop_count
    from unnest(p_brand_ids) as affected(id)
    left join counts c on c.brand_id=affected.id
  )
  update public.brands b set carrying_shop_count=t.shop_count
  from totals t
  where b.id=t.id and b.carrying_shop_count is distinct from t.shop_count;
end $$;

create function saketan_private.shop_brand_count_changed()
returns trigger language plpgsql security definer set search_path='' as $$
declare shop_ids uuid[]; brand_ids uuid[];
begin
  if tg_op='INSERT' then
    select array_agg(distinct shop_id),array_agg(distinct brand_id)
    into shop_ids,brand_ids from new_rows where is_active and status='available';
  elsif tg_op='DELETE' then
    select array_agg(distinct shop_id),array_agg(distinct brand_id)
    into shop_ids,brand_ids from old_rows where is_active and status='available';
  else
    with before_links as (
      select shop_id,brand_id from old_rows where is_active and status='available'
    ), after_links as (
      select shop_id,brand_id from new_rows where is_active and status='available'
    )
    select array_agg(distinct shop_id),array_agg(distinct brand_id)
    into shop_ids,brand_ids
    from before_links o full join after_links n using(shop_id,brand_id)
    where o.shop_id is null or n.shop_id is null;
  end if;
  if coalesce(cardinality(shop_ids),0)=0 then return null; end if;
  -- Serialize link changes with deactivation/reactivation of the same shops.
  perform s.id from public.shops s where s.id=any(shop_ids)
    order by s.id for no key update of s;
  perform saketan_private.refresh_brand_carrying_shop_counts(brand_ids);
  return null;
end $$;

create trigger brand_count_on_shop_brand_insert
after insert on public.shop_brands referencing new table as new_rows
for each statement execute function saketan_private.shop_brand_count_changed();
create trigger brand_count_on_shop_brand_delete
after delete on public.shop_brands referencing old table as old_rows
for each statement execute function saketan_private.shop_brand_count_changed();
create trigger brand_count_on_shop_brand_update
after update on public.shop_brands referencing old table as old_rows new table as new_rows
for each statement execute function saketan_private.shop_brand_count_changed();

create function saketan_private.shop_active_brand_count_changed()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  perform saketan_private.refresh_brand_carrying_shop_counts(array(
    select distinct sb.brand_id
    from new_rows n join old_rows o using(id)
    join public.shop_brands sb on sb.shop_id=n.id
    where n.is_active is distinct from o.is_active
      and sb.is_active and sb.status='available'
  ));
  return null;
end $$;

create trigger brand_count_on_shop_update
after update on public.shops referencing old table as old_rows new table as new_rows
for each statement execute function saketan_private.shop_active_brand_count_changed();

revoke execute on function saketan_private.refresh_brand_carrying_shop_counts(uuid[]),
  saketan_private.shop_brand_count_changed(),saketan_private.shop_active_brand_count_changed()
from public,anon,authenticated;

-- For unranked breweries the directory needs distinct shops across their
-- brands. Summing the per-brand column would count some shops more than once.
create function public.unranked_brewery_shop_count(p_brewery public.breweries)
returns integer language sql stable security invoker set search_path='' as $$
  select case when exists (
    select 1 from public.brands b
    where b.brewery_id=p_brewery.id and b.is_active
      and b.registration_status in ('pending','approved')
      and (b.sakenowa_rank is not null or b.sakenowa_area_rank<=5)
  ) then 0 else (
    select count(distinct sb.shop_id)::integer
    from public.brands b
    join public.shop_brands sb on sb.brand_id=b.id and sb.is_active and sb.status='available'
    join public.shops s on s.id=sb.shop_id and s.is_active
    where b.brewery_id=p_brewery.id and b.is_active
      and b.registration_status in ('pending','approved')
  ) end;
$$;
revoke execute on function public.unranked_brewery_shop_count(public.breweries) from public;
grant execute on function public.unranked_brewery_shop_count(public.breweries) to anon,authenticated;

create or replace function public.shop_brand_previews(p_shop_ids uuid[],p_limit integer default 10)
returns table(
  shop_id uuid,total bigint,brand_id uuid,brand_name text,brand_name_kana text,
  brewery_id uuid,sakenowa_rank integer,sakenowa_score double precision,
  sakenowa_rank_year_month text,registration_status text,
  sakenowa_area_rank integer,sakenowa_area_score double precision,
  sakenowa_area_id integer,sakenowa_area_name text
)
language sql stable security invoker set search_path='' as $$
  with candidates as (
    select sb.shop_id,b.id as brand_id,b.name as brand_name,b.name_kana as brand_name_kana,
      b.brewery_id,b.sakenowa_rank,b.sakenowa_score,b.sakenowa_rank_year_month,
      b.registration_status,b.sakenowa_area_rank,b.sakenowa_area_score,
      b.sakenowa_area_id,b.sakenowa_area_name,b.carrying_shop_count,
      case when b.sakenowa_rank is not null then 0
        when b.sakenowa_area_rank between 1 and 5 then 1 else 2 end as rank_group,
      case when b.sakenowa_rank is null and b.sakenowa_area_rank between 1 and 5 then b.sakenowa_area_rank end as regional_rank
    from public.shop_brands sb
    join public.brands b on b.id=sb.brand_id and b.is_active
    where sb.shop_id=any(p_shop_ids) and sb.is_active
      and b.registration_status in ('pending','approved')
      and (b.registration_status='pending' or exists(
        select 1 from public.breweries w where w.id=b.brewery_id and w.is_active
      ))
  ), ranked as (
    select c.*,count(*) over(partition by c.shop_id) as total,
      row_number() over(partition by c.shop_id order by
        c.rank_group,c.sakenowa_rank asc nulls last,c.regional_rank asc nulls last,
        c.carrying_shop_count desc,
        case when c.rank_group=0 then c.sakenowa_area_rank end asc nulls last,
        public.shop_brand_sort_key(c.brand_name,c.brand_name_kana) collate "C",c.brand_id
      ) as position
    from candidates c
  )
  select r.shop_id,r.total,r.brand_id,r.brand_name,r.brand_name_kana,r.brewery_id,
    r.sakenowa_rank,r.sakenowa_score,r.sakenowa_rank_year_month,r.registration_status,
    r.sakenowa_area_rank,r.sakenowa_area_score,r.sakenowa_area_id,r.sakenowa_area_name
  from ranked r where r.position<=least(greatest(p_limit,1),20)
  order by r.shop_id,r.position;
$$;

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
      b.sakenowa_rank,b.sakenowa_area_rank,b.sakenowa_area_name,
      b.carrying_shop_count::bigint as shop_count
    from public.brands b left join public.breweries w on w.id=b.brewery_id and w.is_active
    where p_type='brand' and b.is_active and b.registration_status in ('pending','approved')
    union all
    select s.id,s.name,s.name_kana,concat_ws(' ',s.prefecture,s.city),
      null::integer,null::integer,null::text,null::bigint
    from public.shops s where p_type='shop' and s.is_active
  ), candidates as materialized (
    select e.*,t.views,t.last_viewed_at,
      coalesce(r.recent_views,0) as recent_views,
      coalesce(r.previous_views,0) as previous_views
    from saketan_private.footprint_totals t
    join entities e on e.id=t.entity_id
    left join recent r on r.entity_id=t.entity_id
    where t.entity_type=p_type
  ), shop_rarity as (
    select sb.shop_id,avg(1::numeric/nullif(b.carrying_shop_count,0)) as rarity
    from candidates c
    join public.shop_brands sb on sb.shop_id=c.id and sb.is_active and sb.status='available'
    join public.brands b on b.id=sb.brand_id and b.is_active
      and b.registration_status in ('pending','approved')
    where p_type='shop'
    group by sb.shop_id
  ), scored as materialized (
    select c.*,
      (c.recent_views-c.previous_views)::numeric * c.recent_views
        / (c.recent_views::numeric+c.previous_views+5)
        * (1+0.25*coalesce(
          case when p_type='brand' then 1::numeric/nullif(c.shop_count,0)
            else s.rarity end,0)) as trend_score
    from candidates c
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
notify pgrst, 'reload schema';
