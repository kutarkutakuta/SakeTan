-- One comparison spans all region/pagination URLs for this brewery and brand.
create table saketan_private.dealer_sources (
  id uuid primary key default gen_random_uuid(),
  brewery_id uuid not null references public.breweries,
  brand_id uuid references public.brands,
  urls text[] not null check (cardinality(urls) between 1 and 60),
  match_urls text[] not null default '{}' check (match_urls <@ urls),
  enabled boolean not null default true,
  rematch boolean not null default false,
  next_check timestamptz not null default now(),
  lease uuid unique,
  last_success timestamptz,
  last_error text,
  snapshot jsonb not null default '{}',
  work jsonb not null default '{}',
  missing jsonb not null default '{}',
  ignored text[] not null default '{}',
  revision uuid not null default gen_random_uuid(),
  unique nulls not distinct (brewery_id,brand_id)
);
revoke all on saketan_private.dealer_sources from public,anon,authenticated;
create index dealer_schedule on saketan_private.dealer_sources(next_check) where enabled;

create table saketan_private.dealer_pages (
  source_id uuid not null references saketan_private.dealer_sources on delete cascade,
  url text not null,
  last_hash text,
  base_text text,
  latest_text text,
  changed_at timestamptz,
  checked_at timestamptz,
  last_error text,
  primary key(source_id,url)
);
revoke all on saketan_private.dealer_pages from public,anon,authenticated;

create function saketan_private.dealer_rows(p_pages jsonb)
returns table(k text, data jsonb) language sql immutable set search_path='' as $$
  select distinct on (r->>'key') r->>'key', r || jsonb_build_object('url',p.key)
  from jsonb_each(p_pages) p cross join lateral jsonb_array_elements(p.value->'rows') r
  order by r->>'key', p.key
$$;

create function public.claim_dealer_page() returns jsonb
language plpgsql security definer set search_path='' as $$
declare s saketan_private.dealer_sources; u text;
begin
  select * into s from saketan_private.dealer_sources d
    where d.enabled and d.next_check<=now()
      and exists(select from public.breweries where id=d.brewery_id and is_active)
      and (d.brand_id is null or exists(select from public.brands where id=d.brand_id
        and brewery_id=d.brewery_id and is_active and registration_status='approved'))
    order by d.next_check limit 1 for update skip locked;
  if not found then return null; end if;
  select x into u from unnest(s.urls) x where not (s.work ? x) limit 1;
  update saketan_private.dealer_sources set lease=gen_random_uuid(), next_check=now()+interval '15 minutes'
    where id=s.id returning lease into s.lease;
  return jsonb_build_object('token',s.lease,'url',u,'match',u=any(s.match_urls),
    'hash',(select last_hash from saketan_private.dealer_pages where source_id=s.id and url=u
      and (not (u=any(s.match_urls)) or (not s.rematch and last_hash=s.snapshot->u->>'hash'))),
    'brand',(select name from public.brands where id=s.brand_id));
end $$;

create function public.dealer_shop_dictionary() returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'prefecture',prefecture,'city',city)),'[]')
    from public.shops where is_active
$$;

create function public.finish_dealer_page(p_token uuid,p_url text,p_hash text default null,
  p_rows jsonb default null,p_error text default null,p_text text default null) returns boolean
