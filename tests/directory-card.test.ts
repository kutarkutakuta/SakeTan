import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import { ShopListCard } from "../src/components/home/shop-list-card";
import { DirectoryCard } from "../src/components/directory-card";
import type { Brand, Brewery, Shop } from "../src/lib/types";

const brewery: Brewery = {
  id: "brewery-id",
  name: "試験酒造",
  name_kana: "しけんしゅぞう",
  prefecture: "長野県",
};
const brand: Brand = {
  id: "brand-id",
  name: "試験の酒",
  name_kana: "しけんのさけ",
  brewery_id: brewery.id,
  breweries: brewery,
  registration_status: "pending",
};

test("brand cards retain the pending badge, reading and non-link shop count", () => {
  const $ = load(
    renderToStaticMarkup(
      createElement(DirectoryCard, {
        type: "brand",
        item: brand,
        returnTo: "/brands?prefectures=長野県",
        relatedCount: 0,
        error: false,
        onFilterChange: () => undefined,
      }),
    ),
  );
  assert.equal($("article > .directory-pending-badge").text().trim(), "申請中");
  assert.equal($(".brand-item-kana").text(), "しけんのさけ");
  assert.equal($(".directory-related-count").text(), "取扱 0店");
  assert.equal($("a.directory-related-count").length, 0);
  const href = new URL(
    $(".brand-name-link").attr("href")!,
    "https://example.test",
  );
  assert.equal(href.pathname, "/brands/brand-id");
  const breweryLink = $(".brand-item-meta a.directory-brewery-link");
  assert.equal(breweryLink.text(), brewery.name);
  const breweryHref = new URL(
    breweryLink.attr("href")!,
    "https://example.test",
  );
  assert.equal(breweryHref.pathname, "/breweries/brewery-id");
  assert.equal(
    breweryHref.searchParams.get("return_to"),
    "/brands?prefectures=長野県",
  );
  assert.equal(
    href.searchParams.get("return_to"),
    "/brands?prefectures=長野県",
  );
});

test("shop cards keep their count separate from the name and reading", () => {
  const shop: Shop = {
    id: "shop-id",
    name: "試験酒店",
    name_kana: "しけんさけてん",
    prefecture: "長野県",
    city: "長野市",
    latitude: null,
    longitude: null,
    is_active: true,
    seeking_brand_info: true,
    official_website_url: "https://example.com/shop",
    social_urls: ["https://www.instagram.com/test-shop/"],
    google_place_id: "test-shop-place-id",
  };
  const $ = load(
    renderToStaticMarkup(
      createElement(DirectoryCard, {
        type: "shop",
        item: shop,
        returnTo: "/shops?page=2",
        relatedCount: 122,
        error: false,
        onFilterChange: () => undefined,
      }),
    ),
  );
  assert.equal(
    $(
      ".directory-shop-item .directory-shop-art > .directory-shop-count > .directory-related-count",
    ).text(),
    "122銘柄",
  );
  assert.equal(
    $(".directory-shop-count > .shop-brand-info-notice.compact").attr(
      "aria-label",
    ),
    "銘柄情報を教えてください！",
  );
  assert.equal($(".brand-item-name .directory-related-count").length, 0);
  assert.equal($(".brand-item-name .master-external-links").length, 0);
  assert.equal(
    $(".brand-item-meta .master-external-links a").attr("href"),
    shop.official_website_url,
  );
  const links = $(".brand-item-meta .master-external-links a");
  assert.deepEqual(
    links.map((_, link) => $(link).attr("data-link-kind")).get(),
    ["website", "instagram", "maps"],
  );
  const mapsLink = links.last();
  assert.equal(mapsLink.find(".lucide-external-link").length, 1);
  assert.equal(mapsLink.attr("target"), "_blank");
  assert.equal(
    new URL(mapsLink.attr("href")!).searchParams.get("query_place_id"),
    shop.google_place_id,
  );
  assert.equal($(".brand-item-kana").text(), "しけんさけてん");
});

test("brewery cards show linked brand names without brand readings", () => {
  const $ = load(
    renderToStaticMarkup(
      createElement(DirectoryCard, {
        type: "brewery",
        item: brewery,
        returnTo: "/breweries?q=試験",
        breweryBrands: [
          {
            id: brand.id,
            name: brand.name,
            name_kana: brand.name_kana,
            brewery_id: brewery.id,
            sakenowa_rank: 12,
          },
        ],
        error: false,
        onFilterChange: () => undefined,
      }),
    ),
  );
  assert.equal(
    $(".directory-brewery-item > .directory-brewery-brands").text(),
    brand.name,
  );
  assert.equal($(".directory-brewery-brands .brand-item-kana").length, 0);
  const tag = $(".directory-brewery-brands a.brand-tag");
  assert.equal(tag.attr("data-ranking"), "national-top");
  const href = new URL(tag.attr("href")!, "https://example.test");
  assert.equal(href.searchParams.get("return_to"), "/breweries?q=試験");
});

