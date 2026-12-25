import assert from "node:assert/strict";
import test from "node:test";
import { handleAction } from "../src/lib/browser-api/routes/action/route";
import { POST as recordView } from "../src/app/api/footprints/view/route";

test("a temporary authentication failure does not replace the user's session with an anonymous account", async () => {
  let anonymousSignIns = 0;
  const db = {
    auth: {
      getUser: async () => ({
        data: { user: null },
        error: { name: "AuthRetryableFetchError" },
      }),
      signInAnonymously: async () => {
        anonymousSignIns++;
        throw new Error("unexpected anonymous sign-in");
      },
    },
  } as unknown as Parameters<typeof handleAction>[0];

  const response = await handleAction(db, {
    kind: "shop_post",
    id: "10000000-0000-4000-8000-000000000001",
    shop_id: "10000000-0000-4000-8000-000000000002",
    is_visited: true,
    brand_ids: [],
    comment: "",
  });

  assert.equal(response.status, 503);
  assert.equal(anonymousSignIns, 0);
});

test("a private entry never falls back to the old public write API", async () => {
  const calls: string[] = [];
  const db = {
    auth: { getUser: async () => ({ data: { user: {} } }) },
    rpc: async (name: string, args: { p_is_private: boolean }) => {
      calls.push(name);
      assert.equal(args.p_is_private, true);
      return { error: { code: "PGRST202" } };
    },
  } as unknown as Parameters<typeof handleAction>[0];
  const entry = {
    id: "10000000-0000-4000-8000-000000000001",
    shop_id: "10000000-0000-4000-8000-000000000002",
    is_visited: false,
    is_private: true,
    brand_ids: [],
    comment: "メモ",
  };
  assert.equal(
    (await handleAction(db, { ...entry, kind: "shop_post" })).status,
    503,
  );
  assert.equal(
    (
      await handleAction(db, {
        ...entry,
        kind: "shop_post_edit",
        was_private: false,
      })
    ).status,
    503,
  );
  assert.deepEqual(calls, [
    "record_shop_post_with_progress",
    "edit_my_shop_post",
  ]);
});

test("view counting verifies the access token without refreshing auth cookies", async (t) => {
  const env = {
    NEXT_PUBLIC_SUPABASE_URL: "https://example.invalid",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "test-publishable-key",
    SUPABASE_SECRET_KEY: "test-secret-key",
  };
  for (const [key, value] of Object.entries(env)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  const paths: string[] = [];
  const token = "test-access-token";
  t.mock.method(
    globalThis,
    "fetch",
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      const path = new URL(request.url).pathname;
      paths.push(path);
      assert.equal(request.headers.get("authorization"), `Bearer ${token}`);
      if (path === "/auth/v1/user")
        return Response.json({ id: "test-user", is_anonymous: false });
      if (path === "/rest/v1/rpc/is_admin") return Response.json(true);
      throw new Error(`Unexpected request to ${path}`);
    },
  );
  const response = await recordView(
    new Request("https://example.invalid/api/footprints/view", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "sec-fetch-site": "same-origin",
        "User-Agent": "Mozilla/5.0 Chrome/130.0 Safari/537.36",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        type: "shop",
        id: "10000000-0000-4000-8000-000000000001",
      }),
    }),
  );
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("set-cookie"), null);
  assert.equal(response.headers.get("X-Saketan-Footprint-Recorded"), null);
  assert.deepEqual(paths, ["/auth/v1/user", "/rest/v1/rpc/is_admin"]);
});

test("only a newly recorded view starts the browser deduplication window", async (t) => {
  const env = {
    NEXT_PUBLIC_SUPABASE_URL: "https://example.invalid",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "test-publishable-key",
    SUPABASE_SECRET_KEY: "test-secret-key",
  };
  for (const [key, value] of Object.entries(env)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  let result = true;
  t.mock.method(
    globalThis,
    "fetch",
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      assert.equal(
        new URL(request.url).pathname,
        "/rest/v1/rpc/record_footprint",
      );
      return Response.json(result);
    },
  );
  const request = () =>
    new Request("https://example.invalid/api/footprints/view", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "sec-fetch-site": "same-origin",
        "User-Agent": "Mozilla/5.0 Chrome/130.0 Safari/537.36",
      },
      body: JSON.stringify({
        type: "shop",
        id: "10000000-0000-4000-8000-000000000001",
        browserId: "10000000-0000-4000-8000-000000000002",
      }),
    });
  assert.equal(
    (await recordView(request())).headers.get("X-Saketan-Footprint-Recorded"),
    "1",
  );
  result = false;
  assert.equal(
    (await recordView(request())).headers.get("X-Saketan-Footprint-Recorded"),
    null,
  );
});
