import { fetchJson } from "@/lib/client";
import { ReadCache } from "@/lib/read-cache";
import { supabase } from "@/lib/supabase/browser";
import { loadRankingTieCounts } from "./brand-shops";
import {
  directoryLabels,
  type BrewerySearchBrand,
  type DirectoryItem,
  type DirectoryItemByType,
} from "./directory-index";
import type { Brand, EntityType, Shop } from "./types";
import {
  shopInstagramProfileFields,
  withBreweryProfile,
  withShopIcon,
} from "./shop-instagram-profile";

type ShopDirectory = { items: Shop[]; counts: Record<string, number> };
type ShopDirectoryRow = Shop & { brand_count: number };
const shopDirectoryCache = new ReadCache<ShopDirectory>(60_000, 1);
const catalogCache = new ReadCache<DirectoryItem[]>(60_000, 3);
const rankedDirectoryCache = new ReadCache<
  Awaited<ReturnType<typeof fetchRankedDirectory>>
>(60_000, 2);
const brewerySearchCache = new ReadCache<
  Awaited<ReturnType<typeof fetchBrewerySearchBrands>>
>(60_000, 1);

export function loadShopDirectory(signal: AbortSignal, refresh = false) {
  return shopDirectoryCache.read(
    "shop",
    signal,
    () => fetchShopDirectory(signal),
    refresh,
  );
}

type DirectoryRankingCounts = {
  brand_counts: Record<string, number>;
  brewery_counts: Record<string, number>;
};

export function loadRankedDirectory(
  type: "brand" | "brewery",
  signal: AbortSignal,
  refresh = false,
) {
  return rankedDirectoryCache.read(
    type,
    signal,
    () => fetchRankedDirectory(type, signal, refresh),
    refresh,
  );
}

async function fetchRankedDirectory(
  type: "brand" | "brewery",
  signal: AbortSignal,
  refresh: boolean,
) {
  const db = await supabase();
  if (!db) throw new Error("取扱店舗数の接続先が設定されていません");

  const [items, { data, error }] = await Promise.all([
    loadDirectoryCatalog(type, signal, undefined, refresh),
    db
      .rpc("directory_ranking_shop_counts", { p_type: type })
      .abortSignal(signal),
  ]);
  signal.throwIfAborted();
  if (!error) {
    const counts = data as DirectoryRankingCounts;
    return {
      items,
      counts:
        type === "brand"
          ? Object.fromEntries(
              items.map(({ id }) => [id, counts.brand_counts[id] ?? 0]),
            )
          : counts.brand_counts,
      breweryCounts: counts.brewery_counts,
    };
  }
  if (error.code !== "PGRST202")
    throw new Error("取扱店舗数を取得できませんでした", { cause: error });

  // During rollout, keep the previous ranking until the aggregate RPC is available.
  const brands = items.flatMap((item) =>
    "brewery_id" in item ? [item] : (item.ranked_brands ?? []),
  );
  return { items, counts: await loadRankingTieCounts(db, [brands], signal) };
}

async function fetchShopDirectory(signal: AbortSignal): Promise<ShopDirectory> {
  const db = await supabase();
  if (!db) throw new Error("酒屋一覧の接続先が設定されていません");

  const items: Shop[] = [];
  const counts: Record<string, number> = {};
  const limit = 1000;
  let after: string | null = null;
  for (;;) {
    const { data, error } = await db
      .rpc("shop_directory", { p_after: after, p_limit: limit })
      .abortSignal(signal);
    signal.throwIfAborted();
    if (error?.code === "PGRST202" && !after)
      return fetchLegacyShopDirectory(signal);
    if (error)
      throw new Error("酒屋一覧を取得できませんでした", { cause: error });

    const page = (data ?? []) as ShopDirectoryRow[];
    for (const { brand_count, ...shop } of page) {
      items.push(shop);
      counts[shop.id] = Number(brand_count);
    }
    if (page.length < limit) return { items, counts };
    after = page[page.length - 1].id;
  }
}

async function fetchLegacyShopDirectory(
  signal: AbortSignal,
): Promise<ShopDirectory> {
  const items = await loadDirectoryCatalog("shop", signal);
  const batches = [];
  for (let offset = 0; offset < items.length; offset += 500) {
    const ids = items.slice(offset, offset + 500).map(({ id }) => id);
    batches.push(
      fetchJson<Record<string, number>>(
        `/api/shops/brand-totals?ids=${encodeURIComponent(ids.join(","))}`,
        { signal },
        "取扱銘柄数を取得できませんでした",
      ),
    );
  }
  return { items, counts: Object.assign({}, ...(await Promise.all(batches))) };
}

