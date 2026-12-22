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
  select history.id,history.entity_type,history.entity_id,history.action,
    history.before_data,history.after_data,history.created_at,history.reason,
    coalesce(editor.name,'削除済みユーザー'),count(*) over()
  from public.change_histories history
  left join public.users editor on editor.id=history.changed_by
  where (p_include_admin or not coalesce(editor.role='admin',history.deleted_editor_was_admin))
    -- Sightings maintain confirmation dates. Only a change to the actual
    -- availability or registration data belongs in the public update history.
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
  order by history.created_at desc,history.id
  offset greatest(coalesce(p_offset,0),0)
  limit least(greatest(coalesce(p_limit,30),1),100)
$$;

notify pgrst, 'reload schema';
