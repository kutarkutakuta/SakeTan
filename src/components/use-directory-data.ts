"use client";

import { useEffect, useMemo, useState } from "react";
import {
  loadBrewerySearchBrands,
  loadDirectoryCatalog,
  loadRankedDirectory,
  loadShopDirectory,
} from "@/lib/directory-catalog";
import { sortBrands } from "@/lib/brand-index";
import {
  directoryBreweryBrandMatches,
  directoryLabels,
  directoryMatchingBrands,
  type DirectoryItem,
} from "@/lib/directory-index";
import { loadBrandShopCounts, loadBrandShops } from "@/lib/brand-shops";
import { loadBreweryBrands, type BreweryBrand } from "@/lib/brewery-brands";
import { errorMessage } from "@/lib/client";
import { ReadCache } from "@/lib/read-cache";
import { useDataRevision } from "@/components/use-data-revision";
import { supabase } from "@/lib/supabase/browser";
import type { Brand, Brewery, EntityType } from "@/lib/types";
export function useDirectoryCatalog(type: EntityType) {
  const [catalog, setCatalog] = useState<{
    items: DirectoryItem[];
    counts: Record<string, number>;
    breweryCounts?: Record<string, number>;
  }>({ items: [], counts: {} });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const dataRevision = useDataRevision();
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    const request =
      type === "shop"
        ? loadShopDirectory(controller.signal, revision > 0)
        : loadRankedDirectory(type, controller.signal, revision > 0);
    void request
      .then((result) => {
        if (!controller.signal.aborted) setCatalog(result);
      })
      .catch((reason) => {
        if (!controller.signal.aborted)
          setError(
            errorMessage(
              reason,
              `${directoryLabels[type]}一覧を取得できませんでした`,
            ),
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [type, revision, dataRevision]);
  return {
    ...catalog,
    loading,
    error,
    retry: () => setRevision((value) => value + 1),
  };
}

export function useDirectoryBrandFilter(
  brandId: string | undefined,
  type: EntityType,
) {
  const key = brandId ? `${type}:${brandId}` : undefined;
  const [results, setResults] = useState<
    Record<
      string,
      {
        name?: string;
        breweryId?: string;
        shopIds?: ReadonlySet<string>;
        error?: string;
      }
    >
  >({});
  const result = key ? results[key] : undefined;
  const [revision, setRevision] = useState(0);
  const dataRevision = useDataRevision();
  useEffect(() => setResults({}), [dataRevision]);

  useEffect(() => {
    if (!brandId || !key || result) return;
    const controller = new AbortController();
    const { signal } = controller;
    void (async () => {
      const db = await supabase();
      if (!db) throw new Error("接続先が設定されていません");
      const [{ data, error }, shops] = await Promise.all([
        db
          .from("brands")
          .select("name,brewery_id")
          .eq("id", brandId)
          .eq("is_active", true)
          .in("registration_status", ["approved", "pending"])
          .abortSignal(signal)
          .maybeSingle(),
        type === "shop" ? loadBrandShops(db, brandId, signal) : undefined,
      ]);
      if (error) throw error;
      if (!signal.aborted)
        setResults((current) => ({
          ...current,
          [key]: {
            name: data?.name,
            breweryId: data?.brewery_id ?? undefined,
            shopIds: shops && new Set(data ? shops.map((shop) => shop.id) : []),
          },
        }));
    })().catch((reason) => {
      if (!signal.aborted)
        setResults((current) => ({
          ...current,
          [key]: {
            error: errorMessage(
              reason,
              type === "shop"
                ? "取扱店舗を取得できませんでした"
                : "銘柄の酒蔵を取得できませんでした",
            ),
          },
        }));
    });
    return () => controller.abort();
  }, [brandId, key, result, revision, type, dataRevision]);
  return {
    ...result,
    loading: Boolean(brandId && !result),
    retry: () => {
      if (!key) return;
      setResults((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      });
      setRevision((value) => value + 1);
    },
  };
}

export function useDirectoryBrandSuggestions(query?: string) {
  const enabled = Boolean(query?.trim());
  const [catalog, setCatalog] = useState<Brand[]>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const dataRevision = useDataRevision();
  useEffect(() => setCatalog(undefined), [dataRevision]);

  useEffect(() => {
    if (!enabled || catalog) return;
    const controller = new AbortController();
    setError("");
    void loadDirectoryCatalog(
      "brand",
      controller.signal,
      undefined,
      revision > 0,
    )
      .then((brands) => {
        if (!controller.signal.aborted) setCatalog(brands);
      })
      .catch((reason) => {
        if (!controller.signal.aborted)
          setError(errorMessage(reason, "銘柄候補を取得できませんでした"));
      });
    return () => controller.abort();
  }, [catalog, enabled, revision, dataRevision]);

  const brands = useMemo(
    () =>
      query && catalog
        ? sortBrands(
            directoryMatchingBrands(catalog, query),
            "brand",
            query,
          ).slice(0, 8)
        : [],
    [catalog, query],
  );
  return {
    brands,
    error: enabled ? error : "",
    retry: () => setRevision((value) => value + 1),
  };
}

export function useDirectoryBreweryBrandSearch(
  query = "",
  breweries?: readonly Brewery[],
) {
  const enabled = Boolean(query.trim());
  const [brands, setBrands] =
    useState<Awaited<ReturnType<typeof loadBrewerySearchBrands>>>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const dataRevision = useDataRevision();
  useEffect(() => setBrands(undefined), [dataRevision]);

  useEffect(() => {
    if (!enabled || brands) return;
    const controller = new AbortController();
    void loadBrewerySearchBrands(controller.signal, revision > 0)
      .then((items) => {
        if (!controller.signal.aborted) setBrands(items);
      })
      .catch((reason) => {
        if (!controller.signal.aborted)
          setError(
            errorMessage(reason, "銘柄検索データを取得できませんでした"),
          );
      });
    return () => controller.abort();
  }, [enabled, brands, revision, dataRevision]);

  const matches = useMemo(() => {
    if (!enabled || !brands || !breweries) return;
    const byId = new Map(breweries.map((brewery) => [brewery.id, brewery]));
    const candidates = directoryBreweryBrandMatches(brands, query).flatMap(
      (brand) => {
        const brewery = byId.get(brand.brewery_id);
        return brewery ? [{ ...brand, breweries: brewery }] : [];
      },
    );
    return {
      breweryIds: new Set(candidates.map((brand) => brand.brewery_id)),
      suggestions: sortBrands(candidates, "brand", query).slice(0, 8),
    };
  }, [enabled, brands, breweries, query]);
  return {
    breweryIds: matches?.breweryIds,
    brands: matches?.suggestions ?? [],
    loading: enabled && !brands && !error,
    error: enabled ? error : "",
    retry: () => {
      setError("");
      setRevision((value) => value + 1);
    },
  };
}

type RelatedData = {
  counts: Record<string, number>;
  brands: Record<string, BreweryBrand[]>;
  error: string;
};
const emptyRelatedData: RelatedData = { counts: {}, brands: {}, error: "" };
const relatedDataCache = new ReadCache<RelatedData>(60_000, 12);
const relatedErrors = {
  brand: "取扱店舗数を取得できませんでした",
  brewery: "酒蔵の銘柄を取得できませんでした",
} as const;

export function useDirectoryRelatedData(type: EntityType, ids: string[]) {
  const relatedIds = [...new Set(ids)].sort().join(",");
  const key = relatedIds ? `${type}:${relatedIds}` : "";
  const [data, setData] = useState<RelatedData & { key: string }>({
    ...emptyRelatedData,
    key: "",
  });
  const [revision, setRevision] = useState(0);
  const dataRevision = useDataRevision();
  useEffect(() => {
    if (!relatedIds || type === "shop") return;
    const controller = new AbortController();
    void relatedDataCache
      .read(
        key,
        controller.signal,
        async () => {
          let counts: Record<string, number> = {};
          let brands: Record<string, BreweryBrand[]> = {};
          const db = await supabase();
          if (!db) throw new Error("接続先が設定されていません");
          const ids = relatedIds.split(",");
          if (type === "brewery")
            brands = await loadBreweryBrands(db, ids, controller.signal);
          else counts = await loadBrandShopCounts(db, ids, controller.signal);
          return { counts, brands, error: "" };
        },
        revision > 0,
      )
      .then((result) => {
        if (!controller.signal.aborted) setData({ key, ...result });
      })
      .catch((reason) => {
        if (!controller.signal.aborted)
          setData({
            ...emptyRelatedData,
            key,
            error: errorMessage(reason, relatedErrors[type]),
          });
      });
    return () => controller.abort();
  }, [relatedIds, key, type, revision, dataRevision]);
  return {
    ...(data.key === key ? data : emptyRelatedData),
    retry: () => {
      setData({ ...emptyRelatedData, key: "" });
      setRevision((value) => value + 1);
    },
  };
}
