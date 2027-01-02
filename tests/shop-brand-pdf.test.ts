import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { PDFDocument } from "pdf-lib";
import type { PublicShopBrand } from "../src/lib/public-detail";
import { createShopBrandPdf, shopPdfRegions } from "../src/lib/shop-brand-pdf";
import type { Brand } from "../src/lib/types";

function carrying(
  name: string,
  prefecture: string,
  breweryId: string,
  fields: Partial<Brand> = {},
): PublicShopBrand {
  return {
    status: "available",
    last_seen_at: null,
    updated_at: "",
    brands: {
      id: name,
      name,
      name_kana: null,
      brewery_id: null,
      breweries: {
        id: breweryId,
        name: breweryId,
        name_kana: null,
        prefecture,
      },
      is_active: true,
      ...fields,
    },
  };
}

test("PDF ranks breweries by their best brand within each prefecture and excludes inactive relations", () => {
  const brands = [
    carrying("雪", "新潟県", "一", { carrying_shop_count: 10 }),
    carrying("花", "新潟県", "二", { sakenowa_rank: 4 }),
    carrying("山", "北海道", "三"),
    carrying("川", "新潟県", "一", { sakenowa_rank: 3 }),
    { ...carrying("雨", "新潟県", "一"), status: "unavailable" as const },
    { ...carrying("風", "新潟県", "一"), is_active: false },
    carrying("月", "新潟県", "二", { is_active: false }),
  ];
  assert.deepEqual(shopPdfRegions(brands), [
    { label: "北海道", breweries: [["山"]] },
    { label: "新潟", breweries: [["川", "雪"], ["花"]] },
  ]);
});

test("PDF embeds the Japanese font and paginates a large catalog", async () => {
  const font = gunzipSync(
    await readFile(
      new URL("../public/fonts/YujiSyuku-v3.ttf.gz", import.meta.url),
    ),
  );
  const relations = Array.from({ length: 95 }, (_, i) =>
    carrying(`清酒${i}`, "新潟県", String(i)),
  );
  const bytes = await createShopBrandPdf(
    {
      id: "shop",
      name: "地酒とワインの専門店 高橋酒店 大和駅前ショッピングセンター店",
    },
    relations,
    font,
  );
  const document = await PDFDocument.load(bytes);
  assert.ok(document.getPageCount() > 1);
  assert.equal(document.getPage(0).getWidth().toFixed(2), "595.28");
});
