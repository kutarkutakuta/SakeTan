"use client";
import { useEffect, useRef, useState } from "react";
import { ToastOnMount } from "@/components/toast-provider";
import { googleMapId, loadGoogleMaps } from "@/lib/google-maps";
import type { Bounds, Shop } from "@/lib/types";
import { hasUsableCoordinates } from "@/lib/utils";
import {
  footprintSolePath,
  footprintToes,
  footprintTransforms,
} from "@/lib/footprint-icon";
import { markMapInitialized, type MapView } from "@/lib/map-view";
import {
  pickShopLabelIds,
  shopMarkerLevel,
  shopMarkerStatus,
  shopMarkerTitle,
  shopMarkerZIndex,
  type ShopMarkerStatus,
} from "@/lib/shop-marker";

type GoogleLibraries = Awaited<ReturnType<typeof loadGoogleMaps>>;
let retainedMap:
  | {
      instance: google.maps.Map;
      canvas: HTMLDivElement;
      libraries: GoogleLibraries;
    }
  | undefined;
type MarkerInstance = {
  id: string;
  marker: google.maps.marker.AdvancedMarkerElement;
  shopContent: HTMLDivElement;
  latitude: number;
  longitude: number;
  brandRank: number;
  brandRankCount: number;
};

const svgNamespace = "http://www.w3.org/2000/svg";
const showAllShopLabelsZoom = 14;

const shopMarkerLayers = [
  ["is-map-focused", 4],
  ["is-map-hovered", 3],
  ["is-selected", 2],
  ["is-highlighted", 1],
] as const;

function updateShopMarkerLayer({
  marker,
  shopContent,
  brandRank,
  brandRankCount,
}: MarkerInstance) {
  const layer = shopMarkerLayers.find(([state]) =>
    shopContent.classList.contains(state),
  );
  const zIndex = shopMarkerZIndex({
    interactionPriority: layer?.[1] ?? 0,
    brandRank,
    brandRankCount,
    visited: shopContent.classList.contains("is-visited"),
    hasLabel: shopContent.classList.contains("has-shop-label"),
  });
  if (marker.zIndex !== zIndex) marker.zIndex = zIndex;
}

function trackShopMarkerFocus(instance: MarkerInstance) {
  const { marker, shopContent: content } = instance;
  const setInteraction = (state: string, active: boolean) => {
    content.classList.toggle(state, active);
    updateShopMarkerLayer(instance);
  };

  content.addEventListener("pointerenter", (event) => {
    if (event.pointerType !== "touch") setInteraction("is-map-hovered", true);
  });
  content.addEventListener("pointerleave", (event) => {
    if (event.pointerType !== "touch") setInteraction("is-map-hovered", false);
  });

  for (const element of [marker, content]) {
    element.addEventListener("focusin", () =>
      setInteraction("is-map-focused", true),
    );
    element.addEventListener("focusout", (event) => {
      const next = event instanceof FocusEvent ? event.relatedTarget : null;
      if (
        next instanceof Node &&
        (marker.contains(next) || content.contains(next))
      )
        return;
      setInteraction("is-map-focused", false);
    });
  }
}

function updateShopMarker(
  content: HTMLDivElement,
  status: ShopMarkerStatus,
  brandTotal: number | undefined,
) {
  for (const value of ["loading", "registered", "unregistered"])
    content.classList.toggle(`shop-map-marker-${value}`, value === status);
  const level = shopMarkerLevel(brandTotal);
  for (let value = 1; value <= 5; value++)
    content.classList.toggle(`shop-map-marker-level-${value}`, value === level);
  const count = content.querySelector(".shop-map-marker-count");
  const countText = brandTotal?.toLocaleString("ja-JP") ?? "";
  if (count && count.textContent !== countText) count.textContent = countText;
}

