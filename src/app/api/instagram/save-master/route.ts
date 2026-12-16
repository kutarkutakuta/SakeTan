import { createClient } from "@supabase/supabase-js";
import { handleAction } from "@/lib/browser-api/routes/action/route";
import { instagramUsername } from "@/lib/instagram-brand-review";
import { loadInstagramProfile } from "@/lib/instagram-profile-lookup";
import { trustedRequestOrigin } from "@/lib/request-origin";
import { socialUrls } from "@/lib/social-links";
import { supabase } from "@/lib/supabase/server";
import { actionSchema } from "@/lib/validation";
import type { InstagramProfileStatus } from "@/lib/types";

export async function POST(request: Request) {
  if (!trustedRequestOrigin(request))
    return Response.json(
      { error: "送信元を確認できませんでした" },
      { status: 403 },
    );

  const body = await request.json().catch(() => null);
  const action = actionSchema.safeParse(body).data;
  if (action?.kind !== "master" || action.type === "brand")
    return Response.json(
      { error: "酒屋または酒蔵を指定してください" },
      { status: 400 },
    );

  const username = socialUrls(action.data.social_urls)
    .map(instagramUsername)
    .find(Boolean);
  const entityType = action.type;
  const table = entityType === "shop" ? "shops" : "breweries";
  const profileTable =
    entityType === "shop"
      ? "shop_instagram_profiles"
      : "brewery_instagram_profiles";
  const response = await handleAction(await supabase(), body);
  if (!response.ok || !username) return response;
  const { id } = (await response.json()) as { id: string };
  let instagramProfileStatus: InstagramProfileStatus | undefined;
  try {
    instagramProfileStatus = await refreshInstagram(username);
  } catch (error) {
    const code =
      error && typeof error === "object" && "code" in error
        ? error.code
        : undefined;
    console.warn("Instagram profile refresh failed after saving", {
      type: entityType,
      code,
    });
    instagramProfileStatus = "unavailable";
  }
  return Response.json({ id, instagramProfileStatus });

  async function refreshInstagram(
    username: string,
  ): Promise<InstagramProfileStatus | undefined> {
    const databaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const secret = process.env.SUPABASE_SECRET_KEY;
    const accountId = process.env.INSTAGRAM_BUSINESS_ACCOUNT_ID;
    const token = process.env.INSTAGRAM_BUSINESS_ACCESS_TOKEN;
    if (
      !databaseUrl ||
      !secret ||
      !accountId ||
      !/^\d+$/.test(accountId) ||
      !token
    ) {
      console.warn("Instagram profile configuration is unavailable", {
        databaseUrl: Boolean(databaseUrl),
        supabaseSecret: Boolean(secret),
        instagramAccountId: Boolean(accountId && /^\d+$/.test(accountId)),
        instagramToken: Boolean(token),
      });
      return "unavailable";
    }
    const admin = createClient(databaseUrl, secret, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: saved, error: readError } = await admin
      .from(table)
      .select(`social_urls,profile:${profileTable}(username,checked_at,image_url)`)
      .eq("id", id)
      .eq("is_active", true)
      .maybeSingle()
      .overrideTypes<
        {
          social_urls: string[];
          profile: {
            username: string;
            checked_at: string;
            image_url: string | null;
          } | null;
        },
        { merge: false }
      >();
    if (readError) throw readError;
    const links = socialUrls(saved?.social_urls);
    if (links.map(instagramUsername).find(Boolean) !== username) return;
    if (
      saved?.profile?.username === username &&
      Date.now() - Date.parse(saved.profile.checked_at) < 24 * 60 * 60 * 1000
    )
      return saved.profile.image_url ? undefined : "no-image";

    const startedAt = new Date().toISOString();
    const profile = await loadInstagramProfile(username, accountId, token);
    if (profile.throttled) return "rate-limited";
    const { data: applied, error } = await admin.rpc(
      "save_instagram_profile_on_edit",
      {
        p_type: entityType,
        p_id: id,
        p_social_urls: links,
        p_username: username,
        p_image_url: profile.image,
        p_started_at: startedAt,
      },
    );
    if (error) throw error;
    if (applied) return profile.image ? "saved" : "no-image";
  }
}
