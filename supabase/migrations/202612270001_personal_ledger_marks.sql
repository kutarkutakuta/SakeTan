-- A null brand means the shop footprint. Explicit choices override the
-- historical default without rewriting, deleting or republishing any posts.
create table saketan_private.ledger_marks (
  user_id uuid not null references public.users(id) on delete cascade,
  shop_id uuid not null references public.shops(id) on delete cascade,
  brand_id uuid references public.brands(id) on delete cascade,
  checked boolean not null,
  marked_at timestamptz not null default now(),
  listed_at timestamptz,
  unique nulls not distinct(user_id,shop_id,brand_id)
);
revoke all on saketan_private.ledger_marks from public,anon,authenticated;

create function saketan_private.my_marks(p_shop_id uuid default null)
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
    order by c.shop_id,c.brand_id,c.explicit desc,c.marked_at desc
  ) t where t.checked;
$$;
revoke execute on function saketan_private.my_marks(uuid) from public,anon,authenticated;

create or replace function public.my_footprint_shop_ids()
returns table(shop_id uuid) language sql stable security definer set search_path='' as $$
  select m.shop_id from saketan_private.my_marks() m where m.brand_id is null order by m.shop_id;
$$;

create function public.my_shop_marks(p_shop_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'visited',count(*)>count(m.brand_id),
    'brands',coalesce(jsonb_agg(m.brand_id) filter(where m.brand_id is not null),'[]')
  ) from saketan_private.my_marks(p_shop_id) m where m.shop_id=p_shop_id;
$$;

create or replace function public.assert_change_quota(p_max integer) returns void
language plpgsql security definer set search_path='' as $$
declare recent_count integer;
begin
  if auth.uid() is null then
    raise exception '操作ユーザーを確認できません' using errcode='42501';
  end if;

  -- Signed-in users can make repeated changes. Anonymous sessions remain rate-limited.
  if not public.is_anonymous_user() then
    return;
  end if;

  p_max := least(p_max, 10);

  select count(*)::integer into recent_count
  from public.change_histories
  where changed_by=auth.uid()
    and created_at>now()-interval '1 hour'
    and coalesce(reason,'') not like '取扱銘柄一括コピー:%';
  -- Private additions and redacted confirmations now share the same link.
  -- Count each history row once, regardless of the current visibility.
  recent_count := recent_count + (
    select count(*) from saketan_private.ledger_history l
    join public.shop_comments c on c.id=l.post_id
    join public.change_histories h on h.id=l.history_id
    where c.user_id=auth.uid() and h.changed_by is null and h.created_at>now()-interval '1 hour'
  );
  recent_count := recent_count + (
    select count(*) from saketan_private.ledger_marks
    where user_id=auth.uid() and listed_at>now()-interval '1 hour'
  );
  if recent_count>=p_max then
    raise exception '短時間の変更回数が上限に達しました。時間をおいてお試しください'
      using errcode='P0001';
  end if;
end $$;

create function public.set_my_shop_mark(p_shop_id uuid,p_brand_id uuid,p_checked boolean,p_add_listing boolean default false)
returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); added boolean:=false;
begin
  if actor is null or p_checked is null then raise insufficient_privilege; end if;
  if not exists(select 1 from public.shops where id=p_shop_id and is_active)
    then raise exception '酒屋が見つかりません'; end if;
  if p_checked and p_brand_id is not null then
    if not exists(select 1 from public.brands where id=p_brand_id and is_active)
      then raise exception '銘柄が見つかりません'; end if;
    if p_add_listing then
      perform pg_advisory_xact_lock(hashtextextended('ledger-listing:'||actor::text,0));
      added := saketan_private.add_missing_ledger_brand(p_shop_id,p_brand_id);
    elsif not exists(select 1 from public.shop_brands where shop_id=p_shop_id and brand_id=p_brand_id
      and status in ('available','unavailable')) then
      raise exception '取扱銘柄を再読み込みしてください';
    end if;
  end if;
  insert into saketan_private.ledger_marks as m(user_id,shop_id,brand_id,checked,listed_at)
  values(actor,p_shop_id,p_brand_id,p_checked,case when added then now() end)
  on conflict(user_id,shop_id,brand_id) do update
    set checked=excluded.checked,marked_at=now(),listed_at=coalesce(excluded.listed_at,m.listed_at)
    where m.checked<>excluded.checked or added;
  return added;
end $$;

