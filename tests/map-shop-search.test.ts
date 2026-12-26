import assert from "node:assert/strict";
import test from "node:test";
import { GET } from "@/lib/browser-api/routes/shops/route";
import { GET as getCards } from "@/lib/browser-api/routes/shops/cards/route";
import { GET as getPreviews } from "@/lib/browser-api/routes/shops/brands/route";

test("map search retrieves at most 200 shops with the exact filtered total", async () => {
  const originalFetch = globalThis.fetch;
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const originalKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.test";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test-key";
  const brandId = "10000000-0000-4000-8000-000000000001";
  let total = 1201;
  let requests = 0;
  let fail = false;
  let prefecture: string | null = null;
  try {
    globalThis.fetch = async (input, init) => {
      requests += 1;
      const url = new URL(String(input));
      assert.equal(url.pathname, "/rest/v1/rpc/search_shops");
      assert.equal(
        url.searchParams.get("select"),
        "id,name,name_kana,prefecture,city,latitude,longitude,is_active,seeking_brand_info",
      );
      assert.equal(url.searchParams.get("limit"), "200");
      assert.equal(url.searchParams.get("order"), "name.asc,id.asc");
      assert.equal(url.searchParams.get("prefecture"), prefecture);
      assert.match(
        new Headers(init?.headers).get("Prefer") ?? "",
        /count=exact/,
      );
      assert.deepEqual(JSON.parse(String(init?.body)), {
        p_brand_id: brandId,
        p_south: 34,
        p_north: 36,
        p_west: 138,
        p_east: 140,
      });
      if (fail)
        return Response.json({ message: "Search failed" }, { status: 400 });
      const shops = Array.from(
        { length: Math.min(total, 200) },
        (_, index) => ({
          id: `shop-${index}`,
          name: `店${index}`,
        }),
      );
      return Response.json(shops, {
        headers: {
          "Content-Range": `${shops.length ? `0-${shops.length - 1}` : "*"}/${total}`,
        },
      });
    };
    const request = () =>
      new Request(
        `https://example.test/api/shops?brand_id=${brandId}&south=34&north=36&west=138&east=140`,
      );
    for (total of [0, 199, 200, 201, 1201]) {
      const response = await GET(request());
      assert.equal(response.status, 200);
      const result = await response.json();
      assert.equal(result.shops.length, Math.min(total, 200));
      assert.equal(result.total, total);
    }
    assert.equal(requests, 5);
    prefecture = "eq.神奈川県";
    const regional = new URL(request().url);
    regional.searchParams.set("prefecture", "神奈川県");
    assert.equal((await GET(new Request(regional))).status, 200);
    assert.equal(requests, 6);
    prefecture = null;
    fail = true;
    const response = await GET(request());
    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), {
      error: "酒屋を検索できませんでした",
    });
  } finally {
    globalThis.fetch = originalFetch;
    if (originalUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
    if (originalKey === undefined)
      delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = originalKey;
  }
});

test("map cards fetch links and ranked previews only for the requested IDs", async (t) => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const fetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = fetch;
    if (url === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = url;
    if (key === undefined)
      delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = key;
  });
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.test";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test-key";
  const id = "10000000-0000-4000-8000-000000000001";
  const empty = "10000000-0000-4000-8000-000000000002";
  const card = { id, official_website_url: "https://shop.test", icon: null };
  const brand = { id: "brand", name: "試験酒", sakenowa_rank: 5 };
  const request = (ids: string) =>
    new Request(`https://example.test/api/shops/cards?ids=${ids}`);
  let calls = 0;
  globalThis.fetch = async (input, init) => {
    calls++;
    const url = new URL(String(input));
    const fields = url.searchParams.get("select") ?? "";
    if (url.pathname === "/rest/v1/shops") {
      assert.equal(url.searchParams.get("id"), `in.(${id})`);
      assert.equal(url.searchParams.get("is_active"), "eq.true");
      assert.match(fields, /official_website_url/);
      assert.match(fields, /icon:shop_icons/);
      return Response.json([card]);
    }
    assert.equal(url.pathname, "/rest/v1/rpc/shop_brand_previews");
    assert.deepEqual(JSON.parse(String(init?.body)), {
      p_shop_ids: [id, empty],
      p_limit: 10,
    });
    assert.match(fields, /id:brand_id,name:brand_name/);
    assert.doesNotMatch(fields, /score|year_month|name_kana/);
    return Response.json([{ shop_id: id, total: "12", ...brand }]);
  };
  assert.equal((await getCards(request("bad"))).status, 400);
  const cards = await getCards(request(`${id},${id}`));
  assert.deepEqual(await cards.json(), { [id]: card });
  const previews = await getPreviews(request(`${id},${empty}`));
  assert.deepEqual(await previews.json(), {
    [id]: { total: 12, brands: [brand] },
    [empty]: { total: 0, brands: [] },
  });
  assert.equal(calls, 2);
});
