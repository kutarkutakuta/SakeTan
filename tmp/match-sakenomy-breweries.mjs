import { readdir, readFile, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { isIP } from "node:net";
import { load } from "cheerio";
import { instagramUsername } from "../src/lib/instagram-brand-review.ts";
import { socialPlatform } from "../src/lib/social-links.ts";

const directory = "tmp/sakenomy-breweries";
const order = ["facebook", "x", "instagram"];
const local = JSON.parse(await readFile(directory + "/local.json", "utf8"));
const index = JSON.parse(await readFile(directory + "/index.json", "utf8"));
const files = new Set(await readdir(directory + "/raw"));
const source = [];
const issues = [];

function textKey(text = "") {
  return (text ?? "").normalize("NFKC").toLowerCase()
    .replace(/[ァ-ヶ]/g, (letter) => String.fromCharCode(letter.charCodeAt(0) - 0x60))
    .replace(/[\s・･,，.。]+/g, "");
}

const legalEdge = /^(?:株式会社|有限会社|合資会社|合名会社|合同会社|\(株\)|\(有\))|(?:株式会社|有限会社|合資会社|合名会社|合同会社|\(株\)|\(有\))$/g;
function nameKey(name) {
  return textKey(name).replace(legalEdge, "");
}

function readingKey(reading) {
  return textKey(reading)
    .replace(/^(かぶしきがいしゃ|ゆうげんがいしゃ|ごうしがいしゃ|ごうめいがいしゃ|ごうどうがいしゃ)/, "")
    .replace(/(かぶしきがいしゃ|ゆうげんがいしゃ|ごうしがいしゃ|ごうめいがいしゃ|ごうどうがいしゃ)$/, "");
}

function prefectureKey(prefecture) {
  return textKey(prefecture).replace(/^(東京)都$/, "$1").replace(/[県府]$/, "");
}

function brandKeys(name) {
  const full = textKey(name);
  const variant = full.match(/^(.+)\(([^()]+)\)$/);
  const bilingual = name.normalize("NFKC").trim().match(/^([A-Za-z0-9][A-Za-z0-9 .&-]*)\s+([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}].*)$/u);
  return [...new Set([
    full, ...(variant ? variant.slice(1) : []), ...(bilingual ? bilingual.slice(1).map(textKey) : []),
  ].filter(Boolean))];
}

function parseHttp(value, base) {
  try {
    if (!value || /[\\\s]/.test(value.trim())) return null;
    const url = new URL(value, base);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password ||
        url.port || isIP(url.hostname.replace(/^\[|\]$/g, "")) ||
        !url.hostname.includes(".") || /\.(localhost|local|internal|test|invalid)$/.test(url.hostname)) return null;
    return url;
  } catch {
    return null;
  }
}

function socialProfile(value, base) {
  const trimmed = String(value ?? "").trim();
  const qualified = /^(?:www\.)?(?:instagram\.com|facebook\.com|x\.com|twitter\.com)\//i.test(trimmed)
    ? "https://" + trimmed
    : trimmed;
  const url = parseHttp(qualified, base);
  if (!url) return null;
  const kind = socialPlatform(url.href);
  const path = (kind === "x" && url.pathname === "/" && /^#!\/[a-z0-9_]+$/i.test(url.hash)
    ? url.hash.slice(2)
    : url.pathname).replace(/\/+$/, "");
  if (kind === "instagram") {
    const username = instagramUsername(url.href);
    if (username) return [kind, "https://www.instagram.com/" + username + "/"];
  }
  if (kind === "x" && /^\/[a-z0-9_]{1,15}$/i.test(path) &&
      !/^\/(?:share|intent|home|search|explore|login|signup|settings|i)$/i.test(path)) {
    return [kind, "https://x.com" + path.toLowerCase()];
  }
  if (kind === "facebook" && /(^|\.)facebook\.com$/.test(url.hostname)) {
    const id = url.searchParams.get("id");
    if (path === "/profile.php" && /^\d+$/.test(id ?? "")) {
      return [kind, "https://www.facebook.com/profile.php?id=" + id];
    }
    const pathId = /^(?:\/pages\/category\/[^/]+\/[^/]+-|\/pages\/[^/]+\/|\/people\/[^/]+\/|\/[^/]+-|\/)(\d{8,})$/i.exec(path)?.[1];
    if (pathId) return [kind, "https://www.facebook.com/profile.php?id=" + pathId];
    if (/^\/(?:pages\/[^/]+\/\d+|people\/[^/]+\/\d+|[^/]+)$/i.test(path) &&
        !/^\/(?:dialog|sharer?|share\.php|sharer\.php|posts|photo(?:s|\.php)?|watch|reels?|story\.php|groups|events|permalink\.php|login|l\.php|marketplace|help)$/i.test(path) &&
        !/^\/[^/]+\.php$/i.test(path)) {
      return [kind, "https://www.facebook.com" + path + "/"];
    }
  }
  return null;
}

