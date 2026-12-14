import { getCloudflareContext } from "@opennextjs/cloudflare";
import { z } from "zod";
import { instagramUsername } from "@/lib/instagram-brand-review";
import {
  cachedInstagramPosts,
  decodeInstagramCursor,
  encodeInstagramCursor,
  type InstagramPostsKV,
} from "@/lib/instagram-post-cache";
import {
  InstagramFeedError,
  loadRecentInstagramPosts,
} from "@/lib/instagram-recent-posts";
import { trustedRequestOrigin } from "@/lib/request-origin";
import { authorization, supabase } from "@/lib/supabase/server";
import { socialUrls } from "@/lib/social-links";
import { actionSchema } from "@/lib/validation";

const headers = { "Cache-Control": "private, no-store" };

function failure(error: string, status: number) {
  return Response.json({ error }, { status, headers });
}

function postsCache() {
  // next dev runs without a Workers runtime.
  if (process.env.NODE_ENV === "development") return undefined;
  const env = getCloudflareContext().env as {
    INSTAGRAM_POSTS?: InstagramPostsKV;
  };
  if (!env.INSTAGRAM_POSTS)
    throw new InstagramFeedError(
      "Instagramの投稿キャッシュ設定が必要です",
      503,
    );
  return env.INSTAGRAM_POSTS;
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const shopId = z.uuid().safeParse(params.get("shop_id"));
  if (!shopId.success) return failure("酒屋IDが不正です", 400);
  const cursor = params.get("after");
  if (cursor !== null && (cursor.length === 0 || cursor.length > 2775))
    return failure("投稿の続きの指定が不正です", 400);

  const accountId = process.env.INSTAGRAM_BUSINESS_ACCOUNT_ID;
  const accessToken = process.env.INSTAGRAM_BUSINESS_ACCESS_TOKEN;
  if (!accountId || !/^\d+$/.test(accountId) || !accessToken)
    return failure("Instagram APIの接続設定が必要です", 503);

  const db = await supabase();
  if (!db) return failure("接続設定が必要です", 503);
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

  const scope = accountId + ":" + username;
  const after =
    cursor === null
      ? undefined
      : decodeInstagramCursor(scope, cursor, accessToken);
  if (after === null)
    return failure("投稿の続きの指定が不正です。開き直してください", 400);

  try {
    const kv = postsCache();
    const load = () =>
      loadRecentInstagramPosts(
        username,
        { accountId, accessToken },
        { signal: AbortSignal.timeout(20000), after },
      );
    const [page, access] = await Promise.all([
      kv ? cachedInstagramPosts(kv, scope, after, load) : load(),
      authorization(),
    ]);
    return Response.json(
      {
        posts: page.posts,
        nextCursor: page.nextCursor
          ? encodeInstagramCursor(scope, page.nextCursor, accessToken)
          : null,
        canManage: access.admin,
      },
      { headers },
    );
  } catch (error) {
    if (error instanceof InstagramFeedError)
      return failure(error.message, error.status);
    return failure("Instagramの投稿を取得できませんでした", 502);
  }
}

export async function POST(request: Request) {
  if (!trustedRequestOrigin(request))
    return failure("送信元を確認できませんでした", 403);

  const db = await supabase();
  if (!db) return failure("接続設定が必要です", 503);
  const { user, anonymous, admin } = await authorization();
  if (!user || anonymous)
    return failure("ログインしてから利用してください", 401);
  if (!admin)
    return failure("Instagram照合からの登録・申請は管理者のみ行えます", 403);

  const parsed = actionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return failure(
      parsed.error.issues[0]?.message ?? "入力内容をご確認ください",
      400,
    );
  const action = parsed.data;
  let result;
  if (action.kind === "shop_brand_status" && action.status === "available") {
    result = await db.rpc("set_shop_brand_status", {
      p_shop_id: action.shop_id,
      p_brand_id: action.brand_id,
      p_status: action.status,
      p_reason: action.reason,
    });
  } else if (action.kind === "brand_application") {
    result = await db.rpc("submit_brand_application_v2", {
      p_name: action.name,
      p_name_kana: action.name_kana,
      p_brewery_id: action.brewery_id,
      p_brewery_name: action.brewery_name,
      p_reason: action.reason,
      p_shop_id: action.shop_id,
    });
  } else {
    return failure("Instagram照合で利用できる操作を指定してください", 400);
  }
  if (result.error) {
    if (result.error.code === "42501")
      return failure("この操作を行う権限がありません", 403);
    if (result.error.code === "P0001")
      return failure(result.error.message, 400);
    return failure(
      "保存できませんでした。入力内容を確認して再度お試しください。",
      400,
    );
  }
  return Response.json({ id: result.data }, { headers });
}
