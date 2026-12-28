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
import { compareShopBrands } from "./shop-brand-order";
import type { Brand, Brewery, EntityType, Shop } from "./types";

type DirectoryBrewery = Brewery & {
  ranked_brands?: Brand[];
  unranked_brewery_shop_count?: number;
};

export type DirectoryItemByType = {
  brand: Brand;
  brewery: DirectoryBrewery;
  shop: Shop;
};
export type DirectoryItem = DirectoryItemByType[EntityType];
export type DirectorySort = BrandCatalogSort | "brand-count" | "saved";

export const directoryDefaultSort = {
  brand: "ranking",
  brewery: "ranking",
  shop: "brand-count",
} as const;

export type DirectoryFilters = {
  query: string;
  status: "all" | "pending" | "approved";
  prefectures: Set<string>;
  sort: DirectorySort;
  page: number;
  brandId?: string;
  seekingBrandInfo?: boolean;
  interested?: boolean;
  region?: MapRegion;
};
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
  savedOnly = false,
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
    type !== "brand"
      ? z.uuid().safeParse(params.get("brand_id")).data
      : undefined;
  return {
    ...(brandId && { brandId }),
    ...(type !== "brewery" &&
      (savedOnly || params.get("interested") === "1") && { interested: true }),
    ...(type === "shop" &&
      params.get("seeking_brand_info") === "1" && {
        seekingBrandInfo: true,
      }),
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
      (sort === "brand-count" && type === "shop") ||
      (sort === "ranking" && type !== "shop")
        ? sort
        : savedOnly
          ? "saved"
          : directoryDefaultSort[type],
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
  };
}

