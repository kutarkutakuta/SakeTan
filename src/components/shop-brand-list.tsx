"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { CalendarDays } from "lucide-react";
import { BookmarkIcon } from "./bookmark-icon";
import {
  brandPrefecture,
  matchesBrandQuery,
  sortBrands,
  sortShopBrands,
  type BrandCatalogSort,
} from "@/lib/brand-index";
import type { Brand } from "@/lib/types";
import type { PublicShopBrand } from "@/lib/public-detail";
import { errorMessage, fetchJson } from "@/lib/client";
import { masterDetailHref } from "@/lib/master-navigation";
import {
  shopBrandRankingBand,
  shopBrandRankingLabel,
  shopBrandRankingTag,
} from "@/lib/shop-brand-order";
import dynamic from "next/dynamic";
import { BrandListFilters } from "./brand-list-filters";
import { BrandInfoLink } from "./brand-info-link";
import { BrandCardArt } from "./brand-card-art";
import { ShopBrandInfoNotice } from "./shop-brand-info-notice";
import { ToastOnMount } from "./toast-provider";
import { recentlyConfirmed } from "@/lib/shop-visits";
import { todayJapan } from "@/lib/utils";

const BrandApplicationDialog = dynamic(() =>
  import("./brand-application-dialog").then((m) => m.BrandApplicationDialog),
);
const shopSortOptions: Array<[BrandCatalogSort, string]> = [
  ["ranking", "ランキング順"],
  ["brand", "銘柄順"],
  ["brewery", "蔵元順"],
  ["region", "県順"],
  ["recent", "更新順"],
];

function ConfirmationDate({ brand, date }: { brand: string; date: string }) {
  const id = useId();
  const label = `取扱確認日 ${date.replaceAll("-", ".")}`;
  return (
    <>
      <button
        type="button"
        className="shop-confirmation-trigger"
        popoverTarget={id}
        title={label}
        aria-label={`${brand}の${label}`}
      >
        <CalendarDays size={15} aria-hidden="true" />
      </button>
      <time id={id} popover="auto" className="shop-recent-confirmation" dateTime={date}>
        {label}
      </time>
    </>
  );
}

