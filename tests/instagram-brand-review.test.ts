import assert from "node:assert/strict";
import test from "node:test";
import {
  appendInstagramPosts,
  discoveryMarks,
  highlightInstagramCaption,
  instagramUsername,
  matchInstagramBrands,
  matchInstagramPostBatches,
} from "../src/lib/instagram-brand-review";
import { loadRecentInstagramPosts } from "../src/lib/instagram-recent-posts";
import { instagramPermalink } from "../src/lib/social-links";
import type { Brand, Brewery } from "../src/lib/types";

const brand = (id: string, name: string, name_kana = ""): Brand => ({
  id,
  name,
  name_kana,
  brewery_id: "brewery",
});

test("uses the shop Instagram profile and rejects content and unrelated links", () => {
  assert.equal(
    instagramUsername("https://www.instagram.com/Sake.Test/?igsh=example"),
    "sake.test",
  );
  assert.equal(instagramUsername("https://instagram.com/p/abc"), null);
  assert.equal(
    instagramUsername("https://instagram.com.example.com/shop"),
    null,
  );
});

test("keeps the original caption spelling and highlights only the matched alias", () => {
  const evidence = matchInstagramBrands(
    [{ id: "1", caption: "㍿ 🥂 ＃ｼﾞｺﾝ 入荷です", timestamp: "2026-12-13" }],
    [brand("jikon", "而今", "じこん")],
    () => false,
  );
  assert.deepEqual(evidence[0]?.excerpt, {
    before: "㍿ 🥂 ＃",
    match: "ｼﾞｺﾝ",
    after: " 入荷です",
  });
  assert.deepEqual(
    highlightInstagramCaption(
      evidence[0].post.caption!,
      evidence[0].marksByPost.get("1"),
    ),
    [
      { text: "㍿ 🥂 ＃", marked: false },
      { text: "ｼﾞｺﾝ", marked: true },
      { text: " 入荷です", marked: false },
    ],
  );
});

test("full captions highlight every accepted occurrence and keep overlapping names separate", () => {
  const post = {
    id: "all",
    caption: "光栄菊が入荷。\n光栄 もあります。光栄も好評です。#ｼﾞｺﾝ #而今",
    timestamp: "2026-12-13",
  };
  const candidates = matchInstagramBrands(
    [post],
    [
      brand("short", "光栄"),
      brand("long", "光栄菊"),
      brand("jikon", "而今", "じこん"),
    ],
    () => false,
  );
  const marked = (id: string) => {
    const candidate = candidates.find((item) => item.brand.id === id)!;
    const parts = highlightInstagramCaption(
      post.caption,
      candidate.marksByPost.get(post.id),
    );
    assert.equal(parts.map(({ text }) => text).join(""), post.caption);
    return parts.filter(({ marked }) => marked).map(({ text }) => text);
  };
  assert.deepEqual(marked("short"), ["光栄", "光栄"]);
  assert.deepEqual(marked("long"), ["光栄菊"]);
  assert.deepEqual(marked("jikon"), ["ｼﾞｺﾝ", "而今"]);
});

test("matches name, kana and alternate spelling without suggesting available brands or shorter overlaps", () => {
  const brands = [
    brand("short", "泉"),
    brand("new", "泉川"),
    brand("available", "而今", "じこん"),
    brand("alternate", "写楽（冩樂）"),
    brand("common", "作"),
    brand("kana", "新政", "あらまさ"),
    { ...brand("pending", "申請中"), registration_status: "pending" as const },
  ];
  const posts = [
    {
      id: "1",
      caption: "泉川と冩樂入荷。新作と申請中のお知らせ。\n#アラマサ #ジコン",
      timestamp: "2026-12-13",
    },
    { id: "2", caption: "泉川と泉川", timestamp: "2026-12-12" },
  ];
  assert.deepEqual(
    matchInstagramBrands(posts, brands, (id) => id === "available").map(
      ({ brand, count }) => [brand.id, count],
    ),
    [
      ["new", 2],
      ["alternate", 1],
      ["kana", 1],
    ],
  );
});

