"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { NumberedPagination } from "./numbered-pagination";
import { NavigationIcon } from "./navigation-icon";
import { DirectoryCard } from "./directory-card";
import { RankingShoppingProducts } from "./brand-shopping-products";
import { ToastOnMount } from "./toast-provider";
import { directoryLabels, type DirectoryItem } from "@/lib/directory-index";
import { loadDirectoryCatalog } from "@/lib/directory-catalog";
import { fetchJson } from "@/lib/client";
import { mapReturnPath } from "@/lib/map-view";
import type { ShoppingBrand } from "@/lib/ranking-shopping";
import {
  footprintTypes,
  type FootprintRank,
  type FootprintType,
} from "@/lib/footprints";
import { supabase } from "@/lib/supabase/browser";

const rankingLabels = { trend: "最近の急上昇", total: "累計閲覧数" } as const;
type RankingKind = keyof typeof rankingLabels;
const numberFormat = new Intl.NumberFormat("ja-JP");
const pageSize = 10;
const shoppingTrendRankLimit = 10;
const minimumVisibleViews = 10;
type RankingRow = {
  rank: FootprintRank;
  item: DirectoryItem;
  relatedCount?: number;
};

export function FootprintRankings() {
  const [type, setType] = useState<FootprintType>("brand");
  const [shoppingBrands, setShoppingBrands] = useState<ShoppingBrand[]>([]);
  return (
    <>
      <div
        className="footprint-category-tabs"
        role="group"
        aria-label="ランキングのカテゴリ"
      >
        {footprintTypes.map((category) => (
          <button
            key={category}
            type="button"
            aria-pressed={category === type}
            onClick={() => setType(category)}
          >
            {directoryLabels[category]}
          </button>
        ))}
      </div>
      <div hidden={type !== "brand"}>
        <FootprintRankingContent
          type="brand"
          onBrandsLoaded={setShoppingBrands}
        />
      </div>
      {type === "shop" && <FootprintRankingContent type="shop" />}
      <div className="shun-shopping-products">
        <RankingShoppingProducts brands={shoppingBrands} />
      </div>
    </>
  );
}

