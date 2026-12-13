import assert from "node:assert/strict";
import test from "node:test";
import {
  instagramUsername,
  matchInstagramBrands,
} from "../src/lib/instagram-brand-review";
import { loadRecentInstagramPosts } from "../src/lib/instagram-recent-posts";
import type { Brand } from "../src/lib/types";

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

test("paginates recent posts, deduplicates and keeps only Instagram permalinks", async () => {
  const calls: string[] = [];
  const posts = await loadRecentInstagramPosts(
    "sake",
    { accountId: "123", accessToken: "test-token" },
    new AbortController().signal,
    async (input, init) => {
      const url = new URL(input.toString());
      assert.equal(url.origin, "https://graph.facebook.com");
      assert.equal(url.searchParams.has("access_token"), false);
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
            paging:
              calls.length === 1
                ? {
                    next: "https://example.com/unused",
                    cursors: { after: "cursor1" },
                  }
                : undefined,
          },
        },
      });
    },
  );
  assert.deepEqual(calls, [
    "business_discovery.username(sake){media.limit(100){id,caption,permalink,timestamp}}",
    "business_discovery.username(sake){media.limit(40).after(cursor1){id,caption,permalink,timestamp}}",
  ]);
  assert.equal(posts.length, 100);
  assert.equal(posts[0].id, "100");
  assert.equal(posts[0].permalink, "https://www.instagram.com/p/Test/");
  assert.equal(posts[99].permalink, undefined);
});
