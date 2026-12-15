import { readFile, writeFile } from "node:fs/promises";
import { instagramUsername } from "../src/lib/instagram-brand-review.ts";
import { socialPlatform } from "../src/lib/social-links.ts";

const base = "tmp/sakenomy-breweries";
const read = async (key) => JSON.parse(await readFile(base + "/" + key + ".json", "utf8"));
const [local, sites, identity, other] = await Promise.all([
  read("instagram-recheck-local"), read("instagram-followup-sites"),
  read("instagram-identity-recheck"), read("instagram-other-link-candidates"),
]);
const fields = ["facebook", "x", "instagram"];
const rows = new Map(local.filter((row) => row.is_active).map((row) => [row.id, row]));
const plan = new Map();
function add(row, website, site, source, options = {}) {
  if (!row || !website || site?.status !== 200) throw new Error("Expected verified official site");
  const current = new Set(row.social_urls.map(socialPlatform));
  const entry = plan.get(row.id) ?? { id: row.id, name: row.name, prefecture: row.prefecture, links: {}, evidence: {} };
  if (!row.website_url) {
    entry.links.website = website;
    entry.evidence.website = website;
  }
  for (const kind of fields) {
    if (current.has(kind) || options.exclude?.includes(kind)) continue;
    const direct = site.handles?.[kind] ?? [];
    const chosen = options.use?.[kind] ?? (direct.length === 1 ? direct[0] : null) ??
      (direct.length < 2 && options.allowArchive ? source.socials[kind] : null);
    if (!chosen || (kind === "instagram" && !instagramUsername(chosen))) continue;
    entry.links[kind] = chosen;
    entry.evidence[kind] = options.socialEvidence?.[kind] ??
      (direct.includes(chosen) ? site.final : source.url);
  }
  if (Object.keys(entry.links).length) plan.set(row.id, entry);
}

const identityDecisions = [
  ["K01N004028", "佐々木酒造", {}],
  ["K01N007013", "豊国酒造 (東)", {}],
  ["K01N015023", "新潟一粒酒造（旧小黒酒造、旧DHC酒造）", {}],
  ["K01N015097", "LAGOON BREWERY", { socialSite: "https://lagoonbrew.official.ec/about", exclude: ["x"] }],
  ["K01N017011", "加越酒造", { allowArchive: true }],
  ["K01N020070", "白馬錦酒造", { allowArchive: true }],
  ["K01N020075", "井賀屋酒造場", {}],
  ["K01N020077", "田中酒造店", {}],
  ["K01N021019", "蔵元やまだ", {}],
  ["K01N021042", "平田酒造", { socialSite: "https://hirasake.thebase.in/" }],
  ["K01N026049", "招徳酒造", {}],
  ["K01N027018", "利休蔵", { official: "https://rikyugura.jp/" }],
  ["K01N032010", "簸上酒造", {}],
  ["K01N038028", "亀岡酒造", {}],
  ["K01N041003", "佐嘉酒造", { official: "https://www.sagashuzo.co.jp/" }],
  ["K01N049009", "井村屋", { allowArchive: true }],
];
for (const [sourceId, breweryName, options] of identityDecisions) {
  const source = identity.find((row) => row.id === sourceId);
  const match = source.potentials.find((item) => item.name === breweryName && item.active && item.evidence.sameArea);
  const official = options.official ?? source.website;
  add(rows.get(match?.id), sites[official]?.final, sites[options.socialSite ?? official], source, options);
}

const confirmed = new Set([
  "後藤酒造場|三重県", "早川酒造部|三重県", "熊野酒造|京都府", "宗政酒造|佐賀県",
  "太陽酒造|兵庫県", "初桜酒造|和歌山県", "丸山酒造|埼玉県", "釜屋|埼玉県",
  "ぶんご銘醸|大分県", "上田酒造|奈良県", "稲田酒造|奈良県", "菊司醸造|奈良県",
  "二木酒造|岐阜県", "川尻酒造場|岐阜県", "山成酒造|岡山県", "奥出雲酒造|島根県",
  "栄光酒造|愛媛県", "西本酒造|愛媛県", "丸一酒造|愛知県", "水谷酒造|愛知県",
  "盛田|愛知県", "よしかわ杜氏の郷|新潟県", "下越酒造|新潟県", "加藤酒造|新潟県",
  "柏露酒造|新潟県", "越つかの酒造|新潟県", "金升酒造|新潟県", "長谷川酒造|新潟県",
  "渡邊佐平商店|栃木県", "佐藤酒造|滋賀県", "瀬古酒造|滋賀県", "亀萬酒造|熊本県",
  "勝屋酒造|福岡県", "小林酒造本店|福岡県", "溝上酒造|福岡県", "石蔵酒造|福岡県",
  "篠崎|福岡県", "大谷忠吉本店|福島県", "太平桜酒造|福島県", "丸世酒造店|長野県",
  "信州銘醸|長野県", "和饗酒造|長野県", "万大醸造|静岡県", "菊水酒造|高知県",
]);
const excluded = {
  "盛田": ["x"], "篠崎": ["facebook", "instagram"], "菊水酒造": ["facebook"],
};
for (const candidate of other.suggestions) {
  const { row, source } = candidate;
  if (!confirmed.has(row.name + "|" + row.prefecture)) continue;
  const site = sites[source.website];
  add(row, site?.final, site, source, { allowArchive: true, exclude: excluded[row.name] });
}

const takara = local.find((row) => row.name === "宝酒造" && row.prefecture === "京都府");
const takaraSite = sites["https://www.takarashuzo.co.jp/"];
add(takara, takaraSite.final, takaraSite, {}, { exclude: fields });
const nishi = local.find((row) => row.name === "西飯田酒造店" && row.prefecture === "長野県");
const previousScan = await read("instagram-website-checks");
const nishiSite = previousScan["https://sekizen87.com/"];
add(nishi, nishiSite.final, { ...nishiSite, status: 200 }, {}, { exclude: fields });

const updates = [...plan.values()];
await writeFile(base + "/followup-links-approved.json", JSON.stringify(updates, null, 2) + "\n");
console.log(JSON.stringify({ breweries: updates.length, counts: Object.fromEntries(
  ["website", ...fields].map((field) => [field, updates.filter((row) => row.links[field]).length]),
) }));