create function public.my_ledger_collection()
returns jsonb language sql stable security definer set search_path='' as $$
  with marks as materialized (select * from saketan_private.my_marks()),
  shop_records as (
    select s.id,s.name,s.name_kana,s.prefecture,s.city,s.is_active,s.social_urls,
      (select jsonb_build_object('username',i.username,'image_url',i.image_url)
        from public.shop_instagram_profiles i where i.shop_id=s.id and s.is_active
        and (public.is_admin() or (select show_publicly from public.instagram_profile_settings where singleton))) as instagram_profile,
      (select jsonb_build_object('image_url',i.image_url,'use_image_url',true)
        from public.shop_icons i where i.shop_id=s.id and s.is_active and i.use_image_url) as icon,
      bool_or(m.brand_id is null) as visited,max(m.marked_at) as updated,
      coalesce(jsonb_agg(m.brand_id order by m.marked_at desc,m.brand_id)
        filter(where m.brand_id is not null),'[]') as brand_ids
    from marks m join public.shops s on s.id=m.shop_id group by s.id
  ), brand_records as (
    select b.id,b.name,b.name_kana,b.brewery_id,b.is_active,b.registration_status,b.requested_brewery_name,
      b.sakenowa_rank,b.sakenowa_area_rank,b.sakenowa_area_name,
      (select jsonb_build_object(
        'id',w.id,'name',w.name,'name_kana',w.name_kana,'prefecture',w.prefecture,
        'social_urls',w.social_urls,'is_active',w.is_active,
        'instagram_profile',(select jsonb_build_object('username',i.username,'image_url',i.image_url)
          from public.brewery_instagram_profiles i where i.brewery_id=w.id and w.is_active
            and (public.is_admin() or (select show_publicly from public.instagram_profile_settings where singleton))),
        'icon',(select jsonb_build_object('image_url',i.image_url,'use_image_url',true)
          from public.brewery_icons i where i.brewery_id=w.id and w.is_active and i.use_image_url)
      ) from public.breweries w where w.id=b.brewery_id) as breweries,
      jsonb_agg(jsonb_build_object('shop_id',s.id,'shop_name',s.name,'shop_active',s.is_active,
        'created_at',m.marked_at) order by m.marked_at desc,s.id) as encounters
    from marks m join public.shops s on s.id=m.shop_id join public.brands b on b.id=m.brand_id group by b.id
  )
  select jsonb_build_object(
    'shops',coalesce((select jsonb_agg(t order by t.updated desc,t.id) from shop_records t),'[]'),
    'recorded_brands',coalesce((select jsonb_agg(t) from brand_records t),'[]'),
    'record_count',(select count(*) from public.shop_comments c where c.user_id=auth.uid() and not c.is_deleted)
  );
$$;

revoke execute on function public.my_shop_marks(uuid),public.set_my_shop_mark(uuid,uuid,boolean,boolean),public.my_ledger_collection() from public,anon;
grant execute on function public.my_shop_marks(uuid),public.set_my_shop_mark(uuid,uuid,boolean,boolean),public.my_ledger_collection() to authenticated;

-- A bookmark is independent of purchases, footprints and public history.
create table saketan_private.interests (
  user_id uuid not null references public.users(id) on delete cascade,
  shop_id uuid references public.shops(id) on delete cascade,
  brand_id uuid references public.brands(id) on delete cascade,
  marked_at timestamptz not null default now(),
  check (num_nonnulls(shop_id,brand_id)=1),
  unique nulls not distinct(user_id,shop_id,brand_id)
);
revoke all on saketan_private.interests from public,anon,authenticated;

create function public.set_my_interest(p_type text,p_id uuid,p_checked boolean)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
  if actor is null or p_checked is null or p_id is null or p_type is null
      or p_type not in ('shop','brand') then raise insufficient_privilege; end if;
  if not p_checked then
    delete from saketan_private.interests where user_id=actor and
      case p_type when 'shop' then shop_id=p_id else brand_id=p_id end;
    return;
  end if;
  if p_type='shop' and not exists(select from public.shops where id=p_id and is_active)
    then raise exception '酒屋が見つかりません'; end if;
  if p_type='brand' and not exists(select from public.brands where id=p_id and is_active
    and registration_status in ('approved','pending'))
    then raise exception '銘柄が見つかりません'; end if;
  insert into saketan_private.interests(user_id,shop_id,brand_id)
  values(actor,case when p_type='shop' then p_id end,case when p_type='brand' then p_id end)
  on conflict do nothing;
end $$;

create function public.my_interest_ids(p_type text)
returns setof uuid language sql stable security definer set search_path='' as $$
  select i.shop_id from saketan_private.interests i join public.shops s on s.id=i.shop_id
    where p_type='shop' and i.user_id=auth.uid() and s.is_active
  union all
  select i.brand_id from saketan_private.interests i join public.brands b on b.id=i.brand_id
    where p_type='brand' and i.user_id=auth.uid() and b.is_active and b.registration_status in ('approved','pending');
$$;

create function public.my_personal_marks()
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'shop',array(select public.my_interest_ids('shop')),
    'brand',array(select public.my_interest_ids('brand')),
    'visit',array(select shop_id from public.my_footprint_shop_ids())
  );
$$;

