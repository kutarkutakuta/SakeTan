"use client";

import { useEffect, useState } from "react";
import { BrandReviewActions } from "./brand-review-actions";
import { ToastOnMount } from "./toast-provider";
import { errorMessage, fetchJson } from "@/lib/client";
import type { BrandReviewItem } from "@/lib/types";

export function BrandReviewPanel({
  brandId,
  onReviewed,
  onSavingChange,
  showMerge,
}: {
  brandId: string;
  onReviewed: () => void;
  onSavingChange: (saving: boolean) => void;
  showMerge: boolean;
}) {
  const [brand, setBrand] = useState<BrandReviewItem | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void fetchJson<{ items: BrandReviewItem[]; admin: boolean }>(
      `/api/brand-statuses?id=${encodeURIComponent(brandId)}`,
      { signal: controller.signal, cache: "no-store" },
      "申請情報を取得できませんでした",
    )
      .then((data) => {
        if (controller.signal.aborted) return;
        if (!data.admin || !data.items[0])
          throw new Error("管理者権限と銘柄の状態を確認してください");
        setBrand(data.items[0]);
      })
      .catch((reason) => {
        if (!controller.signal.aborted)
          setError(errorMessage(reason, "申請情報を取得できませんでした"));
      });
    return () => controller.abort();
  }, [brandId]);
  return (
    <div className="brand-review-panel">
      {error ? (
        <>
          <ToastOnMount message={error} tone="error" />
          <p className="muted">申請情報を表示できません。</p>
        </>
      ) : !brand ? (
        <p role="status">申請情報を読み込んでいます…</p>
      ) : (
        <>
          {!showMerge && brand.registration_status === "pending" && (
            <p>
              <strong>{brand.name}</strong>
              <br />
              {brand.breweries?.name ? (
                <>酒蔵：{brand.breweries.name}</>
              ) : (
                <>
                  申請時の酒蔵名：{brand.requested_brewery_name || "記載なし"}
                </>
              )}
            </p>
          )}
          {brand.registration_status === "pending" && (
            <p>
              <strong>申請理由：</strong>
              {brand.application_reason || "記載なし"}
            </p>
          )}
          <BrandReviewActions
            brand={brand}
            onReviewed={onReviewed}
            onSavingChange={onSavingChange}
            showMerge={showMerge}
          />
        </>
      )}
    </div>
  );
}
