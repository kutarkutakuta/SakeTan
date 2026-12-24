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

export function prioritizeDuplicateBrands(
  brands: Brand[],
  query: string,
) {
  const ordered = [...brands];

  function prioritize(key: (brand: Brand) => string) {
    for (const group of duplicateGroups(ordered, key)) {
      const candidates = group.map((index) => ordered[index]);
      if (!candidates.every((brand) => brand.carrying_shop_count !== undefined))
        continue;
      candidates.sort(
        (a, b) => (b.carrying_shop_count ?? 0) - (a.carrying_shop_count ?? 0),
      );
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
