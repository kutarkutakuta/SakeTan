import {
  brandPrefecture,
  matchesBrandQuery,
  prefectures,
  sortBrands,
  type BrandCatalogSort,
} from "./brand-index";
import { z } from "zod";
import { setMapRegionParams, type MapRegion } from "./map-view";
import { normalizeKanaSearchText } from "./search-text";
import type { Brand, Brewery, EntityType, Shop } from "./types";

export type DirectoryItemByType = {
  brand: Brand;
  brewery: Brewery;
  shop: Shop;
};
export type DirectoryItem = DirectoryItemByType[EntityType];
export type DirectoryFilters = {
  query: string;
  status: "all" | "pending" | "approved";
  prefectures: Set<string>;
  sort: BrandCatalogSort;
  page: number;
  brandId?: string;
  region?: MapRegion;
};
export const directoryPageSize = 30;
export const directoryLabels = {
  brand: "銘柄",
  brewery: "酒蔵",
  shop: "酒屋",
} as const;
export const directoryPaths = {
  brand: "/brands",
  brewery: "/breweries",
  shop: "/shops",
} as const;

export function directoryFilters(
  params: URLSearchParams,
  type: EntityType = "brand",
): DirectoryFilters {
  const values = (key: string) => params.get(key)?.split(",") ?? [];
  const status = params.get("status");
  const sort = params.get("sort");
  const page = Number(params.get("page") ?? 1);
  const regionPrefecture = prefectures.find(
    (prefecture) => prefecture === params.get("region_prefecture"),
  );
  const city = params.get("region_city")?.trim();
  const brandId =
    type === "shop"
      ? z.uuid().safeParse(params.get("brand_id")).data
      : undefined;
  return {
    ...(brandId && { brandId }),
    ...(type === "shop" &&
      regionPrefecture && {
        region: {
          prefecture: regionPrefecture,
          ...(city && city.length <= 50 && { city }),
        },
      }),
    query: params.get("q")?.slice(0, 150) ?? "",
    status: status === "pending" || status === "approved" ? status : "all",
    prefectures: new Set(
      values("prefectures").filter((value) =>
        prefectures.some((prefecture) => prefecture === value),
      ),
    ),
    sort:
      sort === "brand" ||
      sort === "brewery" ||
      sort === "region" ||
      sort === "recent" ||
      (sort === "ranking" && type === "brand")
        ? sort
        : type === "brand"
          ? "ranking"
          : "brand",
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
  };
}

export function directorySearchParams(
  filters: DirectoryFilters,
  type: EntityType = "brand",
) {
  const params = new URLSearchParams();
  if (filters.query) params.set("q", filters.query);
  if (filters.status !== "all") params.set("status", filters.status);
  if (filters.prefectures.size)
    params.set("prefectures", [...filters.prefectures].join(","));
  if (filters.sort !== (type === "brand" ? "ranking" : "brand"))
    params.set("sort", filters.sort);
  if (type === "shop") {
    if (filters.brandId) params.set("brand_id", filters.brandId);
    setMapRegionParams(params, filters.region);
  }
  if (filters.page > 1) params.set("page", String(filters.page));
  return params;
}

export function directoryPrefecture(type: EntityType, item: DirectoryItem) {
  return type === "brand" ? brandPrefecture(item as Brand) : item.prefecture;
}

const collator = new Intl.Collator("ja", {
  sensitivity: "base",
  numeric: true,
});
const normalize = (value: string) =>
  normalizeKanaSearchText(value.normalize("NFKC").trim().toLocaleLowerCase());

function matchesDirectoryName(
  item: Pick<DirectoryItem, "name" | "name_kana">,
  query: string,
) {
  return [item.name, item.name_kana].some(
    (value) => value && normalize(value).includes(query),
  );
}

export function directoryMatchingBrands<
  T extends Pick<Brand, "name" | "name_kana">,
>(brands: T[], query: string) {
  const normalized = normalize(query);
  return normalized
    ? brands.filter((brand) => matchesDirectoryName(brand, normalized))
    : [];
}

function registrationTime(type: EntityType, item: DirectoryItem) {
  const date =
    type === "brand"
      ? ((item as Brand).registered_at ?? item.created_at)
      : item.created_at;
  const time = date ? Date.parse(date) : NaN;
  return Number.isFinite(time) ? time : 0;
}

export function directoryPage(
  type: EntityType,
  items: DirectoryItem[],
  filters: DirectoryFilters,
  carryingShopIds?: ReadonlySet<string>,
) {
  const query = normalize(filters.query);
  const matching = items.filter((item) => {
    if (type === "shop") {
      if (filters.brandId && !carryingShopIds?.has(item.id)) return false;
      const region = filters.region;
      if (region) {
        if (item.prefecture !== region.prefecture) return false;
        const city = (item as Shop).city?.trim();
        if (
          region.city &&
          !(region.city.endsWith("市")
            ? city?.startsWith(region.city)
            : city === region.city)
        )
          return false;
      }
    }
    if (filters.prefectures.size > 0) {
      const prefecture = directoryPrefecture(type, item);
      if (!prefecture || !filters.prefectures.has(prefecture)) return false;
    }
    if (type === "brand") {
      const brand = item as Brand;
      return (
        (filters.status === "all" ||
          brand.registration_status === filters.status) &&
        matchesBrandQuery(brand, filters.query)
      );
    }
    return matchesDirectoryName(item, query);
  });
  const sorted =
    filters.sort === "recent"
      ? [...matching].sort(
          (a, b) =>
            registrationTime(type, b) - registrationTime(type, a) ||
            collator.compare(
              a.name_kana?.trim() || a.name,
              b.name_kana?.trim() || b.name,
            ) ||
            a.id.localeCompare(b.id),
        )
      : type === "brand"
        ? sortBrands(matching as Brand[], filters.sort, filters.query)
        : [...matching].sort((a, b) => {
            if (filters.sort === "region") {
              const region = collator.compare(
                directoryPrefecture(type, a) ?? "",
                directoryPrefecture(type, b) ?? "",
              );
              if (region) return region;
            }
            return (
              collator.compare(
                a.name_kana?.trim() || a.name,
                b.name_kana?.trim() || b.name,
              ) || a.id.localeCompare(b.id)
            );
          });
  const pageCount = Math.max(1, Math.ceil(sorted.length / directoryPageSize));
  const page = Math.min(filters.page, pageCount);
  const start = (page - 1) * directoryPageSize;
  return {
    items: sorted.slice(start, start + directoryPageSize),
    count: sorted.length,
    page,
    pageCount,
    start,
  };
}
