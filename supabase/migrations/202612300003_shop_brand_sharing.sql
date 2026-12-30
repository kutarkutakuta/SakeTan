-- Sharing is opt-in. Keep one real listing per shop so search, map counts,
-- confirmations, and static snapshots all read the same set of brands.
create table saketan_private.shop_brand_sources (
  shop_id uuid primary key references public.shops(id) on delete cascade,
  source_id uuid not null references public.shops(id) on delete restrict,
  shared boolean not null,
  revision uuid not null default gen_random_uuid(),
  check (shop_id <> source_id)
);
create index shop_brand_sources_by_source on saketan_private.shop_brand_sources(source_id);

-- A marker follows the listing (including brand ID corrections). A removed
-- marked listing can be revived by its source. Unmarked listings, including
-- explicit local exclusions, are never overwritten by the synchronizer.
create table saketan_private.inherited_shop_brands (
  listing_id uuid primary key references public.shop_brands(id) on delete cascade
);
revoke all on saketan_private.shop_brand_sources, saketan_private.inherited_shop_brands
  from public,anon,authenticated;

-- Derived changes are not edits by the user at the source shop. In particular,
-- never fan out a ledger author's identity or charge their edit quota.
create or replace trigger audit_shop_brands before insert or update on public.shop_brands
  for each row when (current_setting('saketan.syncing_brands',true) is distinct from 'true')
  execute function public.audit_master();

create function saketan_private.sync_shop_brands(
  p_source uuid, p_target uuid, p_brands uuid[]
) returns void language plpgsql security definer set search_path='' as $$
declare previous_flag text := current_setting('saketan.syncing_brands',true);
begin
  perform set_config('saketan.syncing_brands','true',true);

  -- Only change availability. Dates and sightings always belong to this shop.
  with changes as (
    select r.id, exists (
      select 1 from public.shop_brands src
      where src.shop_id=p_source and src.brand_id=r.brand_id
        and src.is_active and src.status='available'
    ) as available
    from saketan_private.shop_brand_sources l
    join public.shop_brands r on r.shop_id=l.shop_id
    join saketan_private.inherited_shop_brands i on i.listing_id=r.id
    where l.source_id=p_source and l.shared
      and (p_target is null or l.shop_id=p_target)
      and (p_brands is null or r.brand_id=any(p_brands))
  )
  update public.shop_brands r set is_active=c.available,
    status=case when c.available then 'available' else 'removed' end,updated_at=now()
  from changes c where r.id=c.id and r.is_active<>c.available;

  with added as (
    insert into public.shop_brands(shop_id,brand_id,is_active,status)
    select l.shop_id,src.brand_id,true,'available'
    from saketan_private.shop_brand_sources l
    join public.shop_brands src on src.shop_id=l.source_id
    where l.source_id=p_source and l.shared and src.is_active and src.status='available'
      and (p_target is null or l.shop_id=p_target)
      and (p_brands is null or src.brand_id=any(p_brands))
    order by l.shop_id,src.brand_id
    on conflict(shop_id,brand_id) do nothing
    returning id
  )
  insert into saketan_private.inherited_shop_brands(listing_id) select id from added;

  perform set_config('saketan.syncing_brands',coalesce(previous_flag,''),true);
end $$;

-- A local status edit overrides inheritance. Restoring a locally excluded
-- brand that the source still carries puts it back into the shared set.
create function saketan_private.shop_brand_local_edit() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.is_active and new.status='available' and exists (
    select 1 from saketan_private.shop_brand_sources l
    join public.shop_brands src on src.shop_id=l.source_id and src.brand_id=new.brand_id
    where l.shop_id=new.shop_id and l.shared and src.is_active and src.status='available'
  ) then
    insert into saketan_private.inherited_shop_brands values(new.id) on conflict do nothing;
  else
    delete from saketan_private.inherited_shop_brands where listing_id=new.id;
  end if;
  return null;
end $$;
create trigger shop_brand_local_status after update on public.shop_brands
  for each row when (
    current_setting('saketan.syncing_brands',true) is distinct from 'true'
    and (old.status<>new.status or old.is_active<>new.is_active)
  ) execute function saketan_private.shop_brand_local_edit();

-- Batch imports and copies by source. The existing brand_count triggers lock
-- the changed shops before these statement triggers run.
create function saketan_private.propagate_shop_brands() returns trigger
language plpgsql security definer set search_path='' as $$
declare changed record;
begin
  if current_setting('saketan.syncing_brands',true)='true'
    or not exists(select 1 from saketan_private.shop_brand_sources where shared)
  then return null; end if;

  if tg_op='UPDATE' then
    for changed in
      select n.shop_id,array_agg(n.brand_id) as brands
      from new_rows n join old_rows o on o.id=n.id
      where (o.is_active and o.status='available')<>(n.is_active and n.status='available')
        and exists(select 1 from saketan_private.shop_brand_sources l where l.source_id=n.shop_id and l.shared)
      group by n.shop_id
    loop
      perform saketan_private.sync_shop_brands(changed.shop_id,null,changed.brands);
    end loop;
  else
    for changed in
      select r.shop_id,array_agg(r.brand_id) as brands from changed_rows r
      where r.is_active and r.status='available'
        and exists(select 1 from saketan_private.shop_brand_sources l where l.source_id=r.shop_id and l.shared)
      group by r.shop_id
    loop
      perform saketan_private.sync_shop_brands(changed.shop_id,null,changed.brands);
    end loop;
  end if;
  return null;
end $$;
create trigger share_shop_brand_insert after insert on public.shop_brands
  referencing new table as changed_rows for each statement execute function saketan_private.propagate_shop_brands();
