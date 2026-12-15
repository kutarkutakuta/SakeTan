create function public.directory_ranking_shop_counts(p_type text)
returns jsonb
language sql stable security invoker set search_path='' as $$
  with ranked_brewery_brands as (
    select b.id,b.brewery_id
    from public.brands b
    join public.breweries r on r.id=b.brewery_id and r.is_active
    where p_type='brewery' and b.is_active
      and b.registration_status in ('pending','approved')
      and (b.sakenowa_rank is not null or b.sakenowa_area_rank<=5)
  ), unranked_brewery_counts as (
    select b.brewery_id,count(distinct sb.shop_id) as shop_count
    from public.brands b
    join public.breweries r on r.id=b.brewery_id and r.is_active
    join public.shop_brands sb on sb.brand_id=b.id and sb.is_active and sb.status='available'
    join public.shops s on s.id=sb.shop_id and s.is_active
    where p_type='brewery' and b.is_active
      and b.registration_status in ('pending','approved')
      and not exists (select 1 from ranked_brewery_brands rb where rb.brewery_id=b.brewery_id)
    group by b.brewery_id
  )
  select jsonb_build_object(
    'brand_counts',public.brand_carrying_shop_counts(array(
      select id from ranked_brewery_brands
      union all
      select id from public.brands
      where p_type='brand' and is_active and registration_status in ('pending','approved')
    )),
    'brewery_counts',coalesce((
      select jsonb_object_agg(brewery_id,shop_count) from unranked_brewery_counts
    ),'{}'::jsonb)
  );
$$;

revoke execute on function public.directory_ranking_shop_counts(text) from public,anon,authenticated;
grant execute on function public.directory_ranking_shop_counts(text) to anon,authenticated;
notify pgrst, 'reload schema';
