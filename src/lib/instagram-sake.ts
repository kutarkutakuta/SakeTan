import { prefectures } from "./brand-index";
import type { Brand, Brewery } from "./types";
import type { InstagramPost } from "./instagram-brand-review";

export function normalize(value: string) {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (letter) =>
      String.fromCharCode(letter.charCodeAt(0) - 0x60),
    );
}

export function aliases(brand: Brand) {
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

function key(name: string) {
  return normalize(name)
    .replace(/萬/g, "万")
    .replace(/嶋/g, "島")
    .replace(/澤/g, "沢")
    .replace(/\s/g, "");
}

function alternatives(words: Iterable<string>) {
  return [...new Set(words)]
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map((w) => w.replace(/[.*+?^${()|[\]\\]/g, "\\$&"))
    .join("|");
}

const rice =
  "山田錦 雄町 五百万石 五百萬石 美山錦 愛山 八反錦 酒未来 出羽燦々 出羽の里 吟風 彗星 きたしずく 秋田酒こまち 山田穂 渡船 ひとごこち 金紋錦 一本〆 越淡麗 山恵錦 兵庫北錦 夢山水 亀の尾 亀ノ尾 華吹雪 華想い 夢の香 蔵の華 玉栄 神力 高嶺錦 風さやか 山酒4号 吟ぎんが 結の香 土佐錦 百田 千本錦 たかね錦 誉富士 さけ武蔵 総の舞 佐香錦 露葉風 雪女神 吟の夢 たかねみのり 吟吹雪 穀良都 兵庫夢錦 ヒノヒカリ コシヒカリ こしひかり 若水 雄山錦 祝 松山三井 秋の詩 日本晴 兵庫山田錦 渡舟 ゆめのかおり 八反35号".split(
    " ",
  );
const grades = "純米大吟醸 純米吟醸 特別純米 純米 大吟醸 吟醸 特別本醸造 本醸造"
  .split(" ")
  .flatMap((g) => [g + "酒", g]);
const methods =
  "生酛 生もと きもと 山廃仕込み 山廃仕込 山廃 水酛 無濾過 無ろ過 むろか 生原酒 生貯蔵酒 生貯蔵 生詰め 生詰 生酒 火入れ 火入 原酒 しぼりたて 搾りたて 中取り 荒走り あらばしり 直汲み 袋吊り おりがらみ おり絡み にごり酒 にごり うすにごり 発泡性 発泡 スパークリング 活性 ひやおろし 秋あがり 新酒 熟成酒 熟成古酒 古酒 寒仕込み 寒仕込 貴醸酒 手造り".split(
    " ",
  );
const descriptors = [
  ...rice,
  ...grades,
  ...methods,
  ..."普通酒 上撰 特撰 特選 超辛口 辛口 甘口 淡麗 芳醇 日本酒 清酒".split(" "),
];
const descriptorKeys = new Set(descriptors.map(key));
const descriptor = new RegExp(alternatives(descriptors));
const prefecture = new RegExp(alternatives(prefectures), "g");
const brewerySuffix = /(?:酒造場?|醸造場?|酒蔵|銘醸|蔵元|酒造店)/;
const water =
  /(?:系の?(?:伏流水|湧水|地下水|天然水|仕込(?:み)?水)|の(?:伏流水|湧水|地下水|天然水))/;

// Use the same exclusion spans for regular matches and discovery.
// Spaces retain UTF-16 offsets for highlighting the original caption.
export function sakeDictionary(
  brands: readonly Brand[],
  breweries: readonly Brewery[],
) {
  const names = new Map<string, string>();
  const breweryKeys = new Set<string>();
  for (const b of brands) {
    if (
      b.is_active === false ||
      b.registration_status === "merged" ||
      b.registration_status === "rejected"
    )
      continue;
    for (const alias of aliases(b)) names.set(key(alias), b.name);
    const brewery =
      b.breweries?.name ?? b.brewery_name ?? b.requested_brewery_name;
    if (brewery) breweryKeys.add(normalize(brewery).trim());
  }
  for (const b of breweries)
    if (b.is_active !== false) breweryKeys.add(normalize(b.name).trim());
  const breweryNames = [...breweryKeys].filter(
    (w) => w.length >= 2 && !names.has(key(w)),
  );
  const exclusions = new RegExp(
    alternatives([
      ...breweryNames,
      ...descriptors.map(normalize).filter((w) => !names.has(key(w))),
    ]),
    "gu",
  );
  const breweryPattern = alternatives(breweryNames);
  const breweryPrefix = breweryPattern
    ? new RegExp("^(?:" + breweryPattern + ")(?=[「『【\\s])")
    : null;
  const prefix = new RegExp(
    "^(?:" + alternatives(descriptors.filter((w) => !names.has(key(w)))) + ")",
  );
  const brandPattern = alternatives(
    [...new Set(names.values())].map(normalize).filter((n) => n.length >= 2),
  );
  const embeddedBrand = brandPattern ? new RegExp(brandPattern, "gu") : null;
  return {
    names,
    breweryKeys,
    breweryPrefix,
    prefix,
    embeddedBrand,
    mask(text: string) {
      return text.replace(exclusions, (m) => " ".repeat(m.length));
    },
  };
}

export function waterContext(text: string, end: number) {
  return text.slice(end, end + 12).search(water) === 0;
}

type Dictionary = ReturnType<typeof sakeDictionary>;

// A category contributes at most once, regardless of repeated hashtags.
const signals: [number, RegExp][] = [
  [3, new RegExp(alternatives([...grades, "本釀造", "貴醸酒"]))],
  [3, /精米歩合|日本酒度|酸度/],
  [2, /生酒|原酒|無[濾ろ]過|生詰|生貯蔵/],
  [
    1,
    /アルコール(?:度数|分|度)|(?:alc|アルコール)[^\n]{0,4}\d{1,2}|(?:1\d|2\d)(?:\.\d+)?\s*度/i,
  ],
  [
    1,
    /(?:720|1,?800|300|500)\s*(?:ml|ミリリットル)|1\.8\s*l|四合瓶|一升瓶|4合瓶/i,
  ],
  [1, /価格|税込|[\d,]+\s*円|[¥￥]\s*[\d,]+/],
  [1, /酒造|酒蔵|醸造/],
  [
    2,
    /新規(?:で|の)?\s*お?取り?扱い?|初入荷|お?取り?扱い?\s*(?:を|が|も)?\s*(?:開始|スタート|始めました|はじめました|始めます|はじめます)/,
  ],
  [1, /甘口|辛口|旨口|(?<!越)淡麗|芳醇/],
  [2, /にごり|濁り|おりがらみ|おり絡み|霞酒/],
  [2, /生酛|きもと|生もと|山廃|水酛|袋吊り|直汲み|中取り/],
  [2, /新酒|ひやおろし|冷やおろし|秋上がり|夏酒|しぼりたて|搾りたて/],
  [2, new RegExp(alternatives(rice.filter((w) => w.length > 1)))],
  [1, /発泡|スパークリング|活性/],
];
function score(text: string) {
  let area = 0;
  for (const line of text.replace(/#[^\s#]+/g, "").split("\n")) {
    if (/住所|〒|所在地|TEL[: ]|電話番号|営業時間/i.test(line)) continue;
    for (const p of line.matchAll(prefecture)) {
      const after = line
        .slice(p.index + p[0].length)
        .replace(/^[\s/・:「【(]+/, "");
      const nearby = after.match(brewerySuffix);
      area = Math.max(
        area,
        nearby &&
          nearby.index !== undefined &&
          nearby.index >= 2 &&
          nearby.index <= 12 &&
          !/[\s、。#]/.test(after.slice(0, nearby.index))
          ? 2
          : 1,
      );
    }
  }
  return signals.reduce(
    (sum, [points, re]) => sum + (re.test(text) ? points : 0),
    area,
  );
}

function stripTerms(text: string, dict: Dictionary) {
  let rest = text.trim();
  while (rest) {
    const match = rest.match(dict.prefix);
    if (!match?.[0]) break;
    rest = rest.slice(match[0].length).trimStart();
  }
  return rest;
}

type Topic = { name: string; related?: string; breweryOnly?: boolean };
type SeriesEvidence = { brand: string; post: InstagramPost };
function inspectPost(
  text: string,
  dict: Dictionary,
  post: InstagramPost,
  series: Map<string, SeriesEvidence>,
) {
  const topics = new Map<string, Topic>();
  function propose(name: string, related?: string) {
    const id = key(name);
    if (
      id.length < 2 ||
      id.length > 45 ||
      dict.names.has(id) ||
      descriptorKeys.has(id) ||
      dict.breweryKeys.has(normalize(name))
    )
      return;
    if (
      water.test(name) ||
      /仕込みの梅酒|お奨め|おすすめ|地元|酒造|醸造|酒蔵|株式会社|協会|今回|今年|[%!?、:。]|^この|です$|ます$|[県市]産|^[¥￥\d]|^(?:入荷|新入荷|発売|販売|税込|価格|精米歩合|アルコール|日本酒度|使用米|原料米)/.test(
        name,
      )
    )
      return;
    if (
      /(?:市|県|町|郡|村)$/.test(name) &&
      prefectures.some((x) => name.startsWith(x))
    )
      return;
    const embedded =
      dict.embeddedBrand && normalize(name).match(dict.embeddedBrand)?.[0];
    topics.set(id, {
      name,
      related:
        related ?? (embedded ? dict.names.get(key(embedded)) : undefined),
    });
  }

  // Identify products separately so other lines and hashtags cannot veto a name.
  const body = text.replace(/https?:\/\/\S+|#[^\s#]+/g, " ");
  for (const raw of body.split(
    /[\r\n;/]+|[、,](?=(?:特別)?純米|吟醸|本醸造)/,
  )) {
    const line = raw.replace(/^[^\p{L}\p{N}]+/u, "").trim();
    if (!line) continue;
    const brewery =
      dict.breweryPrefix && normalize(line).match(dict.breweryPrefix)?.[0];
    const product = brewery
      ? line.slice(brewery.length).replace(/^[\s「『【]+/, "")
      : line;
    const rest = stripTerms(product, dict);
    const head = rest
      .split(/は|のテーマ|の仕込み|[。、「」『』【】(]/, 1)[0]
      .trim();
    const words = head.split(/\s+/);
    const first = words[0];
    const brand = dict.names.get(key(first));
    // A separate post such as "千曲錦 大吟醸 酒の精" can explain "大吟醸「酒の精」".
    if (
      brand &&
      words.length >= 2 &&
      (product !== rest || descriptor.test(head))
    ) {
      const variant = stripTerms(head.slice(first.length), dict);
      if (variant && variant.length <= 45 && !series.has(key(variant)))
        series.set(key(variant), { brand, post });
    }
    if (
      head &&
      head.length <= 45 &&
      !words.some((w) => dict.names.has(key(w))) &&
      !(product !== rest && /^[でにがをと]/.test(rest)) &&
      !/^[にでがをと]|^.{1,15}は.{0,12}産地/.test(line) &&
      (product !== rest ||
        dict.prefix.test(rest.slice(first.length).trim()) ||
        /は|のテーマ|「/.test(rest.slice(0, 42)))
    ) {
      const name = (
        head.match(/^[a-zA-Z]+(?:[ -][a-zA-Z]+)+/)?.[0] ?? first
      ).replace(/(?:の酒銘|の由来|(?:レトロ)?ラベル)$/, "");
      if (!waterContext(line, line.indexOf(name) + name.length)) propose(name);
    }
    for (const q of line.matchAll(
      /(?:日本酒|(?:特別)?純米(?:大?吟醸)?酒?|大?吟醸酒?|本醸造酒?|酒造場?|醸造|酒蔵)\s*[「『]([^」』\n]{2,40})[」』]/g,
    )) {
      const name = stripTerms(q[1], dict);
      if (!name.split(/\s+/).some((w) => dict.names.has(key(w))))
        propose(name, brand);
    }
  }
  return topics;
}

export type InstagramDiscovery = {
  post: InstagramPost;
  posts: InstagramPost[];
  names: string[];
  related: string[];
  suggestedBrandName?: string;
};

export function discoverInstagramPosts(
  posts: readonly InstagramPost[],
  dict: Dictionary,
) {
  const series = new Map<string, SeriesEvidence>();
  const groups = new Map<string, { topic: Topic; posts: InstagramPost[] }>();
  for (const post of posts) {
    if (!post.caption) continue;
    const text = post.caption.normalize("NFKC");
    const topics = inspectPost(text, dict, post, series);
    if (score(text) < 3) continue;
    if (!topics.size) {
      // A stock announcement can name an unknown brewery without a product title.
      const body = text.replace(/#[^\s#]+/g, " ").replace(prefecture, " ");
      for (const m of body.matchAll(
        /(?:^|[\s「【・])([\p{Script=Han}ぁ-んァ-ヶー]{2,12}?(?:酒造場|酒造店|酒造|醸造場|醸造|銘醸))(?=[\s」】、。]|さん|の|が|より|から|$)/gu,
      )) {
        const name = m[1];
        if (
          !descriptorKeys.has(key(name)) &&
          !dict.breweryKeys.has(normalize(name)) &&
          !dict.names.has(key(name)) &&
          !/^(?:株式会社|有限会社|四季醸造)/.test(name)
        )
          topics.set(key(name), { name, breweryOnly: true });
      }
    }
    for (const [id, topic] of topics) {
      const group = groups.get(id) ?? { topic, posts: [] };
      group.topic.related ??= topic.related;
      group.posts.push(post);
      groups.set(id, group);
    }
  }
  // Show one row per representative post, retaining older evidence on expansion.
  const rows = new Map<string, InstagramDiscovery>();
  for (const [id, { topic, posts: matches }] of groups) {
    matches.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
    const post = matches[0];
    const row: InstagramDiscovery = rows.get(post.id) ?? {
      post,
      posts: [],
      names: [],
      related: [],
    };
    row.names.push(topic.name);
    const context = series.get(id);
    const relation = topic.related ?? context?.brand;
    if (relation) row.related.push(relation);
    row.suggestedBrandName =
      row.names.length === 1 && !topic.breweryOnly && !relation
        ? topic.name
        : undefined;
    const evidence = new Set([...row.posts, ...matches]);
    if (context && relation === context.brand) evidence.add(context.post);
    row.posts = [...evidence];
    rows.set(post.id, row);
  }
  const all = [...rows.values()].sort(
    (a, b) => Date.parse(b.post.timestamp) - Date.parse(a.post.timestamp),
  );
  return {
    newCandidates: all.filter((row) => row.related.length < row.names.length),
    seriesCandidates: all.filter(
      (row) => row.related.length === row.names.length,
    ),
  };
}
