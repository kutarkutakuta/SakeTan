-- Change the attribution on existing history, never log a visibility switch.
set local lock_timeout='5s';
lock table public.shop_comments in share row exclusive mode;

-- Older private-first additions were omitted from ledger_history. Only
-- recover a unique anonymous addition at the exact transaction timestamp.
with candidates as (
  select b.post_id,b.brand_id,h.id,
    count(*) over(partition by b.post_id,b.brand_id) as matches,
    count(*) over(partition by h.id) as posts
  from public.shop_post_brands b
  join public.shop_comments c on c.id=b.post_id
  join public.change_histories h on h.entity_type='shop_brand'
    and coalesce(h.after_data->>'shop_id',h.before_data->>'shop_id')=c.shop_id::text
    and h.after_data->>'brand_id'=b.brand_id::text
    and h.changed_by is null and h.reason='匿名での銘柄追加'
    and (h.created_at=c.created_at or (c.updated_at<=c.created_at and h.created_at=c.updated_at))
  where b.added_privately and not c.is_deleted and c.user_id is not null
    and not exists (select 1 from saketan_private.ledger_history l where l.history_id=h.id)
)
insert into saketan_private.ledger_history(history_id,post_id)
select id,post_id from candidates where matches=1 and posts=1;

create or replace function saketan_private.track_ledger_history() returns trigger
language plpgsql security definer set search_path='' as $$
declare post uuid := nullif(current_setting('saketan.ledger_post',true),'')::uuid;
begin
  if post is not null and exists(
    select 1 from public.shop_comments c where c.id=post and c.user_id=auth.uid()
      and (new.changed_by=c.user_id or (c.is_private and new.changed_by is null
        and new.reason='匿名での銘柄追加' and current_setting('saketan.private_brand',true)='true'))
      and c.shop_id::text=new.after_data->>'shop_id'
  ) then
    insert into saketan_private.ledger_history(history_id,post_id) values(new.id,post);
  end if;
  return new;
end $$;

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
    -- Only the owner may re-attribute this exact anonymous ledger row.
    -- The public listing and historical snapshots retain no private creator ID.
    if old.entity_type='shop_brand' and old.changed_by is null
      and old.reason='匿名での銘柄追加' and new.reason is null and new.changed_by=auth.uid()
      and (to_jsonb(new)-array['changed_by','reason'])=(to_jsonb(old)-array['changed_by','reason'])
      and exists (
        select 1 from saketan_private.ledger_history l
        join public.shop_comments c on c.id=l.post_id
        where l.history_id=old.id and c.user_id=new.changed_by and not c.is_private and not c.is_deleted
      )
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
  -- Private additions and redacted confirmations now share the same link.
  -- Count each history row once, regardless of the current visibility.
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

create or replace function public.audit_master() returns trigger
language plpgsql security definer set search_path='' as $$
declare previous jsonb; current_data jsonb; verb text; kind text;
  anonymous_add boolean := tg_table_name='shop_brands' and current_setting('saketan.private_brand',true)='true';
begin
  if current_setting('saketan.account_transfer',true)='true' then
    return new;
  end if;
  -- Visibility only changes which confirmations contribute to the date range.
  -- Never suppress a real listing edit, even inside the same transaction.
  if tg_table_name='shop_brands' and tg_op='UPDATE'
    and current_setting('saketan.ledger_visibility',true)='true'
    and (to_jsonb(old)-array['first_seen_at','last_seen_at'])=
        (to_jsonb(new)-array['first_seen_at','last_seen_at'])
  then return new; end if;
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