language plpgsql security definer set search_path='' as $$
declare s saketan_private.dealer_sources; page jsonb;
begin
  select * into s from saketan_private.dealer_sources where lease=p_token and enabled for update;
  if not found or p_url is null or not (p_url=any(s.urls)) or s.work ? p_url then return false; end if;

  -- A page can change even when its table cannot be parsed. Keep the alert
  -- independent of the all-or-nothing comparison of matched stores.
  if p_error is null and p_hash is not null then
    update saketan_private.dealer_pages set
      checked_at=now(), last_hash=p_hash,
      base_text=case when last_hash is null then left(p_text,32000) else base_text end,
      latest_text=coalesce(left(p_text,32000),latest_text),
      changed_at=case when last_hash is not null and last_hash<>p_hash then now() else changed_at end
      where source_id=s.id and url=p_url;
    if not (p_url=any(s.match_urls)) then
      page:=jsonb_build_object('hash',p_hash,'rows','[]'::jsonb);
    elsif not s.rematch and p_hash=s.snapshot->p_url->>'hash' and p_rows is null then
      page:=s.snapshot->p_url;
    elsif jsonb_typeof(p_rows)='array' and jsonb_array_length(p_rows) between 1 and 3000 then
      page:=jsonb_build_object('hash',p_hash,'rows',p_rows);
    else
      p_error:='店舗を抽出できませんでした。更新監視のみに変更できます。';
    end if;
  end if;
  if page is null then
    p_error:=left(coalesce(p_error,'ページの取得に失敗しました'),180);
    page:=jsonb_build_object('error',p_error);
  end if;
  update saketan_private.dealer_pages set last_error=p_error where source_id=s.id and url=p_url;
  s.work:=s.work||jsonb_build_object(p_url,page);
  -- Finish the remaining pages even after a failed download.
  if exists(select from unnest(s.urls) x where not (s.work ? x)) then
    update saketan_private.dealer_sources set lease=null,work=s.work,next_check=now(),revision=gen_random_uuid() where id=s.id;
    return p_error is null;
  end if;
  select string_agg(value->>'error'||' '||key,chr(10)) into s.last_error
    from jsonb_each(s.work) where value ? 'error';
  if s.last_error is not null then
    update saketan_private.dealer_sources set lease=null,work='{}',next_check=now()+interval '1 day',
      last_error=s.last_error,revision=gen_random_uuid() where id=s.id;
    return false;
  end if;

  if s.work<>s.snapshot then
    with current_rows as materialized (select * from saketan_private.dealer_rows(s.work)),
    previous_rows as (
      select key k,value data from jsonb_each(s.missing)
      union all select * from saketan_private.dealer_rows(s.snapshot)
    )
    select coalesce(jsonb_object_agg(a.k,a.data),'{}') into s.missing from previous_rows a
      where not exists(select from current_rows b where b.k=a.k)
        and not exists(select from current_rows b where (b.data->>'name', b.data->>'location')
          = (a.data->>'name', a.data->>'location'));
  end if;
  update saketan_private.dealer_sources set lease=null,work='{}',snapshot=s.work,missing=s.missing,
    rematch=false,last_success=now(),last_error=null,next_check=now()+interval '7 days',revision=gen_random_uuid()
    where id=s.id;
  return true;
end $$;

-- Always check current master data before offering or applying an addition.
create function saketan_private.dealer_review(s saketan_private.dealer_sources)
returns table(k text, data jsonb, kind text) language sql stable set search_path='' as $$
  select r.k,r.data || jsonb_build_object('shop',t.name),
    case when t.id is null then 'unknown'
      when b.id is null or a.id is not null then 'review' else 'add' end
  from saketan_private.dealer_rows(s.snapshot) r
  left join public.shops t on t.id=(r.data->>'shop_id')::uuid and t.is_active
  left join public.brands b on b.id=s.brand_id and b.brewery_id=s.brewery_id
    and b.is_active and b.registration_status='approved'
  left join public.shop_brands a on a.shop_id=t.id and a.brand_id=b.id
  where a.id is null or not a.is_active or a.status<>'available'
  union all select key,value,'missing' from jsonb_each(s.missing)
$$;

create function public.admin_dealer_alert_count()
returns int language plpgsql stable security definer set search_path='' as $$
begin
  if not coalesce(public.is_admin(),false) then raise exception 'administrator access required' using errcode='42501'; end if;
  return (select count(*)::int from saketan_private.dealer_pages where changed_at is not null);
end $$;
revoke all on function public.admin_dealer_alert_count() from public,anon,authenticated;
grant execute on function public.admin_dealer_alert_count() to authenticated;

create function public.admin_dealer_catalog()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not coalesce(public.is_admin(),false) then raise exception 'administrator access required' using errcode='42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
    'id',w.id,'name',w.name,'prefecture',w.prefecture,'brands',coalesce(b.brands,'[]')
  ) order by w.name_kana,w.name),'[]')
  from public.breweries w left join (
    select brewery_id,jsonb_agg(jsonb_build_object('id',id,'name',name) order by name_kana,name) brands
    from public.brands where is_active and registration_status='approved' group by brewery_id
  ) b on b.brewery_id=w.id where w.is_active);
