import { z } from "zod";
import {
  cachedShoppingProducts,
  cheapestShoppingProducts,
  matchesShoppingProduct,
  normalizeShoppingText,
  type NainsStore,
  type ShoppingProduct,
} from "./shopping-product-search";

// NAINS AFFILIATE 商品APIの ec_code 一覧
const providers = {
  satofull: {
    code: "jbfh4",
    domain: "satofull.jp",
    flag: "SATOFULL_PRODUCTS_ENABLED",
  },
  minsaka: {
    code: "j66wb",
    domain: "minsaka.jp",
    flag: "MINSAKA_PRODUCTS_ENABLED",
  },
};
const results = z.object({
  status: z.literal("OK"),
  items: z.array(z.unknown()).default([]),
});
const image = z.object({ url: z.string() }).nullish().catch(undefined);
const item = z.object({
  ecCode: z.string(),
  title: z.string().trim().min(1),
  link: z.string(),
  guid: z.string().optional(),
  pvImg: z.string(),
  price: z.coerce.number().int().positive(),
  stock: z.union([z.string(), z.number()]).nullish(),
  imageLarge: image,
  imageSmall: image,
  imageFree: image,
});

export function nainsSettings(env: Record<string, unknown>, store: NainsStore) {
  const token = String(env.NAINS_PRODUCT_API_TOKEN ?? "").trim();
  if (env[providers[store].flag] === "true" && token) return { token, store };
}

function webUrl(value: string) {
  const raw = value.trim().replaceAll("&amp;", "&");
  const url = URL.parse(raw.startsWith("//") ? "https:" + raw : raw);
  if (
    !url ||
    url.username ||
    url.password ||
    url.port ||
    (url.protocol !== "https:" && url.protocol !== "http:")
  )
    return;
  url.protocol = "https:";
  return url;
}

function providerUrl(store: NainsStore, value?: string, image = false) {
  if (!value) return;
  const url = webUrl(value);
  if (!url) return;
  const { domain } = providers[store];
  if (url.hostname === domain || url.hostname.endsWith("." + domain))
    return url;
  if (image && store === "minsaka" && url.hostname === "minsaka.itembox.cloud")
    return url;
}

// Use the API's click and impression URLs as a pair. Never render external HTML.
function tracking(
  store: NainsStore,
  { link, pvImg, guid }: z.infer<typeof item>,
) {
  const click = webUrl(link);
  const src = pvImg.match(/<img\b[^>]*?\ssrc\s*=\s*["']([^"']+)["']/iu)?.[1];
  const pixel = src && webUrl(src);
  if (
    !click ||
    click.hostname !== "ck.jp.ap.valuecommerce.com" ||
    click.pathname !== "/servlet/referral" ||
    !pixel ||
    pixel.hostname !== "ad.jp.ap.valuecommerce.com" ||
    !/^\/+servlet\/gifbanner$/u.test(pixel.pathname)
  )
    return;
  const target = providerUrl(store, click.searchParams.get("vc_url") ?? guid);
  if (!target) return;
  return {
    id:
      store === "minsaka"
        ? (target.pathname.match(/\/(\d+)\/?$/u)?.[1] ?? target.href)
        : target.searchParams.get("product_id") || target.href,
    url: click.href,
    impressionUrl: pixel.href,
  };
}

function matchesSake(store: NainsStore, title: string, brand: string) {
  // The feed also includes food, tableware and experiences named after a sake.
  const name = normalizeShoppingText(title);
  return (
    matchesShoppingProduct(name, brand, true) &&
    (/日本酒|地酒|清酒|純米|吟醸|本醸造|普通酒|生酒|原酒|どぶろく|にごり酒/u.test(
      name,
    ) ||
      (store === "minsaka" &&
        /飲み(?:比べ|くらべ)/u.test(name) &&
        /\d(?:ml|l|本)/u.test(name) &&
        !/焼酎|ワイン|ビール|梅酒|リキュール|甘酒/u.test(name))) &&
    !/酒粕|酒かす|酒ケーキ|酒ゼリー|酒風呂|酒器|見学|体験|引換券|品切れ|受付終了|いずれか|選べる/u.test(
      name,
    )
  );
}

export async function searchNainsProducts(
  { brand, keyword }: { brand: string; keyword: string },
  { token, store }: { token: string; store: NainsStore },
) {
  const ecCode = providers[store].code;
  const key = JSON.stringify([store, token, brand, keyword]);
  return cachedShoppingProducts(key, async () => {
    const url = new URL(
      "https://webservice.valuecommerce.ne.jp/productdb/search",
    );
    url.search = new URLSearchParams({
      token,
      serv_type: "1",
      format: "json",
      ec_code: ecCode,
      keyword,
      results_per_page: "30",
    }).toString();
    const response = await fetch(url, {
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(3500),
    });
    if (!response.ok) throw new Error("NAINSの商品検索に失敗しました");
    const { items } = results.parse(await response.json());
    const products = new Map<string, ShoppingProduct>();
    const normalizedBrand = normalizeShoppingText(brand);
    for (const entry of items) {
      const parsed = item.safeParse(entry);
      if (!parsed.success) continue;
      const product = parsed.data;
      if (
        product.ecCode !== ecCode ||
        /^(0|なし|在庫なし)$/u.test(String(product.stock)) ||
        !matchesSake(store, product.title, normalizedBrand)
      )
        continue;
      const tracked = tracking(store, product);
      if (!tracked || products.has(tracked.id)) continue;
      products.set(tracked.id, {
        ...tracked,
        affiliate: true,
        name: product.title,
        price: product.price,
        image:
          providerUrl(store, product.imageLarge?.url, true)?.href ??
          providerUrl(store, product.imageFree?.url, true)?.href ??
          providerUrl(store, product.imageSmall?.url, true)?.href,
      });
    }
    return cheapestShoppingProducts(products.values());
  });
}
