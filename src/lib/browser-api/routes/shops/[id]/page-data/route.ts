import {
  shopInstagramProfileFields,
  withBreweryProfile,
  withShopIcon,
} from "@/lib/shop-instagram-profile";
import { z } from "zod";
import { supabase } from "@/lib/supabase/browser";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const id = z.uuid().safeParse((await params).id);
  if (!id.success)
    return Response.json({ error: "酒屋IDが不正です" }, { status: 400 });
  const db = await supabase();
  if (!db)
    return Response.json(
      { error: "酒屋を表示するには接続設定が必要です。" },
      { status: 503 },
    );

  const [shopResult, relationsResult, commentResult] = await Promise.all([
    withShopIcon(
      `id,name,name_kana,prefecture,city,latitude,longitude,google_place_id,official_website_url,online_shop_url,social_urls,is_active,seeking_brand_info,${shopInstagramProfileFields}`,
      (fields) =>
        db.from("shops").select(fields).eq("id", id.data).maybeSingle(),
    ),
    withBreweryProfile((fields) =>
      db
        .from("shop_brands")
        .select(
          `id,shop_id,brand_id,is_active,status,first_seen_at,last_seen_at,updated_at,brands(id,name,name_kana,is_active,registration_status,requested_brewery_name,registered_at,sakenowa_rank,sakenowa_area_rank,sakenowa_area_name,carrying_shop_count,breweries(${fields}))`,
        )
        .eq("shop_id", id.data)
        .neq("status", "removed"),
    ),
    db
      .from("shop_comments")
      .select("comment,commented_on", { count: "exact" })
      .eq("shop_id", id.data)
      .eq("is_deleted", false)
      .order("commented_on", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(1),
  ]);
  if (shopResult.error || relationsResult.error || commentResult.error)
    return Response.json(
      { error: "酒屋情報を読み込めませんでした" },
      { status: 500 },
    );
  if (!shopResult.data)
    return Response.json({ error: "酒屋が見つかりません" }, { status: 404 });

  const relations = (relationsResult.data ?? []).filter(
    (relation: { brands: unknown }) => {
      const brand = relation.brands as {
        registration_status?: string;
        breweries?: { id: string; is_active?: boolean } | null;
      } | null;
      return (
        brand?.registration_status === "pending" ||
        Boolean(brand?.breweries?.is_active)
      );
    },
  );

  return Response.json(
    {
      shop: shopResult.data,
      relations,
      commentCount: commentResult.count ?? 0,
      latestComment: commentResult.data?.[0] ?? null,
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
