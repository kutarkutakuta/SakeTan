import assert from "node:assert/strict";
import test from "node:test";
import {
  directoryBreweryBrandMatches,
  directoryFilters,
  directoryMatchingBrands,
  directoryPage,
  directorySearchParams,
  type DirectoryItemByType,
} from "../src/lib/directory-index";
import type { Brand, Brewery, Shop } from "../src/lib/types";

test("brewery search matches unranked brand names and kana within the selected prefecture", () => {
  const breweries: Brewery[] = [
    { id: "a", name: "甲酒造", name_kana: null, prefecture: "東京都" },
    { id: "b", name: "乙酒造", name_kana: null, prefecture: "埼玉県" },
  ];
  const brands = [
    { brewery_id: "a", name: "春霞", name_kana: "はるかすみ" },
    { brewery_id: "b", name: "春霞", name_kana: "はるかすみ" },
  ];
  for (const query of ["春霞", "ハルカスミ"]) {
    const filters = directoryFilters(
      new URLSearchParams({ q: query, prefectures: "東京都" }),
      "brewery",
    );
    const ids = new Set(
      directoryBreweryBrandMatches(brands, query).map(
        (brand) => brand.brewery_id,
      ),
    );
    const result = directoryPage(
      "brewery",
      breweries,
      filters,
      undefined,
      undefined,
      undefined,
      ids,
    );
    assert.deepEqual(
      result.items.map(({ id }) => id),
      ["a"],
    );
  }
});

test("choosing a brewery brand preserves its ID in the URL and selects its specific brewery", () => {
  const brandId = "901ecc9a-373e-4f6e-92db-5fa420db150d";
  const breweries: Brewery[] = [
    { id: "a", name: "甲酒造", name_kana: null, prefecture: "東京都" },
    { id: "b", name: "乙酒造", name_kana: null, prefecture: "東京都" },
  ];
  const filters = directoryFilters(
    new URLSearchParams({ brand_id: brandId }),
    "brewery",
  );
  assert.equal(
    directorySearchParams(filters, "brewery").get("brand_id"),
    brandId,
  );
  const result = directoryPage(
    "brewery",
    breweries,
    filters,
    undefined,
    undefined,
    undefined,
    undefined,
    "b",
  );
  assert.deepEqual(
    result.items.map(({ id }) => id),
    ["b"],
  );
});

function brand(index: number, fields: Partial<Brand> = {}): Brand {
  return {
    id: String(index),
    name: `銘柄${index}`,
    name_kana: `さけ${String(index).padStart(3, "0")}`,
    brewery_id: "brewery",
    registration_status: "approved",
    breweries: {
      id: "brewery",
      name: "新潟酒造",
      name_kana: "にいがたしゅぞう",
      prefecture: "新潟県",
    },
    ...fields,
  };
}

test("directory searches filter the full catalog before pagination, including later matches", () => {
  const items = Array.from({ length: 72 }, (_, index) => brand(index));
  const filters = directoryFilters(new URLSearchParams());
  const first = directoryPage("brand", items, filters);
  const second = directoryPage("brand", items, { ...filters, page: 2 });
  assert.equal(first.count, 72);
  assert.equal(first.items.length, 60);
  assert.equal(second.items.length, 12);
  assert.equal(second.start, 60);
  assert.equal(
    second.items.some((item) => first.items.includes(item)),
    false,
  );
  const found = directoryPage("brand", items, { ...filters, query: "銘柄71" });
  assert.deepEqual(
    found.items.map((item) => item.id),
    ["71"],
  );
  assert.equal(found.count, 1);
  assert.equal(
    directoryPage("brand", items, { ...filters, page: 999 }).items.length,
    12,
  );
});

test("status and prefecture combine with kana text search and requested brewery names remain searchable", () => {
  const items = [
    brand(1),
    brand(2, { name_kana: "かい", registration_status: "pending" }),
    brand(3, {
      brewery_id: null,
      breweries: null,
      requested_brewery_name: "申請酒造",
      name_kana: "しんせい",
      registration_status: "pending",
    }),
  ];
  const filters = directoryFilters(
    new URLSearchParams("status=pending&prefectures=新潟県&q=かい"),
  );
  assert.deepEqual(
    directoryPage("brand", items, filters).items.map((item) => item.id),
    ["2"],
  );
  assert.deepEqual(
    directoryPage(
      "brand",
      items,
      directoryFilters(new URLSearchParams("q=申請酒造&status=pending")),
    ).items.map((item) => item.id),
    ["3"],
  );
  assert.equal(
    directoryPage("brand", items, { ...filters, query: "あ" }).count,
    0,
  );
});

