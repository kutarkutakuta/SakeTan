import { supabase } from "@/lib/supabase/server";
import { NextResponse } from "next/server";
import { trustedRequestOrigin } from "@/lib/request-origin";
export async function POST(request: Request) {
  if (!trustedRequestOrigin(request))
    return new Response("Forbidden", { status: 403 });
  const db = await supabase();
  const result = await db?.auth.signOut();
  const origin =
    process.env.NEXT_PUBLIC_SITE_URL || new URL(request.url).origin;
  const destination = new URL("/", origin);
  destination.searchParams.set(
    "toast",
    !result || result.error ? "logout-error" : "logout",
  );
  return NextResponse.redirect(destination, 303);
}
