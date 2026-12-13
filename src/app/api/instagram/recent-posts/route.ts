import { z } from "zod";
import { instagramUsername } from "@/lib/instagram-brand-review";
import {
  InstagramFeedError,
  instagramCursor,
  loadRecentInstagramPosts,
} from "@/lib/instagram-recent-posts";
import { supabase } from "@/lib/supabase/server";
import { socialUrls } from "@/lib/social-links";

const headers = { "Cache-Control": "private, no-store" };

function failure(error: string, status: number) {
  return Response.json({ error }, { status, headers });
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const shopId = z.uuid().safeParse(params.get("shop_id"));
  if (!shopId.success) return failure("酒屋IDが不正です", 400);
  const cursor = instagramCursor
    .optional()
    .safeParse(params.get("after") ?? undefined);
  if (!cursor.success) return failure("投稿の続きの指定が不正です", 400);
  const db = await supabase();
  if (!db) return failure("接続設定が必要です", 503);
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user || user.is_anonymous)
    return failure("ログインしてから利用してください", 401);

  const accountId = process.env.INSTAGRAM_BUSINESS_ACCOUNT_ID;
  const accessToken = process.env.INSTAGRAM_BUSINESS_ACCESS_TOKEN;
  if (!accountId || !/^\d+$/.test(accountId) || !accessToken)
    return failure("Instagram APIの接続設定が必要です", 503);

  const { data: shop, error } = await db
    .from("shops")
    .select("social_urls")
    .eq("id", shopId.data)
    .eq("is_active", true)
    .maybeSingle();
  if (error) return failure("店舗情報を取得できませんでした", 500);
  if (!shop) return failure("酒屋が見つかりません", 404);

  const username = socialUrls(shop.social_urls)
    .map(instagramUsername)
    .find(Boolean);
  if (!username)
    return failure("店舗にInstagramのプロフィールURLを登録してください", 422);

  try {
    const page = await loadRecentInstagramPosts(
      username,
      { accountId, accessToken },
      {
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(20000)]),
        after: cursor.data,
      },
    );
    return Response.json(page, { headers });
  } catch (error) {
    if (error instanceof InstagramFeedError)
      return failure(error.message, error.status);
    return failure("Instagramの投稿を取得できませんでした", 502);
  }
}
