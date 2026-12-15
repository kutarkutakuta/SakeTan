create or replace function public.shop_brand_previews(p_shop_ids uuid[],p_limit integer default 10)
returns table(
  shop_id uuid,total bigint,brand_id uuid,brand_name text,brand_name_kana text,
  brewery_id uuid,sakenowa_rank integer,sakenowa_score double precision,
  sakenowa_rank_year_month text,registration_status text,
  sakenowa_area_rank integer,sakenowa_area_score double precision,
  sakenowa_area_id integer,sakenowa_area_name text
)
language sql stable security invoker set search_path='' as $$
  with candidates as (
    select sb.shop_id,b.id as brand_id,b.name as brand_name,b.name_kana as brand_name_kana,
      b.brewery_id,b.sakenowa_rank,b.sakenowa_score,b.sakenowa_rank_year_month,
      b.registration_status,b.sakenowa_area_rank,b.sakenowa_area_score,
      b.sakenowa_area_id,b.sakenowa_area_name,
      case when b.sakenowa_rank is not null then 0
        when b.sakenowa_area_rank between 1 and 5 then 1 else 2 end as rank_group,
      case when b.sakenowa_rank is null and b.sakenowa_area_rank between 1 and 5 then b.sakenowa_area_rank end as regional_rank
    from public.shop_brands sb
    join public.brands b on b.id=sb.brand_id and b.is_active
    where sb.shop_id=any(p_shop_ids) and sb.is_active
      and b.registration_status in ('pending','approved')
      and (b.registration_status='pending' or exists(
        select 1 from public.breweries w where w.id=b.brewery_id and w.is_active
      ))
  ), comparable as (
    select c.*,count(*) over(partition by shop_id,rank_group,sakenowa_rank,regional_rank) as rank_peers
    from candidates c
  ), counts as (
    select sb.brand_id,count(distinct sb.shop_id) as shop_count
    from (
      select distinct brand_id from comparable where rank_peers>1
    ) tied
    join public.shop_brands sb on sb.brand_id=tied.brand_id and sb.is_active and sb.status='available'
    join public.shops s on s.id=sb.shop_id and s.is_active
    group by sb.brand_id
  ), ranked as (
    select c.*,count(*) over(partition by c.shop_id) as total,
      row_number() over(partition by c.shop_id order by
        c.rank_group,c.sakenowa_rank asc nulls last,c.regional_rank asc nulls last,
        coalesce(counts.shop_count,0) desc,
        case when c.rank_group=0 then c.sakenowa_area_rank end asc nulls last,
        public.shop_brand_sort_key(c.brand_name,c.brand_name_kana) collate "C",c.brand_id
      ) as position
    from comparable c
    left join counts on counts.brand_id=c.brand_id

  )
  select r.shop_id,r.total,r.brand_id,r.brand_name,r.brand_name_kana,r.brewery_id,
    r.sakenowa_rank,r.sakenowa_score,r.sakenowa_rank_year_month,r.registration_status,
    r.sakenowa_area_rank,r.sakenowa_area_score,r.sakenowa_area_id,r.sakenowa_area_name
  from ranked r where r.position<=least(greatest(p_limit,1),20)
  order by r.shop_id,r.position;
$$;
