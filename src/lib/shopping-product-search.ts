import type { LedgerBanners } from "./ledger-banner";

export const nainsStores = ["satofull", "minsaka"] as const;
export type NainsStore = (typeof nainsStores)[number];
export type ShoppingStore = "yahoo" | "rakuten" | NainsStore;
export const shoppingProductPageSize = 6;

export type ShoppingProduct = {
  id: string;
  name: string;
  url: string;
  affiliate: boolean;
  price?: number;
  image?: string;
  impressionUrl?: string;
  sakewareKind?: string;
};

export type ShoppingProductsResult = {
  stores: ShoppingStore[];
  store: ShoppingStore | null;
  products: ShoppingProduct[];
  satofullProducts?: ShoppingProduct[];
  minsakaProducts?: ShoppingProduct[];
  banners?: LedgerBanners;
};

const cache = new Map<
  string,
  { expiresAt: number; products: Promise<ShoppingProduct[]> }
>();

export const normalizeShoppingText = (text: string) =>
  text.normalize("NFKC").toLowerCase().replace(/\s/gu, "");

// The storefront title is the only available evidence that the offer names the sake.
const uncertainSakeOffer =
  /(?:日本酒|お酒|清酒|地酒|銘酒|酒)(?:の)?(?:くじ|クジ|ガチャ)|酒[籤鬮]|くじ引き|福袋|ランダム|おまかせ|お任せ|銘柄(?:は)?選べ(?:ない|ません)|詰め合わせ|詰合せ|アソート|ハズレなし|はずれなし|(?:^|[【[(])(?:くじ|クジ|ガチャ)/u;

export function matchesShoppingProduct(
  name: string,
  normalizedBrand: string,
  allowTastingSet = false,
) {
  const normalizedName = normalizeShoppingText(name);
  return (
    normalizedName.includes(normalizedBrand) &&
    (allowTastingSet || !normalizedName.includes("飲み比べ")) &&
    !uncertainSakeOffer.test(normalizedName)
  );
}

const sakeKind =
  /純米大吟醸|純米吟醸|特別純米|特別本醸造|大吟醸|吟醸|純米|本醸造|普通酒/u;
const sakeStyle = /スパークリング|にごり酒|どぶろく|生原酒|生酒|原酒/u;

export function shoppingProductDetails(name: string) {
  const title = name.normalize("NFKC").toLowerCase();
  const volumes = new Set<number>();
  for (const [, amount, unit] of title.matchAll(
    /([0-9]+(?:,[0-9]{3})*(?:\.[0-9]+)?)\s*(ml|ミリリットル|リットル|l)(?![a-z])/gu,
  )) {
    const number = Number(amount.replaceAll(",", ""));
    if (number > 0)
      volumes.add(unit === "l" || unit === "リットル" ? number * 1000 : number);
  }
  if (/一升瓶|1升瓶/u.test(title)) volumes.add(1800);
  if (/四合瓶|4合瓶/u.test(title)) volumes.add(720);
  const [ml] = volumes;
  const compactTitle = title.replace(/\s/gu, "");
  return {
    kind:
      compactTitle.match(sakeKind)?.[0] ?? compactTitle.match(sakeStyle)?.[0],
    volume: volumes.size === 1 ? `${ml.toLocaleString("ja-JP")} mL` : undefined,
  };
}

const sakeVariant =
  /newborn|生原酒|生貯蔵|生詰|生酒|火入れ|無濾過|無ろ過|にごり|おりがらみ|スパークリング|ひやおろし|秋あがり|しぼりたて|あらばしり|中取り|原酒|新酒/gu;
const multipleBottles =
  /[2-9]\d*本|1\d+本|[二三四五六七八九十]本|セット|ケース|[×x]\d+/u;

// Each search is scoped to one brand and store. Keep the first position of a
// comparable group, even if a cheaper listing appears later in the results.
export function cheapestShoppingProducts(products: Iterable<ShoppingProduct>) {
  const groups = new Map<string, ShoppingProduct>();
  for (const product of products) {
    const { kind, volume } = shoppingProductDetails(product.name);
    const title = normalizeShoppingText(product.name);
    const variants = [...new Set(title.match(sakeVariant))].sort();
    const key =
      kind && volume && !multipleBottles.test(title)
        ? JSON.stringify([kind, volume, variants])
        : product.id;
    const previous = groups.get(key);
    if (!previous || (product.price ?? Infinity) < (previous.price ?? Infinity))
      groups.set(key, product);
  }
  return [...groups.values()];
}

export function shoppingSearchTerms(params: URLSearchParams) {
  const brand = params.get("brand")?.normalize("NFKC").split("(", 1)[0].trim();
  const brewery = params.get("brewery")?.normalize("NFKC").trim() ?? "";
  if (!brand || brand.length > 80 || brewery.length > 80) return null;
  const useBrewery =
    params.get("scope") === "brewery" ||
    [...normalizeShoppingText(brand)].length < 2;
  return {
    brand,
    keyword: useBrewery ? (brewery ? brand + " " + brewery : "") : brand,
  };
}

export async function cachedShoppingProducts(
  key: string,
  search: () => Promise<ShoppingProduct[]>,
) {
  let entry = cache.get(key);
  if (!entry || entry.expiresAt <= Date.now()) {
    if (cache.size >= 128) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    entry = { expiresAt: Date.now() + 600_000, products: search() };
    cache.set(key, entry);
  }
  try {
    return await entry.products;
  } catch (error) {
    if (cache.get(key) === entry)
      entry.expiresAt = Math.min(entry.expiresAt, Date.now() + 30_000);
    throw error;
  }
}
