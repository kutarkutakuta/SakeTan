import { z } from "zod";
import {
  cachedShoppingProducts,
  cheapestShoppingProducts,
  matchesShoppingProduct,
  normalizeShoppingText,
  type ShoppingProduct,
} from "./shopping-product-search";

const item = z.object({
  itemName: z.string().trim().min(1),
  itemCode: z.string().min(1),
  itemPrice: z.number().int().positive().nullish(),
  itemUrl: z.string().nullish(),
  affiliateUrl: z.string().nullish(),
  mediumImageUrls: z
    .array(z.union([z.string(), z.object({ imageUrl: z.string() })]))
    .nullish(),
});
const results = z.object({ items: z.array(z.unknown()) });

export function rakutenShoppingSettings(env: Record<string, unknown>) {
  const applicationId = String(env.RAKUTEN_APPLICATION_ID ?? "").trim();
  const accessKey = String(env.RAKUTEN_ACCESS_KEY ?? "").trim();
  const affiliateId = String(env.RAKUTEN_AFFILIATE_ID ?? "").trim();
  if (env.RAKUTEN_PRODUCTS_ENABLED !== "true" || !applicationId || !accessKey)
    return;
  return { applicationId, accessKey, affiliateId };
}

function trustedUrl(value: string | null | undefined) {
  const url = value ? URL.parse(value) : null;
  return url?.protocol === "https:" &&
    !url.username &&
    !url.password &&
    !url.port
    ? url
    : undefined;
}

export function searchRakutenProducts(
  { brand, keyword }: { brand: string; keyword: string },
  {
    applicationId,
    accessKey,
    affiliateId,
  }: NonNullable<ReturnType<typeof rakutenShoppingSettings>>,
) {
  const key = JSON.stringify([
    "rakuten",
    applicationId,
    affiliateId,
    brand,
    keyword,
  ]);
  return cachedShoppingProducts(key, async () => {
    const url = new URL(
      "https://openapi.rakuten.co.jp/ichibams/api/IchibaItem/Search/20260701",
    );
    url.search = new URLSearchParams({
      applicationId,
      keyword,
      genreId: "100337",
      availability: "1",
      formatVersion: "2",
      hits: "12",
      elements:
        "itemCode,itemName,itemPrice,itemUrl,affiliateUrl,mediumImageUrls",
    }).toString();
    if (affiliateId) url.searchParams.set("affiliateId", affiliateId);
    const response = await fetch(url, {
      headers: { accessKey },
      redirect: "error",
      signal: AbortSignal.timeout(4500),
    });
    if (!response.ok) throw new Error("楽天市場の商品検索に失敗しました");
    const { items } = results.parse(await response.json());
    const products = new Map<string, ShoppingProduct>();
    const normalizedBrand = normalizeShoppingText(brand);
    for (const entry of items) {
      const parsed = item.safeParse(entry);
      if (!parsed.success) continue;
      const {
        itemName,
        itemCode,
        itemUrl,
        affiliateUrl,
        mediumImageUrls,
        itemPrice,
      } = parsed.data;
      if (
        products.has(itemCode) ||
        !matchesShoppingProduct(itemName, normalizedBrand)
      )
        continue;
      const tracked = affiliateId ? trustedUrl(affiliateUrl) : undefined;
      const affiliate = tracked?.hostname === "hb.afl.rakuten.co.jp";
      const direct = trustedUrl(itemUrl);
      const link = affiliate
        ? tracked
        : direct?.hostname === "item.rakuten.co.jp"
          ? direct
          : undefined;
      if (!link) continue;
      const source = mediumImageUrls?.[0];
      const image = trustedUrl(
        typeof source === "string" ? source : source?.imageUrl,
      );
      products.set(itemCode, {
        id: itemCode,
        name: itemName,
        url: link.href,
        affiliate,
        price: itemPrice ?? undefined,
        image:
          image &&
          (image.hostname.endsWith(".rakuten.co.jp") ||
            image.hostname.endsWith(".r10s.jp"))
            ? image.href
            : undefined,
      });
    }
    return cheapestShoppingProducts(products.values());
  });
}
