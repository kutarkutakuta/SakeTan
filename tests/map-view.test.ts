import assert from "node:assert/strict";
import test from "node:test";
import {
  brandPrefectureMapPath,
  mapAreaSearchKey,
  mapAwareShopPath,
  mapReturnPath,
  mapViewForShops,
  parseMapView,
  readSessionMapView,
  resolveInitialMapTarget,
  safeMapReturnPath,
  saveSessionMapView,
} from "@/lib/map-view";

test("prefecture map links retain the selected brand and target prefecture", () => {
  const url = new URL(
    brandPrefectureMapPath("brand-1", "神奈川県"),
    "https://saketan.local",
  );
  assert.equal(url.pathname, "/");
  assert.equal(url.searchParams.get("brand_id"), "brand-1");
  assert.equal(url.searchParams.get("map_prefecture"), "神奈川県");
});

test("returning to the map after shop registration does not require a selected shop", () => {
  assert.equal(mapReturnPath({}), "/");
  const path = new URL(
    mapReturnPath({ brandId: "brand-1", region: { prefecture: "神奈川県" } }),
    "https://saketan.local",
  );
  assert.equal(path.searchParams.get("shop_id"), null);
  assert.equal(path.searchParams.get("brand_id"), "brand-1");
  assert.equal(path.searchParams.get("region_prefecture"), "神奈川県");
});

test("regional map framing zooms out for spread-out stores and ignores missing locations", () => {
  const yokohama = { latitude: 35.44, longitude: 139.64 };
  const odawara = { latitude: 35.26, longitude: 139.15 };
  const missing = { latitude: null, longitude: null };
  const local = mapViewForShops([yokohama, missing]);
  const regional = mapViewForShops([yokohama, odawara]);
  assert.equal(mapViewForShops([missing]), undefined);
  assert.ok(local && regional);
  assert.ok(Math.abs(local.center[0] - yokohama.latitude) < 0.001);
  assert.equal(local.center[1], yokohama.longitude);
  assert.ok(
    regional.center[0] > odawara.latitude &&
      regional.center[0] < yokohama.latitude,
  );
  assert.ok(
    regional.center[1] > odawara.longitude &&
      regional.center[1] < yokohama.longitude,
  );
  assert.ok(regional.zoom < local.zoom);
});

test("area search deduplicates map jitter without merging different areas or brands", () => {
  const area = { south: 35, north: 36, west: 139, east: 140 };
  assert.equal(
    mapAreaSearchKey(area, "brand-1"),
    mapAreaSearchKey({ ...area, north: 36.000001 }, "brand-1"),
  );
  assert.notEqual(
    mapAreaSearchKey(area, "brand-1"),
    mapAreaSearchKey({ ...area, north: 36.001 }, "brand-1"),
  );
  assert.notEqual(
    mapAreaSearchKey(area, "brand-1"),
    mapAreaSearchKey(area, "brand-2"),
  );
});

test("shop selection overrides the remembered map position and zoom", () => {
  const remembered = { center: [35, 139] as [number, number], zoom: 8 };
  const shopPosition = [34.6937, 135.5023] as [number, number];

  assert.deepEqual(resolveInitialMapTarget(remembered, shopPosition), {
    center: shopPosition,
    initialZoom: undefined,
    preserveZoom: false,
  });
  assert.deepEqual(resolveInitialMapTarget(remembered, undefined), {
    center: remembered.center,
    initialZoom: remembered.zoom,
    preserveZoom: true,
  });
});

test("shop return URL preserves selection without map coordinates", () => {
  const returnPath = mapReturnPath({
    brandId: "brand-1",
    shopId: "shop-1",
  });
  const shopPath = mapAwareShopPath("shop-1", returnPath);
  const encodedReturnPath = new URL(
    shopPath,
    "https://saketan.local",
  ).searchParams.get("return_to");

  assert.equal(encodedReturnPath, "/?shop_id=shop-1&brand_id=brand-1");
});

test("invalid map coordinates are ignored", () => {
  assert.equal(
    parseMapView({ map_lat: "91", map_lng: "139", map_zoom: "14" }),
    undefined,
  );
  assert.equal(
    parseMapView({ map_lat: "35", map_lng: "139", map_zoom: "zoom" }),
    undefined,
  );
});

test("last map position survives a page remount in the same session", () => {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const saved = new Map<string, string>();
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      sessionStorage: {
        getItem: (key: string) => saved.get(key) ?? null,
        setItem: (key: string, value: string) => saved.set(key, value),
      },
    },
  });
  try {
    saveSessionMapView({ center: [35.681236, 139.767125], zoom: 16.25 });
    assert.deepEqual(readSessionMapView(), {
      center: [35.681236, 139.767125],
      zoom: 16.25,
    });
    saved.set("saketan:last-map-view", "map_lat=91&map_lng=139&map_zoom=14");
    assert.equal(readSessionMapView(), undefined);
  } finally {
    if (previousWindow)
      Object.defineProperty(globalThis, "window", previousWindow);
    else Reflect.deleteProperty(globalThis, "window");
  }
});

test("shop return URLs cannot leave the map route", () => {
  assert.equal(
    safeMapReturnPath("https://example.com/", "shop-1"),
    "/?shop_id=shop-1",
  );
  assert.equal(safeMapReturnPath("/account", "shop-1"), "/?shop_id=shop-1");
  assert.equal(
    safeMapReturnPath("/?shop_id=shop-1&map_zoom=15", "shop-1"),
    "/?shop_id=shop-1&map_zoom=15",
  );
});
