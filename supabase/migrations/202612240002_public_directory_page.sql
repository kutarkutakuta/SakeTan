-- Match Intl.Collator("ja", { sensitivity: "base", numeric: true }).
do $$
begin
  create collation public.directory_japanese
    (provider=icu, locale='ja-u-kn-true-ks-level1', deterministic=false);
exception when feature_not_supported then
  -- Some local PostgreSQL builds, including PGlite, do not ship ICU.
  create collation public.directory_japanese from pg_catalog."C";
end;
$$;

create function public.directory_kana_reading(p_value text)
returns text language sql immutable parallel safe set search_path='' as $$
  select translate(lower(normalize(coalesce(p_value,''),NFKC)),
    'ァアィイゥウェエォオカガキギクグケゲコゴサザシジスズセゼソゾタダチヂッツヅテデトドナニヌネノハバパヒビピフブプヘベペホボポマミムメモャヤュユョヨラリルレロヮワヰヱヲンヴヵヶ',
    'ぁあぃいぅうぇえぉおかがきぎくぐけげこごさざしじすずせぜそぞただちぢっつづてでとどなにぬねのはばぱひびぴふぶぷへべぺほぼぽまみむめもゃやゅゆょよらりるれろゎわゐゑをんゔゕゖ')
$$;

create function public.directory_search_match(p_query text, p_fields text[])
returns table(kind integer, match_length integer)
language sql immutable parallel safe set search_path='' as $$
  select matched.kind,matched.match_length
  from (
    select
      case when value=p_query then 0 when strpos(value,p_query)=1 then 2 else 4 end
        + case when field_number<=2 then 0 else 1 end as kind,
      length(value) as match_length
    from unnest(p_fields) with ordinality fields(value,field_number)
    where p_query<>'' and strpos(value,p_query)>0
  ) matched
  order by matched.kind,matched.match_length
  limit 1
$$;

