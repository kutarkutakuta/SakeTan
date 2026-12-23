"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage, fetchJson, getMutationRevision } from "@/lib/client";
import type { Brand, Shop } from "@/lib/types";

export type ShopBrandPreview = { brands: Brand[]; total: number };

const previewCacheTtl = 5 * 60 * 1000;
const previewCacheLimit = 500;
const previewCache = new Map<
  string,
  { preview: ShopBrandPreview; expires: number }
>();
let previewCacheRevision = -1;

export function useShopMetadata(
  visibleShops: Shop[],
  mapShops: Shop[],
  reportError: (message: string) => void,
  commentShops: Shop[] = visibleShops,
) {
  const [brandPreviews, setBrandPreviews] = useState<
    Record<string, ShopBrandPreview>
  >({});
  const [allBrands, setAllBrands] = useState<Record<string, Brand[]>>({});
  const [expandedShopId, setExpandedShopId] = useState<string | null>(null);
  const [loadingShopId, setLoadingShopId] = useState<string | null>(null);
  const [commentCounts, setCommentCounts] = useState<Record<string, number>>(
    {},
  );
  const [commentRevision, setCommentRevision] = useState(0);
  const refreshCommentCounts = useCallback(
    () => setCommentRevision((revision) => revision + 1),
    [],
  );
  const [brandTotals, setBrandTotals] = useState<Record<string, number>>({});
  const mutationRevision = getMutationRevision();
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
    if (previewCacheRevision !== mutationRevision) {
      previewCache.clear();
      previewCacheRevision = mutationRevision;
    }
    const retained: Record<string, ShopBrandPreview> = {};
    const missingIds: string[] = [];
    const now = Date.now();
    for (const id of ids) {
      const cached = previewCache.get(id);
      if (cached && now < cached.expires) {
        retained[id] = cached.preview;
        // Keep recently used entries at the end of the cache.
        previewCache.delete(id);
        previewCache.set(id, cached);
      } else {
        previewCache.delete(id);
        missingIds.push(id);
      }
    }
    setBrandPreviews(retained);
    if (!missingIds.length) return () => abort.abort();
    void fetchInChunks<ShopBrandPreview>(
      missingIds,
      (chunk) => `/api/shops/brands?ids=${encodeURIComponent(chunk.join(","))}`,
      abort.signal,
    )
      .then((previews) => {
        if (
          abort.signal.aborted ||
          mutationRevision !== getMutationRevision()
        )
          return;
        const expires = Date.now() + previewCacheTtl;
        for (const [id, preview] of Object.entries(previews)) {
          previewCache.set(id, { preview, expires });
        }
        while (previewCache.size > previewCacheLimit) {
          const oldest = previewCache.keys().next().value;
          if (oldest === undefined) break;
          previewCache.delete(oldest);
        }
        setBrandPreviews({ ...retained, ...previews });
      })
      .catch((reason) => {
        if (!abort.signal.aborted)
          reportError(errorMessage(reason, "取扱銘柄を取得できませんでした"));
      });
    return () => abort.abort();
  }, [previewShopIds, reportError, mutationRevision]);

  useEffect(() => {
    const abort = new AbortController();
    const ids = commentShopIds ? commentShopIds.split(",") : [];
    if (!ids.length) {
      setCommentCounts({});
      return () => abort.abort();
    }
    void fetchInChunks<number>(
      ids,
      (chunk) =>
        `/api/shops/comments?ids=${encodeURIComponent(chunk.join(","))}`,
      abort.signal,
    )
      .then((counts) => {
        if (!abort.signal.aborted) setCommentCounts(counts);
      })
      .catch((reason) => {
        if (!abort.signal.aborted)
          reportError(
            errorMessage(reason, "コメント件数を取得できませんでした"),
          );
      });
    return () => abort.abort();
  }, [commentRevision, commentShopIds, reportError]);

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
          reportError(errorMessage(reason, "取扱銘柄数を取得できませんでした"));
      });
    return () => abort.abort();
  }, [brandTotalShopIds, reportError]);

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
      try {
        const data = await fetchJson<Brand[]>(
          `/api/shops/${shopId}/brands`,
          undefined,
          "取扱銘柄を取得できませんでした",
        );
        setAllBrands((current) => ({ ...current, [shopId]: data }));
        setExpandedShopId(shopId);
      } catch (reason) {
        reportError(errorMessage(reason, "取扱銘柄を取得できませんでした"));
      } finally {
        setLoadingShopId((current) => (current === shopId ? null : current));
      }
    },
    [allBrands, expandedShopId, reportError],
  );

  const collapseBrands = useCallback(() => setExpandedShopId(null), []);

  return {
    allBrands,
    brandTotals,
    brandPreviews,
    collapseBrands,
    expandedShopId,
    commentCounts,
    refreshCommentCounts,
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
