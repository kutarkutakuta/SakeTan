import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { load } from "cheerio";

const root = process.cwd();
const snapshot = JSON.parse(
  readFileSync(join(root, ".generated/public-details.json"), "utf8"),
);
const manifest = JSON.parse(
  readFileSync(join(root, ".next/prerender-manifest.json"), "utf8"),
);
const sitemap = load(readFileSync(join(root, "public/sitemap.xml"), "utf8"), {
  xml: true,
});
const sitemapUrls = new Set(
  sitemap("loc")
    .map((_, element) => sitemap(element).text())
    .get(),
);

const headerIcons = [
  ["/", "map"],
  ["/shops", "shop"],
  ["/brands", "brand"],
  ["/breweries", "brewery"],
  ["/shun", "trending"],
  ["/my-ledger", "personal-ledger"],
];
if (snapshot.publicPostCount >= 10) headerIcons.push(["/visits", "ledger"]);

function verifyHeader($, path) {
  for (const [href, icon] of headerIcons) {
    assert.ok(
      $(`.header-navigation a[href="${href}"] img[src="/header-icons/${icon}.png"]`).length,
      `header navigation icon: ${href} on ${path}`,
    );
  }
  assert.equal(
    Boolean($('.header-navigation a[href="/visits"]').length),
    snapshot.publicPostCount >= 10,
    `public ledger navigation: ${path}`,
  );
}

for (const file of readdirSync(join(root, "public/header-icons"))) {
  assert.deepEqual(
    readFileSync(join(root, ".open-next/assets/header-icons", file)),
    readFileSync(join(root, "public/header-icons", file)),
    `header icon asset: ${file}`,
  );
}