create function public.public_directory_page(
  p_type text,
  p_query text default '',
  p_sort text default null,
  p_page bigint default 1,
  p_prefectures text[] default '{}',
  p_status text default 'all',
  p_brand_id uuid default null,
  p_region_prefecture text default null,
  p_region_city text default null,
  p_seeking boolean default false,
  p_prefecture_order text[] default '{}'
)
returns jsonb language sql stable security invoker set search_path='' as $$
  with options as (
    select case when p_type='brand' then 60 else 30 end as page_size,
      coalesce(p_sort,case when p_type='shop' then 'brand-count' else 'ranking' end) as sort,
      public.normalize_kana_search(normalize(trim(left(coalesce(p_query,''),150)),NFKC)) as q,
      public.normalize_kana_search(public.directory_kana_reading(trim(left(coalesce(p_query,''),150)))) as kana_q
  ), selected_brand as (
    select id,name,brewery_id from public.brands
    where id=p_brand_id and is_active and registration_status in ('approved','pending')
  ), ranked_brands as (
    select distinct on (b.brewery_id)
      b.id,b.brewery_id,b.sakenowa_rank,b.sakenowa_area_rank,b.carrying_shop_count,
      public.directory_kana_reading(coalesce(nullif(trim(b.name_kana),''),b.name)) collate "C" as reading
    from public.brands b
    where p_type='brewery' and (select sort from options)='ranking'
      and b.is_active and b.registration_status in ('pending','approved')
      and (b.sakenowa_rank is not null or b.sakenowa_area_rank<=5)
    order by b.brewery_id,b.sakenowa_rank nulls last,
      case when b.sakenowa_rank is null then b.sakenowa_area_rank end,
      b.carrying_shop_count desc,b.sakenowa_area_rank nulls last,reading,b.id
  ), brand_search as materialized (
    select b.id,b.brewery_id,b.name,b.name_kana,match.kind,match.match_length
    from public.brands b
    left join public.breweries w on w.id=b.brewery_id
    cross join options o
    cross join lateral public.directory_search_match(
      case when p_type='brewery' then o.kana_q else o.q end,
      case when p_type='brewery' then array[
        public.normalize_kana_search(public.directory_kana_reading(trim(b.name))),
        public.normalize_kana_search(public.directory_kana_reading(trim(b.name_kana)))
      ] else array(
        select public.normalize_kana_search(normalize(trim(field),NFKC))
        from unnest(array[b.name,b.name_kana,w.name,w.name_kana,b.requested_brewery_name]) field
      ) end
    ) match
    where b.is_active and b.registration_status in ('approved','pending')
      and (p_type<>'brewery' or w.is_active)
      and o.q<>''
  ), shop_candidates as materialized (
    select s.id,s.name,s.name_kana,s.prefecture,s.city,s.created_at
    from public.shops s cross join options o
    where p_type='shop' and s.is_active
      and (not p_seeking or s.seeking_brand_info)
      and (p_region_prefecture is null or s.prefecture=p_region_prefecture)
      and (p_region_city is null or case when right(p_region_city,1)='市'
        then starts_with(trim(s.city),p_region_city) else trim(s.city)=p_region_city end)
      and (cardinality(p_prefectures)=0 or s.prefecture=any(p_prefectures))
      and (p_brand_id is null or exists (
        select 1 from public.shop_brands sb join selected_brand b on b.id=sb.brand_id
        where sb.shop_id=s.id and sb.is_active and sb.status='available'
      ))
      and (o.q='' or strpos(public.normalize_kana_search(normalize(trim(s.name),NFKC)),o.q)>0
        or strpos(public.normalize_kana_search(normalize(trim(s.name_kana),NFKC)),o.q)>0)
  ), sort_shop_counts as (
    select t.shop_id,t.total from public.shop_brand_totals(array(
      select id from shop_candidates where (select sort from options)='brand-count'
    )) t
  ), candidates as (
    select b.id,coalesce(nullif(trim(b.name_kana),''),b.name) as name_reading,
      coalesce(nullif(trim(w.name_kana),''),w.name,b.requested_brewery_name,'酒蔵未登録') as brewery_reading,
      w.prefecture,null::text as city,coalesce(b.registered_at,b.created_at) as registered,
      b.sakenowa_rank as national_rank, case when b.sakenowa_rank is not null or b.sakenowa_area_rank<=5
        then b.sakenowa_area_rank end as area_rank,
      b.carrying_shop_count::bigint as shop_count,b.id as ranked_brand_id,
      public.directory_kana_reading(coalesce(nullif(trim(b.name_kana),''),b.name)) as ranking_reading,
      m.kind,m.match_length
    from public.brands b left join public.breweries w on w.id=b.brewery_id
    left join brand_search m on m.id=b.id
    cross join options o
    where p_type='brand' and b.is_active and b.registration_status in ('approved','pending')
      and (p_status='all' or b.registration_status=p_status)
      and (cardinality(p_prefectures)=0 or w.prefecture=any(p_prefectures))
      and (o.q='' or m.id is not null)
    union all
    select w.id,coalesce(nullif(trim(w.name_kana),''),w.name),null,w.prefecture,null,w.created_at,
      b.sakenowa_rank,b.sakenowa_area_rank,b.carrying_shop_count,b.id,b.reading,null,null
    from public.breweries w
    cross join options o left join ranked_brands b on b.brewery_id=w.id
    where p_type='brewery' and w.is_active
      and (p_brand_id is null or w.id=(select brewery_id from selected_brand))
      and (cardinality(p_prefectures)=0 or w.prefecture=any(p_prefectures))
      and (o.q='' or strpos(public.normalize_kana_search(normalize(trim(w.name),NFKC)),o.q)>0
        or strpos(public.normalize_kana_search(normalize(trim(w.name_kana),NFKC)),o.q)>0
        or exists (select 1 from brand_search m where m.brewery_id=w.id))
    union all
    select s.id,coalesce(nullif(trim(s.name_kana),''),s.name),null,s.prefecture,
      nullif(trim(s.city),''),s.created_at,null,null,t.total,null,null,null,null
    from shop_candidates s left join sort_shop_counts t on t.shop_id=s.id
  ), ordered as (
    select c.id,c.shop_count,row_number() over (order by
      case when o.sort='ranking' then case when c.national_rank is not null then 0
        when c.area_rank is not null then 1 else 2 end end,
      case when o.sort='ranking' then c.national_rank end,
      case when o.sort='ranking' and c.national_rank is null and c.ranked_brand_id is not null then c.area_rank end,
      case
        when o.sort='brand-count' or (o.sort='ranking' and p_type='brand') then c.shop_count
        when o.sort='ranking' and c.ranked_brand_id is not null then c.shop_count
        when o.sort='ranking' and p_type='brewery' then (
          select public.unranked_brewery_shop_count(w) from public.breweries w where w.id=c.id
        )
      end desc nulls last,
      case when o.sort='ranking' then c.area_rank end,
      case when o.sort='ranking' then c.ranking_reading end collate "C",
      case when o.sort='ranking' then c.ranked_brand_id end,
      case when o.sort='brand-count' then c.registered end,
      case when o.sort='recent' then c.registered end desc nulls last,
      case when o.sort not in ('ranking','recent') and p_type='brand' then c.kind end,
      case when o.sort not in ('ranking','recent') and p_type='brand' then c.match_length end,
      case when o.sort='region' and p_type='shop' then array_position(p_prefecture_order,c.prefecture) end,
      case when o.sort='region' and p_type='shop' then c.city end collate public.directory_japanese,
      case when o.sort='region' and p_type<>'shop' then coalesce(c.prefecture,'') end collate public.directory_japanese,
      case when o.sort='brewery' and p_type='brand' then c.brewery_reading end collate public.directory_japanese,
      c.name_reading collate public.directory_japanese,c.id
    ) as position
    from candidates c cross join options o
  ), totals as (
    select count(*)::int as matching_count from ordered
  ), paging as (
    select o.page_size,t.matching_count,
      least(greatest(coalesce(p_page,1),1),greatest(1,(t.matching_count+o.page_size-1)/o.page_size)) as page
    from totals t cross join options o
  ), page_rows as materialized (
    select o.* from ordered o cross join paging p
    where o.position between (p.page-1)*p.page_size+1 and p.page*p.page_size
  ), page_shop_counts as (
    select t.shop_id,t.total from public.shop_brand_totals(array(
      select r.id from page_rows r where p_type='shop' and r.shop_count is null
    )) t
  ), suggestions as (
    select id,row_number() over (order by kind,match_length,
      coalesce(nullif(trim(name_kana),''),name) collate public.directory_japanese,id) as position
    from brand_search where p_type in ('shop','brewery')
    order by position limit 8
  ), brand_card_ids as (
    select id from page_rows where p_type='brand'
    union
    select id from suggestions
  ), brewery_card_ids as (
    select id from page_rows where p_type='brewery'
    union
    select b.brewery_id from public.brands b join brand_card_ids i on i.id=b.id
    where b.brewery_id is not null
  ), brewery_cards as materialized (
    select w.id,jsonb_build_object(
      'id',w.id,'name',w.name,'name_kana',w.name_kana,'prefecture',w.prefecture,
      'social_urls',w.social_urls,'is_active',w.is_active,
      'created_at',w.created_at,'website_url',w.website_url,
      'instagram_profile',case when avatar.brewery_id is not null then jsonb_build_object(
        'username',avatar.username,'image_url',avatar.image_url) end,
      'icon',case when icon.brewery_id is not null then jsonb_build_object(
        'image_url',icon.image_url,'use_image_url',icon.use_image_url) end
    ) as card
    from brewery_card_ids i join public.breweries w on w.id=i.id
    left join public.brewery_instagram_profiles avatar on avatar.brewery_id=w.id
    left join public.brewery_icons icon on icon.brewery_id=w.id
  ), brand_cards as materialized (
    select b.id,jsonb_build_object(
      'id',b.id,'name',b.name,'name_kana',b.name_kana,'brewery_id',b.brewery_id,
      'registration_status',b.registration_status,'requested_brewery_name',b.requested_brewery_name,
      'registered_at',b.registered_at,'created_at',b.created_at,
      'sakenowa_rank',b.sakenowa_rank,'sakenowa_area_rank',b.sakenowa_area_rank,
      'sakenowa_area_name',b.sakenowa_area_name,'carrying_shop_count',b.carrying_shop_count,
      'breweries',w.card
    ) as card
    from brand_card_ids i join public.brands b on b.id=i.id
    left join brewery_cards w on w.id=b.brewery_id
  ), cards as (
    select r.position,b.card from page_rows r join brand_cards b on b.id=r.id
    where p_type='brand'
    union all
    select r.position,w.card from page_rows r join brewery_cards w on w.id=r.id
    where p_type='brewery'
    union all
    select r.position,jsonb_build_object(
      'id',s.id,'name',s.name,'name_kana',s.name_kana,'prefecture',s.prefecture,'city',s.city,
      'google_place_id',s.google_place_id,'is_active',s.is_active,'created_at',s.created_at,
      'official_website_url',s.official_website_url,'online_shop_url',s.online_shop_url,
      'social_urls',s.social_urls,'seeking_brand_info',s.seeking_brand_info,
      'instagram_profile',case when avatar.shop_id is not null then jsonb_build_object(
        'username',avatar.username,'image_url',avatar.image_url) end,
      'icon',case when icon.shop_id is not null then jsonb_build_object(
        'image_url',icon.image_url,'use_image_url',icon.use_image_url) end
    )
    from page_rows r join public.shops s on s.id=r.id
    left join public.shop_instagram_profiles avatar on avatar.shop_id=s.id
    left join public.shop_icons icon on icon.shop_id=s.id
    where p_type='shop'
  )
  select jsonb_build_object(
    'count',p.matching_count,
    'total',case p_type
      when 'brand' then (select count(*) from public.brands where is_active and registration_status in ('approved','pending'))
      when 'brewery' then (select count(*) from public.breweries where is_active)
      when 'shop' then (select count(*) from public.shops where is_active)
    end,
    'page',p.page,
    'pageCount',greatest(1,(p.matching_count+p.page_size-1)/p.page_size),
    'start',(p.page-1)*p.page_size,
    'items',coalesce((select jsonb_agg(c.card order by c.position) from cards c),'[]'),
    'counts',coalesce((select jsonb_object_agg(r.id,coalesce(r.shop_count,t.total,0))
      from page_rows r left join page_shop_counts t on t.shop_id=r.id),'{}'),
    'suggestions',coalesce((select jsonb_agg(b.card order by s.position)
      from suggestions s join brand_cards b on b.id=s.id),'[]'),
    'selectedBrandName',(select name from selected_brand)
  ) from paging p
$$;

revoke execute on function public.public_directory_page(text,text,text,bigint,text[],text,uuid,text,text,boolean,text[])
from public,anon,authenticated;
grant execute on function public.public_directory_page(text,text,text,bigint,text[],text,uuid,text,text,boolean,text[])
to anon,authenticated;
notify pgrst,'reload schema';
