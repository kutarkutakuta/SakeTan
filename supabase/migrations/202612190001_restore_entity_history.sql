create function public.restore_entity_history(
  p_entity_type text,
  p_entity_id uuid,
  p_history_id uuid
) returns void
language plpgsql security definer set search_path='' as $$
declare
  anchor public.change_histories;
  master_table text;
  master_fields text[];
  master_data jsonb;
  historical_fields jsonb;
  payload jsonb;
  relation record;
  relation_snapshot jsonb;
  restored_status text;
  restore_reason text;
begin
  if not public.is_admin() then
    raise exception '管理者のみ復元できます' using errcode='42501';
  end if;

  case p_entity_type
    when 'shop' then
      master_table='shops';
      master_fields=array[
        'name','name_kana','prefecture','city','latitude','longitude',
        'google_place_id','is_active','geocode_source','geocode_precision',
        'geocoded_at','seeking_brand_info','official_website_url','online_shop_url','social_urls'
      ];
    when 'brand' then
      master_table='brands';
      master_fields=array['name','name_kana','brewery_id','is_active'];
    when 'brewery' then
      master_table='breweries';
      master_fields=array['name','name_kana','prefecture','website_url','social_urls','is_active'];
    else raise exception '復元対象が不正です';
  end case;

  select * into anchor from public.change_histories
  where id=p_history_id and (
    (entity_type=p_entity_type and entity_id=p_entity_id)
    or (p_entity_type='shop' and entity_type='shop_brand' and coalesce(
      after_data->>'shop_id',before_data->>'shop_id'
    )=p_entity_id::text)
  );
  if not found or anchor.after_data is null then
    raise exception '対象の履歴が見つかりません';
  end if;

  execute format('select to_jsonb(t) from public.%I t where id=$1 for update',master_table)
    using p_entity_id into master_data;
  if master_data is null then raise exception '復元対象が見つかりません'; end if;
  if p_entity_type='shop' then
    perform 1 from public.shop_brands where shop_id=p_entity_id order by id for update;
  end if;

  -- Reconstruct master fields from the first subsequent version. This also
  -- supplies fields introduced after an older history snapshot was recorded.
  select coalesce(jsonb_object_agg(field_name,field_value),'{}'::jsonb)
  into historical_fields
  from (
    select distinct on (field.key) field.key as field_name,field.value as field_value
    from public.change_histories h
    cross join lateral jsonb_each(h.before_data) field
    where h.entity_type=p_entity_type and h.entity_id=p_entity_id
      and h.created_at>anchor.created_at and field.key=any(master_fields)
    order by field.key,h.created_at,(h.before_data->>'updated_at')::timestamptz nulls first,h.id
  ) fields;
  if anchor.entity_type=p_entity_type then
    historical_fields=historical_fields||anchor.after_data;
  end if;
  select coalesce(jsonb_object_agg(field.key,field.value),'{}'::jsonb)
  into payload
  from jsonb_each(historical_fields) field
  where field.key=any(master_fields);

  restore_reason='履歴 '||anchor.id||' の時点に'||case p_entity_type
    when 'shop' then '酒屋全体' when 'brand' then '銘柄' else '酒蔵' end||'を復元';
  perform set_config('saketan.restore','true',true);
  perform set_config('saketan.reason',restore_reason,true);
  if exists(
    select 1 from jsonb_each(payload) field
    where master_data->field.key is distinct from field.value
      and not (field.key='geocoded_at' and payload->>'geocode_source'='google')
  ) then
    perform public.save_master(p_entity_type,p_entity_id,payload,restore_reason);
  end if;

  if p_entity_type='shop' then
    -- Reverse the changes to each relation made after the selected time.
    -- A later addition is withdrawn using the normal removed status.
    for relation in
      select sb.id,sb.status,sb.created_at,h.created_at as change_at,h.before_data,
        prior.created_at as prior_at,prior.after_data as prior_data,
        imported.prior_at as prior_import_at,imported.later_at as later_import_at
      from public.shop_brands sb
      left join lateral (
        select history.id,history.created_at,history.before_data
        from public.change_histories history
        where history.entity_type='shop_brand' and history.entity_id=sb.id
          and history.created_at>anchor.created_at
        order by history.created_at,(history.before_data->>'updated_at')::timestamptz nulls first,history.id
        limit 1
      ) h on true
      left join lateral (
        select history.created_at,history.after_data
        from public.change_histories history
        where history.entity_type='shop_brand' and history.entity_id=sb.id
          and history.created_at<=anchor.created_at
        order by history.created_at desc,history.id desc
        limit 1
      ) prior on true
      left join lateral (
        select max(product_import.created_at) filter(where product_import.created_at<=anchor.created_at) as prior_at,
          min(product_import.created_at) filter(where product_import.created_at>anchor.created_at) as later_at
        from public.shop_product_imports product_import
        join public.shop_product_import_items item on item.import_id=product_import.id
        where product_import.shop_id=sb.shop_id and item.brand_id=sb.brand_id
      ) imported on true
      where sb.shop_id=p_entity_id
        and (sb.created_at>anchor.created_at or h.id is not null or imported.later_at is not null)
      order by sb.id
    loop
      if relation.created_at>anchor.created_at then
        restored_status='removed';
      else
        relation_snapshot=relation.before_data;
        -- Official-site imports can reactivate a relation without a user audit.
        -- When the first later event is an import, consult the earlier events.
        if relation.later_import_at is not null and (
          relation.change_at is null or relation.later_import_at<relation.change_at
        ) then
          if relation.prior_import_at is not null and (
            relation.prior_at is null or relation.prior_import_at>=relation.prior_at
          ) then
            relation_snapshot='{"status":"available"}'::jsonb;
          else
            relation_snapshot=relation.prior_data;
          end if;
        end if;
        if relation_snapshot is null then continue; end if;
        restored_status=coalesce(relation_snapshot->>'status',case
          when (relation_snapshot->>'is_active')::boolean then 'available' else 'incorrect' end);
      end if;
      if relation.status is distinct from restored_status then
        update public.shop_brands
        set status=restored_status,is_active=(restored_status='available')
        where id=relation.id;
      end if;
    end loop;
  end if;
  perform set_config('saketan.restore','false',true);
  perform set_config('saketan.reason','',true);
end $$;

revoke execute on function public.restore_entity_history(text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.restore_entity_history(text,uuid,uuid) to authenticated;
notify pgrst, 'reload schema';
