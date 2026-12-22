-- 公開酒帳の管理メッセージ判定。管理者の足跡・銘柄記録は対象外。
create function public.is_admin_shop_message(p_post_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from public.shop_comments p
    join public.users u on u.id=p.user_id
    where p.id=p_post_id and not p.is_deleted and not p.is_visited
      and u.role='admin'
      and not exists (
        select 1 from public.shop_post_brands pb where pb.post_id=p.id
      )
  );
$$;

revoke execute on function public.is_admin_shop_message(uuid) from public,anon,authenticated;
grant execute on function public.is_admin_shop_message(uuid) to anon,authenticated;

-- 既存の検索関数を再利用し、ページング前にチェックボックスの条件を適用する。
create function public.search_public_shop_posts(
  p_query text,
  p_prefecture text,
  p_city text,
  p_has_footprint boolean,
  p_has_brands boolean,
  p_exclude_admin_messages boolean
) returns setof public.shop_comments
language sql stable security invoker set search_path='' as $$
  select p.*
  from public.search_public_shop_posts(p_query,p_prefecture,p_city,'all') p
  where (
    (not p_has_footprint and not p_has_brands)
    or (p_has_footprint and p.is_visited)
    or (p_has_brands and exists (
      select 1 from public.shop_post_brands pb where pb.post_id=p.id
    ))
  )
  and (not p_exclude_admin_messages or not public.is_admin_shop_message(p.id));
$$;

revoke execute on function public.search_public_shop_posts(text,text,text,boolean,boolean,boolean) from public,anon,authenticated;
grant execute on function public.search_public_shop_posts(text,text,text,boolean,boolean,boolean) to anon,authenticated;
