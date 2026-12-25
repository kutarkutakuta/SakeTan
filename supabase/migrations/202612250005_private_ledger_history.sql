-- A history row can outlive a sighting. Keep its provenance out of the public
-- API, including when a post goes public and private more than once.
lock table public.shop_comments in share row exclusive mode;
create table saketan_private.ledger_history (
  history_id uuid primary key references public.change_histories(id),
  post_id uuid not null references public.shop_comments(id) on delete cascade
);
create index ledger_history_by_post on saketan_private.ledger_history(post_id);
revoke all on saketan_private.ledger_history from public,anon,authenticated;

-- Legacy confirmations lacked a link. Require a unique match in BOTH
-- directions at the exact transaction timestamp, never a time window.
with candidates as (
  select b.post_id,b.brand_id,s.id,
    count(*) over(partition by b.post_id,b.brand_id) as matches,
    count(*) over(partition by s.id) as posts
  from public.shop_post_brands b
  join public.shop_comments c on c.id=b.post_id
  join public.shop_brands r on r.shop_id=c.shop_id and r.brand_id=b.brand_id
  join public.sightings s on s.shop_brand_id=r.id and s.user_id=c.user_id
    and s.created_at=c.created_at and s.comment is null
  where b.sighting_id is null and not c.is_deleted and not b.added_privately
    and s.is_deleted=c.is_private
    and not exists(select 1 from public.shop_post_brands other where other.sighting_id=s.id)
)
update public.shop_post_brands b set sighting_id=m.id
from candidates m where m.matches=1 and m.posts=1
  and b.post_id=m.post_id and b.brand_id=m.brand_id and b.sighting_id is null;

-- BEFORE INSERT also logged attempted inserts on conflict. Their entity_id
-- differs from the existing listing's ID, so verify the payload as well.
with matches as (
  select h.id,b.post_id,count(*) over(partition by h.id) as posts
  from public.shop_post_brands b
  join public.shop_comments c on c.id=b.post_id
  join public.sightings s on s.id=b.sighting_id and s.user_id=c.user_id
  join public.shop_brands r on r.id=s.shop_brand_id and r.shop_id=c.shop_id and r.brand_id=b.brand_id
  join public.change_histories h on h.entity_type='shop_brand' and h.changed_by=c.user_id
    and coalesce(h.after_data->>'shop_id',h.before_data->>'shop_id')=c.shop_id::text
    and h.after_data->>'brand_id'=b.brand_id::text
    and h.reason is null and h.action in ('create','update')
    and (h.created_at=s.created_at or
      (h.created_at=s.updated_at and h.created_at=c.updated_at and h.action='update'
       and (h.before_data-array['first_seen_at','last_seen_at','updated_at'])
          =(h.after_data-array['first_seen_at','last_seen_at','updated_at'])))
  where not c.is_deleted
)
insert into saketan_private.ledger_history(history_id,post_id)
select id,post_id from matches where posts=1;

-- Scope this tag to the ledger's own confirmation writes. Never infer future
-- links from who edited the listing or when.
create function saketan_private.track_ledger_history() returns trigger
language plpgsql security definer set search_path='' as $$
declare post uuid := nullif(current_setting('saketan.ledger_post',true),'')::uuid;
begin
  if post is not null and new.changed_by is not null and exists(
    select 1 from public.shop_comments c where c.id=post and c.user_id=new.changed_by
      and c.shop_id::text=new.after_data->>'shop_id'
  ) then
    insert into saketan_private.ledger_history(history_id,post_id) values(new.id,post);
  end if;
  return new;
end $$;
revoke execute on function saketan_private.track_ledger_history() from public,anon,authenticated;
create trigger track_ledger_history after insert on public.change_histories
  for each row when (new.entity_type='shop_brand') execute function saketan_private.track_ledger_history();

-- Keep the audit trail immutable except for removing authorship. Even in the
-- redaction scope no dates, actions, IDs or listing values can be changed.
create or replace function public.immutable_history() returns trigger
language plpgsql set search_path='' as $$
begin
  if tg_op='UPDATE' then
    if current_setting('saketan.account_transfer',true)='true'
      and (to_jsonb(new)-'changed_by')=(to_jsonb(old)-'changed_by')
    then return new; end if;
    if pg_trigger_depth()>1
      and current_setting('saketan.account_deletion',true)='true'
      and (to_jsonb(new)-array['changed_by','before_data','after_data','reason','deleted_editor_was_admin'])
        =(to_jsonb(old)-array['changed_by','before_data','after_data','reason','deleted_editor_was_admin'])
    then return new; end if;
    if old.entity_type='shop_brand' and current_setting('saketan.redact_ledger',true)='true'
      and (to_jsonb(new)-array['changed_by','before_data','after_data','reason'])
        =(to_jsonb(old)-array['changed_by','before_data','after_data','reason'])
      and ((new.changed_by is not distinct from old.changed_by and new.reason is not distinct from old.reason)
        or (new.changed_by is null and new.reason='匿名での銘柄追加'))
      and (new.before_data is not distinct from old.before_data
        or new.before_data=jsonb_set(old.before_data,'{created_by}','null',false))
      and (new.after_data is not distinct from old.after_data
        or new.after_data=jsonb_set(old.after_data,'{created_by}','null',false))
    then return new; end if;
  end if;
  raise exception '履歴は編集・削除できません' using errcode='42501';
