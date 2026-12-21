import assert from "node:assert/strict";
import test from "node:test";
import { GET as getCommentCounts } from "@/lib/browser-api/routes/shops/comments/route";
import {
  invalidShopIdsResponse,
  mapShopCountLabel,
  shopIdsFromRequest,
} from "@/lib/shop-api";

const firstId = "10000000-0000-4000-8000-000000000001";
const secondId = "10000000-0000-4000-8000-000000000002";

test("map count shows the total only when the 200-shop limit is exceeded", () => {
  assert.equal(mapShopCountLabel(0), "0件");
  assert.equal(mapShopCountLabel(199), "199件");
  assert.equal(mapShopCountLabel(200), "200件");
  assert.equal(mapShopCountLabel(201), "201件中200件まで表示");
  assert.equal(mapShopCountLabel(1201), "1201件中200件まで表示");
});

test("shopIdsFromRequest validates and deduplicates shop IDs", () => {
  const request = new Request(
    `https://example.test/api?ids=${firstId},${secondId},${firstId}`,
  );

  assert.deepEqual(shopIdsFromRequest(request), [firstId, secondId]);
  assert.equal(
    shopIdsFromRequest(new Request("https://example.test/api?ids=invalid")),
    null,
  );
});

test("invalidShopIdsResponse returns the shared validation error", async () => {
  const response = invalidShopIdsResponse();

  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), {
    error: "酒屋IDを確認してください",
  });
});

test("brand totals can use 500-shop batches while other metadata stays at 50", () => {
  const ids = Array.from(
    { length: 501 },
    (_, index) =>
      `10000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
  );
  const request = (count: number) =>
    new Request(
      `https://example.test/api?ids=${ids.slice(0, count).join(",")}`,
    );

  assert.equal(shopIdsFromRequest(request(50))?.length, 50);
  assert.equal(shopIdsFromRequest(request(51)), null);
  assert.equal(shopIdsFromRequest(request(500), 500)?.length, 500);
  assert.equal(shopIdsFromRequest(request(501), 500), null);
});

test("shop comment counts request only count fields and include shops with no comments", async () => {
  const originalFetch = globalThis.fetch;
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const originalKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.test";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test-key";
  try {
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input));
      assert.equal(url.pathname, "/rest/v1/rpc/latest_shop_comments");
      assert.equal(url.searchParams.get("select"), "shop_id,comment_count");
      assert.deepEqual(JSON.parse(String(init?.body)), {
        p_shop_ids: [firstId, secondId],
      });
      return Response.json([{ shop_id: firstId, comment_count: "3" }]);
    };
    const response = await getCommentCounts(
      new Request(`https://example.test/api/shops/comments?ids=${firstId},${secondId}`),
    );
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { [firstId]: 3, [secondId]: 0 });
  } finally {
    globalThis.fetch = originalFetch;
    if (originalUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
    if (originalKey === undefined)
      delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = originalKey;
  }
});
