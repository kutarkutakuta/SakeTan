-- Existing posts have no reliable sighting identifier. Leave their links null.
alter table public.shop_post_brands add column sighting_id uuid unique
  references public.sightings(id) on delete set null;

create or replace function public.record_shop_post(p_id uuid,p_shop_id uuid,p_is_visited boolean,p_brand_ids uuid[],p_comment text)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); selected_brand uuid; confirmation uuid; anonymous boolean := public.is_anonymous_user();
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
    confirmation := public.post_sighting(p_shop_id,selected_brand,(now() at time zone 'Asia/Tokyo')::date,null);
    insert into public.shop_post_brands(post_id,brand_id,sighting_id) values(p_id,selected_brand,confirmation);
  end loop;
  return p_id;
end $$;

create or replace function public.edit_shop_comment(
  p_id uuid,p_comment text,p_delete boolean default false
) returns uuid language plpgsql security definer set search_path='' as $$
declare target public.shop_comments; confirmation record;
begin
  if auth.uid() is null then raise insufficient_privilege; end if;
  select * into target from public.shop_comments where id=p_id for update;
  if target.id is null then raise exception 'コメントが見つかりません' using errcode='P0001'; end if;
  if target.user_id is distinct from auth.uid() and not public.is_admin() then raise insufficient_privilege; end if;
  if p_comment is null or length(trim(p_comment))>1000
    or (not target.is_visited and length(trim(p_comment))=0
      and not exists(select 1 from public.shop_post_brands where post_id=p_id))
  then raise exception '入力内容を確認してください' using errcode='23514'; end if;
  -- Only retract the precise confirmations created by this entry. Availability
  -- is managed independently and other sightings determine the remaining dates.
  if p_delete and not target.is_deleted then
    for confirmation in
      select s.id,s.observed_at,s.comment
      from public.shop_post_brands b
      join public.sightings s on s.id=b.sighting_id
      join public.shop_brands r on r.id=s.shop_brand_id
      where b.post_id=p_id and not s.is_deleted
        and s.user_id=target.user_id and r.shop_id=target.shop_id and r.brand_id=b.brand_id
      order by b.brand_id for update of r,s
    loop
      perform public.edit_sighting(confirmation.id,confirmation.observed_at,confirmation.comment,true);
    end loop;
  end if;
  update public.shop_comments set comment=trim(p_comment),is_deleted=p_delete,updated_at=now() where id=p_id;
  return p_id;
end $$;

-- Keep the original UUID-returning API available to older clients.
create function public.record_shop_post_with_progress(
  p_id uuid,p_shop_id uuid,p_is_visited boolean,p_brand_ids uuid[],p_comment text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  first_prefecture text;
  new_brands integer := 0;
  shop_count integer;
  first_shop boolean := false;
begin
  if actor is null then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(hashtextextended('ledger-progress:'||actor::text,0));
  perform public.record_shop_post(p_id,p_shop_id,p_is_visited,p_brand_ids,p_comment);

  if p_is_visited then
    select count(distinct c.shop_id),
      count(*) filter (where c.shop_id=p_shop_id and c.id<>p_id)=0,
      case when count(*) filter (where s.prefecture=here.prefecture and c.id<>p_id)=0
           then nullif(trim(here.prefecture),'') end
    into shop_count,first_shop,first_prefecture
    from public.shop_comments c join public.shops s on s.id=c.shop_id
    join public.shops here on here.id=p_shop_id
    where c.user_id=actor and not c.is_deleted and c.is_visited
    group by here.prefecture;
  end if;

  if cardinality(p_brand_ids)>0 then
    select count(*) into new_brands
    from public.shop_post_brands b where b.post_id=p_id and not exists (
      select 1 from public.shop_comments c join public.shop_post_brands old on old.post_id=c.id
      where c.user_id=actor and not c.is_deleted and c.id<>p_id and old.brand_id=b.brand_id
    );
  end if;

  return jsonb_build_object('id',p_id,'progress',jsonb_build_object(
    'firstPrefecture',first_prefecture,'firstShop',first_shop,
    'shopCount',shop_count,'newBrands',new_brands
  ));
end $$;
revoke execute on function public.record_shop_post_with_progress(uuid,uuid,boolean,uuid[],text) from public,anon;
grant execute on function public.record_shop_post_with_progress(uuid,uuid,boolean,uuid[],text) to authenticated;
