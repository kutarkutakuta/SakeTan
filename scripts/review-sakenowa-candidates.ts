import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import postgres from "postgres";
import {
  areaSchema,
  brandSchema,
  brewerySchema,
  fetchDataset,
} from "./sakenowa-data";
import {
  findBrewery,
  planCandidates,
  reviewSchema,
  rulesSchema,
  type Candidate,
  type Catalog,
  type LocalBrand,
  type LocalBrewery,
  type ReviewRules,
} from "./sakenowa-candidate-plan";
import { adminClient, paged } from "./supabase-admin";

const brandColumns =
  "id,name,name_kana,source,source_id,brewery_id,is_active,registration_status";
const breweryColumns =
  "id,name,name_kana,source,source_id,prefecture,is_active";

async function loadCatalog(): Promise<Catalog> {
  const [areaData, brandData, breweryData] = await Promise.all(
    (["areas", "brands", "breweries"] as const).map(fetchDataset),
  );
  const areas = areaSchema.parse(areaData).areas;
  const brands = brandSchema.parse(brandData).brands;
  const breweries = brewerySchema.parse(breweryData).breweries;
  for (const rows of [brands, breweries, areas]) {
    if (new Set(rows.map((row) => row.id)).size !== rows.length)
      throw new Error("さけのわAPIに重複IDがあります。照合を中止しました。");
  }
  return {
    areas: new Map(areas.map((a) => [a.id, a.name])),
    brands,
    breweries,
  };
}

async function loadRules() {
  return rulesSchema.parse(
    await readFile("docs/sakenowa-review-rules.json", "utf8").then(JSON.parse),
  );
}

function approvedIds(input: string) {
  const values = input.split(",");
  if (
    values.some(
      (value) =>
        !/^[1-9][0-9]*$/u.test(value) || !Number.isSafeInteger(Number(value)),
    ) ||
    new Set(values).size !== values.length
  )
    throw new Error(
      "--apply には承認済みの銘柄IDを重複なしのカンマ区切りで指定してください。",
    );
  return values.map(Number);
}

function cell(value: string) {
  return value.replaceAll("|", "\\|").replace(/[\r\n]/gu, " ");
}

async function review(path: string, catalog: Catalog, rules: ReviewRules) {
  const db = adminClient();
  const [brands, breweries] = await Promise.all([
    paged<LocalBrand>((from, to) =>
      db.from("brands").select(brandColumns).order("id").range(from, to),
    ),
    paged<LocalBrewery>((from, to) =>
      db.from("breweries").select(breweryColumns).order("id").range(from, to),
    ),
  ]);
  const result = planCandidates(catalog, brands, breweries, rules);
  const newBreweries = new Set(
    result.candidates
      .filter((candidate) => candidate.brewery.localId === null)
      .map((candidate) => candidate.brewery.sourceId),
  );
  const lines = [
    "# さけのわ 新規銘柄候補",
    "",
    "DB書き込みなし。登録判断は銘柄ごとに「登録する」「今回は見送り」「ずっと対象外」。",
    "",
    "候補 " +
      result.candidates.length +
      "件、うち新規酒蔵 " +
      newBreweries.size +
      "蔵。要確認 " +
      result.blocked.length +
      "件、対象外 " +
      result.excluded.length +
      "件。",
    "",
    "| 番号 | 銘柄 | さけのわID | 酒蔵 | 都道府県 | 酒蔵の登録 |",
    "| ---: | --- | ---: | --- | --- | --- |",
    ...result.candidates.map(
      (candidate, index) =>
        "| " +
        [
          index + 1,
          cell(candidate.name),
          candidate.sourceId,
          cell(candidate.brewery.name),
          cell(candidate.brewery.prefecture),
          candidate.brewery.localId ? "既存" : "新規",
        ].join(" | ") +
        " |",
    ),
    "",
    "## 要確認",
    "",
    ...result.blocked.map(
      (entry) =>
        "- " +
        entry.sourceId +
        " " +
        cell(entry.name) +
        " — " +
        cell(entry.reason),
    ),
    "",
  ];
  await mkdir(dirname(path), { recursive: true });
  await writeFile(
    path,
    JSON.stringify({ version: 1, candidates: result.candidates }, null, 2) +
      "\n",
    "utf8",
  );
  const reportPath = path.slice(0, -5) + ".md";
  await writeFile(reportPath, lines.join("\n"), "utf8");
  console.log(
    JSON.stringify({
      candidates: result.candidates.length,
      newBreweries: newBreweries.size,
      blocked: result.blocked.length,
      excluded: result.excluded.length,
      report: reportPath,
      review: path,
    }),
  );
}

function verifySource(candidate: Candidate, catalog: Catalog) {
  const brand = catalog.brands.find((row) => row.id === candidate.sourceId);
  const brewery = catalog.breweries.find(
    (row) => row.id === candidate.brewery.sourceId,
  );
  if (
    brand?.name !== candidate.name ||
    brand.breweryId !== candidate.brewery.sourceId ||
    brewery?.name !== candidate.brewery.name ||
    brewery.areaId == null ||
    catalog.areas.get(brewery.areaId) !== candidate.brewery.prefecture
  )
    throw new Error("APIの内容が確認時から変わりました: " + candidate.name);
}

