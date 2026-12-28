import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import { FootprintRankingList } from "../src/components/footprint-rankings";
import {
  footprintTypes,
  footprintViewSchema,
  isFootprintBot,
  pageRoutes,
  pageTypeForPath,
  type FootprintRank,
} from "../src/lib/footprints";
import type { Brand, Shop } from "../src/lib/types";

test("footprint categories and identifiers are validated and known crawlers are ignored", () => {
  assert.deepEqual(footprintTypes, ["brand", "shop"]);
  for (const userAgent of [
    null,
    "",
    "Googlebot/2.1",
    "bingbot",
    "HeadlessChrome",
    "facebookexternalhit",
  ]) {
    assert.equal(isFootprintBot(userAgent), true);
  }
  assert.equal(isFootprintBot("Mozilla/5.0 Chrome/130.0 Safari/537.36"), false);
  const id = "10000000-0000-4000-8000-000000000001";
  assert.equal(
    footprintViewSchema.safeParse({ type: "brand", id, browserId: id }).success,
    true,
  );
  assert.equal(
    footprintViewSchema.safeParse({ type: "other", id }).success,
    false,
  );
  assert.equal(
    footprintViewSchema.safeParse({ type: "brewery", id }).success,
    true,
  );
  assert.equal(
    footprintViewSchema.safeParse({ type: "shop", id: "new" }).success,
    false,
  );
});

test("only fixed page paths can be recorded without a detail identifier", () => {
  for (const [type, [path]] of Object.entries(pageRoutes)) {
    assert.equal(pageTypeForPath(path), type);
    assert.equal(
      footprintViewSchema.safeParse({ type, id: null }).success,
      true,
    );
  }
  assert.equal(pageTypeForPath("/shops/"), "shops");
  for (const path of ["/admin/analytics", "/shops/id", "/unknown"]) {
    assert.equal(pageTypeForPath(path), null);
  }
  assert.equal(
    footprintViewSchema.safeParse({ type: "shop", id: null }).success,
    false,
  );
  assert.equal(
    footprintViewSchema.safeParse({
      type: "map",
      id: "10000000-0000-4000-8000-000000000001",
    }).success,
    false,
  );
});

test("footprint lists omit view counts and retain navigation and sequential positions", () => {
  const rank: FootprintRank = {
    ranking: "total",
    rank_number: 1,
    id: "first",
    name: "検証銘柄",
    name_kana: null,
    subtitle: null,
    views: 10,
    recent_views: 9,
    previous_views: 0,
    carrying_shop_count: 3,
    sakenowa_rank: null,
    sakenowa_area_rank: null,
    sakenowa_area_name: null,
  };
  const brand: Brand = {
    id: rank.id,
    name: rank.name,
    name_kana: null,
    brewery_id: null,
  };
  const rows = Array.from({ length: 11 }, (_, index) => ({
    rank: { ...rank, id: `brand-${index}`, views: index === 0 ? 10 : 9 },
    item: { ...brand, id: `brand-${index}` },
    relatedCount: 3,
  }));
  const $ = load(
    renderToStaticMarkup(
      createElement(FootprintRankingList, {
        kind: "total",
        type: "brand",
        rows,
      }),
    ),
  );
  assert.deepEqual(
    $(".footprint-position")
      .map((_, element) => $(element).text())
      .get(),
    Array.from({ length: 10 }, (_, index) => String(index + 1)),
  );
  assert.equal($(".footprint-views").length, 0);
  assert.equal($(".directory-related-count").length, 10);
  assert.equal($("a.footprint-shop-action").length, 20);

  const shop: Shop = {
    id: "shop-id",
    name: "検証酒店",
    name_kana: "けんしょうさけてん",
    prefecture: null,
    city: null,
    latitude: null,
    longitude: null,
    is_active: true,
  };
  const shopMarkup = load(
    renderToStaticMarkup(
      createElement(FootprintRankingList, {
        kind: "trend",
        type: "shop",
        rows: [
          {
            rank: { ...rank, ranking: "trend", id: shop.id, recent_views: 12 },
            item: shop,
            relatedCount: 5,
          },
        ],
      }),
    ),
  );
  assert.equal(
    shopMarkup(".footprint-views, .directory-card-footer").length,
    0,
  );
  assert.equal(
    shopMarkup(".directory-card-title-action a").attr("href"),
    "/?shop_id=shop-id",
  );
  assert.equal(shopMarkup(".directory-related-count").text(), "5銘柄");
});