test("filter URLs preserve selections and sanitize invalid values", () => {
  const filters = directoryFilters(
    new URLSearchParams(
      "q=酒造&status=pending&prefectures=新潟県,長野県&kana=さ,other&targets=brewery&sort=region&page=2",
    ),
  );
  assert.deepEqual(directoryFilters(directorySearchParams(filters)), filters);
  const invalid = directoryFilters(
    new URLSearchParams(
      "status=unknown&sort=unknown&prefectures=unknown&kana=unknown&page=NaN",
    ),
  );
  assert.equal(invalid.status, "all");
  assert.equal(invalid.sort, "ranking");
  assert.equal(invalid.page, 1);
  assert.equal(invalid.prefectures.size, 0);
  for (const type of ["brand", "brewery", "shop"] as const) {
    const bookmarked = new URLSearchParams(
      "prefectures=新潟県&kana=な&targets=brewery",
    );
    const filters = directoryFilters(bookmarked, type);
    const current = directorySearchParams(filters, type);
    assert.equal(current.get("prefectures"), "新潟県");
    assert.equal(current.has("kana"), false);
    assert.equal(current.has("targets"), false);
  }
});

test("brand ranking is the default and stays in order when a text search is applied", () => {
  const filters = directoryFilters(new URLSearchParams());
  assert.equal(filters.sort, "ranking");
  assert.equal(directorySearchParams(filters).has("sort"), false);
  const items = [
    brand(1, { name: "酒", sakenowa_rank: 20 }),
    brand(2, { name: "酒蔵の酒", sakenowa_rank: 3 }),
    brand(3, { name: "県のお酒", sakenowa_area_rank: 1 }),
    brand(4, { name: "酒", sakenowa_area_rank: 6 }),
  ];
  assert.deepEqual(
    directoryPage("brand", items, { ...filters, query: "酒" }).items.map(
      (item) => item.id,
    ),
    ["2", "1", "3", "4"],
  );
  const alphabetical = { ...filters, sort: "brand" as const };
  assert.equal(directorySearchParams(alphabetical).get("sort"), "brand");
  assert.equal(
    directoryFilters(directorySearchParams(alphabetical)).sort,
    "brand",
  );
  for (const type of ["brewery", "shop"] as const) {
    const otherFilters = directoryFilters(new URLSearchParams(), type);
    assert.equal(
      otherFilters.sort,
      type === "shop" ? "brand-count" : "ranking",
    );
    assert.equal(directorySearchParams(otherFilters, type).has("sort"), false);
  }
});

test("brand ranking uses carrying shop counts only when ranks tie", () => {
  const items = [
    brand(1, { sakenowa_area_rank: 1, sakenowa_area_name: "神奈川県" }),
    brand(2, { sakenowa_area_rank: 1, sakenowa_area_name: "埼玉県" }),
    brand(3, { sakenowa_area_rank: 2 }),
    brand(4, { sakenowa_rank: 100 }),
  ];
  const filters = directoryFilters(new URLSearchParams(), "brand");
  const result = directoryPage("brand", items, filters, undefined, {
    "1": 10,
    "2": 15,
    "3": 50,
  });
  assert.deepEqual(
    result.items.map(({ id }) => id),
    ["4", "2", "1", "3"],
  );
});