function websiteKey(value) {
  const url = parseHttp(value);
  return url ? url.hostname.replace(/^www\./, "") + url.pathname.replace(/\/+$/, "").toLowerCase() + url.search : "";
}

function bucket(rows, key) {
  const groups = new Map();
  for (const row of rows) {
    const value = key(row);
    if (!value) continue;
    const entries = groups.get(value) ?? [];
    entries.push(row);
    groups.set(value, entries);
  }
  return groups;
}

for (const entry of index) {
  const filename = entry.id + ".html.gz";
  if (!files.has(filename)) {
    issues.push({ ...entry, issue: "fetch-missing" });
    continue;
  }
  const html = gunzipSync(await readFile(directory + "/raw/" + filename)).toString();
  const $ = load(html);
  const title = $('h1[class*="detail_name__"]').first();
  const reading = title.find('[class*="furigana"]').text().trim();
  const name = title.clone().children().remove().end().text().trim();
  const prefecture = title.parent().children('[class*="brewery_area__"]').text().trim();
  const details = $('[class*="brewery_brewery-info__list"]');
  if (!name || !details.length) {
    issues.push({ ...entry, issue: "unrecognized-template", name, prefecture });
    continue;
  }
  const field = (label) => details.find("dt").filter((_, element) => $(element).text().trim() === label).next("dd");
  const urls = (elements) => {
    const anchors = elements.find("a[href]").toArray().map((element) => $(element).attr("href"));
    if (anchors.length) return anchors;
    return elements.text().match(/(?:https?:\/\/|www\.)[^\s　]+/gi) ?? [];
  };
  const address = field("住所").clone().children().remove().end().text().trim();
  const labels = title.parent().find('[class*="brewery_brand__item"]').toArray().map((element) => ({
    name: $(element).clone().children().remove().end().text().trim(),
    reading: $(element).find('[class*="furigana"]').text().trim(),
  })).filter((brand) => brand.name);
  const brands = labels.map((brand) => brand.name);
  const rawWebsites = urls(field("HP"));
  const websiteValues = rawWebsites.flatMap((value) => {
    const trimmed = value.trim();
    if (/^www\.[a-z0-9-]+\.[a-z]+(?:[./]|$)/i.test(trimmed)) return ["https://" + trimmed];
    return trimmed.match(/https?:\/\/[^\s　]+/gi) ?? [trimmed];
  });
  const websites = [...new Set(websiteValues.map((value) => {
    const url = parseHttp(value, entry.url);
    if (!url || socialPlatform(url.href) ||
        /(^|\.)(sakenomy\.jp|sakenowa\.com|sakejapan\.com|niigata-sake\.or\.jp|gunma-sake\.or\.jp|osake\.or\.jp|japansake\.or\.jp|ja\.wikipedia\.org|goo\.gl)$/.test(url.hostname) ||
        /(^|\.)google\.com$/.test(url.hostname) && url.hostname !== "sites.google.com") return null;
    url.hash = "";
    return url.href;
  }).filter(Boolean))];
  if (rawWebsites.length && !websites.length) issues.push({ ...entry, issue: "unsupported-website", urls: rawWebsites });
  const rawSocials = [
    ...urls(field("SNS")),
    ...websiteValues.filter((url) => socialProfile(url, entry.url)),
  ];
  const socials = {};
  for (const kind of order) {
    const values = [...new Set(rawSocials.map((url) => socialProfile(url, entry.url))
      .filter((pair) => pair?.[0] === kind).map((pair) => pair[1]))];
    if (values.length === 1) socials[kind] = values[0];
    if (values.length > 1) issues.push({ ...entry, issue: "multiple-profiles", kind, values });
  }
  const unsupportedSocials = rawSocials.filter((url) => !socialProfile(url, entry.url));
  if (unsupportedSocials.length) issues.push({ ...entry, issue: "unsupported-social", urls: unsupportedSocials });
  if (websites.length > 1) issues.push({ ...entry, issue: "multiple-websites", websites });
  source.push({ ...entry, name, reading, prefecture, address, brands, labels, website: websites.length === 1 ? websites[0] : null, socials });
}

