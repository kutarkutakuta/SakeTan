-- Use the date of submission in Japan; preserve the date on a retry across midnight.
create function public.record_shop_visit_today(p_visit_id uuid,p_shop_id uuid,p_brand_ids uuid[],p_comment text default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare visit_date date;
begin
  if auth.uid() is null or public.is_anonymous_user() then
    raise exception 'ログインしてから足あとを残してください' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('shop-visit:' || p_visit_id::text,0));
  select visited_on into visit_date from public.shop_visits where id=p_visit_id and user_id=auth.uid();
  return public.record_shop_visit_with_comment(p_visit_id,p_shop_id,
    coalesce(visit_date,(now() at time zone 'Asia/Tokyo')::date),p_brand_ids,p_comment);
end $$;
revoke execute on function public.record_shop_visit_today(uuid,uuid,uuid[],text) from public,anon,authenticated;
grant execute on function public.record_shop_visit_today(uuid,uuid,uuid[],text) to authenticated;
notify pgrst, 'reload schema';
