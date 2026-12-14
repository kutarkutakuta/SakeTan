alter table public.shop_comments
  add column posted_anonymously boolean not null default false;

create index shop_comments_anonymous_user_created_idx
  on public.shop_comments(user_id,created_at desc) where posted_anonymously;

create or replace function public.post_shop_comment(p_shop_id uuid,p_comment text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  actor_id uuid := auth.uid();
  anonymous boolean;
  posted_at timestamptz;
  shop_retry_at timestamptz;
  site_retry_at timestamptz;
  retry_seconds integer;
  result_id uuid;
begin
  if actor_id is null then raise insufficient_privilege; end if;

  if not exists(select 1 from public.shops where id=p_shop_id and is_active) then
    raise exception 'この酒屋にはコメントできません' using errcode='P0001';
  end if;

  anonymous := public.is_anonymous_user();
  if anonymous then
    -- The quota is per anonymous account, including simultaneous posts to different shops.
    perform pg_advisory_xact_lock(hashtextextended('shop-comment:' || actor_id::text,0));
    posted_at := clock_timestamp();

    select created_at + interval '30 seconds' into shop_retry_at
    from public.shop_comments
    where user_id=actor_id and posted_anonymously and shop_id=p_shop_id
      and created_at > posted_at - interval '30 seconds'
    order by created_at desc limit 1;

    select created_at + interval '10 minutes' into site_retry_at
    from public.shop_comments
    where user_id=actor_id and posted_anonymously
      and created_at > posted_at - interval '10 minutes'
    order by created_at desc offset 4 limit 1;

    if shop_retry_at is not null or site_retry_at is not null then
      retry_seconds := ceil(extract(epoch from greatest(shop_retry_at,site_retry_at) - posted_at));
      raise exception 'あと%秒で投稿できます。', retry_seconds
        using errcode='PT429', detail=retry_seconds::text;
    end if;
  else
    posted_at := now();
  end if;

  insert into public.shop_comments(shop_id,user_id,comment,posted_anonymously,created_at)
  values(p_shop_id,actor_id,trim(p_comment),anonymous,posted_at) returning id into result_id;
  return result_id;
end $$;

create or replace function public.latest_shop_comments(p_shop_ids uuid[])
returns table(
  id uuid,
  shop_id uuid,
  comment text,
  commented_on date,
  user_name text,
  comment_count bigint
)
language sql stable security invoker set search_path='' as $$
  with ranked as (
    select
      c.id,
      c.shop_id,
      c.comment,
      c.commented_on,
      case when c.posted_anonymously then '匿名' else u.name end as user_name,
      count(*) over(partition by c.shop_id) as comment_count,
      row_number() over(
        partition by c.shop_id
        order by c.created_at desc,c.id desc
      ) as comment_position
    from public.shop_comments c
    join public.users u on u.id=c.user_id
    where cardinality(p_shop_ids) between 1 and 50
      and c.shop_id=any(p_shop_ids)
      and not c.is_deleted
  )
  select id,shop_id,comment,commented_on,user_name,comment_count
  from ranked
  where comment_position=1
  order by shop_id;
$$;
