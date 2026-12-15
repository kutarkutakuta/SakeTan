"use client";

import { useEffect, useMemo, useState } from "react";
import {
  loadDirectoryCatalog,
  loadShopDirectory,
} from "@/lib/directory-catalog";
import { sortBrands } from "@/lib/brand-index";
import {
  directoryLabels,
  directoryMatchingBrands,
  type DirectoryItem,
} from "@/lib/directory-index";
import {
  loadBrandShopCounts,
  loadBrandShops,
  loadRankingTieCounts,
} from "@/lib/brand-shops";
import { loadBreweryBrands, type BreweryBrand } from "@/lib/brewery-brands";
import { errorMessage } from "@/lib/client";
import { supabase } from "@/lib/supabase/browser";
import type { Brand, EntityType } from "@/lib/types";
export function useDirectoryCatalog(type: EntityType) {
  const [catalog, setCatalog] = useState<{
    items: DirectoryItem[];
    counts: Record<string, number>;
  }>({ items: [], counts: {} });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    const request =
      type === "shop"
        ? loadShopDirectory(controller.signal, revision > 0)
        : loadDirectoryCatalog(type, controller.signal).then(async (items) => {
            const db = await supabase();
            if (!db) throw new Error("取扱店舗数の接続先が設定されていません");
            const rankedBrands = items.flatMap((item) =>
              "brewery_id" in item ? [item] : (item.ranked_brands ?? []),
            );
            return {
              items,
              counts: await loadRankingTieCounts(
                db,
                [rankedBrands],
                controller.signal,
              ),
            };
          });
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
  }, [type, revision]);
  return {
    ...catalog,
    loading,
    error,
    retry: () => setRevision((value) => value + 1),
  };
}

export function useDirectoryBrandFilter(brandId?: string) {
  const [results, setResults] = useState<
    Record<
      string,
      {
        name?: string;
        shopIds?: ReadonlySet<string>;
        error?: string;
      }
    >
  >({});
  const result = brandId ? results[brandId] : undefined;
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!brandId || result) return;
    const controller = new AbortController();
    const { signal } = controller;
    void (async () => {
      const db = await supabase();
      if (!db) throw new Error("接続先が設定されていません");
      const [{ data, error }, shops] = await Promise.all([
        db
          .from("brands")
          .select("name")
          .eq("id", brandId)
          .eq("is_active", true)
          .in("registration_status", ["approved", "pending"])
          .abortSignal(signal)
          .maybeSingle(),
        loadBrandShops(db, brandId, signal),
      ]);
      if (error) throw error;
      if (!signal.aborted)
        setResults((current) => ({
          ...current,
          [brandId]: {
            name: data?.name,
            shopIds: new Set(data ? shops.map((shop) => shop.id) : []),
          },
        }));
    })().catch((reason) => {
      if (!signal.aborted)
        setResults((current) => ({
          ...current,
          [brandId]: {
            error: errorMessage(reason, "取扱店舗を取得できませんでした"),
          },
        }));
    });
    return () => controller.abort();
  }, [brandId, result, revision]);
  return {
    ...result,
    loading: Boolean(brandId && !result),
    retry: () => {
      if (!brandId) return;
      setResults((current) => {
        const next = { ...current };
        delete next[brandId];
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

  useEffect(() => {
    if (!enabled || catalog) return;
    const controller = new AbortController();
    setError("");
    void loadDirectoryCatalog("brand", controller.signal)
      .then((brands) => {
        if (!controller.signal.aborted) setCatalog(brands);
      })
      .catch((reason) => {
        if (!controller.signal.aborted)
          setError(errorMessage(reason, "銘柄候補を取得できませんでした"));
      });
    return () => controller.abort();
  }, [catalog, enabled, revision]);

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

type RelatedData = {
  counts: Record<string, number>;
  brands: Record<string, BreweryBrand[]>;
  error: string;
};
const emptyRelatedData: RelatedData = { counts: {}, brands: {}, error: "" };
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
  useEffect(() => {
    if (!relatedIds || type === "shop") return;
    const controller = new AbortController();
    void (async () => {
      let counts: Record<string, number> = {};
      let brands: Record<string, BreweryBrand[]> = {};
      const db = await supabase();
      if (!db) throw new Error("接続先が設定されていません");
      const ids = relatedIds.split(",");
      if (type === "brewery")
        brands = await loadBreweryBrands(db, ids, controller.signal);
      else counts = await loadBrandShopCounts(db, ids, controller.signal);
      if (!controller.signal.aborted)
        setData({ key, counts, brands, error: "" });
    })().catch((reason) => {
      if (!controller.signal.aborted)
        setData({
          ...emptyRelatedData,
          key,
          error: errorMessage(reason, relatedErrors[type]),
        });
    });
    return () => controller.abort();
  }, [relatedIds, key, type, revision]);
  return {
    ...(data.key === key ? data : emptyRelatedData),
    retry: () => {
      setData({ ...emptyRelatedData, key: "" });
      setRevision((value) => value + 1);
    },
  };
}
