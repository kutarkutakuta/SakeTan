alter policy read_brewery_icons on public.brewery_icons using (
  exists (select 1 from public.breweries b where b.id=brewery_id and b.is_active)
  and (
    (select public.is_admin())
    or (
      use_image_url
      and (select show_publicly from public.instagram_profile_settings where singleton)
    )
  )
);