test("brewery and shop directories search names while shop locations use a separate filter", () => {
  const breweries: Brewery[] = [
    {
      id: "1",
      name: "新潟酒造",
      name_kana: "ニイガタシュゾウ",
      prefecture: "新潟県",
    },
    {
      id: "2",
      name: "長野酒造",
      name_kana: "ながのしゅぞう",
      prefecture: "長野県",
    },
  ];
  const filters = directoryFilters(
    new URLSearchParams("prefectures=新潟県&kana=か"),
  );
  assert.deepEqual(
    directoryPage("brewery", breweries, filters).items.map((item) => item.id),
    ["1"],
  );
  const shops: Shop[] = [
    {
      id: "1",
      name: "日本酒の店",
      name_kana: "にほんしゅのみせ",
      prefecture: "東京都",
      city: "杉並区",
      latitude: null,
      longitude: null,
      is_active: true,
    },
  ];
  assert.equal(
    directoryPage(
      "shop",
      shops,
      directoryFilters(new URLSearchParams("q=杉並"), "shop"),
    ).count,
    0,
  );
  const shopFilters = directoryFilters(
    new URLSearchParams(
      "q=にほんしゅ&region_prefecture=東京都&region_city=杉並区",
    ),
    "shop",
  );
  assert.equal(directoryPage("shop", shops, shopFilters).count, 1);
  const brandId = "a2f2eec9-6c93-4d6c-8e84-514270101233";
  const combined = {
    ...shopFilters,
    brandId,
    region: { prefecture: "神奈川県", city: "横浜市" },
  };
  const cityShops = [
    { ...shops[0], id: "carrying", prefecture: "神奈川県", city: "横浜市中区" },
    {
      ...shops[0],
      id: "other-shop",
      prefecture: "神奈川県",
      city: "横浜市西区",
    },
    { ...shops[0], id: "other-city", prefecture: "神奈川県", city: "川崎市" },
  ];
  assert.deepEqual(
    directoryFilters(directorySearchParams(combined, "shop"), "shop"),
    combined,
  );
  const carrying = new Set(["carrying", "other-city"]);
  assert.deepEqual(
    directoryPage("shop", cityShops, combined, carrying).items.map(
      (shop) => shop.id,
    ),
    ["carrying"],
  );
  assert.equal(
    directoryPage("shop", cityShops, { ...combined, brandId: undefined }).count,
    2,
  );
  assert.equal(
    directoryPage(
      "shop",
      cityShops,
      { ...combined, region: undefined },
      carrying,
    ).count,
    2,
  );
  const empty = directoryPage("shop", [], { ...filters, page: 999 });
  assert.equal(empty.page, 1);
  assert.equal(empty.items.length, 0);
});

test("shop text stays a name filter until a matching brand is selected", () => {
  const shops: Shop[] = [
    {
      id: "name-match",
      name: "風の森酒店",
      name_kana: "かぜのもり",
      prefecture: "東京都",
      city: "杉並区",
      latitude: null,
      longitude: null,
      is_active: true,
    },
    {
      id: "brand-match",
      name: "山本酒店",
      name_kana: "やまもと",
      prefecture: "東京都",
      city: "杉並区",
      latitude: null,
      longitude: null,
      is_active: true,
    },
    {
      id: "other-region",
      name: "青木酒店",
      name_kana: "あおき",
      prefecture: "神奈川県",
      city: "横浜市",
      latitude: null,
      longitude: null,
      is_active: true,
    },
  ];
  const brands = [
    brand(1, { name: "風の森", name_kana: "かぜのもり" }),
    brand(2, { name: "風鈴", name_kana: "ふうりん" }),
  ];
  assert.deepEqual(
    directoryMatchingBrands(brands, "風の森").map(({ id }) => id),
    ["1"],
  );
  assert.deepEqual(
    directoryMatchingBrands(brands, "かぜのもり").map(({ id }) => id),
    ["1"],
  );
  assert.deepEqual(
    directoryMatchingBrands(brands, "新潟酒造").map(({ id }) => id),
    ["1", "2"],
  );
  assert.deepEqual(
    directoryMatchingBrands(brands, "にいがたしゅぞう").map(({ id }) => id),
    ["1", "2"],
  );
  assert.deepEqual(directoryMatchingBrands(brands, ""), []);
  const filters = directoryFilters(
    new URLSearchParams({
      q: "風の森",
      region_prefecture: "東京都",
      region_city: "杉並区",
    }),
    "shop",
  );
  assert.deepEqual(
    directoryPage("shop", shops, filters).items.map(({ id }) => id),
    ["name-match"],
  );
  assert.deepEqual(
    directoryPage(
      "shop",
      shops,
      { ...filters, query: "", brandId: "1" },
      new Set(["brand-match", "other-region"]),
    ).items.map(({ id }) => id),
    ["brand-match"],
  );
});

test("registration order survives filter URLs and paging for all directories", () => {
  for (const type of ["brand", "brewery", "shop"] as const) {
    const filters = directoryFilters(
      new URLSearchParams("q=酒&prefectures=新潟県&sort=recent&page=2"),
      type,
    );
    assert.equal(filters.sort, "recent");
    assert.deepEqual(
      directoryFilters(directorySearchParams(filters, type), type),
      filters,
    );
  }
});

