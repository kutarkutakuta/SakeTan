create table public.shop_icons (
  shop_id uuid primary key references public.shops(id) on delete cascade,
  image_url text not null check (length(image_url) <= 2048 and image_url like 'https://%'),
  use_image_url boolean not null
);

alter table public.shop_icons enable row level security;
revoke all on public.shop_icons from public,anon,authenticated;
grant select on public.shop_icons to anon,authenticated;
grant all on public.shop_icons to service_role;

create policy read_shop_icons on public.shop_icons for select
to anon,authenticated using (
  exists (select 1 from public.shops s where s.id=shop_id and s.is_active)
  and (
    (select public.is_admin())
    or (
      use_image_url
      and (select show_publicly from public.instagram_profile_settings where singleton)
    )
  )
);

create function public.save_shop_with_icon(p_id uuid,p_data jsonb,p_reason text,p_image_url text)
returns uuid language plpgsql security definer set search_path='' as $$
declare saved_id uuid;
begin
  if not public.is_admin() then
    raise exception 'admin required' using errcode='42501';
  end if;

  perform 1 from public.shops where id=p_id and is_active for update;
  if not found then
    raise exception '酒屋アイコンの設定を保存できませんでした';
  end if;

  saved_id := public.save_master('shop',p_id,p_data,p_reason);
  if p_image_url is null then
    update public.shop_icons set use_image_url=false where shop_id=saved_id;
  else
    insert into public.shop_icons(shop_id,image_url,use_image_url)
    values(saved_id,p_image_url,true)
    on conflict(shop_id) do update
    set image_url=excluded.image_url,use_image_url=true;
  end if;
  return saved_id;
end;
$$;

revoke all on function public.save_shop_with_icon(uuid,jsonb,text,text) from public,anon,authenticated;
grant execute on function public.save_shop_with_icon(uuid,jsonb,text,text) to authenticated;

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
  seeking_brand_info boolean,
  brand_count bigint,
  instagram_profile jsonb,
  icon jsonb
)
language sql stable security invoker set search_path='' as $$
  with page as materialized (
    select s.id,s.name,s.name_kana,s.prefecture,s.city,s.is_active,s.created_at,
      s.official_website_url,s.online_shop_url,s.social_urls,s.seeking_brand_info
    from public.shops s
    where s.is_active and (p_after is null or s.id>p_after)
    order by s.id
    limit least(greatest(coalesce(p_limit,1000),1),1000)
  )
  select p.*,coalesce(t.total,0) as brand_count,
    case when avatar.image_url is not null then
      jsonb_build_object('username',avatar.username,'image_url',avatar.image_url)
    end as instagram_profile,
    case when custom.image_url is not null then
      jsonb_build_object('image_url',custom.image_url,'use_image_url',custom.use_image_url)
    end as icon
  from page p
  left join public.shop_brand_totals(array(select page.id from page)) t
    on t.shop_id=p.id
  left join public.shop_instagram_profiles avatar on avatar.shop_id=p.id
  left join public.shop_icons custom on custom.shop_id=p.id
  order by p.id;
$$;

revoke execute on function public.shop_directory(uuid,integer) from public,anon,authenticated;
grant execute on function public.shop_directory(uuid,integer) to anon,authenticated;
notify pgrst, 'reload schema';
