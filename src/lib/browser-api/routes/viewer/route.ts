import { supabase, viewerIdentity } from "@/lib/supabase/browser";

export async function GET() {
  const { user, anonymous, name, profile } = await viewerIdentity();
  const signedIn = Boolean(user && !anonymous);
  const db = signedIn ? await supabase() : null;
  const admin = db ? (await db.rpc("is_admin")).data === true : false;
  return Response.json(
    {
      signedIn,
      admin,
      anonymous,
      name,
      avatar:
        signedIn && profile
          ? {
              image_url: profile.image_url,
              avatar_mode: profile.avatar_mode,
              custom_avatar: profile.custom_avatar,
            }
          : null,
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
