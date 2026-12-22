alter table public.shop_visits
  add column comment_id uuid references public.shop_comments(id) on delete set null;
create index shop_visits_comment_id on public.shop_visits(comment_id) where comment_id is not null;

-- Reuse the existing visit and public comment transactions. The visit row also
-- serializes retries so the same form never posts a second comment.
create function public.record_shop_visit_with_comment(
  p_visit_id uuid,p_shop_id uuid,p_visited_on date,p_brand_ids uuid[],p_comment text default null
) returns uuid language plpgsql security definer set search_path='' as $$
declare posted_comment_id uuid;
begin
  if length(coalesce(trim(p_comment),''))>1000 then
    raise exception 'コメントは1000文字以内で入力してください';
  end if;
  perform public.record_shop_visit(p_visit_id,p_shop_id,p_visited_on,p_brand_ids,null);
  select comment_id into posted_comment_id from public.shop_visits where id=p_visit_id for update;
  if posted_comment_id is null and nullif(trim(p_comment),'') is not null then
    posted_comment_id := public.post_shop_comment(p_shop_id,p_comment);
    update public.shop_visits set comment_id=posted_comment_id,updated_at=now() where id=p_visit_id;
  elsif posted_comment_id is not null and not exists (
    select 1 from public.shop_comments c where c.id=posted_comment_id and c.comment=trim(coalesce(p_comment,''))
  ) then
    raise exception 'この足あとは保存済みです。コメント欄から編集できます。';
  end if;
  return p_visit_id;
end $$;

revoke execute on function public.record_shop_visit_with_comment(uuid,uuid,date,uuid[],text) from public,anon,authenticated;
grant execute on function public.record_shop_visit_with_comment(uuid,uuid,date,uuid[],text) to authenticated;

create or replace function public.my_shop_visits(p_offset integer default 0,p_limit integer default 20)
returns jsonb language sql stable security definer set search_path='' as $$
  with visits as materialized (
    select v.*,s.name as shop_name,s.prefecture,s.city,s.is_active as shop_active
    from public.shop_visits v join public.shops s on s.id=v.shop_id
    where v.user_id=auth.uid() and not public.is_anonymous_user()
  ), page as (
    select * from visits order by visited_on desc,created_at desc,id
    offset greatest(0,p_offset) limit least(100,greatest(1,p_limit))
  )
  select jsonb_build_object(
    'visit_count',(select count(*) from visits),
    'shop_count',(select count(distinct shop_id) from visits),
    'prefecture_count',(select count(distinct prefecture) from visits where nullif(trim(prefecture),'') is not null),
    'brand_count',(select count(distinct vb.brand_id) from visits v join public.shop_visit_brands vb on vb.visit_id=v.id),
    'visits',coalesce((select jsonb_agg(jsonb_build_object(
      'id',p.id,'shop_id',p.shop_id,'shop_name',p.shop_name,'prefecture',p.prefecture,'city',p.city,
      'shop_active',p.shop_active,'visited_on',p.visited_on,'memo',p.memo,
      'comment',(select c.comment from public.shop_comments c where c.id=p.comment_id and not c.is_deleted),
      'brands',coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'name',b.name,'is_active',b.is_active) order by b.name,b.id)
        from public.shop_visit_brands vb join public.brands b on b.id=vb.brand_id where vb.visit_id=p.id),'[]'::jsonb)
      ) order by p.visited_on desc,p.created_at desc,p.id) from page p),'[]'::jsonb)
  );
$$;
notify pgrst, 'reload schema';
