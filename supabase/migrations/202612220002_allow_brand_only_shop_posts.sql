-- 銘柄だけの記帳も許可し、足跡・銘柄・コメントがすべて空の投稿を防ぐ。
alter table public.shop_comments drop constraint shop_posts_content_check;
alter table public.shop_comments add constraint shop_posts_content_check
  check (length(trim(comment)) <= 1000);

-- 銘柄は別テーブルに保存されるため、トランザクション終了時に内容を確認する。
create function public.check_shop_post_content()
returns trigger language plpgsql security definer set search_path='' as $$
declare post_id_to_check uuid; target public.shop_comments;
begin
  if tg_table_name='shop_comments' then
    post_id_to_check := new.id;
  else
    post_id_to_check := old.post_id;
  end if;
  select * into target from public.shop_comments where id=post_id_to_check for update;
  if target.id is not null and not target.is_visited and length(trim(target.comment))=0
    and not exists(select 1 from public.shop_post_brands where post_id=target.id)
  then
    raise exception '足跡、銘柄、コメントのいずれかを入力してください' using errcode='23514';
  end if;
  return null;
end $$;

revoke execute on function public.check_shop_post_content() from public,anon,authenticated;

create constraint trigger shop_posts_require_content
after insert or update on public.shop_comments
deferrable initially deferred for each row execute function public.check_shop_post_content();

create constraint trigger shop_post_brands_require_content
after delete or update on public.shop_post_brands
deferrable initially deferred for each row execute function public.check_shop_post_content();

-- コメントのみの既存RPCは、空欄の投稿を引き続き拒否する。
create or replace function public.post_shop_comment(p_shop_id uuid,p_comment text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  actor_id uuid := auth.uid();
  anonymous boolean;
  posted_at timestamptz;
  shop_retry_at timestamptz;
  site_retry_at timestamptz;
  retry_seconds integer;
  result_id uuid;
begin
  if actor_id is null then raise insufficient_privilege; end if;
  if p_comment is null or length(trim(p_comment)) not between 1 and 1000 then
    raise exception 'コメントを入力してください' using errcode='23514';
  end if;
  if not exists(select 1 from public.shops where id=p_shop_id and is_active) then
    raise exception 'この酒屋にはコメントできません' using errcode='P0001';
  end if;
  anonymous := public.is_anonymous_user();
  if anonymous then
    perform pg_advisory_xact_lock(hashtextextended('shop-comment:' || actor_id::text,0));
    posted_at := clock_timestamp();
    select created_at + interval '30 seconds' into shop_retry_at
    from public.shop_comments
    where user_id=actor_id and posted_anonymously and shop_id=p_shop_id
      and created_at > posted_at - interval '30 seconds'
    order by created_at desc limit 1;
    select created_at + interval '10 minutes' into site_retry_at
    from public.shop_comments
    where user_id=actor_id and posted_anonymously
      and created_at > posted_at - interval '10 minutes'
    order by created_at desc offset 4 limit 1;
    if shop_retry_at is not null or site_retry_at is not null then
      retry_seconds := ceil(extract(epoch from greatest(shop_retry_at,site_retry_at) - posted_at));
      raise exception 'あと%秒で投稿できます。', retry_seconds using errcode='PT429', detail=retry_seconds::text;
    end if;
  else
    posted_at := now();
  end if;
  insert into public.shop_comments(shop_id,user_id,comment,posted_anonymously,created_at)
  values(p_shop_id,actor_id,trim(p_comment),anonymous,posted_at) returning id into result_id;
  return result_id;
end $$;

create or replace function public.record_shop_post(p_id uuid,p_shop_id uuid,p_is_visited boolean,p_brand_ids uuid[],p_comment text)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); new_id uuid; selected_brand uuid; anonymous boolean := public.is_anonymous_user();
begin
  if actor is null or (p_is_visited and anonymous) then raise insufficient_privilege; end if;
  if p_id is null or p_is_visited is null or p_brand_ids is null or array_position(p_brand_ids,null) is not null
    or length(trim(coalesce(p_comment,'')))>1000
    or (not p_is_visited and cardinality(p_brand_ids)=0 and length(trim(coalesce(p_comment,'')))=0)
  then raise exception '入力内容を確認してください'; end if;
  if anonymous and cardinality(p_brand_ids)>0 then raise insufficient_privilege; end if;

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
    -- 匿名のコメント投稿には既存の投稿間隔・件数制限を適用する。
    new_id := public.post_shop_comment(p_shop_id,p_comment);
    update public.shop_comments set id=p_id,commented_on=(created_at at time zone 'Asia/Tokyo')::date where id=new_id;
  else
    insert into public.shop_comments(id,shop_id,user_id,comment,commented_on,is_visited)
    values(p_id,p_shop_id,actor,trim(coalesce(p_comment,'')),(now() at time zone 'Asia/Tokyo')::date,p_is_visited);
  end if;
  for selected_brand in select distinct b from unnest(p_brand_ids) b order by b loop
    perform public.post_sighting(p_shop_id,selected_brand,(now() at time zone 'Asia/Tokyo')::date,null);
    insert into public.shop_post_brands(post_id,brand_id) values(p_id,selected_brand);
  end loop;
  return p_id;
end $$;

create or replace function public.edit_shop_comment(
  p_id uuid,p_comment text,p_delete boolean default false
) returns uuid language plpgsql security definer set search_path='' as $$
declare target public.shop_comments;
begin
  if auth.uid() is null then raise insufficient_privilege; end if;
  select * into target from public.shop_comments where id=p_id for update;
  if target.id is null then raise exception 'コメントが見つかりません' using errcode='P0001'; end if;
  if target.user_id is distinct from auth.uid() and not public.is_admin() then raise insufficient_privilege; end if;
  if p_comment is null or length(trim(p_comment))>1000
    or (not target.is_visited and length(trim(p_comment))=0
      and not exists(select 1 from public.shop_post_brands where post_id=p_id))
  then raise exception '入力内容を確認してください' using errcode='23514'; end if;
  update public.shop_comments set comment=trim(p_comment),is_deleted=p_delete,updated_at=now() where id=p_id;
  return p_id;
end $$;
