import assert from "node:assert/strict";
import test from "node:test";
import { createElement, Fragment, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { load } from "cheerio";
import { MasterForm } from "../src/components/master-form";
import { BreweryCreateFields } from "../src/components/brewery-create-fields";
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
function renderInApp(element: ReactNode) {
  const noop = () => undefined;
  return renderToStaticMarkup(
    createElement(
      AppRouterContext.Provider,
      {
        value: {
          back: noop,
          forward: noop,
          refresh: noop,
          push: noop,
          replace: noop,
          prefetch: noop,
          bfcacheId: "test",
        },
      },
      element,
    ),
  );
}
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
    renderInApp(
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

test("brand and brewery forms require kana only on creation", () => {
  for (const type of ["brand", "brewery"] as const) {
    for (const entityId of [null, id]) {
      const $ = load(
        renderInApp(
          createElement(ToastProvider, {
            children: createElement(MasterForm, {
              type,
              id: entityId,
              admin: true,
              initialBrewery: null,
              initial: {},
            }),
          }),
        ),
      );
      const kana = $("input[name=name_kana]");
      assert.equal(kana.length, 1);
      assert.equal(kana.is("[required]"), !entityId);
      assert.equal(
        kana.closest("label").find("span").text(),
        entityId ? "任意" : "必須",
      );
    }
  }
});

test("brewery editing offers Other in both versions of the prefecture field", () => {
  for (const compact of [false, true]) {
    const $ = load(
      renderInApp(
        createElement(ToastProvider, {
          children: createElement(MasterForm, {
            type: "brewery",
            id,
            admin: true,
            compact,
            initialBrewery: null,
            initial: brewery,
          }),
        }),
      ),
    );
    const field = compact
      ? $('select[name="prefecture"] option[value="その他"]')
      : $('input[type="radio"][name="prefecture"][value="その他"]');
    assert.equal(field.length, 1);
    assert.equal(field.is(":disabled"), false);
  }
});

test("inline brewery registration waits for kana even when the name is filled", () => {
  const $ = load(
    renderInApp(
      createElement(ToastProvider, {
        children: createElement(BreweryCreateFields, {
          initialName: "試験酒造",
          onCreated: () => undefined,
          onCancel: () => undefined,
        }),
      }),
    ),
  );
  assert.equal($("label:contains('かな') input[required]").length, 1);
  assert.equal(
    $("button:contains('酒蔵を登録して選択')").is(":disabled"),
    true,
  );
});

test("existing shop editing defers the map and preserves submitted coordinates", () => {
  const $ = load(
    renderInApp(
      createElement(ToastProvider, {
        children: createElement(MasterForm, {
          type: "shop",
          id,
          admin: true,
          initialBrewery: null,
          initial: {
            name: "試験酒店",
            prefecture: "神奈川県",
            city: "横浜市",
            latitude: 35.447,
            longitude: 139.642,
            google_place_id: "test-place-id",
            is_active: true,
          },
        }),
      }),
    ),
  );
  assert.equal($(".location-picker-map").length, 0);
  assert.equal($(".location-picker button[type=button]").text(), "位置を変更");
  assert.equal($("input[name=latitude]").attr("value"), "35.447");
  assert.equal($("input[name=longitude]").attr("value"), "139.642");
  assert.equal($("input[name=google_place_id]").attr("value"), "test-place-id");
  assert.equal($("input[name=geocode_source]").attr("value"), "");
  assert.equal($("input[name=geocode_precision]").attr("value"), "");
});

test("new shop registration still opens the position picker initially", () => {
  const $ = load(
    renderInApp(
      createElement(ToastProvider, {
        children: createElement(MasterForm, {
          type: "shop",
          id: null,
          admin: true,
          initialBrewery: null,
          initial: {},
        }),
      }),
    ),
  );
  assert.equal($(".location-picker button[type=button]").length, 0);
  assert.match($(".location-picker-head").text(), /店舗を選ぶと/);
  assert.equal($("input[name=latitude]").attr("value"), "");
});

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
