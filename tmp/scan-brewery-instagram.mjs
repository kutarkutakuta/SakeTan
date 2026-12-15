import { readFile, writeFile } from "node:fs/promises";
import { load } from "cheerio";
import { getPage } from "./check-sakenomy-websites.mjs";
import { instagramUsername } from "../src/lib/instagram-brand-review.ts";
import { socialPlatform } from "../src/lib/social-links.ts";

const directory = "tmp/sakenomy-breweries";
const read = async (name) => JSON.parse(await readFile(directory + "/" + name + ".json", "utf8"));
const [local, evidence] = await Promise.all([read("instagram-local"), read("comparison")]);
const targets = local.filter((row) => !row.social_urls.some((url) => socialPlatform(url) === "instagram") &&
  !(row.prefecture === "山形県" && row.name.includes("亀の井酒造")));
const sourceCandidates = new Map();
const supplementalSites = new Map([
  ["葵酒造|新潟県", "https://aoi-brewery.jp/"],
  ["ハッピー太郎醸造所|滋賀県", "https://happytaro.jp/about/"],
  ["市野屋|長野県", "https://ichinoya.com/"],
  ["西飯田酒造店|長野県", "https://sekizen87.com/"],
  ["勝屋酒造|福岡県", "https://katsuyashuzo.com/?mode=f1"],
  ["菊水酒造|高知県", "https://tosa-sake.jp/brewery04/"],
]);
const additionalSite = (row) => supplementalSites.get(row.name + "|" + row.prefecture);
for (const row of evidence.review) {
  const sources = (row.candidates ?? (row.source ? [{ candidate: row.source }] : []))
    .map(({ candidate }) => candidate).filter((source) => source.socials.instagram);
  if (sources.length) sourceCandidates.set(row.id, sources);
}
const urls = new Set();
for (const row of targets) {
  if (row.website_url) urls.add(row.website_url);
  if (additionalSite(row)) urls.add(additionalSite(row));
  for (const source of sourceCandidates.get(row.id) ?? []) if (source.website) urls.add(source.website);
}

function absolute(raw, base) {
  try {
    return new URL(raw, base);
  } catch {
    return null;
  }
}

function inspect(body, url) {
  const $ = load(body);
  const title = $("title").first().text().trim().slice(0, 220);
  const headers = [
    $('meta[property="og:site_name"]').attr("content"), $('meta[property="og:title"]').attr("content"),
    ...$("h1").toArray().slice(0, 3).map((el) => $(el).text().trim()),
  ].filter(Boolean).map((value) => value.slice(0, 130));
  const accounts = new Map();
  const record = (value, context) => {
    const href = absolute(value, url);
    const username = href && instagramUsername(href.href);
    if (!username) return;
    const item = accounts.get(username) ?? { username, url: "https://www.instagram.com/" + username + "/", labels: [] };
    if (!item.labels.includes(context)) item.labels.push(context);
    accounts.set(username, item);
  };
  for (const el of $("a[href]").toArray()) {
    const link = $(el);
    const parent = link.closest("header,footer,nav,[class*='sns'],[id*='sns'],[class*='social']");
    const region = parent.length ? parent[0].tagName + " " + (parent.attr("class") ?? "") : "";
    const label = [link.attr("aria-label"), link.attr("title"), link.find("img").first().attr("alt"),
      link.text().trim().replace(/\s+/g, " ")].filter(Boolean).join(" ");
    record(link.attr("href"), [region.trim(), label, link.attr("rel") === "me" ? "rel=me" : ""].filter(Boolean).join(" | ").slice(0, 160));
  }
  function findSameAs(value) {
    if (Array.isArray(value)) {
      for (const item of value) findSameAs(item);
      return;
    }
    if (!value || typeof value !== "object") return;
    const types = [value["@type"]].flat();
    if (types.some((type) => /Organization|Winery|Brewery|Business|Corporation/.test(type ?? ""))) {
      for (const sameAs of [value.sameAs].flat()) {
        if (typeof sameAs === "string") record(sameAs, "organization: " + String(value.name ?? "").slice(0, 100));
      }
    }
    if (value["@graph"]) findSameAs(value["@graph"]);
  }
  for (const script of $('script[type="application/ld+json"]').toArray()) {
    try {
      findSameAs(JSON.parse($(script).text()));
    } catch {
      // A malformed JSON-LD block does not affect ordinary links.
    }
  }
  return { title, headers: [...new Set(headers)], accounts: [...accounts.values()] };
}

async function check(value) {
  let url = absolute(value);
  if (!url) return { state: "invalid" };
  try {
    for (let hops = 0; hops <= 4; hops++) {
      if (socialPlatform(url.href)) return { state: "redirect-to-social", final: url.href };
      const page = await getPage(url, 2 * 1024 * 1024);
      if (page.invalid) return { state: "invalid", final: url.href };
      if (page.status >= 300 && page.status < 400 && page.redirectsTo) {
        url = new URL(page.redirectsTo, url);
        continue;
      }
      if (page.status < 200 || page.status >= 300 || !page.body) {
        return { state: "unavailable", status: page.status, final: url.href };
      }
      return { state: "checked", final: url.href, ...inspect(page.body, url) };
    }
    return { state: "unavailable", reason: "redirect-limit" };
  } catch (error) {
    return { state: "unavailable", reason: error.code ?? error.name, final: url.href };
  }
}

const cacheFile = directory + "/instagram-website-checks.json";
let checked = {};
try {
  checked = JSON.parse(await readFile(cacheFile, "utf8"));
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
const entries = [...urls].filter((url) => !checked[url]);
let cursor = 0;
await Promise.all(Array.from({ length: 14 }, async () => {
  while (cursor < entries.length) {
    const url = entries[cursor++];
    checked[url] = await check(url);
  }
}));
await writeFile(cacheFile, JSON.stringify(checked, null, 2) + "\n");
const rows = targets.map((row) => ({
  ...row, official: row.website_url ? checked[row.website_url] : null,
  supplemental: checked[additionalSite(row)] ?? null,
  sourceCandidates: (sourceCandidates.get(row.id) ?? []).map((source) => ({
    source, result: source.website ? checked[source.website] : null,
  })),
}));
await writeFile(directory + "/instagram-candidates.json", JSON.stringify(rows, null, 2) + "\n");
const counts = {
  targeted: targets.length, requested: entries.length, sites: urls.size,
  checked: [...urls].filter((url) => checked[url].state === "checked").length,
  officialLinks: rows.filter((row) => row.official?.accounts?.length).length,
  sourceCandidates: rows.filter((row) => row.sourceCandidates.length).length,
};
console.log(JSON.stringify(counts));
