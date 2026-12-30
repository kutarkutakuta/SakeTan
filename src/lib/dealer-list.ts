import { Parser } from "htmlparser2";
import { prefectures } from "./brand-index";

type Shop = { id: string; name: string; prefecture: string; city: string };
type Entry = { name: string; location: string };
const address = new RegExp(
  "(" +
    prefectures.join("|") +
    ")" +
    String.raw`([一-龠々ヶケヵぁ-んァ-ンー]{1,14}?(?:郡.{1,8}?[町村]|市(?:.{1,7}?区)?|区|町|村))`,
  "u",
);
const blocks =
  /^(?:p|br|div|section|article|tr|th|td|li|dt|dd|h[1-6]|address|a)$/;
const skip = /^(?:head|script|style|nav|footer|noscript|svg|template|form)$/;

const heading = new RegExp(
  "^(" + prefectures.join("|") + ")(?:内|地方|の販売店一覧)?$",
);
const zip = /^〒?\s*\d{3}[-ー ]?\d{4}\s*/;
const phone = /^(?:tel|fax|電話|[:：]|\d{2,5}[-ー( ]\d{1,5}[-ー) ]\d{3,4})/i;
const product =
  /^(?:風の森|水端|S風の森|橘花ジン|久保田|越州|久保田・越州|越州・久保田|上川大雪|十勝)$/;

