import test from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import {
  groupBrandShops,
  loadBrandShops,
  loadBreweryShops,
  loadBrandShopCounts,
} from "../src/lib/brand-shops";

const brandId = "12958fa6-062a-4b2e-9962-49e859a69b7c";

test("brewery shop search pages unique shops through active available brands", async () => {
  const breweryId = "d72df2b0-51a7-4aee-ac63-5495ec170121";
  let requests = 0;
  const db = client(async (input) => {
    requests++;
    const url = new URL(String(input));
    const params = url.searchParams;
    assert.equal(url.pathname, "/rest/v1/shops");
    assert.match(params.get("select") ?? "", /shop_brands!inner\(brands!inner/);
    assert.equal(params.get("is_active"), "eq.true");
    assert.equal(params.get("shop_brands.is_active"), "eq.true");
    assert.equal(params.get("shop_brands.status"), "eq.available");
    assert.equal(
      params.get("shop_brands.brands.brewery_id"),
      `eq.${breweryId}`,
    );
    assert.equal(params.get("shop_brands.brands.is_active"), "eq.true");
    assert.equal(
      params.get("shop_brands.brands.registration_status"),
      "in.(pending,approved)",
    );
    assert.equal(params.get("order"), "id.asc");
    const rows = Array.from({ length: 1001 }, (_, index) => ({
      ...shops[0],
      id: `shop-${index}`,
      shop_brands: [
        { brands: { brewery_id: breweryId } },
        { brands: { brewery_id: breweryId } },
      ],
    }));
    const offset = Number(params.get("offset"));
    return Response.json(rows.slice(offset, offset + 1000));
  });
  const entries = await loadBreweryShops(
    db,
    breweryId,
    new AbortController().signal,
  );
  assert.equal(entries.length, 1001);
  assert.equal(new Set(entries.map(({ id }) => id)).size, 1001);
  assert.equal(requests, 2);
});

test("brand shop counts batch the page and count only distinct active available shops", async () => {
  const requests: URL[] = [];
  const rows = Array.from({ length: 1001 }, (_, index) => ({
    brand_id: brandId,
    shop_id: `shop-${index}`,
  }));
  rows.push(rows[0]);
  const db = client(async (input) => {
    const url = new URL(String(input));
    requests.push(url);
    const offset = Number(url.searchParams.get("offset"));
    return Response.json(rows.slice(offset, offset + 1000));
  });
  const counts = await loadBrandShopCounts(
    db,
    [brandId, "empty", brandId],
    new AbortController().signal,
  );
  assert.deepEqual(counts, { [brandId]: 1001, empty: 0 });
  assert.equal(requests.length, 2);
  const params = requests[0].searchParams;
  assert.equal(params.get("brand_id"), `in.(${brandId},empty)`);
  assert.equal(params.get("is_active"), "eq.true");
  assert.equal(params.get("status"), "eq.available");
  assert.equal(params.get("shops.is_active"), "eq.true");
  assert.equal(requests[1].searchParams.get("offset"), "1000");
  assert.deepEqual(
    await loadBrandShopCounts(db, [], new AbortController().signal),
    {},
  );
  assert.equal(requests.length, 2);
});

test("brand shop count errors and aborted pages never become zero counts", async () => {
  await assert.rejects(
    loadBrandShopCounts(
      client(async () =>
        Response.json({ message: "unavailable" }, { status: 500 }),
      ),
      [brandId],
      new AbortController().signal,
    ),
    /取扱店舗数を取得できませんでした/,
  );
  const controller = new AbortController();
  const db = client(async () => {
    controller.abort();
    return Response.json([]);
  });
  await assert.rejects(loadBrandShopCounts(db, [brandId], controller.signal), {
    name: "AbortError",
  });
});
const shops = Array.from({ length: 21 }, (_, index) => ({
  id: `shop-${index}`,
  name: `酒屋${index}`,
  prefecture: "長野県",
  city: "松本市",
}));

function client(fetcher: typeof fetch) {
  return createClient("https://example.supabase.co", "public-test-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: fetcher },
  });
}

test("brand shop query only includes active available shops for this brand", async () => {
  let requested: URL | undefined;
  const db = client(async (input) => {
    requested = new URL(String(input));
    return Response.json(shops);
  });
  const entries = await loadBrandShops(
    db,
    brandId,
    new AbortController().signal,
  );
  assert.equal(requested?.pathname, "/rest/v1/shops");
  assert.equal(requested?.searchParams.get("is_active"), "eq.true");
  assert.equal(
    requested?.searchParams.get("shop_brands.brand_id"),
    `eq.${brandId}`,
  );
  assert.equal(requested?.searchParams.get("shop_brands.is_active"), "eq.true");
  assert.equal(
    requested?.searchParams.get("shop_brands.status"),
    "eq.available",
  );
  assert.match(
    requested?.searchParams.get("select") ?? "",
    /shop_brands!inner/,
  );
  assert.match(
    requested?.searchParams.get("select") ?? "",
    /instagram_profile:shop_instagram_profiles\(username,image_url\)/,
  );
  assert.match(
    requested?.searchParams.get("select") ?? "",
    /icon:shop_icons\(image_url,use_image_url\)/,
  );
  assert.equal(requested?.searchParams.get("limit"), "1000");
  assert.equal(requested?.searchParams.get("order"), "id.asc");
  assert.deepEqual(entries, shops);
});