let count = 0;
for (const type of ["shops", "brands", "breweries"]) {
  for (const [id, data] of Object.entries(snapshot[type])) {
    const path = `/${type}/${id}`;
    const url = `https://xn--l8jsqp0k5g.jp${path}`;
    const $ = load(
      readFileSync(
        join(root, ".open-next/assets", `${path.slice(1)}.html`),
        "utf8",
      ),
    );
    const name = type === "shops" ? data.shop.name : data.initial.name;
    assert.equal($("head link[rel=canonical]").length, 1, path);
    assert.equal($("head link[rel=canonical]").attr("href"), url, path);
    assert.equal($("meta[property='og:url']").attr("content"), url, path);
    assert.ok($("title").text().includes(name), `title: ${path}`);
    assert.ok(
      $("meta[name=description]").attr("content").includes(name),
      `description: ${path}`,
    );
    assert.ok($("main h1").text().includes(name), `initial HTML body: ${path}`);
    const detailTitle =
      type === "shops"
        ? "main.shop-detail-page .shop-detail-hero .shop-detail-identity h1"
        : "main.master-detail-page .master-detail-banner .master-detail-profile .master-detail-identity h1";
    assert.ok($(detailTitle).text().includes(name), `detail layout: ${path}`);
    verifyHeader($, path);
    assert.ok(
      !$("meta[name=robots]").attr("content")?.includes("noindex"),
      `indexable: ${path}`,
    );
    assert.ok(sitemapUrls.has(url), `sitemap: ${path}`);
    assert.equal(
      manifest.routes[path]?.initialRevalidateSeconds,
      false,
      `no ISR: ${path}`,
    );
    if (type === "shops") {
      if (data.shop.is_active) {
        assert.equal(
          $('.shop-visit-editor textarea[aria-label="公開コメント（任意）"]')
            .length,
          1,
          `visit and comment editor: ${path}`,
        );
        assert.equal($(".shop-visit-editor button[type=submit]").text().trim(), "記帳", path);
        assert.equal($(".shop-detail-comment-label").text(), "最新の記帳", path);
      }
      for (const relation of data.relations) {
        assert.ok(
          $(`main a[href^='/brands/${relation.brands.id}']`).length,
          `brand link: ${path}`,
        );
      }
    }
    count += 1;
  }
  assert.equal(
    manifest.dynamicRoutes[`/${type}/[id]`]?.fallback,
    false,
    `no runtime generation: ${type}`,
  );
}
for (const [file, path] of [
  ["index", "/"],
  ["shops", "/shops"],
  ["brands", "/brands"],
  ["breweries", "/breweries"],
  ["shun", "/shun"],
  ["visits", "/visits"],
  ["announcements", "/announcements"],
]) {
  const $ = load(
    readFileSync(join(root, ".open-next/assets", `${file}.html`), "utf8"),
  );
  assert.equal(new URL($("link[rel=canonical]").attr("href")).pathname, path);
  verifyHeader($, path);
  if (file === "shun") {
    assert.ok($("main h1").text().includes("旬"), "footprints title");
    assert.deepEqual(
      $(".footprint-category-tabs button")
        .map((_, element) => $(element).text())
        .get(),
      ["銘柄", "酒屋"],
      "footprints categories",
    );
    assert.deepEqual(
      $(".footprint-ranking-tabs button")
        .map((_, element) => $(element).text())
        .get(),
      ["最近の急上昇", "累計閲覧数"],
      "footprints ranking tabs",
    );
    assert.equal(
      $("meta[property='og:url']").attr("content"),
      "https://xn--l8jsqp0k5g.jp/shun",
    );
    assert.ok(!$("meta[name=robots]").attr("content")?.includes("noindex"));
    assert.equal(manifest.routes[path]?.initialRevalidateSeconds, false);
    assert.ok(
      sitemapUrls.has("https://xn--l8jsqp0k5g.jp/shun"),
      "footprints sitemap",
    );
    assert.ok(readFileSync(join(root, ".open-next/assets/shun.rsc")).length);
  }
  if (file === "announcements") {
    assert.equal(
      $('main .announcement-card a[href="/shun"]').text(),
      "旬を見る",
      "footprints announcement",
    );
  }
  if (file === "visits") {
    assert.ok($("main h1").text().includes("酒帳"), "public ledger title");
    assert.ok($('input[aria-label="酒屋・銘柄・酒蔵・コメントで検索"]').length, "public ledger search");
    assert.ok(! $("meta[name=robots]").attr("content")?.includes("noindex"));
    assert.equal(manifest.routes[path]?.initialRevalidateSeconds, false);
    assert.ok(sitemapUrls.has("https://xn--l8jsqp0k5g.jp/visits"));
    assert.ok(readFileSync(join(root, ".open-next/assets/visits.rsc")).length);
  }
  const icon = $("head link[rel=icon]");
  assert.equal(icon.length, 1, `favicon: ${path}`);
  const iconUrl = new URL(icon.attr("href"), "https://xn--l8jsqp0k5g.jp");
  assert.equal(iconUrl.pathname, "/icon.png", `favicon URL: ${path}`);
  assert.equal(icon.attr("type"), "image/png", `favicon type: ${path}`);
  assert.deepEqual(
    readFileSync(join(root, ".open-next/assets", iconUrl.pathname.slice(1))),
    readFileSync(join(root, ".next/server/app/icon.png.body")),
    `favicon asset: ${path}`,
  );
}
const shell = load(
  readFileSync(join(root, ".open-next/assets/detail-shell.html"), "utf8"),
);
const account = load(
  readFileSync(join(root, ".open-next/assets/account.html"), "utf8"),
);
assert.equal(account("main h1").text(), "アカウント設定");
assert.ok(account("meta[name=robots]").attr("content")?.includes("noindex"));
const personal = load(
  readFileSync(join(root, ".open-next/assets/my-ledger.html"), "utf8"),
);
assert.ok(personal("main h1").text().includes("わたしの酒帳"));
verifyHeader(personal, "/my-ledger");
assert.ok(!sitemapUrls.has("https://xn--l8jsqp0k5g.jp/my-ledger"));
assert.ok(personal("meta[name=robots]").attr("content")?.includes("noindex"));
assert.ok(!sitemapUrls.has("https://xn--l8jsqp0k5g.jp/account"));
assert.ok(!sitemapUrls.has("https://xn--l8jsqp0k5g.jp/account/footprints"));
assert.ok(!sitemapUrls.has("https://xn--l8jsqp0k5g.jp/footprints"));
assert.equal(
  shell("link[rel=canonical]").length,
  0,
  "fallback must not canonicalize to home",
);
verifyHeader(shell, "/detail-shell");
const config = readFileSync(join(root, "wrangler.jsonc"), "utf8");
assert.match(
  config,
  /"run_worker_first"\s*:\s*false/,
  "serve generated assets without Worker invocations",
);
console.log(
  `SEO検証成功: 詳細 ${count}ページのcanonical・個別メタデータ・初期本文・レイアウト・サイトマップ・再生成無効を確認`,
);
