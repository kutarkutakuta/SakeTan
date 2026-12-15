create function public.brand_carrying_shop_counts(p_brand_ids uuid[])
returns jsonb
language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_object_agg(counts.brand_id,counts.shop_count),'{}'::jsonb)
  from (
    select sb.brand_id,count(distinct sb.shop_id) as shop_count
    from public.shop_brands sb
    join public.shops s on s.id=sb.shop_id and s.is_active
    where sb.brand_id=any(p_brand_ids) and sb.is_active and sb.status='available'
    group by sb.brand_id
  ) counts;
$$;

revoke execute on function public.brand_carrying_shop_counts(uuid[]) from public,anon,authenticated;
grant execute on function public.brand_carrying_shop_counts(uuid[]) to anon,authenticated;
notify pgrst, 'reload schema';
