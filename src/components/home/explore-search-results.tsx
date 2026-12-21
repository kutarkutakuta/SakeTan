import { ArrowRight, ChevronRight, MessageSquareText } from "lucide-react";
import { BrandCardArt } from "@/components/brand-card-art";
import { ShopCardArt } from "@/components/shop-card-art";
import type { Brand, Shop } from "@/lib/types";

export type ExploreSearchResult = {
  brands: Brand[];
  shops: Shop[];
  shopsHasMore: boolean;
};

export function ExploreBrandSearchResult({
  brand: b,
  onChoose,
}: {
  brand: Brand;
  onChoose: () => void;
}) {
  const breweryName =
    b.breweries?.name ??
    b.brewery_name ??
    b.requested_brewery_name ??
    "酒蔵未登録";
  const prefecture = b.breweries?.prefecture ?? b.prefecture ?? "地域未登録";
  return (
    <button
      type="button"
      className="search-result"
      aria-label={`${b.name}${b.registration_status === "pending" ? "（申請中）" : ""} ${breweryName} / ${prefecture}`}
      onClick={onChoose}
    >
      <BrandCardArt brewery={b.breweries} />
      <span className="search-result-copy">
        <strong>
          {b.name}
          {b.registration_status === "pending" && (
            <span
              className="pending-search-label"
              title="申請中"
              aria-hidden="true"
            >
              <span className="pending-triangle">△</span>
              申請中
            </span>
          )}
        </strong>
        <small>
          {breweryName} / {prefecture}
        </small>
      </span>
      <ArrowRight
        size={18}
        className="search-result-arrow"
        aria-hidden="true"
      />
    </button>
  );
}

export function ExploreSearchResults({
  results: { brands, shops, shopsHasMore },
  distanceFrom,
  loadingMore,
  brandTotals,
  commentSummaries,
  openCommentId,
  onChooseBrand,
  onChooseShop,
  onToggleComment,
  shopHref,
  onShopNavigate,
  onLoadMore,
}: {
  results: ExploreSearchResult;
  distanceFrom?: string;
  loadingMore: boolean;
  brandTotals: Readonly<Record<string, number>>;
  commentSummaries: Readonly<Record<string, { total: number } | undefined>>;
  openCommentId: string | null;
  onChooseBrand: (brand: Brand) => void;
  onChooseShop: (shop: Shop) => void;
  onToggleComment: (shopId: string, anchor: HTMLElement) => void;
  shopHref: (shopId: string) => string;
  onShopNavigate: (shopId: string) => void;
  onLoadMore: () => Promise<void>;
}) {
  return (
    <div className="search-results" aria-live="polite">
      <h3>銘柄</h3>
      {brands.map((brand) => (
        <ExploreBrandSearchResult
          key={brand.id}
          brand={brand}
          onChoose={() => onChooseBrand(brand)}
        />
      ))}
      <h3 className="search-results-heading">
        <span>酒屋</span>
        <span className="search-result-summary">
          {shops.length}
          {shopsHasMore ? "件以上" : "件"}
          {distanceFrom && `・${distanceFrom}に近い順`}
        </span>
      </h3>
      {shops.map((s) => {
        const commentSummary = commentSummaries[s.id];
        const commentCount = commentSummary?.total ?? 0;
        const brandCount = brandTotals[s.id];
        const commentOpen = openCommentId === s.id;
        return (
          <div className="search-result search-shop-result" key={s.id}>
            <ShopCardArt shop={s} />
            <button
              type="button"
              className="search-result-select"
              aria-label={`${s.name}を地図で表示`}
              onClick={() => onChooseShop(s)}
            >
              <span className="search-result-copy">
                <strong>{s.name}</strong>
                <span className="search-shop-result-meta">
                  <small>
                    {s.prefecture ?? "地域未登録"}
                    {s.city ? ` ${s.city}` : ""}
                  </small>
                  {brandCount !== undefined && (
                    <span
                      className="search-shop-brand-count"
                      aria-label={`取扱銘柄${brandCount}件`}
                    >
                      {brandCount}銘柄
                    </span>
                  )}
                </span>
              </span>
            </button>
            <div className="search-shop-result-actions">
              <button
                type="button"
                data-comment-trigger
                className={`shop-comment-trigger${commentOpen ? " active" : ""}`}
                aria-label={`${s.name}のコメント${commentCount}件を表示`}
                aria-expanded={commentOpen}
                aria-haspopup="dialog"
                aria-controls={commentOpen ? "latest-shop-comment" : undefined}
                onClick={(event) => onToggleComment(s.id, event.currentTarget)}
              >
                <MessageSquareText size={18} strokeWidth={1.8} aria-hidden="true" />
                {commentCount > 0 && (
                  <span className="shop-comment-count" aria-hidden="true">
                    {commentCount}
                  </span>
                )}
              </button>
              <a
                className="shop-page-link search-shop-page-link"
                href={shopHref(s.id)}
                aria-label={`${s.name}の詳細を見る`}
                onClick={() => onShopNavigate(s.id)}
              >
                詳細へ
                <ChevronRight size={16} strokeWidth={2} aria-hidden="true" />
              </a>
            </div>
          </div>
        );
      })}
      {shopsHasMore && (
        <div className="search-results-more">
          <button
            type="button"
            className="button ghost small"
            disabled={loadingMore}
            onClick={() => void onLoadMore()}
          >
            {loadingMore ? "読み込んでいます…" : "酒屋をもっと見る"}
          </button>
        </div>
      )}
      {!brands.length && !shops.length && (
        <p className="muted">該当する銘柄・酒屋がありません</p>
      )}
    </div>
  );
}
