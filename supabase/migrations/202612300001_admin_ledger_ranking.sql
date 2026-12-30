-- Only aggregate counts and the last recorded activity date leave the database.
create function public.admin_ledger_ranking(
  p_sort text default 'record_count', p_desc boolean default true
) returns table (
  display_name text, shop_count bigint, prefecture_count bigint,
  brand_count bigint, record_count bigint, interest_count bigint, last_used date
) language plpgsql stable security definer set search_path='' as $$
begin
  if not public.is_admin() then
    raise exception 'administrator access required' using errcode='42501';
  end if;
  if p_desc is null or p_sort is null or p_sort not in (
    'display_name','shop_count','prefecture_count','brand_count',
    'record_count','interest_count','last_used'
  ) then
    raise exception 'invalid ledger sort';
  end if;

  return query
  with posts as materialized (
    select c.id,c.user_id,c.shop_id,c.is_visited,c.created_at,c.updated_at
    from public.shop_comments c where not c.is_deleted
  ), post_counts as (
    select user_id,count(*) as records,max(updated_at) as last_post
    from posts group by user_id
  ), choices as (
    select user_id,shop_id,brand_id,marked_at,checked,true as explicit
    from saketan_private.ledger_marks
    union all
    select user_id,shop_id,null,created_at,true,false from posts where is_visited
    union all
    select p.user_id,p.shop_id,b.brand_id,p.created_at,true,false
    from posts p join public.shop_post_brands b on b.post_id=p.id
  ), marks as (
    -- Same precedence as my_marks: explicit visits win, purchases use the latest choice.
    select distinct on (user_id,shop_id,brand_id) * from choices
    order by user_id,shop_id,brand_id,
      (brand_id is null and explicit) desc,marked_at desc,explicit desc
  ), mark_counts as (
    select m.user_id,
      count(*) filter (where m.checked and m.brand_id is null) as shops,
      count(distinct s.prefecture) filter (
        where m.checked and m.brand_id is null and trim(s.prefecture)<>''
      ) as prefectures,
      count(distinct m.brand_id) filter (where m.checked) as brands,
      max(m.marked_at) as last_mark
    from marks m join public.shops s on s.id=m.shop_id group by m.user_id
  ), bookmarks as (
    select i.user_id,count(*) as interests,max(i.marked_at) as last_interest
    from saketan_private.interests i
    left join public.shops s on s.id=i.shop_id
    left join public.brands b on b.id=i.brand_id
    where s.is_active or (b.is_active and b.registration_status in ('approved','pending'))
    group by i.user_id
  ), totals as (
    select u.id,case when u.is_anonymous then '匿名ユーザー' else u.name end as label,
      coalesce(m.shops,0) as shops,coalesce(m.prefectures,0) as prefectures,
      coalesce(m.brands,0) as brands,coalesce(p.records,0) as records,
      coalesce(i.interests,0) as interests,
      greatest(p.last_post,m.last_mark,i.last_interest) as activity
    from public.users u
    left join post_counts p on p.user_id=u.id
    left join mark_counts m on m.user_id=u.id
    left join bookmarks i on i.user_id=u.id
    where u.role='user' and (p.records>0 or m.shops>0 or m.brands>0 or i.interests>0)
  )
  select t.label,t.shops,t.prefectures,t.brands,t.records,t.interests,
    (t.activity at time zone 'Asia/Tokyo')::date
  from totals t
  order by
    case when p_sort='display_name' and p_desc then t.label end desc,
    case when p_sort='display_name' and not p_desc then t.label end asc,
    case when p_sort='last_used' and not p_desc then t.activity end asc,
    (case when p_desc then -1 else 1 end) * case p_sort
      when 'shop_count' then t.shops
      when 'prefecture_count' then t.prefectures
      when 'brand_count' then t.brands
      when 'record_count' then t.records
      when 'interest_count' then t.interests
    end,
    t.activity desc,t.id
  limit 20;
end $$;

revoke execute on function public.admin_ledger_ranking(text,boolean) from public,anon;
grant execute on function public.admin_ledger_ranking(text,boolean) to authenticated;
