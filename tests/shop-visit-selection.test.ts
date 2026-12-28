import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import { ShopBrandList } from "../src/components/shop-brand-list";
import { ShopComments } from "../src/components/shop-comments";
import { ShopVisitEditor } from "../src/components/shop-visit-editor";
import {
  ledgerStampMessage,
  SHOP_COMMENT_MAX_LENGTH,
} from "../src/lib/shop-post-content";
import { PublicFootprints } from "../src/components/public-footprints";
import { RecordedBrands } from "../src/components/recorded-brands";
import { ToastProvider } from "../src/components/toast-provider";
import type { ShopBrand } from "../src/lib/types";

test("public ledger uses directory search, region and visit filter controls without popular brands", () => {
  const $ = load(renderToStaticMarkup(createElement(PublicFootprints)));
  assert.equal(
    $(".brand-list-search input").attr("aria-label"),
    "酒屋・銘柄・酒蔵・コメントで検索",
  );
  assert.equal($(".shop-brand-filter-dialog").length, 1);
  assert.equal(
    $(".directory-explore-picker button").first().text(),
    "地域から",
  );
  assert.doesNotMatch($(".directory-explore-picker").text(), /人気銘柄から/);
  assert.equal($(".directory-explore-picker button").length, 1);
  assert.equal($(".shop-brand-filter-trigger").hasClass("is-active"), true);
  assert.equal($(".filter-selected").length, 0);
  assert.deepEqual(
    $(".public-footprint-filter-options label")
      .map((_, label) => $(label).text())
      .get(),
    ["銘柄あり", "管理メッセージは除く"],
  );
  assert.deepEqual(
    $(".public-footprint-filter-options input[type=checkbox]:checked")
      .map((_, input) => $(input).attr("name"))
      .get(),
    ["excludeAdmin"],
  );
});

const relation: ShopBrand = {
  id: "relation-id",
  shop_id: "shop-id",
  brand_id: "brand-id",
  status: "available",
  is_active: true,
  first_seen_at: null,
  last_seen_at: null,
  brands: {
    id: "brand-id",
    name: "試験の酒",
    name_kana: "しけんのさけ",
    brewery_id: "brewery-id",
    sakenowa_rank: 1,
    breweries: {
      id: "brewery-id",
      name: "試験酒造",
      name_kana: "しけんしゅぞう",
      prefecture: "長野県",
    },
  },
};

test("the ordinary shop brand list becomes the visit picker without losing its brand artwork or rank", () => {
  const props = { items: [relation], shopId: relation.shop_id };
  const ordinary = load(
    renderToStaticMarkup(createElement(ShopBrandList, props)),
  );
  assert.equal(ordinary(".visit-brand-checkbox").length, 0);
  assert.ok(
    ordinary("a.brand-name-link").attr("href")?.startsWith("/brands/brand-id?"),
  );

  const selected = load(
    renderToStaticMarkup(
      createElement(ShopBrandList, {
        ...props,
        purchases: {
          past: false,
          onModeChange: () => undefined,
          selected: new Set([relation.brand_id]),
          pending: new Set<string>(),
          disabled: false,
          toggle: () => undefined,
        },
      }),
    ),
  );
  assert.equal(selected(".visit-brand-checkbox:checked").length, 1);
  assert.equal(
    selected('.visit-selection-mode button[aria-pressed="true"]').text(),
    "記帳する",
  );
  assert.equal(
    selected(".shop-brand-item").attr("data-visit-selected"),
    "true",
  );
  assert.equal(
    selected("a.brand-name-link").attr("href"),
    ordinary("a.brand-name-link").attr("href"),
  );
  assert.equal(selected(".shop-brand-item .brand-card-art").length, 1);
  assert.equal(
    selected(".brand-ranking-tag").text(),
    ordinary(".brand-ranking-tag").text(),
  );
  assert.equal(
    selected(".brand-list-search input").attr("aria-label"),
    "銘柄・蔵元を検索",
  );
});

