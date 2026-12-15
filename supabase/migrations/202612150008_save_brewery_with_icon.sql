create function public.save_brewery_with_icon(p_id uuid,p_data jsonb,p_reason text,p_image_url text)
returns uuid language plpgsql security invoker set search_path='' as $$
begin
  if not public.save_brewery_icon(p_id,p_image_url) then
    raise exception '酒蔵アイコンの設定を保存できませんでした';
  end if;
  return public.save_master('brewery',p_id,p_data,p_reason);
end;
$$;

revoke all on function public.save_brewery_with_icon(uuid,jsonb,text,text) from public,anon,authenticated;
grant execute on function public.save_brewery_with_icon(uuid,jsonb,text,text) to authenticated;
notify pgrst, 'reload schema';
