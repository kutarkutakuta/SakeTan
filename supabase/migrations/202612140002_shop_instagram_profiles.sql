create table public.shop_instagram_profiles (
  shop_id uuid primary key references public.shops(id) on delete cascade,
  username text not null check (username ~ '^[a-z0-9._]{1,30}$'),
  image_url text check (image_url ~ '^https://([a-z0-9-]+\.)*(cdninstagram\.com|fbcdn\.net)/'),
  checked_at timestamptz not null default now()
);

alter table public.shop_instagram_profiles enable row level security;
create policy read_active_shop_instagram_profiles on public.shop_instagram_profiles
for select to anon, authenticated using (
  exists (select 1 from public.shops where id=shop_id and is_active)
);
revoke all on public.shop_instagram_profiles from public, anon, authenticated;
grant select (shop_id,username,image_url) on public.shop_instagram_profiles to anon, authenticated;
grant all on public.shop_instagram_profiles to service_role;

drop function public.shop_directory(uuid,integer);

create function public.shop_directory(
  p_after uuid default null,
  p_limit integer default 1000
) returns table(
  id uuid,
  name text,
  name_kana text,
  prefecture text,
  city text,
  is_active boolean,
  created_at timestamptz,
  official_website_url text,
  online_shop_url text,
  social_urls text[],
  brand_count bigint,
  instagram_profile jsonb
)
language sql stable security invoker set search_path='' as $$
  with page as materialized (
    select s.id,s.name,s.name_kana,s.prefecture,s.city,s.is_active,s.created_at,
      s.official_website_url,s.online_shop_url,s.social_urls
    from public.shops s
    where s.is_active and (p_after is null or s.id>p_after)
    order by s.id
    limit least(greatest(coalesce(p_limit,1000),1),1000)
  )
  select p.*,coalesce(t.total,0) as brand_count,
    case when avatar.image_url is not null then
      jsonb_build_object('username',avatar.username,'image_url',avatar.image_url)
    end as instagram_profile
  from page p
  left join public.shop_brand_totals(array(select page.id from page)) t
    on t.shop_id=p.id
  left join public.shop_instagram_profiles avatar on avatar.shop_id=p.id
  order by p.id;
$$;

revoke execute on function public.shop_directory(uuid,integer)
from public,anon,authenticated;
grant execute on function public.shop_directory(uuid,integer)
to anon,authenticated;

notify pgrst, 'reload schema';
