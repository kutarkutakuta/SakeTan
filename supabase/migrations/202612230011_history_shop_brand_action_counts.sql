-- Group the same target and editor separately for each operation on that day.
-- Shop-brand removal and re-registration are transitions, even when the audit
-- action itself is "update" or "restore".
create function saketan_private.history_operation_category(
  p_entity_type text,p_action text,p_before jsonb,p_after jsonb
) returns text language sql immutable set search_path='' as $$
  select case
    when p_entity_type<>'shop_brand' then p_action
    when p_action='create' then 'create'
    when p_action='deactivate'
      or (p_after->>'status'='removed' and p_before->>'status' is distinct from 'removed')
      or (p_before->>'is_active'='true' and p_after->>'is_active'='false') then 'deactivate'
    when (p_before->>'status'='removed' and p_after->>'status' is distinct from 'removed')
      or (p_before->>'is_active'='false' and p_after->>'is_active'='true') then 'create'
    else 'update'
  end
$$;

revoke execute on function saketan_private.history_operation_category(text,text,jsonb,jsonb) from public,anon,authenticated;

create function public.history_feed_operation_page(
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
  group_count bigint,group_operation text,day_count bigint,total_count bigint,group_total bigint
)
language sql stable security definer set search_path='' as $$
  with visible as (
    select h.id,h.created_at,h.entity_type,
      saketan_private.history_operation_category(h.entity_type,h.action,h.before_data,h.after_data) as operation,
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
      count(*) as group_count,v.operation as group_operation
    from visible v group by v.entity_type,v.target,v.actor,v.operation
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
    p.group_count,p.group_operation,p.total_count,p.total_count,p.group_total
  from page p join public.change_histories h on h.id=p.first_id
  left join public.users editor on editor.id=h.changed_by
  order by p.first_time desc,p.first_id
$$;

create function public.history_operation_group_details(
  p_first_id uuid,p_last_id uuid,p_offset integer default 0,p_limit integer default 20,
  p_entity_type text default null,p_entity_id uuid default null
) returns table(
  id uuid,entity_type text,entity_id uuid,action text,
  before_data jsonb,after_data jsonb,created_at timestamptz,reason text,user_name text
)
language sql stable security definer set search_path='' as $$
  with bounds as (
    select f.id as first_id,f.created_at as first_time,l.id as last_id,l.created_at as last_time,
      f.changed_by,f.entity_type,
      saketan_private.history_operation_category(f.entity_type,f.action,f.before_data,f.after_data) as operation,
      case when f.entity_type='shop_brand' then coalesce(f.after_data->>'shop_id',f.before_data->>'shop_id',f.entity_id::text)
           else f.entity_id::text end as target
    from public.change_histories f cross join public.change_histories l
    where f.id=p_first_id and l.id=p_last_id
      and (f.created_at at time zone 'Asia/Tokyo')::date=(l.created_at at time zone 'Asia/Tokyo')::date
  ), page as materialized (
    select h.id,h.created_at from bounds b join public.change_histories h
      on h.entity_type=b.entity_type and h.created_at>=b.last_time and h.created_at<=b.first_time
      and (h.created_at<b.first_time or (h.created_at=b.first_time and h.id>=b.first_id))
      and (h.created_at>b.last_time or (h.created_at=b.last_time and h.id<=b.last_id))
      and (h.changed_by=b.changed_by or (b.changed_by is null and h.id=b.first_id))
      and (case when h.entity_type='shop_brand' then coalesce(h.after_data->>'shop_id',h.before_data->>'shop_id',h.entity_id::text)
           else h.entity_id::text end)=b.target
      and saketan_private.history_operation_category(h.entity_type,h.action,h.before_data,h.after_data)=b.operation
    where (p_entity_type is null or h.entity_type=p_entity_type)
      and (p_entity_id is null or h.entity_id=p_entity_id)
      and not (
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

revoke execute on function public.history_feed_operation_page(date,text,uuid,uuid,text,integer,integer),public.history_operation_group_details(uuid,uuid,integer,integer,text,uuid) from public,anon,authenticated;
grant execute on function public.history_feed_operation_page(date,text,uuid,uuid,text,integer,integer),public.history_operation_group_details(uuid,uuid,integer,integer,text,uuid) to anon,authenticated;
notify pgrst,'reload schema';