function renderEditor(withBrand: boolean, hidden = false) {
  return load(
    renderToStaticMarkup(
      createElement(ToastProvider, {
        children: createElement(ShopVisitEditor, {
          shopId: relation.shop_id,
          hidden,
          selected: withBrand
            ? new Map([[relation.brand_id, relation.brands]])
            : new Map(),
          onRemove: () => undefined,
          saving: false,
          onSavingChange: () => undefined,
          onSaved: () => undefined,
        }),
      }),
    ),
  );
}

test("an empty shop post defaults to public and cannot be submitted", () => {
  const $ = renderEditor(false);
  assert.equal($("input").length, 1);
  assert.equal($('input[type="checkbox"]').closest("label").text(), "内緒");
  assert.equal($('input[type="checkbox"]').is(":checked"), false);
  assert.equal(
    $("textarea").attr("maxlength"),
    String(SHOP_COMMENT_MAX_LENGTH),
  );
  assert.equal($("textarea").attr("rows"), "1");
  assert.equal($("textarea").attr("placeholder"), "コメント（任意）");
  assert.equal($("button[type=submit]").text(), "記帳");
  assert.equal($("button[type=submit]").is(":disabled"), true);
});

test("a selected brand allows posting without a comment", () => {
  const $ = renderEditor(true);
  assert.equal($("textarea").attr("placeholder"), "コメント（任意）");
  assert.equal(
    $(".shop-visit-summary ul + span").text(),
    "記帳すると酒帳に公開されます。",
  );
  assert.equal($(".shop-visit-summary button").text(), relation.brands.name);
  assert.equal($("button[type=submit]").is(":disabled"), false);
});

test("past purchases show saved checks and hide the post draft", () => {
  const $ = load(
    renderToStaticMarkup(
      createElement(ShopBrandList, {
        items: [relation],
        shopId: relation.shop_id,
        purchases: {
          past: true,
          onModeChange: () => undefined,
          selected: new Set([relation.brand_id]),
          pending: new Set<string>(),
          disabled: false,
          toggle: () => undefined,
        },
      }),
    ),
  );
  assert.equal($(".visit-brand-checkbox:checked").length, 1);
  assert.equal(
    $('.visit-selection-mode button[aria-pressed="true"]').text(),
    "買ったことがある",
  );
  assert.equal(renderEditor(true, true)(".shop-visit-editor").length, 0);
});

test("ledger progress messages summarize previous records", () => {
  const repeat = {
    firstShop: false,
    firstPrefecture: null,
    shopCount: 2,
    newBrands: 0,
  };
  assert.equal(ledgerStampMessage(repeat), null);
  assert.equal(ledgerStampMessage(repeat, 2), "2銘柄を記帳しました");
  assert.equal(ledgerStampMessage(undefined, 2), "2銘柄を記帳しました");
  assert.equal(
    ledgerStampMessage({ ...repeat, newBrands: 1 }, 2),
    "2銘柄を記帳しました\n新たに1銘柄を記録しました",
  );
  assert.equal(
    ledgerStampMessage({ ...repeat, newBrands: 1 }),
    "新たに1銘柄を記録しました",
  );
  assert.match(
    ledgerStampMessage({
      ...repeat,
      firstShop: true,
      firstPrefecture: "島根県",
    })!,
    /島根県.*\n訪問した酒屋 2軒/,
  );
});

test("the latest footprint uses map brand tags sorted by popularity", () => {
  const national = relation.brands;
  const regional = {
    ...national,
    id: "regional",
    name: "地域銘柄",
    sakenowa_rank: null,
    sakenowa_area_rank: 2,
  };
  const unranked = {
    ...national,
    id: "unranked",
    name: "未ランク銘柄",
    sakenowa_rank: null,
  };
  const $ = load(
    renderToStaticMarkup(
      createElement(ShopComments, {
        comments: [
          {
            id: "footprint",
            shop_id: relation.shop_id,
            user_id: null,
            comment: "",
            commented_on: "2026-12-22",
            is_deleted: false,
            posted_anonymously: false,
            is_visited: true,
            users: null,
            shop_post_brands: [unranked, regional, national].map((brands) => ({
              brands,
            })),
          },
        ],
      }),
    ),
  );
  assert.deepEqual(
    $(".visit-brand-tags .brand-tag")
      .map((_, tag) => $(tag).text())
      .get(),
    [national.name, regional.name, unranked.name],
  );
  assert.equal($(".visit-brand-tags img, .visit-brand-tags svg").length, 0);
  assert.equal(
    $(".footprint-author-visit").text(),
    "名無しの吞兵衛 さんが購入しました",
  );
  assert.equal($(".footprint-visit-message").text(), " さんが購入しました");
  assert.equal(
    $(".footprint-author-visit").next().hasClass("visit-brand-tags"),
    true,
  );
  assert.equal(
    $(".visit-brand-tags .brand-tag").first().attr("data-ranking"),
    "national-top",
  );
});

