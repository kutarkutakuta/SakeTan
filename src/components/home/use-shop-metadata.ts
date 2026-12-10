"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { errorMessage, fetchJson } from "@/lib/client";
import type { Brand, Shop, ShopCommentSummary } from "@/lib/types";

export type ShopBrandPreview = { brands: Brand[]; total: number };

export function useShopMetadata(
  visibleShops: Shop[],
  mapShops: Shop[],
  setError: Dispatch<SetStateAction<string>>,
  commentShops: Shop[] = visibleShops,
) {
  const [brandPreviews, setBrandPreviews] = useState<
    Record<string, ShopBrandPreview>
  >({});
  const [allBrands, setAllBrands] = useState<Record<string, Brand[]>>({});
  const [expandedShopId, setExpandedShopId] = useState<string | null>(null);
  const [loadingShopId, setLoadingShopId] = useState<string | null>(null);
  const [commentSummaries, setCommentSummaries] = useState<
    Record<string, ShopCommentSummary>
  >({});
  const [commentRevision, setCommentRevision] = useState(0);
  const refreshCommentSummaries = useCallback(
    () => setCommentRevision((revision) => revision + 1),
    [],
  );
  const [brandTotals, setBrandTotals] = useState<Record<string, number>>({});
  const lastBrandTotals = useRef<Record<string, number>>({});
  const commentShopIds = Array.from(
    new Set(commentShops.map((shop) => shop.id)),
  )
    .sort()
    .join(",");
  const previewShopIds = visibleShops
    .map((shop) => shop.id)
    .sort()
    .join(",");
  const brandTotalShopIds = Array.from(
    new Set([...mapShops, ...commentShops].map((shop) => shop.id)),
  )
    .sort()
    .join(",");

  useEffect(() => {
    const abort = new AbortController();
    const ids = previewShopIds ? previewShopIds.split(",") : [];
    if (!ids.length) {
      setBrandPreviews({});
      return () => abort.abort();
    }
    setBrandPreviews({});
    void fetchInChunks<ShopBrandPreview>(
      ids,
      (chunk) => `/api/shops/brands?ids=${encodeURIComponent(chunk.join(","))}`,
      abort.signal,
    )
      .then(setBrandPreviews)
      .catch((reason) => {
        if (!abort.signal.aborted)
          setError(errorMessage(reason, "取扱銘柄を取得できませんでした"));
      });
    return () => abort.abort();
  }, [previewShopIds, setError]);

  useEffect(() => {
    const abort = new AbortController();
    const ids = commentShopIds ? commentShopIds.split(",") : [];
    if (!ids.length) {
      setCommentSummaries({});
      return () => abort.abort();
    }
    void fetchInChunks<ShopCommentSummary>(
      ids,
      (chunk) =>
        `/api/shops/comments?ids=${encodeURIComponent(chunk.join(","))}`,
      abort.signal,
    )
      .then((summaries) => {
        if (!abort.signal.aborted) setCommentSummaries(summaries);
      })
      .catch((reason) => {
        if (!abort.signal.aborted)
          setError(errorMessage(reason, "最新コメントを取得できませんでした"));
      });
    return () => abort.abort();
  }, [commentRevision, commentShopIds, setError]);

  useEffect(() => {
    const abort = new AbortController();
    const ids = brandTotalShopIds ? brandTotalShopIds.split(",") : [];
    const retained: Record<string, number> = {};
    const missingIds = [];
    for (const id of ids) {
      const total = lastBrandTotals.current[id];
      if (total === undefined) missingIds.push(id);
      else retained[id] = total;
    }
    lastBrandTotals.current = retained;
    setBrandTotals(retained);
    if (!missingIds.length) return;
    void fetchInChunks<number>(
      missingIds,
      (chunk) =>
        `/api/shops/brand-totals?ids=${encodeURIComponent(chunk.join(","))}`,
      abort.signal,
      500,
    )
      .then((totals) => {
        if (abort.signal.aborted) return;
        const merged = { ...retained, ...totals };
        lastBrandTotals.current = merged;
        setBrandTotals(merged);
      })
      .catch((reason) => {
        if (!abort.signal.aborted)
          setError(errorMessage(reason, "取扱銘柄数を取得できませんでした"));
      });
    return () => abort.abort();
  }, [brandTotalShopIds, setError]);

  const toggleBrands = useCallback(
    async (shopId: string) => {
      if (expandedShopId === shopId) {
        setExpandedShopId(null);
        return;
      }
      if (allBrands[shopId]) {
        setExpandedShopId(shopId);
        return;
      }
      setLoadingShopId(shopId);
      setError("");
      try {
        const data = await fetchJson<Brand[]>(
          `/api/shops/${shopId}/brands`,
          undefined,
          "取扱銘柄を取得できませんでした",
        );
        setAllBrands((current) => ({ ...current, [shopId]: data }));
        setExpandedShopId(shopId);
      } catch (reason) {
        setError(errorMessage(reason, "取扱銘柄を取得できませんでした"));
      } finally {
        setLoadingShopId((current) => (current === shopId ? null : current));
      }
    },
    [allBrands, expandedShopId, setError],
  );

  const collapseBrands = useCallback(() => setExpandedShopId(null), []);

  return {
    allBrands,
    brandTotals,
    brandPreviews,
    collapseBrands,
    expandedShopId,
    commentSummaries,
    refreshCommentSummaries,
    loadingShopId,
    toggleBrands,
  };
}

async function fetchInChunks<T>(
  ids: string[],
  endpoint: (ids: string[]) => string,
  signal: AbortSignal,
  chunkSize = 50,
) {
  const chunks = Array.from(
    { length: Math.ceil(ids.length / chunkSize) },
    (_, index) => ids.slice(index * chunkSize, (index + 1) * chunkSize),
  );
  const parts = await Promise.all(
    chunks.map(async (chunk) => {
      return fetchJson<Record<string, T>>(
        endpoint(chunk),
        { signal },
        "情報を取得できませんでした",
      );
    }),
  );
  return Object.assign({}, ...parts) as Record<string, T>;
}
