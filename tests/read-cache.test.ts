import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getMutationRevision,
  invalidateDataCaches,
  ReadCache,
  subscribeDataChanges,
} from "../src/lib/read-cache";
import {
  recentlyRecordedView,
  rememberRecordedView,
} from "../src/lib/footprint-view-cache";
import { loadMapShops } from "../src/lib/map-shop-search";
import { mutate } from "../src/lib/client";

test("successful writes invalidate every read cache, including in-flight reads", async () => {
  const cache = new ReadCache<number>(60_000, 2);
  const other = new ReadCache<number>(60_000, 1);
  const signal = new AbortController().signal;
  let loads = 0;
  const load = async () => ++loads;
  assert.equal(await cache.read("a", signal, load), 1);
  assert.equal(await cache.read("a", signal, load), 1);
  other.set("b", 0, getMutationRevision());
  let finish!: (value: number) => void;
  let pendingLoads = 0;
  const pending = cache.read("pending", signal, () =>
    ++pendingLoads === 1
      ? new Promise<number>((resolve) => {
          finish = resolve;
        })
      : Promise.resolve(100),
  );
  let notifications = 0;
  const unsubscribe = subscribeDataChanges(() => {
    notifications++;
  });
  invalidateDataCaches(false);
  unsubscribe();
  assert.equal(notifications, 1);
  assert.equal(other.get("b"), undefined);
  assert.equal(cache.get("a"), undefined);
  finish(99);
  assert.equal(await pending, 100);
  assert.equal(cache.get("pending"), 100);
  assert.equal(await cache.read("a", signal, load), 2);
});

test("read cache preserves zero counts, expires results and evicts oldest entries", async () => {
  const cache = new ReadCache<number>(60_000, 2);
  const revision = getMutationRevision();
  cache.set("a", 0, revision);
  cache.set("b", 1, revision);
  assert.equal(cache.get("a"), 0);
  cache.set("c", 2, revision);
  assert.equal(cache.get("b"), undefined);
  assert.equal(cache.get("a"), 0);
  const expired = new ReadCache<number>(0, 1);
  expired.set("x", 5, revision);
  assert.equal(expired.get("x"), undefined);
  const signal = new AbortController().signal;
  await assert.rejects(
    cache.read("error", signal, async () => {
      throw new Error("failed");
    }),
  );
  assert.equal(cache.get("error"), undefined);
});

test("map searches reuse the same filters until a successful save invalidates them", async (t) => {
  let searches = 0;
  let saveSucceeds = false;
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL) => {
    const path = String(input);
    if (path.startsWith("/api/shops?")) {
      searches++;
      return Response.json({ shops: [], total: searches });
    }
    assert.equal(path, "/api/action");
    return saveSucceeds
      ? Response.json({ id: "saved" })
      : Response.json({ error: "save failed" }, { status: 400 });
  });
  const signal = new AbortController().signal;
  const query = "north=35.000001&prefecture=東京都";
  const search = (params = query) => loadMapShops(params, signal, "failed");
  assert.equal((await search()).total, 1);
  assert.equal((await search("prefecture=東京都&north=35.000002")).total, 1);
  assert.equal((await search(query + "&visit_filter=visited")).total, 2);
  await assert.rejects(mutate({ kind: "test" }));
  assert.equal((await search()).total, 1);
  saveSucceeds = true;
  await mutate({ kind: "test" });
  assert.equal((await search()).total, 3);
});

test("recorded views expire after the original one-hour window", () => {
  const start = 1_000_000;
  const key = "test-browser:brand:one";
  assert.equal(recentlyRecordedView(key, undefined, start), false);
  rememberRecordedView(key, start, undefined, start + 10);
  assert.equal(recentlyRecordedView(key, undefined, start + 3_599_999), true);
  assert.equal(recentlyRecordedView(key, undefined, start + 3_600_000), false);
  assert.equal(
    recentlyRecordedView("test-browser:shop:one", undefined, start),
    false,
  );
});
