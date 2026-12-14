import assert from "node:assert/strict";
import test from "node:test";
import {
  cachedInstagramPosts,
  decodeInstagramCursor,
  encodeInstagramCursor,
  type InstagramPostsKV,
} from "../src/lib/instagram-post-cache";
import { InstagramFeedError } from "../src/lib/instagram-recent-posts";

test("Instagram continuation cursors are valid only for their account and signing key", () => {
  const scope = "123:shop";
  const cursor = "abc/123+=";
  const signed = encodeInstagramCursor(scope, cursor, "test-key");
  assert.equal(decodeInstagramCursor(scope, signed, "test-key"), cursor);
  assert.equal(decodeInstagramCursor("123:other", signed, "test-key"), null);
  assert.equal(decodeInstagramCursor(scope, signed, "different-key"), null);
  assert.equal(decodeInstagramCursor(scope, cursor, "test-key"), null);
  const tampered =
    encodeInstagramCursor(scope, "other", "test-key").split(".")[0] +
    "." +
    signed.split(".")[1];
  assert.equal(decodeInstagramCursor(scope, tampered, "test-key"), null);
});

test("Instagram cache reuses each page and scopes entries by account and cursor", async () => {
  const storage = new Map<string, string>();
  const kv: InstagramPostsKV = {
    get: async (key) => JSON.parse(storage.get(key) ?? "null"),
    put: async (key, value, { expirationTtl }) => {
      assert.equal(expirationTtl, 1800);
      storage.set(key, value);
    },
  };
  let calls = 0;
  const load = async () => {
    calls += 1;
    return { posts: [], nextCursor: "next" };
  };
  const first = await cachedInstagramPosts(kv, "123:shop", undefined, load);
  assert.deepEqual(
    await cachedInstagramPosts(kv, "123:shop", undefined, load),
    first,
  );
  await cachedInstagramPosts(kv, "123:shop", "next", load);
  await cachedInstagramPosts(kv, "123:other", undefined, load);
  assert.equal(calls, 3);
});

test("Instagram cache read failure does not fall back to an upstream request", async () => {
  const kv: InstagramPostsKV = {
    get: async () => {
      throw new Error("KV read quota exceeded");
    },
    put: async () => assert.fail("Unexpected cache write"),
  };
  await assert.rejects(
    cachedInstagramPosts(kv, "123:shop", undefined, async () =>
      assert.fail("Unexpected Meta request"),
    ),
    (error) => error instanceof InstagramFeedError && error.status === 503,
  );
});