function createVisitIcon(className: string, size: number) {
  const icon = document.createElementNS(svgNamespace, "svg");
  icon.setAttribute("class", className);
  icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("width", String(size));
  icon.setAttribute("height", String(size));
  icon.setAttribute("fill", "currentColor");
  icon.setAttribute("aria-hidden", "true");
  for (const transform of footprintTransforms) {
    const foot = document.createElementNS(svgNamespace, "g");
    if (transform) foot.setAttribute("transform", transform);
    const sole = document.createElementNS(svgNamespace, "path");
    sole.setAttribute("d", footprintSolePath);
    foot.append(sole);
    for (const [cx, cy, r] of footprintToes) {
      const toe = document.createElementNS(svgNamespace, "circle");
      toe.setAttribute("cx", String(cx));
      toe.setAttribute("cy", String(cy));
      toe.setAttribute("r", String(r));
      foot.append(toe);
    }
    icon.append(foot);
  }
  return icon;
}

function updateShopMarkerVisit(content: HTMLDivElement, visited: boolean) {
  if (content.classList.contains("is-visited") === visited) return;
  content.classList.toggle("is-visited", visited);
  if (!visited) {
    content.querySelector(".shop-map-marker-visit-pin")?.remove();
    content.querySelector(".shop-map-marker-visit-label")?.remove();
    return;
  }
  const badge = document.createElement("span");
  badge.className = "shop-map-marker-visit-pin";
  badge.setAttribute("aria-hidden", "true");
  badge.append(createVisitIcon("shop-map-visit-icon", 12));
  content.append(badge);
  content
    .querySelector(".shop-map-marker-label-wrap")
    ?.prepend(createVisitIcon("shop-map-marker-visit-label", 15));
}

function createShopInfoFlag() {
  const flag = document.createElement("span");
  flag.className = "shop-map-marker-info-flag";
  flag.setAttribute("role", "img");
  flag.setAttribute("aria-label", "銘柄情報求む");
  flag.title = "銘柄情報求む";

  const icon = document.createElementNS(svgNamespace, "svg");
  icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("width", "16");
  icon.setAttribute("height", "16");
  icon.setAttribute("aria-hidden", "true");
  icon.setAttribute("fill", "none");
  icon.setAttribute("stroke", "currentColor");
  icon.setAttribute("stroke-width", "2");
  icon.setAttribute("stroke-linecap", "round");
  icon.setAttribute("stroke-linejoin", "round");

  const flagShape = document.createElementNS(svgNamespace, "path");
  flagShape.setAttribute(
    "d",
    "M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z",
  );
  const pole = document.createElementNS(svgNamespace, "path");
  pole.setAttribute("d", "M4 22V15");
  icon.append(flagShape, pole);
  flag.append(icon);
  return flag;
}

function updateShopMarkerLabel(
  labelWrap: HTMLButtonElement,
  label: HTMLSpanElement,
  name: string,
  seekingBrandInfo: boolean,
) {
  if (label.textContent !== name) label.textContent = name;
  const flag = labelWrap.querySelector<HTMLElement>(
    ".shop-map-marker-info-flag",
  );
  if (seekingBrandInfo && !flag) labelWrap.append(createShopInfoFlag());
  if (!seekingBrandInfo) flag?.remove();
}

function createShopMarker(
  status: ShopMarkerStatus,
  brandTotal: number | undefined,
  name: string,
  seekingBrandInfo: boolean,
) {
  const content = document.createElement("div");
  content.className = "shop-map-marker";

  const pin = document.createElementNS(svgNamespace, "svg");
  pin.setAttribute("class", "shop-map-marker-pin");
  pin.setAttribute("viewBox", "0 0 26 34");
  pin.setAttribute("aria-hidden", "true");
  const silhouette = document.createElementNS(svgNamespace, "path");
  silhouette.setAttribute("class", "shop-map-marker-pin-outline");
  silhouette.setAttribute(
    "d",
    "M13 1.25a11.75 11.75 0 0 1 2.6 23.2L13.6 33h-1.2l-2-8.55A11.75 11.75 0 0 1 13 1.25Z",
  );

  const center = document.createElementNS(svgNamespace, "circle");
  center.setAttribute("cx", "13");
  center.setAttribute("cy", "13");
  center.setAttribute("r", "7.5");
  center.setAttribute("fill", "white");

  const storefront = document.createElementNS(svgNamespace, "path");
  storefront.setAttribute("class", "shop-map-marker-pin-storefront");
  storefront.setAttribute("fill-rule", "evenodd");
  storefront.setAttribute(
    "d",
    "M9 8h8l2 3.5v1.4a1.5 1.5 0 0 1-1 1.4V18h-4v-3h-2v3H8v-3.7a1.5 1.5 0 0 1-1-1.4v-1.4L9 8zM8.5 11.8h9v1h-9z",
  );
  pin.append(silhouette, center, storefront);

  const count = document.createElement("span");
  count.className = "shop-map-marker-count";
  count.setAttribute("aria-hidden", "true");

  const label = document.createElement("span");
  label.className = "shop-map-marker-label";
  label.textContent = name;
  const labelWrap = document.createElement("button");
  labelWrap.type = "button";
  labelWrap.className = "shop-map-marker-label-wrap";
  labelWrap.append(label, count);
  if (seekingBrandInfo) labelWrap.append(createShopInfoFlag());

  content.append(pin, labelWrap);
  updateShopMarker(content, status, brandTotal);
  return content;
}

