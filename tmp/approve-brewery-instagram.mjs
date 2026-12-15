import { readFile, writeFile } from "node:fs/promises";

const directory = "tmp/sakenomy-breweries";
const candidates = JSON.parse(await readFile(directory + "/instagram-candidates.json", "utf8"));
const key = (row) => row.name + "|" + row.prefecture;
const held = new Set([
  "大倉本家|奈良県", "若鶴酒造|富山県", "新谷酒造|山口県", "生熊酒造|広島県",
  "太閤酒造場|徳島県", "山路酒造|滋賀県", "美川酒造場|福井県", "玉村本店|長野県",
  "薩摩金山蔵|鹿児島県",
]);
const choose = new Map([
  ["国稀酒造|北海道", "kunimareshuzou_official"],
  ["尾崎酒造|和歌山県", "ozakisyuzou_wakayama"],
  ["長龍酒造|奈良県", "choryoshuzo"],
  ["永山酒造|山口県", "yamazaru_nagayamashuzo"],
  ["お福酒造|新潟県", "ofuku.shuzo"],
  ["haccoba|福島県", "haccoba"],
  ["萩原酒造|茨城県", "tokumasamune_official"],
]);
const corroboration = new Map([
  ["藤崎摠兵衛商店|埼玉県", ["nagatoro_gura", "https://www.nagatoro.or.jp/syoukoukai_web/kan/fujisaki.html"]],
  ["高澤酒造場|富山県", ["himiakebono1872", "https://note.com/keikoin/n/nff5c024dabf4"]],
  ["奥出雲酒造|島根県", ["okuizumo_syuzo", "https://okuizumosyuzou.com/"]],
  ["葵酒造|新潟県", ["aoi_brewery", "https://wine-nakamura.com/4879/"]],
  ["長谷川酒造|新潟県", ["hasegawa_sekkobai", "https://sekkobai.jp/"]],
  ["木花之醸造所|東京都", ["konohanano_brewery", "https://t-navi.city.taito.lg.jp/features/24"]],
  ["亀萬酒造|熊本県", ["kamemanshuzo", "https://kuma-link.com/u/admin/42vb7g15x5jk2i"]],
  ["勝屋酒造|福岡県", ["katsuyashuzo", "https://kbc.co.jp/wish/article/41951/"]],
  ["小林酒造本店|福岡県", ["sake_bandai", "https://www.sakebandai.com/"]],
  ["菊水酒造|高知県", ["kikusui_tosa", "https://tosa-sake.jp/brewery04/"]],
]);
const approved = [];
for (const row of candidates) {
  const id = row.id;
  if (held.has(key(row))) continue;
  const accounts = row.official?.accounts ?? [];
  const selected = choose.get(key(row));
  const direct = accounts.length === 1 ? accounts[0] : accounts.find((account) => account.username === selected);
  if (direct) {
    approved.push({ id, username: direct.username, url: direct.url, evidence: row.official.final, kind: "公式サイト" });
    continue;
  }
  if (row.supplemental?.accounts?.length === 1) {
    const account = row.supplemental.accounts[0];
    approved.push({ id, username: account.username, url: account.url, evidence: row.supplemental.final, kind: "公式サイト" });
    continue;
  }
  const fromSakenomy = row.sourceCandidates.find(({ source, result }) =>
    result?.accounts?.some((account) => account.url === source.socials.instagram),
  );
  if (fromSakenomy) {
    const account = fromSakenomy.result.accounts.find((item) => item.url === fromSakenomy.source.socials.instagram);
    approved.push({ id, username: account.username, url: account.url, evidence: fromSakenomy.result.final, kind: "公式サイト" });
    continue;
  }
  const [username, additionalEvidence] = corroboration.get(key(row)) ?? [];
  if (username) {
    const url = "https://www.instagram.com/" + username + "/";
    const source = row.sourceCandidates.find((candidate) => candidate.source.socials.instagram === url);
    if (!source) throw new Error("Expected Sakenomy candidate missing for " + row.name);
    approved.push({ id, username, url, evidence: source.source.url, additionalEvidence, kind: "Sakenomy" });
  }
}
const official = approved.filter((row) => row.kind === "公式サイト").length;
await writeFile(directory + "/instagram-approved.json", JSON.stringify(approved, null, 2) + "\n");
console.log(JSON.stringify({ approved: approved.length, official, corroborated: approved.length - official }));
