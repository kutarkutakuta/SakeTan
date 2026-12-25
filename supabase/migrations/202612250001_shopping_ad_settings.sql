create table public.shopping_ad_settings (
  singleton boolean primary key default true check (singleton),
  show_publicly boolean not null default false,
  show_locally boolean not null default true
);

insert into public.shopping_ad_settings default values;
alter table public.shopping_ad_settings enable row level security;

revoke all on public.shopping_ad_settings from public, anon, authenticated;
grant select on public.shopping_ad_settings to anon, authenticated;
grant update (show_publicly, show_locally) on public.shopping_ad_settings to authenticated;

create policy read_shopping_ad_settings
on public.shopping_ad_settings for select to anon, authenticated
using (true);

create policy update_shopping_ad_settings
on public.shopping_ad_settings for update to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));
