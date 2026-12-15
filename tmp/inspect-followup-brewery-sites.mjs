import { readFile, writeFile } from "node:fs/promises";
import { load } from "cheerio";
import { getPage } from "./check-sakenomy-websites.mjs";
import { instagramUsername } from "../src/lib/instagram-brand-review.ts";
import { socialPlatform } from "../src/lib/social-links.ts";

const root = "tmp/sakenomy-breweries";
const read = async (file) => JSON.parse(await readFile(root + "/" + file + ".json", "utf8"));
const [other, identities] = await Promise.all([read("instagram-other-link-candidates"), read("instagram-identity-recheck")]);
const urls = new Set(other.suggestions.map(({ source }) => source.website).filter(Boolean));
for (const source of identities) {
  if (source.website && source.potentials.some((row) => row.active && row.evidence.sameArea && !row.instagram)) urls.add(source.website);
}
for (const url of [
  "https://rikyugura.jp/", "https://www.sagashuzo.co.jp/", "https://www.takarashuzo.co.jp/",
  "https://lagoonbrew.official.ec/about", "https://hakubanishiki.stores.jp/about",
  "https://hirasake.thebase.in/", "https://www.fukuwagura.jp/",
]) urls.add(url);

function profile(url) {
  const kind = socialPlatform(url.href);
  const path = url.pathname.replace(/\/+$/, "");
  if (kind === "instagram") {
    const handle = instagramUsername(url.href);
    return handle ? [kind, "https://www.instagram.com/" + handle + "/"] : null;
  }
  if (kind === "x" && /^\/\w{1,15}$/.test(path) && !/^\/(?:share|intent|home|search|explore|login|signup|settings|i)$/i.test(path)) {
    return [kind, "https://x.com" + path.toLowerCase()];
  }
  if (kind === "facebook" && /(^|\.)facebook\.com$/.test(url.hostname)) {
    if (path === "/profile.php" && /^\d+$/.test(url.searchParams.get("id") ?? "")) {
      return [kind, "https://www.facebook.com/profile.php?id=" + url.searchParams.get("id")];
    }
    if (/^\/[^/]+$/.test(path) && !/^\/(?:share|sharer|home|login|groups|events|pages|watch|marketplace|help|reels?)$|\.php$/i.test(path)) {
      return [kind, "https://www.facebook.com" + path + "/"];
    }
  }
  return null;
}

async function inspect(value) {
  let url = new URL(value);
  try {
    for (let hop = 0; hop < 5; hop++) {
      if (socialPlatform(url.href)) break;
      const page = await getPage(url, 1024 * 1024);
      if (page.redirectsTo && page.status >= 300 && page.status < 400) {
        url = new URL(page.redirectsTo, url);
        continue;
      }
      if (page.status !== 200 || !page.body) return { final: url.href, status: page.status ?? "unavailable" };
      const $ = load(page.body);
      const handles = { facebook: [], x: [], instagram: [] };
      for (const el of $("a[href]").toArray()) {
        let account;
        try {
          account = profile(new URL($(el).attr("href"), url));
        } catch {
          continue;
        }
        if (!account) continue;
        const [kind, link] = account;
        if (!handles[kind].includes(link)) handles[kind].push(link);
      }
      return { final: url.href, status: page.status, title: $("title").first().text().trim().slice(0, 100), handles };
    }
  } catch (error) {
    return { final: url.href, status: error.code ?? error.name };
  }
  return { final: url.href, status: "unavailable" };
}

const queue = [...urls];
let cursor = 0;
const evidence = {};
await Promise.all(Array.from({ length: 12 }, async () => {
  while (cursor < queue.length) {
    const url = queue[cursor++];
    evidence[url] = await inspect(url);
  }
}));
await writeFile(root + "/instagram-followup-sites.json", JSON.stringify(evidence, null, 2) + "\n");
console.log(JSON.stringify({
  checked: Object.keys(evidence).length,
  responded: Object.values(evidence).filter((row) => row.status === 200).length,
  withInstagram: Object.values(evidence).filter((row) => row.handles?.instagram.length).length,
}));
