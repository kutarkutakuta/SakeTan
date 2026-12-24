import type { Brand, ShopComment } from "@/lib/types";
import { withBreweryProfile } from "@/lib/shop-instagram-profile";
import { supabase } from "@/lib/supabase/browser";

export type VisitFilter = "all" | "unvisited" | "visited";

export const publicLedgerThreshold = 10;

export const shopPostFields = (breweryFields: string) =>
  `id,shop_id,user_id,comment,commented_on,is_deleted,posted_anonymously,is_visited,created_at,users(name,image_url,avatar_mode,custom_avatar),shop_post_brands(brands(id,name,name_kana,brewery_id,is_active,registration_status,sakenowa_rank,sakenowa_area_rank,sakenowa_area_name,breweries(${breweryFields})))`;

type LedgerFilters = {
  query?: string;
  prefecture?: string | null;
  city?: string | null;
  hasFootprint?: boolean;
  hasBrands?: boolean;
  excludeAdmin?: boolean;
  userId?: string;
};

type LedgerClient = NonNullable<Awaited<ReturnType<typeof supabase>>>;

function searchLedgerPosts(db: LedgerClient, filters: LedgerFilters) {
  const request = db.rpc(
    "search_public_shop_posts",
    {
      p_query: filters.query ?? "",
      p_prefecture: filters.prefecture ?? null,
      p_city: filters.city ?? null,
      p_has_footprint: filters.hasFootprint ?? false,
      p_has_brands: filters.hasBrands ?? false,
      p_exclude_admin_messages: filters.excludeAdmin ?? false,
    },
    { count: "exact" },
  );
  return filters.userId ? request.eq("user_id", filters.userId) : request;
}

export async function loadLedgerPage(
  db: LedgerClient,
  filters: LedgerFilters,
  {
    offset,
    pageSize,
    sort,
    signal,
  }: {
    offset: number;
    pageSize: number;
    sort: "recent" | "oldest";
    signal: AbortSignal;
  },
) {
  const ascending = sort === "oldest";
  const { data, error, count } = await withBreweryProfile((fields) =>
    searchLedgerPosts(db, filters)
      .select(`${shopPostFields(fields)},shops!inner(name,prefecture,city,is_active)`)
      .order("commented_on", { ascending })
      .order("created_at", { ascending })
      .order("id", { ascending })
      .range(offset, offset + pageSize - 1)
      .abortSignal(signal),
  );
  if (error) throw error;
  const items = (data ?? []) as unknown as ShopComment[];
  return {
    items,
    count: count ?? offset + items.length,
    hasMore:
      count === null
        ? items.length === pageSize
        : offset + items.length < count,
  };
}

export async function countLedgerPosts(
  db: LedgerClient,
  filters: LedgerFilters,
  signal: AbortSignal,
) {
  const { count, error } = await searchLedgerPosts(db, filters)
    .select("id,shops!inner(id)")
    .limit(1)
    .abortSignal(signal);
  if (error) throw error;
  return count;
}

export type LedgerSummary = {
  shop_count: number;
  prefecture_count: number;
  brand_count: number;
  prefectures: { prefecture: string; count: number }[];
  recorded_brands: RecordedBrand[];
};

export type RecordedBrand = Brand & {
  encounters: {
    shop_id: string;
    shop_name: string;
    shop_active?: boolean;
    visited_on: string;
    created_at?: string;
  }[];
};

export async function loadVisitedShopIds(signal: AbortSignal) {
  const db = await supabase();
  if (!db) return null;
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) return null;
  const ids = new Set<string>();
  const limit = 1000;
  for (let offset = 0; ; offset += limit) {
    const { data, error } = await db
      .rpc("my_footprint_shop_ids")
      .range(offset, offset + limit - 1)
      .abortSignal(signal);
    signal.throwIfAborted();
    if (error) throw new Error("訪問済みの酒屋を取得できませんでした");
    for (const row of data ?? []) ids.add(row.shop_id);
    if ((data?.length ?? 0) < limit) return ids;
  }
}

export function recentlyConfirmed(date: string | null, today: string) {
  if (!date) return false;
  const days = (Date.parse(today) - Date.parse(date)) / 86400000;
  return days >= 0 && days < 180;
}
