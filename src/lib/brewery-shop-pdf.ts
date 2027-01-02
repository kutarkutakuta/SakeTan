import { PDFDocument, StandardFonts, rgb, type PDFPage } from "pdf-lib";
import { groupBrandShops, type BreweryPdfShop } from "./brand-shops";
import {
  createPrintText,
  loadPrintFont,
  printInk,
  printMuted,
  printQrCode,
  savePrintPdf,
} from "./print-pdf";
import { siteUrl } from "./seo";

const width = 595.28;
const height = 841.89;
const left = 44;
const right = width - left;
const cityX = left + 208;
const brandX = left + 322;
const lineHeight = 17;
const bodyEnd = 742;
const ruleColor = rgb(0.81, 0.79, 0.73);

export async function createBreweryShopPdf(
  brewery: { id: string; name: string },
  shops: BreweryPdfShop[],
  fontBytes: ArrayBuffer | Uint8Array,
) {
  const groups = groupBrandShops(shops);
  if (!groups.length) throw new Error("出力できる取扱店舗がありません");

  const pdf = await PDFDocument.create();
  pdf.setTitle(`${brewery.name} | 取扱店舗一覧`);
  const { glyphWidth, horizontal, measure } = await createPrintText(
    pdf,
    fontBytes,
  );
  const latin = await pdf.embedFont(StandardFonts.Helvetica);
  const target = new URL(
    `/breweries/${encodeURIComponent(brewery.id)}`,
    siteUrl,
  );
  const drawQr = printQrCode(target.href);

  function wrap(value: string, size: number, max: number) {
    const lines: string[] = [];
    let line = "";
    let used = 0;
    for (const char of value.replace(/\s+/gu, " ").trim()) {
      const advance = glyphWidth(char, size);
      if (line && used + advance > max) {
        lines.push(line.trimEnd());
        line = "";
        used = 0;
      }
      if (!line && char === " ") continue;
      line += char;
      used += advance;
    }
    if (line) lines.push(line);
    return lines;
  }

  function rule(page: PDFPage, y: number, thickness = 0.45) {
    page.drawLine({
      start: { x: left, y: height - y },
      end: { x: right, y: height - y },
      thickness,
      color: ruleColor,
    });
  }

  const titleSize = measure(brewery.name, 25) <= right - left ? 25 : 20;
  const title = wrap(brewery.name, titleSize, right - left);
  const tableTop = 99 + (title.length - 1) * (titleSize + 5);
  const count = `${shops.length.toLocaleString("ja-JP")}店`;
  let page: PDFPage | undefined;
  let y = 0;

  async function startPage() {
    const page = pdf.addPage([width, height]);
    page.drawRectangle({
      x: 0,
      y: 0,
      width,
      height,
      color: rgb(1, 0.996, 0.98),
    });
    for (const [i, line] of title.entries())
      await horizontal(page, line, left, 54 + i * (titleSize + 5), titleSize);
    await horizontal(page, "取扱店舗一覧", left, tableTop - 15, 14);
    await horizontal(
      page,
      count,
      right - measure(count, 12),
      tableTop - 15,
      12,
      printMuted,
    );
    rule(page, tableTop, 0.8);
    await horizontal(page, "店舗", left + 7, tableTop + 17, 11, printMuted);
    await horizontal(page, "市区町村", cityX, tableTop + 17, 11, printMuted);
    await horizontal(page, "取扱銘柄", brandX, tableTop + 17, 11, printMuted);
    y = tableTop + 25;
    return page;
  }

  async function prefectureHeading(page: PDFPage, prefecture: string) {
    page.drawRectangle({
      x: left,
      y: height - y - 23,
      width: right - left,
      height: 23,
      color: rgb(0.94, 0.928, 0.893),
    });
    await horizontal(page, prefecture, left + 7, y + 16, 12, printInk);
    y += 23;
  }

  for (const group of groups) {
    for (const [index, shop] of group.shops.entries()) {
      const names = wrap(shop.name, 13, cityX - left - 18);
      const cities = wrap(shop.city ?? "", 11, brandX - cityX - 12);
      const brands = wrap(shop.brandNames.join("、"), 12, right - brandX - 7);
      const lines = Math.max(names.length, cities.length, brands.length);
      const rowHeight = lines * lineHeight + 10;
      const newPage = !page || y + rowHeight + (index === 0 ? 23 : 0) > bodyEnd;
      if (newPage) page = await startPage();
      if (!page) throw new Error("PDFのページを作成できませんでした");
      const heading =
        index === 0 ? group.prefecture : `${group.prefecture}（続き）`;
      if (newPage || index === 0) await prefectureHeading(page, heading);
      for (let start = 0; start < lines;) {
        const limit = Math.min(
          lines,
          start + Math.floor((bodyEnd - y - 10) / lineHeight),
        );
        for (let line = start; line < limit; line++) {
          const top = y + 17 + (line - start) * lineHeight;
          const shopName =
            names[line] ?? (line === start && start > 0 ? names[0] : undefined);
          if (shopName) await horizontal(page, shopName, left + 7, top, 13);
          if (cities[line])
            await horizontal(page, cities[line], cityX, top, 11, printMuted);
          if (brands[line])
            await horizontal(page, brands[line], brandX, top, 12);
        }
        y += (limit - start) * lineHeight + 10;
        rule(page, y);
        start = limit;
        if (start < lines) {
          page = await startPage();
          await prefectureHeading(page, `${group.prefecture}（続き）`);
        }
      }
    }
  }

  const pages = pdf.getPages();
  for (const [index, printed] of pages.entries()) {
    rule(printed, 757);
    const qrSize = 52;
    const qrLeft = right - qrSize;
    drawQr(printed, qrLeft, 769, qrSize);
    const label = "さけのありか";
    const subtitle = "酒蔵ページ";
    await horizontal(printed, label, qrLeft - 8 - measure(label, 11), 793, 11);
    await horizontal(
      printed,
      subtitle,
      qrLeft - 8 - measure(subtitle, 9),
      808,
      9,
      printMuted,
    );
    if (pages.length > 1)
      printed.drawText(`${index + 1} / ${pages.length}`, {
        x: left,
        y: height - 802,
        size: 10,
        font: latin,
        color: printMuted,
      });
  }
  return pdf.save();
}

export async function downloadBreweryShopPdf(
  brewery: { id: string; name: string },
  shops: BreweryPdfShop[],
) {
  const bytes = await createBreweryShopPdf(
    brewery,
    shops,
    await loadPrintFont(),
  );
  savePrintPdf(`${brewery.name}-取扱店舗一覧`, bytes);
}
