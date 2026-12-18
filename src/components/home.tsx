"use client";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent as ReactFocusEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  ChevronDown,
  ChevronUp,
  GripHorizontal,
  Search,
  X,
  LocateFixed,
  Plus,
  Store,
} from "lucide-react";
import Map from "./map";
import {
  ShopCommentPopover,
  useShopCommentPopover,
} from "./home/shop-comment-popover";
import { ShopListCard } from "./home/shop-list-card";
import { ShopListResizeHandle } from "./home/shop-list-resize-handle";
import {
  ExplorePicker,
  ExplorePickerButtons,
  type ExplorePickerMode,
} from "./home/explore-picker";
import {
  ExploreSearchResults,
  type ExploreSearchResult,
} from "./home/explore-search-results";
import { ShopCommentDialog } from "./shop-comment-dialog";
import { useShopMetadata } from "./home/use-shop-metadata";
import { useToast } from "./toast-provider";
import { errorMessage, fetchJson } from "@/lib/client";
import { rememberCurrentPosition } from "@/lib/current-prefecture";
import { masterRegistrationHref } from "@/lib/master-navigation";
import {
  mapAreaSearchKey,
  mapAwareShopPath,
  mapReturnPath,
  mapViewForShops,
  resolveInitialMapTarget,
  saveSessionMapView,
  setMapRegionParams,
  type MapRegion,
  type MapView,
} from "@/lib/map-view";
import { mapBoundsCenter, visibleShopList } from "@/lib/shop-order";
import { mapShopCountLabel, mapShopLimit } from "@/lib/shop-api";
import type { Brand, Bounds, Shop } from "@/lib/types";

type MobileSheetSnap = "peek" | "half" | "full";
const shopsPerPage = 20;
const searchShopsPerPage = 10;
const areaSearchDelay = 300;

const emptySearchResults = (): ExploreSearchResult => ({
  brands: [],
  shops: [],
  shopsHasMore: false,
});

function searchRequestParams(
  query: string,
  origin: [number, number] | undefined,
  offset = 0,
) {
  const params = new URLSearchParams({
    q: query,
    shop_match: "name",
    shop_limit: String(searchShopsPerPage),
    shop_offset: String(offset),
  });
  if (origin) {
    params.set("latitude", String(origin[0]));
    params.set("longitude", String(origin[1]));
  }
  return params;
}

function nextSheetSnap(
  current: MobileSheetSnap,
  direction: "up" | "down",
): MobileSheetSnap {
  const snaps: MobileSheetSnap[] = ["peek", "half", "full"];
  const currentIndex = snaps.indexOf(current);
  const nextIndex =
    direction === "up"
      ? Math.min(currentIndex + 1, snaps.length - 1)
      : Math.max(currentIndex - 1, 0);
  return snaps[nextIndex];
}

