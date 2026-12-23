-- The common unscoped view can count using the covering history index without
-- fetching the JSON snapshots or joining editors. Keep scoped and actor filters
-- on a separate branch so the optional shop expression cannot defeat that plan.
create or replace function public.history_feed_days_in_range(
  p_from date default null,
  p_to date default null,
  p_entity_type text default null,
  p_entity_id uuid default null,
  p_shop_id uuid default null,
  p_actor text default 'all',
  p_offset integer default 0,
  p_limit integer default 15
) returns table(day date,day_count bigint,total_count bigint,day_total bigint)
language sql stable security definer set search_path='' as $$
  with counts as (
    select (h.created_at at time zone 'Asia/Tokyo')::date as day,count(*) as day_count
    from public.change_histories h
    where p_actor='all' and p_shop_id is null
      and (p_from is null or h.created_at >= (p_from::timestamp at time zone 'Asia/Tokyo'))
      and (p_to is null or h.created_at < ((p_to+1)::timestamp at time zone 'Asia/Tokyo'))
      and (p_entity_type is null or h.entity_type=p_entity_type)
      and (p_entity_id is null or h.entity_id=p_entity_id)
      and not (
        h.entity_type='shop_brand' and h.action='update'
        and h.before_data is not null and h.after_data is not null
        and (h.before_data-array['first_seen_at','last_seen_at','updated_at'])
            =(h.after_data-array['first_seen_at','last_seen_at','updated_at'])
      )
    group by 1
    union all
    select (h.created_at at time zone 'Asia/Tokyo')::date as day,count(*) as day_count
    from public.change_histories h
    left join public.users editor on editor.id=h.changed_by
    where (p_actor is distinct from 'all' or p_shop_id is not null)
      and (p_actor='all' or (p_actor='non_admin' and not coalesce(editor.role='admin',h.deleted_editor_was_admin))
        or (p_actor='self' and h.changed_by=auth.uid()))
      and not (
        h.entity_type='shop_brand' and h.action='update'
        and h.before_data is not null and h.after_data is not null
        and (h.before_data-array['first_seen_at','last_seen_at','updated_at'])
            =(h.after_data-array['first_seen_at','last_seen_at','updated_at'])
      )
      and (p_from is null or h.created_at >= (p_from::timestamp at time zone 'Asia/Tokyo'))
      and (p_to is null or h.created_at < ((p_to+1)::timestamp at time zone 'Asia/Tokyo'))
      and (p_entity_type is null or h.entity_type=p_entity_type)
      and (p_entity_id is null or h.entity_id=p_entity_id)
      and (p_shop_id is null or (h.entity_type='shop' and h.entity_id=p_shop_id)
        or (h.entity_type='shop_brand' and coalesce(h.after_data->>'shop_id',h.before_data->>'shop_id')=p_shop_id::text))
    group by 1
  )
  select counts.day,counts.day_count,sum(counts.day_count) over ()::bigint,count(*) over ()
  from counts order by counts.day desc
  offset greatest(coalesce(p_offset,0),0)
  limit least(greatest(coalesce(p_limit,15),1),31)
$$;

revoke execute on function public.history_feed_days_in_range(date,date,text,uuid,uuid,text,integer,integer) from public,anon,authenticated;
grant execute on function public.history_feed_days_in_range(date,date,text,uuid,uuid,text,integer,integer) to anon,authenticated;

notify pgrst,'reload schema';
