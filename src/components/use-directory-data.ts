"use client";

import { useEffect, useState } from "react";
import { loadDirectoryPage } from "@/lib/directory-catalog";
import { directoryLabels, type DirectoryFilters } from "@/lib/directory-index";
import { loadBreweryBrands, type BreweryBrand } from "@/lib/brewery-brands";
import { errorMessage } from "@/lib/client";
import { ReadCache } from "@/lib/read-cache";
import { usePersonalMarks } from "./personal-marks";
import { useDataRevision } from "@/components/use-data-revision";
import { supabase } from "@/lib/supabase/browser";
import type { EntityType } from "@/lib/types";

export function useDirectoryCatalog(
  type: EntityType,
  filters: DirectoryFilters,
) {
  const [data, setData] = useState<{
    type: EntityType;
    filters: DirectoryFilters;
    result?: Awaited<ReturnType<typeof loadDirectoryPage>>;
    error?: string;
  }>();
  const [revision, setRevision] = useState(0);
  const dataRevision = useDataRevision();
  const { marks } = usePersonalMarks();
  const interested =
    filters.interested && type !== "brewery" ? marks[type] : undefined;
  const current =
    data?.type === type && data.filters === filters ? data : undefined;

  useEffect(() => {
    const controller = new AbortController();
    const load = () => {
      void loadDirectoryPage(type, filters, controller.signal, revision > 0)
        .then((result) => {
          if (!controller.signal.aborted) setData({ type, filters, result });
        })
        .catch((reason) => {
          if (!controller.signal.aborted)
            setData({
              type,
              filters,
              error: errorMessage(
                reason,
                directoryLabels[type] + "一覧を取得できませんでした",
              ),
            });
        });
    };
    const timer = window.setTimeout(load, filters.query.trim() ? 180 : 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [type, filters, revision, dataRevision, interested]);

  return {
    result: current?.result,
    loading: !current,
    error: current?.error,
    retry: () => {
      setData(undefined);
      setRevision((value) => value + 1);
    },
  };
}

type RelatedData = {
  brands: Record<string, BreweryBrand[]>;
  error: string;
};
const emptyRelatedData: RelatedData = { brands: {}, error: "" };
const relatedDataCache = new ReadCache<RelatedData["brands"]>(60_000, 12);

export function useDirectoryBreweryBrands(ids: string[]) {
  const key = [...new Set(ids)].sort().join(",");
  const [data, setData] = useState<RelatedData & { key: string }>({
    ...emptyRelatedData,
    key: "",
  });
  const [revision, setRevision] = useState(0);
  const dataRevision = useDataRevision();
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    void relatedDataCache
      .read(
        key,
        controller.signal,
        async () => {
          const db = await supabase();
          if (!db) throw new Error("接続先が設定されていません");
          return loadBreweryBrands(db, key.split(","), controller.signal);
        },
        revision > 0,
      )
      .then((brands) => {
        if (!controller.signal.aborted) setData({ key, brands, error: "" });
      })
      .catch((reason) => {
        if (!controller.signal.aborted)
          setData({
            ...emptyRelatedData,
            key,
            error: errorMessage(reason, "酒蔵の銘柄を取得できませんでした"),
          });
      });
    return () => controller.abort();
  }, [key, revision, dataRevision]);
  return {
    ...(data.key === key ? data : emptyRelatedData),
    retry: () => {
      setData({ ...emptyRelatedData, key: "" });
      setRevision((value) => value + 1);
    },
  };
}