test("an older stock announcement does not override the latest matching post", () => {
  const brands = [
    brand("jikon", "而今"),
    brand("aramasa", "新政"),
    brand("denshu", "田酒"),
  ];
  const posts = [
    {
      id: "1",
      caption: "而今と新政",
      timestamp: "2026-12-11T12:00:00Z",
      permalink: "https://www.instagram.com/p/latest/",
    },
    { id: "2", caption: "田酒", timestamp: "2026-11-29T12:00:00Z" },
    { id: "3", caption: "田酒", timestamp: "2026-11-17T12:00:00Z" },
    {
      id: "4",
      caption: "新政の取り扱いを始めました。",
      permalink: "https://www.instagram.com/p/older/",
      timestamp: "2026-11-16T12:00:00Z",
    },
  ];
  const candidates = matchInstagramBrands(posts, brands, () => false);
  assert.deepEqual(
    candidates.map(({ brand, post, count }) => [brand.id, post.id, count]),
    [
      ["aramasa", "1", 2],
      ["jikon", "1", 1],
      ["denshu", "2", 2],
    ],
  );
  const aramasa = candidates[0];
  assert.equal(aramasa.post.permalink, posts[0].permalink);
  assert.deepEqual(aramasa.posts, [posts[0], posts[3]]);
  assert.deepEqual(
    highlightInstagramCaption(posts[3].caption, aramasa.marksByPost.get("4"))
      .filter(({ marked }) => marked)
      .map(({ text }) => text),
    ["新政"],
  );
});

test("retains every distinct matching post when a brand occurs in several captions", () => {
  const posts = [
    {
      id: "new",
      caption: "山田酒造からのお知らせ",
      timestamp: "2026-12-13",
      permalink: "https://www.instagram.com/p/new/",
    },
    {
      id: "old",
      caption: "田酒が入荷しました。\nぜひお試しください。",
      timestamp: "2026-12-12",
      permalink: "https://www.instagram.com/p/old/",
    },
  ];
  const candidates = matchInstagramBrands(
    [...posts, posts[1]],
    [brand("denshu", "田酒")],
    () => false,
  );
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].count, 2);
  assert.deepEqual(candidates[0].posts, posts);
});

test("groups matching candidates by each scan and keeps registration brands unique", () => {
  const post = (id: string, caption: string, timestamp: string) => ({
    id,
    caption,
    timestamp,
  });
  const first = post("one", "田酒入荷", "2026-12-13");
  const second = post("two", "田酒と新政、而今", "2026-12-12");
  const third = post("three", "新政", "2026-12-11");
  const feed = appendInstagramPosts(
    appendInstagramPosts(appendInstagramPosts(null, [first]), [first, second]),
    [second, third],
  );
  const { batches, brands } = matchInstagramPostBatches(
    feed,
    [brand("denshu", "田酒"), brand("aramasa", "新政"), brand("jikon", "而今")],
    [],
    () => false,
  );
  assert.deepEqual(
    feed.map((posts) => posts.map(({ id }) => id)),
    [["one"], ["two"], ["three"]],
  );
  assert.deepEqual(
    batches.map(({ candidates }) =>
      candidates.map(({ brand }) => brand.id).sort(),
    ),
    [["denshu"], ["aramasa", "denshu", "jikon"], ["aramasa"]],
  );
  assert.deepEqual(
    batches.map(({ candidates }) =>
      candidates.map(({ posts }) => posts.map(({ id }) => id)),
    ),
    [[["one"]], [["two"], ["two"], ["two"]], [["three"]]],
  );
  assert.deepEqual(brands.map(({ id }) => id).sort(), [
    "aramasa",
    "denshu",
    "jikon",
  ]);
});

test("only links standalone Instagram post URLs in a shop brand history reason", () => {
  for (const path of ["p", "reel", "tv"]) {
    const url = "https://www.instagram.com/" + path + "/Ab_c-12/";
    assert.equal(instagramPermalink(url + "?igsh=example"), url);
    assert.equal(instagramPermalink(url), url);
  }
  for (const value of [
    null,
    undefined,
    "取扱あり",
    "https://instagram.com.example.com/p/AbC/",
    "https://www.instagram.com/p/AbC/ 取扱開始",
    "https://www.instagram.com/abc/",
    "javascript:alert(1)",
  ]) {
    assert.equal(instagramPermalink(value), undefined);
  }
});

