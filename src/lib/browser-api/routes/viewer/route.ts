import { supabase, viewerIdentity } from "@/lib/supabase/browser";

export async function GET() {
  const { user, anonymous, name } = await viewerIdentity();
  const signedIn = Boolean(user && !anonymous);
  const db = signedIn ? await supabase() : null;
  const admin = db ? (await db.rpc("is_admin")).data === true : false;
  return Response.json(
    {
      signedIn,
      admin,
      anonymous,
      name,
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
