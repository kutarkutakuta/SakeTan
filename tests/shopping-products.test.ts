import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BrandShoppingProducts } from "../src/components/brand-shopping-products";
import router from "../src/cloudflare-router";
import { shoppingProducts } from "../src/lib/shopping-products";
import {
  rankingShoppingCandidates,
  rankingShoppingCards,
} from "../src/lib/ranking-shopping";
import {
  cheapestShoppingProducts,
  shoppingProductDetails,
} from "../src/lib/shopping-product-search";

const assets = {
  ASSETS: { fetch: async () => new Response(null, { status: 404 }) },
};
const direct = "https://store.shopping.yahoo.co.jp/test-shop/item.html";
const referral =
  "https://ck.jp.ap.valuecommerce.com/servlet/referral?sid=123&pid=456";

test("ranking ads rotate daily, deduplicate the ranking and put deprioritized brands last", () => {
  const brands = ["新政", "鍋島", "赤武", "新政", "栄光冨士"].map((name) => ({
    name,
  }));
  const day = "2026-12-25";
  const candidates = rankingShoppingCandidates(brands, [" 新政 "], day);
  assert.deepEqual(
    rankingShoppingCandidates(brands, ["新政"], day),
    candidates,
  );
  assert.equal(candidates.length, 4);
  assert.equal(candidates.at(-1)?.name, "新政");
});

test("ranking cards prefer regular brands, use distinct brands first, and fill at most six slots", () => {
  const group = (brand: string, count: number) => ({
    brand,
    products: Array.from({ length: count }, (_, index) => ({
      id: `${brand}-${index}`,
      name: brand,
      affiliate: false,
      url: direct,
    })),
  });
  const lower = new Set(["新政"]);
  const premium = group("新政", 3);
  const regular = group("赤武", 3);
  const other = group("鍋島", 1);
  assert.deepEqual(
    rankingShoppingCards(
      [premium, regular, other, group("栄光冨士", 3)],
      lower,
    ).map(({ product }) => product.id),
    ["赤武-0", "鍋島-0", "栄光冨士-0", "赤武-1", "栄光冨士-1", "新政-0"],
  );
  assert.deepEqual(
    rankingShoppingCards([premium, group("鍋島", 0), regular], lower).map(
      ({ product }) => product.id,
    ),
    ["赤武-0", "赤武-1", "新政-0", "新政-1", "赤武-2", "新政-2"],
  );
  assert.equal(rankingShoppingCards([group("赤武", 7)], lower).length, 6);
  assert.deepEqual(
    rankingShoppingCards([premium, regular, other], lower, 12).map(
      ({ product }) => product.id,
    ),
    ["赤武-0", "鍋島-0", "赤武-1", "新政-0", "新政-1", "赤武-2", "新政-2"],
  );
});

test("sake cards extract the grade and bottle size without interpreting other numbers as a volume", () => {
  assert.deepEqual(
    shoppingProductDetails("鍋島 純米 大吟醸 山田錦 35 １８００ｍＬ"),
    { kind: "純米大吟醸", volume: "1,800 mL" },
  );
  assert.deepEqual(shoppingProductDetails("生原酒 鍋島 特別純米 一升瓶 1.8L"), {
    kind: "特別純米",
    volume: "1,800 mL",
  });
  assert.deepEqual(shoppingProductDetails("鍋島 純米吟醸 720ml または 1.8L"), {
    kind: "純米吟醸",
    volume: undefined,
  });
});

test("only comparable bottles are combined and a cheaper listing can replace an earlier one", () => {
  const products = [
    { id: "standard", name: "赤武 純米酒 1800ml", price: 3740 },
    { id: "fresh", name: "赤武 純米酒 NEWBORN 生酒 1800ml", price: 3900 },
    { id: "small", name: "赤武 純米酒 720ml", price: 1800 },
    { id: "set", name: "赤武 純米酒 1800ml×2本", price: 3200 },
    { id: "unknown-kind", name: "赤武 F 1800ml", price: 3190 },
    { id: "fresh-cheap", name: "赤武 純米 NEWBORN 生酒 1.8L", price: 3740 },
    { id: "standard-cheap", name: "赤武 純米 1.8L", price: 3520 },
    { id: "unpriced", name: "赤武 純米 1800ml" },
  ].map((product) => ({ ...product, url: direct, affiliate: false }));

  assert.deepEqual(
    cheapestShoppingProducts(products).map(({ id }) => id),
    ["standard-cheap", "fresh-cheap", "small", "set", "unknown-kind"],
  );
});