end $$;

create function saketan_private.redact_ledger_history(p_post uuid) returns void
language plpgsql security definer set search_path='' as $$
declare
  actor uuid;
  created_ids uuid[];
  previous_redaction text := current_setting('saketan.redact_ledger',true);
  previous_transfer text := current_setting('saketan.account_transfer',true);
begin
  select user_id into actor from public.shop_comments where id=p_post and is_private;
  if actor is null then return; end if;
  select array_agg(h.entity_id) into created_ids
  from saketan_private.ledger_history l join public.change_histories h on h.id=l.history_id
  where l.post_id=p_post and h.action='create' and h.changed_by=actor;

  -- A later editor's snapshot can still carry the original creator. Remove
  -- only that field; keep their own attribution and the store's listing.
  if created_ids is not null then
    perform set_config('saketan.account_transfer','true',true);
    update public.shop_brands set created_by=null where id=any(created_ids) and created_by=actor;
    perform set_config('saketan.account_transfer',coalesce(previous_transfer,''),true);
  end if;
  perform set_config('saketan.redact_ledger','true',true);
  update public.change_histories h set changed_by=null,reason='匿名での銘柄追加'
  from saketan_private.ledger_history l
  where l.post_id=p_post and l.history_id=h.id and h.changed_by=actor;
  if created_ids is not null then
    update public.change_histories set
      before_data=jsonb_set(before_data,'{created_by}','null',false),
      after_data=jsonb_set(after_data,'{created_by}','null',false)
    where entity_type='shop_brand' and entity_id=any(created_ids)
      and (before_data->>'created_by' is not null or after_data->>'created_by' is not null);
  end if;
  perform set_config('saketan.redact_ledger',coalesce(previous_redaction,''),true);
end $$;
revoke execute on function saketan_private.redact_ledger_history(uuid) from public,anon,authenticated;

-- Posts already made private under the previous release.
select saketan_private.redact_ledger_history(id) from public.shop_comments where is_private;
update public.shop_post_brands b set sighting_id=null from public.shop_comments c
where c.id=b.post_id and c.is_private and b.sighting_id is not null;

create or replace function public.assert_change_quota(p_max integer) returns void
language plpgsql security definer set search_path='' as $$
declare recent_count integer;
begin
  if auth.uid() is null then
    raise exception '操作ユーザーを確認できません' using errcode='42501';
  end if;

  -- Signed-in users can make repeated changes. Anonymous sessions remain rate-limited.
  if not public.is_anonymous_user() then
    return;
  end if;

  p_max := least(p_max, 10);

  select count(*)::integer into recent_count
  from public.change_histories
  where changed_by=auth.uid()
    and created_at>now()-interval '1 hour'
    and coalesce(reason,'') not like '取扱銘柄一括コピー:%';
  -- Anonymous listings have no public author. Count them privately instead.
  recent_count := recent_count + (
    select count(*) from public.shop_comments c join public.shop_post_brands b on b.post_id=c.id
    where c.user_id=auth.uid() and c.created_at>now()-interval '1 hour' and b.added_privately
  );
  -- A public confirmation still counts after its author is redacted.
  recent_count := recent_count + (
    select count(*) from saketan_private.ledger_history l
    join public.shop_comments c on c.id=l.post_id
    join public.change_histories h on h.id=l.history_id
    where c.user_id=auth.uid() and h.changed_by is null and h.created_at>now()-interval '1 hour'
  );
  if recent_count>=p_max then
    raise exception '短時間の変更回数が上限に達しました。時間をおいてお試しください'
      using errcode='P0001';
  end if;
end $$;

