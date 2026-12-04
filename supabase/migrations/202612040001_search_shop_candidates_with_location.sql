create or replace function public.search_shop_candidates(
  p_query text,
  p_latitude double precision default null,
  p_longitude double precision default null,
  p_limit integer default 11,
  p_offset integer default 0
) returns setof public.shops
language sql stable security invoker set search_path='' as $$
with input as (
  select regexp_split_to_array(
    public.normalize_kana_search(p_query),
    '[[:space:]　]+'
  ) as terms
)
select s.*
from public.shops s
cross join input
where s.is_active
  and nullif(trim(s.name_kana),'') is not null
  and s.latitude is not null
  and s.longitude is not null
  and not exists (
    select 1
    from unnest(input.terms) as terms(term)
    where term <> ''
      and position(term in public.normalize_kana_search(s.name)) = 0
      and position(term in public.normalize_kana_search(s.name_kana)) = 0
      and position(term in public.normalize_kana_search(s.prefecture)) = 0
      and position(term in public.normalize_kana_search(s.city)) = 0
  )
order by
  case
    when p_latitude is not null and p_longitude is not null then
      sin(radians(p_latitude))*sin(radians(s.latitude))
      + cos(radians(p_latitude))*cos(radians(s.latitude))
        * cos(radians(s.longitude-p_longitude))
  end desc nulls last,
  s.name,
  s.id
limit least(greatest(p_limit,1),51)
offset least(greatest(p_offset,0),10000);
$$;
