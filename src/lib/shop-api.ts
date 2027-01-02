import { z } from "zod";
import type { Brand, Shop } from "./types";

export type ShopCardDetails = Pick<
  Shop,
  | "id"
  | "google_place_id"
  | "official_website_url"
  | "online_shop_url"
  | "social_urls"
  | "instagram_profile"
  | "icon"
>;

export type MapBrand = Pick<
  Brand,
  | "id"
  | "name"
  | "registration_status"
  | "sakenowa_rank"
  | "sakenowa_area_rank"
  | "sakenowa_area_name"
  | "breweries"
>;
export type ShopBrandPreview = { brands: MapBrand[]; total: number };

export const mapShopLimit = 200;

export const shopEditorFields =
  "id,name,name_kana,prefecture,city,latitude,longitude,google_place_id,official_website_url,online_shop_url,social_urls,geocode_source,geocode_precision,is_active,seeking_brand_info,created_by";

export function mapShopCountLabel(total: number) {
  return total > mapShopLimit
    ? `${total}件中${mapShopLimit}件まで表示`
    : `${total}件`;
}

const shopIdsSchema = z.array(z.uuid()).min(1);

export function shopIdsFromRequest(request: Request, maximum = 50) {
  const ids = new URL(request.url).searchParams.get("ids") ?? "";
  const result = shopIdsSchema
    .max(maximum)
    .safeParse([...new Set(ids.split(",").filter(Boolean))]);
  return result.success ? result.data : null;
}

export function invalidShopIdsResponse() {
  return Response.json({ error: "酒屋IDを確認してください" }, { status: 400 });
}
