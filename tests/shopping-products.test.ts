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
  type ShoppingProductsResult,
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

test("public ledger banners are independent of product APIs and follow public visibility", async (t) => {
  const tag = (pid: number) =>
    `<a href="//ck.jp.ap.valuecommerce.com/servlet/referral?sid=123&amp;pid=${pid}" rel="nofollow"><img src="//ad.jp.ap.valuecommerce.com/servlet/gifbanner?sid=123&pid=${pid}" border="0"></a>`;
  const env = {
    ...yahooEnabled,
    MINSAKA_BANNER_728X90: tag(456),
    MINSAKA_BANNER_320X100: tag(789),
  };
  const settings = { show_publicly: true, show_locally: true };
  const mock = mockShoppingFetch(
    t,
    async () => new Response(null, { status: 503 }),
    settings,
  );
  const load = async (scope: string, overrides = {}) => {
    const response = await router.fetch(
      new Request(
        "https://example.test/api/shopping/products?store=yahoo&scope=" + scope,
      ),
      { ...env, ...overrides },
      undefined,
    );
    assert.equal(response.status, 200);
    return (await response.json()) as ShoppingProductsResult;
  };
  const { banners } = await load("banner");
  assert.equal(banners?.desktop?.href, referral.slice(6));
  assert.equal(
    banners?.mobile?.src,
    "//ad.jp.ap.valuecommerce.com/servlet/gifbanner?sid=123&pid=789",
  );
  assert.equal((await load("sakeware")).banners, undefined);
  assert.equal(
    (
      await load("banner", {
        MINSAKA_BANNER_728X90: tag(456).replace(
          "ad.jp.ap.valuecommerce.com",
          "example.test",
        ),
        MINSAKA_BANNER_320X100: tag(789).replace("pid=789", "pid=999"),
      })
    ).banners,
    undefined,
  );
  assert.equal(mock.mock.callCount(), 0);
  const withYahoo = { YAHOO_SHOPPING_CLIENT_ID: "ledger-outage" };
  assert.deepEqual((await load("ledger", withYahoo)).banners, banners);
  settings.show_publicly = false;
  assert.equal((await load("ledger", withYahoo)).banners, undefined);
  assert.equal(mock.mock.callCount(), 1);
});

test("sakeware rotates at midnight in Japan using cached Yahoo offers and existing affiliate settings", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: Date.parse("2026-12-28T14:59:00Z"),
  });
  const env = {
    ...yahooEnabled,
    YAHOO_SHOPPING_CLIENT_ID: "daily-ware-test",
    YAHOO_SHOPPING_AFFILIATE_URL: referral,
  };
  const req = new Request(
    "https://example.test/api/shopping/products?scope=sakeware&store=yahoo",
  );
  const names = [
    "能作 ぐい呑",
    "ガラスのぐい呑み",
    "九谷焼 徳利",
    "津軽びいどろ 盃",
    "錫 片口",
    "酒碗 日本酒 熱燗 器 磁器",
    "電気 酒燗器",
    "一合枡",
    "冷酒グラス",
    "銚子飾り 屠蘇散",
    "交換用の酒燗器部品",
  ];
  const tracked = referral + "&vc_url=" + encodeURIComponent(direct);
  const mock = mockShoppingFetch(t, async (api) => {
    assert.equal(api.searchParams.get("genre_category_id"), "67477");
    assert.equal(api.searchParams.has("query"), false);
    assert.equal(api.searchParams.get("affiliate_id"), referral + "&vc_url=");
    return Response.json({
      hits: [
        ...names.map((name, i) => ({
          code: "shop-" + i,
          name,
          url: tracked,
          price: 1800,
        })),
        { code: "sold-out", name: "お猪口", inStock: false, url: tracked },
        { code: "unsafe", name: "酒器セット", url: "https://example.test" },
      ],
    });
  });
  async function load() {
    const response = await router.fetch(req, env, undefined);
    const data: ShoppingProductsResult = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.products.length, 6);
    assert.equal(new Set(data.products.map((p) => p.sakewareKind)).size, 6);
    for (const product of data.products) {
      assert.ok(names.slice(0, 9).includes(product.name));
      assert.equal(product.affiliate, true);
      assert.equal(product.url, tracked);
      if (product.name.startsWith("酒碗"))
        assert.equal(product.sakewareKind, "酒碗");
    }
    return data.products.map((p) => p.id);
  }
  const first = await load();
  const ledger = await router.fetch(
    new Request(
      "https://example.test/api/shopping/products?scope=ledger&store=yahoo",
    ),
    env,
    undefined,
  );
  assert.equal(ledger.status, 200);
  const catalog: ShoppingProductsResult = await ledger.json();
  assert.equal(catalog.products.length, 9);
  assert.deepEqual(catalog.products.slice(0, 6).map(({ id }) => id), first);
  t.mock.timers.tick(59000);
  assert.deepEqual(await load(), first);
  t.mock.timers.tick(1000);
  assert.notDeepEqual(await load(), first);
  assert.equal(mock.mock.callCount(), 1);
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