export function dealerDocument(html: string) {
  const lines: string[] = [];
  const references: string[] = [];
  const rowIds: number[] = [];
  const labels = new Map<number, string[]>();
  let row = 0;
  let buffer = "",
    hidden = 0;
  function flush() {
    const line = buffer.normalize("NFKC").replace(/\s+/g, " ").trim();
    if (line) {
      lines.push(line);
      rowIds.push(row);
      if (product.test(line)) {
        const list = labels.get(row) ?? [];
        list.push(...line.split("・"));
        labels.set(row, list);
      }
    }
    buffer = "";
  }
  const parser = new Parser({
    onopentag(tag, attrs) {
      if (skip.test(tag)) hidden++;
      if (!hidden) {
        const target =
          tag === "img"
            ? attrs["data-src"] || attrs.src
            : tag === "a"
              ? attrs.href
              : "";
        if (
          target &&
          !/^(?:data:|javascript:|#)/i.test(target) &&
          target.length <= 1500
        )
          references.push(target);
      }
      if (!hidden && blocks.test(tag)) flush();
      if (
        !hidden &&
        (tag === "tr" || (tag === "li" && attrs.class === "store"))
      )
        row++;
    },
    ontext(value) {
      if (!hidden) buffer += value;
    },
    onclosetag(tag) {
      if (skip.test(tag)) hidden--;
      if (!hidden && blocks.test(tag)) flush();
    },
  });
  parser.end(html);
  flush();
  return {
    lines,
    rowIds,
    labels,
    content: [...lines, ...references].join("\n").replace(/\0/g, ""),
  };
}

export function dealerEntries(
  input: string | ReturnType<typeof dealerDocument>,
  brand?: string,
): Entry[] {
  const { lines, rowIds, labels } =
    typeof input === "string" ? dealerDocument(input) : input;
  const entries: Entry[] = [];
  let pref = "";
  for (const [i, original] of lines.entries()) {
    let line = original.replace(zip, "");
    const region = heading.exec(line);
    if (region) {
      pref = region[1];
      continue;
    }
    if (/^(札幌市内|道央|道南|道北|道東)$/.test(line)) {
      pref = "北海道";
      continue;
    }
    if (
      /^(東北|関東|関西|中国|四国|九州|中部|近畿|北陸)/.test(line) &&
      line.length <= 8
    ) {
      pref = "";
      continue;
    }
    if (line.length > 250) continue;
    let match = address.exec(line.replace(/\s/g, ""));
    if (
      !match &&
      pref &&
      (/^[一-龠々ヶケヵぁ-んァ-ンー]{1,15}[市区郡町村].*[0-9]/.test(line) ||
        /^.+\(.+[市区町村]\)$/.test(line))
    ) {
      line = line.includes("(")
        ? line.replace(/\((.+)\)$/, " " + pref + "$1")
        : pref + line;
      match = address.exec(line.replace(/\s/g, ""));
    }
    if (!match) continue;
    const products = labels.get(rowIds[i]);
    if (
      rowIds[i] &&
      brand &&
      products &&
      !products.includes(brand) &&
      !(brand === "十勝" && products.includes("上川大雪"))
    )
      continue;
    const start = line.indexOf(match[1]);
    if (start < 0) continue;
    let name = line.slice(0, start);
    for (let j = i; j >= Math.max(0, i - 7); j--) {
      if (rowIds[j] !== rowIds[i]) {
        name = "";
        break;
      }
      const candidate = j === i ? name : lines[j];
      if (phone.test(candidate)) {
        name = "";
        continue;
      }
      name = candidate
        .replace(
          /(?:住所|所在地|〒)?\s*[:：]?\s*(?:\d{3}[-ー ]?\d{4})?\s*$/u,
          "",
        )
        .trim();
      if (
        name &&
        !heading.test(name) &&
        !product.test(name) &&
        !/^(住所|所在地|店舗名|電話番号|地図|MAP|公式サイト|HP|TEL|URL|詳しくはこちら)$/i.test(
          name,
        )
      )
        break;
      name = "";
    }
    if (
      !name ||
      name.length > 75 ||
      address.test(name) ||
      /https?:|〒|\d{2,4}-\d|[。!?]|^TEL|^[\d\- ().]+$/i.test(name)
    )
      continue;
    const location = line
      .slice(start)
      .split(/(?:TEL|電話|FAX|https?:|〒|\d{2,4}-\d{2,4}-\d{4})/i)[0]
      .trim()
      .slice(0, 100);
    entries.push({ name, location });
  }
  return entries;
}

function normalize(s: string) {
  return s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s/g, "")
    .replace(
      /\([株有資同名合]\)|株式会社|有限会社|合名会社|合資会社|合同会社|[・,、.‐-]/g,
      "",
    )
    .replace(/澤/g, "沢")
    .replace(/髙/g, "高")
    .replace(/國/g, "国")
    .replace(/[齋斎齊]/g, "斉")
    .replace(/廣/g, "広")
    .replace(/濱/g, "浜")
    .replace(/藏/g, "蔵")
    .replace(/櫻/g, "桜")
    .replace(/[邊邉]/g, "辺")
    .replace(/[ヶケヵ]/g, "ケ")
    .replace(/﨑/g, "崎")
    .replace(/舖/g, "舗");
}

export function matchDealers(entries: Entry[], shops: Shop[]) {
  const dictionary = new Map<string, Shop[]>();
  for (const shop of shops) {
    const key = normalize(shop.name);
    if (!dictionary.has(key)) dictionary.set(key, []);
    dictionary.get(key)!.push(shop);
  }
  const seen = new Set<string>();
  return entries.flatMap(({ name, location }) => {
    const n = normalize(name),
      place = normalize(location);
    const matches = dictionary
      .get(n)
      ?.filter(
        (s) => s.city && place.startsWith(normalize(s.prefecture + s.city)),
      );
    const shop_id = matches?.length === 1 ? matches[0].id : null;
    const key = shop_id ?? n + "|" + place;
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ key, shop_id, name, location }];
  });
}

export function dealerUrl(input: string) {
  const url = new URL(input);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    !/^([a-z0-9-]+\.)+[a-z]{2,63}$/.test(url.hostname) ||
    /\.(?:local|localhost|internal|invalid|test|lan|home|arpa)$/.test(
      url.hostname,
    )
  )
    throw new Error("公開サイトのHTTPS URLを指定してください");
  url.hash = "";
  return url;
}
