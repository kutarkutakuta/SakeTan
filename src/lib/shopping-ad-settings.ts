export const shoppingAdSettingsTable = "shopping_ad_settings";
export const publicShoppingAdVisibilityColumn = "show_publicly";

export function rankingAdPriorityColumn(local: boolean) {
  return local ? "ranking_deprioritized_local" : "ranking_deprioritized_public";
}

export async function shoppingAdsVisible(
  env: Record<string, unknown>,
  local: boolean,
) {
  if (local) return true;
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (typeof url !== "string" || !url || typeof key !== "string" || !key)
    return false;

  try {
    const settings = new URL(`/rest/v1/${shoppingAdSettingsTable}`, url);
    settings.searchParams.set("select", publicShoppingAdVisibilityColumn);
    settings.searchParams.set("singleton", "eq.true");
    const response = await fetch(settings, {
      headers: {
        apikey: key,
        ...(key.startsWith("sb_publishable_")
          ? {}
          : { Authorization: `Bearer ${key}` }),
      },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(2500),
    });
    if (!response.ok) return false;
    const rows = await response.json();
    return (
      Array.isArray(rows) &&
      rows[0]?.[publicShoppingAdVisibilityColumn] === true
    );
  } catch {
    return false;
  }
}
