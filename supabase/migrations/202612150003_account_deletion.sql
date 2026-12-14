alter table public.change_histories
  alter column changed_by drop not null,
  add column deleted_editor_was_admin boolean not null default false;
alter table public.sightings alter column user_id drop not null;
alter table public.shop_comments alter column user_id drop not null;

create or replace function public.immutable_history() returns trigger
language plpgsql set search_path='' as $$
begin
  if tg_op='UPDATE' then
    if current_setting('saketan.account_transfer',true)='true'
      and (to_jsonb(new)-'changed_by')=(to_jsonb(old)-'changed_by')
    then
      return new;
    end if;
    if pg_trigger_depth()>1
      and current_setting('saketan.account_deletion',true)='true'
      and (to_jsonb(new)-array['changed_by','before_data','after_data','reason','deleted_editor_was_admin'])
        =(to_jsonb(old)-array['changed_by','before_data','after_data','reason','deleted_editor_was_admin'])
    then
      return new;
    end if;
  end if;
  raise exception '履歴は編集・削除できません' using errcode='42501';
end $$;

-- Auth deletes the public user through its existing foreign-key cascade.
-- Detach shared records and erase personal text in the same transaction.
create function saketan_private.remove_account_data() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform set_config('saketan.account_deletion','true',true);
  perform set_config('saketan.account_transfer','true',true);

  if current_setting('saketan.keep_comments_for',true)=old.id::text then
    update public.shop_comments set user_id=null,posted_anonymously=true
      where user_id=old.id and not is_deleted;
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

revoke execute on function saketan_private.remove_account_data() from public,anon,authenticated;
create trigger remove_account_data before delete on public.users
for each row execute function saketan_private.remove_account_data();

create function public.delete_own_account(p_keep_comments boolean) returns void
language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid();
begin
  if actor is null or p_keep_comments is null or not exists (
    select 1 from auth.sessions
    where id=(auth.jwt()->>'session_id')::uuid and user_id=actor
  ) then
    raise insufficient_privilege;
  end if;
  perform set_config('saketan.keep_comments_for',case when p_keep_comments then actor::text else '' end,true);
  delete from auth.users where id=actor and not is_anonymous;
  if not found then raise insufficient_privilege; end if;
  perform set_config('saketan.keep_comments_for','',true);
end $$;

revoke execute on function public.delete_own_account(boolean) from public,anon,authenticated;
grant execute on function public.delete_own_account(boolean) to authenticated;

create or replace function public.edit_shop_comment(
  p_id uuid,p_comment text,p_delete boolean default false
) returns uuid language plpgsql security definer set search_path='' as $$
declare target public.shop_comments;
begin
  if auth.uid() is null then raise insufficient_privilege; end if;
  select * into target from public.shop_comments where id=p_id for update;
  if target.id is null then
    raise exception 'コメントが見つかりません' using errcode='P0001';
  end if;
  if target.user_id is distinct from auth.uid() and not public.is_admin() then
    raise insufficient_privilege;
  end if;
  update public.shop_comments set comment=trim(p_comment),is_deleted=p_delete,updated_at=now()
    where id=p_id;
  return p_id;
end $$;

create or replace function public.latest_shop_comments(p_shop_ids uuid[])
returns table(
  id uuid,shop_id uuid,comment text,commented_on date,user_name text,comment_count bigint
)
language sql stable security invoker set search_path='' as $$
  with ranked as (
    select c.id,c.shop_id,c.comment,c.commented_on,
      case when c.posted_anonymously then '匿名' else u.name end as user_name,
      count(*) over(partition by c.shop_id) as comment_count,
      row_number() over(partition by c.shop_id order by c.created_at desc,c.id desc) as comment_position
    from public.shop_comments c
    left join public.users u on u.id=c.user_id
    where cardinality(p_shop_ids) between 1 and 50
      and c.shop_id=any(p_shop_ids) and not c.is_deleted
  )
  select id,shop_id,comment,commented_on,user_name,comment_count
  from ranked where comment_position=1 order by shop_id
$$;

create or replace function public.edit_sighting(
  p_id uuid,p_observed_at date,p_comment text,p_delete boolean default false
) returns void language plpgsql security definer set search_path='' as $$
declare s public.sightings; relation_id uuid;
begin
  if auth.uid() is null then raise exception 'ログインしてください' using errcode='42501'; end if;
  select shop_brand_id into relation_id from public.sightings where id=p_id;
  perform 1 from public.shop_brands where id=relation_id for update;
  select * into s from public.sightings where id=p_id for update;
  if s.id is null or (s.user_id is distinct from auth.uid() and not public.is_admin()) then
    raise exception 'この投稿を変更できません' using errcode='42501';
  end if;
  if p_observed_at is null or p_observed_at > (now() at time zone 'Asia/Tokyo')::date then
    raise exception '見つけた日を確認してください';
  end if;
  update public.sightings
    set comment=nullif(trim(p_comment),''),observed_at=p_observed_at,is_deleted=p_delete,updated_at=now()
    where id=p_id;
  update public.shop_brands
    set first_seen_at=(select min(observed_at) from public.sightings where shop_brand_id=s.shop_brand_id and not is_deleted),
        last_seen_at=(select max(observed_at) from public.sightings where shop_brand_id=s.shop_brand_id and not is_deleted)
    where id=s.shop_brand_id;
end $$;

create or replace function public.history_page(
  p_entity_type text default null,
  p_entity_id uuid default null,
  p_shop_id uuid default null,
  p_include_admin boolean default true,
  p_offset integer default 0,
  p_limit integer default 30
) returns table(
  id uuid,entity_type text,entity_id uuid,action text,
  before_data jsonb,after_data jsonb,created_at timestamptz,reason text,
  user_name text,total_count bigint
)
language sql stable security definer set search_path='' as $$
  select history.id,history.entity_type,history.entity_id,history.action,
    history.before_data,history.after_data,history.created_at,history.reason,
    coalesce(editor.name,'削除済みユーザー'),count(*) over()
  from public.change_histories history
  left join public.users editor on editor.id=history.changed_by
  where (p_include_admin or not coalesce(editor.role='admin',history.deleted_editor_was_admin))
    and (
      (
        p_shop_id is not null and (
          (history.entity_type='shop' and history.entity_id=p_shop_id)
          or (
            history.entity_type='shop_brand'
            and coalesce(history.after_data->>'shop_id',history.before_data->>'shop_id')=p_shop_id::text
          )
        )
      )
      or (
        p_shop_id is null
        and (p_entity_type is null or history.entity_type=p_entity_type)
        and (p_entity_id is null or history.entity_id=p_entity_id)
      )
    )
  order by history.created_at desc,history.id
  offset greatest(coalesce(p_offset,0),0)
  limit least(greatest(coalesce(p_limit,30),1),100)
$$;

notify pgrst, 'reload schema';
