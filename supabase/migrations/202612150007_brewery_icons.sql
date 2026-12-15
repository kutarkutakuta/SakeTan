create table public.brewery_icons (
  brewery_id uuid primary key references public.breweries(id) on delete cascade,
  image_url text not null check (length(image_url) <= 2048 and image_url like 'https://%'),
  use_image_url boolean not null
);

alter table public.brewery_icons enable row level security;
revoke all on public.brewery_icons from public,anon,authenticated;
grant select on public.brewery_icons to anon,authenticated;
grant all on public.brewery_icons to service_role;

create policy read_brewery_icons on public.brewery_icons for select
to anon,authenticated using (
  (use_image_url or (select public.is_admin()))
  and exists (select 1 from public.breweries b where b.id=brewery_id and b.is_active)
);

create function public.save_brewery_icon(p_id uuid,p_image_url text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if not public.is_admin() then
    raise exception 'admin required' using errcode='42501';
  end if;

  perform 1 from public.breweries where id=p_id and is_active for share;
  if not found then return false; end if;

  if p_image_url is null then
    update public.brewery_icons set use_image_url=false where brewery_id=p_id;
  else
    insert into public.brewery_icons(brewery_id,image_url,use_image_url)
    values(p_id,p_image_url,true)
    on conflict(brewery_id) do update
    set image_url=excluded.image_url,use_image_url=true;
  end if;
  return true;
end;
$$;

revoke all on function public.save_brewery_icon(uuid,text) from public,anon,authenticated;
grant execute on function public.save_brewery_icon(uuid,text) to authenticated;
notify pgrst, 'reload schema';