test("footprint lists use plain brand tags and show the comment author beside the date", () => {
  const $ = load(
    renderToStaticMarkup(
      createElement(ShopComments, {
        comments: [
          {
            id: "comment",
            shop_id: relation.shop_id,
            user_id: "user",
            comment: "品揃えが豊富でした",
            commented_on: "2026-12-22",
            is_deleted: false,
            posted_anonymously: false,
            is_visited: true,
            users: { name: "投稿者" },
            shop_post_brands: [{ brands: relation.brands }],
          },
        ],
      }),
    ),
  );
  assert.equal(
    $(".footprint-ledger-date > .footprint-author").text(),
    "投稿者",
  );
  assert.equal($(".footprint-author").length, 1);
  assert.equal($(".visit-brand-tags .brand-tag").text(), relation.brands.name);
  assert.equal($(".visit-brand-tags img, .visit-brand-tags svg").length, 0);
});

test("the shop ledger puts the saved record first only while it is highlighted", () => {
  const comments = ["newest", "older", "saved"].map((id, index) => ({
    id,
    shop_id: relation.shop_id,
    user_id: "user",
    comment: id,
    commented_on: `2026-12-${22 - index}`,
    is_deleted: false,
    posted_anonymously: false,
    users: { name: "投稿者" },
  }));
  const render = (highlightedPostId?: string) =>
    load(
      renderToStaticMarkup(
        createElement(ShopComments, {
          comments,
          cardLayout: true,
          highlightedPostId,
        }),
      ),
    );

  const highlighted = render("saved");
  assert.deepEqual(
    highlighted(".footprint-card time")
      .map((_, time) => highlighted(time).text())
      .get(),
    ["2026.12.20", "2026.12.22", "2026.12.21"],
  );
  assert.equal(highlighted(".footprint-card[data-highlighted]").length, 1);
  assert.equal(
    highlighted(".footprint-card[data-highlighted] time").text(),
    "2026.12.20",
  );

  const regular = render();
  assert.deepEqual(
    regular(".footprint-card time")
      .map((_, time) => regular(time).text())
      .get(),
    ["2026.12.22", "2026.12.21", "2026.12.20"],
  );
  assert.equal(regular("[data-highlighted]").length, 0);
});

test("anonymous and retired authors use a person icon", () => {
  for (const user_id of ["anonymous-user", null]) {
    const $ = load(
      renderToStaticMarkup(
        createElement(ShopComments, {
          comments: [
            {
              id: "anonymous-comment",
              shop_id: relation.shop_id,
              user_id,
              comment: "コメント",
              commented_on: "2026-12-22",
              is_deleted: false,
              posted_anonymously: Boolean(user_id),
              is_visited: false,
              users: {
                name: "投稿者",
                image_url: "https://example.com/avatar.png",
              },
            },
          ],
        }),
      ),
    );
    assert.equal($(".footprint-author").text(), "名無しの吞兵衛");
    assert.equal($(".user-avatar .sake-drinker-avatar").length, 1);
    assert.equal($(".user-avatar img").length, 0);
  }
});