create trigger share_shop_brand_delete after delete on public.shop_brands
  referencing old table as changed_rows for each statement execute function saketan_private.propagate_shop_brands();
create trigger share_shop_brand_update after update on public.shop_brands
  referencing old table as old_rows new table as new_rows
  for each statement execute function saketan_private.propagate_shop_brands();

revoke execute on function saketan_private.sync_shop_brands(uuid,uuid,uuid[]),
  saketan_private.shop_brand_local_edit(),saketan_private.propagate_shop_brands()
  from public,anon,authenticated;

create function public.admin_shop_brand_sharing(p_shop_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not coalesce(public.is_admin(),false) then
    raise exception '管理者のみ設定できます' using errcode='42501';
  end if;
  return jsonb_build_object(
    'source',(select jsonb_build_object('id',s.id,'name',s.name,'prefecture',s.prefecture,'city',s.city)
      from saketan_private.shop_brand_sources l join public.shops s on s.id=l.source_id
      where l.shop_id=p_shop_id),
    'revision',(select revision from saketan_private.shop_brand_sources where shop_id=p_shop_id),
    'shared',exists(select 1 from saketan_private.shop_brand_sources where shop_id=p_shop_id and shared),
    'inheritedCount',(select count(*) from public.shop_brands r
      join saketan_private.inherited_shop_brands i on i.listing_id=r.id
      where r.shop_id=p_shop_id and r.is_active and r.status='available'),
    'targets',(select coalesce(jsonb_agg(s.name order by s.name),'[]'::jsonb)
      from saketan_private.shop_brand_sources l join public.shops s on s.id=l.shop_id
      where l.source_id=p_shop_id and l.shared)
  );
end $$;

-- Use the existing shop and icon validation in the same transaction.
create function public.admin_save_shop_with_sharing(
  p_id uuid,p_data jsonb,p_reason text,p_source_id uuid,p_shared boolean,
  p_keep boolean,p_revision uuid,p_change_icon boolean,p_image_url text
) returns uuid language plpgsql security definer set search_path='' as $$
declare
  saved uuid;
  prior saketan_private.shop_brand_sources;
  previous_flag text := current_setting('saketan.syncing_brands',true);
begin
  if not coalesce(public.is_admin(),false) then
    raise exception '管理者のみ設定できます' using errcode='42501';
  end if;
  if p_shared is null or p_keep is null or (p_shared and p_source_id is null) then
    raise exception '共有元と取扱方法を確認してください';
  end if;

  perform id from public.shops where id in (p_id,p_source_id) order by id for update;
  if p_change_icon then
    saved := public.save_shop_with_icon(p_id,p_data,p_reason,p_image_url);
  else
    saved := public.save_master('shop',p_id,p_data,p_reason);
  end if;
  select * into prior from saketan_private.shop_brand_sources where shop_id=saved;
  if prior.revision is distinct from p_revision then
    raise exception '共有設定が変更されました。画面を開き直してください';
  end if;
  if prior.source_id is not distinct from p_source_id and coalesce(prior.shared,false)=p_shared then
    return saved;
  end if;
  if p_source_id=saved then raise exception '自店舗は共有元にできません'; end if;
  if p_source_id is not null and (p_shared or prior.source_id is distinct from p_source_id)
    and not exists(select 1 from public.shops where id=p_source_id and is_active)
  then raise exception '有効な酒屋を共有元に指定してください'; end if;
  if p_shared and exists (
    select 1 from saketan_private.shop_brand_sources
    where shared and (shop_id=p_source_id or source_id=saved)
  ) then raise exception '共有は1段階までです。共有元の酒屋と共有先を確認してください'; end if;

  if prior.shared then
    -- Keep dormant markers on generated removals, so re-enabling sharing
    -- can restore them without undoing manual exclusions.
    if p_keep then
      delete from saketan_private.inherited_shop_brands i using public.shop_brands r
        where i.listing_id=r.id and r.shop_id=saved and r.is_active;
    else
      perform set_config('saketan.syncing_brands','true',true);
      update public.shop_brands r set status='removed',is_active=false,updated_at=now()
      from saketan_private.inherited_shop_brands i
      where i.listing_id=r.id and r.shop_id=saved and r.is_active;
      perform set_config('saketan.syncing_brands',coalesce(previous_flag,''),true);
    end if;
  end if;

  if p_source_id is null then
    delete from saketan_private.shop_brand_sources where shop_id=saved;
  else
    insert into saketan_private.shop_brand_sources(shop_id,source_id,shared)
    values(saved,p_source_id,p_shared)
    on conflict(shop_id) do update set source_id=excluded.source_id,
      shared=excluded.shared,revision=excluded.revision;
  end if;

  if p_shared then
    -- Only at enrollment: treat matching previously copied listings as shared.
    -- A brand first added locally after enrollment stays local.
    insert into saketan_private.inherited_shop_brands(listing_id)
    select r.id from public.shop_brands r join public.shop_brands src on src.brand_id=r.brand_id
    where r.shop_id=saved and src.shop_id=p_source_id
      and r.is_active and r.status='available' and src.is_active and src.status='available'
    on conflict do nothing;
    perform saketan_private.sync_shop_brands(p_source_id,saved,null);
  end if;
  return saved;
end $$;

revoke execute on function public.admin_shop_brand_sharing(uuid),
  public.admin_save_shop_with_sharing(uuid,jsonb,text,uuid,boolean,boolean,uuid,boolean,text)
  from public,anon,authenticated;
grant execute on function public.admin_shop_brand_sharing(uuid),
  public.admin_save_shop_with_sharing(uuid,jsonb,text,uuid,boolean,boolean,uuid,boolean,text)
  to authenticated;
notify pgrst, 'reload schema';
