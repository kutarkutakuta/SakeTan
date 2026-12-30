import robotsParser from "robots-parser";
import { dealerDocument, dealerUrl } from "./dealer-list";

const bot = "SakeTanDealerCheck";
async function download(url: URL, robots = false) {
  // Public-only fetch in the Worker. Never forward Supabase headers or follow redirects.
  const response = await fetch(url, {
    headers: { "User-Agent": bot + "/1.0 (+https://xn--l8jsqp0k5g.jp/)" },
    redirect: "manual",
    signal: AbortSignal.timeout(12000),
  });
  if (robots && (response.status === 404 || response.status === 410))
    return { text: "", pdf: null };
  if (!response.ok || !response.body)
    throw new Error("HTTP " + response.status + " " + url.pathname);
  const type = response.headers.get("content-type") ?? "";
  const pdf = !robots && /^application\/pdf\b/i.test(type);
  if (!robots && !pdf && !/^(text\/html|application\/xhtml\+xml)/i.test(type))
    throw new Error("HTMLまたはPDFを指定してください");
  const chunks: Uint8Array[] = [];
  const reader = response.body.getReader();
  const decoder = new TextDecoder(
    type.match(/charset=["']?([\w-]+)/i)?.[1] ?? "utf-8",
  );
  let text = "",
    size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > (robots ? 512 : 2048) * 1024) {
      await reader.cancel();
      throw new Error("ページサイズが上限を超えました");
    }
    if (pdf) chunks.push(value);
    else text += decoder.decode(value, { stream: true });
  }
  if (pdf) {
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-")
      throw new Error("PDFの取得に失敗しました");
    return { text: "", pdf: bytes };
  }
  return { text: text + decoder.decode(), pdf: null };
}

export async function fetchDealerDocument(input: string) {
  const url = dealerUrl(input);
  const robots = new URL("/robots.txt", url);
  const rules = robotsParser(robots.href, (await download(robots, true)).text);
  if (rules.isAllowed(url.href, bot) !== true)
    throw new Error("robots.txt により巡回できません");
  const delay = rules.getCrawlDelay(bot) ?? 0;
  if (delay > 15)
    throw new Error("robots.txt の巡回間隔が長いため保留しました");
  if (delay > 0)
    await new Promise((resolve) => setTimeout(resolve, delay * 1000));

  const file = await download(url);
  const document = file.pdf ? null : dealerDocument(file.text);
  const content = document?.content ?? "";
  if (!file.pdf && !content)
    throw new Error("監視できる本文やリンクがありません");
  const digest = await crypto.subtle.digest(
    "SHA-256",
    file.pdf ?? new TextEncoder().encode(content),
  );
  const hash =
    (file.pdf ? "pdf:" : "html:") +
    Array.from(new Uint8Array(digest), (n) =>
      n.toString(16).padStart(2, "0"),
    ).join("");
  return {
    document,
    hash,
    excerpt: content.slice(0, 32000).replace(/[\uD800-\uDBFF]$/, ""),
  };
}
