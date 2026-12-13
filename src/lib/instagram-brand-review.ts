import type { Brand, Brewery } from "./types";

export type InstagramPost = {
  id: string;
  caption?: string;
  permalink?: string;
  timestamp: string;
};

export type InstagramIntakeEvidence = {
  post: InstagramPost;
  kind: "start" | "first";
  excerpt: { text: string; marked: boolean }[];
};

function postTime(post: InstagramPost) {
  const timestamp = Date.parse(post.timestamp);
  return Number.isFinite(timestamp) ? timestamp : -Infinity;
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

function normalize(value: string) {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (letter) =>
      String.fromCharCode(letter.charCodeAt(0) - 0x60),
    );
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

type Span = { start: number; end: number };

function mentionRule(name: string, kana: RegExp) {
  return {
    name,
    exactWord: name.length === 1 || kana.test(name) || /^[a-z\d]+$/i.test(name),
  };
}

function findMentions<T>(
  text: string,
  offset: number,
  entries: readonly (ReturnType<typeof mentionRule> & { value: T })[],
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
        found.push({ start: start + offset, end: end + offset, value });
    }
  }
  return found;
}

function longestMentions<T>(found: (Span & { value: T })[]) {
  return found.filter(
    (hit) =>
      !found.some(
        (other) =>
          other.start <= hit.start &&
          other.end >= hit.end &&
          other.end - other.start > hit.end - hit.start,
      ),
  );
}

function intakeExcerpt(caption: string, bounds: Span, marks: Span[]) {
  const { starts, ends } = captionOffsets(caption);
  const excerpt: InstagramIntakeEvidence["excerpt"] = [];
  let from = starts[bounds.start];
  for (const mark of [...marks].sort((a, b) => a.start - b.start)) {
    const start = starts[mark.start];
    const end = ends[mark.end - 1];
    if (start < from) continue;
    if (start > from)
      excerpt.push({ text: caption.slice(from, start), marked: false });
    excerpt.push({ text: caption.slice(start, end), marked: true });
    from = end;
  }
  const end = ends[bounds.end - 1];
  if (from < end)
    excerpt.push({ text: caption.slice(from, end), marked: false });
  return excerpt;
}

// Require a stock-related expression around the trigger. "初入荷" alone
// can refer to a new variation of a brand the shop already stocks.
const intakePhrases =
  /(?:新規(?:で|の)?[ \t]*お?取(?:り)?扱(?:います|う|い)?(?![い店先])|お?取(?:り)?扱(?:い)?[ \t]*(?:を|が|も)?[ \t]*(?:開始|すたーと|始めました|はじめました|始めます|はじめます)|初[ \t]*入荷)/gu;
const unrelatedIntake =
  /取(?:り)?扱(?:い)?店(?:様|さま)?[^。\r\n]{0,12}募集|始めました.{0,6}(?:が|ものの).{0,14}(?:中止|終了)|(?:取(?:り)?扱(?:い)?|販売)を(?:中止|終了)|初[^。\r\n]{0,8}再入荷/u;