const yahooEnabled = {
  ...assets,
  NEXT_PUBLIC_SUPABASE_URL: "https://database.example.test",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
  YAHOO_SHOPPING_PRODUCTS_ENABLED: "true",
};

function mockShoppingFetch(
  t: TestContext,
  provider: (url: URL, init?: RequestInit) => Promise<Response>,
  settings = { show_publicly: true, show_locally: true },
) {
  const mockProvider = t.mock.fn(provider);
  t.mock.method(globalThis, "fetch", async (url: URL, init?: RequestInit) => {
    if (url.origin === yahooEnabled.NEXT_PUBLIC_SUPABASE_URL) {
      assert.equal(url.pathname, "/rest/v1/shopping_ad_settings");
      return Response.json([settings]);
    }
    return mockProvider(url, init);
  });
  return mockProvider;
}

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

test("local shopping stays enabled while public visibility follows the saved setting", async (t) => {
  const env = { ...yahooEnabled, YAHOO_SHOPPING_CLIENT_ID: "visibility-app" };
  const settings = { show_publicly: false, show_locally: false };
  const fetchMock = mockShoppingFetch(
    t,
    async () => Response.json({ hits: [] }),
    settings,
  );
  const req = request("試験銘柄");
  assert.deepEqual(
    (await (await router.fetch(req, env, undefined)).json()).stores,
    [],
  );
  assert.equal(fetchMock.mock.callCount(), 0);
  assert.deepEqual(
    (await (await shoppingProducts(req, env, true)).json()).stores,
    ["yahoo"],
  );
  assert.equal(fetchMock.mock.callCount(), 1);
  settings.show_publicly = true;
  assert.deepEqual(
    (await (await router.fetch(req, env, undefined)).json()).stores,
    ["yahoo"],
  );
  assert.equal(fetchMock.mock.callCount(), 1);
});

test("shopping availability can be checked without a ranked brand or provider search", async (t) => {
  const fetchMock = mockShoppingFetch(t, async () => {
    throw new Error("Availability must not search the shop");
  });
  const response = await router.fetch(
    new Request(
      "https://example.test/api/shopping/products?scope=availability",
    ),
    { ...yahooEnabled, YAHOO_SHOPPING_CLIENT_ID: "availability-app" },
    undefined,
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    stores: ["yahoo"],
    store: "yahoo",
    products: [],
  });
  assert.equal(fetchMock.mock.callCount(), 0);
});

test("brewery shopping includes the brewery name even for a longer brand name", async (t) => {
  const env = { ...yahooEnabled, YAHOO_SHOPPING_CLIENT_ID: "brewery-app" };
  const url = new URL(request("試験銘柄", "試験酒造").url);
  url.searchParams.set("scope", "brewery");
  const fetchMock = mockShoppingFetch(t, async (url) => {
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

test("detail shopping can expand beyond six cards using the same provider lookup", async (t) => {
  const env = { ...yahooEnabled, YAHOO_SHOPPING_CLIENT_ID: "detail-page-app" };
  const req = request("試験銘柄");
  const detail = new URL(req.url);
  detail.searchParams.set("view", "detail");
  const fetchMock = mockShoppingFetch(t, async (url) => {
    assert.equal(url.searchParams.get("results"), "12");
    return Response.json({
      hits: Array.from({ length: 12 }, (_, index) => ({
        code: `item-${index}`,
        name: `試験銘柄 ${index}`,
        url: direct,
      })),
    });
  });
  const standard = await router.fetch(req, env, undefined);
  const expanded = await router.fetch(new Request(detail), env, undefined);
  assert.equal((await standard.json()).products.length, 6);
  assert.equal((await expanded.json()).products.length, 12);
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
  const fetchMock = mockShoppingFetch(t, async (url) => {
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
        {
          code: "lottery",
          name: "【日本酒くじ】作・鍋島が当たる",
          url: tracked,
        },
        {
          code: "mystery-box",
          name: "福袋 作 720ml 銘柄おまかせ",
          url: tracked,
        },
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
  const fetchMock = mockShoppingFetch(t, async (url) => {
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
  const fetchMock = mockShoppingFetch(
    t,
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
  const fetchMock = mockShoppingFetch(
    t,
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
            itemCode: "example:lottery",
            itemName: "試験銘柄が当たる日本酒ガチャ",
            itemPrice: 1000,
            affiliateUrl,
          },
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
