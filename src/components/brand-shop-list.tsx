"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ChevronRight, MapPinned } from "lucide-react";
import {
  groupBrandShops,
  loadBrandShops,
  loadBreweryShops,
  type BrandShop,
} from "@/lib/brand-shops";
import { prefectures } from "@/lib/brand-index";
import { brandPrefectureMapPath } from "@/lib/map-view";
import { currentPrefecture } from "@/lib/current-prefecture";
import { supabase } from "@/lib/supabase/browser";

export function BrandShopList({
  brandId,
  breweryId,
  initialShops,
  revision = 0,
}: (
  | {
      brandId: string;
      breweryId?: never;
    }
  | {
      brandId?: never;
      breweryId: string;
    }
) & {
  initialShops?: BrandShop[];
  revision?: number;
}) {
  const id = useId();
  const [shops, setShops] = useState<BrandShop[]>(initialShops ?? []);
  const [selectedPrefectures, setSelectedPrefectures] = useState<Set<string>>(
    () => new Set(),
  );
  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const choseInitialPrefecture = useRef(false);
  const [localPrefecture, setLocalPrefecture] = useState<string | null | undefined>();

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
    const regionRows = [...regions].map(([region, entries]) => ({
      region,
      controls: [{ region, entries }],
    }));
    const hokkaido = regionRows.find((row) => row.region === "北海道");
    const tohoku = regionRows.find((row) => row.region === "東北");
    if (hokkaido && tohoku) hokkaido.controls.push(...tohoku.controls);
    return {
      groups,
      regionRows: hokkaido
        ? regionRows.filter((row) => row !== tohoku)
        : regionRows,
    };
  }, [shops]);
  useEffect(() => {
    if (loading || localPrefecture === undefined || !groups.length || choseInitialPrefecture.current)
      return;
    choseInitialPrefecture.current = true;
    const localGroup = groups.find(({ prefecture }) => prefecture === localPrefecture);
    if (localGroup) setSelectedPrefectures(new Set([localGroup.prefecture]));
  }, [groups, localPrefecture, loading]);
  const hasSelection = groups.some((group) =>
    selectedPrefectures.has(group.prefecture),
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

  return (
    <section
      className="master-related-section brand-shops-section"
      aria-labelledby="brand-shops-heading"
    >
      <h2 id="brand-shops-heading">
        取扱店舗
        {shops.length > 0 && <span className="count">{shops.length}</span>}
      </h2>
      {groups.length > 0 && (
        <>
          <div
            className="brand-shop-prefectures"
            role="group"
            aria-label="取扱店舗の地方・都道府県（複数選択可）"
          >
            {regionRows.map(({ region, controls }) => (
              <div className="brand-shop-prefecture-row" key={region}>
                <h3>
                  {controls.map(({ region, entries }) => {
                    const selectedCount = entries.filter(({ prefecture }) =>
                      selectedPrefectures.has(prefecture),
                    ).length;
                    const shopCount = entries.reduce(
                      (sum, group) => sum + group.shops.length,
                      0,
                    );
                    return (
                      <span className="brand-shop-region-label" key={region}>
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
                        </button>
                        <span className="brand-shop-region-count">
                          {shopCount}
                          <span className="sr-only">店舗</span>
                        </span>
                      </span>
                    );
                  })}
                </h3>
                {(region !== "北海道" || controls.length > 1) && (
                  <div className="brand-shop-prefecture-options">
                    {controls
                      .flatMap(({ entries }) => entries)
                      .map((group) => (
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
            ))}
          </div>
          {!hasSelection && (
            <p className="hint">
              地方・都道府県を選ぶと取扱店舗を表示します（複数選択可）。
            </p>
          )}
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
                      <MapPinned size={16} aria-hidden="true" />
                      地図で確認
                    </a>
                  )}
              </div>
              <ul className="master-related-cards brand-shop-list">
                {group.shops.map((shop) => (
                  <li key={shop.id}>
                    <a href={`/shops/${shop.id}`}>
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
          <p className="notice error" role="alert">
            {error}
          </p>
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