export function ShopBrandList({
  description,
  items,
  shopId,
  seekingBrandInfo,
  purchases,
  interested,
}: {
  interested?: ReadonlySet<string>;
  description?: string;
  items: PublicShopBrand[];
  shopId: string;
  seekingBrandInfo?: boolean;
  purchases?: {
    past: boolean;
    onModeChange: (past: boolean) => void;
    selected: ReadonlySet<string> | ReadonlyMap<string, Brand>;
    toggle: (brand: Brand, addListing?: boolean, applied?: boolean) => void;
    pending: ReadonlySet<string>;
    disabled: boolean;
  };
}) {
  const checkboxId = useId();
  const [applying, setApplying] = useState(false);
  const selecting = Boolean(purchases);
  const [query, setQuery] = useState("");
  const [selectedPrefectures, setSelectedPrefectures] = useState<Set<string>>(
    new Set(),
  );
  const [sort, setSort] = useState<BrandCatalogSort>("ranking");
  const [today, setToday] = useState<string>();
  const [search, setSearch] = useState<{
    query: string;
    brands: Brand[];
    error?: string;
  }>();
  useEffect(() => setToday(todayJapan()), []);
  useEffect(() => {
    const text = query.trim();
    if (!selecting || !text) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void fetchJson<{ brands: Brand[] }>(
        `/api/search?${new URLSearchParams({ q: text, scope: "brands" })}`,
        { signal: controller.signal },
        "銘柄を検索できませんでした",
      )
        .then(({ brands }) => {
          if (!controller.signal.aborted) setSearch({ query: text, brands });
        })
        .catch((reason) => {
          if (!controller.signal.aborted)
            setSearch({
              query: text,
              brands: [],
              error: errorMessage(reason, "銘柄を検索できませんでした"),
            });
        });
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [selecting, query]);
  const visible = useMemo(
    () =>
      sortShopBrands(
        items.filter(
          (item) =>
            matchesBrandQuery(item.brands, query) &&
            (selectedPrefectures.size === 0 ||
              selectedPrefectures.has(brandPrefecture(item.brands) ?? "")),
        ),
        sort,
        query,
      ),
    [items, query, selectedPrefectures, sort],
  );
  const hasFilterConflict =
    query.trim().length > 0 &&
    visible.length === 0 &&
    selectedPrefectures.size > 0;
  const matchingSearch =
    selecting && query.trim() && search?.query === query.trim()
      ? search
      : undefined;
  const additionalBrands = useMemo(() => {
    if (!matchingSearch) return [];
    const registered = new Set(items.map(({ brands }) => brands.id));
    return sortBrands(
      matchingSearch.brands.filter(
        (brand) =>
          !registered.has(brand.id) &&
          (selectedPrefectures.size === 0 ||
            selectedPrefectures.has(brandPrefecture(brand) ?? "")),
      ),
      sort === "recent" ? "brand" : sort,
      query,
    );
  }, [matchingSearch, items, selectedPrefectures, sort, query]);

  function renderBrand(brand: Brand, relation?: PublicShopBrand) {
    const brewery = brand.breweries;
    const prefecture = brewery?.prefecture;
    const unavailable = relation?.status === "unavailable";
    const rankingTag = shopBrandRankingTag(brand);
    const id = `${checkboxId}-${brand.id}`;
    return (
      <div
        className={`brand-item shop-brand-item has-brand-art${unavailable ? " is-unavailable" : ""}${selecting ? " visit-selectable" : ""}`}
        key={brand.id}
        data-visit-selected={purchases?.selected.has(brand.id)}
      >
        {purchases && (
          <input
            id={id}
            type="checkbox"
            className="visit-brand-checkbox"
            aria-label={
              !purchases.past
                ? `${brand.name}を記帳する銘柄に選択`
                : relation || purchases.selected.has(brand.id)
                  ? `${brand.name}をこの店で買ったことがある`
                  : `${brand.name}を取扱銘柄に追加して購入を記録`
            }
            checked={purchases.selected.has(brand.id)}
            disabled={purchases.disabled || purchases.pending.has(brand.id)}
            onChange={() => purchases.toggle(brand, !relation)}
          />
        )}
        <BrandCardArt brewery={brewery} interactive />
        <span className="brand-item-copy">
          <span className="brand-item-name">
            {unavailable && <span className="sr-only">現在は取扱なし：</span>}
            {interested?.has(brand.id) && (
              <BookmarkIcon
                className="personal-saved"
                size={16}
                aria-label="気になる銘柄"
              />
            )}
            <BrandInfoLink
              brandId={brand.id}
              brandName={brand.name}
              returnTo={`/shops/${shopId}`}
            />
            {brand.registration_status === "pending" && (
              <span className="status-badge pending">申請中</span>
            )}
            {brand.name_kana && (
              <span className="brand-item-kana">{brand.name_kana}</span>
            )}
          </span>
          <span className="brand-item-meta">
            {prefecture && (
              <button
                type="button"
                aria-label={`${prefecture}で絞り込む`}
                onClick={() => setSelectedPrefectures(new Set([prefecture]))}
              >
                {prefecture}
              </button>
            )}
            {brewery?.id && brewery.name ? (
              <a
                href={masterDetailHref(
                  "brewery",
                  brewery.id,
                  `/shops/${shopId}`,
                )}
                aria-label={`${brewery.name}の酒蔵情報`}
              >
                {brewery.name}
              </a>
            ) : (
              <span>
                {brewery?.name ??
                  (selecting ? brand.requested_brewery_name : null) ??
                  "酒蔵未登録"}
              </span>
            )}
            {!unavailable &&
              today &&
              relation?.last_seen_at &&
              recentlyConfirmed(relation.last_seen_at, today) && (
                <ConfirmationDate brand={brand.name} date={relation.last_seen_at} />
              )}
          </span>
        </span>
        {rankingTag && (
          <span
            className="brand-ranking-tag"
            data-ranking={shopBrandRankingBand(brand)}
            aria-label={shopBrandRankingLabel(brand) ?? undefined}
            title={shopBrandRankingLabel(brand) ?? undefined}
          >
            {rankingTag.label}
          </span>
        )}
      </div>
    );
  }

  return (
    <>
      {description && <p className="hint availability-note">{description}</p>}
      <div className="shop-detail-brand-toolbar">
        <div className="shop-detail-brand-heading">
          <h2>
            取扱銘柄 <span>{items.length}</span>
          </h2>
          {seekingBrandInfo && <ShopBrandInfoNotice />}
        </div>
        <BrandListFilters
          query={query}
          onQueryChange={setQuery}
          searchLabel={selecting ? "銘柄・蔵元を検索" : "取扱銘柄・蔵元を検索"}
          selectedPrefectures={selectedPrefectures}
          onPrefecturesChange={setSelectedPrefectures}
          sort={sort}
          defaultSort="ranking"
          onSortChange={setSort}
          sortOptions={shopSortOptions}
        />
      </div>
      {purchases && (
        <div className="ledger-views visit-selection-mode">
          <div role="group" aria-label="購入の記録方法">
            <button
              type="button"
              aria-pressed={!purchases.past}
              disabled={purchases.past && purchases.pending.size > 0}
              onClick={() => purchases.onModeChange(false)}
            >
              記帳する
            </button>
            <button
              type="button"
              aria-pressed={purchases.past}
              disabled={!purchases.past && purchases.disabled}
              onClick={() => purchases.onModeChange(true)}
            >
              買ったことがある
            </button>
          </div>
          <span className="visit-selection-hint" aria-live="polite">
            {purchases.past
              ? "チェックすると自分の酒帳にだけ保存されます。"
              : "購入した銘柄をチェックして記帳できます。"}
          </span>
        </div>
      )}
      <span className="sr-only" role="status">
        {visible.length}件表示
      </span>
      <div className="brand-list shop-detail-brand-list">
        {visible.map((relation) => renderBrand(relation.brands, relation))}
        {visible.length === 0 && (
          <p className="brand-status" role="status">
            {hasFilterConflict
              ? "テキスト検索に一致しません。選択中の都道府県も確認してください。"
              : items.length
                ? "該当する銘柄がありません"
                : "まだ取扱銘柄の登録がありません。"}
          </p>
        )}
      </div>
      {purchases && query.trim() && (
        <section className="visit-additional-brands">
          <h3>この酒屋に未登録の銘柄</h3>
          <p className="visit-selection-hint">
            {purchases.past
              ? "チェックすると取扱銘柄にも匿名で追加されます。"
              : "記帳すると取扱銘柄にも追加されます。"}
          </p>
          <div className="brand-list shop-detail-brand-list">
            {additionalBrands.map((brand) => renderBrand(brand))}
            {additionalBrands.length === 0 && (
              <p className="brand-status" role="status">
                {matchingSearch?.error && (
                  <ToastOnMount message={matchingSearch.error} tone="error" />
                )}
                {matchingSearch?.error
                  ? "検索結果を表示できません。"
                  : matchingSearch
                    ? "該当する銘柄がありません"
                    : "銘柄を検索中…"}
              </p>
            )}
          </div>
          <button
            type="button"
            className="inline-link"
            aria-haspopup="dialog"
            disabled={purchases.disabled}
            onClick={() => setApplying(true)}
          >
            新規銘柄を申請
          </button>
        </section>
      )}
      {purchases && applying && (
        <BrandApplicationDialog
          shopId={shopId}
          initialName={query.trim()}
          purchase={purchases.past ? "past" : "draft"}
          onClose={() => setApplying(false)}
          onAdded={(brand) => purchases.toggle(brand, false, true)}
        />
      )}
    </>
  );
}
