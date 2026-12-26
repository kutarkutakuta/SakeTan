-- The build reads this in one snapshot, including when there are >1000 shops.
-- A shop with no remaining listed rows disappears from the manifest.
create function public.shop_brand_build_manifest()
returns jsonb
language sql stable security invoker
set search_path = ''
set timezone = 'UTC'
as $$
  select coalesce(jsonb_object_agg(shop_id, fingerprint), '{}'::jsonb)
  from (
    -- Match relationFingerprint in scripts/build-relations.ts. Keep the exact
    -- PostgREST timestamp (including microseconds) and the same row order.
    select shop_id, encode(sha256(convert_to(string_agg(
      concat_ws('|', brand_id, status, coalesce(to_char(last_seen_at, 'YYYY-MM-DD'), ''),
                to_json(updated_at)::text),
      E'\n' order by id
    ), 'UTF8')), 'hex') as fingerprint
    from public.shop_brands
    where is_active and status in ('available', 'unavailable')
    group by shop_id
  ) as shops;
$$;

revoke execute on function public.shop_brand_build_manifest() from public;
grant execute on function public.shop_brand_build_manifest() to anon;
