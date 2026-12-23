-- Keep public history counts and time-ordered pagination on a narrow index.
-- Confirmation-only changes remain excluded, as in history_page.
create index change_histories_public_order_idx
on public.change_histories (created_at desc,id)
include (entity_type,entity_id,changed_by,deleted_editor_was_admin)
where not (
  entity_type='shop_brand' and action='update'
  and before_data is not null and after_data is not null
  and (before_data-array['first_seen_at','last_seen_at','updated_at'])
      =(after_data-array['first_seen_at','last_seen_at','updated_at'])
);

create index change_histories_shop_brand_shop_idx
on public.change_histories (
  (coalesce(after_data->>'shop_id',before_data->>'shop_id')),
  created_at desc,id
)
where entity_type='shop_brand';

create or replace function public.history_page(
  p_entity_type text default null,
  p_entity_id uuid default null,
  p_shop_id uuid default null,
  p_include_admin boolean default true,
  p_offset integer default 0,
  p_limit integer default 30
) returns table(
  id uuid,entity_type text,entity_id uuid,action text,
  before_data jsonb,after_data jsonb,created_at timestamptz,reason text,
  user_name text,total_count bigint
)
language sql stable security definer set search_path='' as $$
  with matched as not materialized (
    select history.id,history.created_at
    from public.change_histories history
    left join public.users editor on editor.id=history.changed_by
    where (p_include_admin or not coalesce(editor.role='admin',history.deleted_editor_was_admin))
      and not (
        history.entity_type='shop_brand' and history.action='update'
        and history.before_data is not null and history.after_data is not null
        and (history.before_data-array['first_seen_at','last_seen_at','updated_at'])
            =(history.after_data-array['first_seen_at','last_seen_at','updated_at'])
      )
      and (
        (
          p_shop_id is not null and (
            (history.entity_type='shop' and history.entity_id=p_shop_id)
            or (
              history.entity_type='shop_brand'
              and coalesce(history.after_data->>'shop_id',history.before_data->>'shop_id')=p_shop_id::text
            )
          )
        )
        or (
          p_shop_id is null
          and (p_entity_type is null or history.entity_type=p_entity_type)
          and (p_entity_id is null or history.entity_id=p_entity_id)
        )
      )
  ), page_ids as materialized (
    select matched.id,matched.created_at
    from matched
    order by matched.created_at desc,matched.id
    offset greatest(coalesce(p_offset,0),0)
    limit least(greatest(coalesce(p_limit,30),1),100)
  ), totals as (
    select count(*) as total_count from matched
  )
  select history.id,history.entity_type,history.entity_id,history.action,
    history.before_data,history.after_data,history.created_at,history.reason,
    coalesce(editor.name,'削除済みユーザー'),totals.total_count
  from page_ids
  join public.change_histories history on history.id=page_ids.id
  left join public.users editor on editor.id=history.changed_by
  cross join totals
  order by page_ids.created_at desc,page_ids.id
$$;

notify pgrst, 'reload schema';
