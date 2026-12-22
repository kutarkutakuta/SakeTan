import assert from "node:assert/strict";
import test from "node:test";
import {
  pickShopLabelIds,
  shopMarkerLevel,
  shopMarkerStatus,
  shopMarkerTitle,
  shopMarkerZIndex,
} from "@/lib/shop-marker";

test("shop marker status distinguishes loading, registered, and unregistered shops", () => {
  assert.equal(shopMarkerStatus(undefined), "loading");
  assert.equal(shopMarkerStatus(0), "unregistered");
  assert.equal(shopMarkerStatus(3), "registered");
});

test("shop marker level divides registered brand totals into five ranges", () => {
  assert.equal(shopMarkerLevel(undefined), undefined);
  assert.equal(shopMarkerLevel(0), undefined);
  assert.equal(shopMarkerLevel(1), 1);
  assert.equal(shopMarkerLevel(19), 1);
  assert.equal(shopMarkerLevel(20), 2);
  assert.equal(shopMarkerLevel(49), 2);
  assert.equal(shopMarkerLevel(50), 3);
  assert.equal(shopMarkerLevel(99), 3);
  assert.equal(shopMarkerLevel(100), 4);
  assert.equal(shopMarkerLevel(199), 4);
  assert.equal(shopMarkerLevel(200), 5);
});

test("shop marker title explains its brand registration status", () => {
  assert.equal(
    shopMarkerTitle("確認中酒店", undefined),
    "確認中酒店、取扱銘柄を確認中",
  );
  assert.equal(
    shopMarkerTitle("未登録酒店", 0),
    "未登録酒店、取扱銘柄は未登録",
  );
  assert.equal(shopMarkerTitle("登録酒店", 12), "登録酒店、取扱銘柄12件");
});

test("wide map labels prioritize larger shops and skip overlapping or offscreen shops", () => {
  const shops = [
    { id: "nearby", position: { x: 25, y: 50 } },
    { id: "farther", position: { x: 200, y: 50 } },
    { id: "largest", position: { x: 35, y: 50 } },
    { id: "offscreen", position: null },
  ];
  const labels = pickShopLabelIds(
    shops,
    7,
    { nearby: 71, farther: 11, largest: 205, offscreen: 250 },
    (shop) => shop.position,
  );
  assert.deepEqual([...labels], ["largest", "farther"]);
});

test("wide views show some labels and the limit grows as users zoom in", () => {
  const shops = Array.from({ length: 32 }, (_, index) => ({
    id: String(index),
    x: index * 150,
    y: 0,
  }));
  assert.equal(pickShopLabelIds(shops, 7, undefined, (shop) => shop).size, 8);
  assert.equal(pickShopLabelIds(shops, 11, undefined, (shop) => shop).size, 20);
  assert.equal(pickShopLabelIds(shops, 13, undefined, (shop) => shop).size, 28);
});

test("visited markers are layered ahead of unvisited markers within the same interaction level", () => {
  const rankCount = 12;
  const index = (
    visited: boolean,
    brandRank: number,
    interactionPriority = 0,
    hasLabel = false,
  ) =>
    shopMarkerZIndex({
      visited,
      brandRank,
      brandRankCount: rankCount,
      interactionPriority,
      hasLabel,
    });
  assert.ok(index(true, 0) > index(false, rankCount - 1, 0, true));
  assert.ok(index(false, 0, 1) > index(true, rankCount - 1, 0, true));
  assert.ok(index(true, 4, 0, true) > index(true, 4));
});