test("brand registration order uses approval dates and pending creation dates even during search", () => {
  const items = [
    brand(1, {
      name: "酒",
      sakenowa_rank: 1,
      created_at: "2026-10-13T00:00:00Z",
      registered_at: "2026-10-13T00:00:00Z",
    }),
    brand(2, {
      name: "新しい酒",
      created_at: "2026-09-01T00:00:00Z",
      registered_at: "2026-10-14T00:00:00Z",
    }),
    brand(3, {
      name: "申請中の酒",
      registration_status: "pending",
      created_at: "2026-10-15T00:00:00Z",
      registered_at: null,
    }),
  ];
  const filters = directoryFilters(new URLSearchParams("q=酒&sort=recent"));
  assert.deepEqual(
    directoryPage("brand", items, filters).items.map((item) => item.id),
    ["3", "2", "1"],
  );
  assert.deepEqual(
    directoryPage("brand", items, { ...filters, status: "approved" }).items.map(
      (item) => item.id,
    ),
    ["2", "1"],
  );
  assert.deepEqual(
    items.map((item) => item.id),
    ["1", "2", "3"],
  );
});

test("registration order sorts the full brewery and shop catalogs before pagination", () => {
  for (const type of ["brewery", "shop"] as const) {
    const items = Array.from({ length: 35 }, (_, index): Shop => ({
      id: String(index),
      name: `酒${index}`,
      name_kana: `さけ${String(index).padStart(3, "0")}`,
      prefecture: "新潟県",
      city: null,
      latitude: null,
      longitude: null,
      is_active: true,
      created_at: new Date(Date.UTC(2026, 8, index + 1)).toISOString(),
    }));
    const filters = directoryFilters(
      new URLSearchParams("q=酒&prefectures=新潟県&sort=recent"),
      type,
    );
    const first = directoryPage(type, items, filters);
    const second = directoryPage(type, items, { ...filters, page: 2 });
    assert.equal(first.count, 35);
    assert.equal(first.items[0].id, "34");
    assert.equal(first.items[29].id, "5");
    assert.deepEqual(
      second.items.map((item) => item.id),
      ["4", "3", "2", "1", "0"],
    );
  }
});

test("registration date ties are stable and missing dates appear last", () => {
  const items = [
    brand(3, { name_kana: "あ", registered_at: "2026-10-14T00:00:00Z" }),
    brand(1, { name_kana: "あ", registered_at: "2026-10-14T09:00:00+09:00" }),
    brand(2, { name_kana: "い", registered_at: "2026-10-14T00:00:00Z" }),
    brand(4, { name_kana: "あ", created_at: "invalid" }),
    brand(5, { name_kana: "い" }),
  ];
  const filters = directoryFilters(new URLSearchParams("sort=recent"));
  const ids = directoryPage("brand", items, filters).items.map(
    (item) => item.id,
  );
  assert.deepEqual(ids, ["1", "3", "2", "4", "5"]);
  assert.deepEqual(
    directoryPage("brand", [...items].reverse(), filters).items.map(
      (item) => item.id,
    ),
    ids,
  );
});

test("shop brand totals sort the full filtered result before pagination", () => {
  const shops: Shop[] = Array.from({ length: 35 }, (_, index) => ({
    id: String(index),
    name: `酒屋${index}`,
    name_kana: `さけや${String(index).padStart(2, "0")}`,
    prefecture: index === 34 ? "大阪府" : "東京都",
    city: "新宿区",
    created_at:
      index < 2
        ? new Date(Date.UTC(2026, 11, 2 - index)).toISOString()
        : undefined,
    latitude: null,
    longitude: null,
    is_active: true,
  }));
  const filters = directoryFilters(
    new URLSearchParams("region_prefecture=東京都"),
    "shop",
  );
  const counts = { "0": 2, "1": 2, "2": 2, "33": 27, "34": 50 };
  const first = directoryPage("shop", shops, filters, undefined, counts);
  assert.equal(first.count, 34);
  assert.equal(first.items.length, 30);
  assert.deepEqual(
    first.items.slice(0, 4).map(({ id }) => id),
    ["33", "1", "0", "2"],
  );
  assert.equal(filters.sort, "brand-count");
  assert.equal(directorySearchParams(filters, "shop").has("sort"), false);
  const byName = directoryFilters(new URLSearchParams("sort=brand"), "shop");
  assert.equal(directorySearchParams(byName, "shop").get("sort"), "brand");
  assert.equal(
    directoryFilters(new URLSearchParams("sort=brand-count"), "brewery").sort,
    "ranking",
  );
});

