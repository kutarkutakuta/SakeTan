-- A later purchase post counts again after unchecking a past purchase.
-- Explicit shop footprints remain independent of purchase posts.
create or replace function saketan_private.my_marks(p_shop_id uuid default null)
returns table(shop_id uuid,brand_id uuid,marked_at timestamptz)
language sql stable security definer set search_path='' as $$
  with posts as materialized (
    select c.id,c.shop_id,c.is_visited,c.created_at from public.shop_comments c
    where c.user_id=auth.uid() and not c.is_deleted
      and (p_shop_id is null or c.shop_id=p_shop_id)
  ), choices as (
    select m.shop_id,m.brand_id,m.marked_at,m.checked,true as explicit
    from saketan_private.ledger_marks m
    where m.user_id=auth.uid() and (p_shop_id is null or m.shop_id=p_shop_id)
    union all
    select p.shop_id,null,p.created_at,true,false from posts p where p.is_visited
    union all
    select p.shop_id,b.brand_id,p.created_at,true,false
    from posts p join public.shop_post_brands b on b.post_id=p.id
  )
  select t.shop_id,t.brand_id,t.marked_at from (
    select distinct on (c.shop_id,c.brand_id) c.* from choices c
    order by c.shop_id,c.brand_id,
      (c.brand_id is null and c.explicit) desc,c.marked_at desc,c.explicit desc
  ) t where t.checked;
$$;
