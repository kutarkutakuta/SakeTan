import { prefectures } from "@/lib/brand-index";
import { ReadCache } from "@/lib/read-cache";
import { supabase } from "@/lib/supabase/browser";
import {
  directoryLabels,
  directorySearchParams,
  type DirectoryFilters,
  type DirectoryItem,
  type DirectoryItemByType,
} from "./directory-index";
import type { Brand, EntityType } from "./types";
import {
  shopInstagramProfileFields,
  withBreweryProfile,
  withShopIcon,
} from "./shop-instagram-profile";

type DirectoryPage = {
  items: DirectoryItem[];
  count: number;
  total: number;
  page: number;
  pageCount: number;
  start: number;
  counts: Record<string, number>;
  suggestions: Brand[];
  selectedBrandName?: string | null;
};
const catalogCache = new ReadCache<DirectoryItem[]>(60_000, 3);
const directoryPageCache = new ReadCache<DirectoryPage>(60_000, 20);

export function loadDirectoryPage(
  type: EntityType,
  filters: DirectoryFilters,
  signal: AbortSignal,
  refresh = false,
) {
  const key = type + ":" + directorySearchParams(filters, type).toString();
  return directoryPageCache.read(
    key,
    signal,
    async () => {
      const db = await supabase();
      if (!db) throw new Error("一覧の接続先が設定されていません");
      const { data, error } = await db
        .rpc("public_directory_page", {
          p_type: type,
          ...(filters.interested && { p_interested: true }),
          p_query: filters.query,
          p_sort: filters.sort,
          p_page: filters.page,
          p_prefectures: [...filters.prefectures],
          p_status: filters.status,
          p_brand_id: filters.brandId,
          p_region_prefecture: filters.region?.prefecture,
          p_region_city: filters.region?.city,
          p_seeking: Boolean(filters.seekingBrandInfo),
          p_prefecture_order:
            filters.sort === "region" && type === "shop"
              ? prefectures
              : undefined,
        })
        .abortSignal(signal);
      signal.throwIfAborted();
      if (error || !data)
        throw new Error(directoryLabels[type] + "一覧を取得できませんでした", {
          cause: error,
        });
      return data as DirectoryPage;
    },
    refresh || Boolean(filters.interested),
  );
}

const catalogs = {
  brand: {
    table: "brands",
    fields: (breweryFields: string) =>
      `id,name,name_kana,brewery_id,registration_status,requested_brewery_name,registered_at,created_at,sakenowa_rank,sakenowa_area_rank,sakenowa_area_name,carrying_shop_count,breweries(${breweryFields})`,
  },
  brewery: {
    table: "breweries",
    fields: (breweryFields: string) =>
      `${breweryFields},created_at,website_url`,
  },
  shop: {
    table: "shops",
    fields: `id,name,name_kana,prefecture,city,google_place_id,is_active,created_at,official_website_url,online_shop_url,social_urls,seeking_brand_info,${shopInstagramProfileFields}`,
  },
} as const;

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
