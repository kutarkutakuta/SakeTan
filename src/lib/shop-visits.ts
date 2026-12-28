import type { Brand, Shop, ShopComment } from "@/lib/types";
import {
  shopInstagramProfileFields,
  withBreweryProfile,
  withShopIcon,
} from "@/lib/shop-instagram-profile";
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

async function searchLedgerPosts<
  T extends PromiseLike<{ error: { code: string } | null }>,
>(
  db: LedgerClient,
  filters: LedgerFilters,
  query: (request: ReturnType<LedgerClient["rpc"]>, personal: boolean) => T,
): Promise<Awaited<T>> {
  const flags = {
    p_has_footprint: filters.hasFootprint ?? false,
    p_has_brands: filters.hasBrands ?? false,
    p_exclude_admin_messages: filters.excludeAdmin ?? false,
  };
  if (filters.userId) {
    const result = await query(
      db
        .rpc("my_ledger_posts", flags, { count: "exact" })
        .eq("user_id", filters.userId),
      true,
    );
    // Only older databases lack the personal ledger function.
    if (result.error?.code !== "PGRST202") return result;
  }
  const request = db.rpc(
    "search_public_shop_posts",
    {
      ...flags,
      p_query: filters.query ?? "",
      p_prefecture: filters.prefecture ?? null,
      p_city: filters.city ?? null,
    },
    { count: "exact" },
  );
  return await query(
    filters.userId ? request.eq("user_id", filters.userId) : request,
    false,
  );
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
  const shopFields = "name,prefecture,city,is_active";
  const load = (selection: string) =>
    withBreweryProfile((fields) =>
      searchLedgerPosts(db, filters, (request, personal) =>
        request
          .select(
            `${personal ? "is_private," : ""}${shopPostFields(fields)},shops!inner(${selection})`,
          )
          .order("commented_on", { ascending })
          .order("created_at", { ascending })
          .order("id", { ascending })
          .range(offset, offset + pageSize - 1)
          .abortSignal(signal),
      ),
    );
  const { data, error, count } = filters.userId
    ? await load(shopFields)
    : await withShopIcon(
        `${shopFields},social_urls,${shopInstagramProfileFields}`,
        load,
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

export type RecordedShop = Pick<
  Shop,
  | "id"
  | "name"
  | "name_kana"
  | "prefecture"
  | "city"
  | "social_urls"
  | "icon"
  | "instagram_profile"
  | "is_active"
> & {
  visited: boolean;
  brand_ids: string[];
};

export type LedgerCollection = {
  shops: RecordedShop[];
  recorded_brands: RecordedBrand[];
  record_count: number;
};

export function ledgerSummary(collection: LedgerCollection) {
  const visits = collection.shops.filter((shop) => shop.visited);
  const counts = new Map<string, number>();
  for (const { prefecture } of visits) {
    if (prefecture?.trim())
      counts.set(prefecture, (counts.get(prefecture) ?? 0) + 1);
  }
  return {
    ...collection,
    shop_count: visits.length,
    prefecture_count: counts.size,
    brand_count: collection.recorded_brands.length,
    prefectures: Array.from(counts, ([prefecture, count]) => ({
      prefecture,
      count,
    })),
  };
}

export type RecordedBrand = Brand & {
  encounters: {
    shop_id: string;
    shop_name: string;
    shop_active?: boolean;
    created_at: string;
  }[];
};

export function recentlyConfirmed(date: string | null, today: string) {
  if (!date) return false;
  const days = (Date.parse(today) - Date.parse(date)) / 86400000;
  return days >= 0 && days < 180;
}
