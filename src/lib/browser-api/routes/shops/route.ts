import { supabase } from "@/lib/supabase/browser";
import { z } from "zod";
import { mapShopLimit } from "@/lib/shop-api";
const schema = z.object({
  interest: z.enum(["shop", "brand"]).optional(),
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
  const { prefecture, city, interest, visit_filter, ...filters } = parsed.data;
  const params = Object.fromEntries(
    Object.entries(filters).map(([k, v]) => ["p_" + k, v]),
  );
  try {
    if (
      (interest || visit_filter) &&
      !(await db.auth.getSession()).data.session
    )
      return Response.json({ shops: [], total: 0 });
    // Load links and icons separately for the cards actually shown in the list.
    const query = db
      .rpc(
        interest
          ? "search_my_interests"
          : visit_filter
            ? "search_shops_by_footprint"
            : "search_shops",
        {
          ...params,
          ...(visit_filter && { p_visit_filter: visit_filter }),
          ...(interest && { p_interest: interest }),
        },
        { count: "exact" },
      )
      .select(
        "id,name,name_kana,prefecture,city,latitude,longitude,is_active,seeking_brand_info" +
          (interest ? ",matched_brands" : ""),
      );
    if (prefecture) query.eq("prefecture", prefecture);
    if (city?.endsWith("市")) query.like("city", `${city}%`);
    else if (city) query.eq("city", city);
    const { data, error, count } = await query
      .order("name")
      .order("id")
      .limit(mapShopLimit)
      .abortSignal(request.signal);
    if (error) throw error;
    const shops = data ?? [];
    return Response.json({ shops, total: count ?? shops.length });
  } catch {
    return Response.json(
      { error: "酒屋を検索できませんでした" },
      { status: 500 },
    );
  }
}
