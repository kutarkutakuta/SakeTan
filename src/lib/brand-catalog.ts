import { supabase } from "@/lib/supabase/browser";
import { loadBrandShopCounts } from "./brand-shops";
import { loadDirectoryCatalog } from "./directory-catalog";
import type { Brand } from "./types";

export async function loadBrandCatalog(signal: AbortSignal) {
  const brands = await loadDirectoryCatalog("brand", signal);
  // Posting also includes pending requests, but approved brands need a brewery.
  return brands.filter(
    (brand) =>
      brand.registration_status === "pending" || Boolean(brand.breweries?.id),
  );
}

function sameNameGroups(brands: Brand[]) {
  const groups = new Map<string, number[]>();
  for (const [index, brand] of brands.entries()) {
    const name = brand.name.normalize("NFKC").trim();
    const group = groups.get(name) ?? [];
    group.push(index);
    groups.set(name, group);
  }
  return [...groups.values()].filter((group) => group.length > 1);
}

export async function loadSameNameBrandShopCounts(
  brands: Brand[],
  signal: AbortSignal,
) {
  const ids = sameNameGroups(brands).flatMap((group) =>
    group.map((index) => brands[index].id),
  );
  if (!ids.length) return {};
  const db = await supabase();
  if (!db) return {};
  const counts: Record<string, number> = {};
  const batchSize = 80;
  for (let offset = 0; offset < ids.length; offset += batchSize) {
    const batch = ids.slice(offset, offset + batchSize);
    Object.assign(counts, await loadBrandShopCounts(db, batch, signal));
  }
  return counts;
}

export function prioritizeSameNameBrands(
  brands: Brand[],
  counts: Readonly<Record<string, number>>,
) {
  if (!Object.keys(counts).length) return brands;
  const ordered = [...brands];
  for (const group of sameNameGroups(brands)) {
    if (!group.every((index) => Object.hasOwn(counts, brands[index].id)))
      continue;
    const ranked = group
      .map((index) => brands[index])
      .sort((a, b) => counts[b.id] - counts[a.id]);
    // Keep the positions of all other names in the existing search order.
    group.forEach((index, rank) => {
      ordered[index] = ranked[rank];
    });
  }
  return ordered;
}
