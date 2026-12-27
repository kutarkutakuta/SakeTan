import type { Brand, Brewery } from "./types";
import {
  aliases,
  discoverInstagramPosts,
  normalize,
  sakeDictionary,
  waterContext,
} from "./instagram-sake";

export type InstagramPost = {
  id: string;
  caption?: string;
  permalink?: string;
  timestamp: string;
};

function postTime(post: InstagramPost) {
  const timestamp = Date.parse(post.timestamp);
  return Number.isFinite(timestamp) ? timestamp : -Infinity;
}

export type InstagramPostFeed = readonly (readonly InstagramPost[])[];

export function appendInstagramPosts(
  current: InstagramPostFeed | null,
  incoming: readonly InstagramPost[],
): InstagramPostFeed {
  const batches = current ?? [];
  const seen = new Set(
    batches.flatMap((batch) => batch.map((post) => post.id)),
  );
  const posts: InstagramPost[] = [];
  for (const post of incoming) {
    if (seen.has(post.id)) continue;
    seen.add(post.id);
    posts.push(post);
  }
  return [...batches, posts.sort((a, b) => postTime(b) - postTime(a))];
}

export function instagramUsername(value: string) {
  try {
    const url = new URL(value);
    if (
      !["https:", "http:"].includes(url.protocol) ||
      !["instagram.com", "www.instagram.com", "m.instagram.com"].includes(
        url.hostname,
      ) ||
      url.username ||
      url.password ||
      url.port
    )
      return null;
    const username = /^\/([a-z\d._]{1,30})\/?$/i
      .exec(url.pathname)?.[1]
      ?.toLowerCase();
    return username &&
      ![
        "accounts",
        "explore",
        "direct",
        "p",
        "reel",
        "reels",
        "stories",
      ].includes(username)
      ? username
      : null;
  } catch {
    return null;
  }
}

const captionSegments = new Intl.Segmenter("ja", { granularity: "grapheme" });

// Match offsets refer to normalized text. Map them back to the original spelling.
function captionOffsets(caption: string) {
  const starts: number[] = [];
  const ends: number[] = [];
  for (const { index, segment } of captionSegments.segment(caption)) {
    const length = normalize(segment).length;
    for (let i = 0; i < length; i += 1) {
      starts.push(index);
      ends.push(index + segment.length);
    }
  }
  return { starts, ends };
}

function delimited(text: string, start: number, end: number) {
  return (
    !/[\p{L}\p{N}_]/u.test(text[start - 1] ?? "") &&
    !/[\p{L}\p{N}_]/u.test(text[end] ?? "")
  );
}

type Span = { start: number; end: number };
export type InstagramCaptionMarks = ReadonlyMap<string, readonly Span[]>;

function originalSpan(offsets: ReturnType<typeof captionOffsets>, span: Span) {
  return { start: offsets.starts[span.start], end: offsets.ends[span.end - 1] };
}

function findMentions<T>(
  text: string,
  entries: readonly { name: string; exactWord: boolean; value: T }[],
) {
  const found: (Span & { value: T })[] = [];
  for (const { value, name, exactWord } of entries) {
    for (
      let start = text.indexOf(name);
      start >= 0;
      start = text.indexOf(name, start + name.length)
    ) {
      const end = start + name.length;
      if (!exactWord || delimited(text, start, end))
        found.push({ start, end, value });
    }
  }
  return found;
}

export function highlightInstagramCaption(
  caption: string,
  marks: readonly Span[] = [],
) {
  const merged: Span[] = [];
  for (const mark of [...marks].sort((a, b) => a.start - b.start)) {
    const previous = merged[merged.length - 1];
    if (previous && mark.start < previous.end)
      previous.end = Math.max(previous.end, mark.end);
    else merged.push({ ...mark });
  }
  const parts: { text: string; marked: boolean }[] = [];
  let from = 0;
  for (const { start, end } of merged) {
    if (start > from)
      parts.push({ text: caption.slice(from, start), marked: false });
    parts.push({ text: caption.slice(start, end), marked: true });
    from = end;
  }
  if (from < caption.length)
    parts.push({ text: caption.slice(from), marked: false });
  return parts;
}

export function discoveryMarks(post: InstagramPost, names: readonly string[]) {
  const text = post.caption ?? "";
  const normalized = normalize(text);
  const offsets = captionOffsets(text);
  return names
    .flatMap((name) => {
      const term = normalize(name);
      const start = normalized.indexOf(term);
      return start < 0
        ? []
        : [originalSpan(offsets, { start, end: start + term.length })];
    })
    .sort((a, b) => a.start - b.start);
}