create or replace function public.edit_my_shop_post(
  p_id uuid,p_comment text,p_is_visited boolean,p_is_private boolean,p_was_private boolean
) returns uuid language plpgsql security definer set search_path='' as $$
declare
  previous_flag text := current_setting('saketan.ledger_visibility',true);
  target public.shop_comments;
  linked record;
  confirmation uuid;
  listing uuid;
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
    perform set_config('saketan.ledger_visibility','true',true);
    for linked in select brand_id,sighting_id from public.shop_post_brands
      where post_id=p_id order by brand_id for update
    loop
      -- Do not upsert the listing: that would log another addition and
      -- could undo a later editor's change to the stock status.
      select id into listing from public.shop_brands
        where shop_id=target.shop_id and brand_id=linked.brand_id for update;
      if not found then continue; end if;
      confirmation := linked.sighting_id;
      if confirmation is null and not p_is_private then
        -- First publication of a private entry. Start hidden, then use
        -- the same date recalculation as a re-publication.
        insert into public.sightings(shop_brand_id,user_id,observed_at,is_deleted)
          values(listing,target.user_id,target.commented_on,true) returning id into confirmation;
        update public.shop_post_brands set sighting_id=confirmation
          where post_id=p_id and brand_id=linked.brand_id;
      end if;
      if confirmation is not null then
        perform public.edit_sighting(s.id,target.commented_on,s.comment,p_is_private)
        from public.sightings s where s.id=confirmation and s.user_id=target.user_id
          and s.shop_brand_id=listing and s.is_deleted is distinct from p_is_private;
      end if;
    end loop;
    perform set_config('saketan.ledger_visibility',coalesce(previous_flag,''),true);
  end if;

  update public.shop_comments set comment=trim(p_comment),is_visited=p_is_visited,
    is_private=p_is_private, updated_at=now() where id=p_id;
  if p_is_private and not target.is_private then
    perform saketan_private.redact_ledger_history(p_id);
  elsif not p_is_private and target.is_private then
    update public.change_histories h set changed_by=target.user_id,reason=null
    from saketan_private.ledger_history l
    where l.post_id=p_id and h.id=l.history_id and h.changed_by is null
      and h.entity_type='shop_brand' and h.reason='匿名での銘柄追加';
  end if;
  return p_id;
end $$;

-- Keep one group per ledger operation in both history views and in the
-- detail popup. The private post key never leaves the database. Ordinary
-- edits continue to group by author, target, operation and day.
create or replace function public.history_feed_operation_page(
  p_day date,
  p_entity_type text default null,
  p_entity_id uuid default null,
  p_shop_id uuid default null,
  p_actor text default 'all',
  p_offset integer default 0,
  p_limit integer default 30
) returns table(
  id uuid,entity_type text,entity_id uuid,action text,
  before_data jsonb,after_data jsonb,created_at timestamptz,reason text,
  user_name text,changed_by uuid,last_id uuid,last_created_at timestamptz,
  group_count bigint,group_operation text,day_count bigint,total_count bigint,group_total bigint
)
language sql stable security definer set search_path='' as $$
  with visible as (
    select h.id,h.created_at,h.entity_type,
      saketan_private.history_operation_category(h.entity_type,h.action,h.before_data,h.after_data) as operation,
      case when h.entity_type='shop_brand' then coalesce(h.after_data->>'shop_id',h.before_data->>'shop_id',h.entity_id::text)
           else h.entity_id::text end as target,
      coalesce('post:'||l.post_id::text,'user:'||h.changed_by::text,'history:'||h.id::text) as actor
    from public.change_histories h
    left join saketan_private.ledger_history l on l.history_id=h.id
    left join public.users editor on editor.id=h.changed_by
    where h.created_at >= (p_day::timestamp at time zone 'Asia/Tokyo')
      and h.created_at < ((p_day+1)::timestamp at time zone 'Asia/Tokyo')
      and (p_actor='all' or (p_actor='non_admin' and not coalesce(editor.role='admin',h.deleted_editor_was_admin))
        or (p_actor='self' and h.changed_by=auth.uid()))
      and not (
        h.entity_type='shop_brand' and h.action='update'
        and h.before_data is not null and h.after_data is not null
        and (h.before_data-array['first_seen_at','last_seen_at','updated_at'])
            =(h.after_data-array['first_seen_at','last_seen_at','updated_at'])
      )
      and (p_entity_type is null or h.entity_type=p_entity_type)
      and (p_entity_id is null or h.entity_id=p_entity_id)
      and (p_shop_id is null or (h.entity_type='shop' and h.entity_id=p_shop_id)
        or (h.entity_type='shop_brand' and coalesce(h.after_data->>'shop_id',h.before_data->>'shop_id')=p_shop_id::text))
  ), grouped as (
    select (array_agg(v.id order by v.created_at desc,v.id))[1] as first_id,
      (array_agg(v.id order by v.created_at,v.id desc))[1] as last_id,
      max(v.created_at) as first_time,min(v.created_at) as last_time,
      count(*) as group_count,v.operation as group_operation
    from visible v group by v.entity_type,v.target,v.actor,v.operation
  ), counted as (
    select g.*,sum(g.group_count) over ()::bigint as total_count,count(*) over () as group_total
    from grouped g
  ), page as materialized (
    select * from counted c order by c.first_time desc,c.first_id
    offset greatest(coalesce(p_offset,0),0)
    limit least(greatest(coalesce(p_limit,30),1),100)
  )
  select h.id,h.entity_type,h.entity_id,h.action,h.before_data,h.after_data,h.created_at,
    case when h.changed_by is null and h.reason='匿名での銘柄追加' then null else h.reason end,
    case when h.changed_by is null and h.reason='匿名での銘柄追加' then '匿名'
      else coalesce(editor.name,'削除済みユーザー') end,h.changed_by,p.last_id,p.last_time,
    p.group_count,p.group_operation,p.total_count,p.total_count,p.group_total
  from page p join public.change_histories h on h.id=p.first_id
  left join public.users editor on editor.id=h.changed_by
  order by p.first_time desc,p.first_id
