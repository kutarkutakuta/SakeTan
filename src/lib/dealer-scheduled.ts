import { fetchDealerDocument } from "./dealer-fetch";
import { dealerEntries, matchDealers } from "./dealer-list";

export async function checkDealerPage(env: Record<string, unknown>) {
  const db = env.NEXT_PUBLIC_SUPABASE_URL,
    secret = env.SUPABASE_SECRET_KEY;
  if (typeof db !== "string" || typeof secret !== "string" || !db || !secret)
    return;
  async function rpc<T>(name: string, args: object = {}) {
    const res = await fetch(new URL("/rest/v1/rpc/" + name, db as string), {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
      headers: {
        "Content-Type": "application/json",
        apikey: secret as string,
        ...((secret as string).startsWith("sb_secret_")
          ? {}
          : { Authorization: "Bearer " + secret }),
      },
      body: JSON.stringify(args),
    });
    if (!res.ok) throw new Error("Dealer RPC " + name + " HTTP " + res.status);
    return (await res.json()) as T;
  }
  const job = await rpc<{
    url: string;
    token: string;
    hash: string | null;
    brand?: string;
    match: boolean;
  } | null>("claim_dealer_page");
  if (!job) return;
  const args = { p_token: job.token, p_url: job.url };
  let result: object;
  try {
    const { document, hash, excerpt } = await fetchDealerDocument(job.url);
    result = { p_hash: hash, p_rows: null };
    if (hash !== job.hash) {
      let rows = null;
      if (job.match && document) {
        const entries = dealerEntries(document, job.brand);
        if (entries.length)
          rows = matchDealers(
            entries,
            await rpc<Parameters<typeof matchDealers>[1]>(
              "dealer_shop_dictionary",
            ),
          );
      }
      result = { p_hash: hash, p_text: excerpt, p_rows: rows };
    }
  } catch (error) {
    result = {
      p_error:
        error instanceof Error ? error.message : "ページの取得に失敗しました",
    };
  }
  await rpc("finish_dealer_page", { ...args, ...result });
}
