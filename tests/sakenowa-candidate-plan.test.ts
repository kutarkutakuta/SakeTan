import assert from "node:assert/strict";
import test from "node:test";
import {
  planCandidates,
  rulesSchema,
  type Catalog,
  type LocalBrand,
  type LocalBrewery,
} from "../scripts/sakenowa-candidate-plan";

const knownBrewery: LocalBrewery = {
  id: "00000000-0000-4000-8000-000000000001",
  name: "株式会社山内酒造場",
  name_kana: "やまうちしゅぞうじょう",
  prefecture: "岐阜県",
  source: null,
  source_id: null,
  is_active: true,
};
const existing: LocalBrand[] = [
  {
    id: "one",
    name: "郷乃譽",
    name_kana: "さとのほまれ",
    brewery_id: knownBrewery.id,
    source: "sakenowa",
    source_id: "225",
    is_active: false,
    registration_status: "merged",
  },
  {
    id: "two",
    name: "別表記",
    name_kana: "よえもん",
    brewery_id: knownBrewery.id,
    source: null,
    source_id: null,
    is_active: true,
    registration_status: "pending",
  },
];
const catalog: Catalog = {
  areas: new Map([[1, "岐阜県"]]),
  breweries: [
    { id: 44, name: "山内酒造", areaId: 1 },
    { id: 45, name: "千古乃岩酒造", areaId: 1 },
  ],
  brands: [
    { id: 227, name: "郷乃誉", breweryId: 44 },
    { id: 1225, name: "酉与右衛門", breweryId: 44 },
    { id: 126744, name: "小野櫻", breweryId: 44 },
    { id: 126676, name: "千古乃岩", breweryId: 45 },
  ],
};

test("new brand candidates check old forms, readings, manual breweries and required new breweries", () => {
  const rules = rulesSchema.parse({ brandAliases: { 1225: ["よえもん"] } });
  const result = planCandidates(catalog, existing, [knownBrewery], rules);
  assert.deepEqual(
    result.blocked.map((row) => row.sourceId),
    [227, 1225],
  );
  assert.deepEqual(
    result.candidates.map((row) => [row.sourceId, row.brewery.localId]),
    [
      [126744, knownBrewery.id],
      [126676, null],
    ],
  );
});

test("permanent exclusions recognize another external ID for the same brand and brewery", () => {
  const rules = rulesSchema.parse({
    exclusions: [
      {
        sourceId: 100,
        name: "小野桜",
        brewery: { sourceId: 99, name: "山内酒造場", prefecture: "岐阜県" },
      },
    ],
  });
  const result = planCandidates(
    catalog,
    existing,
    [knownBrewery],
    rules,
    new Set([126744]),
  );
  assert.deepEqual(result.excluded, [126744]);
  assert.equal(result.candidates.length, 0);
});
