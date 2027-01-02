"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ChevronRight, Download } from "lucide-react";
import { NavigationIcon } from "./navigation-icon";
import {
  groupBrandShops,
  loadBrandShops,
  loadBreweryPdfShops,
  loadBreweryShops,
  type BrandShop,
} from "@/lib/brand-shops";
import { prefectures } from "@/lib/brand-index";
import { brandPrefectureMapPath } from "@/lib/map-view";
import { currentPrefecture } from "@/lib/current-prefecture";
import { supabase } from "@/lib/supabase/browser";
import { ShopCardArt } from "./shop-card-art";
import { ToastOnMount, useToast } from "./toast-provider";

export function BrandShopList({
  brandId,
  breweryId,
  breweryName,
  initialShops,
  revision = 0,
}: (
  | {
      brandId: string;
      breweryId?: never;
      breweryName?: never;
    }
  | {
      brandId?: never;
      breweryId: string;
      breweryName?: string;
    }
) & {
  initialShops?: BrandShop[];
  revision?: number;
}) {
  const id = useId();
  const { showToast } = useToast();
  const [shops, setShops] = useState<BrandShop[]>(initialShops ?? []);
  const [selectedPrefectures, setSelectedPrefectures] = useState<Set<string>>(
    () => new Set(),
  );
  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);
  const exportPending = useRef(false);
  const choseInitialPrefecture = useRef(false);
  const [localPrefecture, setLocalPrefecture] = useState<
    string | null | undefined
  >();

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      if (active) setLocalPrefecture(null);
    }, 8000);
    void currentPrefecture().then((prefecture) => {
      window.clearTimeout(timer);
      if (active) setLocalPrefecture(prefecture);
    });
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void (async () => {
      const db = await supabase();
      if (!db) throw new Error("取扱店舗の接続先が設定されていません");
      const entries =
        breweryId !== undefined
          ? await loadBreweryShops(db, breweryId, controller.signal)
          : await loadBrandShops(db, brandId, controller.signal);
      if (controller.signal.aborted) return;
      setShops(entries);
    })()
      .catch((reason) => {
        if (!controller.signal.aborted)
          setError(
            reason instanceof Error
              ? reason.message
              : "取扱店舗を取得できませんでした",
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [brandId, breweryId, retry, revision]);

  const { groups, regionRows } = useMemo(() => {
    const groups = groupBrandShops(shops);
    const regions = new Map<string, typeof groups>();
    for (const group of groups) {
      const entries = regions.get(group.region);
      if (entries) entries.push(group);
      else regions.set(group.region, [group]);
    }
    return { groups, regionRows: [...regions] };
  }, [shops]);
  useEffect(() => {
    if (
      loading ||
      localPrefecture === undefined ||
      !groups.length ||
      choseInitialPrefecture.current
    )
      return;
    choseInitialPrefecture.current = true;
    const localGroup = groups.find(
      ({ prefecture }) => prefecture === localPrefecture,
    );
    if (localGroup) setSelectedPrefectures(new Set([localGroup.prefecture]));
  }, [groups, localPrefecture, loading]);
  const selectedShopCount = groups.reduce(
    (total, group) =>
      selectedPrefectures.has(group.prefecture)
        ? total + group.shops.length
        : total,
    0,
  );

  function togglePrefectures(entries: typeof groups) {
    choseInitialPrefecture.current = true;
    setSelectedPrefectures((previous) => {
      const next = new Set(previous);
      const allSelected = entries.every(({ prefecture }) =>
        previous.has(prefecture),
      );
      for (const { prefecture } of entries) {
        if (allSelected) next.delete(prefecture);
        else next.add(prefecture);
      }
      return next;
    });
  }

  async function exportPdf() {
    if (!breweryId || !breweryName || exportPending.current) return;
    exportPending.current = true;
    setExporting(true);
    try {
      const db = await supabase();
      if (!db) throw new Error("取扱店舗の接続先が設定されていません");
      const [entries, { downloadBreweryShopPdf }] = await Promise.all([
        loadBreweryPdfShops(db, breweryId),
        import("@/lib/brewery-shop-pdf"),
      ]);
      if (!entries.length) {
        showToast("出力できる取扱店舗がありません。", "error");
        return;
      }
      await downloadBreweryShopPdf(
        { id: breweryId, name: breweryName },
        entries,
      );
    } catch {
      showToast("PDFを作成できませんでした。もう一度お試しください。", "error");
    } finally {
      exportPending.current = false;
      setExporting(false);
    }
  }

  const heading = (
    <h2 id="brand-shops-heading">
      取扱店舗{shops.length > 0 && `（${shops.length}）`}
    </h2>
  );
  return (
    <section
      className="master-related-section brand-shops-section"
      aria-labelledby="brand-shops-heading"
    >
      {breweryName && !loading && !error && shops.length > 0 ? (
        <header className="brand-shop-section-heading">
          {heading}
          <button
            className="button ghost small"
            type="button"
            aria-label="取扱店舗一覧をPDFで保存"
            disabled={exporting}
            onClick={() => void exportPdf()}
          >
            <Download size={16} aria-hidden="true" />
            <span aria-live="polite">
              {exporting ? "PDFを作成中…" : "PDFで保存"}
            </span>
          </button>
        </header>
      ) : (
        heading
      )}
      {groups.length > 0 && (
        <>
          <div className="brand-shop-filter-summary">
            {selectedShopCount ? (
              <>
                <span role="status">{selectedShopCount}店を表示中</span>
                <button
                  type="button"
                  onClick={() => setSelectedPrefectures(new Set())}
                >
                  選択を解除
                </button>
              </>
            ) : (
              <span>
                地方・都道府県を選ぶと取扱店舗を表示します（複数選択可）。
              </span>
            )}
          </div>
          <div
            className="brand-shop-prefectures"
            role="group"
            aria-label="取扱店舗の地方・都道府県（複数選択可）"
          >
            {regionRows.map(([region, entries]) => {
              const selectedCount = entries.filter(({ prefecture }) =>
                selectedPrefectures.has(prefecture),
              ).length;
              const shopCount = entries.reduce(
                (sum, group) => sum + group.shops.length,
                0,
              );
              return (
                <div className="brand-shop-prefecture-row" key={region}>
                  <h3>
                    <button
                      type="button"
                      className="brand-shop-region-toggle"
                      aria-pressed={
                        selectedCount === entries.length
                          ? true
                          : selectedCount > 0
                            ? "mixed"
                            : false
                      }
                      aria-controls={entries
                        .map(
                          ({ prefecture }) =>
                            `${id}-${encodeURIComponent(prefecture)}`,
                        )
                        .join(" ")}
                      onClick={() => togglePrefectures(entries)}
                    >
                      {region}
                      <span className="brand-shop-region-count">
                        {shopCount}
                        <span className="sr-only">店舗</span>
                      </span>
                    </button>
                  </h3>
                  {region !== "北海道" && (
                    <div className="brand-shop-prefecture-options">
                      {entries.map((group) => (
                        <button
                          key={group.prefecture}
                          type="button"
                          aria-label={`${group.prefecture} ${group.shops.length}店舗`}
                          aria-pressed={selectedPrefectures.has(
                            group.prefecture,
                          )}
                          aria-controls={`${id}-${encodeURIComponent(group.prefecture)}`}
                          onClick={() => togglePrefectures([group])}
                        >
                          <span>{group.label}</span>
                          <span className="brand-shop-prefecture-count">
                            {group.shops.length}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {groups.map((group) => (
            <section
              key={group.prefecture}
              id={`${id}-${encodeURIComponent(group.prefecture)}`}
              className="brand-shop-region-panel"
              aria-labelledby={`${id}-heading-${encodeURIComponent(group.prefecture)}`}
              hidden={!selectedPrefectures.has(group.prefecture)}
            >
              <div className="brand-shop-region-heading">
                <h3
                  id={`${id}-heading-${encodeURIComponent(group.prefecture)}`}
                >
                  <span className="brand-shop-caption-prefecture">
                    {group.prefecture}
                  </span>
                  の取扱店舗
                </h3>
                {brandId &&
                  prefectures.some((value) => value === group.prefecture) && (
                    <a
                      className="brand-shop-map-link"
                      href={brandPrefectureMapPath(brandId, group.prefecture)}
                      aria-label={`${group.prefecture}の取扱店舗を地図で確認`}
                    >
                      <NavigationIcon name="map" size={20} />
                      地図
                    </a>
                  )}
              </div>
              <ul className="master-related-cards brand-shop-list">
                {group.shops.map((shop) => (
                  <li key={shop.id}>
                    <a href={`/shops/${shop.id}`}>
                      <ShopCardArt
                        shop={{ ...shop, is_active: true }}
                        interactive={false}
                      />
                      <div>
                        <span className="master-related-card-name">
                          {shop.name}
                        </span>
                        {shop.city && (
                          <span className="master-related-card-meta">
                            {shop.city}
                          </span>
                        )}
                      </div>
                      <ChevronRight size={15} aria-hidden="true" />
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
      {loading && (
        <p className="muted" role="status">
          取扱店舗を読み込んでいます…
        </p>
      )}
      {!loading && !error && shops.length === 0 && (
        <p className="muted">取扱店舗はまだ登録されていません。</p>
      )}
      {error && (
        <>
          <ToastOnMount message={error} tone="error" />
          <button
            className="button ghost small"
            type="button"
            onClick={() => setRetry((value) => value + 1)}
          >
            再読み込み
          </button>
        </>
      )}
    </section>
  );
}
