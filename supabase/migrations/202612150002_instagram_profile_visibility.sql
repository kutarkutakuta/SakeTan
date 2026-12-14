create table public.instagram_profile_settings (
  singleton boolean primary key default true check (singleton),
  show_publicly boolean not null default false
);

insert into public.instagram_profile_settings default values;
alter table public.instagram_profile_settings enable row level security;

revoke all on public.instagram_profile_settings from public, anon, authenticated;
grant select on public.instagram_profile_settings to anon, authenticated;
grant update (show_publicly) on public.instagram_profile_settings to authenticated;

create policy read_instagram_profile_settings
on public.instagram_profile_settings for select to anon, authenticated
using (true);

create policy update_instagram_profile_settings
on public.instagram_profile_settings for update to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

drop policy read_active_shop_instagram_profiles on public.shop_instagram_profiles;
create policy read_active_shop_instagram_profiles
on public.shop_instagram_profiles for select to anon, authenticated
using (
  ((select public.is_admin()) or
    (select show_publicly from public.instagram_profile_settings where singleton))
  and exists (select 1 from public.shops where id=shop_id and is_active)
);

drop policy read_active_brewery_instagram_profiles on public.brewery_instagram_profiles;
create policy read_active_brewery_instagram_profiles
on public.brewery_instagram_profiles for select to anon, authenticated
using (
  ((select public.is_admin()) or
    (select show_publicly from public.instagram_profile_settings where singleton))
  and exists (select 1 from public.breweries where id=brewery_id and is_active)
);

notify pgrst, 'reload schema';
