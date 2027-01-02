import type { SupabaseClient } from "@supabase/supabase-js";
import type { Shop } from "./types";
import { collectPaged } from "./paged-query";
import {
  shopInstagramProfileFields,
  withShopIcon,
} from "./shop-instagram-profile";

export type BrandShop = Pick<
  Shop,
  | "id"
  | "name"
  | "prefecture"
  | "city"
  | "social_urls"
  | "instagram_profile"
  | "icon"
>;
export type BreweryPdfShop = BrandShop & { brandNames: string[] };

const brandShopRegions = [
  ["北海道", ["北海道"]],
  ["東北", ["青森県", "秋田県", "山形県", "岩手県", "宮城県", "福島県"]],
  [
    "関東",
    ["東京都", "神奈川県", "埼玉県", "千葉県", "栃木県", "茨城県", "群馬県"],
  ],
  [
    "中部",
    [
      "愛知県",
      "岐阜県",
      "静岡県",
      "三重県",
      "新潟県",
      "山梨県",
      "長野県",
      "石川県",
      "富山県",
      "福井県",
    ],
  ],
  ["関西", ["大阪府", "兵庫県", "京都府", "滋賀県", "奈良県", "和歌山県"]],
  [
    "中国・四国",
    [
      "岡山県",
      "広島県",
      "鳥取県",
      "島根県",
      "山口県",
      "香川県",
      "徳島県",
      "愛媛県",
      "高知県",
    ],
  ],
  [
    "九州・沖縄",
    [
      "福岡県",
      "佐賀県",
      "長崎県",
      "熊本県",
      "大分県",
      "宮崎県",
      "鹿児島県",
      "沖縄県",
    ],
  ],
] as const;
const regionByPrefecture = new Map<string, string>(
  brandShopRegions.flatMap(([region, names]) =>
    names.map((name) => [name, region] as const),
  ),
);
const prefectureOrder = new Map<string, number>(
  [...regionByPrefecture.keys()].map((name, index) => [name, index]),
);

export function loadBrandShops(
  db: SupabaseClient,
  brandId: string,
  signal: AbortSignal,
) {
  return loadCarryingShops(db, "brand", brandId, signal);
}

export function loadBreweryShops(
  db: SupabaseClient,
  breweryId: string,
  signal: AbortSignal,
) {
  return loadCarryingShops(db, "brewery", breweryId, signal);
}

export async function loadBreweryPdfShops(
  db: SupabaseClient,
  breweryId: string,
) {
  type Row = {
    shops: BrandShop;
    brands: { id: string; name: string; name_kana: string | null };
  };
  const rows = await collectPaged<Row>(async (from, to) => {
    const { data, error } = await db
      .from("shop_brands")
      .select(
        "shops!inner(id,name,prefecture,city),brands!inner(id,name,name_kana)",
      )
      .eq("status", "available")
      .eq("is_active", true)
      .eq("shops.is_active", true)
      .eq("brands.brewery_id", breweryId)
      .eq("brands.is_active", true)
      .in("brands.registration_status", ["pending", "approved"])
      .order("shop_id")
      .order("brand_id")
      .range(from, to);
    if (error)
      throw new Error("取扱店舗を取得できませんでした", { cause: error });
    return (data ?? []) as unknown as Row[];
  });
  const shops = new Map<
    string,
    { shop: BrandShop; brands: Map<string, Row["brands"]> }
  >();
  for (const { shops: shop, brands: brand } of rows) {
    const entry = shops.get(shop.id) ?? { shop, brands: new Map() };
    entry.brands.set(brand.id, brand);
    shops.set(shop.id, entry);
  }
  const collator = new Intl.Collator("ja", { numeric: true });
  return [...shops.values()].map(({ shop, brands }): BreweryPdfShop => ({
    ...shop,
    brandNames: [...brands.values()]
      .sort(
        (a, b) =>
          collator.compare(
            a.name_kana?.trim() || a.name,
            b.name_kana?.trim() || b.name,
          ) || collator.compare(a.name, b.name),
      )
      .map(({ name }) => name),
  }));
}

function loadCarryingShops(
  db: SupabaseClient,
  type: "brand" | "brewery",
  id: string,
  signal: AbortSignal,
) {
  return collectPaged<BrandShop>(async (from, to) => {
    if (signal.aborted)
      throw new DOMException("取扱店舗の取得を中止しました", "AbortError");
    // Select shops at the top level so a shop matching several brands is returned once.
    const relationFields =
      type === "brand"
        ? "shop_brands!inner(brand_id)"
        : "shop_brands!inner(brands!inner(brewery_id))";
    const fields = `id,name,prefecture,city,social_urls,${shopInstagramProfileFields},${relationFields}`;
    const { data, error } = await withShopIcon(fields, (selection) => {
      signal.throwIfAborted();
      let query = db
        .from("shops")
        .select(selection)
        .eq("is_active", true)
        .eq("shop_brands.is_active", true)
        .eq("shop_brands.status", "available");
      query =
        type === "brand"
          ? query.eq("shop_brands.brand_id", id)
          : query
              .eq("shop_brands.brands.brewery_id", id)
              .eq("shop_brands.brands.is_active", true)
              .in("shop_brands.brands.registration_status", [
                "pending",
                "approved",
              ]);
      return query.order("id").range(from, to).abortSignal(signal);
    });
    if (signal.aborted)
      throw new DOMException("取扱店舗の取得を中止しました", "AbortError");
    if (error)
      throw new Error("取扱店舗を取得できませんでした", { cause: error });
    return (data ?? []) as unknown as BrandShop[];
  });
}

export function groupBrandShops<T extends BrandShop>(shops: T[]) {
  const groups = new Map<string, T[]>();
  for (const shop of shops) {
    const prefecture = shop.prefecture?.trim() || "所在地未登録";
    const group = groups.get(prefecture) ?? [];
    group.push(shop);
    groups.set(prefecture, group);
  }
  const collator = new Intl.Collator("ja", { numeric: true });
  return [...groups]
    .map(([prefecture, entries]) => ({
      prefecture,
      region: regionByPrefecture.get(prefecture) ?? "その他",
      label: prefecture.replace(/[都府県]$/u, ""),
      shops: [...entries].sort(
        (a, b) =>
          collator.compare(a.city ?? "", b.city ?? "") ||
          collator.compare(a.name, b.name) ||
          a.id.localeCompare(b.id),
      ),
    }))
    .sort(
      (a, b) =>
        (prefectureOrder.get(a.prefecture) ?? 99) -
          (prefectureOrder.get(b.prefecture) ?? 99) ||
        collator.compare(a.prefecture, b.prefecture),
    );
}
