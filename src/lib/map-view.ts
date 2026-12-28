import type { Bounds, Shop } from "@/lib/types";
import type { VisitFilter } from "@/lib/shop-visits";
import type { MouseEvent } from "react";

export type MapView = {
  center: [number, number];
  zoom: number;
};

export type MapRegion = { prefecture: string; city?: string };
export const mapNavigationEvent = "saketan:map-navigation";
let mapInitialized = false;
let browserNavigationStarted = false;

export function markMapInitialized() {
  mapInitialized = true;
}

export function hasRetainedMap() {
  return mapInitialized;
}

export function browserMapLocation() {
  if (!browserNavigationStarted) return null;
  const { pathname, search } = window.location;
  return window.history.state?.saketanMapPath === pathname
    ? { pathname, search }
    : null;
}

export function navigateMapPage(href: string, replace = false) {
  // Next's native history integration updates the URL without requesting an
  // RSC response. The layout renders these pages with browser-side loaders.
  const url = new URL(href, window.location.href);
  browserNavigationStarted = true;
  if (replace)
    window.history.replaceState({ saketanMapPath: url.pathname }, "", url);
  else window.history.pushState({ saketanMapPath: url.pathname }, "", url);
  window.dispatchEvent(new Event(mapNavigationEvent));
  window.scrollTo(0, 0);
}

// These routes have static RSC payloads in the Cloudflare asset build.
const staticAppPages = new Set([
  "/account",
  "/my-ledger",
  "/admin",
  "/announcements",
  "/brands",
  "/breweries",
  "/shun",
  "/visits",
  "/shops",
  "/help",
  "/history",
  "/login",
  "/post",
  "/privacy",
]);

export function navigateWithRetainedMap(
  href: string,
  push: (href: string) => void,
) {
  if (!hasRetainedMap()) return false;
  const url = new URL(href, window.location.href);
  if (url.origin !== window.location.origin) return false;
  if (
    url.pathname === "/" ||
    /^\/(shops|brands|breweries)\/[0-9a-f-]{36}\/?$/i.test(url.pathname) ||
    /^\/edit\/(shop|brand|brewery)\/new\/?$/.test(url.pathname)
  )
    navigateMapPage(url.href);
  else if (staticAppPages.has(url.pathname))
    push(url.pathname + url.search + url.hash);
  else return false;
  return true;
}

export function followMapShopLink(
  event: MouseEvent<HTMLAnchorElement>,
  beforeNavigate?: () => void,
) {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  )
    return;
  event.preventDefault();
  beforeNavigate?.();
  navigateMapPage(event.currentTarget.href);
}

export function setMapRegionParams(
  params: URLSearchParams,
  region?: MapRegion,
) {
  if (region) params.set("region_prefecture", region.prefecture);
  else params.delete("region_prefecture");
  if (region?.city) params.set("region_city", region.city);
  else params.delete("region_city");
}

export function brandPrefectureMapPath(brandId: string, prefecture: string) {
  return `/?${new URLSearchParams({ brand_id: brandId, map_prefecture: prefecture })}`;
}

export function mapViewForShops(
  shops: readonly Pick<Shop, "latitude" | "longitude">[],
): MapView | undefined {
  let north = -90;
  let south = 90;
  let east = -180;
  let west = 180;
  for (const { latitude, longitude } of shops) {
    if (latitude == null || longitude == null) continue;
    north = Math.max(north, latitude);
    south = Math.min(south, latitude);
    east = Math.max(east, longitude);
    west = Math.min(west, longitude);
  }
  if (north < south) return undefined;

  // Work in Web Mercator so the frame covers the same pins at higher latitudes.
  const project = (latitude: number) =>
    Math.asinh(Math.tan((latitude * Math.PI) / 180));
  const top = project(north);
  const bottom = project(south);
  const centerLatitude =
    (Math.atan(Math.sinh((top + bottom) / 2)) * 180) / Math.PI;
  const tileSize = 256;
  const horizontal = (east - west) / 360;
  const vertical = (top - bottom) / (2 * Math.PI);
  // Leave room for map controls and the collapsed results panel on mobile.
  const scale = Math.min(
    240 / (tileSize * horizontal),
    200 / (tileSize * vertical),
  );
  return {
    center: [centerLatitude, (east + west) / 2],
    zoom: Math.min(13, Math.max(0, Math.floor(Math.log2(scale)))),
  };
}