$$;

create or replace function public.history_feed_scoped_operation_page(
  p_entity_type text default null,
  p_entity_id uuid default null,
  p_shop_id uuid default null,
  p_actor text default 'all',
  p_offset integer default 0,
  p_limit integer default 30
) returns table(
  id uuid,entity_type text,entity_id uuid,action text,
  before_data jsonb,after_data jsonb,created_at timestamptz,reason text,
  user_name text,changed_by uuid,last_id uuid,last_created_at timestamptz,
  group_count bigint,group_operation text,day_count bigint,total_count bigint,group_total bigint
)
language sql stable security definer set search_path='' as $$
  with visible as (
    select h.id,h.created_at,h.entity_type, (h.created_at at time zone 'Asia/Tokyo')::date as day,
      saketan_private.history_operation_category(h.entity_type,h.action,h.before_data,h.after_data) as operation,
      case when h.entity_type='shop_brand' then coalesce(h.after_data->>'shop_id',h.before_data->>'shop_id',h.entity_id::text)
           else h.entity_id::text end as target,
      coalesce('post:'||l.post_id::text,'user:'||h.changed_by::text,'history:'||h.id::text) as actor
    from public.change_histories h
    left join saketan_private.ledger_history l on l.history_id=h.id
    left join public.users editor on editor.id=h.changed_by
    where (p_entity_id is not null or p_shop_id is not null)

      and (p_actor='all' or (p_actor='non_admin' and not coalesce(editor.role='admin',h.deleted_editor_was_admin))
        or (p_actor='self' and h.changed_by=auth.uid()))
      and not (
        h.entity_type='shop_brand' and h.action='update'
        and h.before_data is not null and h.after_data is not null
        and (h.before_data-array['first_seen_at','last_seen_at','updated_at'])
            =(h.after_data-array['first_seen_at','last_seen_at','updated_at'])
      )
      and (p_entity_type is null or h.entity_type=p_entity_type)
      and (p_entity_id is null or h.entity_id=p_entity_id)
      and (p_shop_id is null or (h.entity_type='shop' and h.entity_id=p_shop_id)
        or (h.entity_type='shop_brand' and coalesce(h.after_data->>'shop_id',h.before_data->>'shop_id')=p_shop_id::text))
  ), grouped as (
    select (array_agg(v.id order by v.created_at desc,v.id))[1] as first_id,
      (array_agg(v.id order by v.created_at,v.id desc))[1] as last_id,
      max(v.created_at) as first_time,min(v.created_at) as last_time,
      count(*) as group_count,v.operation as group_operation,v.day
    from visible v group by v.day,v.entity_type,v.target,v.actor,v.operation
  ), counted as (
    select g.*,sum(g.group_count) over (partition by g.day)::bigint as day_count,sum(g.group_count) over ()::bigint as total_count,count(*) over () as group_total
    from grouped g
  ), page as materialized (
    select * from counted c order by c.first_time desc,c.first_id
    offset greatest(coalesce(p_offset,0),0)
    limit least(greatest(coalesce(p_limit,30),1),100)
  )
  select h.id,h.entity_type,h.entity_id,h.action,h.before_data,h.after_data,h.created_at,
    case when h.changed_by is null and h.reason='匿名での銘柄追加' then null else h.reason end,
    case when h.changed_by is null and h.reason='匿名での銘柄追加' then '匿名'
      else coalesce(editor.name,'削除済みユーザー') end,h.changed_by,p.last_id,p.last_time,
    p.group_count,p.group_operation,p.day_count,p.total_count,p.group_total
  from page p join public.change_histories h on h.id=p.first_id
  left join public.users editor on editor.id=h.changed_by
  order by p.first_time desc,p.first_id
