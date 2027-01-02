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
} from "lucide-react";
import { NavigationIcon } from "./navigation-icon";
import { BrandCardArt } from "./brand-card-art";
import Map from "./map";
import { ShopCommentPanelLoader } from "./shop-comment-panel";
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
import { useShopMetadata } from "./home/use-shop-metadata";
import { useToast } from "./toast-provider";
import { errorMessage, fetchJson } from "@/lib/client";
import { loadMapShops } from "@/lib/map-shop-search";
import { useDataRevision } from "@/components/use-data-revision";
import { rememberCurrentPosition } from "@/lib/current-prefecture";
import { masterRegistrationHref } from "@/lib/master-navigation";
import {
  mapAreaSearchKey,
  mapAwareShopPath,
  mapReturnPath,
  navigateMapPage,
  mapViewForShops,
  resolveInitialMapTarget,
  saveSessionMapView,
  setMapRegionParams,
  type MapRegion,
  type MapView,
} from "@/lib/map-view";
import { mapBoundsCenter, visibleShopList } from "@/lib/shop-order";
import { mapShopCountLabel, mapShopLimit, type MapBrand } from "@/lib/shop-api";
import type { Brand, Bounds, Shop } from "@/lib/types";
import type { VisitFilter } from "@/lib/shop-visits";
import type { InterestFilter } from "@/lib/map-view";
import { usePersonalMarks } from "./personal-marks";
import { MapMarkFilter } from "./home/map-mark-filter";

type MobileSheetSnap = "peek" | "half" | "full";
const shopsPerPage = 20;
const searchShopsPerPage = 10;
const areaSearchDelay = 300;
const emptyShops: Shop[] = [];
const visitFilterOptions = {
  all: "すべて",
  unvisited: "未訪問",
  visited: "訪問済み",
} satisfies Record<VisitFilter, string>;
const interestFilterOptions = {
  all: "すべて",
  shop: "気になる酒屋",
  brand: "気になる銘柄の取扱店",
} satisfies Record<InterestFilter | "all", string>;

