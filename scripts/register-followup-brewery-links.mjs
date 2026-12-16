import { readFile, writeFile } from "node:fs/promises";
import postgres from "postgres";
import { instagramUsername } from "../src/lib/instagram-brand-review.ts";
import { socialPlatform } from "../src/lib/social-links.ts";

const directory = "tmp/sakenomy-breweries";
const batch = process.argv[2] ?? "followup-links";
if (!/^[a-z0-9-]+$/.test(batch)) throw new Error("Invalid batch name");
const plan = JSON.parse(await readFile(directory + "/" + batch + "-approved.json", "utf8"));
const order = ["facebook", "x", "instagram"];
const db = postgres(process.env.DATABASE_URL, { ssl: "require", max: 1, connect_timeout: 10 });
if (!plan.length || new Set(plan.map((row) => row.id)).size !== plan.length) {
  throw new Error("No link updates or duplicate brewery IDs");
}

function key(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return "";
  }
  const kind = socialPlatform(value);
  if (kind === "instagram") return instagramUsername(value) ? kind + ":" + instagramUsername(value) : "";
  if (kind === "x") return kind + ":" + url.pathname.toLowerCase().replace(/\/+$/, "");
  return url.hostname.replace(/^www\./, "").replace(/^ja-jp\.|^jajp\./, "") +
    url.pathname.replace(/\/+$/, "") + url.search;
}

let applied;
let held;
try {
  ({ applied, held } = await db.begin(async (tx) => {
    const current = await tx`select id,name,prefecture,website_url,social_urls from public.breweries where is_active`;
    const targets = new Map(current.map((row) => [row.id, row]));
    const used = new Map();
    for (const row of current) {
      for (const url of [row.website_url, ...row.social_urls].filter(Boolean)) {
        const index = key(url);
        if (!used.has(index)) used.set(index, new Set());
        used.get(index).add(row.id);
      }
    }
    const held = [];
    const updates = [];
    for (const approved of plan) {
      const row = targets.get(approved.id);
      if (!row || row.name !== approved.name || row.prefecture !== approved.prefecture ||
          (row.prefecture === "山形県" && row.name.includes("亀の井酒造"))) {
        throw new Error("Brewery identity changed: " + approved.name);
      }
      const existing = new Map(row.social_urls.map((url) => [socialPlatform(url), url]));
      const additions = {};
      const fields = ["website", ...order];
      for (const field of fields) {
        const url = approved.links[field];
        if (!url || (field === "website" ? row.website_url : existing.has(field))) continue;
        if (!approved.evidence[field] || field !== "website" && socialPlatform(url) !== field) {
          throw new Error("Missing approval evidence: " + approved.name + " " + field);
        }
        const value = key(url);
        if (!value || [...(used.get(value) ?? [])].some((id) => id !== row.id)) {
          held.push({ name: row.name, field, url });
          continue;
        }
        additions[field] = url;
        used.set(value, new Set([row.id]));
        if (field !== "website") existing.set(field, url);
      }
      if (!Object.keys(additions).length) continue;
      updates.push({
        ...approved, old_website: row.website_url, old_socials: row.social_urls,
        website: row.website_url ?? additions.website ?? null,
        socials: order.map((kind) => existing.get(kind)).filter(Boolean), additions,
      });
    }
    if (!updates.length) return { applied: [], held };
    await tx`select set_config('saketan.reason', '酒蔵の別表記・旧名を照合し、確認した公式サイトとSNSリンクを登録', true)`;
    const saved = await tx`
      with candidates as (
        select * from jsonb_to_recordset(${tx.json(updates)}::jsonb)
        as e(id uuid,name text,prefecture text,old_website text,old_socials text[],website text,socials text[])
      )
      update public.breweries b set website_url=e.website,social_urls=e.socials
      from candidates e
      where b.id=e.id and b.name=e.name and b.is_active and b.prefecture is not distinct from e.prefecture
        and b.website_url is not distinct from e.old_website and b.social_urls=e.old_socials
      returning b.id
    `;
    if (saved.length !== updates.length) throw new Error("Concurrent link change; transaction rolled back");
    return { applied: updates, held };
  }));
  if (applied.length) {
    const verified = await db`select id,website_url,social_urls from public.breweries
      where id=any(${db.array(applied.map((row) => row.id),2950)})`;
    const verifiedById = new Map(verified.map((row) => [row.id,row]));
    for (const row of applied) {
      const match = verifiedById.get(row.id);
      if (match?.website_url !== row.website || JSON.stringify(match?.social_urls) !== JSON.stringify(row.socials)) {
        throw new Error("Post-commit readback mismatch: " + row.name);
      }
    }
  }
} finally {
  await db.end();
}
const counts = Object.fromEntries(["website", ...order].map((field) => [
  field, applied.filter((row) => row.additions[field]).length,
]));
const labels = { website: "公式サイト", facebook: "Facebook", x: "X", instagram: "Instagram" };
const report = [
  "# 酒蔵の追加リンク登録", "",
  `登録した酒蔵は${applied.length}蔵。公式サイト${counts.website}件、Facebook${counts.facebook}件、X${counts.x}件、Instagram${counts.instagram}件。`, "",
  "| 酒蔵 | 都道府県 | 追加リンク | 確認元 |", "| --- | --- | --- | --- |",
  ...applied.map((row) => {
    const links = Object.entries(row.additions);
    const sources = [...new Set(links.map(([kind]) => row.evidence[kind]))];
    return `| ${row.name.replaceAll("|","\\|")} | ${row.prefecture} | ${links.map(([kind,url]) => `[${labels[kind]}](<${url}>)`).join(" / ")} | ${sources.map((url,i) => `[確認元${i+1}](<${url}>)`).join(" / ")} |`;
  }),
];
await writeFile(directory + "/" + batch + "-registered.json", JSON.stringify({ applied, counts, held }, null, 2) + "\n");
await writeFile(directory + "/" + batch + "-report.md", report.join("\n") + "\n");
console.log(JSON.stringify({ updated: applied.length, counts, verified: applied.length, duplicateHolds: held.length }));
