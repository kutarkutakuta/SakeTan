import assert from "node:assert/strict";
import test from "node:test";
import {
  appendInstagramPosts,
  highlightInstagramCaption,
  instagramUsername,
  matchInstagramBrands,
  matchInstagramIntakes,
  matchInstagramPostBatches,
} from "../src/lib/instagram-brand-review";
import { loadRecentInstagramPosts } from "../src/lib/instagram-recent-posts";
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

test("orders candidates by the displayed post date after loading older posts", () => {
  const brands = [
    brand("jikon", "而今"),
    brand("aramasa", "新政"),
    brand("denshu", "田酒"),
  ];
  const posts = [
    { id: "1", caption: "而今と新政", timestamp: "2026-12-11T12:00:00Z" },
    { id: "2", caption: "田酒", timestamp: "2026-11-29T12:00:00Z" },
    { id: "3", caption: "田酒", timestamp: "2026-11-17T12:00:00Z" },
    {
      id: "4",
      caption: "新政の取り扱いを始めました。",
      timestamp: "2026-11-16T12:00:00Z",
    },
  ];
  const intakes = matchInstagramIntakes(posts, brands, [], () => false);
  const candidates = matchInstagramBrands(
    posts,
    brands,
    () => false,
    intakes.byBrand,
  );
  assert.deepEqual(
    candidates.map(({ brand, source, count }) => [brand.id, source.id, count]),
    [
      ["jikon", "1", 1],
      ["denshu", "2", 2],
      ["aramasa", "4", 2],
    ],
  );
  assert.deepEqual(
    candidates.map(({ brand, posts }) => [brand.id, posts.map(({ id }) => id)]),
    [
      ["jikon", ["1"]],
      ["denshu", ["2", "3"]],
      ["aramasa", ["1", "4"]],
    ],
  );
  const intake = candidates.find(({ brand }) => brand.id === "aramasa")!;
  assert.deepEqual(
    highlightInstagramCaption(posts[3].caption, intake.marksByPost.get("4"))
      .filter(({ marked }) => marked)
      .map(({ text }) => text),
    ["新政", "取り扱いを始めました"],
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

test("finds explicit intake and first-arrival evidence near registered brewery or brand names", () => {
  const breweries: Brewery[] = [
    { id: "mori", name: "森酒造場", prefecture: "長崎県", name_kana: null },
    { id: "blue", name: "青空酒造", prefecture: "山形県", name_kana: null },
  ];
  const brands = [
    { ...brand("hirando", "飛鸞"), brewery_id: "mori" },
    { ...brand("other", "森の光"), brewery_id: "mori" },
  ];
  const post = (caption: string, id: string) => ({
    id,
    caption,
    timestamp: "2026-12-13",
  });
  const results = matchInstagramIntakes(
    [
      post("森酒造場の飛鸞が初入荷！", "zero"),
      post("森酒造場からのお知らせ。\n飛鸞の取り扱いを始めました。", "one"),
      post("青空酒造から届きました！\nお取り扱いがスタートします！", "two"),
      post("青空酒造が当店に初入荷！", "two-more"),
      post("青空酒造が当店に初入荷！", "two-more"),
      post("森酒造場の森の光が当店に初入荷！", "three"),
      post("森酒造場の新規会員登録と試飲会がスタート。", "four"),
      post("森酒造場のお酒、燗酒のご提供を始めました。", "five"),
      post("青空酒造の新酒が再入荷。", "six"),
    ],
    brands,
    breweries,
    () => false,
  );
  const evidence = results.byBrand.get("hirando");
  assert.equal(evidence?.kind, "start");
  assert.equal(evidence?.post.id, "one");
  assert.deepEqual(
    evidence?.posts.map(({ id }) => id),
    ["zero", "one"],
  );
  assert.deepEqual(
    evidence?.excerpt.filter(({ marked }) => marked).map(({ text }) => text),
    ["森酒造場", "飛鸞", "取り扱いを始めました"],
  );
  assert.equal(results.byBrand.get("other")?.kind, "first");
  assert.deepEqual(
    results.byBrewery.map(({ post, brewery }) => [post.id, brewery.id]),
    [["two", "blue"]],
  );
  assert.deepEqual(
    results.byBrewery[0].posts.map(({ id }) => id),
    ["two", "two-more"],
  );
  const breweryEvidence = results.byBrewery[0];
  assert.deepEqual(
    breweryEvidence.posts.map((post) =>
      highlightInstagramCaption(
        post.caption!,
        breweryEvidence.marksByPost.get(post.id),
      )
        .filter(({ marked }) => marked)
        .map(({ text }) => text),
    ),
    [
      ["青空酒造", "お取り扱いがスタート"],
      ["青空酒造", "初入荷"],
    ],
  );
  const available = matchInstagramIntakes(
    [post("森酒造場の飛鸞を新規で取り扱います。", "seven")],
    brands,
    breweries,
    (id) => id === "hirando",
  );
  assert.equal(available.byBrand.size, 0);
  assert.equal(available.byBrewery.length, 0);
});
