import { z } from "zod";
import { dailySakeware } from "./ranking-shopping";
import { todayJapan } from "./utils";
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

type SakeQuery = { brand: string; keyword: string };
type YahooSettings = NonNullable<ReturnType<typeof yahooShoppingSettings>>;

function sakewareKind(title: string) {
  const name = normalizeShoppingText(title);
  if (
    /飾り|屠蘇散|交換用|替え用|部品|ふるさと納税|福袋|おまかせ|中古|レンタル|専用箱|ギフト箱のみ/u.test(
      name,
    )
  )
    return;
  if (/酒椀|酒碗/u.test(name)) return "酒碗";
  if (/酒燗器|酒かん器|熱燗器|お燗器|燗つけ|ちろり|チロリ/u.test(title))
    return "酒燗器";
  if (/酒器セット|冷酒セット|冷酒器セット|徳利セット/u.test(name))
    return "酒器セット";
  if (/片口/u.test(name)) return "片口";
  if (/徳利|とっくり/u.test(name)) return "徳利";
  if (/ぐい[呑飲の]|グイ[呑飲ノ]/u.test(name)) return "ぐい呑み";
  if (/猪口|おちょこ/u.test(name)) return "お猪口";
  if (/盃|さかずき/u.test(name)) return "盃";
  if (/グラス/u.test(name)) return "グラス";
  if (/枡|升酒|合升/u.test(name)) return "枡";
  if (/酒器/u.test(name)) return "酒器";
}

async function searchProducts(
  search: SakeQuery | "sakeware",
  clientId: string,
  affiliate?: URL,
) {
  const url = new URL(
    "https://shopping.yahooapis.jp/ShoppingWebService/V3/itemSearch",
  );
  const params = url.searchParams;
  params.set("appid", clientId);
  if (search !== "sakeware") params.set("query", search.keyword);
  params.set("genre_category_id", search === "sakeware" ? "67477" : "1359");
  params.set("in_stock", "true");
  params.set("results", search === "sakeware" ? "60" : "12");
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
  const normalizedBrand =
    search === "sakeware" ? "" : normalizeShoppingText(search.brand);
  for (const entry of hits) {
    const parsed = item.safeParse(entry);
    if (!parsed.success) continue;
    const { code, name, url, inStock, image, price } = parsed.data;
    if (inStock === false || products.has(code)) continue;
    const kind = search === "sakeware" ? sakewareKind(name) : undefined;
    if (
      search === "sakeware"
        ? !kind
        : !matchesShoppingProduct(name, normalizedBrand)
    )
      continue;
    const link = productLink(url, affiliate);
    if (!link) continue;
    products.set(code, {
      id: code,
      name,
      sakewareKind: kind,
      ...link,
      price: price || undefined,
      image: productImage(image?.medium) ?? productImage(image?.small),
    });
  }
  return search === "sakeware"
    ? [...products.values()]
    : cheapestShoppingProducts(products.values());
}

export async function searchYahooProducts(
  search: SakeQuery | "sakeware",
  { clientId, referral }: YahooSettings,
) {
  const affiliate = referral ? affiliateUrl(referral) : undefined;
  if (referral && !affiliate)
    throw new Error("Yahoo!ショッピングの広告URLが不正です");
  if (affiliate) {
    affiliate.searchParams.set("vc_url", "");
    affiliate.hash = "";
  }

  const key = JSON.stringify(["yahoo", clientId, affiliate?.href, search]);
  const products = await cachedShoppingProducts(key, () =>
    searchProducts(search, clientId, affiliate),
  );
  return search === "sakeware"
    ? dailySakeware(products, todayJapan())
    : products;
}
