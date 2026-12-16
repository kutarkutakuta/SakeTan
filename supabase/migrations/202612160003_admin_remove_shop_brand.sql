alter table public.shop_brands
  drop constraint shop_brands_status_check,
  add constraint shop_brands_status_check
    check (
      status in ('available','unavailable','incorrect','removed')
      and (status <> 'removed' or not is_active)
    );

create function public.admin_remove_shop_brand(p_shop_id uuid,p_brand_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare target public.shop_brands;
begin
  if not public.is_admin() then
    raise exception '取扱登録を削除できるのは管理者のみです' using errcode='42501';
  end if;

  select * into target from public.shop_brands
  where shop_id=p_shop_id and brand_id=p_brand_id
  for update;
  if not found then
    raise exception '取扱情報が見つかりません';
  end if;
  if target.status <> 'removed' then
    perform set_config('saketan.reason','管理者が取扱登録を削除',true);
    update public.shop_brands
    set status='removed',is_active=false
    where id=target.id;
  end if;
  return target.id;
end $$;

revoke execute on function public.admin_remove_shop_brand(uuid,uuid) from public,anon,authenticated;
grant execute on function public.admin_remove_shop_brand(uuid,uuid) to authenticated;
notify pgrst, 'reload schema';