test("missing related data is not shown as zero or an empty brand list", () => {
  for (const error of [false, true]) {
    const common = {
      returnTo: "/brands",
      error,
      onFilterChange: () => undefined,
    };
    const count = load(
      renderToStaticMarkup(
        createElement(DirectoryCard, { ...common, type: "brand", item: brand }),
      ),
    );
    assert.equal(
      count(".directory-related-count").text(),
      error ? "取扱 不明" : "取扱 確認中",
    );
    const names = load(
      renderToStaticMarkup(
        createElement(DirectoryCard, {
          ...common,
          type: "brewery",
          item: brewery,
        }),
      ),
    );
    assert.equal(
      names(".directory-brewery-brands-status").text(),
      error ? "銘柄を取得できませんでした" : "銘柄を確認中…",
    );
  }
  const $ = load(
    renderToStaticMarkup(
      createElement(DirectoryCard, {
        type: "brewery",
        item: brewery,
        returnTo: "/breweries",
        error: false,
        breweryBrands: [],
        onFilterChange: () => undefined,
      }),
    ),
  );
  assert.equal($(".directory-brewery-brands-status").text(), "登録銘柄なし");
});

test("brewery artwork follows the configured source even when Instagram has an image", () => {
  const instagram = "https://cdninstagram.com/brand.png";
  const registered = "https://example.com/logo.png";
  for (const [useImageUrl, hasInstagram, expected] of [
    [false, true, [instagram]],
    [false, false, []],
    [true, true, [registered]],
    [true, false, [registered]],
  ] as const) {
    const item: Brewery = {
      ...brewery,
      social_urls: ["https://www.instagram.com/testbrewery/"],
      instagram_profile: hasInstagram
        ? { username: "testbrewery", image_url: instagram }
        : null,
      icon: { image_url: registered, use_image_url: useImageUrl },
    };
    const $ = load(
      renderToStaticMarkup(
        createElement(DirectoryCard, {
          type: "brewery",
          item,
          returnTo: "/breweries",
          error: false,
          onFilterChange: () => undefined,
        }),
      ),
    );
    assert.deepEqual(
      $(".instagram-profile-thumbnail img")
        .map((_, image) => $(image).attr("src"))
        .get(),
      expected,
    );
  }
});

test("footprint directory cards retain profile artwork and display view counts", () => {
  const image = "https://cdninstagram.com/profile.png";
  const profile = {
    social_urls: ["https://www.instagram.com/testbrewery/"],
    instagram_profile: { username: "testbrewery", image_url: image },
  };
  const withProfile = { ...brewery, ...profile };
  const shop: Shop = {
    id: "shop-id",
    name: "試験酒店",
    name_kana: "しけんさけてん",
    prefecture: "長野県",
    city: "長野市",
    latitude: null,
    longitude: null,
    is_active: true,
    ...profile,
  };
  for (const [type, item] of [
    ["brand", { ...brand, breweries: withProfile }],
    ["shop", shop],
  ] as const) {
    const $ = load(
      renderToStaticMarkup(
        createElement(DirectoryCard, {
          type,
          item,
          returnTo: "/footprints",
          relatedCount: 12,
          titleAction:
            type === "shop"
              ? createElement("a", { href: "/?shop_id=shop-id" }, "地図で確認")
              : undefined,
          footer: "20 閲覧",
          error: false,
        }),
      ),
    );
    assert.equal($(`.directory-${type}-item`).length, 1);
    assert.equal($(".instagram-profile-thumbnail img").attr("src"), image);
    assert.equal($(".directory-card-footer").text(), "20 閲覧");
    assert.equal($(".brand-item-meta button").length, 0);
    assert.equal($(".directory-brewery-brands-status").length, 0);
    const href = new URL(
      $(".brand-name-link").attr("href")!,
      "https://example.test",
    );
    assert.equal(href.searchParams.get("return_to"), "/footprints");
    if (type === "brand")
      assert.equal($(".directory-related-count").text(), "取扱 12店");
    if (type === "shop") {
      assert.equal($(".directory-related-count").text(), "12銘柄");
      assert.equal(
        $(".directory-card-title-action > a[href='/?shop_id=shop-id']").text(),
        "地図で確認",
      );
    }
  }
});

test("map shop cards show the shared bare-foot badge for visited stores only", () => {
  const shop: Shop = {
    id: "visited-shop",
    name: "試験酒店",
    name_kana: "しけんさけてん",
    prefecture: "長野県",
    city: "長野市",
    latitude: 36.6,
    longitude: 138.2,
    is_active: true,
  };
  const noop = () => undefined;
  const render = (visited: boolean) =>
    load(
      renderToStaticMarkup(
        createElement(ShopListCard, {
          shop,
          shopHref: "/shops/visited-shop",
          visited,
          brandCount: 0,
          commentOpen: false,
          expanded: false,
          commentCount: 0,
          loading: false,
          selected: false,
          onBrandSelect: noop,
          onCommentToggle: noop,
          onHighlight: noop,
          onSelect: noop,
          onShopNavigate: noop,
          onToggleBrands: noop,
        }),
      ),
    );
  const visited = render(true);
  assert.equal(visited(".shop-visited-icon").text().trim(), "");
  assert.equal(visited(".shop-visited-icon").attr("aria-label"), "訪問済み");
  assert.equal(
    visited(".shop-card-brand-count > .shop-visited-icon")
      .next()
      .hasClass("shop-card-count-dot"),
    true,
  );
  assert.equal(visited(".shop-visited-icon svg circle").length, 10);
  assert.equal(visited(".shop-visited-icon svg").attr("height"), "19");
  assert.equal(render(false)(".shop-visited-icon").length, 0);
});
