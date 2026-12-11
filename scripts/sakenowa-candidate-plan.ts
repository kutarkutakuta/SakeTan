import { z } from "zod";
import type {
  SakenowaBrandForReport,
  SakenowaBreweryForReport,
} from "./sakenowa-import-report";

export type LocalBrewery = {
  id: string;
  name: string;
  name_kana: string | null;
  prefecture: string | null;
  source: string | null;
  source_id: string | null;
  is_active: boolean;
};

export type LocalBrand = {
  id: string;
  name: string;
  name_kana: string | null;
  brewery_id: string | null;
  source: string | null;
  source_id: string | null;
  is_active: boolean;
  registration_status: string;
};

const brewerySchema = z.object({
  sourceId: z.number().int().positive(),
  name: z.string().min(1).max(150),
  prefecture: z.string().min(1),
});

export const candidateSchema = z.object({
  sourceId: z.number().int().positive(),
  name: z.string().min(1).max(150),
  brewery: brewerySchema.extend({ localId: z.uuid().nullable() }),
});

export const reviewSchema = z.object({
  version: z.literal(1),
  candidates: z.array(candidateSchema),
});

export const rulesSchema = z.object({
  brandAliases: z.record(z.string(), z.array(z.string().min(1))).default({}),
  breweryAliases: z.record(z.string(), z.array(z.string().min(1))).default({}),
  exclusions: z
    .array(
      z.object({
        sourceId: z.number().int().positive(),
        name: z.string().min(1),
        brewery: brewerySchema,
      }),
    )
    .default([]),
});

export type Candidate = z.infer<typeof candidateSchema>;
export type ReviewRules = z.infer<typeof rulesSchema>;
export type Catalog = {
  areas: ReadonlyMap<number, string>;
  brands: SakenowaBrandForReport[];
  breweries: SakenowaBreweryForReport[];
};

function normalize(value: string) {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s・]/gu, "")
    .replace(/[\u30a1-\u30f6]/gu, (character) =>
      String.fromCodePoint(character.charCodeAt(0) - 0x60),
    )
    .replace(/譽/gu, "誉")
    .replace(/澤/gu, "沢")
    .replace(/鰺/gu, "鯵")
    .replace(/櫻/gu, "桜")
    .replace(/號/gu, "号")
    .replace(/濱/gu, "浜")
    .replace(/嶋/gu, "島")
    .replace(/國/gu, "国")
    .replace(/萬/gu, "万")
    .replace(/游/gu, "遊")
    .replace(/[之乃]/gu, "の")
    .replace(/([一-龯])[ヶヵけか](?=[一-龯])/gu, "$1か");
}

function nameForms(value: string) {
  return [value, ...value.normalize("NFKC").split(/[()]/u)]
    .map(normalize)
    .filter(Boolean);
}

function breweryKey(value: string) {
  return normalize(value)
    .replace(/\([^)]*\)/gu, "")
    .replace(/株式会社|有限会社|合名会社|合資会社|合同会社/gu, "")
    .replace(
      /(?:酒造場|酒造店|酒造|醸造場|醸造所|しゅぞうじょう|しゅぞうてん|しゅぞう)$/u,
      "",
    );
}

export function findBrewery(
  brewery: Omit<Candidate["brewery"], "localId">,
  breweries: LocalBrewery[],
  rules: ReviewRules,
) {
  const source = breweries.filter(
    (row) =>
      row.source === "sakenowa" && row.source_id === String(brewery.sourceId),
  );
  const keys = new Set(
    [brewery.name, ...(rules.breweryAliases[brewery.sourceId] ?? [])].map(
      breweryKey,
    ),
  );
  const matches = breweries.filter(
    (row) =>
      keys.has(breweryKey(row.name)) ||
      Boolean(row.name_kana && keys.has(breweryKey(row.name_kana))),
  );
  const inRegion = matches.filter(
    (row) => row.prefecture === brewery.prefecture,
  );
  const local = source[0] ?? inRegion[0];
  if (
    source.length > 1 ||
    (!source.length && inRegion.length > 1) ||
    (local &&
      (!local.is_active ||
        local.prefecture !== brewery.prefecture ||
        !matches.includes(local))) ||
    (!local && matches.some((row) => row.prefecture == null))
  ) {
    return { issue: "酒蔵の名称・地域・有効状態を要確認" };
  }
  return { localId: local?.id ?? null };
}

export function planCandidates(
  catalog: Catalog,
  brands: LocalBrand[],
  breweries: LocalBrewery[],
  rules: ReviewRules,
  onlyIds?: ReadonlySet<number>,
) {
  const apiBreweries = new Map(catalog.breweries.map((row) => [row.id, row]));
  const existingIds = new Set(
    brands
      .filter((row) => row.source === "sakenowa")
      .map((row) => row.source_id),
  );
  const localNames = brands.map((row) => ({
    row,
    names: nameForms(row.name),
    keys: [
      ...nameForms(row.name),
      ...(row.name_kana ? nameForms(row.name_kana) : []),
    ],
  }));
  const candidates: Candidate[] = [];
  const blocked: { sourceId: number; name: string; reason: string }[] = [];
  const excluded: number[] = [];

  for (const api of catalog.brands) {
    if (
      (onlyIds && !onlyIds.has(api.id)) ||
      !api.name ||
      existingIds.has(String(api.id))
    )
      continue;
    if (rules.exclusions.some((entry) => entry.sourceId === api.id)) {
      excluded.push(api.id);
      continue;
    }
    const source =
      typeof api.breweryId === "number"
        ? apiBreweries.get(api.breweryId)
        : undefined;
    const prefecture =
      source?.areaId == null ? undefined : catalog.areas.get(source.areaId);
    const fail = (reason: string) =>
      blocked.push({ sourceId: api.id, name: api.name, reason });
    if (!source?.name || !prefecture) {
      fail("所属酒蔵または地域を確認できない");
      continue;
    }
    const brewery = { sourceId: source.id, name: source.name, prefecture };
    const keys = new Set(
      [api.name, ...(rules.brandAliases[api.id] ?? [])].flatMap(nameForms),
    );
    if (
      rules.exclusions.some(
        (entry) =>
          nameForms(entry.name).some((name) => keys.has(name)) &&
          entry.brewery.prefecture === prefecture &&
          (entry.brewery.sourceId === brewery.sourceId ||
            breweryKey(entry.brewery.name) === breweryKey(brewery.name)),
      )
    ) {
      excluded.push(api.id);
      continue;
    }
    const resolution = findBrewery(brewery, breweries, rules);
    if (resolution.localId === undefined) {
      fail(resolution.issue);
      continue;
    }
    const duplicate = localNames.find(
      ({ row, names, keys: localKeys }) =>
        localKeys.some((key) => keys.has(key)) ||
        (resolution.localId !== null &&
          row.brewery_id === resolution.localId &&
          names.some(
            (name) => name.length >= 3 && name.includes(normalize(api.name)),
          )),
    );
    if (duplicate) {
      fail("既存銘柄と同名・同じ読み・別表記の可能性: " + duplicate.row.name);
      continue;
    }
    const candidate = candidateSchema.safeParse({
      sourceId: api.id,
      name: api.name,
      brewery: { ...brewery, localId: resolution.localId },
    });
    if (candidate.success) candidates.push(candidate.data);
    else fail("登録に必要な項目を確認できない");
  }
  return { candidates, blocked, excluded };
}
