import test from "node:test";
import assert from "node:assert/strict";
import { dealerEntries, dealerUrl, matchDealers } from "../src/lib/dealer-list";
import { checkDealerPage } from "../src/lib/dealer-scheduled";
import { fetchDealerDocument } from "../src/lib/dealer-fetch";

test("monitoring detects non-store text, image references and PDF updates without matching", async (t) => {
  let body = "<p>店舗一覧</p>",
    type = "text/html";
  t.mock.method(globalThis, "fetch", async (input: URL) =>
    input.pathname === "/robots.txt"
      ? new Response("", { status: 404 })
      : new Response(body, { headers: { "Content-Type": type } }),
  );
  const read = () => fetchDealerDocument("https://example.com/shops");
  const first = await read();
  assert.equal(dealerEntries(first.document!).length, 0);
  body += "<script>dynamic()</script>";
  assert.equal((await read()).hash, first.hash);
  body += "<p>新規の販売先</p>";
  const second = await read();
  assert.notEqual(second.hash, first.hash);
  body += '<img src="map.png">';
  assert.notEqual((await read()).hash, second.hash);
  type = "application/pdf";
  body = "%PDF-1.4";
  const pdf = await read();
  assert.equal(pdf.document, null);
  body += " updated";
  assert.notEqual((await read()).hash, pdf.hash);
});

const html =
  "<h2>神奈川県</h2><table><tr><td>（株）髙橋酒店</td><td>045-123-4567</td><td>横浜市中区本町1-2</td></tr></table>";
const shop = {
  id: "yokohama",
  name: "高橋酒店",
  prefecture: "神奈川県",
  city: "横浜市中区",
};

test("dealer matching requires a unique name and municipality and respects per-store brands", () => {
  const entries = dealerEntries(html);
  assert.deepEqual(entries, [
    { name: "(株)髙橋酒店", location: "神奈川県横浜市中区本町1-2" },
  ]);
  const other = { ...shop, id: "other", city: "横浜市西区" };
  assert.equal(matchDealers(entries, [shop, other])[0].shop_id, shop.id);
  assert.equal(
    matchDealers(entries, [shop, { ...shop, id: "another" }])[0].shop_id,
    null,
  );
  assert.equal(matchDealers(entries, [other])[0].shop_id, null);
  const row = (label: string) =>
    '<li class="store"><h4>' +
    label +
    '酒店</h4><ul class="product-list"><li>' +
    label +
    "</li></ul><p>〒123-4567 神奈川県横浜市中区本町</p></li>";
  assert.deepEqual(
    dealerEntries(row("風の森") + row("S風の森"), "風の森").map((x) => x.name),
    ["風の森酒店"],
  );
});

test("dealer checks respect robots, keep credentials private and skip unchanged dictionaries", async (t) => {
  for (const url of [
    "http://example.com",
    "https://127.0.0.1",
    "https://[::1]",
    "https://user@example.com",
    "https://localhost",
    "https://example.com:8080/",
  ])
    assert.throws(() => dealerUrl(url));
  let hash: string | null = null,
    denied = false;
  const paths: string[] = [];
  const results: {
    p_hash: string;
    p_rows: { shop_id: string }[] | null;
    p_error?: string;
  }[] = [];
  t.mock.method(globalThis, "fetch", async (input: URL, init: RequestInit) => {
    const path = input.pathname.split("/").pop()!;
    paths.push(path);
    assert.equal(init.redirect, "manual");
    if (input.host === "example.com") {
      assert.equal(new Headers(init.headers).has("apikey"), false);
      assert.equal(new Headers(init.headers).has("Authorization"), false);
      if (path === "robots.txt")
        return new Response(
          "User-agent: *\nDisallow: " + (denied ? "/" : "/admin"),
        );
      return new Response(html, { headers: { "content-type": "text/html" } });
    }
    if (path === "claim_dealer_page")
      return Response.json({
        token: "job",
        url: "https://example.com/list",
        match: true,
        hash,
      });
    if (path === "dealer_shop_dictionary") return Response.json([shop]);
    results.push(JSON.parse(String(init.body)));
    return Response.json(true);
  });
  const env = {
    NEXT_PUBLIC_SUPABASE_URL: "https://db.example.org",
    SUPABASE_SECRET_KEY: "secret",
  };
  await checkDealerPage(env);
  assert.equal(results[0].p_rows?.[0].shop_id, shop.id);
  hash = results[0].p_hash;
  await checkDealerPage(env);
  assert.equal(results[1].p_rows, null);
  assert.equal(paths.filter((p) => p === "dealer_shop_dictionary").length, 1);
  denied = true;
  await checkDealerPage(env);
  assert.match(results[2].p_error!, /robots/);
  assert.equal(paths.filter((p) => p === "list").length, 2);
});