export function mapAreaSearchKey(area: Bounds, brandId?: string) {
  const { south, north, west, east } = area;
  // Ignore coordinate noise from idle events without altering the API bounds.
  return [brandId ?? "", south, north, west, east]
    .map((value) => (typeof value === "number" ? value.toFixed(5) : value))
    .join(":");
}

export type InitialMapTarget = {
  center: [number, number] | undefined;
  initialZoom: number | undefined;
  preserveZoom: boolean;
};

const lastMapViewKey = "saketan:last-map-view";

type MapSearchParams = {
  map_lat?: string;
  map_lng?: string;
  map_zoom?: string;
};

export function resolveInitialMapTarget(
  rememberedView: MapView | undefined,
  shopPosition: [number, number] | undefined,
): InitialMapTarget {
  if (shopPosition)
    return {
      center: shopPosition,
      initialZoom: undefined,
      preserveZoom: false,
    };
  return {
    center: rememberedView?.center,
    initialZoom: rememberedView?.zoom,
    preserveZoom: Boolean(rememberedView),
  };
}

export function parseMapView(params: MapSearchParams): MapView | undefined {
  const latitude = Number(params.map_lat);
  const longitude = Number(params.map_lng);
  const zoom = Number(params.map_zoom);

  if (
    !params.map_lat ||
    !params.map_lng ||
    !params.map_zoom ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    !Number.isFinite(zoom) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180 ||
    zoom < 0 ||
    zoom > 25
  )
    return undefined;

  return { center: [latitude, longitude], zoom };
}

export function readSessionMapView(): MapView | undefined {
  try {
    const saved = window.sessionStorage.getItem(lastMapViewKey);
    return saved
      ? parseMapView(Object.fromEntries(new URLSearchParams(saved)))
      : undefined;
  } catch {
    return undefined;
  }
}

export function saveSessionMapView(view: MapView) {
  try {
    const params = new URLSearchParams({
      map_lat: formatCoordinate(view.center[0]),
      map_lng: formatCoordinate(view.center[1]),
      map_zoom: formatZoom(view.zoom),
    });
    window.sessionStorage.setItem(lastMapViewKey, params.toString());
  } catch {
    // The map still works when browser storage is unavailable.
  }
}

export type InterestFilter = "shop" | "brand";
export function mapReturnPath({
  brandId,
  shopId,
  region,
  visitFilter,
  interest,
}: {
  brandId?: string;
  shopId?: string;
  region?: MapRegion;
  visitFilter?: VisitFilter;
  interest?: InterestFilter;
}) {
  const params = new URLSearchParams();
  if (shopId) params.set("shop_id", shopId);
  if (brandId) params.set("brand_id", brandId);
  if (interest) params.set("interest", interest);
  if (visitFilter && visitFilter !== "all")
    params.set("visit_filter", visitFilter);
  setMapRegionParams(params, region);
  return params.size ? `/?${params.toString()}` : "/";
}

export function mapAwareShopPath(shopId: string, returnPath: string) {
  const params = new URLSearchParams({ return_to: returnPath });
  return `/shops/${encodeURIComponent(shopId)}?${params.toString()}`;
}

export function safeMapReturnPath(value: string | undefined, shopId: string) {
  const fallback = mapReturnPath({ shopId });
  if (!value || !value.startsWith("/") || value.startsWith("//"))
    return fallback;

  const url = new URL(value, "https://saketan.local");
  if (url.origin !== "https://saketan.local" || url.pathname !== "/")
    return fallback;

  return `${url.pathname}${url.search}`;
}

function formatCoordinate(value: number) {
  return value.toFixed(6).replace(/\.?0+$/, "");
}

function formatZoom(value: number) {
  return value.toFixed(2).replace(/\.?0+$/, "");
}
