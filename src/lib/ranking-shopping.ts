import {
  normalizeShoppingText,
  type ShoppingProduct,
} from "./shopping-product-search";

export type ShoppingBrand = { name: string; brewery?: string };

export const rankingProductLimit = 6;
const dailySakewareLimit = 6;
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

// Take one of each kind before filling spare slots. Yahoo's search order can
// change between requests, so use the product code for the daily order.
export function dailySakeware(products: ShoppingProduct[], day: string) {
  const kinds = new Set<string>();
  const names = new Set<string>();
  const first: ShoppingProduct[] = [];
  const rest: ShoppingProduct[] = [];
  const ordered = [...products].sort(
    (a, b) =>
      dailyOrder(a.id, day) - dailyOrder(b.id, day) || a.id.localeCompare(b.id),
  );
  for (const product of ordered) {
    const kind = product.sakewareKind;
    const name = normalizeShoppingText(product.name);
    if (!kind || names.has(name)) continue;
    names.add(name);
    if (kinds.has(kind)) rest.push(product);
    else {
      kinds.add(kind);
      first.push(product);
    }
  }
  return [...first, ...rest].slice(0, dailySakewareLimit);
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
