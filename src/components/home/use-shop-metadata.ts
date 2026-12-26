"use client";

import { useCallback, useEffect, useState } from "react";
import { errorMessage, fetchJson } from "@/lib/client";
import { getMutationRevision, ReadCache } from "@/lib/read-cache";
import { useDataRevision } from "@/components/use-data-revision";
import type { Brand, Shop } from "@/lib/types";
import type { ShopBrandPreview, ShopCardDetails } from "@/lib/shop-api";

const cardCache = new ReadCache<ShopCardDetails>(60_000, 500);
const previewCache = new ReadCache<ShopBrandPreview>(5 * 60_000, 500);
const commentCache = new ReadCache<number>(60_000, 1000);
const totalCache = new ReadCache<number>(60_000, 1000);
const allBrandsCache = new ReadCache<Brand[]>(60_000, 30);

const cardEndpoint = (ids: string[]) =>
  `/api/shops/cards?ids=${encodeURIComponent(ids.join(","))}`;
const previewEndpoint = (ids: string[]) =>
  `/api/shops/brands?ids=${encodeURIComponent(ids.join(","))}`;
const commentEndpoint = (ids: string[]) =>
  `/api/shops/comments?ids=${encodeURIComponent(ids.join(","))}`;
const totalEndpoint = (ids: string[]) =>
  `/api/shops/brand-totals?ids=${encodeURIComponent(ids.join(","))}`;

function useCachedShopMetadata<T>(
  shopIds: string,
  cache: ReadCache<T>,
  endpoint: (ids: string[]) => string,
  revision: number,
  reportError: (message: string) => void,
  fallback: string,
  chunkSize = 50,
) {
  const [values, setValues] = useState<Record<string, T>>({});
  useEffect(() => {
    const abort = new AbortController();
    const retained: Record<string, T> = {};
    const missingIds: string[] = [];
    for (const id of shopIds ? shopIds.split(",") : []) {
      const value = cache.get(id);
      if (value === undefined) missingIds.push(id);
      else retained[id] = value;
    }
    setValues(retained);
    if (!missingIds.length) return () => abort.abort();
    void fetchInChunks<T>(missingIds, endpoint, abort.signal, chunkSize)
      .then((result) => {
        if (abort.signal.aborted || revision !== getMutationRevision()) return;
        for (const [id, value] of Object.entries(result))
          cache.set(id, value, revision);
        setValues({ ...retained, ...result });
      })
      .catch((reason) => {
        if (!abort.signal.aborted) reportError(errorMessage(reason, fallback));
      });
    return () => abort.abort();
  }, [shopIds, cache, endpoint, revision, reportError, fallback, chunkSize]);
  return values;
}

export function useShopMetadata(
  visibleShops: Shop[],
  mapShops: Shop[],
  reportError: (message: string) => void,
  commentShops: Shop[] = visibleShops,
) {
  const [allBrands, setAllBrands] = useState<Record<string, Brand[]>>({});
  const [expandedShopId, setExpandedShopId] = useState<string | null>(null);
  const [loadingShopId, setLoadingShopId] = useState<string | null>(null);
  const mutationRevision = useDataRevision();
  const commentShopIds = Array.from(
    new Set(commentShops.map((shop) => shop.id)),
  )
    .sort()
    .join(",");
  const visibleShopIds = visibleShops
    .map((shop) => shop.id)
    .sort()
    .join(",");
  const brandTotalShopIds = Array.from(
    new Set([...mapShops, ...commentShops].map((shop) => shop.id)),
  )
    .sort()
    .join(",");

  const cardDetails = useCachedShopMetadata(
    visibleShopIds,
    cardCache,
    cardEndpoint,
    mutationRevision,
    reportError,
    "酒屋のリンクと画像を取得できませんでした",
  );
  const brandPreviews = useCachedShopMetadata(
    visibleShopIds,
    previewCache,
    previewEndpoint,
    mutationRevision,
    reportError,
    "取扱銘柄を取得できませんでした",
  );
  const commentCounts = useCachedShopMetadata(
    commentShopIds,
    commentCache,
    commentEndpoint,
    mutationRevision,
    reportError,
    "コメント件数を取得できませんでした",
  );
  const brandTotals = useCachedShopMetadata(
    brandTotalShopIds,
    totalCache,
    totalEndpoint,
    mutationRevision,
    reportError,
    "取扱銘柄数を取得できませんでした",
    500,
  );

  useEffect(() => {
    setAllBrands({});
    setExpandedShopId(null);
  }, [mutationRevision]);

  const toggleBrands = useCallback(
    async (shopId: string) => {
      if (expandedShopId === shopId) {
        setExpandedShopId(null);
        return;
      }
      const cached = allBrandsCache.get(shopId);
      if (cached !== undefined) {
        setAllBrands({ [shopId]: cached });
        setExpandedShopId(shopId);
        return;
      }
      setLoadingShopId(shopId);
      const revision = getMutationRevision();
      try {
        const data = await fetchJson<Brand[]>(
          `/api/shops/${shopId}/brands`,
          undefined,
          "取扱銘柄を取得できませんでした",
        );
        if (revision !== getMutationRevision()) return;
        allBrandsCache.set(shopId, data, revision);
        setAllBrands({ [shopId]: data });
        setExpandedShopId(shopId);
      } catch (reason) {
        reportError(errorMessage(reason, "取扱銘柄を取得できませんでした"));
      } finally {
        setLoadingShopId((current) => (current === shopId ? null : current));
      }
    },
    [expandedShopId, reportError],
  );

  const collapseBrands = useCallback(() => setExpandedShopId(null), []);

  return {
    allBrands,
    cardDetails,
    brandTotals,
    brandPreviews,
    collapseBrands,
    expandedShopId,
    commentCounts,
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