const catalogs = {
  brand: {
    table: "brands",
    fields: (breweryFields: string) =>
      `id,name,name_kana,brewery_id,registration_status,requested_brewery_name,registered_at,created_at,sakenowa_rank,sakenowa_area_rank,sakenowa_area_name,breweries(${breweryFields})`,
  },
  brewery: {
    table: "breweries",
    fields: (breweryFields: string) =>
      `${breweryFields},created_at,website_url,ranked_brands:brands(id,name,name_kana,brewery_id,sakenowa_rank,sakenowa_area_rank)`,
  },
  shop: {
    table: "shops",
    fields: `id,name,name_kana,prefecture,city,google_place_id,is_active,created_at,official_website_url,online_shop_url,social_urls,seeking_brand_info,${shopInstagramProfileFields}`,
  },
} as const;

export function loadBrewerySearchBrands(signal: AbortSignal, refresh = false) {
  return brewerySearchCache.read(
    "brands",
    signal,
    () => fetchBrewerySearchBrands(signal),
    refresh,
  );
}

async function fetchBrewerySearchBrands(signal: AbortSignal) {
  const db = await supabase();
  if (!db) throw new Error("銘柄検索の接続先が設定されていません");

  const brands: (BrewerySearchBrand &
    Pick<Brand, "id" | "registration_status">)[] = [];
  const limit = 1000;
  let after: string | undefined;
  for (;;) {
    let query = db
      .from("brands")
      .select("id,name,name_kana,brewery_id,registration_status")
      .eq("is_active", true)
      .in("registration_status", ["pending", "approved"])
      .not("brewery_id", "is", null)
      .order("id")
      .limit(limit)
      .abortSignal(signal);
    if (after) query = query.gt("id", after);
    const { data, error } = await query;
    signal.throwIfAborted();
    if (error)
      throw new Error("銘柄検索データを取得できませんでした", { cause: error });

    const page = data ?? [];
    for (const brand of page) {
      if (brand.brewery_id)
        brands.push({ ...brand, brewery_id: brand.brewery_id });
    }
    if (page.length < limit) return brands;
    after = page[page.length - 1].id;
  }
}

export async function loadDirectoryCatalog<T extends EntityType>(
  type: T,
  signal: AbortSignal,
  ids?: readonly string[],
  refresh = false,
): Promise<DirectoryItemByType[T][]> {
  signal.throwIfAborted();
  if (ids?.length === 0) return [];
  if (ids) {
    const cached = refresh ? undefined : catalogCache.get(type);
    if (cached) {
      const selected = new Set(ids);
      return cached.filter((item) =>
        selected.has(item.id),
      ) as DirectoryItemByType[T][];
    }
    return fetchDirectoryCatalog(type, signal, ids);
  }
  return catalogCache.read(
    type,
    signal,
    () => fetchDirectoryCatalog(type, signal),
    refresh,
  ) as Promise<DirectoryItemByType[T][]>;
}

async function fetchDirectoryCatalog<T extends EntityType>(
  type: T,
  signal: AbortSignal,
  ids?: readonly string[],
): Promise<DirectoryItemByType[T][]> {
  if (ids?.length === 0) return [];
  const db = await supabase();
  const label = `${directoryLabels[type]}一覧`;
  if (!db) throw new Error(`${label}の接続先が設定されていません`);
  const catalog = catalogs[type];
  const items: DirectoryItemByType[T][] = [];
  const pageSize = 1000;
  let lastId: string | undefined;
  const pageQuery = (fields: string) => {
    let query = db
      .from(catalog.table)
      .select(fields)
      .eq("is_active", true)
      .order("id")
      .limit(pageSize)
      .abortSignal(signal);
    if (ids) query = query.in("id", ids);
    if (type === "brand")
      query = query.in("registration_status", ["pending", "approved"]);
    if (type === "brewery") {
      // Load the ranked candidates so ties can be resolved by carrying shop count.
      const referencedTable = "ranked_brands";
      query = query
        .eq(`${referencedTable}.is_active`, true)
        .in(`${referencedTable}.registration_status`, ["pending", "approved"])
        .or("sakenowa_rank.not.is.null,sakenowa_area_rank.lte.5", {
          referencedTable,
        });
    }
    if (lastId) query = query.gt("id", lastId);
    return query;
  };
  while (!signal.aborted) {
    const fields = catalog.fields;
    const { data, error } = await (typeof fields === "string"
      ? withShopIcon(fields, pageQuery)
      : withBreweryProfile((breweryFields) =>
          pageQuery(fields(breweryFields)),
        ));
    signal.throwIfAborted();
    if (error)
      throw new Error(`${label}を取得できませんでした`, { cause: error });
    const page = (data ?? []) as unknown as DirectoryItemByType[T][];
    items.push(...page);
    if (page.length < pageSize) return items;
    lastId = page[page.length - 1].id;
  }
  throw new DOMException(`${label}の取得を中止しました`, "AbortError");
}
