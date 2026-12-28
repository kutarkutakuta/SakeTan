export type InstagramProfile = { username: string; image_url: string | null };
export type PlaceIcon = { image_url: string; use_image_url: boolean };

export type Brewery = {
  id: string;
  name: string;
  name_kana: string | null;
  prefecture: string | null;
  website_url?: string | null;
  social_urls?: string[];
  instagram_profile?: InstagramProfile | null;
  icon?: PlaceIcon | null;
  is_active?: boolean;
  created_at?: string;
};
export type Brand = {
  id: string;
  name: string;
  name_kana: string | null;
  brewery_id: string | null;
  carrying_shop_count?: number;
  external_url?: string | null;
  brewery_name?: string | null;
  prefecture?: string | null;
  sakenowa_rank?: number | null;
  sakenowa_score?: number | null;
  sakenowa_rank_year_month?: string | null;
  sakenowa_area_rank?: number | null;
  sakenowa_area_score?: number | null;
  sakenowa_area_id?: number | null;
  sakenowa_area_name?: string | null;
  breweries?: Brewery | null;
  is_active?: boolean;
  registration_status?: "pending" | "approved" | "rejected" | "merged";
  requested_brewery_name?: string | null;
  registered_at?: string | null;
  created_at?: string;
};

export type BrandReviewItem = Brand & {
  registration_status: "pending" | "approved";
  application_reason?: string | null;
};
export type Shop = {
  matched_brands?: import("./shop-api").MapBrand[] | null;
  id: string;
  name: string;
  name_kana: string;
  prefecture: string | null;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
  google_place_id?: string | null;
  official_website_url?: string | null;
  online_shop_url?: string | null;
  social_urls?: string[];
  instagram_profile?: InstagramProfile | null;
  icon?: PlaceIcon | null;
  source?: string | null;
  source_id?: string | null;
  source_url?: string | null;
  geocode_source?: "google" | null;
  geocode_precision?:
    | "ROOFTOP"
    | "RANGE_INTERPOLATED"
    | "GEOMETRIC_CENTER"
    | "APPROXIMATE"
    | "PLACE"
    | "USER_ADJUSTED"
    | null;
  geocoded_at?: string | null;
  seeking_brand_info?: boolean;
  is_active: boolean;
  created_at?: string;
};
export type ShopBrand = {
  id: string;
  shop_id: string;
  brand_id: string;
  created_by?: string | null;
  is_active: boolean;
  status: ShopBrandStatus;
  first_seen_at: string | null;
  last_seen_at: string | null;
  updated_at?: string;
  brands: Brand;
};
export type ShopBrandStatus = "available" | "unavailable" | "incorrect";

export type InstagramProfileStatus =
  "saved" | "no-image" | "rate-limited" | "unavailable";

export type PostShop = Pick<
  Shop,
  | "id"
  | "name"
  | "prefecture"
  | "city"
  | "is_active"
  | "official_website_url"
  | "online_shop_url"
  | "social_urls"
  | "seeking_brand_info"
>;
export type PostShopRelation = Pick<
  ShopBrand,
  | "id"
  | "shop_id"
  | "brand_id"
  | "is_active"
  | "status"
  | "first_seen_at"
  | "last_seen_at"
>;

export type ShopComment = {
  id: string;
  shop_id: string;
  user_id: string | null;
  comment: string;
  commented_on: string;
  is_deleted: boolean;
  posted_anonymously: boolean;
  is_visited?: boolean;
  is_private?: boolean;
  created_at?: string;
  users: {
    name: string;
    image_url?: string | null;
    avatar_mode?: string;
    custom_avatar?: string | null;
  } | null;
  shop_post_brands?: { brands: Brand | null }[];
  shops?: Pick<
    Shop,
    | "name"
    | "prefecture"
    | "city"
    | "is_active"
    | "social_urls"
    | "instagram_profile"
    | "icon"
  > | null;
};
export type ShopCommentThread = {
  comments: ShopComment[];
  total?: number;
  userId: string | null;
  admin: boolean;
  ready: boolean;
};
export type Bounds = {
  south: number;
  north: number;
  west: number;
  east: number;
};
export type EntityType = "shop" | "brand" | "brewery";
export type History = {
  id: string;
  entity_type: EntityType | "shop_brand";
  entity_id: string;
  action: string;
  before_data: Record<string, unknown> | null;
  after_data: Record<string, unknown> | null;
  created_at: string;
  reason: string | null;
  users: { name: string } | null;
};

export type HistoryGroup = History & {
  changed_by: string | null;
  last_id: string;
  last_created_at: string;
  group_count: number;
  group_operation: string;
  day_count: number;
};
