import { readFile, writeFile } from "node:fs/promises";
import postgres from "postgres";
import { socialPlatform } from "../src/lib/social-links.ts";

const directory = "tmp/sakenomy-breweries";
const compare = JSON.parse(await readFile(directory + "/comparison.json", "utf8"));
const crawl = JSON.parse(await readFile(directory + "/crawl-result.json", "utf8"));
const websiteChecks = JSON.parse(await readFile(directory + "/website-checks.json", "utf8"));
if (crawl.stop || crawl.processed + crawl.cached !== crawl.total || compare.summary.indexed !== crawl.total) {
  throw new Error("Finish the full sitemap pass before applying matches");
}
if (compare.summary.downloaded !== crawl.total - crawl.failures.length) {
  throw new Error("The comparison must reflect the finished crawl");
}
const platforms = ["facebook", "x", "instagram"];
const websiteHolds = [];
const heldStates = new Set(["unsafe-target", "not-found", "parked", "dns-unresolved"]);
const updates = compare.plan.flatMap((row) => {
  const proposed = { ...row.proposed };
  const check = proposed.website ? websiteChecks[proposed.website] : null;
  if (proposed.website && !check) throw new Error("Missing website check for " + row.id);
  if (check && heldStates.has(check.state)) {
    websiteHolds.push({ id: row.id, name: row.name, url: proposed.website, source: row.source.url, ...check });
    delete proposed.website;
  }
  const additions = Object.keys(proposed);
  if (!additions.length) return [];
  const existing = new Map(row.before.socials.map((url) => [socialPlatform(url), url]));
  const nextSocials = platforms.map((kind) => existing.get(kind) ?? proposed[kind]).filter(Boolean);
  if (existing.has(null) || nextSocials.length !== row.before.socials.length + additions.filter((key) => key !== "website").length ||
      (proposed.website && row.before.website) ||
      (row.prefecture === "山形県" && row.name.includes("亀の井酒造"))) {
    throw new Error("Unexpected update candidate " + row.id);
  }
  return {
    id: row.id, name: row.name, prefecture: row.prefecture,
    old_website: row.before.website, old_socials: row.before.socials,
    website: row.before.website ?? proposed.website ?? null,
    socials: nextSocials, additions, source_url: row.source.url,
    website_check: proposed.website ? check.state : null,
    website_final: proposed.website ? check.final ?? null : null,
  };
});
if (!updates.length || new Set(updates.map((row) => row.id)).size !== updates.length) {
  throw new Error("No valid plan or duplicate brewery IDs");
}

const db = postgres(process.env.DATABASE_URL, { ssl: "require", max: 1, connect_timeout: 10 });
let applied;
try {
  applied = await db.begin(async (tx) => {
    await tx`select set_config('saketan.reason', 'Sakenomyの酒蔵情報欄で照合した公式サイト・SNSリンクを登録', true)`;
    const matches = await tx`
      with candidates as (
        select * from jsonb_to_recordset(${tx.json(updates)}::jsonb)
        as links(id uuid, name text, prefecture text, old_website text,
          old_socials text[], website text, socials text[])
      )
      update public.breweries b set website_url = c.website, social_urls = c.socials
      from candidates c
      where b.id = c.id and b.is_active and b.name = c.name
        and b.prefecture is not distinct from c.prefecture
        and b.website_url is not distinct from c.old_website
        and b.social_urls = c.old_socials
      returning b.id
    `;
    if (matches.length !== updates.length) {
      const changed = new Set(matches.map((row) => row.id));
      throw new Error("Snapshot changed; no updates committed: " +
        updates.filter((row) => !changed.has(row.id)).map((row) => row.name).join(", "));
    }
    return matches.length;
  });
  const saved = await db`select id, website_url, social_urls
    from public.breweries where is_active and id = any(${db.array(updates.map((row) => row.id), 2950)})`;
  const byId = new Map(saved.map((row) => [row.id, row]));
  for (const row of updates) {
    const actual = byId.get(row.id);
    if (!actual || actual.website_url !== row.website || JSON.stringify(actual.social_urls) !== JSON.stringify(row.socials)) {
      throw new Error("Committed result could not be verified for " + row.id);
    }
  }
} finally {
  await db.end();
}

const added = Object.fromEntries(["website", ...platforms].map((kind) =>
  [kind, updates.filter((row) => row.additions.includes(kind)).length]));
await writeFile(directory + "/registered.json", JSON.stringify({ applied, added, websiteHolds, updates }, null, 2) + "\n");
console.log(JSON.stringify({ applied, added, verified: updates.length, websiteHolds: websiteHolds.length }));
