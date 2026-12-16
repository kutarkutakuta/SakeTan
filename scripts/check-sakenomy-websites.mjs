import { lookup } from "node:dns/promises";
import { readFile, writeFile } from "node:fs/promises";
import { get as httpGet } from "node:http";
import { get as httpsGet } from "node:https";
import { BlockList, isIP } from "node:net";
import { pathToFileURL } from "node:url";
import { load } from "cheerio";

const directory = "tmp/sakenomy-breweries";
const resultFile = directory + "/website-checks.json";
const disallowed = new BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 3],
]) {
  disallowed.addSubnet(address, prefix, "ipv4");
}

export async function getPage(url, limit = 64 * 1024) {
  if (!["https:", "http:"].includes(url.protocol) || url.port || url.username || url.password ||
      !url.hostname.includes(".") || isIP(url.hostname) || /\.(local|localhost|internal|test|invalid)$/.test(url.hostname)) {
    return { invalid: true };
  }
  const addresses = await lookup(url.hostname, { all: true, family: 4 });
  const safe = addresses.filter(({ address }) => !disallowed.check(address, "ipv4"));
  if (!safe.length || safe.length !== addresses.length) return { invalid: true };
  const get = url.protocol === "https:" ? httpsGet : httpGet;
  return new Promise((resolve, reject) => {
    const req = get(url, {
      lookup: (_hostname, options, cb) => {
        if (options.all) cb(null, safe);
        else cb(null, safe[0].address, 4);
      },
      headers: { "User-Agent": "SakeTan-Link-Research/1.0", "Accept-Encoding": "identity" },
      signal: AbortSignal.timeout(6500),
    }, (response) => {
      const { statusCode: status, headers } = response;
      if (status >= 300 || (headers["content-encoding"] && headers["content-encoding"] !== "identity") ||
          !/text\/html|application\/xhtml/i.test(headers["content-type"] ?? "")) {
        resolve({ status, redirectsTo: headers.location });
        response.destroy();
        return;
      }
      const chunks = [];
      let size = 0;
      response.on("data", (chunk) => {
        chunks.push(chunk);
        size += chunk.length;
        if (size >= limit) {
          resolve({ status, body: Buffer.concat(chunks).subarray(0, limit).toString() });
          response.destroy();
        }
      });
      response.on("end", () => resolve({ status, body: Buffer.concat(chunks).toString() }));
      response.on("error", reject);
    });
    req.on("error", reject);
  });
}

async function check(value) {
  let url = new URL(value);
  try {
    for (let hops = 0; hops <= 4; hops++) {
      const { invalid, status, redirectsTo, body } = await getPage(url);
      if (invalid) return { state: "unsafe-target" };
      if (status >= 300 && status < 400 && redirectsTo) {
        url = new URL(redirectsTo, url);
        continue;
      }
      if (status === 404 || status === 410) return { state: "not-found", status, final: url.href };
      if (status < 200 || status >= 300) return { state: "unverified", status, final: url.href };
      const title = body ? load(body)("title").first().text().trim() : "";
      const parked = /domain (?:name )?is (?:for sale|parked)|domain parking|buy this domain|hugedomains|sedo parking|お名前\.com.*駐車/i.test(title) ||
        /(^|\.)(sedo\.com|afternic\.com|hugedomains\.com|dan\.com|bodis\.com|parkingcrew\.net)$/.test(url.hostname);
      return { state: parked ? "parked" : "responded", status, final: url.href, title };
    }
    return { state: "unverified", reason: "redirect-limit" };
  } catch (error) {
    return { state: error.code === "ENOTFOUND" ? "dns-unresolved" : "unverified", reason: error.code ?? error.name };
  }
}

async function main() {
  const { plan } = JSON.parse(await readFile(directory + "/comparison.json", "utf8"));
  let previous = {};
  try {
    previous = JSON.parse(await readFile(resultFile, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const entries = [...new Set(plan.map((row) => row.proposed.website).filter(Boolean))].filter((value) => !previous[value]);
  let cursor = 0;
  await Promise.all(Array.from({ length: 14 }, async () => {
    while (cursor < entries.length) {
      const value = entries[cursor++];
      previous[value] = await check(value);
    }
  }));
  await writeFile(resultFile, JSON.stringify(previous, null, 2) + "\n");
  const counts = {};
  for (const result of Object.values(previous)) counts[result.state] = (counts[result.state] ?? 0) + 1;
  console.log(JSON.stringify({ checkedThisRun: entries.length, cached: Object.keys(previous).length, counts }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
