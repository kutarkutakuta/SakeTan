import type { BrandShop } from "./brand-shops";
import type { Brand, Brewery, Shop, ShopBrand, ShopComment } from "./types";

export type PublicShopBrand = Pick<
  ShopBrand,
  "status" | "last_seen_at" | "updated_at" | "brands"
> & { is_active?: boolean };

export function isAvailableShopBrand(relation: PublicShopBrand) {
  return (
    relation.is_active !== false &&
    relation.status === "available" &&
    relation.brands?.is_active === true
  );
}

export type PublicShopData = {
  shop: Pick<
    Shop,
    | "id"
    | "name"
    | "name_kana"
    | "prefecture"
    | "city"
    | "google_place_id"
    | "official_website_url"
    | "online_shop_url"
    | "social_urls"
    | "instagram_profile"
    | "is_active"
    | "seeking_brand_info"
  > &
    Partial<Pick<Shop, "latitude" | "longitude" | "icon">>;
  relations: PublicShopBrand[];
  commentCount: number;
  latestComment?: Pick<ShopComment, "comment" | "commented_on"> | null;
};

export type PublicMasterData = {
  initial: Record<string, unknown>;
  brewery: Brewery | null;
  brands: Brand[];
  shops: BrandShop[];
};

export type PublicDetailSnapshot = {
  publicPostCount: number;
  shops: Record<string, PublicShopData>;
  brands: Record<string, PublicMasterData>;
  breweries: Record<string, PublicMasterData>;
};
