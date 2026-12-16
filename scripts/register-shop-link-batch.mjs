import { readFile, writeFile } from "node:fs/promises";
import postgres from "postgres";
import { socialPlatform } from "../src/lib/social-links.ts";
import { instagramUsername } from "../src/lib/instagram-brand-review.ts";

const batch = process.argv[2];
if (!/^[a-z0-9-]+$/.test(batch ?? "")) throw new Error("Invalid batch name");
const base = "tmp/" + batch;
const plan = JSON.parse(await readFile(base + "-approved.json", "utf8"));
const order = ["facebook", "x", "instagram"];
const names = { official: "公式", ec: "通販", facebook: "Facebook", x: "X", instagram: "Instagram" };
const fields = ["official", "ec", ...order];
if (!plan.length || new Set(plan.map((entry) => entry.id)).size !== plan.length) throw new Error("Invalid plan");

function urlKey(value) {
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return "";
    const kind = socialPlatform(value);
    if (kind === "instagram") return instagramUsername(value) ? "instagram:" + instagramUsername(value) : "";
    if (kind === "x") return "x:" + url.pathname.replace(/\/+$/, "").toLowerCase();
    return url.hostname.replace(/^(?:www|ja-jp|jajp)\./, "").toLowerCase() +
      url.pathname.replace(/\/+$/, "").toLowerCase() + url.search;
  } catch {
    return "";
  }
}

const db = postgres(process.env.DATABASE_URL, { ssl: "require", max: 1, connect_timeout: 10 });
let result;
try {
  result = await db.begin(async (tx) => {
    const current = await tx`
      select id,name,prefecture,city,official_website_url as official,online_shop_url as ec,social_urls as sns
      from public.shops where is_active
    `;
    const byId = new Map(current.map((row) => [row.id,row]));
    const usedSocials = new Map();
    for (const row of current) {
      for (const url of row.sns) {
        const key = urlKey(url);
        if (!usedSocials.has(key)) usedSocials.set(key,new Set());
        usedSocials.get(key).add(row.id);
      }
    }
    const held = [];
    const updates = [];
    for (const entry of plan) {
      const row = byId.get(entry.id);
      if (!row || row.name !== entry.name || row.prefecture !== entry.prefecture || row.city !== entry.city) {
        throw new Error("Store identity changed: " + entry.name);
      }
      const socials = new Map(row.sns.map((url) => [socialPlatform(url),url]));
      if (socials.has(null) || socials.size !== row.sns.length) throw new Error("Unexpected stored social links: " + row.name);
      const links = {};
      for (const field of fields) {
        const value = entry.links[field];
        if (!value || (order.includes(field) ? socials.has(field) : row[field])) continue;
        const key = urlKey(value);
        if (!key || !entry.evidence[field] || (order.includes(field) && socialPlatform(value) !== field)) {
          throw new Error("Missing verification: " + row.name + " " + field);
        }
        if (order.includes(field) && [...(usedSocials.get(key) ?? [])].some((id) => id !== row.id)) {
          held.push({ name: row.name, field, value, reason: "social-already-in-use" });
          continue;
        }
        if (!order.includes(field) && key === urlKey(field === "ec" ? row.official ?? links.official : row.ec ?? entry.links.ec)) continue;
        if (order.includes(field)) {
          socials.set(field,value);
          usedSocials.set(key,new Set([row.id]));
        }
        links[field] = value;
      }
      if (!Object.keys(links).length) continue;
      updates.push({
        ...entry, old_official: row.official, old_ec: row.ec, old_sns: row.sns, links,
        official: row.official ?? links.official ?? null, ec: row.ec ?? links.ec ?? null,
        sns: order.map((kind) => socials.get(kind)).filter(Boolean),
      });
    }
    await tx`select set_config('saketan.reason','店舗の公式サイト、通販、SNSを照合して空欄に登録',true)`;
    const saved = await tx`
      with candidates as (
        select * from jsonb_to_recordset(${tx.json(updates)}::jsonb)
        as c(id uuid,name text,prefecture text,city text,old_official text,old_ec text,old_sns text[],official text,ec text,sns text[])
      )
      update public.shops s set official_website_url=c.official,online_shop_url=c.ec,social_urls=c.sns
      from candidates c where s.id=c.id and s.is_active and s.name=c.name
        and s.prefecture=c.prefecture and s.city=c.city
        and s.official_website_url is not distinct from c.old_official
        and s.online_shop_url is not distinct from c.old_ec
        and s.social_urls=c.old_sns
      returning s.id
    `;
    if (saved.length !== updates.length) throw new Error("Store links changed; transaction rolled back");
    return { updates, held };
  });
  const verified = await db`select id,official_website_url,online_shop_url,social_urls from public.shops
    where is_active and id=any(${db.array(result.updates.map((entry) => entry.id),2950)})`;
  const byId = new Map(verified.map((entry) => [entry.id,entry]));
  if (result.updates.some((row) => {
    const saved = byId.get(row.id);
    return !saved || saved.official_website_url !== row.official || saved.online_shop_url !== row.ec ||
      JSON.stringify(saved.social_urls) !== JSON.stringify(row.sns);
  })) throw new Error("Could not verify saved store links");
} finally {
  await db.end();
}
const counts = Object.fromEntries(fields.map((field) => [field,result.updates.filter((row) => row.links[field]).length]));
await writeFile(base + "-registered.json",JSON.stringify({ ...result,counts },null,2) + "\n");
const lines = [
  "# 酒屋のリンク追加", "",
  `登録 ${result.updates.length}店。` + fields.map((field) => names[field] + " " + counts[field] + "件").join("、") + "。", "",
  "| 酒屋 | 所在地 | 登録リンク | 確認元 |", "| --- | --- | --- | --- |",
  ...result.updates.map((row) => `| ${row.name.replaceAll("|","\\|")} | ${row.prefecture}${row.city} | ` +
    Object.entries(row.links).map(([field,url]) => `[${names[field]}](<${url}>)`).join(" / ") + " | " +
    [...new Set(Object.keys(row.links).map((key) => row.evidence[key]))].map((url,i) => `[資料${i+1}](<${url}>)`).join(" / ") + " |"),
];
await writeFile(base + "-report.md",lines.join("\n") + "\n");
console.log(JSON.stringify({ updated: result.updates.length, counts, held: result.held.length }));
