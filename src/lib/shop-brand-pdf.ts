import fontkit from "@pdf-lib/fontkit";
import {
  degrees,
  PDFDocument,
  rgb,
  StandardFonts,
  type PDFPage,
} from "pdf-lib";
import qrcode from "qrcode-generator";
import { brandPrefecture, comparePrefectures } from "./brand-index";
import { isAvailableShopBrand, type PublicShopBrand } from "./public-detail";
import { siteUrl } from "./seo";
import { compareShopBrands } from "./shop-brand-order";

const width = 595.28;
const height = 841.89;
const left = 49;
const right = width - left;
const ink = rgb(0.14, 0.15, 0.12);
const grey = rgb(0.32, 0.33, 0.28);
const paper = rgb(1, 0.996, 0.98);
const ruleColor = rgb(0.67, 0.66, 0.61);
const glyphStep = 19.2;
const columnPitch = 32;
const columnsPerPanel = 14;
const columnHeight = 224;
const fontPath = "/fonts/YujiSyuku-v3.ttf.gz";

type Column = Array<{ name: string; offset: number }>;
type Region = { label: string; columns: Column[]; count: number };

export function shopPdfRegions(relations: readonly PublicShopBrand[]) {
  const brands = relations
    .filter(isAvailableShopBrand)
    .map(({ brands }) => brands)
    .sort((a, b) => compareShopBrands(a, b));
  const regions = new Map<string, Map<string, string[]>>();
  for (const brand of brands) {
    const prefecture = brandPrefecture(brand) || "その他";
    const brewery = brand.breweries?.id ?? brand.brewery_id ?? brand.id;
    const breweries = regions.get(prefecture) ?? new Map<string, string[]>();
    const names = breweries.get(brewery) ?? [];
    names.push(brand.name.replace(/\s+/gu, " ").trim());
    breweries.set(brewery, names);
    regions.set(prefecture, breweries);
  }
  return [...regions.entries()]
    .sort(([a], [b]) => comparePrefectures(a, b))
    .map(([prefecture, breweries]) => ({
      label: prefecture.replace(/[都府県]$/u, ""),
      breweries: [...breweries.values()],
    }));
}

function makeColumns(
  breweries: string[][],
  nameHeight: (name: string) => number,
) {
  const columns: Column[] = [];
  let column: Column = [];
  let used = 0;
  function wrapColumn() {
    columns.push(column);
    column = [];
    used = 0;
  }
  for (const names of breweries) {
    const labels = names.flatMap((name) => {
      if (nameHeight(name) <= columnHeight) return [name];
      const parts: string[] = [];
      let part = "";
      for (const glyph of name) {
        if (part && nameHeight(part + glyph) > columnHeight) {
          parts.push(part);
          part = "";
        }
        part += glyph;
      }
      if (part) parts.push(part);
      return parts;
    });
    const groupHeight =
      labels.reduce((sum, name) => sum + nameHeight(name), 0) +
      12 * (labels.length - 1);
    if (column.length && used + 21 + groupHeight > columnHeight) wrapColumn();
    for (const [i, name] of labels.entries()) {
      const labelHeight = nameHeight(name);
      const gap = column.length ? (i === 0 ? 21 : 12) : 0;
      if (column.length && used + gap + labelHeight > columnHeight)
        wrapColumn();
      const offset = used + (column.length ? gap : 0);
      column.push({ name, offset });
      used = offset + labelHeight;
    }
  }
  if (column.length) columns.push(column);
  return columns;
}

function paginate(regions: Region[]) {
  let panels = 1;
  let columns = 0;
  for (const region of regions) {
    if (columns + region.columns.length > columnsPerPanel) {
      panels++;
      columns = 0;
    }
    columns += region.columns.length;
  }
  if (panels % 2 && panels < regions.length) panels++;

  const average =
    regions.reduce((sum, region) => sum + region.count, 0) / panels;
  const scores = Array.from({ length: panels + 1 }, () =>
    Array<number>(regions.length + 1).fill(Infinity),
  );
  const cuts = scores.map((row) => row.slice());
  scores[0][regions.length] = 0;
  for (let remaining = 1; remaining <= panels; remaining++) {
    for (let start = regions.length - remaining; start >= 0; start--) {
      let used = 0;
      let count = 0;
      for (let end = start; end < regions.length; end++) {
        used += regions[end].columns.length;
        if (used > columnsPerPanel) break;
        count += regions[end].count;
        const score = (count - average) ** 2 + scores[remaining - 1][end + 1];
        if (score < scores[remaining][start]) {
          scores[remaining][start] = score;
          cuts[remaining][start] = end + 1;
        }
      }
    }
  }
  let start = 0;
  return Array.from({ length: panels }, (_, i) => {
    const end = cuts[panels - i][start];
    const panel = regions.slice(start, end);
    start = end;
    return panel;
  });
}

