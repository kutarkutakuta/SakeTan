create table public.brewery_instagram_profiles (
  brewery_id uuid primary key references public.breweries(id) on delete cascade,
  username text not null check (username ~ '^[a-z0-9._]{1,30}$'),
  image_url text check (image_url ~ '^https://([a-z0-9-]+\.)*(cdninstagram\.com|fbcdn\.net)/'),
  checked_at timestamptz not null default now()
);

alter table public.brewery_instagram_profiles enable row level security;
create policy read_active_brewery_instagram_profiles
on public.brewery_instagram_profiles for select to anon, authenticated
using (exists (select 1 from public.breweries where id=brewery_id and is_active));

revoke all on public.brewery_instagram_profiles from public, anon, authenticated;
grant select (brewery_id,username,image_url)
on public.brewery_instagram_profiles to anon, authenticated;
grant all on public.brewery_instagram_profiles to service_role;

create function public.search_brands_with_brewery_profiles(p_query text default '')
returns table(
  id uuid, name text, name_kana text, brewery_id uuid, brewery_name text,
  prefecture text, registration_status text, requested_brewery_name text,
  registered_at timestamptz, breweries jsonb
)
language sql stable security invoker set search_path='' as $$
  select result.id,result.name,result.name_kana,result.brewery_id,result.brewery_name,
    result.prefecture,result.registration_status,result.requested_brewery_name,
    result.registered_at,
    case when profile.image_url is not null then jsonb_build_object(
      'id',brewery.id,'name',brewery.name,'name_kana',brewery.name_kana,
      'prefecture',brewery.prefecture,'social_urls',brewery.social_urls,
      'is_active',brewery.is_active,'instagram_profile',
      jsonb_build_object('username',profile.username,'image_url',profile.image_url)
    ) end
  from public.search_brands(p_query) with ordinality result
  left join public.breweries brewery on brewery.id=result.brewery_id
  left join public.brewery_instagram_profiles profile on profile.brewery_id=brewery.id
  order by result.ordinality;
$$;

revoke execute on function public.search_brands_with_brewery_profiles(text)
from public, anon, authenticated;
grant execute on function public.search_brands_with_brewery_profiles(text)
to anon, authenticated;

notify pgrst, 'reload schema';
