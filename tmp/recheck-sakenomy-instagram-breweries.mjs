import { readFile, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { load } from "cheerio";
import { instagramUsername } from "../src/lib/instagram-brand-review.ts";

const base = "tmp/sakenomy-breweries";
const read = async (name) => JSON.parse(await readFile(base + "/" + name + ".json", "utf8"));
const [local, archive, secondRegistration] = await Promise.all([
  read("instagram-recheck-local"), read("comparison"), read("instagram-registered"),
]);
const oldKanji = new Map([
  ["髙", "高"], ["﨑", "崎"], ["嶋", "島"], ["澤", "沢"], ["濵", "浜"], ["濱", "浜"], ["德", "徳"],
  ["國", "国"], ["冨", "富"], ["瀨", "瀬"], ["栁", "柳"], ["桺", "柳"], ["齋", "斎"], ["齊", "斉"],
  ["櫻", "桜"], ["邊", "辺"], ["邉", "辺"], ["會", "会"], ["釀", "醸"], ["廣", "広"], ["龜", "亀"],
  ["瀧", "滝"], ["醬", "醤"], ["龍", "竜"], ["專", "専"], ["萬", "万"], ["壽", "寿"], ["榮", "栄"],
]);
const normalize = (value) => (value ?? "").normalize("NFKC").toLowerCase()
  .replace(/[ァ-ヶ]/g, (letter) => String.fromCharCode(letter.charCodeAt(0) - 96))
  .replace(/[\s・･.、。]+/g, "")
  .replace(/./gu, (character) => oldKanji.get(character) ?? character);
const name = (value) => normalize(value).replace(/^(?:株式会社|有限会社|合資会社|合名会社|合同会社|\(株\)|\(有\))|(?:株式会社|有限会社|合資会社|合名会社|合同会社|\(株\)|\(有\))$/g, "");
const reading = (value) => normalize(value).replace(/^(?:かぶしきがいしゃ|ゆうげんがいしゃ|ごうしがいしゃ|ごうめいがいしゃ|ごうどうがいしゃ)|(?:かぶしきがいしゃ|ゆうげんがいしゃ|ごうしがいしゃ|ごうめいがいしゃ|ごうどうがいしゃ)$/g, "");
const core = (value) => name(value).replace(/(?:酒造場|酒造店|酒造所|酒造|酒蔵|醸造所|醸造場|醸造|醸造元|清酒|酒類製造|酒本店|本店|商店)$/, "");
const prefecture = (value) => normalize(value).replace(/^(東京)都$/, "$1").replace(/[県府]$/, "");
const earlierKey = (value, area) => [area?.replace(/^(東京)都$/, "$1").replace(/[県府]$/, ""), value?.normalize("NFKC").replace(/^(株式会社|有限会社|合資会社|合名会社|合同会社)|(株式会社|有限会社|合資会社|合名会社|合同会社)$/g,"").replace(/\s/g,"")].join("|");
const members = new Map();
const owners = new Set();
for (const row of local.filter((item) => item.is_active)) {
  const key = earlierKey(row.name, row.prefecture);
  members.set(key, [...(members.get(key) ?? []), row.id]);
  for (const url of row.social_urls) {
    const username = instagramUsername(url);
    if (username) owners.add(username);
  }
}
const activeIds = new Set(local.filter((row) => row.is_active).map((row) => row.id));
const mapped = new Set([...archive.plan, ...archive.matchesWithNoLinks]
  .filter((row) => activeIds.has(row.id)).map((row) => row.source.id));
for (const row of secondRegistration.updated) {
  const matched = archive.source.find((source) => source.url === row.evidence);
  if (matched && activeIds.has(row.id)) mapped.add(matched.id);
}

function host(value) {
  try {
    const url = new URL(value);
    const domain = url.hostname.replace(/^www\./, "");
    return /wixsite\.com$|shop-pro\.jp$|thebase\.in$|jp\.stores\.|rakuten\.co\.jp$|ameblo\.jp$/i.test(domain)
      ? domain + url.pathname.replace(/\/+$/, "") : domain;
  } catch {
    return "";
  }
}
const localFields = local.map((row) => ({
  row, name: name(row.name), reading: reading(row.name_kana),
  core: core(row.name), prefecture: prefecture(row.prefecture), host: host(row.website_url),
  names: new Set(row.labels.map((brand) => normalize(brand.name)).filter((value) => value.length >= 2)),
  readings: new Set(row.labels.map((brand) => normalize(brand.reading)).filter((value) => value.length >= 3)),
}));

const targets = [];
for (const source of archive.source) {
  const username = instagramUsername(source.socials.instagram);
  if (!username || owners.has(username) || mapped.has(source.id) ||
      members.get(earlierKey(source.name, source.prefecture))?.length === 1) continue;
  const area = prefecture(source.prefecture);
  const official = host(source.website);
  const n = name(source.name);
  const r = reading(source.reading);
  const c = core(source.name);
  const potentials = localFields.flatMap((candidate) => {
    const sameArea = area && candidate.prefecture === area;
    const sameName = n && candidate.name === n;
    const sameReading = r.length >= 4 && candidate.reading === r;
    const sameCore = c.length >= 2 && candidate.core === c;
    const sameSite = official && candidate.host === official;
    const matches = source.labels?.filter((label) => candidate.names.has(normalize(label.name)) ||
      candidate.readings.has(normalize(label.reading))).map((label) => label.name) ?? [];
    if ((!sameArea || !(sameName || sameReading || sameCore || matches.length)) && !sameSite && !sameName) return [];
    const grade = 14 * Boolean(sameSite) + 9 * Boolean(sameName) + 7 * Boolean(sameReading) +
      4 * Boolean(sameCore) + 5 * Boolean(sameArea) + 4 * Boolean(matches.length);
    return [{
      id: candidate.row.id, name: candidate.row.name, reading: candidate.row.name_kana,
      prefecture: candidate.row.prefecture, labels: candidate.row.labels.map((label) => label.name),
      website: candidate.row.website_url, instagram: candidate.row.social_urls.map(instagramUsername).find(Boolean),
      active: candidate.row.is_active, grade, evidence: {
        sameArea: Boolean(sameArea), sameName: Boolean(sameName), sameReading: Boolean(sameReading),
        sameCore: Boolean(sameCore), sameSite: Boolean(sameSite), brands: matches,
      },
    }];
  }).sort((a, b) => b.grade - a.grade);
  const html = gunzipSync(await readFile(base + "/raw/" + source.id + ".html.gz")).toString();
  const $ = load(html);
  const addr = $("dt").filter((_, el) => $(el).text().trim() === "住所").next("dd");
  const address = addr.clone().find("a,button").remove().end().text().trim().replace(/\s+/g," ");
  targets.push({ ...source, address, potentials });
}
await writeFile(base + "/instagram-identity-recheck.json", JSON.stringify(targets, null, 2) + "\n");
console.log(JSON.stringify({
  targets: targets.length,
  candidates: targets.filter((row) => row.potentials.length).length,
  candidatesSamePrefecture: targets.filter((row) => row.potentials.some((item) => item.evidence.sameArea)).length,
  samePrefectureAndName: targets.filter((row) => row.potentials.some((item) => item.evidence.sameArea && item.evidence.sameName)).length,
  samePrefectureAndReading: targets.filter((row) => row.potentials.some((item) => item.evidence.sameArea && item.evidence.sameReading)).length,
  samePrefectureAndSite: targets.filter((row) => row.potentials.some((item) => item.evidence.sameArea && item.evidence.sameSite)).length,
}));
