-- Public reads (including older clients and latest/count queries) must never
-- include private entries. Personal reads are scoped to auth.uid() below.
alter table public.shop_comments add column is_private boolean not null default false;
alter policy read_shop_comments on public.shop_comments
  using (not is_private and (not is_deleted or user_id=auth.uid() or public.is_admin()));

create or replace function public.is_admin_shop_message(p_post_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from public.shop_comments p
    join public.users u on u.id=p.user_id
    where p.id=p_post_id and not p.is_private and not p.is_deleted and not p.is_visited
      and u.role='admin'
      and not exists (
        select 1 from public.shop_post_brands pb where pb.post_id=p.id
      )
  );
$$;

create function public.my_ledger_posts(
  p_has_footprint boolean, p_has_brands boolean, p_exclude_admin_messages boolean
) returns setof public.shop_comments
language sql stable security definer set search_path='' as $$
  select p.* from public.shop_comments p
  where p.user_id=auth.uid() and not p.is_deleted
    and ((not p_has_footprint and not p_has_brands)
      or (p_has_footprint and p.is_visited)
      or (p_has_brands and exists (
        select 1 from public.shop_post_brands pb where pb.post_id=p.id)))
    and (not p_exclude_admin_messages or not public.is_admin_shop_message(p.id));
$$;
revoke execute on function public.my_ledger_posts(boolean,boolean,boolean) from public,anon;
grant execute on function public.my_ledger_posts(boolean,boolean,boolean) to authenticated;

-- PostgREST embeds the brand rows separately, subject to their own RLS.
create function saketan_private.my_private_post_ids() returns setof uuid
language sql stable security definer set search_path='' as $$
  select id from public.shop_comments where is_private and not is_deleted and user_id=auth.uid();
$$;
revoke execute on function saketan_private.my_private_post_ids() from public,anon;
grant execute on function saketan_private.my_private_post_ids() to authenticated;
create policy own_private_post_brands on public.shop_post_brands for select to authenticated
  using (post_id in (select saketan_private.my_private_post_ids()));

alter function public.my_footprint_shop_ids() security definer;
create or replace function public.search_shops_by_footprint(
  p_visit_filter text,p_brand_id uuid default null,p_south double precision default -90,
  p_north double precision default 90,p_west double precision default -180,p_east double precision default 180
) returns setof public.shops language sql stable security invoker set search_path='' as $$
  select s.* from public.search_shops('',p_brand_id,p_south,p_north,p_west,p_east) s
  where auth.uid() is not null
    and case p_visit_filter
      when 'visited' then exists(select 1 from public.my_footprint_shop_ids() v where v.shop_id=s.id)
      when 'unvisited' then not exists(select 1 from public.my_footprint_shop_ids() v where v.shop_id=s.id)
      else false end;
$$;

-- Anonymous additions share only the listing, never a sighting or its author.
alter table public.shop_post_brands add column added_privately boolean not null default false;

create or replace function public.audit_master() returns trigger
language plpgsql security definer set search_path='' as $$
declare previous jsonb; current_data jsonb; verb text; kind text;
  anonymous_add boolean := tg_table_name='shop_brands' and current_setting('saketan.private_brand',true)='true';
begin
  if current_setting('saketan.account_transfer',true)='true' then
    return new;
  end if;
  -- A derived count is not an edit to the brand master or its SEO timestamp.
  if tg_table_name='brands' and tg_op='UPDATE' then
    if new.carrying_shop_count is distinct from old.carrying_shop_count
      and (to_jsonb(new)-'carrying_shop_count')=(to_jsonb(old)-'carrying_shop_count')
    then return new; end if;
  end if;
  new.updated_at=now();
  if auth.uid() is null then return new; end if;
  current_data=to_jsonb(new)-'carrying_shop_count';
  previous=case when tg_op='UPDATE' then to_jsonb(old)-'carrying_shop_count' else null end;
  if previous is not null
    and (previous-'updated_at')=(current_data-'updated_at')
    and coalesce(current_setting('saketan.restore',true),'')<>'true'
  then return new; end if;
  kind=case tg_table_name
    when 'breweries' then 'brewery'
    when 'brands' then 'brand'
    when 'shops' then 'shop'
    else 'shop_brand'
  end;
  verb=case
    when current_setting('saketan.restore',true)='true' then 'restore'
    when tg_op='INSERT' then 'create'
    when tg_table_name<>'shop_brands' and old.is_active and not new.is_active then 'deactivate'
    else 'update'
  end;
  insert into public.change_histories(
    entity_type,entity_id,action,before_data,after_data,changed_by,reason
  ) values(
    kind,new.id,verb,previous,current_data,
    case when anonymous_add then null else auth.uid() end,
    case when anonymous_add then '匿名での銘柄追加' else nullif(current_setting('saketan.reason',true),'') end
  );
  return new;
end $$;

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
  if recent_count>=p_max then
    raise exception '短時間の変更回数が上限に達しました。時間をおいてお試しください'
      using errcode='P0001';
  end if;
end $$;

