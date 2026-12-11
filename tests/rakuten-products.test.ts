import assert from "node:assert/strict";
import test from "node:test";
import router from "../src/cloudflare-router";

test("Rakuten products use server credentials and only return matching affiliate listings", async (t) => {
  const env = {
    ASSETS: { fetch: async () => new Response(null, { status: 404 }) },
    RAKUTEN_APPLICATION_ID: "test-app",
    RAKUTEN_ACCESS_KEY: "test-access",
    RAKUTEN_AFFILIATE_ID: "test-affiliate",
  };
  const link = "https://hb.afl.rakuten.co.jp/hgc/test/";
  const req = new Request(
    "https://example.test/api/rakuten/products?" +
      new URLSearchParams({ brand: "試験銘柄" }),
  );
  const disabled = await router.fetch(req, { ASSETS: env.ASSETS }, undefined);
  assert.deepEqual(await disabled.json(), { products: [] });
  const fetchMock = t.mock.method(
    globalThis,
    "fetch",
    async (url: URL, init?: RequestInit) => {
      assert.equal(url.origin, "https://openapi.rakuten.co.jp");
      assert.equal(url.searchParams.get("genreId"), "100337");
      assert.equal(url.searchParams.get("keyword"), "試験銘柄");
      assert.equal(url.searchParams.get("affiliateId"), "test-affiliate");
      assert.equal(url.searchParams.has("accessKey"), false);
      assert.equal(new Headers(init?.headers).get("accessKey"), "test-access");
      return Response.json({
        items: [
          { itemCode: "other:1", itemName: "別の日本酒", affiliateUrl: link },
          {
            itemCode: "shop:1",
            itemName: "試験銘柄 純米酒",
            affiliateUrl: link,
            mediumImageUrls: ["https://image.rakuten.co.jp/shop/image.jpg"],
          },
          {
            itemCode: "invalid:1",
            itemName: "試験銘柄 純米吟醸",
            affiliateUrl: "https://example.test/other",
          },
        ],
      });
    },
  );
  const responses = await Promise.all([
    router.fetch(req, env, undefined),
    router.fetch(req, env, undefined),
  ]);
  for (const response of responses) {
    assert.equal(response.ok, true);
    assert.deepEqual(await response.json(), {
      products: [
        {
          id: "shop:1",
          name: "試験銘柄 純米酒",
          url: link,
          image: "https://image.rakuten.co.jp/shop/image.jpg",
        },
      ],
    });
  }
  assert.equal(fetchMock.mock.callCount(), 1);
});
