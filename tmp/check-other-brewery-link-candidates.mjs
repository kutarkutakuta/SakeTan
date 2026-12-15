import { readFile, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { load } from "cheerio";
import { instagramUsername } from "../src/lib/instagram-brand-review.ts";
import { socialPlatform } from "../src/lib/social-links.ts";

const directory = "tmp/sakenomy-breweries";
const read = async (key) => JSON.parse(await readFile(directory + "/" + key + ".json", "utf8"));
const [rows, archive] = await Promise.all([read("instagram-recheck-local"), read("comparison")]);
const local = rows.filter((row) => row.is_active);
const byId = new Map(local.map((row) => [row.id, row]));
const review = archive.review.filter((row) => byId.has(row.id) && row.candidates?.length);
const checked = new Map();
const normalized = (text) => (text ?? "").normalize("NFKC").toLowerCase().replace(/[\s・･]/g, "");
const readDescription = async (source) => {
  if (checked.has(source.id)) return checked.get(source.id);
  const $ = load(gunzipSync(await readFile(directory + "/raw/" + source.id + ".html.gz")).toString());
  const about = $('[class*="brewery_about__text"]').first();
  const links = about.find("a[href]").toArray().map((el) => $(el).attr("href"));
  const plain = about.text();
  const instagram = [...new Set([
    ...links, ...(plain.match(/https?:\/\/(?:www\.)?instagram\.com\/[^\s　"'<>）]+/gi) ?? []),
  ].map(instagramUsername).filter(Boolean).map((username) => "https://www.instagram.com/" + username + "/"))];
  const data = { biography: normalized(plain), instagram };
  checked.set(source.id, data);
  return data;
};

const suggestions = [];
for (const match of review) {
  const row = byId.get(match.id);
  const existing = new Set(row.social_urls.map(socialPlatform));
  const confined = match.candidates.filter((candidate) => candidate.sameName);
  if (confined.length !== 1) continue;
  const source = confined[0].candidate;
  const fields = Object.fromEntries(Object.entries(source.socials).filter(([kind]) => !existing.has(kind)));
  if (!row.website_url && source.website) fields.website = source.website;
  if (!Object.keys(fields).length) continue;
  const { biography } = await readDescription(source);
  const brands = row.labels.map(({ name }) => name).filter((name) => {
    const value = normalized(name);
    return value.length >= 2 && biography.includes(value) && value !== normalized(row.name);
  });
  suggestions.push({ row, source, fields, brands });
}

const biographies = [];
const knownOwners = new Set(local.flatMap((row) => row.social_urls.map(instagramUsername).filter(Boolean)));
const matched = new Map();
for (const pair of [...archive.plan, ...archive.matchesWithNoLinks]) {
  if (!matched.has(pair.source.id)) matched.set(pair.source.id, pair);
}
for (const pair of matched.values()) {
  const row = byId.get(pair.id);
  if (!row || row.social_urls.some(instagramUsername) || pair.source.socials.instagram) continue;
  const { instagram } = await readDescription(pair.source);
  const urls = instagram.filter((url) => !knownOwners.has(instagramUsername(url)));
  if (urls.length) biographies.push({ row, source: pair.source, urls });
}
await writeFile(directory + "/instagram-other-link-candidates.json", JSON.stringify({ suggestions, biographies }, null, 2) + "\n");
console.log(JSON.stringify({
  suggestions: suggestions.length, withBrandInBiography: suggestions.filter((row) => row.brands.length).length,
  instagramSuggestions: suggestions.filter((row) => row.fields.instagram).length, biographies: biographies.length,
}));
