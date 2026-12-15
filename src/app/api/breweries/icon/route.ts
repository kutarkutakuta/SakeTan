import { z } from "zod";
import { trustedRequestOrigin } from "@/lib/request-origin";
import { authorization, supabase } from "@/lib/supabase/server";

export async function POST(request: Request) {
  if (!trustedRequestOrigin(request) || !(await authorization()).admin)
    return Response.json({ error: "管理者権限が必要です" }, { status: 403 });

  const body = z
    .object({
      id: z.uuid(),
      imageUrl: z.string().trim().min(1).max(2048).nullable(),
    })
    .safeParse(await request.json().catch(() => null));
  if (!body.success)
    return Response.json(
      { error: "酒蔵アイコンの設定が不正です" },
      { status: 400 },
    );

  const { id, imageUrl } = body.data;
  let normalizedUrl = null;
  if (imageUrl !== null) {
    const url = URL.canParse(imageUrl) ? new URL(imageUrl) : null;
    if (
      !url ||
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.href.length > 2048
    )
      return Response.json(
        { error: "HTTPSの画像URLを指定してください" },
        { status: 400 },
      );
    normalizedUrl = url.href;
  }

  const db = await supabase();
  const result = await db?.rpc("save_brewery_icon", {
    p_id: id,
    p_image_url: normalizedUrl,
  });
  if (result?.error || result?.data !== true)
    return Response.json(
      { error: "酒蔵アイコンの設定を保存できませんでした" },
      { status: 500 },
    );
  return Response.json({ id, imageUrl: normalizedUrl });
}
