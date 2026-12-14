import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import {
  InstagramFeedError,
  instagramCursor,
  loadRecentInstagramPosts,
} from "./instagram-recent-posts";

type Page = Awaited<ReturnType<typeof loadRecentInstagramPosts>>;
type Entry = { page: Page } | { unavailable: string };

export type InstagramPostsKV = {
  get(key: string, type: "json"): Promise<Entry | null>;
  put(
    key: string,
    value: string,
    options: { expirationTtl: number },
  ): Promise<void>;
};

const freshFor = 30 * 60;
const unavailableFor = 10 * 60;
const inFlight = new Map<string, Promise<Page>>();

function signature(scope: string, cursor: string, secret: string) {
  return createHmac("sha256", secret)
    .update(JSON.stringify(["instagram-feed-v1", scope, cursor]))
    .digest();
}

export function encodeInstagramCursor(
  scope: string,
  cursor: string,
  secret: string,
) {
  const payload = Buffer.from(cursor).toString("base64url");
  return payload + "." + signature(scope, cursor, secret).toString("base64url");
}

export function decodeInstagramCursor(
  scope: string,
  encoded: string,
  secret: string,
) {
  const match = /^([\w-]{1,2731})\.([\w-]{43})$/.exec(encoded);
  if (!match) return null;
  const cursor = Buffer.from(match[1], "base64url").toString();
  if (!instagramCursor.safeParse(cursor).success) return null;
  const expected = signature(scope, cursor, secret);
  return timingSafeEqual(Buffer.from(match[2], "base64url"), expected)
    ? cursor
    : null;
}

export async function cachedInstagramPosts(
  kv: InstagramPostsKV,
  scope: string,
  after: string | undefined,
  load: () => Promise<Page>,
) {
  const digest = createHash("sha256")
    .update(JSON.stringify([scope, after]))
    .digest("hex");
  const key = "instagram-posts:v1:" + digest;
  const pending = inFlight.get(key);
  if (pending) return pending;

  const read = async () => {
    let entry: Entry | null;
    try {
      entry = await kv.get(key, "json");
    } catch {
      throw new InstagramFeedError(
        "投稿キャッシュを取得できませんでした。時間をおいて再試行してください。",
        503,
      );
    }
    if (entry && "page" in entry) return entry.page;
    if (entry && "unavailable" in entry)
      throw new InstagramFeedError(entry.unavailable, 422);

    try {
      const page = await load();
      await kv
        .put(key, JSON.stringify({ page }), { expirationTtl: freshFor })
        .catch(logWriteFailure);
      return page;
    } catch (error) {
      if (error instanceof InstagramFeedError && error.status === 422)
        await kv
          .put(key, JSON.stringify({ unavailable: error.message }), {
            expirationTtl: unavailableFor,
          })
          .catch(logWriteFailure);
      throw error;
    }
  };

  const result = read().finally(() => inFlight.delete(key));
  inFlight.set(key, result);
  return result;
}

function logWriteFailure() {
  console.warn("Instagram post cache write failed");
}