create function saketan_private.add_missing_ledger_brand(p_shop_id uuid,p_brand_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare previous_flag text := current_setting('saketan.private_brand',true);
  added boolean;
begin
  if exists (select 1 from public.shop_brands where shop_id=p_shop_id and brand_id=p_brand_id
    and status in ('available','unavailable')) then return false; end if;
  perform public.assert_change_quota(10);
  perform set_config('saketan.private_brand','true',true);
  -- The audit trigger runs BEFORE INSERT, so don't attempt an insert on
  -- previously removed listings. Each addition should have one history row.
  merge into public.shop_brands b
  using (values (p_shop_id,p_brand_id)) as src(shop_id,brand_id)
  on b.shop_id=src.shop_id and b.brand_id=src.brand_id
  when matched and b.status in ('removed','incorrect') then
    update set is_active=true,status='available'
  when not matched then
    insert(shop_id,brand_id,created_by) values(src.shop_id,src.brand_id,null);
  added := found;
  perform set_config('saketan.private_brand',coalesce(previous_flag,''),true);
  return added;
end $$;
revoke execute on function saketan_private.add_missing_ledger_brand(uuid,uuid) from public,anon,authenticated;

-- Keep the old public signatures available. Private writes explicitly require
-- the new overload, so an older DB cannot accidentally publish a private post.
create or replace function public.record_shop_post(p_id uuid,p_shop_id uuid,p_is_visited boolean,p_brand_ids uuid[],p_comment text,p_is_private boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); selected_brand uuid; confirmation uuid; anonymous boolean := public.is_anonymous_user();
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
  return p_id;
end $$;
revoke execute on function public.record_shop_post(uuid,uuid,boolean,uuid[],text,boolean) from public,anon,authenticated;

create or replace function public.record_shop_post(p_id uuid,p_shop_id uuid,p_is_visited boolean,p_brand_ids uuid[],p_comment text)
returns uuid language sql security definer set search_path='' as $$
  select public.record_shop_post(p_id,p_shop_id,p_is_visited,p_brand_ids,p_comment,false);
$$;

create or replace function public.record_shop_post_with_progress(
  p_id uuid,p_shop_id uuid,p_is_visited boolean,p_brand_ids uuid[],p_comment text,p_is_private boolean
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
  perform public.record_shop_post(p_id,p_shop_id,p_is_visited,p_brand_ids,p_comment,p_is_private);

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
revoke execute on function public.record_shop_post_with_progress(uuid,uuid,boolean,uuid[],text,boolean) from public,anon;
grant execute on function public.record_shop_post_with_progress(uuid,uuid,boolean,uuid[],text,boolean) to authenticated;

create or replace function public.record_shop_post_with_progress(
  p_id uuid,p_shop_id uuid,p_is_visited boolean,p_brand_ids uuid[],p_comment text
) returns jsonb language sql security definer set search_path='' as $$
  select public.record_shop_post_with_progress(p_id,p_shop_id,p_is_visited,p_brand_ids,p_comment,false);
$$;

-- Keep existing deletion and date handling, but disallow even moderators
-- from modifying private entries owned by someone else.
create or replace function public.edit_shop_comment(
  p_id uuid,p_comment text,p_delete boolean default false
) returns uuid language plpgsql security definer set search_path='' as $$
declare target public.shop_comments; confirmation record;
begin
  if auth.uid() is null then raise insufficient_privilege; end if;
  select * into target from public.shop_comments where id=p_id for update;
  if target.id is null then raise exception 'コメントが見つかりません' using errcode='P0001'; end if;
  if target.user_id is distinct from auth.uid() and (target.is_private or not public.is_admin()) then raise insufficient_privilege; end if;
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

create or replace function public.edit_shop_comment_date(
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
  if target.user_id is distinct from auth.uid() and (target.is_private or not public.is_admin()) then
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

create function public.edit_my_shop_post(
  p_id uuid,p_comment text,p_is_visited boolean,p_is_private boolean,p_was_private boolean
) returns uuid language plpgsql security definer set search_path='' as $$
declare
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
  end if;

  update public.shop_comments set comment=trim(p_comment),is_visited=p_is_visited,
    is_private=p_is_private, updated_at=now() where id=p_id;
  return p_id;
end $$;
revoke execute on function public.edit_my_shop_post(uuid,text,boolean,boolean,boolean) from public,anon;
grant execute on function public.edit_my_shop_post(uuid,text,boolean,boolean,boolean) to authenticated;

-- Keeping public comments on account deletion must not retain private text.
create or replace function saketan_private.remove_account_data() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform set_config('saketan.account_deletion','true',true);
  perform set_config('saketan.account_transfer','true',true);

  if current_setting('saketan.keep_comments_for',true)=old.id::text then
    update public.shop_comments set user_id=null,posted_anonymously=true
      where user_id=old.id and not is_deleted and not is_private;
  end if;
  delete from public.shop_comments where user_id=old.id;
  update public.sightings set user_id=null,comment=null where user_id=old.id;

  update public.brand_applications application set reason=null
    from public.brands brand
    where brand.id=application.brand_id and brand.created_by=old.id;
  update public.brand_applications set reviewed_by=null where reviewed_by=old.id;
  update public.breweries set created_by=null where created_by=old.id;
  update public.brands set created_by=null where created_by=old.id;
  update public.shops set created_by=null where created_by=old.id;
  update public.shop_brands set created_by=null where created_by=old.id;

  update public.change_histories
  set deleted_editor_was_admin=case when changed_by=old.id then old.role='admin' else deleted_editor_was_admin end,
      reason=case when changed_by=old.id then null else reason end,
      changed_by=nullif(changed_by,old.id),
      before_data=case when before_data->>'created_by'=old.id::text
        then before_data-'created_by' else before_data end,
      after_data=case when after_data->>'created_by'=old.id::text
        then after_data-'created_by' else after_data end
  where changed_by=old.id
    or before_data->>'created_by'=old.id::text
    or after_data->>'created_by'=old.id::text;

  perform set_config('saketan.account_transfer','false',true);
  perform set_config('saketan.account_deletion','false',true);
  return old;
end $$;

notify pgrst, 'reload schema';
