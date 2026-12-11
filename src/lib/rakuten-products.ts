import { z } from "zod";

const item = z.object({
  itemName: z.string().min(1),
  itemCode: z.string().min(1),
  affiliateUrl: z.url(),
  mediumImageUrls: z
    .array(z.union([z.string(), z.object({ imageUrl: z.string() })]))
    .optional(),
});
const results = z.object({ items: z.array(z.unknown()) });
const cacheSeconds = 600;

export type RakutenProduct = {
  id: string;
  name: string;
  url: string;
  image?: string;
};

const cache = new Map<
  string,
  { expiresAt: number; products: Promise<RakutenProduct[]> }
>();

const normalize = (text: string) =>
  text.normalize("NFKC").toLowerCase().replace(/\s/gu, "");

function rakutenImage(value?: string) {
  if (!value) return;
  const image = URL.parse(value);
  if (
    image?.protocol === "https:" &&
    (image.hostname.endsWith(".rakuten.co.jp") ||
      image.hostname.endsWith(".r10s.jp"))
  ) {
    return image.href;
  }
}

async function searchProducts(
  keyword: string,
  brand: string,
  applicationId: string,
  accessKey: string,
  affiliateId: string,
) {
  const url = new URL(
    "https://openapi.rakuten.co.jp/ichibams/api/IchibaItem/Search/20260701",
  );
  url.search = new URLSearchParams({
    applicationId,
    affiliateId,
    keyword,
    genreId: "100337",
    availability: "1",
    formatVersion: "2",
    hits: "12",
    elements: "itemCode,itemName,affiliateUrl,mediumImageUrls",
  }).toString();
  const response = await fetch(url, {
    headers: { accessKey },
    signal: AbortSignal.timeout(4500),
  });
  if (!response.ok) throw new Error("Rakuten item search failed");
  const { items } = results.parse(await response.json());
  const products = new Map<string, RakutenProduct>();

  for (const entry of items) {
    const parsed = item.safeParse(entry);
    if (!parsed.success) continue;
    const { itemName, itemCode, affiliateUrl, mediumImageUrls } = parsed.data;
    const link = new URL(affiliateUrl);
    if (
      link.protocol !== "https:" ||
      link.hostname !== "hb.afl.rakuten.co.jp" ||
      !normalize(itemName).includes(normalize(brand))
    )
      continue;
    const image = mediumImageUrls?.[0];
    products.set(itemCode, {
      id: itemCode,
      name: itemName,
      url: affiliateUrl,
      image: rakutenImage(typeof image === "string" ? image : image?.imageUrl),
    });
    if (products.size === 6) break;
  }
  return [...products.values()];
}

export async function rakutenProducts(
  request: Request,
  env: Record<string, unknown>,
) {
  const applicationId = String(env.RAKUTEN_APPLICATION_ID ?? "").trim();
  const accessKey = String(env.RAKUTEN_ACCESS_KEY ?? "").trim();
  const affiliateId = String(env.RAKUTEN_AFFILIATE_ID ?? "").trim();
  if (!applicationId || !accessKey || !affiliateId)
    return Response.json(
      { products: [] },
      { headers: { "Cache-Control": "no-store" } },
    );

  const params = new URL(request.url).searchParams;
  const brand = params.get("brand")?.normalize("NFKC").split("(", 1)[0].trim();
  const brewery = params.get("brewery")?.normalize("NFKC").trim() ?? "";
  if (!brand || brand.length > 80 || brewery.length > 80)
    return Response.json({ products: [] }, { status: 400 });
  const shortBrand = [...normalize(brand)].length < 2;
  if (shortBrand && !brewery) return Response.json({ products: [] });
  const keyword = shortBrand ? [brand, brewery].join(" ") : brand;

  const key = JSON.stringify([applicationId, affiliateId, brand, keyword]);
  try {
    let entry = cache.get(key);
    if (!entry || entry.expiresAt <= Date.now()) {
      if (cache.size >= 128) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
      const products = searchProducts(
        keyword,
        brand,
        applicationId,
        accessKey,
        affiliateId,
      );
      entry = { expiresAt: Date.now() + cacheSeconds * 1000, products };
      cache.set(key, entry);
    }
    const products = await entry.products;
    return Response.json(
      { products },
      {
        headers: { "Cache-Control": "public, max-age=" + cacheSeconds },
      },
    );
  } catch {
    cache.delete(key);
    return Response.json(
      { products: [] },
      {
        status: 502,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }
}
