import { supabase } from "@/lib/supabase/browser";
import { loadBrandShopCounts } from "./brand-shops";
import { loadDirectoryCatalog } from "./directory-catalog";
import { normalizeKanaSearchText } from "./search-text";
import type { Brand } from "./types";

export async function loadBrandCatalog(signal: AbortSignal) {
  const brands = await loadDirectoryCatalog("brand", signal);
  // Posting also includes pending requests, but approved brands need a brewery.
  return brands.filter(
    (brand) =>
      brand.registration_status === "pending" || Boolean(brand.breweries?.id),
  );
}

function brandName(brand: Brand) {
  return brand.name.normalize("NFKC").trim();
}

function kana(value: string) {
  const normalized = value.normalize("NFKC").replace(/\s/gu, "");
  if (!/^[\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u.test(normalized))
    return "";
  return normalizeKanaSearchText(
    normalized.replace(/[ァ-ヶ]/gu, (letter) =>
      String.fromCharCode(letter.charCodeAt(0) - 0x60),
    ),
  );
}

function brandKana(brand: Brand) {
  return kana(brand.name_kana || brand.name);
}

function duplicateGroups(brands: Brand[], key: (brand: Brand) => string) {
  const groups = new Map<string, number[]>();
  for (const [index, brand] of brands.entries()) {
    const value = key(brand);
    if (!value) continue;
    const group = groups.get(value) ?? [];
    group.push(index);
    groups.set(value, group);
  }
  return [...groups.values()].filter((group) => group.length > 1);
}

export async function loadDuplicateBrandShopCounts(
  brands: Brand[],
  signal: AbortSignal,
) {
  const indices = new Set([
    ...duplicateGroups(brands, brandName).flat(),
    ...duplicateGroups(brands, brandKana).flat(),
  ]);
  const ids = [...indices].map((index) => brands[index].id);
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

export function prioritizeDuplicateBrands(
  brands: Brand[],
  counts: Readonly<Record<string, number>>,
  query: string,
) {
  if (!Object.keys(counts).length) return brands;
  const ordered = [...brands];

  function prioritize(key: (brand: Brand) => string) {
    for (const group of duplicateGroups(ordered, key)) {
      const candidates = group.map((index) => ordered[index]);
      if (!candidates.every((brand) => Object.hasOwn(counts, brand.id)))
        continue;
      candidates.sort((a, b) => counts[b.id] - counts[a.id]);
      // Keep the original search positions of unrelated results.
      group.forEach((index, rank) => {
        ordered[index] = candidates[rank];
      });
    }
  }

  prioritize(brandName);
  const kanaQuery = kana(query);
  if (kanaQuery) {
    prioritize((brand) => {
      const reading = brandKana(brand);
      return reading.includes(kanaQuery) ? reading : "";
    });
  }
  return ordered;
}
