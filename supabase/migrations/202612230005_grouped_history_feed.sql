-- Group only lightweight history keys. Full JSON snapshots are read for visible
-- representatives and, on demand, the selected group's detail page.
create function public.history_feed_page(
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
  group_count bigint,day_count bigint,total_count bigint,group_total bigint
)
language sql stable security definer set search_path='' as $$
  with visible as (
    select h.id,h.created_at,(h.created_at at time zone 'Asia/Tokyo')::date as day,
      h.entity_type,
      case when h.entity_type='shop_brand' then coalesce(h.after_data->>'shop_id',h.before_data->>'shop_id',h.entity_id::text)
           else h.entity_id::text end as target,
      coalesce('user:'||h.changed_by::text,'history:'||h.id::text) as actor
    from public.change_histories h
    left join public.users editor on editor.id=h.changed_by
    where (p_actor='all' or (p_actor='non_admin' and not coalesce(editor.role='admin',h.deleted_editor_was_admin))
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
  ), boundaries as (
    select v.id,v.created_at,v.day,
      case when row(v.day,v.entity_type,v.target,v.actor) is distinct from
        lag(row(v.day,v.entity_type,v.target,v.actor)) over (order by v.created_at desc,v.id)
        then 1 else 0 end as starts_group
    from visible v
  ), numbered as (
    select b.id,b.created_at,b.day,sum(b.starts_group) over (order by b.created_at desc,b.id rows unbounded preceding) as group_no
    from boundaries b
  ), grouped as (
    select n.day,n.group_no,(array_agg(n.id order by n.created_at desc,n.id))[1] as first_id,
      (array_agg(n.id order by n.created_at,n.id desc))[1] as last_id,
      max(n.created_at) as first_time,min(n.created_at) as last_time,count(*) as group_count
    from numbered n group by n.day,n.group_no
  ), counted as (
    select g.*,sum(g.group_count) over (partition by g.day)::bigint as day_count,
      sum(g.group_count) over ()::bigint as total_count,count(*) over () as group_total
    from grouped g
  ), page as materialized (
    select * from counted c order by c.first_time desc,c.first_id
    offset greatest(coalesce(p_offset,0),0)
    limit least(greatest(coalesce(p_limit,30),1),100)
  )
  select h.id,h.entity_type,h.entity_id,h.action,h.before_data,h.after_data,h.created_at,h.reason,
    coalesce(editor.name,'削除済みユーザー'),h.changed_by,p.last_id,p.last_time,p.group_count,p.day_count,p.total_count,p.group_total
  from page p join public.change_histories h on h.id=p.first_id
  left join public.users editor on editor.id=h.changed_by
  order by p.first_time desc,p.first_id
$$;

create function public.history_group_details(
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

revoke execute on function public.history_feed_page(text,uuid,uuid,text,integer,integer),public.history_group_details(uuid,uuid,integer,integer) from public,anon,authenticated;
grant execute on function public.history_feed_page(text,uuid,uuid,text,integer,integer),public.history_group_details(uuid,uuid,integer,integer) to anon,authenticated;
notify pgrst,'reload schema';
