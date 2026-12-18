import type { SupabaseClient } from "@supabase/supabase-js";
import { loadRankingTieCounts } from "./brand-shops";
import { collectPaged } from "./paged-query";
import { compareShopBrands } from "./shop-brand-order";
import type { Brand } from "./types";

export type BreweryBrand = Pick<
  Brand,
  | "id"
  | "name"
  | "name_kana"
  | "registration_status"
  | "sakenowa_rank"
  | "sakenowa_area_rank"
  | "sakenowa_area_name"
  | "carrying_shop_count"
> & { brewery_id: string };

export async function loadBreweryBrands(
  db: SupabaseClient,
  breweryIds: string[],
  signal: AbortSignal,
  { includeShopCounts = false } = {},
): Promise<Record<string, BreweryBrand[]>> {
  const ids = [...new Set(breweryIds)];
  const brandsByBrewery = Object.fromEntries(
    ids.map((id) => [id, [] as BreweryBrand[]]),
  );
  if (!ids.length) return brandsByBrewery;
  const rows = await collectPaged<BreweryBrand>(async (from, to) => {
    if (signal.aborted)
      throw new DOMException("酒蔵の銘柄の取得を中止しました", "AbortError");
    const { data, error } = await db
      .from("brands")
      .select(
        "id,name,name_kana,brewery_id,registration_status,sakenowa_rank,sakenowa_area_rank,sakenowa_area_name",
      )
      .in("brewery_id", ids)
      .eq("is_active", true)
      .in("registration_status", ["pending", "approved"])
      .order("name_kana")
      .order("id")
      .range(from, to)
      .abortSignal(signal);
    if (signal.aborted)
      throw new DOMException("酒蔵の銘柄の取得を中止しました", "AbortError");
    if (error)
      throw new Error("酒蔵の銘柄を取得できませんでした", { cause: error });
    return (data ?? []) as BreweryBrand[];
  });
  for (const brand of rows) brandsByBrewery[brand.brewery_id]?.push(brand);
  const brandLists = Object.values(brandsByBrewery);
  const shopCounts = await loadRankingTieCounts(db, brandLists, signal, {
    includeUnranked: true,
    includeAll: includeShopCounts,
  });
  for (const brands of brandLists) {
    if (includeShopCounts) {
      for (const brand of brands)
        brand.carrying_shop_count = shopCounts[brand.id] ?? 0;
    }
    brands.sort((a, b) => compareShopBrands(a, b, shopCounts));
  }
  return brandsByBrewery;
}
