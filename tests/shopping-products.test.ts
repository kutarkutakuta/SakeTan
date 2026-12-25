import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BrandShoppingProducts } from "../src/components/brand-shopping-products";
import router from "../src/cloudflare-router";

const assets = {
  ASSETS: { fetch: async () => new Response(null, { status: 404 }) },
};
const direct = "https://store.shopping.yahoo.co.jp/test-shop/item.html";
const referral =
  "https://ck.jp.ap.valuecommerce.com/servlet/referral?sid=123&pid=456";
const yahooEnabled = {
  ...assets,
  YAHOO_SHOPPING_PRODUCTS_ENABLED: "true",
};

function request(brand: string, brewery?: string) {
  const params = new URLSearchParams({ brand });
  if (brewery) params.set("brewery", brewery);
  return new Request("https://example.test/api/shopping/products?" + params);
}

test("the product section waits for a configured store before being displayed", () => {
  const brand = "作";
  const brewery = "清水清三郎商店";
  const html = renderToStaticMarkup(
    createElement(BrandShoppingProducts, { brand, brewery }),
  );
  assert.equal(html, "");
});

test("brewery shopping includes the brewery name even for a longer brand name", async (t) => {
  const env = { ...yahooEnabled, YAHOO_SHOPPING_CLIENT_ID: "brewery-app" };
  const url = new URL(request("試験銘柄", "試験酒造").url);
  url.searchParams.set("scope", "brewery");
  const fetchMock = t.mock.method(globalThis, "fetch", async (url: URL) => {
    assert.equal(url.searchParams.get("query"), "試験銘柄 試験酒造");
    return Response.json({
      hits: [{ code: "test", name: "試験銘柄 純米酒", url: direct }],
    });
  });
  const response = await router.fetch(new Request(url), env, undefined);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).products.length, 1);
  assert.equal(fetchMock.mock.callCount(), 1);
});

test("Yahoo! shopping returns tracked, matching products and coalesces identical lookups", async (t) => {
  const env = {
    ...yahooEnabled,
    YAHOO_SHOPPING_CLIENT_ID: "test-app",
    YAHOO_SHOPPING_AFFILIATE_URL: referral,
  };
  const req = request("作", "清水清三郎商店");
  const tracked = referral + "&vc_url=" + encodeURIComponent(direct);
  const fetchMock = t.mock.method(globalThis, "fetch", async (url: URL) => {
    assert.equal(url.origin, "https://shopping.yahooapis.jp");
    assert.equal(url.pathname, "/ShoppingWebService/V3/itemSearch");
    assert.equal(url.searchParams.get("appid"), "test-app");
    assert.equal(url.searchParams.get("query"), "作 清水清三郎商店");
    assert.equal(url.searchParams.get("genre_category_id"), "1359");
    assert.equal(url.searchParams.get("in_stock"), "true");
    assert.equal(url.searchParams.get("affiliate_type"), "vc");
    assert.equal(url.searchParams.get("affiliate_id"), referral + "&vc_url=");
    return Response.json({
      hits: [
        { code: "other", name: "別の日本酒", url: tracked },
        { code: "sold-out", name: "作 吟醸酒", url: tracked, inStock: false },
        {
          code: "invalid",
          name: "作 純米吟醸",
          url: referral + "&vc_url=https%3A%2F%2Fexample.test%2F",
        },
        {
          code: "other-account",
          name: "作 純米吟醸",
          url: tracked.replace("sid=123", "sid=789"),
        },
        {
          code: "test",
          name: "作 純米酒",
          url: tracked.replace("https:", "http:"),
          image: { medium: "https://item-shopping.c.yimg.jp/i/g/test" },
          price: 2200,
        },
      ],
    });
  });
  const responses = await Promise.all([
    router.fetch(req, env, undefined),
    router.fetch(req, env, undefined),
  ]);
  for (const response of responses) {
    assert.equal(response.ok, true);
    assert.deepEqual(await response.json(), {
      stores: ["yahoo"],
      store: "yahoo",
      products: [
        {
          id: "test",
          name: "作 純米酒",
          url: tracked,
          affiliate: true,
          image: "https://item-shopping.c.yimg.jp/i/g/test",
          price: 2200,
        },
      ],
    });
  }
  assert.equal(fetchMock.mock.callCount(), 1);
});