function MapFilterChip({
  className,
  label,
  pending,
  removeLabel,
  onRemove,
}: {
  className?: string;
  label: string;
  pending?: boolean;
  removeLabel?: string;
  onRemove: () => void;
}) {
  return (
    <button
      type="button"
      className={`chip${className ? ` ${className}` : ""}`}
      aria-label={
        removeLabel ?? `${label}${pending ? "（申請中）" : ""}の絞り込みを解除`
      }
      onClick={onRemove}
    >
      <span className="filter-chip-label">{label}</span>
      {pending && (
        <span className="pending-triangle" title="申請中" aria-hidden="true">
          △
        </span>
      )}
      <X size={15} aria-hidden="true" />
    </button>
  );
}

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
  initialInterest,
  initialVisitFilter = "all",
  initialShop,
  initialArea,
  initialRegion,
  initialMapView,
  initialError,
}: {
  ready: boolean;
  initialInterest?: InterestFilter;
  initialVisitFilter?: VisitFilter;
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
  const { marks, ready: marksReady, hasSession } = usePersonalMarks();
  const [visitFilter, setVisitFilter] =
    useState<VisitFilter>(initialVisitFilter);
  const visitFilterRef = useRef<VisitFilter>(initialVisitFilter);
  const [interest, setInterest] = useState(initialInterest);
  const interestRef = useRef(initialInterest);
  const previousMarks = useRef<typeof marks | undefined>(undefined);
  const [shopTotal, setShopTotal] = useState(
    initialArea?.total ?? (initialShop ? 1 : 0),
  );
  const [query, setQuery] = useState("");
  const [hideSearchResults, setHideSearchResults] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [results, setResults] =
    useState<ExploreSearchResult>(emptySearchResults);
  const [brand, setBrand] = useState<MapBrand | null>(initialBrand);
  const [resolvedBrandId, setResolvedBrandId] = useState(
    initialArea || initialShop ? initialBrand?.id : undefined,
  );
  const [region, setRegion] = useState(initialRegion);
  const regionRef = useRef(initialRegion);
  const [picker, setPicker] = useState<ExplorePickerMode | null>(null);
  const [targetZoom, setTargetZoom] = useState<number>();
  const [selected, setSelected] = useState<string | null>(
    initialShopPosition ? (initialShop?.id ?? null) : null,
  );
  const [focusedShop, setFocusedShop] = useState<string | null>(null);
  const [commentShop, setCommentShop] = useState<Shop | null>(null);
  const commentAnchorRef = useRef<HTMLElement | null>(null);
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
  const reportError = useCallback(
    (message: string) => showToast(message, "error"),
    [showToast],
  );
  const [mobileSheetSnap, setMobileSheetSnap] =
    useState<MobileSheetSnap>(initialBrand ? "half" : "peek");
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
  const mutationRevision = useDataRevision();
  const lastMutationRevision = useRef(mutationRevision);
  const searchAtLocation = useRef(false);
  const manualMapFocus = useRef(false);
  const selectedRef = useRef(selected);
  const shopListRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchToggleRef = useRef<HTMLButtonElement>(null);
  const shopSheetRef = useRef<HTMLElement>(null);
  const sheetDragStart = useRef<number | null>(null);
  const sheetDragMoved = useRef(false);
  const waitingForBrand = Boolean(brand && resolvedBrandId !== brand.id);
  const resultShops = waitingForBrand ? emptyShops : shops;
  const visibleShops = useMemo(
    () => visibleShopList(resultShops, shopListCenter, selected, visibleShopLimit),
    [selected, shopListCenter, resultShops, visibleShopLimit],
  );
  const shopCountLabel = resolvingInitialArea || waitingForBrand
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
    cardDetails,
    brandTotals: shopBrandTotals,
    brandPreviews: listBrands,
    collapseBrands,
    expandedShopId: expandedBrandShop,
    commentCounts,
    loadingShopId: loadingBrandShop,
    toggleBrands: toggleShopBrands,
  } = useShopMetadata(visibleShops, shops, reportError, commentShops);
  const openComment = commentShop?.id ?? null;
  function closeComment() {
    const anchor =
      document.querySelector<HTMLElement>(
        '.shop-comment-trigger[aria-expanded="true"]',
      ) ?? commentAnchorRef.current;
    setCommentShop(null);
    window.requestAnimationFrame(() => anchor?.focus({ preventScroll: true }));
  }
  function toggleShopComment(shopId: string, anchor: HTMLElement) {
    if (openComment === shopId) {
      closeComment();
      return;
    }
    const shop = commentShops.find((item) => item.id === shopId);
    if (!shop) return;
    commentAnchorRef.current = anchor;
    setCommentShop(shop);
  }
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
      filter: MapBrand | null,
      area?: Bounds,
      keepSelection = false,
      listCenter?: [number, number],
      focusRegion = false,
      preserveList = false,
    ) => {
      cancelAreaSearch();
      const request = {
        key: area ? mapAreaSearchKey(area, filter?.id) : undefined,
        controller: new AbortController(),
      };
      areaRequest.current = request;
      setBusy(true);
      setAreaSearchFailed(false);
      try {
        const params = new URLSearchParams();
        const region = regionRef.current;
        if (region) params.set("prefecture", region.prefecture);
        if (region?.city) params.set("city", region.city);
        if (filter) params.set("brand_id", filter.id);
        if (interestRef.current) params.set("interest", interestRef.current);
        if (visitFilterRef.current !== "all")
          params.set("visit_filter", visitFilterRef.current);
        if (area)
          Object.entries(area).forEach(([k, v]) => params.set(k, String(v)));
        const data = await loadMapShops(
          params.toString(),
          request.controller.signal,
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
        if (!preserveList) setVisibleShopLimit(shopsPerPage);
        setShops(nextShops);
        setShopTotal(data.total);
        setResolvedBrandId(filter?.id);
        setShopListCenter(
          regionView?.center ??
            listCenter ??
            (area ? mapBoundsCenter(area) : undefined),
        );
        setSelected(nextSelected);
        syncSelectedShopUrl(nextSelected);
        if (!preserveList) collapseBrands();
      } catch (e) {
        if (areaRequest.current === request) {
          setAreaSearchFailed(true);
          reportError(errorMessage(e, "検索できませんでした"));
        }
      } finally {
        if (areaRequest.current === request) {
          areaRequest.current = null;
          setBusy(false);
        }
      }
    },
    [cancelAreaSearch, collapseBrands, reportError, syncSelectedShopUrl],
  );

  useEffect(() => {
    if (lastMutationRevision.current === mutationRevision) return;
    lastMutationRevision.current = mutationRevision;
    loadedAreaKey.current = undefined;
    if (ready && requestedInitialArea.current)
      void loadShops(brand, mapBoundsRef.current, true, undefined, false, true);
  }, [brand, loadShops, mutationRevision, ready]);

  useEffect(() => {
    if (!ready || !marksReady) return;
    const previous = previousMarks.current;
    previousMarks.current = marks;
    if (!previous) return;
    if (
      (interest && previous[interest] !== marks[interest]) ||
      (visitFilter !== "all" && previous.visit !== marks.visit)
    ) {
      void loadShops(brand, mapBoundsRef.current, true, undefined, false, true);
    }
  }, [ready, marksReady, marks, brand, interest, visitFilter, loadShops]);

  function changeInterest(value: InterestFilter | "all") {
    const next = value === "all" ? undefined : value;
    if (interestRef.current === next) return;
    manualMapFocus.current = true;
    searchAtLocation.current = false;
    setResolvingInitialArea(false);
    interestRef.current = next;
    setInterest(next);
    const url = new URL(window.location.href);
    if (next) url.searchParams.set("interest", next);
    else url.searchParams.delete("interest");
    window.history.replaceState(window.history.state, "", url);
    void loadShops(brand, mapBoundsRef.current, true);
  }

  function changeVisitFilter(value: VisitFilter) {
    if (visitFilterRef.current === value) return;
    manualMapFocus.current = true;
    searchAtLocation.current = false;
    setResolvingInitialArea(false);
    visitFilterRef.current = value;
    setVisitFilter(value);
    const url = new URL(window.location.href);
    if (value === "all") url.searchParams.delete("visit_filter");
    else url.searchParams.set("visit_filter", value);
    window.history.replaceState(window.history.state, "", url);
    loadedAreaKey.current = undefined;
    void loadShops(brand, mapBoundsRef.current, true);
  }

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
          reportError(errorMessage(e, "検索できませんでした"));
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [query, reportError, searchLatitude, searchLongitude]);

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
        reportError(errorMessage(e, "検索できませんでした"));
    } finally {
      if (seq === searchSequence.current) setLoadingMoreSearchShops(false);
    }
  }
  function chooseBrand(value: MapBrand | null) {
    const mobile = window.matchMedia("(max-width: 800px)").matches;
    if (value && mobile) {
      searchInputRef.current?.blur();
      setMobileSearchOpen(false);
      manualMapFocus.current = true;
      searchAtLocation.current = false;
      setResolvingInitialArea(false);
    }
    if (!value && mobile) {
      setMobileSheetSnap("peek");
      if (!mobileSearchOpen) searchToggleRef.current?.focus();
    }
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
    if (value) revealMobileResults("half");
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
        setMobileSheetSnap(brand ? "half" : "peek");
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

  function chooseBrandFromShop(value: MapBrand) {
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
    visitFilterRef.current = "all";
    setVisitFilter("all");
    interestRef.current = undefined;
    setInterest(undefined);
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
    url.searchParams.delete("visit_filter");
    url.searchParams.delete("interest");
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
    if (commentShop && commentShop.id !== shop.id) {
      commentAnchorRef.current = null;
      setCommentShop(shop);
    }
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
  const returnPathForShop = useCallback(
    (shopId: string) =>
      mapReturnPath({
        brandId: brand?.id,
        shopId,
        region,
        visitFilter,
        interest,
      }),
    [brand?.id, region, visitFilter, interest],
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

  function closeMobileSearchOnFocusOut(event: ReactFocusEvent<HTMLDivElement>) {
    const nextTarget = event.relatedTarget;
    if (
      nextTarget instanceof HTMLElement &&
      nextTarget.closest(".map-search-toggle, .shop-detail-comment-panel")
    )
      return;
    if (
      !(nextTarget instanceof Node) ||
      !event.currentTarget.contains(nextTarget)
    )
      setMobileSearchOpen(false);
  }

  const regionLabel = region ? region.city || region.prefecture : undefined;
  const brandResult = brand && (
    <div key={brand.id} className="map-brand-result">
      <BrandCardArt brewery={brand.breweries} />
      <div className="map-brand-result-copy">
        <div className="map-brand-result-name">
          <strong>{brand.name}</strong>
          {brand.registration_status === "pending" && <span>申請中</span>}
        </div>
        <span role="status">
          {waitingForBrand
            ? areaSearchFailed
              ? "取扱店舗を取得できませんでした"
              : "取扱店舗を検索中…"
            : `取扱店舗 ${shopTotal.toLocaleString("ja-JP")}店`}
          {!waitingForBrand && shopTotal > mapShopLimit && (
            <span className="map-brand-result-limit">
              （{mapShopLimit}店まで表示）
            </span>
          )}
        </span>
      </div>
      <button
        type="button"
        aria-label={`${brand.name}の絞り込みを解除`}
        onClick={() => chooseBrand(null)}
      >
        <X size={19} aria-hidden="true" />
      </button>
    </div>
  );
  const activeFilters = (brand ||
    regionLabel ||
    visitFilter !== "all" ||
    interest) && (
    <div className="active-search-filter">
      {brand && (
        <MapFilterChip
          className="map-brand-filter-chip"
          label={brand.name}
          pending={brand.registration_status === "pending"}
          onRemove={() => chooseBrand(null)}
        />
      )}
      {regionLabel && (
        <MapFilterChip
          label={regionLabel}
          removeLabel={`${regionLabel}の地域フィルタを解除`}
          onRemove={() => chooseRegion()}
        />
      )}
      {visitFilter !== "all" && (
        <MapFilterChip
          label={visitFilterOptions[visitFilter]}
          onRemove={() => changeVisitFilter("all")}
        />
      )}
      {interest && (
        <MapFilterChip
          label={interestFilterOptions[interest]}
          onRemove={() => changeInterest("all")}
        />
      )}
    </div>
  );
  const resultsHeading = brand
    ? `「${brand.name}」を扱う酒屋`
    : interest
      ? interestFilterOptions[interest]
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
            <div
              ref={shopListRef}
              id="map-shop-list"
              className="shop-list"
              aria-live="polite"
            >
              {visibleShops.map((s) => {
                const preview = listBrands[s.id];
                const expanded = expandedBrandShop === s.id;
                const regularBrands = expanded
                  ? (allListBrands[s.id] ?? preview?.brands)
                  : preview?.brands;
                const matches = s.matched_brands;
                const displayedBrands = matches?.length
                  ? [
                      ...matches,
                      ...(regularBrands ?? []).filter(
                        (item) => !marks.brand.has(item.id),
                      ),
                    ].slice(0, expanded ? undefined : 10)
                  : regularBrands;
                return (
                  <ShopListCard
                    key={s.id}
                    brandCount={shopBrandTotals[s.id]}
                    brands={displayedBrands}
                    commentOpen={openComment === s.id}
                    commentCount={commentCounts[s.id] ?? 0}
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
                    shop={{ ...s, ...cardDetails[s.id] }}
                    shopHref={shopPagePath(s.id)}
                  />
                );
              })}
              {resultShops.length === 0 && (
                <div className="empty">
                  {resolvingInitialArea ? (
                    <LocateFixed size={32} />
                  ) : (
                    <NavigationIcon name="shop" size={32} />
                  )}
                  <h3>
                    {waitingForBrand
                      ? areaSearchFailed
                        ? "取扱店舗を読み込めませんでした"
                        : "取扱店舗を探しています"
                      : resolvingInitialArea
                      ? "現在地周辺の酒屋を探しています"
                      : ready
                        ? !brand && !interest && visitFilter === "all"
                          ? "このエリアの酒屋はまだありません"
                          : "条件に合う酒屋がありません"
                        : "酒屋との出会いは、ここから。"}
                  </h3>
                  {!waitingForBrand && (
                    <p>
                      {resolvingInitialArea
                        ? "位置情報を確認しています。"
                        : ready
                          ? !brand && !interest && visitFilter === "all"
                            ? "地図を動かしてエリアを広げるか、知っている酒屋を登録してみましょう。"
                            : "地図を動かすか、絞り込みを変更してください。"
                          : "接続設定後、銘柄を検索したり、酒屋での発見を記録できます。"}
                    </p>
                  )}
                </div>
              )}
              {visibleShops.length < resultShops.length && (
                <div className="shop-list-more">
                  <button
                    type="button"
                    className="button ghost"
                    onClick={() =>
                      setVisibleShopLimit((current) => current + shopsPerPage)
                    }
                  >
                    もっと表示（残り{resultShops.length - visibleShops.length}店）
                  </button>
                </div>
              )}
              <div className="mobile-map-footer">
                <p>みんなで作る酒屋マップ</p>
              </div>
            </div>
            <a
              href={masterRegistrationHref(
                "shop",
                mapReturnPath({
                  brandId: brand?.id,
                  shopId: selected ?? undefined,
                  region,
                  visitFilter,
                  interest,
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
            shops={resultShops}
            visitedShopIds={marks.visit}
            interestedShopIds={marks.shop}
            brandTotals={shopBrandTotals}
            selected={selected}
            highlighted={focusedShop}
            onSelect={(id) => {
              if (id === selected) {
                prepareShopNavigation(id);
                navigateMapPage(shopPagePath(id));
                return;
              }
              const shop = shops.find((item) => item.id === id);
              if (shop) selectShop(shop, true, true, false);
            }}
            onBounds={handleMapBounds}
            center={center}
            initialZoom={initialMapTarget.initialZoom}
            targetZoom={targetZoom}
            onViewChange={handleMapViewChange}
            preserveZoom={preserveMapZoom}
            mobileSelectionOffsetY={brand ? 112 : 56}
          />
          <div className="map-search-controls">
            <div className="map-control-row">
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
                {brandResult}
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
                    commentCounts={commentCounts}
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
                        reportError(
                          "現在地を取得できませんでした。地図からエリアを選んでください。",
                        ),
                    )
                  }
                >
                  <LocateFixed size={22} />
                </button>
                {(hasSession || interest || visitFilter !== "all") && (
                  <>
                    <MapMarkFilter
                      kind="visit"
                      options={visitFilterOptions}
                      value={visitFilter}
                      onSelect={changeVisitFilter}
                    />
                    <MapMarkFilter
                      kind="interest"
                      options={interestFilterOptions}
                      value={interest ?? "all"}
                      onSelect={changeInterest}
                    />
                  </>
                )}
              </div>
            </div>
            {(resolvingInitialArea ||
              (busy && (!waitingForBrand || mobileSearchOpen)) ||
              areaSearchFailed) && (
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
      {commentShop && (
        <ShopCommentPanelLoader
          key={commentShop.id}
          shop={commentShop}
          onClose={closeComment}
        />
      )}
    </main>
  );
}