end $$;

create function public.admin_dealer_sources(p_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not coalesce(public.is_admin(),false) then raise exception 'administrator access required' using errcode='42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
    'id',d.id,'brewery_id',d.brewery_id,'brand_id',d.brand_id,'brewery',w.name,'brand',b.name,
    'urls',d.urls,'match_urls',d.match_urls,
    'alerts',(select count(*) from saketan_private.dealer_pages p where p.source_id=d.id and p.changed_at is not null),
    'changes',case when d.id=p_id then (select jsonb_agg(jsonb_build_object(
      'url',p.url,'at',p.changed_at,'before',p.base_text,'after',p.latest_text
    ) order by p.changed_at desc) from saketan_private.dealer_pages p where p.source_id=d.id and p.changed_at is not null) end,'enabled',d.enabled,'last_success',d.last_success,'last_error',d.last_error,
    'next_check',d.next_check,'revision',d.revision,'completed',(select count(*) from jsonb_object_keys(d.work)),
    'pending',q.pending,'items',q.items,'ready',d.last_success is not null and d.last_error is null
      and d.snapshot ?& d.urls and not exists(select from jsonb_object_keys(d.snapshot) u where not (u=any(d.urls)))
  ) order by exists(select from saketan_private.dealer_pages p where p.source_id=d.id and p.changed_at is not null) desc,w.name,b.name),'[]')
  from saketan_private.dealer_sources d join public.breweries w on d.brewery_id=w.id
  left join public.brands b on d.brand_id=b.id
  cross join lateral (
    select count(*) filter(where not (r.k=any(d.ignored))) pending,
      jsonb_agg(r.data||jsonb_build_object('kind',r.kind,'ignored',r.k=any(d.ignored))
        order by r.kind,r.data->>'location',r.k) filter(where d.id=p_id) items
    from saketan_private.dealer_review(d) r
  ) q);
end $$;

create function public.admin_save_dealer_source(p_brewery uuid,p_brand uuid,p_urls text[],p_id uuid default null,p_revision uuid default null,p_match_urls text[] default '{}')
returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
  if not coalesce(public.is_admin(),false) then raise exception 'administrator access required' using errcode='42501'; end if;
  if not exists(select from public.breweries where id=p_brewery and is_active)
    or (p_brand is not null and not exists(select from public.brands where id=p_brand
      and brewery_id=p_brewery and is_active and registration_status='approved')) then
    raise exception '酒蔵と銘柄を確認してください';
  end if;
  if p_urls is null or cardinality(p_urls) not between 1 and 60
    or cardinality(p_urls)<>(select count(distinct x) from unnest(p_urls) x)
    or exists(select from unnest(p_urls) x where length(x)>1500 or x ~ '[[:cntrl:]\\]'
      or x !~ '^https://([a-z0-9-]+\.)+[a-z]{2,63}(/[^#[:space:]]*)?$') then
    raise exception 'HTTPSのURLを重複なしで1〜60件指定してください';
  end if;
  if p_match_urls is null or not (p_match_urls <@ p_urls)
     or cardinality(p_match_urls)<>(select count(distinct x) from unnest(p_match_urls) x) then
    raise exception '照合対象のURLを確認してください';
  end if;
  if p_id is null then
    insert into saketan_private.dealer_sources(brewery_id,brand_id,urls,match_urls)
      values(p_brewery,p_brand,p_urls,p_match_urls) returning id into result;
  else
    update saketan_private.dealer_sources set urls=p_urls,match_urls=p_match_urls,work='{}',lease=null,last_error=null,
      snapshot=case when match_urls @> p_match_urls and match_urls <@ p_match_urls then snapshot else '{}' end,
      missing=case when match_urls @> p_match_urls and match_urls <@ p_match_urls then missing else '{}' end,
      next_check=now(),revision=gen_random_uuid()
      where id=p_id and brewery_id=p_brewery and brand_id is not distinct from p_brand
        and revision=p_revision returning id into result;
    if not found then raise exception '一覧を更新してください'; end if;
  end if;
  delete from saketan_private.dealer_pages where source_id=result and not (url=any(p_urls));
  insert into saketan_private.dealer_pages(source_id,url)
    select result,u from unnest(p_urls) u on conflict do nothing;
  return result;