function FootprintRankingContent({
  type,
  onBrandsLoaded,
}: {
  type: FootprintType;
  onBrandsLoaded?: (brands: ShoppingBrand[]) => void;
}) {
  const [rows, setRows] = useState<RankingRow[] | null>(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [mobileRanking, setMobileRanking] = useState<RankingKind>("trend");

  useEffect(() => {
    const controller = new AbortController();
    setRows(null);
    setError(false);
    void (async () => {
      const db = await supabase();
      if (!db) throw new Error("閲覧ランキングの接続先が設定されていません");
      const { data, error } = await db
        .rpc("footprint_rankings", { p_type: type })
        .abortSignal(controller.signal);
      if (error) throw error;
      controller.signal.throwIfAborted();
      const ranks = data as FootprintRank[];
      const ids = [...new Set(ranks.map((rank) => rank.id))];
      const [items, shopCounts] = await Promise.all([
        loadDirectoryCatalog(type, controller.signal, ids),
        type === "shop" && ids.length
          ? fetchJson<Record<string, number>>(
              `/api/shops/brand-totals?${new URLSearchParams({ ids: ids.join(",") })}`,
              { signal: controller.signal },
              "取扱銘柄数を取得できませんでした",
            )
          : Promise.resolve({} as Record<string, number>),
      ]);
      const byId = new Map(items.map((item) => [item.id, item]));
      const rankedItems = ranks.flatMap((rank) => {
        const item = byId.get(rank.id);
        return item
          ? [
              {
                rank,
                item,
                relatedCount:
                  type === "brand"
                    ? (rank.carrying_shop_count ?? 0)
                    : shopCounts[rank.id],
              },
            ]
          : [];
      });
      if (controller.signal.aborted) return;
      setRows(rankedItems);
      onBrandsLoaded?.(
        rankedItems.flatMap(({ rank, item }) =>
          rank.ranking === "trend" &&
          rank.rank_number <= shoppingTrendRankLimit &&
          "brewery_id" in item &&
          item.registration_status === "approved"
            ? [{ name: item.name, brewery: item.breweries?.name }]
            : [],
        ),
      );
    })().catch(() => {
      if (!controller.signal.aborted) setError(true);
    });
    return () => controller.abort();
  }, [type, retry, onBrandsLoaded]);

  return (
    <>
      <div
        className="footprint-ranking-tabs"
        role="group"
        aria-label="ランキングの種類"
      >
        {(Object.keys(rankingLabels) as RankingKind[]).map((kind) => (
          <button
            key={kind}
            type="button"
            aria-pressed={kind === mobileRanking}
            onClick={() => setMobileRanking(kind)}
          >
            {rankingLabels[kind]}
          </button>
        ))}
      </div>
      {error ? (
        <div>
          <ToastOnMount
            message="閲覧ランキングを取得できませんでした。"
            tone="error"
          />
          <button
            type="button"
            className="inline-link"
            onClick={() => setRetry((value) => value + 1)}
          >
            再読み込み
          </button>
        </div>
      ) : rows === null ? (
        <p className="muted" role="status">
          閲覧ランキングを読み込んでいます…
        </p>
      ) : (
        <div
          className="footprint-ranking-grid"
          data-mobile-ranking={mobileRanking}
        >
          {(Object.keys(rankingLabels) as RankingKind[]).map((kind) => (
            <FootprintRankingList
              key={kind}
              kind={kind}
              type={type}
              rows={rows.filter(({ rank }) => rank.ranking === kind)}
            />
          ))}
        </div>
      )}
    </>
  );
}

export function FootprintRankingList({
  kind,
  type,
  rows,
}: {
  kind: RankingKind;
  type: FootprintType;
  rows: RankingRow[];
}) {
  const trend = kind === "trend";
  const [requestedPage, setPage] = useState(1);
  const sectionRef = useRef<HTMLElement>(null);
  const page = Math.min(
    requestedPage,
    Math.max(1, Math.ceil(rows.length / pageSize)),
  );
  const visibleRows = rows.slice((page - 1) * pageSize, page * pageSize);

  function changePage(nextPage: number) {
    setPage(nextPage);
    sectionRef.current?.scrollIntoView({ block: "start" });
  }

  return (
    <section
      ref={sectionRef}
      className="footprint-ranking-section"
      data-ranking-kind={kind}
      aria-labelledby={`footprint-${kind}-heading`}
    >
      <header className="footprint-ranking-heading">
        <h2 id={`footprint-${kind}-heading`}>
          <NavigationIcon name={trend ? "recent-trend" : "views"} size={24} />
          {rankingLabels[kind]}
        </h2>
        <p>
          {trend
            ? "直近30日間の伸びと取扱の希少性から集計"
            : "集計開始からの閲覧数"}
        </p>
      </header>
      {rows.length ? (
        <ol className="footprint-ranking-list">
          {visibleRows.map(({ rank, item, relatedCount }, index) => {
            const rankNumber = (page - 1) * pageSize + index + 1;
            const viewCount = trend ? rank.recent_views : rank.views;
            const showViews = viewCount >= minimumVisibleViews;
            const mapLink = (
              <a
                href={mapReturnPath(
                  type === "brand" ? { brandId: rank.id } : { shopId: rank.id },
                )}
                className="footprint-shop-action"
              >
                <NavigationIcon name="map" size={20} />
                地図
              </a>
            );
            return (
              <li key={rank.id} data-rank={rankNumber}>
                <span
                  className="footprint-position"
                  aria-label={`${rankNumber}位`}
                >
                  {rankNumber}
                </span>
                <DirectoryCard
                  type={type}
                  item={item}
                  returnTo="/shun"
                  relatedCount={relatedCount}
                  error={false}
                  titleAction={type === "shop" ? mapLink : undefined}
                  footer={
                    (type === "brand" || showViews) && (
                      <div className="footprint-record-meta">
                        {type === "brand" && (
                          <>
                            <Link
                              href={`/shops?${new URLSearchParams({ brand_id: rank.id })}`}
                              className="footprint-shop-action"
                              prefetch={false}
                            >
                              <NavigationIcon name="shop" size={20} />
                              取扱店舗
                            </Link>
                            {mapLink}
                          </>
                        )}
                        {showViews && (
                          <span className="footprint-views">
                            <strong>{numberFormat.format(viewCount)}</strong>
                            <span>閲覧</span>
                          </span>
                        )}
                      </div>
                    )
                  }
                />
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="footprint-empty muted">
          {trend
            ? "閲覧数が増えた記録はまだありません。"
            : "閲覧記録はまだありません。"}
        </p>
      )}
      <NumberedPagination
        page={page}
        count={rows.length}
        pageSize={pageSize}
        label={rankingLabels[kind]}
        onChange={changePage}
      />
    </section>
  );
}
