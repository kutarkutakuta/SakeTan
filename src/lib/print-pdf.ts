import fontkit from "@pdf-lib/fontkit";
import { rgb, type PDFDocument, type PDFPage } from "pdf-lib";
import qrcode from "qrcode-generator";

export const printInk = rgb(0.14, 0.15, 0.12);
export const printMuted = rgb(0.32, 0.33, 0.28);

export async function createPrintText(
  pdf: PDFDocument,
  fontBytes: ArrayBuffer | Uint8Array,
) {
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(fontBytes, { subset: true });
  const supported = new Set(font.getCharacterSet());
  const replacements = new Map<
    string,
    Awaited<ReturnType<typeof pdf.embedPng>>
  >();

  function glyphWidth(glyph: string, size: number) {
    return supported.has(glyph.codePointAt(0)!)
      ? font.widthOfTextAtSize(glyph, size)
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
    color = printInk,
  ) {
    if (supported.has(value.codePointAt(0)!)) {
      page.drawText(value, { x, y: page.getHeight() - y, size, font, color });
      return;
    }
    // Draw rare characters with the browser's Japanese fallback.
    const key = `${color === printInk}:${value}`;
    let image = replacements.get(key);
    if (!image) {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 120;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("PDFの文字を描画できませんでした");
      context.fillStyle = color === printInk ? "#23251f" : "#515448";
      context.font = '94px "Yu Mincho", "Hiragino Mincho ProN", serif';
      context.textAlign = "center";
      context.textBaseline = "alphabetic";
      context.fillText(value, 60, 94);
      image = await pdf.embedPng(canvas.toDataURL("image/png"));
      replacements.set(key, image);
    }
    page.drawImage(image, {
      x,
      y: page.getHeight() - y - size * 0.26,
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
    color = printInk,
  ) {
    for (const char of value) {
      await glyph(page, char, x, y, size, color);
      x += glyphWidth(char, size);
    }
  }

  return { font, supported, glyphWidth, glyph, measure, horizontal };
}

export function printQrCode(target: string) {
  const code = qrcode(0, "M");
  code.addData(target);
  code.make();
  const count = code.getModuleCount();

  return (page: PDFPage, x: number, top: number, size: number) => {
    const y = page.getHeight() - top - size;
    const module = size / (count + 8);
    page.drawRectangle({
      x,
      y,
      width: size,
      height: size,
      color: rgb(1, 1, 1),
    });
    for (let row = 0; row < count; row++)
      for (let column = 0; column < count; column++)
        if (code.isDark(row, column))
          page.drawRectangle({
            x: x + (column + 4) * module,
            y: y + (count + 3 - row) * module,
            width: module + 0.015,
            height: module + 0.015,
            color: printInk,
          });
  };
}

export async function loadPrintFont() {
  const response = await fetch("/fonts/YujiSyuku-v3.ttf.gz");
  if (!response.ok || !response.body)
    throw new Error("PDF用の書体を読み込めませんでした");
  return new Response(
    response.body.pipeThrough(new DecompressionStream("gzip")),
  ).arrayBuffer();
}

export function savePrintPdf(name: string, bytes: Uint8Array) {
  const url = URL.createObjectURL(
    new Blob([new Uint8Array(bytes)], { type: "application/pdf" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `${name.replace(/[<>:"/\\|?*\u0000-\u001f]/gu, "_")}.pdf`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
