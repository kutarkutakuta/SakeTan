import { prefectures } from "@/lib/brand-index";
import { collectPaged } from "@/lib/paged-query";
import { withBreweryProfile } from "@/lib/shop-instagram-profile";
import { supabase } from "@/lib/supabase/browser";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const prefecture = params.get("prefecture");
  const directory = params.get("directory") === "1";
  if (prefecture !== null && !prefectures.some((value) => value === prefecture))
    return Response.json(
      { error: "都道府県を確認してください" },
      { status: 400 },
    );
  const db = await supabase();
  if (!db) return Response.json({ brands: [], cities: [] });

  try {
    if (prefecture) {
      const rows = await collectPaged<{ city: string | null }>(
        async (from, to) => {
          let query = db
            .from("shops")
            .select("city")
            .eq("prefecture", prefecture)
            .eq("is_active", true)
            .not("city", "is", null);
          if (!directory) {
            query = query
              .not("latitude", "is", null)
              .not("longitude", "is", null)
              .not("name_kana", "is", null)
              .neq("name_kana", "");
          }
          const { data, error } = await query
            .order("id")
            .range(from, to)
            .abortSignal(request.signal);
          if (error) throw error;
          return data ?? [];
        },
      );
      const cities = new Set<string>();
      for (const { city } of rows) {
        const name = city?.trim();
        if (!name) continue;
        cities.add(name);
        const parent = name.match(/^(.+?市).+区$/u)?.[1];
        if (parent) cities.add(parent);
      }
      return Response.json({
        cities: [...cities].sort((a, b) => a.localeCompare(b, "ja")),
      });
    }
    const { data, error } = await withBreweryProfile((fields) =>
      db
        .from("brands")
        .select(`id,name,name_kana,sakenowa_rank,breweries(${fields})`)
        .eq("is_active", true)
        .eq("registration_status", "approved")
        .not("sakenowa_rank", "is", null)
        .order("sakenowa_rank")
        .order("id")
        .limit(24)
        .abortSignal(request.signal),
    );
    if (error) throw error;
    return Response.json({ brands: data ?? [] });
  } catch {
    return Response.json(
      { error: "候補を読み込めませんでした" },
      { status: 500 },
    );
  }
}
