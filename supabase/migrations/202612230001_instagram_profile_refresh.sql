create function public.instagram_profile_refresh_candidates(
  p_kind text default null,
  p_retry_no_image boolean default false,
  p_max_accounts integer default null
) returns table(kind text,id uuid,social_urls text[],username text,image_url text)
language sql stable security invoker set search_path='' as $$
  with profiles as (
    select 'shop'::text as kind,s.id,s.social_urls,p.username as saved_username,p.image_url,p.checked_at
    from public.shops s left join public.shop_instagram_profiles p on p.shop_id=s.id
    where s.is_active and (p_kind is null or p_kind='shop')
    union all
    select 'brewery',b.id,b.social_urls,p.username,p.image_url,p.checked_at
    from public.breweries b left join public.brewery_instagram_profiles p on p.brewery_id=b.id
    where b.is_active and (p_kind is null or p_kind='brewery')
  ), accounts as (
    select p.kind,p.id,p.social_urls,a.username,p.checked_at,
      case when p.saved_username=a.username then p.image_url end as image_url,
      p.saved_username=a.username as same_account
    from profiles p
    cross join lateral (
      select lower(substring(link from '(?i)^https?://(?:www\.|m\.)?instagram\.com/([a-z0-9._]{1,30})/?(?:[?#].*)?$')) as username
      from unnest(p.social_urls) with ordinality as urls(link,position)
      where lower(substring(link from '(?i)^https?://(?:www\.|m\.)?instagram\.com/([a-z0-9._]{1,30})/?(?:[?#].*)?$'))
        not in ('accounts','explore','direct','p','reel','reels','stories')
      order by position limit 1
    ) a
  ), expiry_codes as (
    select a.*,substring(a.image_url from '[?&]oe=([0-9a-fA-F]{8})(?:[&#]|$)') as expiry_code
    from accounts a
  ), expiry_dates as (
    select e.*,to_timestamp((('x'||e.expiry_code)::bit(32))::bigint) as expires_at
    from expiry_codes e
  ), due as (
    select e.*,
      case when expires_at<=now() then 0 when image_url is not null then 1 else 2 end as priority,
      case when image_url is null then coalesce(checked_at,'-infinity'::timestamptz)
           else coalesce(expires_at,checked_at+interval '3 days') end as due_at
    from expiry_dates e
    where (
      (image_url is null or expires_at<=now()) and (
        not coalesce(same_account,false) or p_retry_no_image or
        checked_at<=now()-case when p_kind is not null or expires_at<=now() then interval '1 day' else interval '7 days' end
      )
    ) or (
      p_kind is null and image_url is not null and checked_at<=now()-interval '1 day'
      and (expires_at>now() and expires_at<=now()+interval '1 day' or expires_at is null and checked_at<=now()-interval '3 days')
    )
  ), selected as (
    select distinct on (d.username) d.username,d.priority,d.due_at
    from due d order by d.username,d.priority,d.due_at
  ), batch as (
    select * from selected order by priority,due_at,username limit p_max_accounts
  )
  select d.kind,d.id,d.social_urls,d.username,
    case when d.expires_at is null or d.expires_at>now() then d.image_url end
  from batch b join due d on d.username=b.username
  order by b.priority,b.due_at,b.username,d.kind,d.id
$$;

create function public.save_instagram_profile_refresh(
  p_records jsonb,p_username text,p_image_url text,p_started_at timestamptz
) returns integer
language sql security invoker set search_path='' as $$
  select count(*)::integer
  from jsonb_to_recordset(p_records) as r(kind text,id uuid,social_urls text[],image_url text)
  where public.save_instagram_profile_on_edit(
    r.kind,r.id,r.social_urls,p_username,coalesce(p_image_url,r.image_url),p_started_at
  )
$$;

revoke execute on function public.instagram_profile_refresh_candidates(text,boolean,integer) from public,anon,authenticated;
grant execute on function public.instagram_profile_refresh_candidates(text,boolean,integer) to service_role;
revoke execute on function public.save_instagram_profile_refresh(jsonb,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.save_instagram_profile_refresh(jsonb,text,text,timestamptz) to service_role;

notify pgrst, 'reload schema';