test("Yahoo! shopping supports ordinary links and an unconfigured fallback", async (t) => {
  const req = request("試験銘柄");
  const fetchMock = t.mock.method(globalThis, "fetch", async (url: URL) => {
    assert.equal(url.searchParams.get("query"), "試験銘柄");
    assert.equal(url.searchParams.has("affiliate_id"), false);
    return Response.json({
      hits: [{ code: "test", name: "試験銘柄 純米酒", url: direct }],
    });
  });
  const disabled = await router.fetch(
    req,
    {
      ...assets,
      YAHOO_SHOPPING_CLIENT_ID: "ordinary-app",
      RAKUTEN_APPLICATION_ID: "rakuten-app",
      RAKUTEN_ACCESS_KEY: "rakuten-access",
    },
    undefined,
  );
  assert.deepEqual(await disabled.json(), {
    stores: [],
    store: null,
    products: [],
  });
  assert.equal(fetchMock.mock.callCount(), 0);

  const response = await router.fetch(
    req,
    { ...yahooEnabled, YAHOO_SHOPPING_CLIENT_ID: "ordinary-app" },
    undefined,
  );
  assert.deepEqual(await response.json(), {
    stores: ["yahoo"],
    store: "yahoo",
    products: [
      { id: "test", name: "試験銘柄 純米酒", url: direct, affiliate: false },
    ],
  });
});

test("provider errors leave the search-link fallback available and temporarily suppress retries", async (t) => {
  const env = { ...yahooEnabled, YAHOO_SHOPPING_CLIENT_ID: "rate-limited-app" };
  const req = request("試験銘柄");
  const fetchMock = t.mock.method(
    globalThis,
    "fetch",
    async () => new Response(null, { status: 429 }),
  );
  for (let i = 0; i < 2; i++) {
    const response = await router.fetch(req, env, undefined);
    assert.equal(response.status, 502);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.deepEqual(await response.json(), {
      stores: ["yahoo"],
      store: "yahoo",
      products: [],
    });
  }
  assert.equal(fetchMock.mock.callCount(), 1);
});

test("both stores can be enabled, and Rakuten loads only when selected", async (t) => {
  const env = {
    ...yahooEnabled,
    YAHOO_SHOPPING_CLIENT_ID: "two-stores-yahoo",
    RAKUTEN_PRODUCTS_ENABLED: "true",
    RAKUTEN_APPLICATION_ID: "test-rakuten",
    RAKUTEN_ACCESS_KEY: "rakuten-access",
    RAKUTEN_AFFILIATE_ID: "rakuten-affiliate",
  };
  const affiliateUrl = "https://hb.afl.rakuten.co.jp/hgc/example/";
  const fetchMock = t.mock.method(
    globalThis,
    "fetch",
    async (url: URL, init?: RequestInit) => {
      if (url.hostname === "shopping.yahooapis.jp")
        return Response.json({ hits: [] });
      assert.equal(url.hostname, "openapi.rakuten.co.jp");
      assert.equal(url.searchParams.get("applicationId"), "test-rakuten");
      assert.equal(url.searchParams.get("affiliateId"), "rakuten-affiliate");
      assert.equal(url.searchParams.get("keyword"), "試験銘柄 試験酒造");
      assert.equal(url.searchParams.get("genreId"), "100337");
      assert.equal(url.searchParams.has("accessKey"), false);
      assert.equal(
        new Headers(init?.headers).get("accessKey"),
        "rakuten-access",
      );
      return Response.json({
        items: [
          {
            itemCode: "example:1",
            itemName: "試験銘柄 純米酒",
            itemPrice: 1800,
            affiliateUrl,
          },
        ],
      });
    },
  );

  const url = new URL(request("試験銘柄", "試験酒造").url);
  url.searchParams.set("scope", "brewery");
  const first = await router.fetch(new Request(url), env, undefined);
  assert.deepEqual(await first.json(), {
    stores: ["yahoo", "rakuten"],
    store: "yahoo",
    products: [],
  });
  assert.equal(fetchMock.mock.callCount(), 1);

  url.searchParams.set("store", "rakuten");
  const second = await router.fetch(new Request(url), env, undefined);
  assert.deepEqual(await second.json(), {
    stores: ["yahoo", "rakuten"],
    store: "rakuten",
    products: [
      {
        id: "example:1",
        name: "試験銘柄 純米酒",
        price: 1800,
        url: affiliateUrl,
        affiliate: true,
      },
    ],
  });
  assert.equal(fetchMock.mock.callCount(), 2);

  const independent = await router.fetch(
    new Request(url),
    {
      ...env,
      YAHOO_SHOPPING_PRODUCTS_ENABLED: "false",
    },
    undefined,
  );
  assert.deepEqual((await independent.json()).stores, ["rakuten"]);
});
