import {
  normalizeShoppingText,
  type ShoppingProduct,
} from "./shopping-product-search";

export type ShoppingBrand = { name: string; brewery?: string };

export const rankingProductLimit = 6;
export const rankingPreferredProductsPerBrand = 2;

export function rankingShoppingCards(
  groups: readonly { brand: string; products: ShoppingProduct[] }[],
  lowerPriority: ReadonlySet<string>,
  limit = rankingProductLimit,
) {
  const cards: { brand: string; product: ShoppingProduct }[] = [];
  const preferred = groups.filter(
    ({ brand }) => !lowerPriority.has(normalizeShoppingText(brand)),
  );
  const deferred = groups.filter(({ brand }) =>
    lowerPriority.has(normalizeShoppingText(brand)),
  );
  const orderedGroups = [preferred, deferred];
  const maxProductsPerBrand = Math.max(
    0,
    ...groups.map(({ products }) => products.length),
  );
  for (const [start, end] of [
    [0, rankingPreferredProductsPerBrand],
    [rankingPreferredProductsPerBrand, maxProductsPerBrand],
  ]) {
    for (const matching of orderedGroups) {
      for (let position = start; position < end; position++) {
        for (const { brand, products } of matching) {
          const product = products[position];
          if (product) cards.push({ brand, product });
          if (cards.length === limit) return cards;
        }
      }
    }
  }
  return cards;
}

function dailyOrder(name: string, day: string) {
  let hash = 2166136261;
  for (const character of `${day}:${name}`) {
    hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  }
  return hash >>> 0;
}

export function rankingShoppingCandidates(
  brands: readonly ShoppingBrand[],
  deprioritized: readonly string[],
  day: string,
) {
  const lowerPriority = new Set(deprioritized.map(normalizeShoppingText));
  const seen = new Set<string>();
  const unique = brands.filter(({ name }) => {
    const key = normalizeShoppingText(name);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return unique.sort((a, b) => {
    const aKey = normalizeShoppingText(a.name);
    const bKey = normalizeShoppingText(b.name);
    return (
      Number(lowerPriority.has(aKey)) - Number(lowerPriority.has(bKey)) ||
      dailyOrder(aKey, day) - dailyOrder(bKey, day)
    );
  });
}
