import { mkdir, readdir, readFile, writeFile, rename } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { gzip } from "node:zlib";
import { promisify } from "node:util";
import { load } from "cheerio";

const compress = promisify(gzip);
const root = "tmp/sakenomy-breweries";
const origin = "https://www.sakenomy.jp";
const sitemapUrl = origin + "/site/brewery_1/sitemap.xml";
const userAgent = "SakeTan-Link-Research/1.0";

async function request(url) {
  return fetch(url, {
    headers: { "User-Agent": userAgent },
    redirect: "error",
    signal: AbortSignal.timeout(12000),
  });
}

await mkdir(root + "/raw", { recursive: true });
const robotsResponse = await request(origin + "/robots.txt");
if (!robotsResponse.ok) throw new Error("robots.txt could not be read");
const robots = await robotsResponse.text();
for (const rule of robots.matchAll(/^\s*Disallow:\s*(\S+)/gmi)) {
  const path = rule[1].split("*")[0];
  if (!path || "/brewery/".startsWith(path) || path.startsWith("/brewery/")) {
    throw new Error("Brewery URLs may be restricted by robots.txt: " + rule[1]);
  }
}

let index;
try {
  index = JSON.parse(await readFile(root + "/index.json", "utf8"));
} catch (error) {
  if (error.code !== "ENOENT") throw error;
  const response = await request(sitemapUrl);
  if (!response.ok) throw new Error("Sitemap HTTP " + response.status);
  const xml = load(await response.text(), { xml: true });
  const entries = xml("loc").toArray().flatMap((element) => {
    const url = new URL(xml(element).text());
    const match = url.pathname.match(/^\/brewery\/([A-Z0-9]+)\/$/);
    return url.origin === origin && match ? [{ id: match[1], url: url.href }] : [];
  });
  index = [...new Map(entries.map((entry) => [entry.id, entry])).values()];
  if (!index.length) throw new Error("The sitemap contains no brewery URLs");
  await writeFile(root + "/index.json", JSON.stringify(index, null, 2) + "\n");
}

const recovered = new Set(await readdir(root + "/raw"));
const queue = index.filter(({ id }) => !recovered.has(id + ".html.gz"));
console.log(JSON.stringify({ total: index.length, cached: index.length - queue.length, pending: queue.length }));
let cursor = 0;
let complete = 0;
let nextRequest = Date.now();
let stop = null;
const failures = [];

async function worker() {
  while (!stop && cursor < queue.length) {
    const { id, url } = queue[cursor++];
    const when = Math.max(Date.now(), nextRequest);
    nextRequest = when + 350;
    await delay(Math.max(0, when - Date.now()));
    if (stop) return;
    try {
      const response = await request(url);
      if (response.status === 429 || response.status === 503 || response.status === 403) {
        stop = { status: response.status, retryAfter: response.headers.get("retry-after") };
      }
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error("HTTP " + response.status);
      }
      const html = await response.text();
      if (!html.includes("<h1")) throw new Error("Page heading missing");
      const filename = root + "/raw/" + id + ".html.gz";
      await writeFile(filename + ".part", await compress(html));
      await rename(filename + ".part", filename);
    } catch (error) {
      failures.push({ id, url, error: error.cause?.code ?? error.message });
    }
    complete++;
    if (complete % 100 === 0) console.log(JSON.stringify({ complete, failed: failures.length }));
  }
}

await Promise.all(Array.from({ length: 3 }, worker));
await writeFile(root + "/crawl-result.json", JSON.stringify({
  total: index.length, cached: index.length - queue.length, processed: complete, failures, stop,
}, null, 2) + "\n");
console.log(JSON.stringify({ total: index.length, cached: index.length - queue.length, processed: complete, failures: failures.length, stop }));
