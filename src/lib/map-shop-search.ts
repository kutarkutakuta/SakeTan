import { fetchJson } from "@/lib/client";
import { ReadCache } from "@/lib/read-cache";
import type { Shop } from "@/lib/types";

type MapShopResult = { shops: Shop[]; total: number };
const mapSearchCache = new ReadCache<MapShopResult>(60_000, 12);

export function loadMapShops(
  query: string,
  signal: AbortSignal,
  fallback: string,
) {
  const params = new URLSearchParams(query);
  // Match the map's existing tolerance for coordinate noise between idle events.
  for (const name of ["south", "north", "west", "east"]) {
    const value = params.get(name);
    if (value !== null && Number.isFinite(Number(value)))
      params.set(name, Number(value).toFixed(5));
  }
  params.sort();
  return mapSearchCache.read(
    params.toString(),
    signal,
    () => fetchJson<MapShopResult>(`/api/shops?${query}`, { signal }, fallback),
    params.has("interest") || params.has("visit_filter"),
  );
}
