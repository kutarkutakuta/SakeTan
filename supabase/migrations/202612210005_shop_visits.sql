create table public.shop_visits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  shop_id uuid not null references public.shops(id),
  visited_on date not null default ((now() at time zone 'Asia/Tokyo')::date),
  memo text check (length(memo)<=500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index shop_visits_user_date on public.shop_visits(user_id,visited_on desc,created_at desc,id);
create index shop_visits_user_shop on public.shop_visits(user_id,shop_id);

create table public.shop_visit_brands (
  visit_id uuid not null references public.shop_visits(id) on delete cascade,
  brand_id uuid not null references public.brands(id),
  primary key(visit_id,brand_id)
);

alter table public.shop_visits enable row level security;
alter table public.shop_visit_brands enable row level security;
revoke all on public.shop_visits,public.shop_visit_brands from public,anon,authenticated;
grant select on public.shop_visits,public.shop_visit_brands to authenticated;
create policy shop_visits_owner on public.shop_visits for select to authenticated
  using (user_id=auth.uid() and not public.is_anonymous_user());
create policy shop_visit_brands_owner on public.shop_visit_brands for select to authenticated
  using (exists(select 1 from public.shop_visits v where v.id=visit_id));

-- Saving a visit and confirming each chosen brand is one transaction.
-- Reusing the visit ID after a network retry does not create another sighting.
create function public.record_shop_visit(p_visit_id uuid,p_shop_id uuid,p_visited_on date,p_brand_ids uuid[],p_memo text default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); selected_brand uuid;
begin
  if actor is null or public.is_anonymous_user() then
    raise exception 'ログインしてから足あとを残してください' using errcode='42501';
  end if;
  if p_visit_id is null or p_visited_on is null or p_visited_on>(now() at time zone 'Asia/Tokyo')::date then
    raise exception '訪問日を確認してください';
  end if;
  if length(coalesce(p_memo,''))>500 or p_brand_ids is null or array_position(p_brand_ids,null) is not null then
    raise exception '入力内容を確認してください';
  end if;
  perform 1 from public.shops where id=p_shop_id and is_active for share;
  if not found then raise exception '酒屋が見つかりません'; end if;
  insert into public.shop_visits(id,user_id,shop_id,visited_on,memo)
    values(p_visit_id,actor,p_shop_id,p_visited_on,nullif(trim(p_memo),''))
    on conflict(id) do nothing;
  if not found then
    if exists(select 1 from public.shop_visits v where v.id=p_visit_id and v.user_id=actor and v.shop_id=p_shop_id
      and v.visited_on=p_visited_on and v.memo is not distinct from nullif(trim(p_memo),''))
      and array(select distinct b from unnest(p_brand_ids) b order by b)=array(select brand_id from public.shop_visit_brands where visit_id=p_visit_id order by brand_id)
    then return p_visit_id; end if;
    raise exception '足あとを保存できませんでした' using errcode='42501';
  end if;
  for selected_brand in select distinct b from unnest(p_brand_ids) b order by b loop
    perform 1 from public.brands where id=selected_brand and is_active and registration_status in ('approved','pending') for share;
    if not found then raise exception '銘柄が見つかりません'; end if;
    perform public.post_sighting(p_shop_id,selected_brand,p_visited_on,null);
    insert into public.shop_visit_brands(visit_id,brand_id) values(p_visit_id,selected_brand);
  end loop;
  return p_visit_id;
end $$;

-- Only the authenticated owner's records and summaries are returned.
create function public.my_shop_visits(p_offset integer default 0,p_limit integer default 20)
returns jsonb language sql stable security definer set search_path='' as $$
  with visits as materialized (
    select v.*,s.name as shop_name,s.prefecture,s.city,s.is_active as shop_active
    from public.shop_visits v join public.shops s on s.id=v.shop_id
    where v.user_id=auth.uid() and not public.is_anonymous_user()
  ), page as (
    select * from visits order by visited_on desc,created_at desc,id
    offset greatest(0,p_offset) limit least(100,greatest(1,p_limit))
  )
  select jsonb_build_object(
    'visit_count',(select count(*) from visits),
    'shop_count',(select count(distinct shop_id) from visits),
    'prefecture_count',(select count(distinct prefecture) from visits where nullif(trim(prefecture),'') is not null),
    'brand_count',(select count(distinct vb.brand_id) from visits v join public.shop_visit_brands vb on vb.visit_id=v.id),
    'visits',coalesce((select jsonb_agg(jsonb_build_object(
      'id',p.id,'shop_id',p.shop_id,'shop_name',p.shop_name,'prefecture',p.prefecture,'city',p.city,
      'shop_active',p.shop_active,'visited_on',p.visited_on,'memo',p.memo,
      'brands',coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'name',b.name,'is_active',b.is_active) order by b.name,b.id)
        from public.shop_visit_brands vb join public.brands b on b.id=vb.brand_id where vb.visit_id=p.id),'[]'::jsonb)
      ) order by p.visited_on desc,p.created_at desc,p.id) from page p),'[]'::jsonb)
  );
$$;

create function public.my_visited_shop_ids()
returns table(shop_id uuid) language sql stable security invoker set search_path='' as $$
  select distinct v.shop_id from public.shop_visits v order by v.shop_id;
$$;

-- Apply the personal filter before the public map's result limit and count.
create function public.search_shops_by_visit(
  p_visit_filter text,p_brand_id uuid default null,p_south double precision default -90,
  p_north double precision default 90,p_west double precision default -180,p_east double precision default 180
) returns setof public.shops language sql stable security invoker set search_path='' as $$
  select s.* from public.search_shops('',p_brand_id,p_south,p_north,p_west,p_east) s
  where not public.is_anonymous_user() and auth.uid() is not null
    and case p_visit_filter
      when 'visited' then exists(select 1 from public.shop_visits v where v.shop_id=s.id)
      when 'unvisited' then not exists(select 1 from public.shop_visits v where v.shop_id=s.id)
      else false end;
$$;

revoke execute on function public.record_shop_visit(uuid,uuid,date,uuid[],text),public.my_shop_visits(integer,integer),public.my_visited_shop_ids(),public.search_shops_by_visit(text,uuid,double precision,double precision,double precision,double precision) from public,anon,authenticated;
grant execute on function public.record_shop_visit(uuid,uuid,date,uuid[],text),public.my_shop_visits(integer,integer),public.my_visited_shop_ids(),public.search_shops_by_visit(text,uuid,double precision,double precision,double precision,double precision) to authenticated;
notify pgrst, 'reload schema';