export default function ShopMap({
  shops,
  brandTotals,
  visitedShopIds,
  selected,
  highlighted,
  onSelect,
  onBounds,
  onViewChange,
  center,
  initialZoom,
  targetZoom,
  preserveZoom = false,
  mobileSelectionOffsetY = 0,
  compact = false,
}: {
  shops: Shop[];
  brandTotals?: Record<string, number>;
  visitedShopIds?: ReadonlySet<string>;
  selected?: string | null;
  highlighted?: string | null;
  onSelect?: (id: string) => void;
  onBounds?: (bounds: Bounds) => void;
  onViewChange?: (view: MapView) => void;
  center?: [number, number];
  initialZoom?: number;
  targetZoom?: number;
  preserveZoom?: boolean;
  mobileSelectionOffsetY?: number;
  locate?: number;
  compact?: boolean;
}) {
  const element = useRef<HTMLDivElement>(null);
  const map = useRef<google.maps.Map | null>(null);
  const markerInstances = useRef<MarkerInstance[]>([]);
  const onBoundsRef = useRef(onBounds);
  const onSelectRef = useRef(onSelect);
  const onViewChangeRef = useRef(onViewChange);
  const centerRef = useRef(center);
  const initialZoomRef = useRef(initialZoom);
  const targetZoomRef = useRef(targetZoom);
  const selectedRef = useRef(selected);
  const compactRef = useRef(compact);
  const shopsRef = useRef(shops);
  const [libraries, setLibraries] = useState<GoogleLibraries | null>(null);
  const [error, setError] = useState("");
  const [viewport, setViewport] = useState<{
    zoom: number;
    bounds: google.maps.LatLngBounds;
  } | null>(null);
  const showAllShopLabels =
    (viewport?.zoom ?? initialZoom ?? 5) >= showAllShopLabelsZoom;
  onBoundsRef.current = onBounds;
  onSelectRef.current = onSelect;
  onViewChangeRef.current = onViewChange;
  centerRef.current = center;
  targetZoomRef.current = targetZoom;
  selectedRef.current = selected;
  compactRef.current = compact;
  shopsRef.current = shops;

  useEffect(() => {
    let cancelled = false;
    let idleListener: google.maps.MapsEventListener | undefined;
    let animationFrame: number | undefined;
    const host = element.current;
    void (
      retainedMap ? Promise.resolve(retainedMap.libraries) : loadGoogleMaps()
    )
      .then((loaded) => {
        if (cancelled || !host) return;
        const initialCenter = centerRef.current;
        const camera = {
          center: initialCenter
            ? { lat: initialCenter[0], lng: initialCenter[1] }
            : { lat: 36.3, lng: 138.4 },
          zoom:
            targetZoomRef.current ??
            initialZoomRef.current ??
            (initialCenter ? (compactRef.current ? 17 : 14) : 5),
        };
        const reused = Boolean(retainedMap);
        if (!retainedMap) {
          const canvas = document.createElement("div");
          canvas.className = "google-map-canvas";
          host.append(canvas);
          const instance = new loaded.maps.Map(canvas, {
            ...camera,
            mapId: googleMapId(),
            mapTypeControl: false,
            streetViewControl: false,
            fullscreenControl: false,
            clickableIcons: false,
            gestureHandling: "greedy",
          });
          retainedMap = { instance, canvas, libraries: loaded };
          markMapInitialized();
        } else {
          host.append(retainedMap.canvas);
        }
        const instance = retainedMap.instance;
        map.current = instance;
        setLibraries(loaded);
        const publishView = () => {
          if (cancelled || retainedMap?.canvas.parentElement !== host) return;
          const bounds = instance.getBounds();
          if (!bounds) return;
          const northEast = bounds.getNorthEast();
          const southWest = bounds.getSouthWest();
          onBoundsRef.current?.({
            south: southWest.lat(),
            north: northEast.lat(),
            west: southWest.lng(),
            east: northEast.lng(),
          });
          const center = instance.getCenter();
          const zoom = instance.getZoom();
          if (typeof zoom === "number") setViewport({ bounds, zoom });
          if (center && typeof zoom === "number")
            onViewChangeRef.current?.({
              center: [center.lat(), center.lng()],
              zoom,
            });
        };
        idleListener = instance.addListener("idle", publishView);
        if (reused) {
          // The existing Map owns its original canvas. Moving the canvas preserves
          // the initialized map even when the React page has changed.
          instance.moveCamera(camera);
          animationFrame = window.requestAnimationFrame(publishView);
        }
      })
      .catch((reason) => {
        if (!cancelled)
          setError(
            reason instanceof Error
              ? reason.message
              : "Google Mapsを読み込めませんでした",
          );
      });
    return () => {
      cancelled = true;
      if (animationFrame !== undefined)
        window.cancelAnimationFrame(animationFrame);
      idleListener?.remove();
      markerInstances.current.forEach(({ marker }) => (marker.map = null));
      markerInstances.current = [];
      map.current = null;
      if (retainedMap?.canvas.parentElement === host)
        retainedMap.canvas.remove();
    };
  }, []);

  useEffect(() => {
    let animationFrame: number | undefined;
    if (center && map.current) {
      const selectedShop = shopsRef.current.find(
        (shop) => shop.id === selectedRef.current,
      );
      const isSelectedShopCenter = Boolean(
        selectedShop &&
        hasUsableCoordinates(selectedShop) &&
        Math.abs(selectedShop.latitude - center[0]) < 0.000001 &&
        Math.abs(selectedShop.longitude - center[1]) < 0.000001,
      );
      map.current.moveCamera({
        center: { lat: center[0], lng: center[1] },
        ...(preserveZoom && isSelectedShopCenter
          ? {}
          : { zoom: targetZoom ?? (compact ? 17 : 14) }),
      });
      const shouldOffsetSelectedShop =
        mobileSelectionOffsetY > 0 &&
        isSelectedShopCenter &&
        window.matchMedia("(max-width: 800px)").matches;
      if (shouldOffsetSelectedShop) {
        animationFrame = window.requestAnimationFrame(() =>
          map.current?.panBy(0, mobileSelectionOffsetY),
        );
      }
    }
    return () => {
      if (animationFrame !== undefined)
        window.cancelAnimationFrame(animationFrame);
    };
  }, [center, compact, mobileSelectionOffsetY, preserveZoom, targetZoom]);

  useEffect(() => {
    if (!libraries || !map.current) return;
    const previous = new Map(
      markerInstances.current.map((instance) => [instance.id, instance]),
    );
    const next: MarkerInstance[] = [];
    for (const shop of shops.filter(hasUsableCoordinates)) {
      const brandTotal = brandTotals?.[shop.id];
      const visited = visitedShopIds?.has(shop.id) === true;
      const title =
        shopMarkerTitle(shop.name, brandTotal) +
        (visited ? "（訪問済み）" : "");
      const existing = previous.get(shop.id);
      if (existing) {
        previous.delete(shop.id);
        updateShopMarker(
          existing.shopContent,
          shopMarkerStatus(brandTotal),
          brandTotal,
        );
        updateShopMarkerVisit(existing.shopContent, visited);
        if (existing.marker.title !== title) existing.marker.title = title;
        const label = existing.shopContent.querySelector<HTMLSpanElement>(
          ".shop-map-marker-label",
        );
        const labelWrap = existing.shopContent.querySelector<HTMLButtonElement>(
          ".shop-map-marker-label-wrap",
        );
        if (labelWrap) labelWrap.setAttribute("aria-label", title);
        if (label && labelWrap)
          updateShopMarkerLabel(
            labelWrap,
            label,
            shop.name,
            shop.seeking_brand_info === true,
          );
        if (
          existing.latitude !== shop.latitude ||
          existing.longitude !== shop.longitude
        ) {
          existing.marker.position = {
            lat: shop.latitude,
            lng: shop.longitude,
          };
          existing.latitude = shop.latitude;
          existing.longitude = shop.longitude;
        }
        next.push(existing);
        continue;
      }
      const shopContent = createShopMarker(
        shopMarkerStatus(brandTotal),
        brandTotal,
        shop.name,
        shop.seeking_brand_info === true,
      );
      updateShopMarkerVisit(shopContent, visited);
      const selectMarker = () => onSelectRef.current?.(shop.id);
      const bubble = shopContent.querySelector<HTMLButtonElement>(
        ".shop-map-marker-label-wrap",
      );
      bubble?.setAttribute("aria-label", title);
      bubble?.addEventListener("pointerdown", (event) =>
        event.stopPropagation(),
      );
      bubble?.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") event.stopPropagation();
      });
      bubble?.addEventListener("click", (event) => {
        event.stopPropagation();
        selectMarker();
      });
      const marker = new libraries.marker.AdvancedMarkerElement({
        map: map.current,
        position: { lat: shop.latitude, lng: shop.longitude },
        title,
        content: shopContent,
        gmpClickable: Boolean(onSelectRef.current),
        zIndex: 1,
      });
      marker.addEventListener("gmp-click", selectMarker);
      const instance: MarkerInstance = {
        id: shop.id,
        marker,
        shopContent,
        latitude: shop.latitude,
        longitude: shop.longitude,
        brandRank: 0,
        brandRankCount: 1,
      };
      trackShopMarkerFocus(instance);
      next.push(instance);
    }
    previous.forEach(({ marker }) => (marker.map = null));
    const rankedTotals = [
      ...new Set(next.map(({ id }) => brandTotals?.[id] ?? 0)),
    ].sort((a, b) => a - b);
    const rankByTotal = new Map(
      rankedTotals.map((total, rank) => [total, rank]),
    );
    for (const instance of next) {
      instance.brandRank =
        rankByTotal.get(brandTotals?.[instance.id] ?? 0) ?? 0;
      instance.brandRankCount = rankedTotals.length;
      updateShopMarkerLayer(instance);
    }
    markerInstances.current = next;
  }, [brandTotals, libraries, shops, visitedShopIds]);

  useEffect(() => {
    const projection = map.current?.getProjection();
    const pixelScale = 2 ** (viewport?.zoom ?? 0);
    const labelIds =
      viewport && projection && !showAllShopLabels
        ? pickShopLabelIds(
            markerInstances.current,
            viewport.zoom,
            brandTotals,
            ({ latitude, longitude }) => {
              const position = { lat: latitude, lng: longitude };
              if (!viewport.bounds.contains(position)) return null;
              const point = projection.fromLatLngToPoint(position);
              return (
                point && { x: point.x * pixelScale, y: point.y * pixelScale }
              );
            },
          )
        : undefined;
    markerInstances.current.forEach((instance) => {
      const { id, marker, shopContent } = instance;
      const isSelected = id === selected;
      const isHighlighted = id === highlighted && !isSelected;
      const hasLabel = labelIds?.has(id) ?? false;
      // Match the center of the left-hand bubble tail in globals.css.
      const anchorLeft =
        showAllShopLabels || hasLabel || isSelected ? "-19px" : "-50%";
      if (marker.anchorLeft !== anchorLeft) marker.anchorLeft = anchorLeft;
      shopContent.classList.toggle("is-highlighted", isHighlighted);
      shopContent.classList.toggle("is-selected", isSelected);
      shopContent.classList.toggle("has-shop-label", hasLabel);
      updateShopMarkerLayer(instance);
    });
  }, [
    brandTotals,
    highlighted,
    libraries,
    selected,
    shops,
    showAllShopLabels,
    viewport,
  ]);

  if (error)
    return (
      <div className="map map-loading">
        <ToastOnMount message={error} tone="error" />
        地図を表示できません。
      </div>
    );
  return (
    <div
      ref={element}
      className={compact ? "map compact-map google-map" : "map google-map"}
      data-show-shop-labels={showAllShopLabels || undefined}
      aria-label="酒屋のGoogleマップ"
    />
  );
}
