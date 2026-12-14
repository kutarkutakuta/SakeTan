import { z } from "zod";
import type { InstagramPost } from "./instagram-brand-review";

export const instagramCursor = z
  .string()
  .max(2048)
  .regex(/^[\w+=/-]+$/);

const feed = z.object({
  business_discovery: z.object({
    media: z.object({
      data: z.array(
        z.object({
          id: z.string(),
          caption: z.string().optional(),
          permalink: z.string().optional(),
          timestamp: z.string(),
        }),
      ),
      paging: z
        .object({
          next: z.string().optional(),
          cursors: z.object({ after: z.string().optional() }).optional(),
        })
        .optional(),
    }),
  }),
});

function instagramPermalink(value?: string) {
  if (!value) return undefined;
  const match =
    /^https:\/\/(?:www\.)?instagram\.com\/(p|reel|tv)\/([a-z\d_-]+)\/?(?:[?#].*)?$/i.exec(
      value,
    );
  return match
    ? "https://www.instagram.com/" + match[1] + "/" + match[2] + "/"
    : undefined;
}

export class InstagramFeedError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function loadRecentInstagramPosts(
  username: string,
  { accountId, accessToken }: { accountId: string; accessToken: string },
  { signal, after }: { signal: AbortSignal; after?: string },
  request = fetch,
) {
  const posts = new Map<string, InstagramPost>();
  const cursors = new Set<string>();
  if (after) cursors.add(after);
  for (let page = 0; page < 10 && posts.size < 100; page += 1) {
    const url = new URL("https://graph.facebook.com/v27.0/" + accountId);
    const limit = 100 - posts.size;
    const media =
      "media.limit(" + limit + ")" + (after ? ".after(" + after + ")" : "");
    url.searchParams.set(
      "fields",
      "business_discovery.username(" +
        username +
        "){" +
        media +
        "{id,caption,permalink,timestamp}}",
    );
    const response = await request(url, {
      headers: { Authorization: "Bearer " + accessToken },
      cache: "no-store",
      // Workers on older compatibility dates reject the "error" mode.
      // Handle redirects as non-success responses without forwarding the token.
      redirect: "manual",
      signal,
    });
    if (!response.ok) {
      const error = (await response.json().catch(() => null)) as {
        error?: { code?: number };
      } | null;
      if (
        response.status === 429 ||
        [4, 17, 32, 613].includes(error?.error?.code ?? 0)
      )
        throw new InstagramFeedError(
          "Instagramの取得上限に達しました。時間をおいて再試行してください。",
          429,
        );
      if (error?.error?.code === 190)
        throw new InstagramFeedError(
          "Instagram APIの認証設定を確認してください。",
          503,
        );
      if (response.status === 400)
        throw new InstagramFeedError(
          "Instagramの投稿を取得できませんでした。店舗のアカウントが公開プロアカウントか確認してください。",
          422,
        );
      throw new InstagramFeedError(
        "Instagramの投稿を取得できませんでした",
        502,
      );
    }
    const parsed = feed.safeParse(await response.json());
    if (!parsed.success)
      throw new InstagramFeedError(
        "Instagramの投稿を取得できませんでした",
        502,
      );
    const { data, paging } = parsed.data.business_discovery.media;
    for (const post of data) {
      if (!posts.has(post.id))
        posts.set(post.id, {
          ...post,
          permalink: instagramPermalink(post.permalink),
        });
    }
    // Business Discovery's nested media edge can omit paging.next even when it has more posts.
    const nextCursor =
      paging?.next || data.length >= limit
        ? instagramCursor.safeParse(paging?.cursors?.after).data
        : undefined;
    if (
      (paging?.next && !nextCursor) ||
      (nextCursor && cursors.has(nextCursor))
    )
      break;
    if (posts.size >= 100 || !nextCursor) {
      return {
        posts: [...posts.values()]
          .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
          .slice(0, 100),
        nextCursor: nextCursor ?? null,
      };
    }
    after = nextCursor;
    cursors.add(after);
  }
  throw new InstagramFeedError(
    "Instagramの投稿を最後まで取得できませんでした。再試行してください。",
    502,
  );
}