test("the ledger body follows the seven valid visit, brand and comment combinations", () => {
  const cases = [
    [true, true, "入力されたコメント", "入力されたコメント"],
    [true, true, "", "投稿者 さんが購入しました"],
    [true, false, "入力されたコメント", "入力されたコメント"],
    [true, false, "", "投稿者 さんが立ち寄りました"],
    [false, true, "入力されたコメント", "入力されたコメント"],
    [false, true, "", "投稿者 さんが購入しました"],
    [false, false, "入力されたコメント", "入力されたコメント"],
  ] as const;
  for (const [visited, selected, comment, expected] of cases) {
    for (const layout of ["public", "personal", "panel", "inline"] as const) {
      const personal = layout === "personal";
      const publicPost = layout === "public" || personal;
      const panel = layout === "panel";
      const $ = load(
        renderToStaticMarkup(
          createElement(ShopComments, {
            cardLayout: panel,
            showBrandIcons: panel || personal,
            personalLedger: personal,
            userId: panel || personal ? "user" : null,
            onChanged: panel || personal ? () => undefined : undefined,
            comments: [
              {
                id: "post",
                shop_id: relation.shop_id,
                user_id: "user",
                comment,
                commented_on: "2026-12-22",
                is_deleted: false,
                posted_anonymously: false,
                is_visited: visited,
                users: { name: "投稿者" },
                shops: publicPost
                  ? {
                      name: "酒屋",
                      prefecture: "東京都",
                      city: null,
                      is_active: true,
                    }
                  : undefined,
                shop_post_brands: selected ? [{ brands: relation.brands }] : [],
              },
            ],
          }),
        ),
      );
      assert.equal(
        $(
          ".footprint-ledger > p, .footprint-ledger > .footprint-author-visit, .footprint-card-footer > p, .footprint-card-footer > .footprint-author-visit",
        ).text(),
        personal && !comment ? "" : expected,
      );
      assert.equal($(".visit-brand-tags .brand-tag").length, selected ? 1 : 0);
      assert.equal($(".shop-visited-icon").length, visited && personal ? 1 : 0);
      if (publicPost || panel) {
        assert.equal($(".footprint-card").length, 1);
        assert.equal($(".footprint-author").length, personal ? 0 : 1);
        assert.equal(
          $(".footprint-card-footer .footprint-author").length,
          personal ? 0 : 1,
        );
        assert.equal(
          $(".footprint-card-footer").attr("data-has-comment"),
          comment ? "true" : undefined,
        );
        assert.equal($(".footprint-card-shop").length, publicPost ? 1 : 0);
        assert.equal($(".footprint-card-brands").length, selected ? 1 : 0);
      }
      if (panel || personal) {
        assert.equal($(".footprint-card-stamp").text(), "記");
        assert.equal(
          $(".footprint-card-header .comment-actions button").length,
          2,
        );
        assert.equal($(".footprint-card-header .comment-actions").text(), "");
        assert.equal(
          $(
            ".footprint-card-header .comment-actions button[aria-label=編集] svg",
          ).length,
          1,
        );
        assert.equal(
          $(
            ".footprint-card-header .comment-actions button[aria-label=削除] svg",
          ).length,
          1,
        );
        assert.equal(
          $(".visit-brand-tags[data-brand-icons]").length,
          selected ? 1 : 0,
        );
      }
      if (personal) {
        assert.equal($(".footprint-card-footer").length, comment ? 1 : 0);
        assert.equal($(".footprint-card-footer .user-avatar").length, 0);
        assert.doesNotMatch(
          $(".footprint-card").text(),
          /地図で確認|酒屋の酒帳を見る/,
        );
        if (selected) {
          assert.equal(
            $(".visit-brand-tags a").attr("href"),
            "/brands/brand-id?return_to=%2Fmy-ledger",
          );
          assert.equal($(".visit-brand-tags .brand-card-art").length, 1);
        }
      }
    }
  }
});
test("public footprints use the same shop header and prefer configured artwork to Instagram", () => {
  const image = "https://cdninstagram.com/brand.png";
  const customImage = "https://example.com/brand.png";
  const brandWithImage = {
    ...relation.brands,
    breweries: {
      ...relation.brands.breweries!,
      social_urls: ["https://www.instagram.com/testbrewery/"],
      instagram_profile: { username: "testbrewery", image_url: image },
    },
  };
  const brandWithoutImage = {
    ...relation.brands,
    id: "no-image",
    name: "画像なし",
  };
  const brandWithCustomImage = {
    ...brandWithImage,
    id: "custom-image",
    name: "URL指定",
    breweries: {
      ...brandWithImage.breweries,
      icon: { image_url: customImage, use_image_url: true },
    },
  };
  const $ = load(
    renderToStaticMarkup(
      createElement(ShopComments, {
        showBrandIcons: true,
        comments: [
          {
            id: "public-visit",
            shop_id: relation.shop_id,
            user_id: "user",
            comment: "",
            commented_on: "2026-12-22",
            is_deleted: false,
            posted_anonymously: false,
            is_visited: true,
            shops: {
              name: "試験の酒屋",
              prefecture: "東京都",
              city: "台東区",
              is_active: true,
              icon: {
                image_url: "https://example.com/shop.png",
                use_image_url: true,
              },
            },
            users: { name: "さけのありか" },
            shop_post_brands: [
              { brands: brandWithImage },
              { brands: brandWithoutImage },
              { brands: brandWithCustomImage },
            ],
          },
          {
            id: "comment-only",
            shop_id: relation.shop_id,
            user_id: "user",
            comment: "品揃えが豊富でした",
            commented_on: "2026-12-20",
            is_deleted: false,
            posted_anonymously: false,
            is_visited: false,
            shops: {
              name: "試験の酒屋",
              prefecture: "東京都",
              city: "台東区",
              is_active: true,
            },
            users: { name: "さけのありか" },
          },
        ],
      }),
    ),
  );
  const headers = $(".footprint-card-header");
  const row = headers.first();
  assert.equal(headers.length, 2);
  assert.equal(
    row.find(
      ".footprint-card-place + .footprint-card-brands > .visit-brand-tags",
    ).length,
    1,
  );
  assert.equal(
    row.find(".footprint-card-shop a").attr("href"),
    "/shops/shop-id",
  );
  assert.equal(row.find("time").text(), "2026.12.22");
  assert.equal(row.find(".footprint-card-identity time").text(), "2026.12.22");
  assert.equal(headers.find(".footprint-card-stamp").length, 0);
  const shopLink = row.find("a.footprint-card-shop-art");
  assert.equal(shopLink.attr("href"), "/shops/shop-id");
  assert.equal(shopLink.find("button").length, 0);
  assert.equal(
    shopLink.find(".instagram-profile-thumbnail img").attr("src"),
    "https://example.com/shop.png",
  );
  assert.equal(
    headers.last().find(".footprint-card-shop-art img").attr("src"),
    "/header-icons/shop.png",
  );
  assert.doesNotMatch(
    row.find(".footprint-card-brands").text(),
    /出会ったお酒/,
  );
  assert.equal(headers.last().find(".footprint-card-brands").length, 0);
  assert.equal(row.find(".shop-visited-icon").length, 0);
  assert.equal(row.find(".footprint-card-shop a").text(), "試験の酒屋");
  assert.equal(row.find(".footprint-card-location").text(), "東京都 台東区");
  const generated = row
    .next(".footprint-card-footer")
    .find(".footprint-author-visit");
  assert.equal(generated.text(), "さけのありか さんが購入しました");
  assert.equal(generated.find(".user-avatar").length, 1);
  assert.doesNotMatch(row.text(), /試験の酒屋\s*に/);
  assert.equal(headers.last().find(".shop-visited-icon").length, 0);
  assert.equal(
    headers.last().find(".footprint-card-location").text(),
    "東京都 台東区",
  );
  const commentFooter = headers.last().next(".footprint-card-footer");
  assert.equal(commentFooter.find(".footprint-author").text(), "さけのありか");
  assert.equal(commentFooter.find("p").text(), "品揃えが豊富でした");
  assert.equal(row.find(".footprint-author").length, 0);
  assert.equal($(".footprint-author").length, 2);
  assert.equal(
    $(".visit-brand-tags .instagram-profile-thumbnail img").length,
    2,
  );
  const imageLink = $(
    `.visit-brand-tags a[href='/brands/${brandWithImage.id}']`,
  );
  assert.equal(
    imageLink.find(".instagram-profile-thumbnail img").attr("src"),
    image,
  );
  assert.equal(
    $(
      ".visit-brand-tags a[href='/brands/custom-image'] .instagram-profile-thumbnail img",
    ).attr("src"),
    customImage,
  );
  assert.equal(imageLink.attr("href"), `/brands/${brandWithImage.id}`);
  assert.equal(imageLink.find(".brand-tag-name").text(), brandWithImage.name);
  assert.equal($(".visit-brand-tags a").length, 3);
  assert.equal($(".visit-brand-tags a.brand-tag").length, 3);
  assert.equal(
    imageLink.find("img.brand-card-art").attr("src"),
    "/header-icons/brand.png",
  );
  assert.equal(
    $(".visit-brand-tags a[href='/brands/no-image'] > img.brand-card-art").attr(
      "src",
    ),
    "/header-icons/brand.png",
  );
  assert.equal($(".visit-brand-tags .brand-tag > .brand-card-art").length, 3);
});

