"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { PostForm } from "@/components/post-form";
import { NavigationIcon } from "@/components/navigation-icon";
import { PostPageHeader } from "@/components/post-page-header";
import { HomeRedirect } from "@/components/home-redirect";
import { ToastOnMount } from "@/components/toast-provider";
import {
  errorMessage,
  fetchJson,
  isAbortError,
  isMissingPageError,
} from "@/lib/client";
import type { PostShop, PostShopRelation, ShopBrandStatus } from "@/lib/types";

type PostData = {
  shop: PostShop;
  shopRelations: PostShopRelation[];
  copyAllowed: boolean;
  admin: boolean;
  commentCount: number | null;
};

export function PostPageLoader() {
  const searchParams = useSearchParams();
  const shopId = searchParams.get("shop_id") ?? "";
  const [data, setData] = useState<
    (PostData & { relationStatuses: Map<string, ShopBrandStatus> }) | null
  >(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(Boolean(shopId));
  const [missing, setMissing] = useState(false);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      if (!shopId) return;
      setLoading(true);
      setError("");
      setMissing(false);
      try {
        const result = await fetchJson<PostData>(
          `/api/shops/${shopId}/post-data`,
          { cache: "no-store", signal },
          "取扱情報を取得できませんでした",
        );
        setData({
          ...result,
          relationStatuses: new Map(
            result.shopRelations.map(({ brand_id, status }) => [
              brand_id,
              status,
            ]),
          ),
        });
      } catch (reason) {
        if (isAbortError(reason)) return;
        if (isMissingPageError(reason)) {
          setMissing(true);
          return;
        }
        setError(errorMessage(reason, "取扱情報を取得できませんでした"));
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [shopId],
  );

  useEffect(() => {
    setData(null);
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  function updateRelationStatus(
    brandId: string,
    status: ShopBrandStatus | null,
  ) {
    setData((current) => {
      if (!current || current.shop.id !== shopId) return current;
      const relationStatuses = new Map(current.relationStatuses);
      if (status) relationStatuses.set(brandId, status);
      else relationStatuses.delete(brandId);
      return {
        ...current,
        relationStatuses,
        shopRelations: status
          ? current.shopRelations
          : current.shopRelations.filter(
              (relation) => relation.brand_id !== brandId,
            ),
      };
    });
  }

  function updateBrandInfoRequest(shopId: string, enabled: boolean) {
    setData((current) =>
      current?.shop.id === shopId
        ? { ...current, shop: { ...current.shop, seeking_brand_info: enabled } }
        : current,
    );
  }

  if (missing) return <HomeRedirect />;
  if (!shopId)
    return (
      <main id="main" className="page narrow">
        <h1>酒屋を選んで取扱情報を変更</h1>
        <p className="notice">
          地図から酒屋を開き、「取扱状況を変更」を選んでください。
        </p>
        <Link href="/" className="button">
          <NavigationIcon name="map" />
          地図から酒屋を探す
        </Link>
      </main>
    );

  return (
    <main id="main" className="page post-page">
      {(!data || !data.shop.is_active) && (
        <PostPageHeader shopId={shopId} shop={data?.shop} />
      )}
      {loading && !data && <p className="muted">取扱情報を読み込んでいます…</p>}
      {error && (
        <div className="card empty">
          <ToastOnMount message={error} tone="error" />
          <button
            className="button small"
            type="button"
            disabled={loading}
            onClick={() => void load()}
          >
            再読み込み
          </button>
        </div>
      )}
      {data &&
        (!data.shop.is_active ? (
          <p className="notice">この酒屋は無効化されています。</p>
        ) : (
          <PostForm
            key={data.shop.id}
            shop={data.shop}
            initialCommentCount={data.commentCount}
            shopRelations={data.shopRelations}
            relationStatuses={data.relationStatuses}
            onRelationStatusChange={updateRelationStatus}
            onReloadRelations={load}
            copyAllowed={data.copyAllowed}
            admin={data.admin}
            onBrandInfoRequestChange={updateBrandInfoRequest}
          />
        ))}
    </main>
  );
}
