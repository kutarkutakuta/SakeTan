import { readFile, writeFile } from "node:fs/promises";
import { socialPlatform } from "../src/lib/social-links.ts";

const directory = "tmp/sakenomy-breweries";
const read = async (name) => JSON.parse(await readFile(directory + "/" + name + ".json", "utf8"));
const [{ summary, review }, registration] =
  await Promise.all([read("comparison"), read("registered")]);
const labels = { facebook: "Facebook", x: "X", instagram: "Instagram" };
const escapeCell = (text) => String(text ?? "").replace(/\|/g, "\\|").replace(/[\r\n]+/g, " ");
const link = (label, url) => "[" + label + "](<" + url + ">)";
const issueCounts = [
  ["取得失敗", "fetch-missing"], ["酒蔵情報欄の解析失敗", "unrecognized-template"],
  ["公式サイト欄の形式・掲載先を確認", "unsupported-website"], ["複数サイト候補", "multiple-websites"],
  ["複数SNS候補", "multiple-profiles"], ["アカウントURLと確定できないSNS欄の記載", "unsupported-social"],
];
const reviewCounts = Object.fromEntries([...new Set(review.map((row) => row.reason))].map((reason) =>
  [reason, review.filter((row) => row.reason === reason).length]));
const labelCounts = (counts) =>
  `公式サイト ${counts.website}件、Facebook ${counts.facebook}件、X ${counts.x}件、Instagram ${counts.instagram}件`;
const counts = registration.added;
const availabilityUnverified = registration.updates.filter((row) => row.website_check === "unverified").length;
const report = [
  "# Sakenomyの酒蔵リンク登録",
  "",
  `サイトマップ掲載 ${summary.indexed}件、HTML保存 ${summary.downloaded}件、酒蔵ページ照合用データ ${summary.parsed}件。`,
  `酒蔵情報欄の抽出結果は${labelCounts(summary.sourceLinks)}。これらのリンクを抽出できなかったページは${summary.sourceWithoutLinks}件。`,
  `登録した酒蔵は${registration.applied}蔵。内訳は${labelCounts(counts)}。Supabaseから保存結果を読み返した。`,
  `公式サイトのうち${availabilityUnverified}件は、応答コードや通信エラーのため閲覧可否を確定できず、SakenomyのHP欄での掲載を根拠に登録した。`,
  "",
  "蔵名・都道府県を照合し、代表銘柄または同じ登録済みリンクで一致を確認。表記違いは読みと代表銘柄を照合した。山形県の亀の井酒造は保留。",
  "",
  "## 保留",
  "",
  ...issueCounts.map(([label, key]) => `- ${label} ${summary.issues[key] ?? 0}件`),
  `- 酒蔵の一致を確認できなかったもの ${reviewCounts["no-match"] ?? 0}蔵`,
  `- 候補の一致を確定できなかったもの ${summary.review - (reviewCounts["no-match"] ?? 0)}蔵`,
  `- 酒蔵は一致したが、追加できるリンクがなかったもの ${summary.matchesWithNoLinks}蔵`,
  `- 別蔵と重複した掲載リンク ${Object.values(summary.held).reduce((a, b) => a + b, 0)}件`,
  `- DNSエラー・ページ消失などが確認された公式サイト候補 ${registration.websiteHolds.length}件`,
  "",
  "元のHTMLは同じフォルダーの `raw/` に保存。照合候補、取得失敗、掲載形式を判定できなかったURLは `comparison.json` を参照。",
  "",
  "## 登録したリンク",
  "",
  "| 酒蔵 | 都道府県 | 公式サイト | SNS | 確認元 |",
  "| --- | --- | --- | --- | --- |",
  ...registration.updates.map((row) => {
    const socials = row.socials.filter((url) => row.additions.includes(socialPlatform(url)));
    return "| " + [
      escapeCell(row.name), escapeCell(row.prefecture),
      row.additions.includes("website") ? link("公式サイト", row.website) : "",
      socials.map((url) => link(labels[socialPlatform(url)], url)).join(" / "),
      link("Sakenomy", row.source_url),
    ].join(" | ") + " |";
  }),
];
await writeFile(directory + "/report.md", report.join("\n") + "\n", "utf8");