const prefecturalName = (row) => nameKey(row.name) && [prefectureKey(row.prefecture), nameKey(row.name)].join("|");
const sourceByName = bucket(source, prefecturalName);
const localByName = bucket(local, prefecturalName);
const sourceByReading = bucket(source, (row) => readingKey(row.reading) &&
  [prefectureKey(row.prefecture), readingKey(row.reading)].join("|"));
const localSocials = new Map();
const sourceSocials = new Map();
const sourceWebsites = bucket(source, (row) => websiteKey(row.website));
const localWebsites = bucket(local.filter((row) => row.is_active), (row) => websiteKey(row.website_url));
function track(groups, url, id) {
  const ids = groups.get(url) ?? new Set();
  ids.add(id);
  groups.set(url, ids);
}
for (const row of local.filter((entry) => entry.is_active)) {
  for (const url of row.social_urls) {
    const profile = socialProfile(url);
    if (profile) track(localSocials, profile[1].toLowerCase(), row.id);
  }
}
for (const row of source) {
  for (const url of Object.values(row.socials)) track(sourceSocials, url.toLowerCase(), row.id);
}

const confirmed = [];
const review = [];
const matchesWithNoLinks = [];
const completeMatches = [];
const permanentHold = [];
for (const row of local.filter((entry) => entry.is_active)) {
  if (prefectureKey(row.prefecture) === "山形" && nameKey(row.name).includes("亀の井酒造")) {
    permanentHold.push({ id: row.id, name: row.name, prefecture: row.prefecture });
    continue;
  }
  const oldSocials = new Map(row.social_urls.map((url) => [socialPlatform(url), url]));
  const alreadyComplete = row.website_url && order.every((kind) => oldSocials.has(kind));
  const nameCandidates = sourceByName.get(prefecturalName(row)) ?? [];
  const reading = readingKey(row.name_kana);
  const readingCandidates = reading ? sourceByReading.get([prefectureKey(row.prefecture), reading].join("|")) ?? [] : [];
  const keys = new Set(row.brands.flatMap(brandKeys));
  const brandReadings = new Set((row.brand_readings ?? []).map(textKey).filter((value) => value.length >= 3));
  const candidates = [...new Set([...nameCandidates, ...readingCandidates])].map((candidate) => {
    const matchedBrands = candidate.labels.filter((brand) =>
      brandKeys(brand.name).some((key) => keys.has(key)) || brandReadings.has(textKey(brand.reading)),
    ).map((brand) => brand.name);
    const siteKey = websiteKey(candidate.website);
    const corroboratedSite = siteKey && siteKey === websiteKey(row.website_url);
    const corroboratedSocial = [...oldSocials.values()].some((url) => {
      const parsed = socialProfile(url);
      return parsed && parsed[1].toLowerCase() === candidate.socials[parsed[0]]?.toLowerCase();
    });
    return { candidate, sameName: nameCandidates.includes(candidate), matchedBrands, corroboratedSite: Boolean(corroboratedSite), corroboratedSocial };
  });
  const strong = candidates.filter(({ sameName, matchedBrands, corroboratedSite, corroboratedSocial }) => {
    if (!prefectureKey(row.prefecture)) return false;
    if (sameName && (corroboratedSite || corroboratedSocial)) return true;
    return matchedBrands.length && (sameName || (nameCandidates.length === 0 && reading.length >= 4));
  });
  if (strong.length !== 1 || (localByName.get(prefecturalName(row)) ?? []).filter((entry) => entry.is_active).length > 1) {
    if (!alreadyComplete) review.push({ id: row.id, name: row.name, prefecture: row.prefecture, brands: row.brands,
      reason: strong.length > 1 ? "ambiguous" : candidates.length ? "insufficient-evidence" : "no-match",
      candidates, website: row.website_url, socials: row.social_urls });
    continue;
  }
  const { candidate, ...evidence } = strong[0];
  const proposed = {};
  const held = {};
  if (!row.website_url && candidate.website) {
    const key = websiteKey(candidate.website);
    if ((sourceWebsites.get(key)?.length ?? 0) > 1 ||
        localWebsites.get(key)?.some((other) => other.id !== row.id)) held.website = candidate.website;
    else proposed.website = candidate.website;
  }
  for (const kind of order) {
    const url = candidate.socials[kind];
    if (!url || oldSocials.has(kind)) continue;
    const key = url.toLowerCase();
    if ((sourceSocials.get(key)?.size ?? 0) > 1 ||
        [...(localSocials.get(key) ?? [])].some((id) => id !== row.id)) held[kind] = url;
    else proposed[kind] = url;
  }
  const match = { id: row.id, name: row.name, prefecture: row.prefecture, before: {
    website: row.website_url, socials: row.social_urls,
  }, source: candidate, evidence, proposed, held };
  if (alreadyComplete) completeMatches.push(match);
  else if (Object.keys(proposed).length) confirmed.push(match);
  else matchesWithNoLinks.push(match);
}

