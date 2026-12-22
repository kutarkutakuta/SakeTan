import { supabase } from "@/lib/supabase/browser";
import { z } from "zod";
import { mapShopLimit } from "@/lib/shop-api";
import {
  shopInstagramProfileFields,
  withShopIcon,
} from "@/lib/shop-instagram-profile";
import type { Shop } from "@/lib/types";
const schema = z.object({
  visit_filter: z.enum(["visited", "unvisited"]).optional(),
  brand_id: z.uuid().optional(),
  prefecture: z.string().trim().min(1).max(20).optional(),
  city: z
    .string()
    .trim()
    .min(1)
    .max(50)
    .regex(/^[^%_*\\]+$/u)
    .optional(),
  south: z.coerce.number().min(-90).max(90).optional(),
  north: z.coerce.number().min(-90).max(90).optional(),
  west: z.coerce.number().min(-180).max(180).optional(),
  east: z.coerce.number().min(-180).max(180).optional(),
});
export async function GET(request: Request) {
  const parsed = schema.safeParse(
    Object.fromEntries(new URL(request.url).searchParams),
  );
  if (!parsed.success || (parsed.data.city && !parsed.data.prefecture))
    return Response.json({ error: "検索条件が不正です" }, { status: 400 });
  const db = await supabase();
  if (!db) return Response.json({ shops: [], total: 0 });
  const { prefecture, city, visit_filter, ...filters } = parsed.data;
  const params = Object.fromEntries(
    Object.entries(filters).map(([k, v]) => ["p_" + k, v]),
  );
  try {
    const { data, error, count } = await withShopIcon(
      `id,name,name_kana,prefecture,city,latitude,longitude,google_place_id,geocode_source,geocoded_at,is_active,seeking_brand_info,official_website_url,online_shop_url,social_urls,${shopInstagramProfileFields}`,
      (fields) => {
        const query = db
          .rpc(
            visit_filter ? "search_shops_by_footprint" : "search_shops",
            visit_filter ? { ...params, p_visit_filter: visit_filter } : params,
            { count: "exact" },
          )
          .select(fields);
        if (prefecture) query.eq("prefecture", prefecture);
        if (city?.endsWith("市")) query.like("city", `${city}%`);
        else if (city) query.eq("city", city);
        return query
          .order("name")
          .order("id")
          .limit(mapShopLimit)
          .abortSignal(request.signal);
      },
    );
    if (error) throw error;
    const shops = (data ?? []) as unknown as Shop[];
    return Response.json({ shops, total: count ?? shops.length });
  } catch {
    return Response.json(
      { error: "酒屋を検索できませんでした" },
      { status: 500 },
    );
  }
}
