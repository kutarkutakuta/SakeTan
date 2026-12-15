create function public.save_instagram_profile_on_edit(
  p_type text,
  p_id uuid,
  p_social_urls text[],
  p_username text,
  p_image_url text,
  p_started_at timestamptz
) returns boolean
language plpgsql security invoker set search_path='' as $$
begin
  if p_type='shop' then
    perform 1 from public.shops
    where id=p_id and is_active and social_urls=p_social_urls for share;
    if not found then return false; end if;

    insert into public.shop_instagram_profiles as profile(shop_id,username,image_url)
    values(p_id,p_username,p_image_url)
    on conflict(shop_id) do update
    set username=excluded.username,image_url=excluded.image_url,checked_at=excluded.checked_at
    where profile.checked_at<=p_started_at or profile.username<>p_username;
  elsif p_type='brewery' then
    perform 1 from public.breweries
    where id=p_id and is_active and social_urls=p_social_urls for share;
    if not found then return false; end if;

    insert into public.brewery_instagram_profiles as profile(brewery_id,username,image_url)
    values(p_id,p_username,p_image_url)
    on conflict(brewery_id) do update
    set username=excluded.username,image_url=excluded.image_url,checked_at=excluded.checked_at
    where profile.checked_at<=p_started_at or profile.username<>p_username;
  else
    return false;
  end if;
  return found;
end $$;

revoke execute on function public.save_instagram_profile_on_edit(text,uuid,text[],text,text,timestamptz)
from public,anon,authenticated;
grant execute on function public.save_instagram_profile_on_edit(text,uuid,text[],text,text,timestamptz)
to service_role;

notify pgrst, 'reload schema';
