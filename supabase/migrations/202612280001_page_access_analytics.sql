-- Only the detail pages need per-entity counts.
create table saketan_private.page_daily (
  viewed_on date not null,
  page_type text not null,
  views bigint not null check (views>0),
  primary key (viewed_on,page_type)
);

create or replace function public.record_footprint(p_type text,p_id uuid,p_viewer_hash text)
returns boolean
language plpgsql security definer set search_path='' as $$
declare
  v_now timestamptz := clock_timestamp();
  v_day date := (v_now at time zone 'Asia/Tokyo')::date;
begin
  if p_viewer_hash is null or p_viewer_hash !~ '^[0-9a-f]{64}$' then return false; end if;
  if p_id is null then
    if p_type is null or p_type not in (
      'map','shops','brands','breweries','shun','visits','my_ledger','history',
      'announcements','post','new_shop','new_brand','new_brewery','account','login','help','privacy'
    ) then return false; end if;
  elsif p_type='brand' then
    if not exists(select 1 from public.brands where id=p_id and is_active
      and registration_status in ('pending','approved')) then return false; end if;
  elsif p_type='shop' then
    if not exists(select 1 from public.shops where id=p_id and is_active) then return false; end if;
  elsif p_type='brewery' then
    if not exists(select 1 from public.breweries where id=p_id and is_active) then return false; end if;
  else return false;
  end if;

  delete from saketan_private.footprint_recent where expires_at<=v_now;
  insert into saketan_private.footprint_recent(entity_type,entity_id,viewer_hash,expires_at)
    values(p_type,coalesce(p_id,'00000000-0000-0000-0000-000000000000'::uuid),p_viewer_hash,v_now+interval '1 hour')
    on conflict(entity_type,entity_id,viewer_hash) do update
    set expires_at=excluded.expires_at
    where footprint_recent.expires_at<=v_now;
  if not found then return false; end if;

  if p_id is null then
    insert into saketan_private.page_daily(viewed_on,page_type,views)
      values(v_day,p_type,1)
      on conflict(viewed_on,page_type) do update set views=page_daily.views+1;
    return true;
  end if;

  insert into saketan_private.footprint_daily(entity_type,entity_id,viewed_on,views)
    values(p_type,p_id,v_day,1)
    on conflict(entity_type,entity_id,viewed_on) do update set views=footprint_daily.views+1;
  if p_type='brewery' then return true; end if;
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

create or replace function public.admin_access_analytics(p_days integer)
returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
  v_today date := (now() at time zone 'Asia/Tokyo')::date;
  v_start date;
begin
  if not public.is_admin() then
    raise exception 'administrator access required' using errcode='42501';
  end if;
  if p_days is null or p_days not in (7,30) then
    raise exception 'period must be 7 or 30 days' using errcode='22023';
  end if;
  v_start := v_today - (p_days - 1);

  return (
    with period_views as materialized (
      select entity_type, entity_id, viewed_on, views
      from saketan_private.footprint_daily
      where entity_type in ('shop','brand','brewery') and viewed_on between v_start and v_today
    ), daily_totals as (
      select viewed_on,
        sum(views) filter (where entity_type='shop') as shop_views,
        sum(views) filter (where entity_type='brand') as brand_views
      from period_views
      group by viewed_on
    ), other_totals as (
      select viewed_on, jsonb_object_agg(page_type,views) as other_views
      from (
        select viewed_on, page_type, views
        from saketan_private.page_daily
        where viewed_on between v_start and v_today
        union all
        select viewed_on, 'brewery', sum(views)
        from period_views where entity_type='brewery' group by viewed_on
      ) v group by viewed_on
    ), days as (
      select v_start + day_offset as date,
        coalesce(d.shop_views,0) as shop_views,
        coalesce(d.brand_views,0) as brand_views,
        coalesce(o.other_views,'{}'::jsonb) as other_views
      from generate_series(0,p_days-1) as dates(day_offset)
      left join daily_totals d on d.viewed_on = v_start + day_offset
      left join other_totals o on o.viewed_on = v_start + day_offset
    ), entity_totals as (
      select entity_type, entity_id, sum(views) as views
      from period_views where entity_type in ('brand','shop')
      group by entity_type, entity_id
    ), shops as (
      select s.id, s.name, concat_ws(' ',s.prefecture,s.city) as subtitle, t.views
      from entity_totals t join public.shops s on t.entity_id=s.id
      where t.entity_type='shop' and s.is_active
      order by t.views desc, s.id
      limit 10
    ), brands as (
      select b.id, b.name, w.name as subtitle, t.views
      from entity_totals t join public.brands b on t.entity_id=b.id
      left join public.breweries w on w.id=b.brewery_id and w.is_active
      where t.entity_type='brand' and b.is_active and b.registration_status in ('pending','approved')
      order by t.views desc, b.id
      limit 10
    )
    select jsonb_build_object(
      'pages_since', (select min(viewed_on) from saketan_private.page_daily),
      'daily', (select jsonb_agg(to_jsonb(days) order by date) from days),
      'shops', (select coalesce(jsonb_agg(to_jsonb(shops) order by views desc,id),'[]'::jsonb) from shops),
      'brands', (select coalesce(jsonb_agg(to_jsonb(brands) order by views desc,id),'[]'::jsonb) from brands)
    )
  );
end;
$$;

revoke execute on function public.admin_access_analytics(integer) from public,anon,authenticated;
grant execute on function public.admin_access_analytics(integer) to authenticated;
notify pgrst, 'reload schema';