const japaneseKana = /^[\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u;

export function matchInstagramBrands(
  posts: readonly InstagramPost[],
  brands: readonly Brand[],
  isAvailable: (id: string) => boolean,
  sake = sakeDictionary(brands, []),
) {
  const dictionary = new Map<string, Brand[]>();
  for (const brand of brands) {
    if (
      brand.is_active === false ||
      (brand.registration_status && brand.registration_status !== "approved")
    )
      continue;
    for (const alias of aliases(brand)) {
      const group = dictionary.get(alias) ?? [];
      group.push(brand);
      dictionary.set(alias, group);
    }
  }
  const rules = [...dictionary].map(([name, value]) => ({
    name,
    exactWord:
      name.length === 1 || japaneseKana.test(name) || /^[a-z\d]+$/i.test(name),
    value,
  }));

  const candidates = new Map<
    string,
    {
      brand: Brand;
      post: InstagramPost;
      excerpt: { before: string; match: string; after: string };
      posts: InstagramPost[];
      marksByPost: Map<string, Span[]>;
    }
  >();
  for (const post of posts) {
    if (!post.caption) continue;
    const caption = normalize(post.caption);
    let offsets: ReturnType<typeof captionOffsets> | undefined;
    const matches = findMentions(sake.mask(caption), rules).filter(
      (hit) => !waterContext(caption, hit.end),
    );

    // A shorter name inside a longer match is not separate evidence.
    matches.sort(
      (a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start,
    );
    const used = new Uint8Array(caption.length);
    for (const match of matches) {
      if (used.subarray(match.start, match.end).includes(1)) continue;
      used.fill(1, match.start, match.end);
      for (const brand of match.value) {
        if (isAvailable(brand.id)) continue;
        offsets ??= captionOffsets(post.caption);
        const mark = originalSpan(offsets, match);
        const previous = candidates.get(brand.id);
        if (previous) {
          const postMarks = previous.marksByPost.get(post.id);
          if (postMarks) postMarks.push(mark);
          else {
            previous.posts.push(post);
            previous.marksByPost.set(post.id, [mark]);
          }
        } else {
          const lineStart = caption.lastIndexOf("\n", match.start - 1) + 1;
          const lineEnd = caption.indexOf("\n", match.end);
          const start = Math.max(lineStart, match.start - 18);
          const end = Math.min(
            lineEnd === -1 ? caption.length : lineEnd,
            match.end + 30,
          );
          const excerpt = {
            before: post.caption
              .slice(offsets.starts[start], mark.start)
              .trimStart(),
            match: post.caption.slice(mark.start, mark.end),
            after: post.caption
              .slice(mark.end, offsets.ends[end - 1])
              .trimEnd(),
          };
          candidates.set(brand.id, {
            brand,
            post,
            excerpt,
            posts: [post],
            marksByPost: new Map([[post.id, [mark]]]),
          });
        }
      }
    }
  }
  return [...candidates.values()]
    .map((candidate) => ({
      ...candidate,
      count: candidate.posts.length,
      posts: candidate.posts.sort((a, b) => postTime(b) - postTime(a)),
    }))
    .sort(
      (a, b) =>
        postTime(b.post) - postTime(a.post) ||
        b.count - a.count ||
        a.brand.name.localeCompare(b.brand.name, "ja"),
    );
}

export function matchInstagramPostBatches(
  feed: InstagramPostFeed,
  brands: readonly Brand[],
  breweries: readonly Brewery[],
  isAvailable: (id: string) => boolean,
) {
  const sake = sakeDictionary(brands, breweries);
  const batches = feed.map((posts) => ({
    postCount: posts.length,
    candidates: matchInstagramBrands(posts, brands, isAvailable, sake),
  }));
  const uniqueBrands = new Map<string, Brand>();
  const evidence = new Map<
    string,
    { posts: InstagramPost[]; marksByPost: Map<string, Span[]> }
  >();
  for (const batch of batches) {
    for (const { brand, posts, marksByPost } of batch.candidates) {
      uniqueBrands.set(brand.id, brand);
      const all = evidence.get(brand.id) ?? {
        posts: new Array<InstagramPost>(),
        marksByPost: new Map(),
      };
      for (const post of posts) {
        if (!all.marksByPost.has(post.id)) {
          all.posts.push(post);
          all.marksByPost.set(post.id, marksByPost.get(post.id) ?? []);
        }
      }
      evidence.set(brand.id, all);
    }
  }
  return {
    batches,
    brands: [...uniqueBrands.values()],
    evidence,
    ...discoverInstagramPosts(feed.flat(), sake),
  };
}
