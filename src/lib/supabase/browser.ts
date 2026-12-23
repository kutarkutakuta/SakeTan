import { createBrowserClient } from "@supabase/ssr";
import type { AuthChangeEvent, Session } from "@supabase/supabase-js";
import { invalidateDataCaches } from "@/lib/read-cache";

export const configured = () =>
  Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  );

let client: ReturnType<typeof createBrowserClient> | null = null;

export async function supabase() {
  if (!configured()) return null;
  if (!client) {
    client = createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    );
    let identity: string | undefined;
    client.auth.onAuthStateChange(
      (_event: AuthChangeEvent, session: Session | null) => {
        const next = session
          ? `${session.user.id}:${Boolean(session.user.is_anonymous)}`
          : "signed-out";
        if (identity !== undefined && next !== identity)
          invalidateDataCaches(false);
        identity = next;
      },
    );
  }
  return client;
}

export async function currentUser() {
  const db = await supabase();
  if (!db) return null;
  const {
    data: { user },
    error,
  } = await db.auth.getUser();
  if (error && error.name !== "AuthSessionMissingError") throw error;
  return user;
}

export async function viewerIdentity() {
  const [db, user] = await Promise.all([supabase(), currentUser()]);
  const anonymous = Boolean(user?.is_anonymous);
  const { data: profile } =
    db && user
      ? await db
          .from("users")
          .select("name,image_url,avatar_mode,custom_avatar")
          .eq("id", user.id)
          .maybeSingle()
      : { data: null };
  return { user, anonymous, name: profile?.name ?? null, profile };
}

export async function authorization() {
  const [db, user] = await Promise.all([supabase(), currentUser()]);
  const anonymous = Boolean(user?.is_anonymous);
  const { data: admin } =
    db && user && !anonymous ? await db.rpc("is_admin") : { data: false };
  return { user, admin: Boolean(admin), anonymous };
}
