create or replace function public.sync_auth_user() returns trigger
language plpgsql security definer set search_path='' as $$
declare provider_name text;
begin
  provider_name=coalesce(
    nullif(trim(new.raw_user_meta_data->>'full_name'),''),
    nullif(trim(new.raw_user_meta_data->>'name'),''),
    '匿名ユーザー'
  );
  insert into public.users(id,name,image_url,is_anonymous)
  values(
    new.id,provider_name,
    coalesce(nullif(new.raw_user_meta_data->>'avatar_url',''),nullif(new.raw_user_meta_data->>'picture','')),coalesce(new.is_anonymous,false)
  )
  on conflict(id) do update set
    name=case
      when public.users.name_is_custom then public.users.name
      else excluded.name
    end,
    image_url=excluded.image_url,
    is_anonymous=excluded.is_anonymous,
    updated_at=now();
  return new;
end $$;

drop trigger sync_auth_user on auth.users;
create trigger sync_auth_user
after insert or update of raw_user_meta_data,is_anonymous on auth.users
for each row execute function public.sync_auth_user();

alter table public.users drop column email;

notify pgrst,'reload schema';
