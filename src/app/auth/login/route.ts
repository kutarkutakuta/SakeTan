import { supabase } from "@/lib/supabase/server";
import { loginHref, safeNext } from "@/lib/utils";
import { trustedRequestOrigin } from "@/lib/request-origin";
import {
  anonymousTransferCookie,
  anonymousTransferCookieOptions,
} from "@/lib/auth-transfer";
import { NextResponse } from "next/server";

export async function POST(request: Request) {
  if (!trustedRequestOrigin(request))
    return new Response("Forbidden", { status: 403 });
  const form = await request.formData().catch(() => null);
  const provider = form?.get("provider");
  if (provider !== "google" && provider !== "x" && provider !== "facebook")
    return new Response("Invalid provider", { status: 400 });
  const next = safeNext(form?.get("next"));
  const origin =
    process.env.NEXT_PUBLIC_SITE_URL || new URL(request.url).origin;
  const loginError = (message: string) =>
    NextResponse.redirect(new URL(loginHref(next, message), origin), 303);
  const db = await supabase();
  if (!db) return loginError("ログインにはSupabaseの接続設定が必要です。");
  const {
    data: { user },
  } = await db.auth.getUser();
  const anonymous = Boolean(user?.is_anonymous);
  let transferToken: string | null = null;
  if (anonymous) {
    const { data, error } = await db.rpc("begin_anonymous_account_transfer");
    if (error || !data)
      return loginError(
        "匿名の操作履歴を引き継ぐ準備ができませんでした。もう一度お試しください。",
      );
    transferToken = String(data);
  }
  const credentials = {
    provider,
    options: {
      redirectTo:
        origin +
        "/auth/callback?" +
        new URLSearchParams({
          next,
          ...(user && !anonymous ? { linking: "1" } : {}),
        }).toString(),
    },
  } as const;
  const { data, error } =
    user && !anonymous
      ? await db.auth.linkIdentity(credentials)
      : await db.auth.signInWithOAuth(credentials);
  if (error || !data.url)
    return loginError(
      user && !anonymous
        ? "このログイン方法を連携できませんでした。別のアカウントで使用されていないか確認してください。"
        : "ログインを開始できませんでした。",
    );
  const response = NextResponse.redirect(data.url, 303);
  if (transferToken)
    response.cookies.set(
      anonymousTransferCookie,
      transferToken,
      anonymousTransferCookieOptions(),
    );
  return response;
}
