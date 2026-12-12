import assert from "node:assert/strict";
import test from "node:test";
import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import { MasterForm } from "../src/components/master-form";
import { BrandReviewActions } from "../src/components/brand-review-actions";
import { ToastProvider } from "../src/components/toast-provider";
import type { Brewery } from "../src/lib/types";

const id = "10000000-0000-4000-8000-000000000001";
const brewery: Brewery = {
  id,
  name: "試験酒造",
  name_kana: "しけんしゅぞう",
  prefecture: "長野県",
};
function markup(
  status: "pending" | "approved",
  selectedBrewery: Brewery | null = brewery,
  admin = true,
  reviewMode: "merge" | "review" = "review",
) {
  const initial = {
    name: "申請の酒",
    name_kana: "しんせいのさけ",
    registration_status: status,
    is_active: true,
  };
  return load(
    renderToStaticMarkup(
      createElement(ToastProvider, {
        children: createElement(
          Fragment,
          null,
          createElement(BrandReviewActions, {
            brand: {
              id,
              ...initial,
              brewery_id: selectedBrewery?.id ?? null,
              created_at: "2026-10-12T00:00:00Z",
            },
            onReviewed: () => undefined,
            onSavingChange: () => undefined,
            showMerge: reviewMode === "merge",
          }),
          createElement(MasterForm, {
            type: "brand",
            id,
            initial,
            initialBrewery: selectedBrewery,
            admin,
            kanaOnly: !admin,
          }),
        ),
      }),
    ),
  );
}

test("pending brand editing saves separately from the review actions", () => {
  const $ = markup("pending");
  const approval = $(".brand-review-actions button").filter(
    (_, button) => $(button).text() === "承認する",
  );
  assert.equal(approval.length, 1);
  assert.equal(approval.attr("disabled"), undefined);
  assert.equal($("form button[type=submit]").text(), "変更を保存");
  assert.doesNotMatch($("form").text(), /承認/);
  assert.equal($("input[name=is_active]").length, 0);
  assert.equal($(".fixed-shop").length, 1);
  assert.match($.text(), /却下/);
  assert.equal($('input[aria-label="統合先の銘柄・酒蔵を検索"]').length, 0);
  const merge = markup("pending", brewery, true, "merge");
  assert.equal(merge('input[aria-label="統合先の銘柄・酒蔵を検索"]').length, 1);
  assert.doesNotMatch(merge.text(), /却下|承認する/);
});
test("approval requires a brewery while registered and ordinary-editor saves retain their behavior", () => {
  const pending = markup("pending", null);
  assert.equal(
    pending("button")
      .filter((_, button) => pending(button).text() === "承認する")
      .is(":disabled"),
    true,
  );
  assert.equal(pending("form button[type=submit]").is(":disabled"), false);
  assert.match(pending.text(), /酒蔵を新規登録/);
  const registered = markup("approved");
  assert.equal(registered("button[type=submit]").text(), "変更を保存");
  assert.equal(registered("input[name=is_active]").length, 1);
  const ordinary = markup("pending", brewery, false);
  assert.equal(ordinary("button[type=submit]").text(), "かなを保存");
  assert.doesNotMatch(ordinary("form").text(), /承認/);
});
