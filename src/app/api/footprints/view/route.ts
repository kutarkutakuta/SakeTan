import { createHmac } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { footprintViewSchema, isFootprintBot } from "@/lib/footprints";
import { trustedRequestOrigin } from "@/lib/request-origin";
import { supabase } from "@/lib/supabase/server";

function empty(status = 204) {
  return new Response(null, {
    status,
    headers: { "Cache-Control": "no-store" },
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
  const db = await supabase();
  if (!url || !secret || !db) return empty(503);
  const {
    data: { user },
    error: authError,
  } = await db.auth.getUser();
  if (authError && authError.name !== "AuthSessionMissingError")
    return empty(503);
  if (user && !user.is_anonymous) {
    const { data: admin, error } = await db.rpc("is_admin");
    if (error) return empty(503);
    if (admin) return empty();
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
  const { error } = await writer.rpc("record_footprint", {
    p_type: view.data.type,
    p_id: view.data.id,
    p_viewer_hash: viewerHash,
  });
  if (error) {
    console.warn("Footprint recording failed", { code: error.code });
    return empty(503);
  }
  return empty();
}
