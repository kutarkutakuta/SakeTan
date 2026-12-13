import type { Brand } from "./types";

export type InstagramPost = {
  id: string;
  caption?: string;
  permalink?: string;
  timestamp: string;
};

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

function normalize(value: string) {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (letter) =>
      String.fromCharCode(letter.charCodeAt(0) - 0x60),
    );
}

function aliases(brand: Brand) {
  const name = normalize(brand.name).trim();
  const alternate = /\s*\(([^()]+)\)\s*$/.exec(name);
  return [
    ...new Set(
      [
        name,
        alternate ? name.slice(0, alternate.index) : "",
        alternate?.[1]?.trim() ?? "",
        normalize(brand.name_kana ?? "").trim(),
      ].filter((value) => /[\p{L}\p{N}]/u.test(value)),
    ),
  ];
}

function delimited(text: string, start: number, end: number) {
  return (
    !/[\p{L}\p{N}_]/u.test(text[start - 1] ?? "") &&
    !/[\p{L}\p{N}_]/u.test(text[end] ?? "")
  );
}

export function matchInstagramBrands(
  posts: readonly InstagramPost[],
  brands: readonly Brand[],
  isAvailable: (id: string) => boolean,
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

  const candidates = new Map<
    string,
    {
      brand: Brand;
      post: InstagramPost;
      excerpt: string;
      count: number;
    }
  >();
  for (const post of posts) {
    if (!post.caption) continue;
    const caption = normalize(post.caption);
    const matches: { start: number; end: number; brands: Brand[] }[] = [];
    for (const [alias, group] of dictionary) {
      const exactWord =
        alias.length === 1 ||
        /^[\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u.test(alias) ||
        /^[a-z\d]+$/i.test(alias);
      for (
        let start = caption.indexOf(alias);
        start !== -1;
        start = caption.indexOf(alias, start + alias.length)
      ) {
        const end = start + alias.length;
        if (exactWord && !delimited(caption, start, end)) continue;
        matches.push({ start, end, brands: group });
      }
    }

    // A shorter name inside a longer match is not separate evidence.
    matches.sort(
      (a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start,
    );
    const used = new Set<number>();
    const found = new Set<string>();
    for (const match of matches) {
      const positions = Array.from(
        { length: match.end - match.start },
        (_, i) => match.start + i,
      );
      if (positions.some((position) => used.has(position))) continue;
      positions.forEach((position) => used.add(position));
      for (const brand of match.brands) {
        if (found.has(brand.id) || isAvailable(brand.id)) continue;
        found.add(brand.id);
        const previous = candidates.get(brand.id);
        if (previous) {
          previous.count += 1;
        } else {
          const lineStart = caption.lastIndexOf("\n", match.start - 1) + 1;
          const lineEnd = caption.indexOf("\n", match.end);
          const start = Math.max(lineStart, match.start - 18);
          const end = Math.min(
            lineEnd === -1 ? caption.length : lineEnd,
            match.end + 30,
          );
          const excerpt = post.caption
            .normalize("NFKC")
            .slice(start, end)
            .trim();
          candidates.set(brand.id, { brand, post, excerpt, count: 1 });
        }
      }
    }
  }
  return [...candidates.values()].sort(
    (a, b) =>
      b.count - a.count ||
      b.post.timestamp.localeCompare(a.post.timestamp) ||
      a.brand.name.localeCompare(b.brand.name, "ja"),
  );
}
