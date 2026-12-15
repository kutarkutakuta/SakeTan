import { createClient } from "@supabase/supabase-js";
import { after } from "next/server";
import { handleAction } from "@/lib/browser-api/routes/action/route";
import { instagramUsername } from "@/lib/instagram-brand-review";
import { loadInstagramProfile } from "@/lib/instagram-profile-lookup";
import { trustedRequestOrigin } from "@/lib/request-origin";
import { socialUrls } from "@/lib/social-links";
import { supabase } from "@/lib/supabase/server";
import { actionSchema } from "@/lib/validation";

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
  const table = action.type === "shop" ? "shops" : "breweries";
  const profileTable =
    action.type === "shop"
      ? "shop_instagram_profiles"
      : "brewery_instagram_profiles";
  const {
    NEXT_PUBLIC_SUPABASE_URL: databaseUrl,
    SUPABASE_SECRET_KEY: secret,
    INSTAGRAM_BUSINESS_ACCOUNT_ID: accountId,
    INSTAGRAM_BUSINESS_ACCESS_TOKEN: token,
  } = process.env;
  const response = await handleAction(await supabase(), body);
  if (!response.ok || !username) return response;
  const { id } = (await response.clone().json()) as { id: string };
  after(async () => {
    try {
      await refreshInstagram();
    } catch {
      console.warn("Could not refresh the Instagram profile after saving");
    }
  });
  return response;

  async function refreshInstagram() {
    if (
      !username ||
      !databaseUrl ||
      !secret ||
      !accountId ||
      !/^\d+$/.test(accountId) ||
      !token
    )
      return;
    const admin = createClient(databaseUrl, secret, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: saved, error: readError } = await admin
      .from(table)
      .select(`social_urls,profile:${profileTable}(username,checked_at)`)
      .eq("id", id)
      .eq("is_active", true)
      .maybeSingle()
      .overrideTypes<
        {
          social_urls: string[];
          profile: { username: string; checked_at: string } | null;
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
      return;

    const startedAt = new Date().toISOString();
    const profile = await loadInstagramProfile(username, accountId, token);
    if (profile.throttled) return;
    const { error } = await admin.rpc("save_instagram_profile_on_edit", {
      p_type: table === "shops" ? "shop" : "brewery",
      p_id: id,
      p_social_urls: links,
      p_username: username,
      p_image_url: profile.image,
      p_started_at: startedAt,
    });
    if (error) throw error;
  }
}
