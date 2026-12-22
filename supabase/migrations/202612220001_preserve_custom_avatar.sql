-- Preserve uploaded profile images when switching to another avatar style.
create or replace function public.save_my_avatar(p_mode text,p_image text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or public.is_anonymous_user() then
    raise insufficient_privilege;
  end if;
  if p_mode is null or p_mode not in ('provider','default','custom')
    or (p_mode='custom' and p_image is not null and
      (length(p_image)>150000 or p_image !~ '^data:image/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$'))
    then raise exception '画像を確認してください'; end if;

  update public.users
  set avatar_mode=p_mode,
      custom_avatar=case when p_mode='custom' and p_image is not null then p_image else custom_avatar end
  where id=auth.uid()
    and (p_mode<>'custom' or p_image is not null or custom_avatar is not null);
  if not found then raise exception '登録済みの画像がありません'; end if;
end $$;
notify pgrst,'reload schema';