create or replace function public.record_shop_post(p_id uuid,p_shop_id uuid,p_is_visited boolean,p_brand_ids uuid[],p_comment text,p_is_private boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  previous_post text := current_setting('saketan.ledger_post',true);
  actor uuid := auth.uid(); selected_brand uuid; confirmation uuid; anonymous boolean := public.is_anonymous_user();
  added boolean := false;
  posted_at timestamptz := now();
  shop_retry_at timestamptz; site_retry_at timestamptz; retry_seconds integer;
begin
  if actor is null then raise insufficient_privilege; end if;
  if p_is_private is null or p_id is null or p_is_visited is null or p_brand_ids is null or array_position(p_brand_ids,null) is not null
    or length(trim(coalesce(p_comment,'')))>1000
    or (not p_is_visited and cardinality(p_brand_ids)=0 and length(trim(coalesce(p_comment,'')))=0)
  then raise exception '入力内容を確認してください'; end if;

  perform pg_advisory_xact_lock(hashtextextended('shop-post:'||p_id::text,0));
  if exists(select 1 from public.shop_comments where id=p_id) then
    if exists(select 1 from public.shop_comments where id=p_id and user_id=actor and shop_id=p_shop_id
      and is_private=p_is_private and is_visited=p_is_visited and comment=trim(coalesce(p_comment,'')))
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
  insert into public.shop_comments(id,shop_id,user_id,comment,commented_on,is_visited,posted_anonymously,created_at,is_private)
  values(p_id,p_shop_id,actor,trim(coalesce(p_comment,'')),(posted_at at time zone 'Asia/Tokyo')::date,p_is_visited,anonymous,posted_at,p_is_private);
  perform set_config('saketan.ledger_post',p_id::text,true);
  for selected_brand in select distinct b from unnest(p_brand_ids) b order by b loop
    if p_is_private then
      perform 1 from public.brands where id=selected_brand and is_active for share;
      if not found then raise exception '銘柄が見つかりません'; end if;
      added := saketan_private.add_missing_ledger_brand(p_shop_id,selected_brand);
    else
      confirmation := public.post_sighting(p_shop_id,selected_brand,(now() at time zone 'Asia/Tokyo')::date,null);
    end if;
    insert into public.shop_post_brands(post_id,brand_id,sighting_id,added_privately)
    values(p_id,selected_brand,confirmation,added);
  end loop;
  perform set_config('saketan.ledger_post',coalesce(previous_post,''),true);
  return p_id;
end $$;

create or replace function public.edit_shop_comment_date(
  p_id uuid,p_commented_on date
) returns uuid language plpgsql security definer set search_path='' as $$
declare
  previous_post text := current_setting('saketan.ledger_post',true);
  target public.shop_comments;
  confirmation record;
begin
  if auth.uid() is null then raise insufficient_privilege; end if;
  if p_commented_on is null or p_commented_on>(now() at time zone 'Asia/Tokyo')::date then
    raise exception '記帳日は今日以前の日付を指定してください';
  end if;
  select * into target from public.shop_comments where id=p_id and not is_deleted for update;
  if target.id is null then raise exception '記帳が見つかりません'; end if;
  if target.user_id is distinct from auth.uid() and (target.is_private or not public.is_admin()) then
    raise insufficient_privilege;
  end if;
  if target.commented_on is distinct from p_commented_on then
    -- Only edit confirmations linked to this entry. Older unlinked records
    -- cannot safely be attributed to a particular entry.
    perform set_config('saketan.ledger_post',p_id::text,true);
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
    perform set_config('saketan.ledger_post',coalesce(previous_post,''),true);
    update public.shop_comments set commented_on=p_commented_on,updated_at=now() where id=p_id;
  end if;
  return p_id;
end $$;

create or replace function public.edit_my_shop_post(
  p_id uuid,p_comment text,p_is_visited boolean,p_is_private boolean,p_was_private boolean
) returns uuid language plpgsql security definer set search_path='' as $$
declare
  previous_post text := current_setting('saketan.ledger_post',true);
  target public.shop_comments;
  linked record;
  confirmation uuid;
begin
  if auth.uid() is null then raise insufficient_privilege; end if;
  select * into target from public.shop_comments
    where id=p_id and user_id=auth.uid() and not is_deleted for update;
  if not found then raise insufficient_privilege; end if;
  if target.is_private is distinct from p_was_private then
    raise exception '公開設定が変わりました。再読み込みしてください。';
  end if;
  if p_is_visited is null or p_is_private is null or p_comment is null
     or length(trim(p_comment))>1000 or (not p_is_visited and trim(p_comment)=''
       and not exists(select 1 from public.shop_post_brands where post_id=p_id))
  then raise exception '入力内容を確認してください'; end if;

  if target.is_private is distinct from p_is_private then
    perform set_config('saketan.ledger_post',p_id::text,true);
    for linked in select brand_id,sighting_id from public.shop_post_brands
      where post_id=p_id order by brand_id for update
    loop
      if p_is_private then
        -- Never infer a link for legacy entries, or remove the shop's listing.
        perform public.edit_sighting(s.id,s.observed_at,s.comment,true)
        from public.sightings s join public.shop_brands r on r.id=s.shop_brand_id
        where s.id=linked.sighting_id and not s.is_deleted and s.user_id=target.user_id
          and r.shop_id=target.shop_id and r.brand_id=linked.brand_id;
        confirmation := null;
      else
        confirmation := public.post_sighting(target.shop_id,linked.brand_id,target.commented_on,null);
      end if;
      update public.shop_post_brands set sighting_id=confirmation
        where post_id=p_id and brand_id=linked.brand_id;
    end loop;
    perform set_config('saketan.ledger_post',coalesce(previous_post,''),true);
  end if;

  update public.shop_comments set comment=trim(p_comment),is_visited=p_is_visited,
    is_private=p_is_private, updated_at=now() where id=p_id;
  if p_is_private and not target.is_private then
    perform saketan_private.redact_ledger_history(p_id);
  end if;
  return p_id;
end $$;

notify pgrst,'reload schema';