test("paginates recent posts, deduplicates and keeps only Instagram permalinks", async () => {
  const calls: string[] = [];
  const account = { accountId: "123", accessToken: "test-token" };
  const signal = new AbortController().signal;
  const firstPage = await loadRecentInstagramPosts(
    "sake",
    account,
    { signal },
    async (input, init) => {
      const url = new URL(input.toString());
      assert.equal(url.origin, "https://graph.facebook.com");
      assert.equal(url.searchParams.has("access_token"), false);
      assert.equal(init?.redirect, "manual");
      assert.equal(
        new Headers(init?.headers).get("Authorization"),
        "Bearer test-token",
      );
      calls.push(url.searchParams.get("fields") ?? "");
      const entry = (id: number) => ({
        id: String(id),
        caption: "而今",
        timestamp: new Date(id * 60000).toISOString(),
        permalink:
          id === 1
            ? "https://example.com/test"
            : "https://www.instagram.com/p/Test/?igsh=x",
      });
      const data =
        calls.length === 1
          ? Array.from({ length: 60 }, (_, i) => entry(100 - i))
          : Array.from({ length: 41 }, (_, i) => entry(41 - i));
      return Response.json({
        business_discovery: {
          media: {
            data,
            paging: {
              cursors: { after: calls.length === 1 ? "cursor1" : "c2+/=" },
            },
          },
        },
      });
    },
  );
  assert.deepEqual(calls, [
    "business_discovery.username(sake){media.limit(100){id,caption,permalink,timestamp}}",
    "business_discovery.username(sake){media.limit(40).after(cursor1){id,caption,permalink,timestamp}}",
  ]);
  assert.equal(firstPage.posts.length, 100);
  assert.equal(firstPage.posts[0].id, "100");
  assert.equal(
    firstPage.posts[0].permalink,
    "https://www.instagram.com/p/Test/",
  );
  assert.equal(firstPage.posts[99].permalink, undefined);
  assert.equal(firstPage.nextCursor, "c2+/=");

  const lastPage = await loadRecentInstagramPosts(
    "sake",
    account,
    { signal, after: firstPage.nextCursor ?? undefined },
    async (input) => {
      assert.equal(
        new URL(input.toString()).searchParams.get("fields"),
        "business_discovery.username(sake){media.limit(100).after(c2+/=){id,caption,permalink,timestamp}}",
      );
      return Response.json({
        business_discovery: {
          media: { data: [{ id: "0", timestamp: "2026-12-01T00:00:00Z" }] },
        },
      });
    },
  );
  assert.deepEqual(
    lastPage.posts.map(({ id }) => id),
    ["0"],
  );
  assert.equal(lastPage.nextCursor, null);
});

const captionPost = (
  id: string,
  caption: string,
  timestamp = "2026-12-13",
) => ({ id, caption, timestamp });
const yoshida: Brewery = {
  id: "yoshida",
  name: "吉田酒造",
  name_kana: null,
  prefecture: "滋賀県",
};

test("only removes spans inside brewery names, water sources and sake descriptors", () => {
  const catalog = [
    brand("denshu", "田酒"),
    brand("asama", "浅間山"),
    brand("rice", "田錦"),
    brand("grade", "米吟"),
    brand("method", "濾過"),
  ];
  const posts = [
    captionPost(
      "not-products",
      "㍿吉田酒造 山田錦 純米吟醸 無濾過 浅間山系伏流水",
    ),
    captionPost("water", "浅間山の天然水を使用、浅間山系の湧水"),
    captionPost(
      "both",
      "㍿ 吉田酒造と田酒 純米吟醸。浅間山系伏流水。浅間山の純米酒",
    ),
  ];
  const { batches, newCandidates, seriesCandidates } =
    matchInstagramPostBatches([posts], catalog, [yoshida], () => false);
  assert.equal(batches[0].candidates.length, 2);
  for (const m of batches[0].candidates) {
    assert.deepEqual(m.posts, [posts[2]]);
    const marked = highlightInstagramCaption(
      posts[2].caption,
      m.marksByPost.get("both"),
    ).filter((p) => p.marked);
    assert.deepEqual(
      marked.map((m) => m.text),
      [m.brand.name],
    );
  }
  assert.equal(newCandidates.length + seriesCandidates.length, 0);
});

test("stock announcements surface unknown breweries without matching brands inside known names", () => {
  const posts = [
    captionPost("known", "吉田酒造の取り扱いを開始しました。"),
    captionPost("unknown", "若葉酒造の取り扱いを開始しました。"),
    captionPost("first", "青空酒造が初入荷！"),
  ];
  const { batches, newCandidates } = matchInstagramPostBatches(
    [posts],
    [brand("denshu", "田酒")],
    [yoshida],
    () => false,
  );
  assert.deepEqual(batches[0].candidates, []);
  assert.deepEqual(
    newCandidates.map(({ names }) => names),
    [["若葉酒造"], ["青空酒造"]],
  );
});