test("unranked brands sort by carrying shops after ranked brands", () => {
  const items = [
    brand(1, { name_kana: "あ" }),
    brand(2, { name_kana: "い", sakenowa_area_rank: 6 }),
    brand(3, { name_kana: "う", sakenowa_area_rank: 5 }),
    brand(4, { name_kana: "え", sakenowa_rank: 100 }),
  ];
  const filters = directoryFilters(new URLSearchParams(), "brand");
  assert.deepEqual(
    directoryPage("brand", items, filters, undefined, {
      "1": 5,
      "2": 10,
    }).items.map(({ id }) => id),
    ["4", "3", "2", "1"],
  );
});

test("breweries sort by best ranked brand and then unranked carrying shop totals before pagination", () => {
  const breweries: DirectoryItemByType["brewery"][] = Array.from(
    { length: 35 },
    (_, index) => ({
      id: String(index),
      name: `酒蔵${index}`,
      name_kana: `くら${String(index).padStart(2, "0")}`,
      prefecture: index === 34 ? "新潟県" : "東京都",
    }),
  );
  const ranked = (id: string, rank: Partial<Brand>): Brand => ({
    id,
    name: id,
    name_kana: null,
    brewery_id: null,
    ...rank,
  });
  breweries[31].ranked_brands = [
    ranked("regional-3", { sakenowa_area_rank: 3 }),
  ];
  breweries[32].ranked_brands = [
    ranked("regional-1", { sakenowa_area_rank: 1 }),
  ];
  breweries[33].ranked_brands = [ranked("national-5", { sakenowa_rank: 5 })];
  breweries[34].ranked_brands = [
    ranked("national-10", { sakenowa_rank: 10 }),
    ranked("national-1", { sakenowa_rank: 1 }),
  ];
  breweries[30].ranked_brands = [
    ranked("regional-1-more-carried", { sakenowa_area_rank: 1 }),
  ];

  const filters = directoryFilters(new URLSearchParams(), "brewery");
  assert.equal(filters.sort, "ranking");
  assert.equal(directorySearchParams(filters, "brewery").has("sort"), false);
  assert.deepEqual(
    directoryPage(
      "brewery",
      breweries,
      filters,
      undefined,
      { "regional-1-more-carried": 2 },
      { "0": 1, "28": 50, "29": 100 },
    )
      .items.slice(0, 8)
      .map(({ id }) => id),
    ["34", "33", "30", "32", "31", "29", "28", "0"],
  );
  assert.equal(
    directoryPage("brewery", breweries, {
      ...filters,
      prefectures: new Set(["東京都"]),
    }).items[0].id,
    "33",
  );
  const byName = directoryFilters(new URLSearchParams("sort=brand"), "brewery");
  assert.equal(directorySearchParams(byName, "brewery").get("sort"), "brand");
  assert.equal(directoryPage("brewery", breweries, byName).items[0].id, "0");
});

test("shop region sorting follows geographic prefectures and groups municipalities", () => {
  const shops: Shop[] = [
    ["kyoto", "京都府", "京都市"],
    ["tokyo-b", "東京都", "B市"],
    ["unknown", null, null],
    ["hokkaido", "北海道", "札幌市"],
    ["tokyo-a", "東京都", "A市"],
    ["tokyo-undetermined", "東京都", null],
  ].map(([id, prefecture, city]) => ({
    id: id!,
    name: "試験酒屋",
    name_kana: "しけんさかや",
    prefecture,
    city,
    latitude: null,
    longitude: null,
    is_active: true,
  }));
  const filters = directoryFilters(new URLSearchParams("sort=region"), "shop");
  assert.deepEqual(
    directoryPage("shop", shops, filters).items.map(({ id }) => id),
    [
      "hokkaido",
      "tokyo-a",
      "tokyo-b",
      "tokyo-undetermined",
      "kyoto",
      "unknown",
    ],
  );
});

test("shop directory filters brand-information requests together with region", () => {
  const store: Shop = {
    id: "requesting",
    name: "募集酒店",
    name_kana: "ぼしゅうさけてん",
    prefecture: "千葉県",
    city: "鎌ケ谷市",
    latitude: null,
    longitude: null,
    is_active: true,
    seeking_brand_info: true,
  };
  const shops = [
    store,
    { ...store, id: "not-requesting", seeking_brand_info: false },
    { ...store, id: "other-region", prefecture: "東京都" },
  ];
  const filters = directoryFilters(
    new URLSearchParams("seeking_brand_info=1&region_prefecture=千葉県"),
    "shop",
  );
  assert.equal(
    directorySearchParams(filters, "shop").get("seeking_brand_info"),
    "1",
  );
  assert.deepEqual(
    directoryPage("shop", shops, filters).items.map(({ id }) => id),
    ["requesting"],
  );
});
