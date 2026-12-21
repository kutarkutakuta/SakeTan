import { supabase } from "@/lib/supabase/browser";
import { invalidShopIdsResponse, shopIdsFromRequest } from "@/lib/shop-api";

type ShopCommentCountRow = {
  shop_id: string;
  comment_count: number | string;
};

export async function GET(request: Request) {
  const shopIds = shopIdsFromRequest(request);
  if (!shopIds) return invalidShopIdsResponse();

  const db = await supabase();
  if (!db) return Response.json({});
  const { data, error } = await db
    .rpc("latest_shop_comments", { p_shop_ids: shopIds })
    .select("shop_id,comment_count");
  if (error)
    return Response.json(
      { error: "コメント件数を取得できませんでした" },
      { status: 500 },
    );

  const result = Object.fromEntries(shopIds.map((id) => [id, 0]));
  for (const row of (data ?? []) as ShopCommentCountRow[]) {
    result[row.shop_id] = Number(row.comment_count);
  }
  return Response.json(result);
}
