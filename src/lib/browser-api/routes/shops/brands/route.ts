import { supabase } from "@/lib/supabase/browser";
import { invalidShopIdsResponse, shopIdsFromRequest } from "@/lib/shop-api";
import type { ShopBrandPreview } from "@/lib/shop-api";

export async function GET(request: Request) {
  const shopIds = shopIdsFromRequest(request);
  if (!shopIds) return invalidShopIdsResponse();

  const db = await supabase();
  if (!db) return Response.json({});
  const { data, error } = await db
    .rpc("shop_brand_previews", {
      p_shop_ids: shopIds,
      p_limit: 10,
    })
    .select(
      "shop_id,total,id:brand_id,name:brand_name,registration_status,sakenowa_rank,sakenowa_area_rank,sakenowa_area_name",
    )
    .abortSignal(request.signal);
  if (error)
    return Response.json(
      { error: "取扱銘柄を取得できませんでした" },
      { status: 500 },
    );

  const result = Object.fromEntries(
    shopIds.map((id) => [id, { brands: [], total: 0 }]),
  ) as Record<string, ShopBrandPreview>;
  for (const { shop_id, total, ...brand } of data ?? []) {
    const preview = result[shop_id];
    if (!preview) continue;
    preview.total = Number(total);
    preview.brands.push(brand);
  }
  return Response.json(result);
}
