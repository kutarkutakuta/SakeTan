-- 匿名セッションでも本人の酒帳を利用できるようにする。
create or replace function public.record_shop_post(p_id uuid,p_shop_id uuid,p_is_visited boolean,p_brand_ids uuid[],p_comment text)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); selected_brand uuid; anonymous boolean := public.is_anonymous_user();
  posted_at timestamptz := now();
  shop_retry_at timestamptz; site_retry_at timestamptz; retry_seconds integer;
begin
  if actor is null then raise insufficient_privilege; end if;
  if p_id is null or p_is_visited is null or p_brand_ids is null or array_position(p_brand_ids,null) is not null
    or length(trim(coalesce(p_comment,'')))>1000
    or (not p_is_visited and cardinality(p_brand_ids)=0 and length(trim(coalesce(p_comment,'')))=0)
  then raise exception '入力内容を確認してください'; end if;

  perform pg_advisory_xact_lock(hashtextextended('shop-post:'||p_id::text,0));
  if exists(select 1 from public.shop_comments where id=p_id) then
    if exists(select 1 from public.shop_comments where id=p_id and user_id=actor and shop_id=p_shop_id
      and is_visited=p_is_visited and comment=trim(coalesce(p_comment,'')))
      and array(select distinct b from unnest(p_brand_ids) b order by b)=array(select brand_id from public.shop_post_brands where post_id=p_id order by brand_id)
    then return p_id; end if;
    raise insufficient_privilege;
  end if;
  if not exists(select 1 from public.shops where id=p_shop_id and is_active) then raise exception '酒屋が見つかりません'; end if;

  if anonymous then
    perform pg_advisory_xact_lock(hashtextextended('shop-comment:' || actor::text,0));
    posted_at := clock_timestamp();
    select created_at + interval '30 seconds' into shop_retry_at
    from public.shop_comments
    where user_id=actor and posted_anonymously and shop_id=p_shop_id
      and created_at > posted_at - interval '30 seconds'
    order by created_at desc limit 1;
    select created_at + interval '10 minutes' into site_retry_at
    from public.shop_comments
    where user_id=actor and posted_anonymously
      and created_at > posted_at - interval '10 minutes'
    order by created_at desc offset 4 limit 1;
    if shop_retry_at is not null or site_retry_at is not null then
      retry_seconds := ceil(extract(epoch from greatest(shop_retry_at,site_retry_at) - posted_at));
      raise exception 'あと%秒で投稿できます。', retry_seconds using errcode='PT429', detail=retry_seconds::text;
    end if;
  end if;
  insert into public.shop_comments(id,shop_id,user_id,comment,commented_on,is_visited,posted_anonymously,created_at)
  values(p_id,p_shop_id,actor,trim(coalesce(p_comment,'')),(posted_at at time zone 'Asia/Tokyo')::date,p_is_visited,anonymous,posted_at);
  for selected_brand in select distinct b from unnest(p_brand_ids) b order by b loop
    perform public.post_sighting(p_shop_id,selected_brand,(now() at time zone 'Asia/Tokyo')::date,null);
    insert into public.shop_post_brands(post_id,brand_id) values(p_id,selected_brand);
  end loop;
  return p_id;
end $$;

create or replace function public.post_shop_comment(p_shop_id uuid,p_comment text)
returns uuid language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null then raise insufficient_privilege; end if;
  if p_comment is null or length(trim(p_comment)) not between 1 and 1000 then
    raise exception 'コメントを入力してください' using errcode='23514';
  end if;
  if not exists(select 1 from public.shops where id=p_shop_id and is_active) then
    raise exception 'この酒屋にはコメントできません' using errcode='P0001';
  end if;
  return public.record_shop_post(gen_random_uuid(),p_shop_id,false,array[]::uuid[],p_comment);
end $$;

create or replace function public.my_footprint_posts(p_offset integer default 0,p_limit integer default 20)
returns jsonb language sql stable security definer set search_path='' as $$
  with posts as materialized (
    select v.*, (v.created_at at time zone 'Asia/Tokyo')::date as visited_on,
      s.name as shop_name,s.prefecture,s.city,s.is_active as shop_active
    from public.shop_comments v join public.shops s on s.id=v.shop_id
    where not v.is_deleted and v.user_id=auth.uid()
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

create or replace function public.search_shops_by_footprint(
  p_visit_filter text,p_brand_id uuid default null,p_south double precision default -90,
  p_north double precision default 90,p_west double precision default -180,p_east double precision default 180
) returns setof public.shops language sql stable security invoker set search_path='' as $$
  select s.* from public.search_shops('',p_brand_id,p_south,p_north,p_west,p_east) s
  where auth.uid() is not null
    and case p_visit_filter
      when 'visited' then exists(select 1 from public.shop_comments v where v.shop_id=s.id and v.user_id=auth.uid() and v.is_visited and not v.is_deleted)
      when 'unvisited' then not exists(select 1 from public.shop_comments v where v.shop_id=s.id and v.user_id=auth.uid() and v.is_visited and not v.is_deleted)
      else false end;
$$;