$$;

create or replace function public.history_operation_group_details(
  p_first_id uuid,p_last_id uuid,p_offset integer default 0,p_limit integer default 20,
  p_entity_type text default null,p_entity_id uuid default null
) returns table(
  id uuid,entity_type text,entity_id uuid,action text,
  before_data jsonb,after_data jsonb,created_at timestamptz,reason text,user_name text
)
language sql stable security definer set search_path='' as $$
  with bounds as (
    select f.id as first_id,f.created_at as first_time,l.id as last_id,l.created_at as last_time,
      f.changed_by,f.entity_type,link.post_id,
      saketan_private.history_operation_category(f.entity_type,f.action,f.before_data,f.after_data) as operation,
      case when f.entity_type='shop_brand' then coalesce(f.after_data->>'shop_id',f.before_data->>'shop_id',f.entity_id::text)
           else f.entity_id::text end as target
    from public.change_histories f
    left join saketan_private.ledger_history link on link.history_id=f.id
    cross join public.change_histories l
    where f.id=p_first_id and l.id=p_last_id
      and (f.created_at at time zone 'Asia/Tokyo')::date=(l.created_at at time zone 'Asia/Tokyo')::date
  ), page as materialized (
    select h.id,h.created_at from bounds b join public.change_histories h
      on h.entity_type=b.entity_type and h.created_at>=b.last_time and h.created_at<=b.first_time
      and (h.created_at<b.first_time or (h.created_at=b.first_time and h.id>=b.first_id))
      and (h.created_at>b.last_time or (h.created_at=b.last_time and h.id<=b.last_id))
      and (b.post_id is not null or h.changed_by=b.changed_by or (b.changed_by is null and h.id=b.first_id))
      and (case when h.entity_type='shop_brand' then coalesce(h.after_data->>'shop_id',h.before_data->>'shop_id',h.entity_id::text)
           else h.entity_id::text end)=b.target
      and saketan_private.history_operation_category(h.entity_type,h.action,h.before_data,h.after_data)=b.operation
    left join saketan_private.ledger_history link on link.history_id=h.id
    where link.post_id is not distinct from b.post_id
      and (p_entity_type is null or h.entity_type=p_entity_type)
      and (p_entity_id is null or h.entity_id=p_entity_id)
      and not (
        h.entity_type='shop_brand' and h.action='update'
        and h.before_data is not null and h.after_data is not null
        and (h.before_data-array['first_seen_at','last_seen_at','updated_at'])
            =(h.after_data-array['first_seen_at','last_seen_at','updated_at'])
      )
    order by h.created_at desc,h.id
    offset greatest(coalesce(p_offset,0),0)
    limit least(greatest(coalesce(p_limit,20),1),100)
  )
  select h.id,h.entity_type,h.entity_id,h.action,h.before_data,h.after_data,h.created_at,
    case when h.changed_by is null and h.reason='匿名での銘柄追加' then null else h.reason end,
    case when h.changed_by is null and h.reason='匿名での銘柄追加' then '匿名'
      else coalesce(editor.name,'削除済みユーザー') end
  from page p join public.change_histories h on h.id=p.id
  left join public.users editor on editor.id=h.changed_by
  order by p.created_at desc,p.id
$$;

notify pgrst,'reload schema';
