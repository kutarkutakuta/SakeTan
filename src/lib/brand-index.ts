import type { Brand, ShopBrand } from "./types";
import { normalizeKanaSearchText } from "./search-text";
import { compareShopBrands } from "./shop-brand-order";

export const prefectures = [
  "北海道",
  "青森県",
  "岩手県",
  "宮城県",
  "秋田県",
  "山形県",
  "福島県",
  "茨城県",
  "栃木県",
  "群馬県",
  "埼玉県",
  "千葉県",
  "東京都",
  "神奈川県",
  "新潟県",
  "富山県",
  "石川県",
  "福井県",
  "山梨県",
  "長野県",
  "岐阜県",
  "静岡県",
  "愛知県",
  "三重県",
  "滋賀県",
  "京都府",
  "大阪府",
  "兵庫県",
  "奈良県",
  "和歌山県",
  "鳥取県",
  "島根県",
  "岡山県",
  "広島県",
  "山口県",
  "徳島県",
  "香川県",
  "愛媛県",
  "高知県",
  "福岡県",
  "佐賀県",
  "長崎県",
  "熊本県",
  "大分県",
  "宮崎県",
  "鹿児島県",
  "沖縄県",
] as const;

export type BrandCatalogSort =
  "brand" | "brewery" | "region" | "recent" | "ranking";
export type ShopBrandCatalogSort = BrandCatalogSort | "geographic";

const prefecturePositions = new Map<string, number>(
  prefectures.map((prefecture, index) => [prefecture, index]),
);

export function comparePrefectures(
  a: string | null | undefined,
  b: string | null | undefined,
) {
  return (
    (prefecturePositions.get(a ?? "") ?? prefectures.length) -
    (prefecturePositions.get(b ?? "") ?? prefectures.length)
  );
}

const collator = new Intl.Collator("ja", {
  sensitivity: "base",
  numeric: true,
});

function brandReading(brand: Brand) {
  return brand.name_kana?.trim() || brand.name;
}

function breweryReading(brand: Brand) {
  return (
    brand.breweries?.name_kana?.trim() ||
    brand.breweries?.name ||
    brand.brewery_name ||
    brand.requested_brewery_name ||
    "酒蔵未登録"
  );
}

export function brandPrefecture(brand: Brand) {
  return brand.breweries?.prefecture ?? brand.prefecture ?? null;
}

export function matchesBrandQuery(brand: Brand, query: string) {
  const normalized = normalizeSearchText(query);
  if (!normalized) return true;
  return [
    brand.name,
    brand.name_kana,
    brand.breweries?.name,
    brand.breweries?.name_kana,
    brand.brewery_name,
    brand.requested_brewery_name,
  ].some((value) => value && normalizeSearchText(value).includes(normalized));
}

function normalizeSearchText(value: string) {
  return normalizeKanaSearchText(
    value.trim().normalize("NFKC").toLocaleLowerCase(),
  );
}

function brandSearchRank(brand: Brand, query: string) {
  const normalized = normalizeSearchText(query);
  if (!normalized) return null;
  const fields = [
    brand.name,
    brand.name_kana,
    brand.breweries?.name,
    brand.breweries?.name_kana,
    brand.brewery_name,
    brand.requested_brewery_name,
  ];
  const matches = fields.flatMap((value, index) => {
    if (!value) return [];
    const text = normalizeSearchText(value);
    const position = text.indexOf(normalized);
    if (position < 0) return [];
    const brandField = index < 2;
    const kind =
      text === normalized
        ? brandField
          ? 0
          : 1
        : position === 0
          ? brandField
            ? 2
            : 3
          : brandField
            ? 4
            : 5;
    return [{ kind, ratio: normalized.length / Math.max(text.length, 1) }];
  });
  if (!matches.length) return null;
  return matches.reduce((left, right) =>
    left.kind < right.kind ||
    (left.kind === right.kind && left.ratio >= right.ratio)
      ? left
      : right,
  );
}

function compareBrands(
  a: Brand,
  b: Brand,
  by: Exclude<ShopBrandCatalogSort, "recent">,
) {
  if (by === "ranking") return compareShopBrands(a, b);
  if (by === "geographic") {
    return (
      comparePrefectures(brandPrefecture(a), brandPrefecture(b)) ||
      collator.compare(breweryReading(a), breweryReading(b)) ||
      (a.brewery_id ?? "").localeCompare(b.brewery_id ?? "") ||
      compareShopBrands(a, b)
    );
  }
  if (by === "region") {
    const region = collator.compare(
      brandPrefecture(a) ?? "",
      brandPrefecture(b) ?? "",
    );
    if (region) return region;
  }
  if (by === "brewery") {
    const brewery = collator.compare(breweryReading(a), breweryReading(b));
    if (brewery) return brewery;
  }
  return collator.compare(brandReading(a), brandReading(b));
}

export function sortBrands<T extends Brand>(
  brands: T[],
  by: Exclude<ShopBrandCatalogSort, "recent">,
  query = "",
) {
  return [...brands].sort((a, b) => {
    if (by === "ranking" || by === "geographic") return compareBrands(a, b, by);
    const aRank = brandSearchRank(a, query);
    const bRank = brandSearchRank(b, query);
    if (aRank && bRank) {
      if (aRank.kind !== bRank.kind) return aRank.kind - bRank.kind;
      if (aRank.ratio !== bRank.ratio) return bRank.ratio - aRank.ratio;
    } else if (aRank) return -1;
    else if (bRank) return 1;
    return compareBrands(a, b, by);
  });
}

export function sortShopBrands<
  T extends Pick<ShopBrand, "brands" | "updated_at">,
>(items: T[], by: ShopBrandCatalogSort, query = "") {
  return [...items].sort((a, b) => {
    if (by === "ranking" || by === "geographic")
      return compareBrands(a.brands, b.brands, by);
    if (by === "recent") {
      const recent =
        (Date.parse(b.updated_at ?? "") || 0) -
        (Date.parse(a.updated_at ?? "") || 0);
      if (recent) return recent;
      return compareBrands(a.brands, b.brands, "brand");
    }
    const aRank = brandSearchRank(a.brands, query);
    const bRank = brandSearchRank(b.brands, query);
    if (aRank && bRank) {
      if (aRank.kind !== bRank.kind) return aRank.kind - bRank.kind;
      if (aRank.ratio !== bRank.ratio) return bRank.ratio - aRank.ratio;
    } else if (aRank) return -1;
    else if (bRank) return 1;
    return compareBrands(a.brands, b.brands, by);
  });
}
