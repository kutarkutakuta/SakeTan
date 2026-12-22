-- 公開酒帳の検索条件をページサイズの適用前に処理する。
create function public.search_public_shop_posts(
  p_query text default '',
  p_prefecture text default null,
  p_city text default null,
  p_visit_filter text default 'all'
) returns setof public.shop_comments
language sql stable security invoker set search_path='' as $$
  with input as (
    select regexp_split_to_array(public.normalize_kana_search(p_query), '[[:space:]　]+') as terms
  )
  select p.*
  from public.shop_comments p
  join public.shops s on s.id=p.shop_id
  cross join input
  where not p.is_deleted
    and (p_prefecture is null or s.prefecture=p_prefecture)
    and (p_city is null or s.city=p_city)
    and case p_visit_filter
      when 'all' then true
      when 'visited' then p.is_visited
      when 'unvisited' then not p.is_visited
      else false
    end
    and not exists (
      select 1 from unnest(input.terms) as terms(term)
      where term <> ''
        and position(term in public.normalize_kana_search(concat_ws(' ',s.name,s.name_kana,s.prefecture,s.city,p.comment)))=0
        and not exists (
          select 1 from public.shop_post_brands pb
          join public.brands b on b.id=pb.brand_id
          left join public.breweries w on w.id=b.brewery_id
          where pb.post_id=p.id
            and position(term in public.normalize_kana_search(concat_ws(' ',b.name,b.name_kana,w.name,w.name_kana)))>0
        )
    );
$$;

revoke execute on function public.search_public_shop_posts(text,text,text,text) from public,anon,authenticated;
grant execute on function public.search_public_shop_posts(text,text,text,text) to anon,authenticated;