test("Satofull keeps named sake gifts and their NAINS tracking pairs separate from Yahoo", async (t) => {
  const env = {
    ...yahooEnabled,
    YAHOO_SHOPPING_CLIENT_ID: "gift-test",
    SATOFULL_PRODUCTS_ENABLED: "true",
    NAINS_PRODUCT_API_TOKEN: "test-web-token",
  };
  const url = new URL(request("自然郷", "大木代吉本店").url);
  url.searchParams.set("include", "satofull");
  const giftPage = "https://www.satofull.jp/products/detail.php?product_id=123";
  const link =
    "https://ck.jp.ap.valuecommerce.com/servlet/referral?vs=123&vp=456&vc_url=" +
    encodeURIComponent(giftPage);
  const pixel =
    "https://ad.jp.ap.valuecommerce.com/servlet/gifbanner?vs=123&vp=456";
  const gift = {
    ecCode: "jbfh4",
    title: "自然郷 SEVEN 純米吟醸・自然郷 BIO 特別純米 飲み比べセット",
    price: 16000,
    imageLarge: { url: "https://www.satofull.jp/images/123.jpg" },
    link,
    pvImg: `<img src="${pixel.replace("&", "&amp;")}" height="1" width="1" Border="0">`,
  };
  const mock = mockShoppingFetch(t, async (api) => {
    if (api.hostname === "shopping.yahooapis.jp")
      return Response.json({
        hits: [
          {
            code: "regular",
            name: "自然郷 純米吟醸 720ml",
            price: 1800,
            url: direct,
          },
          { code: "set", name: gift.title, price: 3400, url: direct },
        ],
      });
    assert.equal(
      api.origin + api.pathname,
      "https://webservice.valuecommerce.ne.jp/productdb/search",
    );
    assert.equal(api.searchParams.get("token"), env.NAINS_PRODUCT_API_TOKEN);
    assert.equal(api.searchParams.get("ec_code"), "jbfh4");
    assert.equal(api.searchParams.get("keyword"), "自然郷");
    assert.equal(api.searchParams.get("format"), "json");
    return Response.json({
      status: "OK",
      items: [
        { ...gift, title: "他銘柄 純米" },
        { ...gift, title: "自然郷 日本酒おまかせセット" },
        { ...gift, title: "自然郷 純米酒の酒粕" },
        { ...gift, ecCode: "other" },
        { ...gift, stock: "なし" },
        { ...gift, pvImg: '<img src="https://example.test/tracker">' },
        { ...gift, link: link.replace("satofull.jp", "example.test") },
        gift,
        gift,
      ],
    });
  });
  const first = await router.fetch(new Request(url), env, undefined);
  const data = await first.json();
  assert.deepEqual(data.stores, ["yahoo", "satofull"]);
  assert.equal(data.store, "yahoo");
  assert.deepEqual(
    data.products.map((p: { id: string }) => p.id),
    ["regular"],
  );
  assert.deepEqual(data.satofullProducts, [
    {
      id: "123",
      name: gift.title,
      affiliate: true,
      url: link,
      price: 16000,
      image: gift.imageLarge.url,
      impressionUrl: pixel,
    },
  ]);
  assert.ok(!JSON.stringify(data).includes(env.NAINS_PRODUCT_API_TOKEN));
  url.searchParams.set("store", "satofull");
  const second = await router.fetch(new Request(url), env, undefined);
  assert.deepEqual((await second.json()).products, data.satofullProducts);
  assert.equal(mock.mock.callCount(), 2);
});