-- Filter before the map result limit, and return even matching brands outside
-- the normal top ten preview. Each shop appears once.
create function public.search_my_interests(
  p_interest text,p_visit_filter text default 'all',p_brand_id uuid default null,
  p_south double precision default -90,p_north double precision default 90,
  p_west double precision default -180,p_east double precision default 180
) returns table(id uuid,name text,name_kana text,prefecture text,city text,
  latitude double precision,longitude double precision,is_active boolean,
  seeking_brand_info boolean,matched_brands jsonb)
language sql stable security invoker set search_path='' as $$
  with matches as (
    select sb.shop_id,jsonb_agg(jsonb_build_object(
      'id',b.id,'name',b.name,'registration_status',b.registration_status,
      'sakenowa_rank',b.sakenowa_rank,'sakenowa_area_rank',b.sakenowa_area_rank,
      'sakenowa_area_name',b.sakenowa_area_name
    ) order by b.sakenowa_rank,b.name,b.id) as brands
    from public.shop_brands sb join public.brands b on b.id=sb.brand_id
    where p_interest='brand' and sb.is_active and sb.status='available'
      and b.id in (select public.my_interest_ids('brand'))
    group by sb.shop_id
  )
  select s.id,s.name,s.name_kana,s.prefecture,s.city,s.latitude,s.longitude,s.is_active,
    s.seeking_brand_info,m.brands
  from public.search_shops('',p_brand_id,p_south,p_north,p_west,p_east) s
  left join matches m on m.shop_id=s.id
  where case p_interest
    when 'brand' then m.shop_id is not null
    when 'shop' then s.id in (select public.my_interest_ids('shop'))
    else false end
  and case p_visit_filter
    when 'all' then true
    when 'visited' then s.id in (select v.shop_id from public.my_footprint_shop_ids() v)
    when 'unvisited' then s.id not in (select v.shop_id from public.my_footprint_shop_ids() v)
    else false end;
$$;

revoke execute on function public.my_interest_ids(text) from public;
-- The public directory can also be opened without a session. In that case
-- auth.uid() is null and the personal filter always returns an empty set.
grant execute on function public.my_interest_ids(text) to anon,authenticated;
revoke execute on function public.set_my_interest(text,uuid,boolean),public.my_personal_marks(),
  public.search_my_interests(text,text,uuid,double precision,double precision,double precision,double precision) from public,anon;
grant execute on function public.set_my_interest(text,uuid,boolean),public.my_personal_marks(),
  public.search_my_interests(text,text,uuid,double precision,double precision,double precision,double precision) to authenticated;

create or replace function public.claim_anonymous_account_transfer(p_token uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare source_user uuid;
begin
  if auth.uid() is null or exists(
    select 1 from auth.users
    where id=auth.uid() and is_anonymous
  ) then
    raise exception '保存済みアカウントでログインしてください' using errcode='42501';
  end if;

  select anonymous_user_id into source_user
  from saketan_private.anonymous_account_transfers
  where token=p_token and expires_at>now()
  for update;
  if source_user is null or not exists(
    select 1 from auth.users where id=source_user and is_anonymous
  ) then
    raise exception '引き継ぎ情報が見つかりません' using errcode='42501';
  end if;

  perform set_config('saketan.account_transfer','true',true);
  insert into saketan_private.interests as target(user_id,shop_id,brand_id,marked_at)
    select auth.uid(),shop_id,brand_id,marked_at from saketan_private.interests where user_id=source_user
    on conflict(user_id,shop_id,brand_id) do update set marked_at=least(target.marked_at,excluded.marked_at);
  delete from saketan_private.interests where user_id=source_user;
  insert into saketan_private.ledger_marks as target(user_id,shop_id,brand_id,checked,marked_at,listed_at)
    select auth.uid(),shop_id,brand_id,checked,marked_at,listed_at
    from saketan_private.ledger_marks where user_id=source_user
  on conflict(user_id,shop_id,brand_id) do update
    set checked=excluded.checked,marked_at=excluded.marked_at
    where excluded.marked_at>target.marked_at;
  delete from saketan_private.ledger_marks where user_id=source_user;
  update public.breweries set created_by=auth.uid() where created_by=source_user;
  update public.brands set created_by=auth.uid() where created_by=source_user;
  update public.shops set created_by=auth.uid() where created_by=source_user;
  update public.shop_brands set created_by=auth.uid() where created_by=source_user;
  update public.sightings set user_id=auth.uid() where user_id=source_user;
  update public.shop_comments
  set user_id=auth.uid(), posted_anonymously=false
  where user_id=source_user;

  update public.change_histories
  set changed_by=auth.uid()
  where changed_by=source_user;
  perform set_config('saketan.account_transfer','false',true);

  delete from saketan_private.anonymous_account_transfers where token=p_token;
  return source_user;
end $$;
