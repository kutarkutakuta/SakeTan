create function public.admin_access_analytics(p_days integer)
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
      where entity_type in ('shop','brand') and viewed_on between v_start and v_today
    ), daily_totals as (
      select viewed_on,
        sum(views) filter (where entity_type='shop') as shop_views,
        sum(views) filter (where entity_type='brand') as brand_views
      from period_views
      group by viewed_on
    ), days as (
      select v_start + day_offset as date,
        coalesce(d.shop_views,0) as shop_views,
        coalesce(d.brand_views,0) as brand_views
      from generate_series(0,p_days-1) as dates(day_offset)
      left join daily_totals d on d.viewed_on = v_start + day_offset
    ), entity_totals as (
      select entity_type, entity_id, sum(views) as views
      from period_views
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