export async function createShopBrandPdf(
  shop: { id: string; name: string },
  relations: readonly PublicShopBrand[],
  fontBytes: ArrayBuffer | Uint8Array,
) {
  const source = shopPdfRegions(relations);
  if (!source.length) throw new Error("出力できる取扱銘柄がありません");
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${shop.name} | 取扱銘柄`);
  pdf.registerFontkit(fontkit);
  const brush = await pdf.embedFont(fontBytes, { subset: true });
  const latin = await pdf.embedFont(StandardFonts.Helvetica);
  const supported = new Set(brush.getCharacterSet());
  const replacement = new Map<
    string,
    Awaited<ReturnType<typeof pdf.embedPng>>
  >();
  const isLatin = (name: string) => /^[A-Za-z][\w.: /-]*$/u.test(name);

  function glyphWidth(glyph: string, size: number) {
    return supported.has(glyph.codePointAt(0)!)
      ? brush.widthOfTextAtSize(glyph, size)
      : size;
  }

  function measure(value: string, size: number) {
    return Array.from(value).reduce(
      (sum, glyph) => sum + glyphWidth(glyph, size),
      0,
    );
  }

  async function glyph(
    page: PDFPage,
    value: string,
    x: number,
    y: number,
    size: number,
    color = ink,
  ) {
    if (supported.has(value.codePointAt(0)!)) {
      page.drawText(value, { x, y: height - y, size, font: brush, color });
      return;
    }
    // Rare characters outside the embedded font use the browser's Japanese fallback.
    const key = `${color === ink}:${value}`;
    let image = replacement.get(key);
    if (!image) {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 120;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("銘柄の文字を描画できませんでした");
      context.fillStyle = color === ink ? "#23251f" : "#515448";
      context.font = '94px "Yu Mincho", "Hiragino Mincho ProN", serif';
      context.textAlign = "center";
      context.textBaseline = "alphabetic";
      context.fillText(value, 60, 94);
      image = await pdf.embedPng(canvas.toDataURL("image/png"));
      replacement.set(key, image);
    }
    page.drawImage(image, {
      x,
      y: height - y - size * 0.26,
      width: size,
      height: size,
    });
  }

  async function horizontal(
    page: PDFPage,
    value: string,
    x: number,
    y: number,
    size: number,
    color = ink,
  ) {
    for (const char of value) {
      await glyph(page, char, x, y, size, color);
      x += glyphWidth(char, size);
    }
  }

  async function vertical(
    page: PDFPage,
    value: string,
    x: number,
    y: number,
    size: number,
    step: number,
    color = ink,
  ) {
    if (isLatin(value)) {
      page.drawText(value, {
        x: x - 5,
        y: height - y - 2,
        font: latin,
        size: 15,
        color,
        rotate: degrees(-90),
      });
      return;
    }
    for (const char of value) {
      if (char === "・") {
        page.drawCircle({
          x,
          y: height - y - size * 0.5,
          size: size * 0.055,
          color,
        });
      } else if (
        "（）()ー".includes(char) &&
        supported.has(char.codePointAt(0)!)
      ) {
        page.drawText(char, {
          x: x - size * 0.32,
          y: height - y - size * 0.48 + glyphWidth(char, size) / 2,
          size,
          color,
          font: brush,
          rotate: degrees(-90),
        });
      } else {
        await glyph(
          page,
          char,
          x - glyphWidth(char, size) / 2,
          y + size * 0.84,
          size,
          color,
        );
      }
      y += step;
    }
  }

  const nameHeight = (name: string) =>
    isLatin(name)
      ? latin.widthOfTextAtSize(name, 15) + 4
      : Array.from(name).length * glyphStep;
  const regions = source.flatMap(({ label, breweries }) => {
    const columns = makeColumns(breweries, nameHeight);
    const sections: Region[] = [];
    for (let i = 0; i < columns.length; i += columnsPerPanel) {
      const part = columns.slice(i, i + columnsPerPanel);
      sections.push({
        label,
        columns: part,
        count: part.reduce((n, col) => n + col.length, 0),
      });
    }
    return sections;
  });
  const panels = paginate(regions);
  const totalPages = Math.ceil(panels.length / 2);
  const target = new URL(`/shops/${encodeURIComponent(shop.id)}`, siteUrl).href;
  const code = qrcode(0, "M");
  code.addData(target);
  code.make();

  function rule(page: PDFPage, y: number) {
    page.drawLine({
      start: { x: left, y: height - y },
      end: { x: right, y: height - y },
      thickness: 0.55,
      color: ruleColor,
    });
  }

  async function drawPanel(page: PDFPage, panel: Region[], y: number) {
    const columns = panel.reduce(
      (total, region) => total + region.columns.length,
      0,
    );
    const available = right - left - 36;
    const between =
      panel.length > 1
        ? (available - (columns - panel.length) * columnPitch) /
          (panel.length - 1)
        : 0;
    let x = right - 18;
    for (const region of panel) {
      const spread = (region.columns.length - 1) * columnPitch;
      await vertical(page, region.label, x - spread / 2, y, 11, 12.5, grey);
      for (const [index, column] of region.columns.entries()) {
        for (const { name, offset } of column)
          await vertical(
            page,
            name,
            x - index * columnPitch,
            y + 49 + offset,
            20,
            glyphStep,
          );
      }
      x -= spread + between;
    }
  }

  const title = shop.name.replace(/\s+/gu, " ").trim();
  const titleWidth = right - left - 66;
  let titleLines = [title];
  let titleSize = 27;
  for (const [size, maxLines] of [
    [27, 1],
    [23, 2],
    [19, 3],
    [16, 4],
    [13, 5],
  ]) {
    const lines: string[] = [];
    let line = "";
    for (const char of title) {
      if (line && measure(line + char, size) > titleWidth) {
        lines.push(line.trimEnd());
        line = "";
      }
      if (line || char !== " ") line += char;
    }
    if (line) lines.push(line);
    titleLines = lines;
    titleSize = size;
    if (lines.length <= maxLines) break;
  }
  const titleStep = titleSize + 3;
  const titleStart = 82 - ((titleLines.length - 1) * titleStep) / 2;

  for (let index = 0; index < totalPages; index++) {
    const page = pdf.addPage([width, height]);
    page.drawRectangle({ x: 0, y: 0, width, height, color: paper });
    for (const [i, line] of titleLines.entries())
      await horizontal(page, line, left, titleStart + i * titleStep, titleSize);
    await vertical(page, "取扱銘柄", right - 10, 45, 15, 17);
    rule(page, 122);
    await drawPanel(page, panels[index * 2], 140);
    if (panels[index * 2 + 1]) {
      rule(page, 451);
      await drawPanel(page, panels[index * 2 + 1], 474);
    }
    rule(page, 750);
    const count = code.getModuleCount();
    const square = 66;
    const qrLeft = right - square;
    const qrBottom = height - 825;
    const module = square / (count + 8);
    page.drawRectangle({
      x: qrLeft,
      y: qrBottom,
      width: square,
      height: square,
      color: rgb(1, 1, 1),
    });
    for (let row = 0; row < count; row++)
      for (let column = 0; column < count; column++)
        if (code.isDark(row, column))
          page.drawRectangle({
            x: qrLeft + (column + 4) * module,
            y: qrBottom + (count + 3 - row) * module,
            width: module + 0.015,
            height: module + 0.015,
            color: ink,
          });
    const siteName = "さけのありか";
    const shopLink = "店舗ページ";
    await horizontal(
      page,
      siteName,
      qrLeft - 9 - measure(siteName, 11),
      787,
      11,
    );
    await horizontal(
      page,
      shopLink,
      qrLeft - 9 - measure(shopLink, 9),
      803,
      9,
      grey,
    );
    if (totalPages > 1)
      page.drawText(`${index + 1} / ${totalPages}`, {
        x: left,
        y: height - 797,
        size: 9,
        font: latin,
        color: grey,
      });
  }
  return pdf.save();
}

export async function downloadShopBrandPdf(
  shop: { id: string; name: string },
  relations: readonly PublicShopBrand[],
) {
  const response = await fetch(fontPath);
  if (!response.ok || !response.body)
    throw new Error("PDF用の書体を読み込めませんでした");
  const font = await new Response(
    response.body.pipeThrough(new DecompressionStream("gzip")),
  ).arrayBuffer();
  const bytes = await createShopBrandPdf(shop, relations, font);
  const url = URL.createObjectURL(
    new Blob([new Uint8Array(bytes)], { type: "application/pdf" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `${shop.name.replace(/[<>:"/\\|?*\u0000-\u001f]/gu, "_")}-取扱銘柄.pdf`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
