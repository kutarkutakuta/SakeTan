import { supabase } from "@/lib/supabase/browser";
import { actionSchema, masterSchemas } from "@/lib/validation";
export async function POST(request: Request) {
  return handleAction(await supabase(), await request.json().catch(() => null));
}

export async function handleAction(
  db: Awaited<ReturnType<typeof supabase>>,
  body: unknown,
) {
  if (!db)
    return Response.json(
      { error: "Supabaseの接続設定が必要です" },
      { status: 503 },
    );
  const parsed = actionSchema.safeParse(body);
  if (!parsed.success)
    return Response.json(
      { error: parsed.error.issues[0]?.message ?? "入力内容をご確認ください" },
      { status: 400 },
    );
  const p = parsed.data;
  let {
    data: { user },
    error: authError,
  } = await db.auth.getUser();
  if (authError && authError.name !== "AuthSessionMissingError")
    return Response.json(
      {
        error:
          "ログイン状態を確認できませんでした。時間をおいて再度お試しください。",
      },
      { status: 503 },
    );
  const guestAllowed =
    p.kind === "interest" ||
    p.kind === "shop_mark" ||
    p.kind === "post" ||
    p.kind === "shop_brand_status" ||
    p.kind === "shop_comment" ||
    p.kind === "shop_post" ||
    p.kind === "brand_application";
  if (!user && guestAllowed) {
    const anonymous = await db.auth.signInAnonymously();
    if (anonymous.error || !anonymous.data.user)
      return Response.json(
        {
          error:
            "匿名での操作を開始できませんでした。Supabaseで匿名サインインを有効にしてください。",
        },
        { status: 503 },
      );
    user = anonymous.data.user;
    if (typeof window !== "undefined")
      window.dispatchEvent(new Event("saketan:profile-changed"));
  }
  if (!user)
    return Response.json(
      { error: "ログインしてからお試しください" },
      { status: 401 },
    );
  let result;
  if (p.kind === "interest") {
    result = await db.rpc("set_my_interest", {
      p_type: p.type,
      p_id: p.id,
      p_checked: p.checked,
    });
  } else if (p.kind === "shop_mark") {
    result = await db.rpc("set_my_shop_mark", {
      p_shop_id: p.shop_id,
      p_brand_id: p.brand_id,
      p_checked: p.checked,
      p_add_listing: p.add_listing,
    });
  } else if (p.kind === "shop_post") {
    const args = {
      p_id: p.id,
      p_is_visited: p.is_visited,
      ...(p.is_private ? { p_is_private: true } : {}),
      p_shop_id: p.shop_id,
      p_brand_ids: p.brand_ids,
      p_comment: p.comment,
    };
    result = await db.rpc("record_shop_post_with_progress", args);
    // Keep older databases usable during deployment. Never retry a failed write.
    if (!p.is_private && result.error?.code === "PGRST202")
      result = await db.rpc("record_shop_post", args);
  } else if (p.kind === "shop_post_edit") {
    result = await db.rpc("edit_my_shop_post", {
      p_id: p.id,
      p_comment: p.comment,
      p_is_visited: p.is_visited,
      p_is_private: p.is_private,
      p_was_private: p.was_private,
    });
  } else if (p.kind === "post")
    result = await db.rpc("post_sighting", {
      p_shop_id: p.shop_id,
      p_brand_id: p.brand_id,
      p_observed_at: p.observed_at,
      p_comment: p.comment,
    });
  else if (p.kind === "sighting")
    result = await db.rpc("edit_sighting", {
      p_id: p.id,
      p_observed_at: p.observed_at,
      p_comment: p.comment,
      p_delete: p.is_deleted,
    });
  else if (p.kind === "shop_brand_status")
    result = await db.rpc("set_shop_brand_status", {
      p_shop_id: p.shop_id,
      p_brand_id: p.brand_id,
      p_status: p.status,
      p_reason: p.reason,
    });
  else if (p.kind === "admin_remove_shop_brand")
    result = await db.rpc("admin_remove_shop_brand", {
      p_shop_id: p.shop_id,
      p_brand_id: p.brand_id,
    });
  else if (p.kind === "shop_brand_copy")
    result = await db.rpc("copy_shop_brands", {
      p_source_shop_id: p.source_shop_id,
      p_target_shop_ids: p.target_shop_ids,
    });
  else if (p.kind === "shop_brand_info")
    result = await db.rpc("save_master", {
      p_type: "shop",
      p_id: p.shop_id,
      p_data: { seeking_brand_info: p.seeking_brand_info },
      p_reason: null,
    });
  else if (p.kind === "brand_application")
    result = await db.rpc("submit_brand_application_v2", {
      p_name: p.name,
      p_name_kana: p.name_kana,
      p_brewery_id: p.brewery_id,
      p_brewery_name: p.brewery_name,
      p_reason: p.reason,
      p_shop_id: p.shop_id,
    });
  else if (p.kind === "brand_application_approve")
    result = await db.rpc("save_and_approve_brand_application", {
      p_brand_id: p.brand_id,
      p_data: p.data,
      p_reason: p.reason,
    });
  else if (p.kind === "brand_application_review")
    result = await db.rpc("review_brand_application", {
      p_brand_id: p.brand_id,
      p_action: p.action,
      p_target_brand_id: p.target_brand_id,
      p_brewery_id: p.brewery_id,
      p_brewery_name: p.brewery_name,
      p_brewery_name_kana: p.brewery_name_kana,
      p_brewery_prefecture: p.brewery_prefecture,
      p_brewery_website_url: p.brewery_website_url,
    });
  else if (p.kind === "shop_comment")
    result = await db.rpc("post_shop_comment", {
      p_shop_id: p.shop_id,
      p_comment: p.comment,
    });
  else if (p.kind === "shop_comment_edit")
    result = await db.rpc("edit_shop_comment", {
      p_id: p.id,
      p_comment: p.comment,
      p_delete: p.is_deleted,
    });
  else if (p.kind === "shop_comment_date")
    result = await db.rpc("edit_shop_comment_date", {
      p_id: p.id,
      p_commented_on: p.commented_on,
    });
  else if (p.kind === "restore")
    result = await db.rpc("restore_history", { p_history_id: p.id });
  else if (p.kind === "restore_entity")
    result = await db.rpc("restore_entity_history", {
      p_entity_type: p.type,
      p_entity_id: p.entity_id,
      p_history_id: p.id,
    });
  else if (p.kind === "restore_master_kana")
    result = await db.rpc("restore_master_kana", { p_history_id: p.id });
  else if (p.kind === "avatar")
    result = await db.rpc("save_my_avatar", {
      p_mode: p.mode,
      p_image: p.image,
    });
  else if (p.kind === "profile")
    result = await db.rpc("update_display_name", { p_name: p.name });
  else if (p.kind === "master_kana")
    result = await db.rpc("update_master_kana", {
      p_type: p.type,
      p_id: p.id,
      p_name_kana: p.name_kana,
      p_reason: p.reason,
    });
  else {
    const valid = masterSchemas[p.type].safeParse(p.data);
    if (!valid.success)
      return Response.json(
        { error: valid.error.issues[0]?.message ?? "入力内容をご確認ください" },
        { status: 400 },
      );
    const iconChange =
      p.breweryIconUrl !== undefined || p.shopIconUrl !== undefined;
    if (p.shopSharing) {
      if (p.type !== "shop" || p.breweryIconUrl !== undefined)
        return Response.json(
          { error: "共有を設定する酒屋を指定してください" },
          { status: 400 },
        );
      result = await db.rpc("admin_save_shop_with_sharing", {
        p_id: p.id,
        p_data: valid.data,
        p_reason: p.reason,
        p_source_id: p.shopSharing.sourceId,
        p_shared: p.shopSharing.shared,
        p_keep: p.shopSharing.keep,
        p_revision: p.shopSharing.revision,
        p_change_icon: p.shopIconUrl !== undefined,
        p_image_url: p.shopIconUrl ?? null,
      });
    } else if (iconChange) {
      if (
        (p.breweryIconUrl !== undefined && p.type !== "brewery") ||
        (p.shopIconUrl !== undefined && p.type !== "shop")
      )
        return Response.json(
          { error: "アイコンを設定する酒屋または酒蔵を指定してください" },
          { status: 400 },
        );
      const isShop = p.type === "shop";
      result = await db.rpc(
        isShop ? "save_shop_with_icon" : "save_brewery_with_icon",
        {
          p_id: p.id,
          p_data: valid.data,
          p_reason: p.reason,
          p_image_url: isShop ? p.shopIconUrl : p.breweryIconUrl,
        },
      );
    } else {
      result = await db.rpc("save_master", {
        p_type: p.type,
        p_id: p.id,
        p_data: valid.data,
        p_reason: p.reason,
      });
    }
  }
  if (result.error) {
    const code = result.error.code;
    if (code === "PGRST202" && p.kind === "interest")
      return Response.json(
        { error: "「気になる」はまだ利用できません。" },
        { status: 503 },
      );
    if (
      code === "PGRST202" &&
      (p.kind === "shop_mark" ||
        p.kind === "shop_post_edit" ||
        (p.kind === "shop_post" && p.is_private))
    )
      return Response.json(
        { error: "この設定はまだ利用できません。記帳は保存されていません。" },
        { status: 503 },
      );
    if (
      (p.kind === "shop_comment" || p.kind === "shop_post") &&
      code === "PT429"
    )
      return Response.json(
        { error: result.error.message },
        { status: 429, headers: { "Retry-After": result.error.details } },
      );
    return Response.json(
      {
        error:
          code === "42501"
            ? "この操作を行う権限がありません"
            : code === "23505"
              ? p.kind === "master" && p.type === "shop"
                ? "この店舗はすでに登録されています"
                : "同じ情報が登録されています"
              : code === "23503"
                ? "関連する登録情報を確認してください"
                : code === "P0001"
                  ? result.error.message
                  : "保存できませんでした。入力内容を確認して再度お試しください。",
      },
      { status: code === "42501" ? 403 : 400 },
    );
  }
  if (
    typeof window !== "undefined" &&
    (p.kind === "shop_post" ||
      p.kind === "shop_post_edit" ||
      p.kind === "shop_comment" ||
      p.kind === "shop_comment_edit" ||
      p.kind === "shop_comment_date")
  )
    window.dispatchEvent(new Event("saketan:ledger-changed"));
  if (p.kind === "shop_post" && typeof result.data === "object")
    return Response.json(result.data);
  return Response.json({ id: result.data });
}