async function apply(
  selected: Candidate[],
  catalog: Catalog,
  rules: ReviewRules,
) {
  for (const candidate of selected) verifySource(candidate, catalog);
  const connection = process.env.DATABASE_URL;
  if (!connection) throw new Error("反映にはDATABASE_URLが必要です");
  const sql = postgres(connection, {
    max: 1,
    prepare: false,
    ssl: "require",
    connect_timeout: 20,
  });
  try {
    const result = await sql.begin(async (tx) => {
      await tx.unsafe("set local lock_timeout='15s'");
      await tx.unsafe(
        "lock table public.brands,public.breweries in share row exclusive mode",
      );
      const breweries = await tx.unsafe<LocalBrewery[]>(
        "select " + breweryColumns + " from public.breweries",
      );
      const brands = await tx.unsafe<LocalBrand[]>(
        "select " + brandColumns + " from public.brands",
      );
      const registered: {
        sourceId: number;
        name: string;
        id: string;
        inserted: boolean;
      }[] = [];
      const addedBreweries: string[] = [];

      for (const candidate of selected) {
        const { sourceId, name, brewery } = candidate;
        const existing = brands.find(
          (row) =>
            row.source === "sakenowa" && row.source_id === String(sourceId),
        );
        const resolution = findBrewery(brewery, breweries, rules);
        if (
          resolution.localId === undefined ||
          (brewery.localId !== null && resolution.localId !== brewery.localId)
        )
          throw new Error("所属酒蔵の照合結果が変わりました: " + name);
        let breweryId = resolution.localId;

        if (existing) {
          if (
            existing.name !== name ||
            !breweryId ||
            existing.brewery_id !== breweryId ||
            !existing.is_active ||
            existing.registration_status !== "approved"
          )
            throw new Error("同じ外部IDに異なる登録内容があります: " + name);
          registered.push({ sourceId, name, id: existing.id, inserted: false });
          continue;
        }
        const fresh = planCandidates(
          catalog,
          brands,
          breweries,
          rules,
          new Set([sourceId]),
        );
        if (fresh.candidates.length !== 1)
          throw new Error(
            "登録候補から外れました: " +
              name +
              " / " +
              (fresh.blocked[0]?.reason ?? "対象外"),
          );
        if (brewery.localId === null && breweryId) {
          const nowExisting = breweries.find((row) => row.id === breweryId);
          if (
            nowExisting?.source !== "sakenowa" ||
            nowExisting.source_id !== String(brewery.sourceId)
          )
            throw new Error(
              "同名の酒蔵が新たに登録されています。照合し直してください: " +
                name,
            );
        }
        if (!breweryId) {
          const [row] = await tx.unsafe<LocalBrewery[]>(
            "insert into public.breweries(name,prefecture,source,source_id) values ($1,$2,'sakenowa',$3) returning " +
              breweryColumns,
            [brewery.name, brewery.prefecture, String(brewery.sourceId)],
          );
          breweries.push(row);
          addedBreweries.push(row.name);
          breweryId = row.id;
        }
        const [row] = await tx.unsafe<LocalBrand[]>(
          "insert into public.brands(name,brewery_id,source,source_id,registration_status) values ($1,$2,'sakenowa',$3,'approved') returning " +
            brandColumns,
          [name, breweryId, String(sourceId)],
        );
        if (
          row.brewery_id !== breweryId ||
          !row.is_active ||
          row.registration_status !== "approved"
        )
          throw new Error("登録結果を確認できません: " + name);
        brands.push(row);
        registered.push({ sourceId, name, id: row.id, inserted: true });
      }
      return { registered, addedBreweries };
    });
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await sql.end();
  }
}

async function main() {
  const { values } = parseArgs({
    options: { review: { type: "string" }, apply: { type: "string" } },
  });
  const path = resolve(
    values.review ?? "data/sakenowa/candidate-review/latest.json",
  );
  if (!path.endsWith(".json"))
    throw new Error("--review にはJSONファイルのパスを指定してください。");

  if (values.apply === undefined) {
    const [catalog, rules] = await Promise.all([loadCatalog(), loadRules()]);
    await review(path, catalog, rules);
    return;
  }

  const ids = approvedIds(values.apply);
  const snapshot = reviewSchema.parse(JSON.parse(await readFile(path, "utf8")));
  const selected = ids.map((id) => {
    const matches = snapshot.candidates.filter((item) => item.sourceId === id);
    if (matches.length !== 1)
      throw new Error("照合済み候補に一意に存在しないID: " + id);
    return matches[0];
  });
  const [catalog, rules] = await Promise.all([loadCatalog(), loadRules()]);
  await apply(selected, catalog, rules);
}

main().catch((error) => {
  console.error(
    error instanceof Error ? error.message : "さけのわ候補の確認に失敗しました",
  );
  process.exitCode = 1;
});