test("recorded brand cards show newest encounters first, rank, artwork and expandable shop history", () => {
  const image = "https://cdninstagram.com/recorded-brand.png";
  const newer = {
    ...relation.brands,
    id: "newer",
    name: "新しい記帳",
    name_kana: "あたらしいきちょう",
    sakenowa_rank: 24,
    carrying_shop_count: 12,
    breweries: {
      ...relation.brands.breweries!,
      social_urls: ["https://www.instagram.com/testbrewery/"],
      instagram_profile: { username: "testbrewery", image_url: image },
    },
    encounters: [
      { shop_id: "shop-a", shop_name: "新しい酒屋", created_at: "2026-12-22" },
      { shop_id: "shop-b", shop_name: "以前の酒屋", created_at: "2026-12-01" },
    ],
  };
  const older = {
    ...relation.brands,
    id: "older",
    name: "古い記帳",
    sakenowa_rank: 12,
    encounters: [
      { shop_id: "shop-b", shop_name: "以前の酒屋", created_at: "2026-11-22" },
    ],
  };
  const $ = load(
    renderToStaticMarkup(
      createElement(RecordedBrands, {
        brands: [older, newer],
        viewSwitch: null,
      }),
    ),
  );
  const cards = $(".recorded-brand-card");
  assert.equal($(".recorded-brands-toolbar [aria-live]").text(), "2銘柄");
  const first = cards.first();
  assert.equal(cards.length, 2);
  assert.equal(first.find(".brand-item-name strong").text(), newer.name);
  assert.equal(first.find(".brand-item-kana").length, 0);
  assert.equal(
    first.find(".recorded-brand-prefecture").text(),
    relation.brands.breweries?.prefecture,
  );
  assert.equal(
    first.find(".recorded-brand-brewery").text(),
    relation.brands.breweries?.name,
  );
  assert.equal(first.find(".directory-related-count").length, 0);
  assert.equal(
    first.find("a.recorded-brand-brewery").attr("href"),
    `/breweries/${relation.brands.breweries?.id}?return_to=%2Fmy-ledger`,
  );
  assert.equal(first.find(".recorded-brand-count").text(), "2軒");
  assert.equal(cards.last().find(".recorded-brand-count").length, 0);
  assert.equal(cards.last().find(".brand-ranking-tag").text(), "全国12位");
  assert.equal(
    first.find(".brand-ranking-tag + .recorded-brand-count").length,
    1,
  );
  assert.equal(
    first.find(".recorded-brand-side > .brand-ranking-tag").text(),
    "全国24位",
  );
  assert.equal(
    first
      .find(".recorded-brand-art .instagram-profile-thumbnail img")
      .attr("src"),
    image,
  );
  assert.equal(
    first.find(".recorded-brand-identity").attr("href"),
    "/brands/newer?return_to=%2Fmy-ledger",
  );
  assert.equal(
    first.find(".recorded-brand-latest-shop a").attr("href"),
    "/shops/shop-a",
  );
  assert.equal(
    first.find(".recorded-brand-history-trigger").attr("aria-expanded"),
    "false",
  );
  assert.equal(first.find(".recorded-brand-history[hidden] li").length, 1);
  assert.equal(cards.last().find(".recorded-brand-history-trigger").length, 0);
  assert.equal(
    $(".recorded-brands-toolbar select option[selected]").text(),
    "最近の記録順",
  );
});
