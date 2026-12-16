create or replace function public.save_shop_with_icon(p_id uuid,p_data jsonb,p_reason text,p_image_url text)
returns uuid language plpgsql security definer set search_path='' as $$
declare saved_id uuid;
begin
  if not public.is_admin() then
    raise exception 'admin required' using errcode='42501';
  end if;

  if p_id is not null then
    perform 1 from public.shops where id=p_id and is_active for update;
    if not found then
      raise exception '酒屋アイコンの設定を保存できませんでした';
    end if;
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

create or replace function public.save_brewery_with_icon(p_id uuid,p_data jsonb,p_reason text,p_image_url text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare saved_id uuid := p_id;
begin
  if p_id is null then
    saved_id := public.save_master('brewery',null,p_data,p_reason);
  end if;

  if not public.save_brewery_icon(saved_id,p_image_url) then
    raise exception '酒蔵アイコンの設定を保存できませんでした';
  end if;
  if p_id is not null then
    return public.save_master('brewery',p_id,p_data,p_reason);
  end if;
  return saved_id;
end;
$$;

notify pgrst, 'reload schema';