export function Home({
  ready,
  initialBrand,
  initialShop,
  initialArea,
  initialRegion,
  initialMapView,
  initialError,
}: {
  ready: boolean;
  initialBrand: Brand | null;
  initialShop: Shop | null;
  initialArea?: { shops: Shop[]; total: number };
  initialRegion?: MapRegion;
  initialMapView?: MapView;
  initialError?: string;
}) {
  const { showToast } = useToast();
  const initialShopPosition = useMemo(
    () =>
      typeof initialShop?.latitude === "number" &&
      typeof initialShop.longitude === "number"
        ? ([initialShop.latitude, initialShop.longitude] as [number, number])
        : undefined,
    [initialShop],
  );
  const initialMapTarget = useMemo(
    () => resolveInitialMapTarget(initialMapView, initialShopPosition),
    [initialMapView, initialShopPosition],
  );
  const [shops, setShops] = useState<Shop[]>(
    initialArea?.shops ?? (initialShop ? [initialShop] : []),
  );
  const [shopTotal, setShopTotal] = useState(
    initialArea?.total ?? (initialShop ? 1 : 0),
  );
  const [query, setQuery] = useState("");
  const [hideSearchResults, setHideSearchResults] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(
    Boolean(initialBrand),
  );
  const [results, setResults] =
    useState<ExploreSearchResult>(emptySearchResults);
  const [brand, setBrand] = useState<Brand | null>(initialBrand);
  const [region, setRegion] = useState(initialRegion);
  const regionRef = useRef(initialRegion);
  const [picker, setPicker] = useState<ExplorePickerMode | null>(null);
  const [targetZoom, setTargetZoom] = useState<number>();
  const [selected, setSelected] = useState<string | null>(
    initialShopPosition ? (initialShop?.id ?? null) : null,
  );
  const [focusedShop, setFocusedShop] = useState<string | null>(null);
  const [commentDialogShop, setCommentDialogShop] = useState<Shop | null>(null);
  const [bounds, setBounds] = useState<Bounds>();
  const [center, setCenter] = useState<[number, number] | undefined>(
    initialMapTarget.center,
  );
  const [userLocation, setUserLocation] = useState<
    [number, number] | undefined
  >();
  const [preserveMapZoom, setPreserveMapZoom] = useState(
    initialMapTarget.preserveZoom,
  );
  const [mapView, setMapView] = useState<MapView | undefined>(
    initialMapView && initialShopPosition
      ? { ...initialMapView, center: initialShopPosition }
      : initialMapView,
  );
  const [shopListCenter, setShopListCenter] = useState<
    [number, number] | undefined
  >(initialMapTarget.center);
  const [visibleShopLimit, setVisibleShopLimit] = useState(shopsPerPage);
  const [busy, setBusy] = useState(false);
  const [areaSearchFailed, setAreaSearchFailed] = useState(false);
  const [loadingMoreSearchShops, setLoadingMoreSearchShops] = useState(false);
  const [resolvingInitialArea, setResolvingInitialArea] = useState(
    ready && !initialArea,
  );
  const [error, setError] = useState("");
  const [mobileSheetSnap, setMobileSheetSnap] =
    useState<MobileSheetSnap>("peek");
  const [draggingSheet, setDraggingSheet] = useState(false);
  const searchSequence = useRef(0);
  const mapBoundsRef = useRef<Bounds | undefined>(undefined);
  const areaSearchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const areaRequest = useRef<{
    key?: string;
    controller: AbortController;
  } | null>(null);
  const loadedAreaKey = useRef<string | undefined>(undefined);
  const requestedInitialArea = useRef(false);
  const searchAtLocation = useRef(false);
  const manualMapFocus = useRef(false);
  const selectedRef = useRef(selected);
  const shopListRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchToggleRef = useRef<HTMLButtonElement>(null);
  const shopSheetRef = useRef<HTMLElement>(null);
  const sheetDragStart = useRef<number | null>(null);
  const sheetDragMoved = useRef(false);
  const visibleShops = useMemo(
    () => visibleShopList(shops, shopListCenter, selected, visibleShopLimit),
    [selected, shopListCenter, shops, visibleShopLimit],
  );
  const shopCountLabel = resolvingInitialArea
    ? "…"
    : mapShopCountLabel(shopTotal);
  const searchOrigin = userLocation ?? mapView?.center ?? center;
  const searchLatitude = searchOrigin?.[0];
  const searchLongitude = searchOrigin?.[1];
  const commentShops = useMemo(() => {
    const uniqueShops = new globalThis.Map<string, Shop>();
    for (const shop of [...visibleShops, ...results.shops])
      uniqueShops.set(shop.id, shop);
    return [...uniqueShops.values()];
  }, [results.shops, visibleShops]);
  const {
    allBrands: allListBrands,
    brandTotals: shopBrandTotals,
    brandPreviews: listBrands,
    collapseBrands,
    expandedShopId: expandedBrandShop,
    commentSummaries: listCommentSummaries,
    refreshCommentSummaries,
    loadingShopId: loadingBrandShop,
    toggleBrands: toggleShopBrands,
  } = useShopMetadata(visibleShops, shops, setError, commentShops);
  const {
    anchorRef: commentAnchorRef,
    close: closeComment,
    popoverRef: commentPreviewRef,
    position: commentPopoverPosition,
    shopId: openComment,
    toggle: toggleShopComment,
  } = useShopCommentPopover();
  selectedRef.current = selected;
  useEffect(() => {
    if (initialError) showToast(initialError, "error");
  }, [initialError, showToast]);
  const syncSelectedShopUrl = useCallback((shopId: string | null) => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("shop_id") === shopId) return;
    if (shopId) url.searchParams.set("shop_id", shopId);
    else url.searchParams.delete("shop_id");
    window.history.replaceState(window.history.state, "", url);
  }, []);
  const cancelAreaSearch = useCallback(() => {
    clearTimeout(areaSearchTimer.current);
    areaSearchTimer.current = undefined;
    areaRequest.current?.controller.abort();
    areaRequest.current = null;
  }, []);
  useEffect(() => cancelAreaSearch, [cancelAreaSearch]);
  const loadShops = useCallback(
    async (
      filter: Brand | null,
      area?: Bounds,
      keepSelection = false,
      listCenter?: [number, number],
      focusRegion = false,
    ) => {
      cancelAreaSearch();
      const request = {
        key: area ? mapAreaSearchKey(area, filter?.id) : undefined,
        controller: new AbortController(),
      };
      areaRequest.current = request;
      setBusy(true);
      setAreaSearchFailed(false);
      setError("");
      try {
        const params = new URLSearchParams();
        const region = regionRef.current;
        if (region) params.set("prefecture", region.prefecture);
        if (region?.city) params.set("city", region.city);
        if (filter) params.set("brand_id", filter.id);
        if (area)
          Object.entries(area).forEach(([k, v]) => params.set(k, String(v)));
        const data = await fetchJson<{ shops: Shop[]; total: number }>(
          "/api/shops?" + params,
          { signal: request.controller.signal },
          "検索できませんでした",
        );
        if (areaRequest.current !== request) return;
        loadedAreaKey.current = request.key;
        const nextShops = data.shops;
        const regionView = focusRegion ? mapViewForShops(nextShops) : undefined;
        if (regionView) {
          setTargetZoom(regionView.zoom);
          setPreserveMapZoom(false);
          setCenter(regionView.center);
        }
        const selectedShopId = keepSelection ? selectedRef.current : null;
        const nextSelected =
          selectedShopId && nextShops.some((shop) => shop.id === selectedShopId)
            ? selectedShopId
            : null;
        setVisibleShopLimit(shopsPerPage);
        setShops(nextShops);
        setShopTotal(data.total);
        setShopListCenter(
          regionView?.center ??
            listCenter ??
            (area ? mapBoundsCenter(area) : undefined),
        );
        setSelected(nextSelected);
        syncSelectedShopUrl(nextSelected);
        collapseBrands();
      } catch (e) {
        if (areaRequest.current === request) {
          setAreaSearchFailed(true);
          setError(errorMessage(e, "検索できませんでした"));
        }
      } finally {
        if (areaRequest.current === request) {
          areaRequest.current = null;
          setBusy(false);
        }
      }
    },
    [cancelAreaSearch, collapseBrands, syncSelectedShopUrl],
  );

  function handleMapBounds(area: Bounds) {
    const previous = mapBoundsRef.current;
    const key = mapAreaSearchKey(area, brand?.id);
    const moved = !previous || mapAreaSearchKey(previous, brand?.id) !== key;
    if (moved) {
      mapBoundsRef.current = area;
      setBounds(area);
    }
    if (searchAtLocation.current) {
      searchAtLocation.current = false;
      void loadShops(brand, area, true).finally(() =>
        setResolvingInitialArea(false),
      );
      return;
    }
    if (!ready || !previous || !moved || areaRequest.current?.key === key)
      return;

    if (resolvingInitialArea) {
      manualMapFocus.current = true;
      setResolvingInitialArea(false);
    }
    cancelAreaSearch();
    setBusy(false);
    setAreaSearchFailed(false);
    if (loadedAreaKey.current !== key)
      areaSearchTimer.current = setTimeout(
        () => void loadShops(brand, area, true),
        areaSearchDelay,
      );
  }
  useEffect(() => {
    if (requestedInitialArea.current || !ready) return;
    requestedInitialArea.current = true;
    if (initialArea) return;
    if (initialShopPosition || initialMapView) {
      searchAtLocation.current = true;
      return;
    }
    const loadDefaultShops = () => {
      if (manualMapFocus.current) {
        setResolvingInitialArea(false);
        return;
      }
      void loadShops(
        initialBrand,
        undefined,
        false,
        undefined,
        Boolean(regionRef.current),
      ).finally(() => setResolvingInitialArea(false));
    };
    if (!navigator.geolocation) {
      loadDefaultShops();
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => {
        rememberCurrentPosition(p);
        if (manualMapFocus.current) {
          setResolvingInitialArea(false);
          return;
        }
        searchAtLocation.current = true;
        setPreserveMapZoom(false);
        const location: [number, number] = [
          p.coords.latitude,
          p.coords.longitude,
        ];
        setUserLocation(location);
        setCenter(location);
      },
      loadDefaultShops,
      { timeout: 8000, maximumAge: 300000 },
    );
  }, [
    initialArea,
    initialBrand,
    initialMapView,
    initialShopPosition,
    loadShops,
    ready,
  ]);

  const handleMapViewChange = useCallback((view: MapView) => {
    setMapView(view);
    saveSessionMapView(view);
  }, []);
  useEffect(() => {
    const seq = ++searchSequence.current;
    setLoadingMoreSearchShops(false);
    if (!query.trim()) {
      setResults((current) =>
        current.brands.length || current.shops.length || current.shopsHasMore
          ? emptySearchResults()
          : current,
      );
      return;
    }
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const origin =
          searchLatitude !== undefined && searchLongitude !== undefined
            ? ([searchLatitude, searchLongitude] as [number, number])
            : undefined;
        const data = await fetchJson<ExploreSearchResult>(
          "/api/search?" + searchRequestParams(query.trim(), origin),
          { signal: abort.signal },
          "検索できませんでした",
        );
        if (seq === searchSequence.current)
          setResults({
            brands: data.brands ?? [],
            shops: data.shops ?? [],
            shopsHasMore: Boolean(data.shopsHasMore),
          });
      } catch (e) {
        if (!abort.signal.aborted)
          setError(errorMessage(e, "検索できませんでした"));
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [query, searchLatitude, searchLongitude]);

  async function loadMoreSearchShops() {
    const normalizedQuery = query.trim();
    if (!normalizedQuery || loadingMoreSearchShops) return;
    const seq = searchSequence.current;
    setLoadingMoreSearchShops(true);
    try {
      const data = await fetchJson<ExploreSearchResult>(
        "/api/search?" +
          searchRequestParams(
            normalizedQuery,
            searchOrigin,
            results.shops.length,
          ) +
          "&scope=shops",
        undefined,
        "検索できませんでした",
      );
      if (seq !== searchSequence.current) return;
      setResults((current) => {
        const knownIds = new Set(current.shops.map((shop) => shop.id));
        const additionalShops = (data.shops as Shop[]).filter(
          (shop) => !knownIds.has(shop.id),
        );
        return {
          ...current,
          shops: [...current.shops, ...additionalShops],
          shopsHasMore: Boolean(data.shopsHasMore),
        };
      });
    } catch (e) {
      if (seq === searchSequence.current)
        setError(errorMessage(e, "検索できませんでした"));
    } finally {
      if (seq === searchSequence.current) setLoadingMoreSearchShops(false);
    }
  }
  function chooseBrand(value: Brand | null) {
    if (value) setMobileSearchOpen(true);
    setBrand(value);
    setSelected(null);
    setQuery("");
    setResults(emptySearchResults());
    const url = new URL(window.location.href);
    if (value) url.searchParams.set("brand_id", value.id);
    else url.searchParams.delete("brand_id");
    url.searchParams.delete("shop_id");
    url.searchParams.delete("map_prefecture");
    window.history.replaceState(window.history.state, "", url);
    if (value) revealMobileResults();
    void loadShops(
      value,
      value ? undefined : bounds,
      false,
      mapView?.center ?? center,
      Boolean(value && regionRef.current),
    );
  }

  function chooseRegion(value?: MapRegion) {
    manualMapFocus.current = true;
    searchAtLocation.current = false;
    setResolvingInitialArea(false);
    regionRef.current = value;
    setRegion(value);
    setQuery("");
    setResults(emptySearchResults());
    setSelected(null);
    const url = new URL(window.location.href);
    url.searchParams.delete("shop_id");
    url.searchParams.delete("map_prefecture");
    setMapRegionParams(url.searchParams, value);
    window.history.replaceState(window.history.state, "", url);
    if (value) {
      setMobileSearchOpen(false);
      if (window.matchMedia("(max-width: 800px)").matches)
        setMobileSheetSnap("peek");
      scrollShopListToTop();
    }
    void loadShops(
      brand,
      value ? undefined : bounds,
      false,
      undefined,
      Boolean(value),
    );
  }

  function chooseBrandFromShop(value: Brand) {
    chooseBrand(value);
    setQuery(value.name);
    setHideSearchResults(true);
    if (window.matchMedia("(min-width: 801px)").matches) {
      window.requestAnimationFrame(() => searchInputRef.current?.focus());
    }
  }

  function chooseShop(shop: Shop) {
    setMobileSearchOpen(false);
    manualMapFocus.current = true;
    searchAtLocation.current = false;
    cancelAreaSearch();
    loadedAreaKey.current = undefined;
    regionRef.current = undefined;
    setRegion(undefined);
    setBrand(null);
    setQuery("");
    setResults(emptySearchResults());
    setShops([shop]);
    setShopTotal(1);
    setShopListCenter(
      typeof shop.latitude === "number" && typeof shop.longitude === "number"
        ? [shop.latitude, shop.longitude]
        : undefined,
    );
    setBusy(false);
    setResolvingInitialArea(false);
    setAreaSearchFailed(false);
    collapseBrands();
    const url = new URL(window.location.href);
    url.searchParams.delete("brand_id");
    url.searchParams.delete("map_prefecture");
    setMapRegionParams(url.searchParams);
    window.history.replaceState(window.history.state, "", url);
    selectShop(shop, false, true);
  }

  function scrollShopListToTop() {
    window.requestAnimationFrame(() => {
      shopListRef.current?.scrollTo({
        top: 0,
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
      });
    });
  }

  function revealMobileResults(
    mode: "at-least-half" | "half" = "at-least-half",
    scrollToTop = true,
  ) {
    if (!window.matchMedia("(max-width: 800px)").matches) return;
    setMobileSheetSnap((current) =>
      mode === "half" || current === "peek" ? "half" : current,
    );
    if (scrollToTop) scrollShopListToTop();
  }

  function selectShop(
    shop: Shop,
    preserveZoom = true,
    scrollListToTop = false,
    recenter = true,
  ) {
    setSelected(shop.id);
    syncSelectedShopUrl(shop.id);
    if (
      recenter &&
      typeof shop.latitude === "number" &&
      typeof shop.longitude === "number"
    ) {
      setPreserveMapZoom(preserveZoom);
      setTargetZoom(undefined);
      setCenter([shop.latitude, shop.longitude]);
    }
    revealMobileResults("half", false);
    if (scrollListToTop) scrollShopListToTop();
  }

  function toggleMobileSheet() {
    if (sheetDragMoved.current) {
      sheetDragMoved.current = false;
      return;
    }
    setMobileSheetSnap((current) =>
      current === "full" ? "peek" : nextSheetSnap(current, "up"),
    );
  }

  function startSheetDrag(event: ReactPointerEvent<HTMLButtonElement>) {
    sheetDragStart.current = event.clientY;
    sheetDragMoved.current = false;
    setDraggingSheet(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveSheetDrag(event: ReactPointerEvent<HTMLButtonElement>) {
    if (sheetDragStart.current === null) return;
    const delta = event.clientY - sheetDragStart.current;
    if (Math.abs(delta) > 6) sheetDragMoved.current = true;
    shopSheetRef.current?.style.setProperty(
      "--shop-sheet-drag-offset",
      `${delta}px`,
    );
  }

  function finishSheetDrag(event: ReactPointerEvent<HTMLButtonElement>) {
    if (sheetDragStart.current === null) return;
    const delta = event.clientY - sheetDragStart.current;
    if (Math.abs(delta) >= 48) {
      setMobileSheetSnap((current) =>
        nextSheetSnap(current, delta < 0 ? "up" : "down"),
      );
      sheetDragMoved.current = true;
    }
    sheetDragStart.current = null;
    setDraggingSheet(false);
    shopSheetRef.current?.style.removeProperty("--shop-sheet-drag-offset");
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
  }
  const openCommentShop = commentShops.find((shop) => shop.id === openComment);
  const openCommentSummary = openComment
    ? listCommentSummaries[openComment]
    : undefined;
  const returnPathForShop = useCallback(
    (shopId: string) => mapReturnPath({ brandId: brand?.id, shopId, region }),
    [brand?.id, region],
  );
  const shopPagePath = useCallback(
    (shopId: string) => mapAwareShopPath(shopId, returnPathForShop(shopId)),
    [returnPathForShop],
  );
  const prepareShopNavigation = useCallback(
    (shopId: string) =>
      window.history.replaceState(
        window.history.state,
        "",
        returnPathForShop(shopId),
      ),
    [returnPathForShop],
  );

  useEffect(() => {
    if (openComment && !openCommentShop) closeComment();
  }, [closeComment, openComment, openCommentShop]);

  function closeMobileSearchOnFocusOut(event: ReactFocusEvent<HTMLDivElement>) {
    const nextTarget = event.relatedTarget;
    if (
      nextTarget instanceof HTMLElement &&
      nextTarget.closest(".map-search-toggle")
    )
      return;
    if (
      !(nextTarget instanceof Node) ||
      !event.currentTarget.contains(nextTarget)
    )
      setMobileSearchOpen(false);
  }

  const regionLabel = region ? region.city || region.prefecture : undefined;
  const clearRegion = regionLabel && (
    <button
      type="button"
      className="chip"
      aria-label={`${regionLabel}の地域フィルタを解除`}
      onClick={() => chooseRegion()}
    >
      <span className="filter-chip-label">{regionLabel}</span>
      <X size={15} aria-hidden="true" />
    </button>
  );
  const activeFilters = (brand || clearRegion) && (
    <div className="active-search-filter">
      {brand && (
        <button
          type="button"
          className="chip"
          aria-label={`${brand.name}${brand.registration_status === "pending" ? "（申請中）" : ""}の絞り込みを解除`}
          onClick={() => chooseBrand(null)}
        >
          <span className="filter-chip-label">{brand.name}</span>
          {brand.registration_status === "pending" && (
            <span
              className="pending-triangle"
              title="申請中"
              aria-hidden="true"
            >
              △
            </span>
          )}
          <X size={15} aria-hidden="true" />
        </button>
      )}
      {clearRegion}
    </div>
  );
  const resultsHeading = brand
    ? `「${brand.name}」を扱う酒屋`
    : regionLabel
      ? `${regionLabel}の酒屋`
      : "地図の酒屋";

  return (
    <main id="main" className={`explore mobile-sheet-${mobileSheetSnap}`}>
      <div className="explore-grid">
        <aside id="map-shop-panel" className="explore-panel">
          <section
            ref={shopSheetRef}
            className={`shop-sheet shop-sheet-${mobileSheetSnap} ${draggingSheet ? "dragging" : ""}`}
            aria-label="地図内の酒屋一覧"
          >
            <div className="result-heading">
              <div className="result-heading-copy">
                <h2>{resultsHeading}</h2>
              </div>
              <span className="desktop-result-count count" role="status">
                {shopCountLabel}
              </span>
              <button
                type="button"
                className="shop-sheet-toggle"
                aria-controls="map-shop-list"
                aria-expanded={mobileSheetSnap !== "peek"}
                aria-label={
                  mobileSheetSnap === "full"
                    ? "酒屋一覧を小さくする"
                    : "酒屋一覧を広げる"
                }
                onClick={toggleMobileSheet}
                onPointerDown={startSheetDrag}
                onPointerMove={moveSheetDrag}
                onPointerUp={finishSheetDrag}
                onPointerCancel={finishSheetDrag}
              >
                <GripHorizontal
                  className="shop-sheet-grip"
                  size={34}
                  aria-hidden="true"
                />
                <span
                  className={`shop-sheet-label${shopTotal > mapShopLimit ? " shop-sheet-label-limited" : ""}`}
                >
                  <strong>{resultsHeading}</strong>
                  <span className="count" role="status">
                    {shopCountLabel}
                  </span>
                </span>
                {mobileSheetSnap === "full" ? (
                  <ChevronDown size={22} aria-hidden="true" />
                ) : (
                  <ChevronUp size={22} aria-hidden="true" />
                )}
              </button>
            </div>
            {error && (
              <p className="notice error" role="alert">
                {error}
              </p>
            )}
            <div
              ref={shopListRef}
              id="map-shop-list"
              className="shop-list"
              aria-live="polite"
            >
              {visibleShops.map((s) => {
                const commentSummary = listCommentSummaries[s.id];
                const preview = listBrands[s.id];
                const expanded = expandedBrandShop === s.id;
                const displayedBrands = expanded
                  ? (allListBrands[s.id] ?? preview?.brands)
                  : preview?.brands;
                return (
                  <ShopListCard
                    key={s.id}
                    brandCount={shopBrandTotals[s.id]}
                    brands={displayedBrands}
                    commentOpen={openComment === s.id}
                    commentCount={commentSummary?.total ?? 0}
                    expanded={expanded}
                    loading={loadingBrandShop === s.id}
                    onBrandSelect={chooseBrandFromShop}
                    onCommentToggle={(anchor) =>
                      toggleShopComment(s.id, anchor)
                    }
                    onHighlight={setFocusedShop}
                    onSelect={() => selectShop(s)}
                    onShopNavigate={() => prepareShopNavigation(s.id)}
                    onToggleBrands={() => void toggleShopBrands(s.id)}
                    preview={preview}
                    selected={selected === s.id}
                    shop={s}
                    shopHref={shopPagePath(s.id)}
                  />
                );
              })}
              {shops.length === 0 && (
                <div className="empty">
                  {resolvingInitialArea ? (
                    <LocateFixed size={32} />
                  ) : (
                    <Store size={32} />
                  )}
                  <h3>
                    {resolvingInitialArea
                      ? "現在地周辺の酒屋を探しています"
                      : ready
                        ? "このエリアの酒屋はまだありません"
                        : "酒屋との出会いは、ここから。"}
                  </h3>
                  <p>
                    {resolvingInitialArea
                      ? "位置情報を確認しています。"
                      : ready
                        ? "地図を動かしてエリアを広げるか、知っている酒屋を登録してみましょう。"
                        : "接続設定後、銘柄を検索したり、酒屋での発見を記録できます。"}
                  </p>
                </div>
              )}
              {visibleShops.length < shops.length && (
                <div className="shop-list-more">
                  <button
                    type="button"
                    className="button ghost"
                    onClick={() =>
                      setVisibleShopLimit((current) => current + shopsPerPage)
                    }
                  >
                    もっと表示（残り{shops.length - visibleShops.length}店）
                  </button>
                </div>
              )}
              <div className="mobile-map-footer">
                <p>みんなで作る酒屋マップ</p>
              </div>
            </div>
            {openComment &&
              openCommentShop &&
              commentPopoverPosition &&
              openCommentSummary && (
                <ShopCommentPopover
                  key={openComment}
                  initialComment={openCommentSummary.latest}
                  initialTotal={openCommentSummary.total}
                  onClose={closeComment}
                  popoverRef={commentPreviewRef}
                  position={commentPopoverPosition}
                  shopId={openComment}
                  onWriteComment={() => {
                    setCommentDialogShop(openCommentShop);
                    closeComment();
                  }}
                  shopName={openCommentShop.name}
                />
              )}
            <a
              href={masterRegistrationHref(
                "shop",
                mapReturnPath({
                  brandId: brand?.id,
                  shopId: selected ?? undefined,
                  region,
                }),
              )}
              className="add-shop"
            >
              <Plus size={18} /> 新しい酒屋を登録
            </a>
          </section>
        </aside>
        <ShopListResizeHandle />
        <section className="map-panel" aria-label="酒屋マップ">
          <Map
            shops={shops}
            brandTotals={shopBrandTotals}
            selected={selected}
            highlighted={focusedShop}
            onSelect={(id) => {
              const shop = shops.find((item) => item.id === id);
              if (shop) selectShop(shop, true, true, false);
            }}
            onBounds={handleMapBounds}
            center={center}
            initialZoom={initialMapTarget.initialZoom}
            targetZoom={targetZoom}
            onViewChange={handleMapViewChange}
            preserveZoom={preserveMapZoom}
            mobileSelectionOffsetY={56}
          />
          <div className="map-search-controls">
            <div
              id="mobile-search-area"
              className={`search-area${mobileSearchOpen ? " mobile-search-open" : ""}`}
              onBlur={closeMobileSearchOnFocusOut}
            >
              <div className="search-row">
                <label className="searchbox">
                  <Search size={21} />
                  <input
                    ref={searchInputRef}
                    value={query}
                    onChange={(e) => {
                      setHideSearchResults(false);
                      setQuery(e.target.value);
                    }}
                    placeholder="銘柄名・酒蔵名・酒屋名で検索"
                    aria-label="銘柄名・酒蔵名・酒屋名で検索"
                  />
                  {query && (
                    <button
                      onClick={() => {
                        setHideSearchResults(false);
                        setQuery("");
                      }}
                      aria-label="検索をクリア"
                    >
                      <X size={18} />
                    </button>
                  )}
                </label>
                <button
                  type="button"
                  className="icon-button map-search-close"
                  aria-label="検索を閉じる"
                  onClick={() => {
                    setMobileSearchOpen(false);
                    window.requestAnimationFrame(() =>
                      searchToggleRef.current?.focus(),
                    );
                  }}
                >
                  <ChevronUp size={21} aria-hidden="true" />
                </button>
                <ExplorePickerButtons
                  className="explore-picker-desktop"
                  onOpen={setPicker}
                />
              </div>
              {activeFilters}
              {query.trim() && !hideSearchResults && (
                <ExploreSearchResults
                  results={results}
                  distanceFrom={
                    searchOrigin
                      ? userLocation
                        ? "現在地"
                        : "地図の中心"
                      : undefined
                  }
                  loadingMore={loadingMoreSearchShops}
                  brandTotals={shopBrandTotals}
                  commentSummaries={listCommentSummaries}
                  openCommentId={openComment}
                  onChooseBrand={chooseBrand}
                  onChooseShop={chooseShop}
                  onToggleComment={toggleShopComment}
                  shopHref={shopPagePath}
                  onShopNavigate={prepareShopNavigation}
                  onLoadMore={loadMoreSearchShops}
                />
              )}
            </div>
            <div className="map-top">
              <button
                ref={searchToggleRef}
                type="button"
                className="icon-button map-search-toggle"
                aria-controls="mobile-search-area"
                aria-expanded={mobileSearchOpen}
                aria-label="検索を開く"
                onClick={() => {
                  setMobileSearchOpen(true);
                  window.requestAnimationFrame(() =>
                    searchInputRef.current?.focus(),
                  );
                }}
              >
                <Search size={21} aria-hidden="true" />
              </button>
              <ExplorePickerButtons
                className="explore-picker-mobile"
                onOpen={setPicker}
              />
              <button
                className="icon-button"
                aria-label="現在地に移動"
                onClick={() =>
                  navigator.geolocation?.getCurrentPosition(
                    (p) => {
                      rememberCurrentPosition(p);
                      const location: [number, number] = [
                        p.coords.latitude,
                        p.coords.longitude,
                      ];
                      setPreserveMapZoom(false);
                      setTargetZoom(undefined);
                      setUserLocation(location);
                      setCenter(location);
                    },
                    () =>
                      setError(
                        "現在地を取得できませんでした。地図からエリアを選んでください。",
                      ),
                  )
                }
              >
                <LocateFixed size={22} />
              </button>
            </div>
            {(resolvingInitialArea || busy || areaSearchFailed) && (
              <div className="area-search-feedback">
                {resolvingInitialArea || busy ? (
                  <span className="area-search-status" role="status">
                    {resolvingInitialArea
                      ? "現在地を確認しています…"
                      : "検索しています…"}
                  </span>
                ) : (
                  <button
                    type="button"
                    className="button ghost"
                    onClick={() => void loadShops(brand, bounds, true)}
                  >
                    検索を再試行
                  </button>
                )}
              </div>
            )}
          </div>
        </section>
      </div>
      <ExplorePicker
        mode={picker}
        region={region}
        onClose={() => setPicker(null)}
        onBrand={chooseBrand}
        onRegion={chooseRegion}
      />
      {commentDialogShop && (
        <ShopCommentDialog
          shop={commentDialogShop}
          onChanged={refreshCommentSummaries}
          onClose={() => {
            setCommentDialogShop(null);
            window.requestAnimationFrame(() =>
              commentAnchorRef.current?.focus(),
            );
          }}
        />
      )}
    </main>
  );
}
