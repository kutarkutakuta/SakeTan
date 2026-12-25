import { z } from "zod";
import {
  cachedShoppingProducts,
  cheapestShoppingProducts,
  matchesShoppingProduct,
  normalizeShoppingText,
  type ShoppingProduct,
} from "./shopping-product-search";

const item = z.object({
  code: z.string().min(1),
  name: z.string().trim().min(1),
  url: z.string(),
  inStock: z.boolean().optional(),
  price: z.number().int().nonnegative().nullish(),
  image: z
    .object({ medium: z.string().nullish(), small: z.string().nullish() })
    .nullish(),
});
const results = z.object({ hits: z.array(z.unknown()) });
const affiliateHost = "ck.jp.ap.valuecommerce.com";
const productHosts = [
  "store.shopping.yahoo.co.jp",
  "shopping.yahoo.co.jp",
  "lohaco.yahoo.co.jp",
];

export function yahooShoppingSettings(env: Record<string, unknown>) {
  const clientId = String(env.YAHOO_SHOPPING_CLIENT_ID ?? "").trim();
  if (env.YAHOO_SHOPPING_PRODUCTS_ENABLED !== "true" || !clientId) return;
  return {
    clientId,
    referral: String(env.YAHOO_SHOPPING_AFFILIATE_URL ?? "").trim(),
  };
}

function cleanUrl(value: string) {
  const url = URL.parse(value);
  return url && !url.username && !url.password && !url.port ? url : undefined;
}

function productUrl(value: string) {
  const url = cleanUrl(value);
  return url?.protocol === "https:" && productHosts.includes(url.hostname)
    ? url
    : undefined;
}

function affiliateUrl(value: string) {
  const url = cleanUrl(value);
  if (
    !url ||
    (url.protocol !== "https:" && url.protocol !== "http:") ||
    url.hostname !== affiliateHost ||
    url.pathname !== "/servlet/referral" ||
    !/^\d+$/u.test(url.searchParams.get("sid") ?? "") ||
    !/^\d+$/u.test(url.searchParams.get("pid") ?? "")
  )
    return;
  url.protocol = "https:";
  return url;
}

function productLink(value: string, affiliate?: URL) {
  const direct = productUrl(value);
  if (direct) return { url: direct.href, affiliate: false };
  if (!affiliate) return;
  const tracked = affiliateUrl(value);
  if (
    !tracked ||
    tracked.searchParams.get("sid") !== affiliate.searchParams.get("sid") ||
    tracked.searchParams.get("pid") !== affiliate.searchParams.get("pid") ||
    !productUrl(tracked.searchParams.get("vc_url") ?? "")
  )
    return;
  return { url: tracked.href, affiliate: true };
}

function productImage(value?: string | null) {
  const image = value && cleanUrl(value);
  if (
    image &&
    image.protocol === "https:" &&
    image.hostname.endsWith(".yimg.jp")
  )
    return image.href;
}

async function searchProducts(
  keyword: string,
  brand: string,
  clientId: string,
  affiliate?: URL,
) {
  const url = new URL(
    "https://shopping.yahooapis.jp/ShoppingWebService/V3/itemSearch",
  );
  const params = url.searchParams;
  params.set("appid", clientId);
  params.set("query", keyword);
  params.set("genre_category_id", "1359");
  params.set("in_stock", "true");
  params.set("results", "12");
  if (affiliate) {
    params.set("affiliate_type", "vc");
    // URLSearchParams encodes the complete referral URL once.
    params.set("affiliate_id", affiliate.href);
  }
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(4500),
  });
  if (!response.ok)
    throw new Error("Yahoo!ショッピングの商品検索に失敗しました");
  const { hits } = results.parse(await response.json());
  const products = new Map<string, ShoppingProduct>();
  const normalizedBrand = normalizeShoppingText(brand);
  for (const entry of hits) {
    const parsed = item.safeParse(entry);
    if (!parsed.success) continue;
    const { code, name, url, inStock, image, price } = parsed.data;
    if (
      inStock === false ||
      !matchesShoppingProduct(name, normalizedBrand) ||
      products.has(code)
    )
      continue;
    const link = productLink(url, affiliate);
    if (!link) continue;
    products.set(code, {
      id: code,
      name,
      ...link,
      price: price || undefined,
      image: productImage(image?.medium) ?? productImage(image?.small),
    });
  }
  return cheapestShoppingProducts(products.values());
}

export async function searchYahooProducts(
  { brand, keyword }: { brand: string; keyword: string },
  { clientId, referral }: NonNullable<ReturnType<typeof yahooShoppingSettings>>,
) {
  const affiliate = referral ? affiliateUrl(referral) : undefined;
  if (referral && !affiliate)
    throw new Error("Yahoo!ショッピングの広告URLが不正です");
  if (affiliate) {
    affiliate.searchParams.set("vc_url", "");
    affiliate.hash = "";
  }

  const key = JSON.stringify([
    "yahoo",
    clientId,
    affiliate?.href,
    brand,
    keyword,
  ]);
  return cachedShoppingProducts(key, () =>
    searchProducts(keyword, brand, clientId, affiliate),
  );
}
