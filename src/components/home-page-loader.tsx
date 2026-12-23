"use client";

import { useEffect, useMemo, useState } from "react";
import { Home } from "@/components/home";
import { HomeRedirect } from "@/components/home-redirect";
import { loadMapShops } from "@/lib/map-shop-search";
import { ReadCache } from "@/lib/read-cache";
import {
  errorMessage,
  fetchJson,
  isAbortError,
  isMissingPageError,
} from "@/lib/client";
import {
  mapViewForShops,
  parseMapView,
  readSessionMapView,
  type MapRegion,
  type MapView,
} from "@/lib/map-view";
import type { Brand, Shop } from "@/lib/types";

type ExploreContext = {
  brand: Brand | null;
  shop: Shop | null;
  error?: string;
};
const contextCache = new ReadCache<ExploreContext>(60_000, 24);

export function HomePageLoader({
  ready,
  query,
}: {
  ready: boolean;
  query: string;
}) {
  const [initialParams] = useState(() =>
    Object.fromEntries(new URLSearchParams(query)),
  );
  const urlMapView = useMemo(
    () => parseMapView(initialParams),
    [initialParams],
  );
  const [savedMapView, setSavedMapView] = useState<MapView | null | undefined>(
    undefined,
  );
  const brandId = initialParams.brand_id ?? "";
  const shopId = initialParams.shop_id ?? "";
  const prefecture = initialParams.map_prefecture;
  const regionPrefecture = initialParams.region_prefecture;
  const region: MapRegion | undefined = regionPrefecture
    ? {
        prefecture: regionPrefecture,
        city: initialParams.region_city || undefined,
      }
    : undefined;
  const contextQuery = useMemo(() => {
    const query = new URLSearchParams();
    if (brandId) query.set("brand_id", brandId);
    if (shopId) query.set("shop_id", shopId);
    return query.toString();
  }, [brandId, shopId]);
  const [context, setContext] = useState<ExploreContext | null>(
    contextQuery ? null : { brand: null, shop: null },
  );
  const [loadError, setLoadError] = useState("");
  const [missing, setMissing] = useState(false);
  const regionalParams = new URLSearchParams();
  if (region || (brandId && prefecture && !shopId)) {
    regionalParams.set("prefecture", region?.prefecture ?? prefecture);
    if (brandId) regionalParams.set("brand_id", brandId);
    if (region?.city) regionalParams.set("city", region.city);
  }
  const regionalQuery = regionalParams.toString();
  const [regionalSearch, setRegionalSearch] = useState<{
    results?: { shops: Shop[]; total: number };
    error?: string;
  }>();

  useEffect(() => {
    setSavedMapView(readSessionMapView() ?? null);
  }, []);

  useEffect(() => {
    if (!regionalQuery) return;
    const controller = new AbortController();
    const fallback = "この地域の酒屋を取得できませんでした";
    void loadMapShops(regionalQuery, controller.signal, fallback)
      .then((results) => {
        if (!controller.signal.aborted) setRegionalSearch({ results });
      })
      .catch((reason) => {
        if (!controller.signal.aborted)
          setRegionalSearch({ error: errorMessage(reason, fallback) });
      });
    return () => controller.abort();
  }, [regionalQuery]);

  useEffect(() => {
    if (!contextQuery) {
      setContext({ brand: null, shop: null });
      setLoadError("");
      return;
    }
    const controller = new AbortController();
    setContext(null);
    setLoadError("");
    void contextCache
      .read(contextQuery, controller.signal, () =>
        fetchJson<ExploreContext>(
          `/api/explore-context?${contextQuery}`,
          { cache: "no-store", signal: controller.signal },
          "表示条件を読み込めませんでした",
        ),
      )
      .then((data) => {
        if (!controller.signal.aborted) setContext(data);
      })
      .catch((reason) => {
        if (isAbortError(reason)) return;
        if (isMissingPageError(reason)) {
          setMissing(true);
          return;
        }
        setLoadError(errorMessage(reason, "表示条件を読み込めませんでした"));
        setContext({ brand: null, shop: null });
      });
    return () => controller.abort();
  }, [contextQuery]);

  if (missing) return <HomeRedirect />;
  if (
    !context ||
    (regionalQuery && !regionalSearch) ||
    (!urlMapView && savedMapView === undefined)
  )
    return <main id="main" className="explore" />;

  const initialArea =
    region || context.brand ? regionalSearch?.results : undefined;
  return (
    <Home
      initialBrand={context.brand}
      initialShop={context.shop}
      initialArea={initialArea}
      initialRegion={region}
      initialMapView={
        urlMapView ??
        (initialArea && mapViewForShops(initialArea.shops)) ??
        savedMapView ??
        undefined
      }
      ready={ready}
      initialError={
        loadError || regionalSearch?.error || initialParams.error || undefined
      }
    />
  );
}