const competing = bucket([...confirmed, ...matchesWithNoLinks, ...completeMatches], (row) => row.source.id);
const conflicts = new Set([...competing.values()].filter((group) => group.length > 1).flatMap((group) => group.map((row) => row.id)));
const plan = confirmed.filter((row) => !conflicts.has(row.id));
for (const row of [...confirmed, ...matchesWithNoLinks].filter((entry) => conflicts.has(entry.id))) {
  review.push({ ...row, reason: "same-source-matches-multiple-local-rows" });
}
const counts = (rows, entry) => Object.fromEntries(["website", ...order].map((kind) =>
  [kind, rows.filter((row) => entry(row, kind)).length]));
const summary = {
  indexed: index.length, downloaded: index.filter(({ id }) => files.has(id + ".html.gz")).length,
  parsed: source.length, sourceWithoutLinks: source.filter((row) => !row.website && !Object.keys(row.socials).length).length,
  sourceLinks: counts(source, (row, kind) => kind === "website" ? row.website : row.socials[kind]),
  confirmed: plan.length, proposed: counts(plan, (row, kind) => row.proposed[kind]),
  review: review.length, matchesWithNoLinks: matchesWithNoLinks.filter((row) => !conflicts.has(row.id)).length,
  issues: Object.fromEntries([...bucket(issues, (row) => row.issue)].map(([key, rows]) => [key, rows.length])),
  held: counts([...plan, ...matchesWithNoLinks], (row, kind) => row.held[kind]),
  permanentHold,
};
const results = { summary, source, plan, review, matchesWithNoLinks, issues };
await writeFile(directory + "/comparison.json", JSON.stringify(results, null, 2) + "\n");
console.log(JSON.stringify(summary));