test("only suggests an unambiguous brand name for a new application", () => {
  const posts = [
    captionPost("one", "乙女 純米酒"),
    captionPost("multiple", "夏空 純米酒\n海風 吟醸"),
    captionPost("brewery", "若葉酒造の取り扱いを開始"),
    captionPost("series", "特別純米 風乃都美人は山田錦を使用"),
  ];
  const { newCandidates, seriesCandidates } = matchInstagramPostBatches(
    [posts],
    [brand("miyako", "都美人")],
    [],
    () => false,
  );
  assert.deepEqual(
    [...newCandidates, ...seriesCandidates].map((row) => [
      row.post.id,
      row.suggestedBrandName,
    ]),
    [
      ["one", "乙女"],
      ["multiple", undefined],
      ["brewery", undefined],
      ["series", undefined],
    ],
  );
});

test("new product evidence survives registered hashtags and separate products", () => {
  const p = captionPost(
    "mixed",
    "乙女 吟醸は兵庫県産山田錦を使用。\n忠臣蔵 純米\n#忠臣蔵 #吉田酒造",
  );
  const catalog = [brand("known", "忠臣蔵"), brand("denshu", "田酒")];
  const result = matchInstagramPostBatches(
    [[p]],
    catalog,
    [yoshida],
    () => false,
  );
  assert.deepEqual(
    result.brands.map((b) => b.name),
    ["忠臣蔵"],
  );
  assert.deepEqual(
    result.newCandidates.map((row) => row.names),
    [["乙女"]],
  );
  const pending = {
    ...brand("otome", "乙女"),
    registration_status: "pending" as const,
  };
  const next = matchInstagramPostBatches(
    [[p]],
    [...catalog, pending],
    [yoshida],
    () => true,
  );
  assert.equal(next.newCandidates.length, 0);
  assert.equal(next.brands.length, 0);
});

test("identifies quoted names, skips specs and highlights the supplied spelling", () => {
  const posts = [
    captionPost(
      "new",
      "🍶 日本酒「すゑひろがり」一般販売開始！ 兵庫県明石市「茨木酒造」とのコラボ",
    ),
    captionPost("price", "純米吟醸 山田錦 生酒 720ml 1,980円"),
    captionPost("brewery", "新潟県 若葉酒造の取り扱いを開始"),
    captionPost("low", "若葉 辛口"),
    captionPost("score", "孤高 森口隆夫は兵庫県産山田錦を使用。"),
  ];
  const { newCandidates } = matchInstagramPostBatches(
    [posts],
    [],
    [],
    () => false,
  );
  assert.deepEqual(
    newCandidates.map((r) => r.names),
    [["すゑひろがり"], ["若葉酒造"], ["孤高"]],
  );
  const p = captionPost("original", "㍿ 🍶 ﾌﾞﾙｰﾑｰﾝ 純米吟醸");
  const [span] = discoveryMarks(p, ["ブルームーン"]);
  assert.equal(p.caption.slice(span.start, span.end), "ﾌﾞﾙｰﾑｰﾝ");
});

test("groups repeated titles and checks series across pages, even for stocked brands", () => {
  const recent = [
    captionPost("variant", "大吟醸「酒の精」は山田錦を使用"),
    captionPost("fresh", "福知三萬二千石 純米酒は辛口です"),
    captionPost("known", "千曲錦 純米"),
    captionPost("contains", "特別純米 風乃都美人は山田錦を使用"),
  ];
  const older = [
    captionPost("context", "千曲錦 大吟醸 酒の精は香り豊か", "2026-11-10"),
    captionPost("old", "福知三萬二千石 純米吟醸", "2026-11-11"),
  ];
  const catalog = [brand("chikuma", "千曲錦"), brand("miyako", "都美人")];
  const result = matchInstagramPostBatches(
    [recent, older],
    catalog,
    [],
    () => false,
  );
  assert.deepEqual(
    result.newCandidates.map((r) => r.posts.map((p) => p.id)),
    [["fresh", "old"]],
  );
  assert.deepEqual(
    result.seriesCandidates.map((r) => r.related),
    [["千曲錦"], ["都美人"]],
  );
  assert.deepEqual(
    result.seriesCandidates[0].posts.map((p) => p.id),
    ["variant", "context"],
  );
  assert.deepEqual(
    result.evidence.get("chikuma")?.posts.map((p) => p.id),
    ["known", "context"],
  );
  const stocked = matchInstagramPostBatches(
    [recent, older],
    catalog,
    [],
    () => true,
  );
  assert.deepEqual(stocked.seriesCandidates, result.seriesCandidates);
  assert.equal(stocked.brands.length, 0);
  const leadingGrade = matchInstagramPostBatches(
    [[recent[0]], [captionPost("lead", "純米吟醸 千曲錦 酒の精は香り豊か")]],
    catalog,
    [],
    () => false,
  );
  assert.deepEqual(leadingGrade.seriesCandidates[0]?.related, ["千曲錦"]);
});
