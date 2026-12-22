-- 銘柄の記録は足跡の有無を問わず集計し、訪問履歴と制覇率は訪問投稿のみを集計する。
create or replace function public.my_footprint_posts(p_offset integer default 0,p_limit integer default 20)
returns jsonb language sql stable security definer set search_path='' as $$
  with posts as materialized (
    select v.*, (v.created_at at time zone 'Asia/Tokyo')::date as visited_on,
      s.name as shop_name,s.prefecture,s.city,s.is_active as shop_active
    from public.shop_comments v join public.shops s on s.id=v.shop_id
    where not v.is_deleted and v.user_id=auth.uid() and not public.is_anonymous_user()
  ), visits as materialized (
    select * from posts where is_visited
  ), page as (
    select * from visits order by visited_on desc,created_at desc,id
    offset greatest(0,p_offset) limit least(100,greatest(1,p_limit))
  ), recorded_brands as (
    select b.id,b.name,b.name_kana,b.brewery_id,b.is_active,b.registration_status,b.requested_brewery_name,
      b.sakenowa_rank,b.sakenowa_area_rank,b.sakenowa_area_name,
      (select jsonb_build_object(
        'id',w.id,'name',w.name,'name_kana',w.name_kana,'prefecture',w.prefecture,
        'social_urls',w.social_urls,'is_active',w.is_active,
        'instagram_profile',(select jsonb_build_object('username',i.username,'image_url',i.image_url)
          from public.brewery_instagram_profiles i where i.brewery_id=w.id and w.is_active
            and (public.is_admin() or (select show_publicly from public.instagram_profile_settings where singleton))),
        'icon',(select jsonb_build_object('image_url',i.image_url,'use_image_url',i.use_image_url)
          from public.brewery_icons i where i.brewery_id=w.id and w.is_active and i.use_image_url)
      ) from public.breweries w where w.id=b.brewery_id) as breweries,
      jsonb_agg(jsonb_build_object(
        'shop_id',v.shop_id,'shop_name',v.shop_name,'shop_active',v.shop_active,
        'visited_on',v.visited_on,'created_at',v.created_at
      ) order by v.created_at desc,v.id) as encounters
    from posts v join public.shop_post_brands vb on vb.post_id=v.id
    join public.brands b on b.id=vb.brand_id
    group by b.id,b.name,b.is_active,b.sakenowa_rank,b.sakenowa_area_rank
  )
  select jsonb_build_object(
    'visit_count',(select count(*) from visits),
    'shop_count',(select count(distinct shop_id) from visits),
    'prefecture_count',(select count(distinct prefecture) from visits where nullif(trim(prefecture),'') is not null),
    'brand_count',(select count(*) from recorded_brands),
    'prefectures',coalesce((select jsonb_agg(to_jsonb(t) order by t.prefecture)
      from (select prefecture,count(distinct shop_id) as count from visits
        where nullif(trim(prefecture),'') is not null group by prefecture) t),'[]'::jsonb),
    'recorded_brands',coalesce((select jsonb_agg(to_jsonb(t) order by t.name,t.id) from recorded_brands t),'[]'::jsonb),
    'visits',coalesce((select jsonb_agg(jsonb_build_object(
      'id',p.id,'shop_id',p.shop_id,'shop_name',p.shop_name,'prefecture',p.prefecture,'city',p.city,
      'shop_active',p.shop_active,'visited_on',p.visited_on,'memo',null,'comment',p.comment,
      'brands',coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'name',b.name,'is_active',b.is_active,'sakenowa_rank',b.sakenowa_rank,'sakenowa_area_rank',b.sakenowa_area_rank) order by b.name,b.id)
        from public.shop_post_brands vb join public.brands b on b.id=vb.brand_id where vb.post_id=p.id),'[]'::jsonb)
    ) order by p.visited_on desc,p.created_at desc,p.id) from page p),'[]'::jsonb)
  );
$$;
