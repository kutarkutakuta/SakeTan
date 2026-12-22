create or replace function public.claim_anonymous_account_transfer(p_token uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare source_user uuid;
begin
  if auth.uid() is null or exists(
    select 1 from auth.users
    where id=auth.uid() and is_anonymous
  ) then
    raise exception '保存済みアカウントでログインしてください' using errcode='42501';
  end if;

  select anonymous_user_id into source_user
  from saketan_private.anonymous_account_transfers
  where token=p_token and expires_at>now()
  for update;
  if source_user is null or not exists(
    select 1 from auth.users where id=source_user and is_anonymous
  ) then
    raise exception '引き継ぎ情報が見つかりません' using errcode='42501';
  end if;

  perform set_config('saketan.account_transfer','true',true);
  update public.breweries set created_by=auth.uid() where created_by=source_user;
  update public.brands set created_by=auth.uid() where created_by=source_user;
  update public.shops set created_by=auth.uid() where created_by=source_user;
  update public.shop_brands set created_by=auth.uid() where created_by=source_user;
  update public.sightings set user_id=auth.uid() where user_id=source_user;
  update public.shop_comments
  set user_id=auth.uid(), posted_anonymously=false
  where user_id=source_user;

  update public.change_histories
  set changed_by=auth.uid()
  where changed_by=source_user;
  perform set_config('saketan.account_transfer','false',true);

  delete from saketan_private.anonymous_account_transfers where token=p_token;
  return source_user;
end $$;