const hiragana = /^[\p{Script=Hiragana}ー]+$/u;
const japaneseKana = /^[\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u;

function keepIntakeEvidence<T extends InstagramIntakeEvidence>(
  results: Map<string, T>,
  id: string,
  evidence: T,
) {
  const previous = results.get(id);
  if (!previous || (previous.kind === "first" && evidence.kind === "start"))
    results.set(id, evidence);
}

export function matchInstagramIntakes(
  posts: readonly InstagramPost[],
  brands: readonly Brand[],
  breweries: readonly Brewery[],
  isAvailable: (id: string) => boolean,
) {
  const knownBrands = brands
    .filter(
      (brand) =>
        brand.is_active !== false &&
        brand.registration_status !== "rejected" &&
        brand.registration_status !== "merged",
    )
    .flatMap((value) =>
      aliases(value).map((name) => ({ ...mentionRule(name, hiragana), value })),
    );
  const knownBreweries = breweries
    .map((value) => ({
      ...mentionRule(normalize(value.name).trim(), hiragana),
      value,
    }))
    .filter(({ name }) => name.length >= 2);
  const byBrand = new Map<string, InstagramIntakeEvidence>();
  const byBrewery = new Map<
    string,
    InstagramIntakeEvidence & { brewery: Brewery }
  >();

  for (const post of posts) {
    if (!post.caption) continue;
    const caption = normalize(post.caption);
    const phrases = [...caption.matchAll(intakePhrases)];
    if (!phrases.length) continue;
    const sentences = [...caption.matchAll(/[^。!?！？\r\n]+/gu)];
    for (const phrase of phrases) {
      const sentenceIndex = sentences.findIndex(
        (sentence) =>
          sentence.index <= phrase.index &&
          phrase.index < sentence.index + sentence[0].length,
      );
      const sentence = sentences[sentenceIndex];
      if (
        !sentence ||
        unrelatedIntake.test(sentence[0]) ||
        /(?:予定|検討|未定)/u.test(
          sentence[0].slice(phrase.index - sentence.index),
        )
      )
        continue;
      const trigger = {
        start: phrase.index,
        end: phrase.index + phrase[0].length,
      };
      const bounds = {
        start: Math.max(
          0,
          sentences[sentenceIndex - 1]?.index ?? sentence.index,
          trigger.start - 72,
        ),
        end: Math.min(
          caption.length,
          (sentences[sentenceIndex + 1]?.index ?? sentence.index) +
            (sentences[sentenceIndex + 1]?.[0].length ?? sentence[0].length),
          trigger.end + 72,
        ),
      };
      const context = caption.slice(bounds.start, bounds.end);
      const breweryHits = longestMentions(
        findMentions(context, bounds.start, knownBreweries),
      );
      const sameSentence = (hit: Span) =>
        hit.start >= sentence.index &&
        hit.end <= sentence.index + sentence[0].length;
      const localBreweries = breweryHits.filter(sameSentence);
      const relevantBreweries = localBreweries.length
        ? localBreweries
        : breweryHits;
      if (new Set(relevantBreweries.map(({ value }) => value.id)).size > 1)
        continue;
      const breweryHit = relevantBreweries[0];
      const allBrandHits = longestMentions(
        findMentions(context, bounds.start, knownBrands),
      );
      const brandHits = allBrandHits.filter(
        ({ value }) =>
          !breweryHit ||
          value.brewery_id === breweryHit.value.id ||
          value.breweries?.id === breweryHit.value.id,
      );
      const localBrands = brandHits.filter(sameSentence);
      const relevantBrands = localBrands.length ? localBrands : brandHits;
      if (new Set(relevantBrands.map(({ value }) => value.id)).size > 1)
        continue;
      const brandHit = relevantBrands[0];
      if (!brandHit && allBrandHits.some(sameSentence)) continue;
      if (
        brandHit &&
        (isAvailable(brandHit.value.id) ||
          brandHit.value.registration_status === "pending")
      )
        continue;
      if (!brandHit && !breweryHit) continue;

      const kind = phrase[0].startsWith("初") ? "first" : "start";
      const marks = [trigger];
      if (brandHit) marks.push(brandHit);
      if (breweryHit) marks.push(breweryHit);
      const evidence = {
        post,
        kind,
        excerpt: intakeExcerpt(post.caption, bounds, marks),
      } as const;
      if (brandHit) {
        keepIntakeEvidence(byBrand, brandHit.value.id, evidence);
      } else if (breweryHit) {
        keepIntakeEvidence(byBrewery, breweryHit.value.id, {
          ...evidence,
          brewery: breweryHit.value,
        });
      }
    }
  }
  return {
    byBrand,
    byBrewery: [...byBrewery.values()].sort(
      (a, b) => postTime(b.post) - postTime(a.post),
    ),
  };
}

export function matchInstagramBrands(
  posts: readonly InstagramPost[],
  brands: readonly Brand[],
  isAvailable: (id: string) => boolean,
  intakeByBrand?: ReadonlyMap<string, InstagramIntakeEvidence>,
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
    ...mentionRule(name, japaneseKana),
    value,
  }));

  const candidates = new Map<
    string,
    {
      brand: Brand;
      post: InstagramPost;
      excerpt: { before: string; match: string; after: string };
      count: number;
    }
  >();
  for (const post of posts) {
    if (!post.caption) continue;
    const caption = normalize(post.caption);
    let offsets: ReturnType<typeof captionOffsets> | undefined;
    const matches = findMentions(caption, 0, rules);

    // A shorter name inside a longer match is not separate evidence.
    matches.sort(
      (a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start,
    );
    const used = new Uint8Array(caption.length);
    const found = new Set<string>();
    for (const match of matches) {
      if (used.subarray(match.start, match.end).includes(1)) continue;
      used.fill(1, match.start, match.end);
      for (const brand of match.value) {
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
          offsets ??= captionOffsets(post.caption);
          const matchStart = offsets.starts[match.start];
          const matchEnd = offsets.ends[match.end - 1];
          const excerpt = {
            before: post.caption
              .slice(offsets.starts[start], matchStart)
              .trimStart(),
            match: post.caption.slice(matchStart, matchEnd),
            after: post.caption
              .slice(matchEnd, offsets.ends[end - 1])
              .trimEnd(),
          };
          candidates.set(brand.id, { brand, post, excerpt, count: 1 });
        }
      }
    }
  }
  return [...candidates.values()]
    .map((candidate) => {
      const intake = intakeByBrand?.get(candidate.brand.id);
      return { ...candidate, intake, source: intake?.post ?? candidate.post };
    })
    .sort(
      (a, b) =>
        postTime(b.source) - postTime(a.source) ||
        b.count - a.count ||
        a.brand.name.localeCompare(b.brand.name, "ja"),
    );
}
