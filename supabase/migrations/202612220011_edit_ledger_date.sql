-- Allow corrections to the recorded date while keeping the original creation time
-- for auditing and anonymous-post rate limits.
create function public.edit_shop_comment_date(
  p_id uuid,p_commented_on date
) returns uuid language plpgsql security definer set search_path='' as $$
declare
  target public.shop_comments;
  confirmation record;
begin
  if auth.uid() is null then raise insufficient_privilege; end if;
  if p_commented_on is null or p_commented_on>(now() at time zone 'Asia/Tokyo')::date then
    raise exception '記帳日は今日以前の日付を指定してください';
  end if;
  select * into target from public.shop_comments where id=p_id and not is_deleted for update;
  if target.id is null then raise exception '記帳が見つかりません'; end if;
  if target.user_id is distinct from auth.uid() and not public.is_admin() then
    raise insufficient_privilege;
  end if;
  if target.commented_on is distinct from p_commented_on then
    -- Only edit confirmations linked to this entry. Older unlinked records
    -- cannot safely be attributed to a particular entry.
    for confirmation in
      select s.id,s.comment
      from public.shop_post_brands b
      join public.sightings s on s.id=b.sighting_id
      join public.shop_brands r on r.id=s.shop_brand_id
      where b.post_id=p_id and not s.is_deleted
        and s.user_id=target.user_id and r.shop_id=target.shop_id and r.brand_id=b.brand_id
      order by b.brand_id for update of r,s
    loop
      perform public.edit_sighting(confirmation.id,p_commented_on,confirmation.comment,false);
    end loop;
    update public.shop_comments set commented_on=p_commented_on,updated_at=now() where id=p_id;
  end if;
  return p_id;
end $$;
revoke execute on function public.edit_shop_comment_date(uuid,date) from public,anon;
grant execute on function public.edit_shop_comment_date(uuid,date) to authenticated;

create index shop_comments_shop_recorded_date_idx on public.shop_comments(shop_id,commented_on desc,created_at desc,id desc)
  where not is_deleted;

create or replace function public.my_footprint_posts(p_offset integer default 0,p_limit integer default 20)
returns jsonb language sql stable security definer set search_path='' as $$
  with posts as materialized (
    select v.*, v.commented_on as visited_on,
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
      ) order by v.visited_on desc,v.created_at desc,v.id) as encounters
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

create or replace function public.latest_shop_comments(p_shop_ids uuid[])
returns table(
  id uuid,shop_id uuid,comment text,commented_on date,user_name text,comment_count bigint
)
language sql stable security invoker set search_path='' as $$
  with ranked as (
    select c.id,c.shop_id,c.comment,c.commented_on,
      case when c.posted_anonymously then '匿名' else u.name end as user_name,
      count(*) over(partition by c.shop_id) as comment_count,
      row_number() over(partition by c.shop_id order by c.commented_on desc,c.created_at desc,c.id desc) as comment_position
    from public.shop_comments c
    left join public.users u on u.id=c.user_id
    where cardinality(p_shop_ids) between 1 and 50
      and c.shop_id=any(p_shop_ids) and not c.is_deleted
  )
  select id,shop_id,comment,commented_on,user_name,comment_count
  from ranked where comment_position=1 order by shop_id
$$;