export function directorySearchParams(
  filters: DirectoryFilters,
  type: EntityType = "brand",
  savedOnly = false,
) {
  const params = new URLSearchParams();
  if (filters.interested && type !== "brewery") params.set("interested", "1");
  if (filters.query) params.set("q", filters.query);
  if (filters.status !== "all") params.set("status", filters.status);
  if (filters.prefectures.size)
    params.set("prefectures", [...filters.prefectures].join(","));
  if (filters.sort !== (savedOnly ? "saved" : directoryDefaultSort[type]))
    params.set("sort", filters.sort);
  if (type !== "brand" && filters.brandId)
    params.set("brand_id", filters.brandId);
  if (type === "shop") {
    if (filters.seekingBrandInfo) params.set("seeking_brand_info", "1");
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
const prefectureOrder = new Map<string, number>(
  prefectures.map((prefecture, index) => [prefecture, index]),
);
const normalize = (value: string) =>
  normalizeKanaSearchText(value.normalize("NFKC").trim().toLocaleLowerCase());
const normalizeBrandKana = (value: string) =>
  normalize(
    value
      .normalize("NFKC")
      .replace(/[ァ-ヶ]/gu, (letter) =>
        String.fromCharCode(letter.charCodeAt(0) - 0x60),
      ),
  );

function matchesDirectoryName(
  item: Pick<DirectoryItem, "name" | "name_kana">,
  query: string,
  normalizeValue = normalize,
) {
  return [item.name, item.name_kana].some(
    (value) => value && normalizeValue(value).includes(query),
  );
}

export function directoryMatchingBrands(brands: Brand[], query: string) {
  return query.trim()
    ? brands.filter((brand) => matchesBrandQuery(brand, query))
    : [];
}

export type BrewerySearchBrand = Pick<Brand, "name" | "name_kana"> & {
  brewery_id: string;
};

export function directoryBreweryBrandMatches<T extends BrewerySearchBrand>(
  brands: T[],
  query: string,
) {
  const normalized = normalizeBrandKana(query);
  return normalized
    ? brands.filter((brand) =>
        matchesDirectoryName(brand, normalized, normalizeBrandKana),
      )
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
  shopBrandCounts?: Readonly<Record<string, number>>,
  breweryShopCounts?: Readonly<Record<string, number>>,
  matchingBreweryIds?: ReadonlySet<string>,
  selectedBrandBreweryId?: string,
) {
  const query = normalize(filters.query);
  const matching = items.filter((item) => {
    if (
      type === "brewery" &&
      filters.brandId &&
      item.id !== selectedBrandBreweryId
    )
      return false;
    if (type === "shop") {
      if (filters.seekingBrandInfo && !(item as Shop).seeking_brand_info)
        return false;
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
    return (
      matchesDirectoryName(item, query) ||
      (type === "brewery" && matchingBreweryIds?.has(item.id))
    );
  });
  const sort = filters.sort;
  const bestBrands = new Map<string, Brand>();
  if (type === "brewery" && sort === "ranking") {
    for (const brewery of matching as DirectoryBrewery[]) {
      for (const brand of brewery.ranked_brands ?? []) {
        const best = bestBrands.get(brewery.id);
        if (!best || compareShopBrands(brand, best, shopBrandCounts) < 0)
          bestBrands.set(brewery.id, brand);
      }
    }
  }
  const sorted =
    sort === "recent"
      ? [...matching].sort(
          (a, b) =>
            registrationTime(type, b) - registrationTime(type, a) ||
            collator.compare(
              a.name_kana?.trim() || a.name,
              b.name_kana?.trim() || b.name,
            ) ||
            a.id.localeCompare(b.id),
        )
      : type === "brand" && sort === "ranking"
        ? (matching as Brand[]).sort((a, b) =>
            compareShopBrands(a, b, shopBrandCounts),
          )
        : type === "brand" && sort !== "brand-count" && sort !== "saved"
          ? sortBrands(matching as Brand[], sort, filters.query)
          : [...matching].sort((a, b) => {
              if (type === "brewery" && sort === "ranking") {
                const aBrand = bestBrands.get(a.id);
                const bBrand = bestBrands.get(b.id);
                if (aBrand && bBrand)
                  return compareShopBrands(aBrand, bBrand, shopBrandCounts);
                if (aBrand || bBrand) return aBrand ? -1 : 1;
                const count =
                  (breweryShopCounts?.[b.id] ?? 0) -
                  (breweryShopCounts?.[a.id] ?? 0);
                if (count) return count;
              }
              if (sort === "brand-count") {
                const count =
                  (shopBrandCounts?.[b.id] ?? 0) -
                  (shopBrandCounts?.[a.id] ?? 0);
                if (count) return count;
                const aDate = registrationTime(type, a);
                const bDate = registrationTime(type, b);
                const registration =
                  Number(!aDate) - Number(!bDate) || aDate - bDate;
                if (registration) return registration;
              }
              if (sort === "region") {
                const aPrefecture = directoryPrefecture(type, a) ?? "";
                const bPrefecture = directoryPrefecture(type, b) ?? "";
                if (type === "shop") {
                  const prefecture =
                    (prefectureOrder.get(aPrefecture) ?? prefectures.length) -
                    (prefectureOrder.get(bPrefecture) ?? prefectures.length);
                  if (prefecture) return prefecture;
                  const aCity = (a as Shop).city?.trim() ?? "";
                  const bCity = (b as Shop).city?.trim() ?? "";
                  const city =
                    Number(!aCity) - Number(!bCity) ||
                    collator.compare(aCity, bCity);
                  if (city) return city;
                } else {
                  const region = collator.compare(aPrefecture, bPrefecture);
                  if (region) return region;
                }
              }
              return (
                collator.compare(
                  a.name_kana?.trim() || a.name,
                  b.name_kana?.trim() || b.name,
                ) || a.id.localeCompare(b.id)
              );
            });
  const pageSize = type === "brand" ? 60 : 30;
  const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize));
  const page = Math.min(filters.page, pageCount);
  const start = (page - 1) * pageSize;
  return {
    items: sorted.slice(start, start + pageSize),
    count: sorted.length,
    page,
    pageCount,
    start,
  };
}
