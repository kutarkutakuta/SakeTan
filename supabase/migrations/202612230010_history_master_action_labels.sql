-- Return each distinct master operation in a group without loading the detail entries.
create function public.history_feed_action_page(
  p_day date,
  p_entity_type text default null,
  p_entity_id uuid default null,
  p_shop_id uuid default null,
  p_actor text default 'all',
  p_offset integer default 0,
  p_limit integer default 30
) returns table(
  id uuid,entity_type text,entity_id uuid,action text,
  before_data jsonb,after_data jsonb,created_at timestamptz,reason text,
  user_name text,changed_by uuid,last_id uuid,last_created_at timestamptz,
  group_count bigint,shop_brand_count bigint,master_actions text[],day_count bigint,total_count bigint,group_total bigint
)
language sql stable security definer set search_path='' as $$
  with visible as (
    select h.id,h.created_at,h.entity_type,h.action,
      case when h.entity_type='shop_brand' then 'shop' else h.entity_type end as target_type,
      case when h.entity_type='shop_brand' then coalesce(h.after_data->>'shop_id',h.before_data->>'shop_id',h.entity_id::text)
           else h.entity_id::text end as target,
      coalesce('user:'||h.changed_by::text,'history:'||h.id::text) as actor
    from public.change_histories h
    left join public.users editor on editor.id=h.changed_by
    where h.created_at >= (p_day::timestamp at time zone 'Asia/Tokyo')
      and h.created_at < ((p_day+1)::timestamp at time zone 'Asia/Tokyo')
      and (p_actor='all' or (p_actor='non_admin' and not coalesce(editor.role='admin',h.deleted_editor_was_admin))
        or (p_actor='self' and h.changed_by=auth.uid()))
      and not (
        h.entity_type='shop_brand' and h.action='update'
        and h.before_data is not null and h.after_data is not null
        and (h.before_data-array['first_seen_at','last_seen_at','updated_at'])
            =(h.after_data-array['first_seen_at','last_seen_at','updated_at'])
      )
      and (p_entity_type is null or h.entity_type=p_entity_type)
      and (p_entity_id is null or h.entity_id=p_entity_id)
      and (p_shop_id is null or (h.entity_type='shop' and h.entity_id=p_shop_id)
        or (h.entity_type='shop_brand' and coalesce(h.after_data->>'shop_id',h.before_data->>'shop_id')=p_shop_id::text))
  ), grouped as (
    select (array_agg(v.id order by v.created_at desc,v.id))[1] as first_id,
      (array_agg(v.id order by v.created_at,v.id desc))[1] as last_id,
      max(v.created_at) as first_time,min(v.created_at) as last_time,
      count(*) as group_count,count(*) filter (where v.entity_type='shop_brand') as shop_brand_count,
      coalesce(array_agg(distinct v.action order by v.action) filter (where v.entity_type<>'shop_brand'),array[]::text[]) as master_actions
    from visible v group by v.target_type,v.target,v.actor
  ), counted as (
    select g.*,sum(g.group_count) over ()::bigint as total_count,count(*) over () as group_total
    from grouped g
  ), page as materialized (
    select * from counted c order by c.first_time desc,c.first_id
    offset greatest(coalesce(p_offset,0),0)
    limit least(greatest(coalesce(p_limit,30),1),100)
  )
  select h.id,h.entity_type,h.entity_id,h.action,h.before_data,h.after_data,h.created_at,h.reason,
    coalesce(editor.name,'削除済みユーザー'),h.changed_by,p.last_id,p.last_time,
    p.group_count,p.shop_brand_count,p.master_actions,p.total_count,p.total_count,p.group_total
  from page p join public.change_histories h on h.id=p.first_id
  left join public.users editor on editor.id=h.changed_by
  order by p.first_time desc,p.first_id
$$;

revoke execute on function public.history_feed_action_page(date,text,uuid,uuid,text,integer,integer) from public,anon,authenticated;
grant execute on function public.history_feed_action_page(date,text,uuid,uuid,text,integer,integer) to anon,authenticated;
notify pgrst,'reload schema';
