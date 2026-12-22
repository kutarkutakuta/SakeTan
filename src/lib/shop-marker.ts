export type ShopMarkerStatus = "loading" | "registered" | "unregistered";
export type ShopMarkerLevel = 1 | 2 | 3 | 4 | 5;

export function shopMarkerStatus(
  brandTotal: number | undefined,
): ShopMarkerStatus {
  if (brandTotal === undefined) return "loading";
  return brandTotal > 0 ? "registered" : "unregistered";
}

export function shopMarkerLevel(
  brandTotal: number | undefined,
): ShopMarkerLevel | undefined {
  if (brandTotal === undefined || brandTotal <= 0) return undefined;
  if (brandTotal < 20) return 1;
  if (brandTotal < 50) return 2;
  if (brandTotal < 100) return 3;
  if (brandTotal < 200) return 4;
  return 5;
}

export function shopMarkerTitle(
  shopName: string,
  brandTotal: number | undefined,
) {
  if (brandTotal === undefined) return `${shopName}、取扱銘柄を確認中`;
  if (brandTotal === 0) return `${shopName}、取扱銘柄は未登録`;
  return `${shopName}、取扱銘柄${brandTotal}件`;
}

export function shopMarkerZIndex({
  brandRank,
  brandRankCount,
  interactionPriority,
  visited,
  hasLabel,
}: {
  brandRank: number;
  brandRankCount: number;
  interactionPriority: number;
  visited: boolean;
  hasLabel: boolean;
}) {
  const visitStride = brandRankCount * 2;
  // Within each interaction level, visited shops have priority over ordinary shops.
  return (
    interactionPriority * visitStride * 2 +
    Number(visited) * visitStride +
    brandRank * 2 +
    Number(hasLabel)
  );
}

type MapPixel = { x: number; y: number };

export function pickShopLabelIds<T extends { id: string }>(
  shops: readonly T[],
  zoom: number,
  brandTotals: Readonly<Record<string, number>> | undefined,
  projectVisibleShop: (shop: T) => MapPixel | null,
): Set<string> {
  const ids = new Set<string>();
  const limit = 8 + 4 * Math.max(0, Math.floor(zoom) - 8);
  const ranked = [...shops].sort(
    (a, b) => (brandTotals?.[b.id] ?? 0) - (brandTotals?.[a.id] ?? 0),
  );
  const positions: MapPixel[] = [];
  for (const shop of ranked) {
    const position = projectVisibleShop(shop);
    if (
      !position ||
      positions.some(
        ({ x, y }) =>
          Math.abs(x - position.x) < 100 && Math.abs(y - position.y) < 40,
      )
    )
      continue;
    ids.add(shop.id);
    positions.push(position);
    if (ids.size >= limit) break;
  }
  return ids;
}
