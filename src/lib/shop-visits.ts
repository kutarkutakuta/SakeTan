import type { Brand } from "@/lib/types";
import { supabase } from "@/lib/supabase/browser";

export type VisitFilter = "all" | "unvisited" | "visited";

export const publicLedgerThreshold = 10;

export function publicLedgerQuery(excludeAdmin = true) {
  return {
    p_query: "",
    p_prefecture: null as string | null,
    p_city: null as string | null,
    p_has_footprint: false,
    p_has_brands: false,
    p_exclude_admin_messages: excludeAdmin,
  };
}

export const shopPostFields =
  "id,shop_id,user_id,comment,commented_on,is_deleted,posted_anonymously,is_visited,created_at,users(name,image_url,avatar_mode,custom_avatar),shop_post_brands(brands(id,name,name_kana,brewery_id,is_active,registration_status,sakenowa_rank,sakenowa_area_rank,sakenowa_area_name,breweries(id,name,name_kana,prefecture,social_urls,is_active,instagram_profile:brewery_instagram_profiles(username,image_url))))";

export type ShopVisit = {
  id: string;
  shop_id: string;
  shop_name: string;
  prefecture: string | null;
  city: string | null;
  shop_active: boolean;
  visited_on: string;
  memo: string | null;
  comment?: string | null;
  brands: {
    id: string;
    name: string;
    is_active: boolean;
    sakenowa_rank?: number | null;
    sakenowa_area_rank?: number | null;
  }[];
};

export type ShopVisitPage = {
  visit_count: number;
  shop_count: number;
  prefecture_count: number;
  brand_count: number;
  visits: ShopVisit[];
  prefectures: { prefecture: string; count: number }[];
  recorded_brands: RecordedBrand[];
};

export type RecordedBrand = Brand & {
  encounters: {
    shop_id: string;
    shop_name: string;
    shop_active?: boolean;
    visited_on: string;
    created_at?: string;
  }[];
};

export async function loadVisitedShopIds(signal: AbortSignal) {
  const db = await supabase();
  if (!db) return null;
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) return null;
  const ids = new Set<string>();
  const limit = 1000;
  for (let offset = 0; ; offset += limit) {
    const { data, error } = await db
      .rpc("my_footprint_shop_ids")
      .range(offset, offset + limit - 1)
      .abortSignal(signal);
    signal.throwIfAborted();
    if (error) throw new Error("訪問済みの酒屋を取得できませんでした");
    for (const row of data ?? []) ids.add(row.shop_id);
    if ((data?.length ?? 0) < limit) return ids;
  }
}

export function recentlyConfirmed(date: string | null, today: string) {
  if (!date) return false;
  const days = (Date.parse(today) - Date.parse(date)) / 86400000;
  return days >= 0 && days < 30;
}
