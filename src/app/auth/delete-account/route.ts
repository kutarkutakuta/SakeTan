import { trustedRequestOrigin } from "@/lib/request-origin";
import { supabase } from "@/lib/supabase/server";
import { z } from "zod";

const confirmation = z.strictObject({
  confirm: z.literal(true),
  keepComments: z.boolean(),
});

function failure(error: string, status: number) {
  return Response.json({ error }, { status });
}

export async function POST(request: Request) {
  if (!trustedRequestOrigin(request))
    return failure("送信元を確認できませんでした", 403);

  const parsed = confirmation.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return failure("アカウントの削除を確認してください", 400);

  const db = await supabase();
  if (!db) return failure("アカウント削除の接続設定が必要です", 503);

  const {
    data: { user },
    error: sessionError,
  } = await db.auth.getUser();
  if (sessionError || !user || user.is_anonymous)
    return failure("ログインしてからお試しください", 401);

  const { error } = await db.rpc("delete_own_account", {
    p_keep_comments: parsed.data.keepComments,
  });
  if (error)
    return failure(
      "アカウントを削除できませんでした。時間をおいてもう一度お試しください。",
      500,
    );

  await db.auth.signOut({ scope: "local" });
  return Response.json({ deleted: true });
}