test("missing configuration, no matching gifts and NAINS errors leave Yahoo available", async (t) => {
  const env = {
    ...yahooEnabled,
    YAHOO_SHOPPING_CLIENT_ID: "gift-fallback",
    SATOFULL_PRODUCTS_ENABLED: "true",
  };
  const req = new Request(request("鍋島").url + "&include=satofull");
  const mock = mockShoppingFetch(t, async (api) => {
    if (api.hostname === "shopping.yahooapis.jp")
      return Response.json({
        hits: [{ code: "1", name: "鍋島", url: direct }],
      });
    return Response.json(
      api.searchParams.get("token") === "empty"
        ? { status: "OK", items: [] }
        : { status: "INVALID_TOKEN" },
    );
  });
  for (const token of ["", "empty", "invalid"]) {
    const response = await router.fetch(
      req,
      { ...env, NAINS_PRODUCT_API_TOKEN: token },
      undefined,
    );
    const data = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.products[0].name, "鍋島");
    assert.equal(data.satofullProducts, undefined);
    if (!token) assert.deepEqual(data.stores, ["yahoo"]);
  }
  assert.equal(mock.mock.callCount(), 3);
});

test("Minsaka keeps only matching, in-stock sake sets with valid NAINS links and images", async (t) => {
  const env = {
    ...yahooEnabled,
    YAHOO_SHOPPING_CLIENT_ID: "minsaka-test",
    MINSAKA_PRODUCTS_ENABLED: "true",
    SATOFULL_PRODUCTS_ENABLED: "true",
    NAINS_PRODUCT_API_TOKEN: "shared-web-token",
  };
  const url = new URL(request("米鶴", "米鶴酒造").url);
  url.searchParams.append("include", "satofull");
  url.searchParams.append("include", "minsaka");
  const page = "https://www.minsaka.jp/c/nihonshu/n_type/junmai/4002288";
  const image =
    "https://minsaka.itembox.cloud/product/000/000000000014/000000000014-01.jpg";
  const pixel =
    "https://ad.jp.ap.valuecommerce.com/servlet/gifbanner?vs=123&vp=456";
  const product = {
    ecCode: "j66wb",
    title: "米鶴 飲みくらべ720ml 3本組",
    price: 6000,
    link: referral + "&vc_url=" + encodeURIComponent(page),
    pvImg: `<img src="${pixel}">`,
    imageLarge: { url: image },
  };
  const mock = mockShoppingFetch(t, async (api) => {
    if (api.hostname === "shopping.yahooapis.jp")
      return Response.json({
        hits: [{ code: "regular", name: "米鶴 純米", url: direct }],
      });
    assert.equal(api.searchParams.get("token"), env.NAINS_PRODUCT_API_TOKEN);
    if (api.searchParams.get("ec_code") === "jbfh4")
      return new Response(null, { status: 503 });
    assert.equal(api.searchParams.get("ec_code"), "j66wb");
    assert.equal(api.searchParams.get("keyword"), "米鶴");
    return Response.json({
      status: "OK",
      items: [
        product,
        { ...product, link: product.link.replace("junmai", "junmai_daiginjo") },
        {
          ...product,
          link: product.link.replace("minsaka.jp", "example.test"),
        },
        ...[
          { ecCode: "jbfh4" },
          { stock: 0 },
          { title: "他銘柄 飲み比べ720ml 2本組" },
          { title: "米鶴 日本酒くじ" },
          { title: "米鶴 焼酎 飲みくらべ 3本組" },
          { pvImg: '<img src="https://example.test/pixel">' },
        ].map((changes, i) => ({
          ...product,
          link: product.link + i,
          ...changes,
        })),
      ],
    });
  });
  const response = await router.fetch(new Request(url), env, undefined);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.products[0].id, "regular");
  assert.equal(data.satofullProducts, undefined);
  assert.deepEqual(data.minsakaProducts, [
    {
      id: "4002288",
      name: product.title,
      price: product.price,
      image,
      url: product.link,
      affiliate: true,
      impressionUrl: pixel,
    },
  ]);
  assert.ok(!JSON.stringify(data).includes(env.NAINS_PRODUCT_API_TOKEN));
  const solo = await router.fetch(
    new Request(url),
    {
      ...env,
      SATOFULL_PRODUCTS_ENABLED: "false",
      YAHOO_SHOPPING_PRODUCTS_ENABLED: "false",
    },
    undefined,
  );
  assert.deepEqual((await solo.json()).products, data.minsakaProducts);
  assert.equal(mock.mock.callCount(), 3);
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