exception when unique_violation then raise exception '同じ酒蔵・銘柄の登録があります。登録済みの一覧にURLを追加してください';
end $$;

create function public.admin_update_dealer_source(p_id uuid,p_revision uuid,p_action text,p_keys text[] default '{}')
returns int language plpgsql security definer set search_path='' as $$
declare s saketan_private.dealer_sources; r record; n int:=0;
begin
  if not coalesce(public.is_admin(),false) then raise exception 'administrator access required' using errcode='42501'; end if;
  select * into s from saketan_private.dealer_sources where id=p_id and revision=p_revision for update;
  if not found then raise exception '一覧を更新してください'; end if;
  if p_action='ack' then
    update saketan_private.dealer_pages set changed_at=null,base_text=latest_text
      where source_id=s.id and changed_at is not null and url=any(p_keys);
    update saketan_private.dealer_sources set revision=gen_random_uuid() where id=s.id;
    return 0;
  end if;
  if p_action in ('pause','run') then
    update saketan_private.dealer_sources set enabled=p_action='run',next_check=now(),lease=null,
      work='{}',rematch=p_action='run',revision=gen_random_uuid() where id=s.id;
    return 0;
  end if;
  if p_action is null or p_action not in ('approve','exclude','restore') then raise exception 'invalid action'; end if;
  if p_action='approve' and (s.last_success is null or s.last_error is not null or
    exists(select from unnest(s.urls) u where not (s.snapshot ? u)) or
    exists(select from jsonb_object_keys(s.snapshot) u where not (u=any(s.urls)))) then
    raise exception '全ページの巡回完了後に再度お試しください';
  end if;
  for r in select * from saketan_private.dealer_review(s) where k=any(p_keys) loop
    if p_action='restore' then
      s.ignored:=array_remove(s.ignored,r.k);
    elsif r.k=any(s.ignored) then continue;
    elsif p_action='exclude' then
      s.ignored:=array_append(s.ignored,r.k);
    elsif r.kind='add' then
      perform set_config('saketan.reason','酒蔵公式取扱店一覧 '||(r.data->>'url'),true);
      insert into public.shop_brands(shop_id,brand_id,created_by,last_seen_at)
      values((r.data->>'shop_id')::uuid,s.brand_id,auth.uid(),(s.last_success at time zone 'Asia/Tokyo')::date)
      on conflict(shop_id,brand_id) do nothing;
      if found then n:=n+1; end if;
    end if;
  end loop;
  update saketan_private.dealer_sources set ignored=s.ignored,revision=gen_random_uuid() where id=s.id;
  return n;
end $$;

revoke all on function saketan_private.dealer_rows(jsonb),saketan_private.dealer_review(saketan_private.dealer_sources)
  from public,anon,authenticated;
revoke all on function public.claim_dealer_page(),public.finish_dealer_page(uuid,text,text,jsonb,text,text),public.dealer_shop_dictionary()
  from public,anon,authenticated;
grant execute on function public.claim_dealer_page(),public.finish_dealer_page(uuid,text,text,jsonb,text,text),public.dealer_shop_dictionary()
  to service_role;
revoke all on function public.admin_dealer_catalog(),public.admin_dealer_sources(uuid),public.admin_save_dealer_source(uuid,uuid,text[],uuid,uuid,text[]),
  public.admin_update_dealer_source(uuid,uuid,text,text[]) from public,anon,authenticated;
grant execute on function public.admin_dealer_catalog(),public.admin_dealer_sources(uuid),public.admin_save_dealer_source(uuid,uuid,text[],uuid,uuid,text[]),
  public.admin_update_dealer_source(uuid,uuid,text,text[]) to authenticated;
notify pgrst, 'reload schema';
