-- Canonical shop posts: existing comments and visits share a record.
alter table public.shop_comments add column is_visited boolean not null default false;
alter table public.shop_comments drop constraint shop_comments_comment_check;
alter table public.shop_comments add constraint shop_posts_content_check
  check(length(trim(comment)) <= 1000 and (is_visited or length(trim(comment)) > 0));
create table public.shop_post_brands (
  post_id uuid not null references public.shop_comments(id) on delete cascade,
  brand_id uuid not null references public.brands(id),
  primary key(post_id,brand_id)
);
alter table public.shop_post_brands enable row level security;
grant select on public.shop_post_brands to anon,authenticated;
create policy visible_shop_post_brands on public.shop_post_brands for select
  using(exists(select 1 from public.shop_comments c where c.id=post_id and not c.is_deleted));
update public.shop_comments c set is_visited=true, is_deleted=false, comment=case when c.is_deleted then '' else c.comment end
  from public.shop_visits v where v.comment_id=c.id;
insert into public.shop_comments(id,shop_id,user_id,comment,commented_on,is_visited,created_at,updated_at)
select id,shop_id,user_id,'',(created_at at time zone 'Asia/Tokyo')::date,true,created_at,updated_at
from public.shop_visits where comment_id is null on conflict(id) do nothing;
insert into public.shop_post_brands(post_id,brand_id)
select coalesce(v.comment_id,v.id),b.brand_id from public.shop_visits v
join public.shop_visit_brands b on b.visit_id=v.id on conflict do nothing;
create index shop_posts_visited_user on public.shop_comments(user_id,shop_id,created_at desc)
where is_visited and not is_deleted;

create function public.record_shop_post(p_id uuid,p_shop_id uuid,p_is_visited boolean,p_brand_ids uuid[],p_comment text)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); new_id uuid; selected_brand uuid;
begin
  if actor is null or (p_is_visited and public.is_anonymous_user()) then raise insufficient_privilege; end if;
  if p_id is null or p_is_visited is null or p_brand_ids is null or array_position(p_brand_ids,null) is not null
    or length(trim(coalesce(p_comment,'')))>1000 or (not p_is_visited and length(trim(coalesce(p_comment,'')))=0)
    then raise exception '入力内容を確認してください'; end if;
  if public.is_anonymous_user() and cardinality(p_brand_ids)>0 then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(hashtextextended('shop-post:'||p_id::text,0));
  if exists(select 1 from public.shop_comments where id=p_id) then
    if exists(select 1 from public.shop_comments where id=p_id and user_id=actor and shop_id=p_shop_id
      and is_visited=p_is_visited and comment=trim(coalesce(p_comment,'')))
      and array(select distinct b from unnest(p_brand_ids) b order by b)=array(select brand_id from public.shop_post_brands where post_id=p_id order by brand_id)
      then return p_id; end if;
    raise insufficient_privilege;
  end if;
  if not exists(select 1 from public.shops where id=p_shop_id and is_active) then raise exception '酒屋が見つかりません'; end if;
  if p_is_visited then
    insert into public.shop_comments(id,shop_id,user_id,comment,commented_on,is_visited)
    values(p_id,p_shop_id,actor,trim(coalesce(p_comment,'')),(now() at time zone 'Asia/Tokyo')::date,true);
  else
    new_id := public.post_shop_comment(p_shop_id,p_comment);
    update public.shop_comments set id=p_id,commented_on=(created_at at time zone 'Asia/Tokyo')::date where id=new_id;
  end if;
  for selected_brand in select distinct b from unnest(p_brand_ids) b order by b loop
    perform public.post_sighting(p_shop_id,selected_brand,(now() at time zone 'Asia/Tokyo')::date,null);
    insert into public.shop_post_brands(post_id,brand_id) values(p_id,selected_brand);
  end loop;
  return p_id;
