import { createHmac } from "node:crypto";
import { createClient, type User } from "@supabase/supabase-js";
import { footprintViewSchema, isFootprintBot } from "@/lib/footprints";
import { trustedRequestOrigin } from "@/lib/request-origin";

function empty(status = 204, recorded = false) {
  return new Response(null, {
    status,
    headers: {
      "Cache-Control": "no-store",
      ...(recorded ? { "X-Saketan-Footprint-Recorded": "1" } : {}),
    },
  });
}

export async function POST(request: Request) {
  if (!trustedRequestOrigin(request)) return empty(403);
  const agent = request.headers.get("user-agent");
  if (isFootprintBot(agent)) return empty();
  const purpose =
    request.headers.get("sec-purpose") ?? request.headers.get("purpose");
  if (purpose?.includes("prefetch")) return empty();
  const view = footprintViewSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!view.success) return empty(400);

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !secret || !publishableKey) return empty(503);
  const authorization = request.headers.get("authorization");
  const token = authorization?.match(/^Bearer (\S+)$/i)?.[1];
  if (authorization && !token) return empty(401);
  let user: User | null = null;
  if (token) {
    // The browser owns token refresh. Analytics must not rotate session cookies.
    const db = createClient(url, publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data, error: authError } = await db.auth.getUser(token);
    if (authError || !data.user) return empty(503);
    user = data.user;
    if (!user.is_anonymous) {
      const { data: admin, error } = await db.rpc("is_admin");
      if (error) return empty(503);
      if (admin) return empty();
    }
  } else if (
    /(?:^|;\s*)sb-[^=;]+-auth-token(?:\.\d+)?=/.test(
      request.headers.get("cookie") ?? "",
    )
  ) {
    // Older clients may still send auth cookies without a bearer token.
    // Skip these requests until they reload rather than refreshing their session.
    return empty();
  }

  // Keep only a keyed digest of the visitor for the one-hour window.
  const ip =
    request.headers.get("cf-connecting-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0].trim();
  const identity = view.data.browserId
    ? `browser:${view.data.browserId}`
    : user && !user.is_anonymous
      ? `user:${user.id}`
      : ip
        ? `network:${ip}:${agent}`
        : null;
  if (!identity) return empty();

  const viewerHash = createHmac("sha256", secret)
    .update("saketan-footprint-v1:" + identity)
    .digest("hex");
  const writer = createClient(url, secret, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await writer.rpc("record_footprint", {
    p_type: view.data.type,
    p_id: view.data.id,
    p_viewer_hash: viewerHash,
  });
  if (error) {
    console.warn("Footprint recording failed", { code: error.code });
    return empty(503);
  }
  // A duplicate does not extend the database's original one-hour window.
  return empty(204, data === true);
}
