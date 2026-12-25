export type ShoppingStore = "yahoo" | "rakuten";

export type ShoppingProduct = {
  id: string;
  name: string;
  url: string;
  affiliate: boolean;
  price?: number;
  image?: string;
};

export type ShoppingProductsResult = {
  stores: ShoppingStore[];
  store: ShoppingStore | null;
  products: ShoppingProduct[];
};

const cache = new Map<
  string,
  { expiresAt: number; products: Promise<ShoppingProduct[]> }
>();

export const normalizeShoppingText = (text: string) =>
  text.normalize("NFKC").toLowerCase().replace(/\s/gu, "");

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