end $$;
create function public.my_footprint_posts(p_offset integer default 0,p_limit integer default 20)
returns jsonb language sql stable security definer set search_path='' as $$
  with visits as materialized (
    select v.*, (v.created_at at time zone 'Asia/Tokyo')::date as visited_on,s.name as shop_name,s.prefecture,s.city,s.is_active as shop_active
    from public.shop_comments v join public.shops s on s.id=v.shop_id
    where v.is_visited and not v.is_deleted and v.user_id=auth.uid() and not public.is_anonymous_user()
  ), page as (
    select * from visits order by visited_on desc,created_at desc,id
    offset greatest(0,p_offset) limit least(100,greatest(1,p_limit))
  )
  select jsonb_build_object(
    'visit_count',(select count(*) from visits),
    'shop_count',(select count(distinct shop_id) from visits),
    'prefecture_count',(select count(distinct prefecture) from visits where nullif(trim(prefecture),'') is not null),
    'brand_count',(select count(distinct vb.brand_id) from visits v join public.shop_post_brands vb on vb.post_id=v.id),
    'prefectures',coalesce((select jsonb_agg(to_jsonb(t) order by t.prefecture) from (select prefecture,count(distinct shop_id) as count from visits where nullif(trim(prefecture),'') is not null group by prefecture) t),'[]'::jsonb),'recorded_brands',coalesce((select jsonb_agg(to_jsonb(t) order by t.name) from (select b.id,b.name,b.is_active,b.sakenowa_rank,b.sakenowa_area_rank,(select jsonb_build_object('id',w.id,'name',w.name,'name_kana',w.name_kana,'prefecture',w.prefecture,'instagram_profile',(select jsonb_build_object('username',i.username,'image_url',i.image_url) from public.brewery_instagram_profiles i where i.brewery_id=w.id and w.is_active and (public.is_admin() or (select show_publicly from public.instagram_profile_settings where singleton))),'icon',(select jsonb_build_object('image_url',i.image_url,'use_image_url',i.use_image_url) from public.brewery_icons i where i.brewery_id=w.id and w.is_active and i.use_image_url)) from public.breweries w where w.id=b.brewery_id) as breweries,jsonb_agg(jsonb_build_object('shop_id',v.shop_id,'shop_name',v.shop_name,'visited_on',v.visited_on) order by v.created_at desc) as encounters from visits v join public.shop_post_brands vb on vb.post_id=v.id join public.brands b on b.id=vb.brand_id group by b.id,b.name,b.is_active,b.sakenowa_rank,b.sakenowa_area_rank) t),'[]'::jsonb),'visits',coalesce((select jsonb_agg(jsonb_build_object(
      'id',p.id,'shop_id',p.shop_id,'shop_name',p.shop_name,'prefecture',p.prefecture,'city',p.city,
      'shop_active',p.shop_active,'visited_on',p.visited_on,'memo',null,
      'comment',p.comment,
      'brands',coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'name',b.name,'is_active',b.is_active,'sakenowa_rank',b.sakenowa_rank,'sakenowa_area_rank',b.sakenowa_area_rank) order by b.name,b.id)
        from public.shop_post_brands vb join public.brands b on b.id=vb.brand_id where vb.post_id=p.id),'[]'::jsonb)
      ) order by p.visited_on desc,p.created_at desc,p.id) from page p),'[]'::jsonb)
  );
$$;

create function public.my_footprint_shop_ids()
returns table(shop_id uuid) language sql stable security invoker set search_path='' as $$
  select distinct v.shop_id from public.shop_comments v where v.user_id=auth.uid() and v.is_visited and not v.is_deleted order by v.shop_id;
$$;

-- Apply the personal filter before the public map's result limit and count.
create function public.search_shops_by_footprint(
  p_visit_filter text,p_brand_id uuid default null,p_south double precision default -90,
  p_north double precision default 90,p_west double precision default -180,p_east double precision default 180
) returns setof public.shops language sql stable security invoker set search_path='' as $$
  select s.* from public.search_shops('',p_brand_id,p_south,p_north,p_west,p_east) s
  where not public.is_anonymous_user() and auth.uid() is not null
    and case p_visit_filter
      when 'visited' then exists(select 1 from public.shop_comments v where v.shop_id=s.id and v.user_id=auth.uid() and v.is_visited and not v.is_deleted)
      when 'unvisited' then not exists(select 1 from public.shop_comments v where v.shop_id=s.id and v.user_id=auth.uid() and v.is_visited and not v.is_deleted)
      else false end;
$$;


alter table public.users add column avatar_mode text not null default 'provider' check(avatar_mode in ('provider','default','custom'));
alter table public.users add column custom_avatar text check(length(custom_avatar)<=150000);
grant select(avatar_mode,custom_avatar) on public.users to anon,authenticated;
create function public.save_my_avatar(p_mode text,p_image text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or public.is_anonymous_user() then raise insufficient_privilege; end if;
  if p_mode not in ('provider','default','custom') or (p_mode='custom' and
    (p_image is null or length(p_image)>150000 or p_image !~ '^data:image/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$'))
    then raise exception '画像を確認してください'; end if;
  update public.users set avatar_mode=p_mode,custom_avatar=case when p_mode='custom' then p_image else null end where id=auth.uid();
end $$;
revoke execute on function public.record_shop_post(uuid,uuid,boolean,uuid[],text),public.my_footprint_posts(integer,integer),public.my_footprint_shop_ids(),public.search_shops_by_footprint(text,uuid,double precision,double precision,double precision,double precision),public.save_my_avatar(text,text) from public,anon,authenticated;
grant execute on function public.record_shop_post(uuid,uuid,boolean,uuid[],text),public.my_footprint_posts(integer,integer),public.my_footprint_shop_ids(),public.search_shops_by_footprint(text,uuid,double precision,double precision,double precision,double precision),public.save_my_avatar(text,text) to authenticated;
create or replace function public.sync_auth_user() returns trigger
language plpgsql security definer set search_path='' as $$
declare provider_name text;
begin
  provider_name=coalesce(
    nullif(trim(new.raw_user_meta_data->>'full_name'),''),
    nullif(trim(new.raw_user_meta_data->>'name'),''),
    '匿名ユーザー'
  );
  insert into public.users(id,name,email,image_url,is_anonymous)
  values(
    new.id,provider_name,coalesce(new.email,''),
    coalesce(nullif(new.raw_user_meta_data->>'avatar_url',''),nullif(new.raw_user_meta_data->>'picture','')),coalesce(new.is_anonymous,false)
  )
  on conflict(id) do update set
    name=case
      when public.users.name_is_custom then public.users.name
      else excluded.name
    end,
    email=excluded.email,
    image_url=excluded.image_url,
    is_anonymous=excluded.is_anonymous,
    updated_at=now();
  return new;
end $$;


notify pgrst,'reload schema';