test("brand shops load all pages without a user action or an extra count query", async () => {
  const source = Array.from({ length: 1005 }, (_, index) => ({
    ...shops[0],
    id: `shop-${index}`,
  }));
  const offsets: number[] = [];
  const db = client(async (input) => {
    const params = new URL(String(input)).searchParams;
    const offset = Number(params.get("offset"));
    const limit = Number(params.get("limit"));
    assert.equal(limit, 1000);
    assert.equal(params.has("count"), false);
    offsets.push(offset);
    return Response.json(source.slice(offset, offset + limit));
  });
  const entries = await loadBrandShops(
    db,
    brandId,
    new AbortController().signal,
  );
  assert.deepEqual(entries, source);
  assert.deepEqual(offsets, [0, 1000]);
  const empty = await loadBrandShops(
    client(async () => Response.json([])),
    brandId,
    new AbortController().signal,
  );
  assert.deepEqual(empty, []);
});

test("brand shop failures are not reported as an empty list", async () => {
  const db = client(async () =>
    Response.json({ message: "unavailable" }, { status: 500 }),
  );
  await assert.rejects(
    loadBrandShops(db, brandId, new AbortController().signal),
    /取扱店舗を取得できませんでした/,
  );
});

test("brand shop results are ignored if their page is aborted", async () => {
  const controller = new AbortController();
  const db = client(async () => {
    controller.abort();
    return Response.json(shops);
  });
  await assert.rejects(loadBrandShops(db, brandId, controller.signal), {
    name: "AbortError",
  });
});

test("prefecture groups retain every shop, count them and use geographic order", () => {
  const source = [
    { ...shops[0], id: "kanagawa", prefecture: "神奈川県", city: "横浜市" },
    {
      ...shops[0],
      id: "tokyo-2",
      name: "酒屋2",
      prefecture: "東京都",
      city: "中野区",
    },
    { ...shops[0], id: "unknown", prefecture: null },
    { ...shops[0], id: "hokkaido", prefecture: "北海道" },
    {
      ...shops[0],
      id: "tokyo-1",
      name: "酒屋1",
      prefecture: "東京都",
      city: "中野区",
    },
    { ...shops[0], id: "blank", prefecture: "  " },
  ];
  const groups = groupBrandShops(source);
  assert.deepEqual(
    groups.map((group) => [group.label, group.shops.length]),
    [
      ["北海道", 1],
      ["東京", 2],
      ["神奈川", 1],
      ["所在地未登録", 2],
    ],
  );
  assert.equal(
    groups.reduce((total, group) => total + group.shops.length, 0),
    source.length,
  );
  assert.deepEqual(
    groups[1].shops.map((shop) => shop.id),
    ["tokyo-1", "tokyo-2"],
  );
  assert.equal(source[0].id, "kanagawa");
  assert.deepEqual(groupBrandShops([]), []);
});

test("brand shops follow the requested region and prefecture sequence", () => {
  const expected = [
    ["北海道", "北海道"],
    ["東北", "青森県 秋田県 山形県 岩手県 宮城県 福島県"],
    ["関東", "東京都 神奈川県 埼玉県 千葉県 栃木県 茨城県 群馬県"],
    [
      "中部",
      "愛知県 岐阜県 静岡県 三重県 新潟県 山梨県 長野県 石川県 富山県 福井県",
    ],
    ["関西", "大阪府 兵庫県 京都府 滋賀県 奈良県 和歌山県"],
    [
      "中国・四国",
      "岡山県 広島県 鳥取県 島根県 山口県 香川県 徳島県 愛媛県 高知県",
    ],
    ["九州・沖縄", "福岡県 佐賀県 長崎県 熊本県 大分県 宮崎県 鹿児島県 沖縄県"],
  ].flatMap(([region, names]) =>
    names.split(" ").map((prefecture) => ({ region, prefecture })),
  );
  const grouped = groupBrandShops(
    [...expected].reverse().map(({ prefecture }) => ({
      ...shops[0],
      id: prefecture,
      prefecture,
    })),
  );
  assert.deepEqual(
    grouped.map(({ region, prefecture }) => ({ region, prefecture })),
    expected,
  );
});

test("a later page failure does not silently return incomplete prefecture groups", async () => {
  const db = client(async (input) =>
    Number(new URL(String(input)).searchParams.get("offset")) === 0
      ? Response.json(
          Array.from({ length: 1000 }, (_, index) => ({
            ...shops[0],
            id: `shop-${index}`,
          })),
        )
      : Response.json({ message: "unavailable" }, { status: 500 }),
  );
  await assert.rejects(
    loadBrandShops(db, brandId, new AbortController().signal),
    /取扱店舗を取得できませんでした/,
  );
});
