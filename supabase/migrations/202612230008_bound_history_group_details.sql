-- Use the time-ordered index even when both bounds share a timestamp.
create or replace function public.history_group_details(
  p_first_id uuid,p_last_id uuid,p_offset integer default 0,p_limit integer default 20
) returns table(
  id uuid,entity_type text,entity_id uuid,action text,
  before_data jsonb,after_data jsonb,created_at timestamptz,reason text,user_name text
)
language sql stable security definer set search_path='' as $$
  with bounds as (
    select f.id as first_id,f.created_at as first_time,l.id as last_id,l.created_at as last_time,
      f.entity_type,f.entity_id,f.changed_by,
      coalesce(f.after_data->>'shop_id',f.before_data->>'shop_id',f.entity_id::text) as shop_key
    from public.change_histories f cross join public.change_histories l
    where f.id=p_first_id and l.id=p_last_id
      and (f.created_at at time zone 'Asia/Tokyo')::date=(l.created_at at time zone 'Asia/Tokyo')::date
  ), page as materialized (
    select h.id,h.created_at from bounds b join public.change_histories h on h.entity_type=b.entity_type
      and h.created_at>=b.last_time and h.created_at<=b.first_time
      and (h.created_at<b.first_time or (h.created_at=b.first_time and h.id>=b.first_id))
      and (h.created_at>b.last_time or (h.created_at=b.last_time and h.id<=b.last_id))
      and (h.changed_by=b.changed_by or (b.changed_by is null and h.id=b.first_id))
      and ((h.entity_type='shop_brand' and coalesce(h.after_data->>'shop_id',h.before_data->>'shop_id',h.entity_id::text)=b.shop_key)
        or (h.entity_type<>'shop_brand' and h.entity_id=b.entity_id))
    where not (
      h.entity_type='shop_brand' and h.action='update'
      and h.before_data is not null and h.after_data is not null
      and (h.before_data-array['first_seen_at','last_seen_at','updated_at'])
          =(h.after_data-array['first_seen_at','last_seen_at','updated_at'])
    )
    order by h.created_at desc,h.id
    offset greatest(coalesce(p_offset,0),0)
    limit least(greatest(coalesce(p_limit,20),1),100)
  )
  select h.id,h.entity_type,h.entity_id,h.action,h.before_data,h.after_data,h.created_at,h.reason,
    coalesce(editor.name,'削除済みユーザー')
  from page p join public.change_histories h on h.id=p.id
  left join public.users editor on editor.id=h.changed_by
  order by p.created_at desc,p.id
$$;

notify pgrst, 'reload schema';
