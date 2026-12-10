import { test } from "node:test";
import assert from "node:assert/strict";
import {
  legacyMasterEditHref,
  masterDetailHref,
  masterEditHref,
  masterRegistrationHref,
  masterReturnPath,
} from "../src/lib/master-navigation";

const brandId = "12958fa6-062a-4b2e-9962-49e859a69b7c";
const breweryId = "b227e9b6-6536-4a88-9a3a-80c186d2b8b4";

test("old edit URLs request the modal without losing the return context", () => {
  const search = new URLSearchParams({ return_to: "/history?actor=non_admin" });
  const href = masterEditHref("shop", brandId, search);
  const url = new URL(href, "https://example.test");
  assert.equal(url.pathname, `/shops/${brandId}`);
  assert.equal(url.searchParams.get("edit"), "1");
  assert.equal(url.searchParams.get("return_to"), "/history?actor=non_admin");
  assert.equal(search.has("edit"), false);
  assert.equal(legacyMasterEditHref(`/edit/shop/${brandId}/`, search), href);
  assert.equal(legacyMasterEditHref("/edit/shop/new", search), undefined);
});

test("master links preserve the originating detail and its return context", () => {
  const brand = `/brands/${brandId}?return_to=%2Fbrands`;
  const brewery = masterDetailHref("brewery", breweryId, brand);
  const breweryReturn = new URL(
    brewery,
    "https://example.test",
  ).searchParams.get("return_to");
  assert.equal(masterReturnPath(breweryReturn), brand);
  const linkedBrand = masterDetailHref("brand", brandId, brewery);
  assert.equal(
    masterReturnPath(
      new URL(linkedBrand, "https://example.test").searchParams.get(
        "return_to",
      ),
    ),
    brewery,
  );
});

test("master return paths retain list searches and shop posting context", () => {
  for (const path of [
    "/brands",
    "/breweries?prefectures=%E6%96%B0%E6%BD%9F%E7%9C%8C&page=2",
    "/shops?q=%E9%85%92%E5%B1%8B&page=3",
    "/edit",
    "/edit?type=brand&q=%E5%B8%82",
    `/brands/${brandId}?shop_id=${breweryId}`,
  ]) {
    assert.equal(masterReturnPath(path), path);
  }
});

test("registration links retain the map and directory origins and reject external URLs", () => {
  for (const from of [
    "/",
    "/?region_prefecture=%E7%A5%9E%E5%A5%88%E5%B7%9D%E7%9C%8C",
    "/shops?q=%E9%85%92%E5%B1%8B&page=3",
  ]) {
    const href = masterRegistrationHref("shop", from);
    const url = new URL(href, "https://example.test");
    assert.equal(url.pathname, "/edit/shop/new");
    assert.equal(url.searchParams.get("return_to"), from);
  }
  assert.equal(
    masterRegistrationHref("shop", "//example.com"),
    "/edit/shop/new",
  );
});

test("a shop brand link returns to the original public shop page", () => {
  const shopId = "bca49123-5243-414c-aa93-86a9773894a8";
  const shop = `/shops/${shopId}`;
  const href = masterDetailHref("brand", brandId, shop);
  assert.equal(
    new URL(href, "https://example.test").pathname,
    `/brands/${brandId}`,
  );
  assert.equal(
    masterReturnPath(
      new URL(href, "https://example.test").searchParams.get("return_to"),
    ),
    shop,
  );
  assert.equal(masterReturnPath(`${shop}?tab=brands`), `${shop}?tab=brands`);
});

test("a brand information link returns to shop brand editing", () => {
  const post = `/post?shop_id=${breweryId}`;
  const href = masterDetailHref("brand", brandId, post);
  assert.equal(
    masterReturnPath(
      new URL(href, "https://example.test").searchParams.get("return_to"),
    ),
    post,
  );
});

test("master return paths reject external, malformed and unrelated destinations", () => {
  for (const path of [
    undefined,
    null,
    "",
    "https://evil.test/edit",
    "//evil.test/edit",
    "/\\evil.test/edit",
    "/edit\n?type=brand",
    "/shops/unknown",
    "/post",
    "/post?shop_id=invalid",
    "/post?shop_id=https://evil.test",
    "/edit/brand/invalid",
    "/edit/brewery/new",
    "/brands/invalid",
    "/breweries/new",
    "/edit/../brands",
  ]) {
    assert.equal(masterReturnPath(path), undefined);
  }
});
