import { supabase } from "@/lib/supabase/browser";
import {
  invalidShopIdsResponse,
  shopIdsFromRequest,
  type ShopCardDetails,
} from "@/lib/shop-api";
import {
  shopInstagramProfileFields,
  withShopIcon,
} from "@/lib/shop-instagram-profile";

export async function GET(request: Request) {
  const ids = shopIdsFromRequest(request);
  if (!ids) return invalidShopIdsResponse();
  const db = await supabase();
  if (!db) return Response.json({});
  const { data, error } = await withShopIcon(
    `id,google_place_id,official_website_url,online_shop_url,social_urls,${shopInstagramProfileFields}`,
    (fields) =>
      db
        .from("shops")
        .select(fields)
        .eq("is_active", true)
        .in("id", ids)
        .abortSignal(request.signal),
  );
  if (error)
    return Response.json(
      { error: "酒屋のリンクと画像を取得できませんでした" },
      { status: 500 },
    );
  const rows: ShopCardDetails[] = data ?? [];
  return Response.json(Object.fromEntries(rows.map((row) => [row.id, row])));
}
