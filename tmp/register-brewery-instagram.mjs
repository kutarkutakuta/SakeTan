import { readFile, writeFile } from "node:fs/promises";
import postgres from "postgres";
import { instagramUsername } from "../src/lib/instagram-brand-review.ts";
import { socialPlatform } from "../src/lib/social-links.ts";

const directory = "tmp/sakenomy-breweries";
const read = async (name) => JSON.parse(await readFile(directory + "/" + name + ".json", "utf8"));
const recheck = process.argv.includes("--identity-recheck");
const suffix = recheck ? "-identity-recheck" : "";
const [local, approved] = await Promise.all([
  read(recheck ? "instagram-recheck-local" : "instagram-local"),
  read("instagram-approved" + suffix),
]);
const byId = new Map(local.map((row) => [row.id, row]));
const order = ["facebook", "x", "instagram"];
const proposed = approved.map((entry) => {
  const row = byId.get(entry.id);
  if (!row || !entry.evidence || instagramUsername(entry.url) !== entry.username ||
      row.social_urls.some((url) => socialPlatform(url) === "instagram") ||
      (row.prefecture === "山形県" && row.name.includes("亀の井酒造"))) {
    throw new Error("Invalid approval for " + entry.id);
  }
  const urls = new Map(row.social_urls.map((url) => [socialPlatform(url), url]));
  if (urls.has(null) || urls.size !== row.social_urls.length) throw new Error("Invalid existing SNS links for " + row.id);
  urls.set("instagram", entry.url);
  return {
    ...entry, name: row.name, prefecture: row.prefecture, old_website: row.website_url,
    old_socials: row.social_urls, socials: order.map((kind) => urls.get(kind)).filter(Boolean),
  };
});
if (!proposed.length || new Set(proposed.map((row) => row.id)).size !== proposed.length ||
    new Set(proposed.map((row) => row.username)).size !== proposed.length) {
  throw new Error("Empty approval or duplicate brewery/account");
}

const db = postgres(process.env.DATABASE_URL, { ssl: "require", max: 1, connect_timeout: 10 });
let skipped;
let updated;
try {
  ({ skipped, updated } = await db.begin(async (tx) => {
    await tx`select set_config('saketan.reason', '蔵元の公式サイトなどで確認したInstagramリンクを登録', true)`;
    const existing = await tx`select id, social_urls from public.breweries where is_active and cardinality(social_urls) > 0`;
    const seen = new Set(existing.flatMap((row) => row.social_urls.map(instagramUsername)).filter(Boolean));
    const safe = proposed.filter((row) => !seen.has(row.username));
    const skipped = proposed.filter((row) => seen.has(row.username));
    const updated = await tx`
      with candidates as (
        select * from jsonb_to_recordset(${tx.json(safe)}::jsonb)
        as e(id uuid, name text, prefecture text, old_website text, old_socials text[], socials text[])
      )
      update public.breweries b set social_urls = e.socials
      from candidates e
      where b.id = e.id and b.is_active and b.name = e.name
        and b.prefecture is not distinct from e.prefecture
        and b.website_url is not distinct from e.old_website and b.social_urls = e.old_socials
      returning b.id
    `;
    if (updated.length !== safe.length) throw new Error("Snapshot changed; transaction rolled back");
    return { skipped, updated: safe };
  }));
  const saved = await db`select id, social_urls from public.breweries
    where is_active and id = any(${db.array(updated.map((row) => row.id), 2950)})`;
  const found = new Map(saved.map((row) => [row.id, row.social_urls]));
  if (updated.some((row) => JSON.stringify(found.get(row.id)) !== JSON.stringify(row.socials))) {
    throw new Error("Post-commit verification mismatch");
  }
} finally {
  await db.end();
}
await writeFile(directory + "/instagram-registered" + suffix + ".json", JSON.stringify({ updated, skipped }, null, 2) + "\n");
const lines = [
  "# 酒蔵のInstagram追加登録", "",
  `Instagramを追加した酒蔵は${updated.length}蔵。DBから読み返して確認した。既存アカウントとの重複で保留したものは${skipped.length}蔵。`, "",
  "| 酒蔵 | 都道府県 | Instagram | 確認元 |", "| --- | --- | --- | --- |",
  ...updated.map((row) => {
    const additional = row.additionalEvidence ? ` / [蔵元の照合資料](<${row.additionalEvidence}>)` : "";
    return `| ${row.name} | ${row.prefecture} | [@${row.username}](<${row.url}>) | [${row.kind}](<${row.evidence}>)${additional} |`;
  }),
];
await writeFile(directory + "/instagram-report" + suffix + ".md", lines.join("\n") + "\n");
console.log(JSON.stringify({ updated: updated.length, skipped: skipped.length, verified: updated.length }));
