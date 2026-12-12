"use client";

import { useEffect, useMemo, useState } from "react";
import { loadDirectoryCatalog } from "@/lib/directory-catalog";
import { sortBrands } from "@/lib/brand-index";
import {
  directoryLabels,
  directoryMatchingBrands,
  type DirectoryItem,
} from "@/lib/directory-index";
import { loadBrandShopCounts, loadBrandShops } from "@/lib/brand-shops";
import { loadBreweryBrands, type BreweryBrand } from "@/lib/brewery-brands";
import { errorMessage, fetchJson } from "@/lib/client";
import { supabase } from "@/lib/supabase/browser";
import type { Brand, EntityType } from "@/lib/types";

export function useDirectoryCatalog(type: EntityType) {
  const [items, setItems] = useState<DirectoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void loadDirectoryCatalog(type, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setItems(result);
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
    items,
    loading,
    error,
    retry: () => setRevision((value) => value + 1),
  };
}

export function useDirectoryBrandFilter(brandId?: string) {
  const [state, setState] = useState<{
    id: string;
    name?: string;
    shopIds?: ReadonlySet<string>;
    error?: string;
  }>();
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!brandId) return;
    const controller = new AbortController();
    const { signal } = controller;
    void (async () => {
      const db = await supabase();
      if (!db) throw new Error("接続先が設定されていません");
      const { data, error } = await db
        .from("brands")
        .select("name")
        .eq("id", brandId)
        .eq("is_active", true)
        .in("registration_status", ["approved", "pending"])
        .abortSignal(signal)
        .maybeSingle();
      if (error) throw error;
      if (signal.aborted) return;
      const shops = data ? await loadBrandShops(db, brandId, signal) : [];
      if (!signal.aborted) {
        setState({
          id: brandId,
          name: data?.name,
          shopIds: new Set(shops.map((shop) => shop.id)),
        });
      }
    })().catch((reason) => {
      if (!signal.aborted)
        setState({
          id: brandId,
          error: errorMessage(reason, "取扱店舗を取得できませんでした"),
        });
    });
    return () => controller.abort();
  }, [brandId, revision]);

  const result = state?.id === brandId ? state : undefined;
  return {
    ...result,
    loading: Boolean(brandId && !result),
    retry: () => {
      setState(undefined);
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
  shop: "取扱銘柄数を取得できませんでした",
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
    if (!relatedIds) return;
    const controller = new AbortController();
    void (async () => {
      let counts: Record<string, number> = {};
      let brands: Record<string, BreweryBrand[]> = {};
      if (type === "shop") {
        const shopIds = relatedIds.split(",");
        const batchSize = 500;
        for (let offset = 0; offset < shopIds.length; offset += batchSize) {
          const batch = shopIds.slice(offset, offset + batchSize).join(",");
          Object.assign(
            counts,
            await fetchJson<Record<string, number>>(
              `/api/shops/brand-totals?ids=${encodeURIComponent(batch)}`,
              { signal: controller.signal },
              relatedErrors[type],
            ),
          );
        }
      } else {
        const db = await supabase();
        if (!db) throw new Error("接続先が設定されていません");
        if (type === "brewery")
          brands = await loadBreweryBrands(
            db,
            relatedIds.split(","),
            controller.signal,
          );
        else
          counts = await loadBrandShopCounts(
            db,
            relatedIds.split(","),
            controller.signal,
          );
      }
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
    loading: Boolean(key && data.key !== key),
    retry: () => {
      setData({ ...emptyRelatedData, key: "" });
      setRevision((value) => value + 1);
    },
  };
}
