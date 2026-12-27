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

test("discovery requires both sake and sales evidence, even without a title", () => {
  const posts = [
    captionPost(
      "no-title",
      "特A地区山田錦を使用した食中酒です。\n７２０ｍｌ 2,000円\n#鶴の里",
    ),
    captionPost("price", "純米吟醸 花一匁は芳醇な香り。\n1,980円"),
    captionPost(
      "link",
      "明石焼きに合う日本酒「すゑひろがり」\nhttps://example.jp/?pid=12",
    ),
    captionPost("merch", "日本酒を象徴する稲穂を描いたシャツ\n¥5,500"),
    captionPost("event", "日本酒の会 3,000円\nhttps://example.jp/events"),
    captionPost("footer", "枝豆 550円\n#純米 #山田錦"),
    captionPost(
      "comment",
      "純米吟醸の味わいは格別です。ご入用の節はお早めに。",
    ),
    captionPost("brewery", "若葉酒造の取り扱いを開始"),
  ];
  const result = matchInstagramPostBatches([posts], [], [], () => false);
  assert.deepEqual(
    result.newCandidates.map(({ post, suggestedBrandName }) => [
      post.id,
      suggestedBrandName,
    ]),
    [
      ["no-title", undefined],
      ["price", "花一匁"],
      ["link", "すゑひろがり"],
    ],
  );
});

test("discovery checks the first four nonempty caption lines, excluding URLs and hashtags", () => {
  const posts = [
    captionPost(
      "fourth",
      "純米 720ml\n\nお知らせ\nhttps://example.jp\n本日入荷\n新政",
    ),
    captionPost("fifth", "純米 720ml\nお知らせ\n本日入荷\n限定販売\n新政"),
    captionPost("footer", "純米 720ml\n＃新政\n而今"),
    captionPost("url", "純米 720ml\nhttps://example.jp/products/新政"),
    captionPost(
      "late-sale",
      "純米吟醸\n本日入荷\n残りわずか\n限定販売\n1800ml",
    ),
    captionPost("late-grade", "お知らせ\n本日入荷\n限定販売\n720ml\n純米吟醸"),
  ];
  const result = matchInstagramPostBatches(
    [posts],
    [brand("known", "新政")],
    [],
    () => false,
  );
  assert.deepEqual(
    result.newCandidates.map((r) => r.post.id),
    ["fifth", "footer", "url", "late-sale"],
  );
  assert.deepEqual(
    result.brands.map((b) => b.name),
    ["新政"],
  );
});

test("pending and stocked brands veto discovery, including spaced spellings and aliases", () => {
  const catalog = [
    brand("gaijin", "悦凱陣"),
    brand("alias", "写楽（冩樂）"),
    brand("denshu", "田酒"),
    brand("asama", "浅間山"),
    {
      ...brand("pending", "白鷺の城", "しらさぎのしろ"),
      registration_status: "pending" as const,
    },
  ];
  const posts = [
    captionPost("spaced", "『悦　凱陣 純米吟醸』\n720ml 2,600円"),
    captionPost("alias", "冩樂 純米 720ml"),
    captionPost("pending", "白鷺の城 純米 720ml"),
    captionPost("kana", "シラサギノシロ 純米 720ml"),
    captionPost("separate", "悦\n凱陣 純米 720ml"),
    captionPost("exclusions", "吉田酒造 純米 720ml\n浅間山系伏流水を使用"),
  ];
  const result = matchInstagramPostBatches(
    [posts],
    catalog,
    [yoshida],
    () => true,
  );
  assert.deepEqual(
    result.newCandidates.map((r) => r.post.id),
    ["separate", "exclusions"],
  );
  assert.equal(result.brands.length, 0);
});

test("known products anywhere in the intro exclude the post, including after an application", () => {
  const first = captionPost("first", "乙女 吟醸 720ml\n#忠臣蔵");
  const mixed = captionPost("mixed", "乙女 吟醸 720ml\n忠臣蔵 純米");
  const multiple = captionPost("multiple", "夏空 純米酒\n海風 吟醸 720ml");
  const catalog = [brand("known", "忠臣蔵")];
  const feed = [[first, mixed, multiple]];
  const result = matchInstagramPostBatches(feed, catalog, [], () => false);
  assert.deepEqual(
    result.newCandidates.map((r) => [r.post.id, r.suggestedBrandName]),
    [
      ["first", "乙女"],
      ["multiple", undefined],
    ],
  );
  const next = matchInstagramPostBatches(
    feed,
    [...catalog, { ...brand("otome", "乙女"), registration_status: "pending" }],
    [],
    () => false,
  );
  assert.deepEqual(
    next.newCandidates.map((r) => r.post.id),
    ["multiple"],
  );
  assert.deepEqual(
    next.brands.map((b) => b.name),
    ["忠臣蔵"],
  );
  const p = captionPost("original", "㍿ 🍶 ﾌﾞﾙｰﾑｰﾝ 純米吟醸");
  const [span] = discoveryMarks(p, ["ブルームーン"]);
  assert.equal(p.caption.slice(span.start, span.end), "ﾌﾞﾙｰﾑｰﾝ");
});

test("discovery keeps distinct posts and annotates series without duplicating them across lists", () => {
  const variant = captionPost(
    "variant",
    "大吟醸「酒の精」は山田錦を使用\nhttps://shop.example/products/1",
  );
  const fresh = captionPost("fresh", "福知三萬二千石 純米酒 720ml");
  const older = [
    captionPost(
      "context",
      "千曲錦 大吟醸 酒の精は香り豊か 720ml",
      "2026-11-10",
    ),
    captionPost("old", "福知三萬二千石 純米吟醸 720ml", "2026-11-11"),
    captionPost(
      "contains",
      "特別純米 風乃都美人は山田錦を使用 720ml",
      "2026-11-09",
    ),
  ];
  const catalog = [brand("chikuma", "千曲錦"), brand("miyako", "都美人")];
  const result = matchInstagramPostBatches(
    [
      [variant, fresh],
      [fresh, ...older],
    ],
    catalog,
    [],
    () => true,
  );
  assert.deepEqual(
    result.newCandidates.map((r) => r.post.id),
    ["variant", "fresh", "old"],
  );
  assert.deepEqual(result.newCandidates[0].related, ["千曲錦"]);
  assert.deepEqual(result.newCandidates[0].posts, [variant, older[0]]);
  assert.equal(result.newCandidates[0].suggestedBrandName, undefined);
  assert.deepEqual(
    result.seriesCandidates.map((r) => r.related),
    [["都美人"]],
  );
  assert.equal(result.brands.length, 0);
});
