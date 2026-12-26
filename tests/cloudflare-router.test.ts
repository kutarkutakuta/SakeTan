import assert from "node:assert/strict";
import test from "node:test";
import router from "../src/cloudflare-router";

test("old login links cannot start OAuth on GET or HEAD", async () => {
  for (const method of ["GET", "HEAD"]) {
    const response = await router.fetch(
      new Request("https://example.com/auth/login?provider=google", { method }),
      { ASSETS: { fetch: async () => new Response() } },
      undefined,
    );
    assert.equal(response.status, 405);
    assert.equal(response.headers.get("Allow"), "POST");
  }
});

test("the former public footprint ranking URL redirects to shun", async () => {
  const response = await router.fetch(
    new Request("https://example.com/footprints?test=1"),
    { ASSETS: { fetch: async () => new Response() } },
    undefined,
  );
  assert.equal(response.status, 308);
  assert.equal(
    response.headers.get("Location"),
    "https://example.com/shun?test=1",
  );
});

test("ID pages serve the static shell while missing pages redirect home", async () => {
  const fetched: string[] = [];
  const env = {
    ASSETS: {
      fetch: async (request: Request) => {
        fetched.push(new URL(request.url).pathname);
        return new Response("static shell");
      },
    },
  };

  for (const path of [
    "/shops/shop-id",
    "/brands/brand-id",
    "/breweries/brewery-id",
    "/edit/shop/new",
  ]) {
    const response = await router.fetch(
      new Request(`https://example.com${path}`),
      env,
      undefined,
    );
    assert.equal(await response.text(), "static shell");
  }
  assert.deepEqual(fetched, [
    "/detail-shell",
    "/detail-shell",
    "/detail-shell",
    "/detail-shell",
  ]);

  const missing = await router.fetch(
    new Request("https://example.com/unknown"),
    env,
    undefined,
  );
  assert.equal(missing.status, 307);
  assert.equal(missing.headers.get("Location"), "https://example.com/");
  assert.equal(fetched.length, 4);

  const staleApi = await router.fetch(
    new Request("https://example.com/api/action"),
    env,
    undefined,
  );
  assert.equal(staleApi.status, 410);
});

test("the retired edit index redirects to the corresponding listing", async () => {
  const env = {
    ASSETS: { fetch: async () => new Response("static shell") },
  };
  for (const [legacy, destination] of [
    ["/edit", "/brands"],
    ["/edit/?type=brewery", "/breweries"],
    ["/edit?type=shop&q=sample+shop", "/shops?q=sample+shop"],
  ]) {
    const response = await router.fetch(
      new Request("https://example.com" + legacy),
      env,
      undefined,
    );
    assert.equal(response.status, 308);
    assert.equal(
      response.headers.get("Location"),
      "https://example.com" + destination,
    );
  }
});

test("legacy master edit URLs redirect to the editor on the public detail page", async () => {
  const env = {
    ASSETS: { fetch: async () => new Response("static shell") },
  };
  for (const [legacy, destination] of [
    [
      "/edit/brand/brand-id?return_to=%2Fbrands",
      "/brands/brand-id?return_to=%2Fbrands&edit=1",
    ],
    ["/edit/brewery/brewery-id", "/breweries/brewery-id?edit=1"],
    [
      "/edit/shop/shop-id?return_to=%2Fhistory",
      "/shops/shop-id?return_to=%2Fhistory&edit=1",
    ],
  ]) {
    const response = await router.fetch(
      new Request(`https://example.com${legacy}`),
      env,
      undefined,
    );
    assert.equal(response.status, 308);
    assert.equal(
      response.headers.get("Location"),
      `https://example.com${destination}`,
    );
  }
});

test("crawler files are served as static assets", async () => {
  const fetched: string[] = [];
  const env = {
    ASSETS: {
      fetch: async (request: Request) => {
        fetched.push(new URL(request.url).pathname);
        return new Response("static crawler file");
      },
    },
  };

  for (const path of ["/sitemap.xml", "/robots.txt"]) {
    const response = await router.fetch(
      new Request(`https://example.com${path}`),
      env,
      undefined,
    );
    assert.equal(await response.text(), "static crawler file");
  }
  assert.deepEqual(fetched, ["/sitemap.xml", "/robots.txt"]);
});

test("missing page redirects discard query parameters and support HEAD", async () => {
  const env = {
    ASSETS: { fetch: async () => new Response("static shell") },
  };
  for (const method of ["GET", "HEAD"]) {
    const response = await router.fetch(
      new Request("https://example.com/unknown?brand_id=invalid", { method }),
      env,
      undefined,
    );
    assert.equal(response.status, 307);
    assert.equal(response.headers.get("Location"), "https://example.com/");
  }
});

test("missing assets and unsupported methods are not redirected", async () => {
  const env = {
    ASSETS: { fetch: async () => new Response("static shell") },
  };
  for (const path of [
    "/_next/static/missing.js",
    "/missing.png",
    "/favicon.ico",
  ]) {
    const response = await router.fetch(
      new Request(`https://example.com${path}`),
      env,
      undefined,
    );
    assert.equal(response.status, 404);
    assert.equal(response.headers.get("Location"), null);
  }
  const response = await router.fetch(
    new Request("https://example.com/unknown", { method: "POST" }),
    env,
    undefined,
  );
  assert.equal(response.status, 405);
});
test("the former personal footprints URL redirects to the standalone ledger", async () => {
  const response = await router.fetch(
    new Request("https://example.com/account/footprints"),
    { ASSETS: { fetch: async () => new Response() } },
    undefined,
  );
  assert.equal(response.status, 308);
  assert.equal(
    response.headers.get("Location"),
    "https://example.com/my-ledger",
  );
});
