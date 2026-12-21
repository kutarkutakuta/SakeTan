"use client";

import { useMemo, useState } from "react";
import {
  brandPrefecture,
  matchesBrandQuery,
  sortShopBrands,
  type BrandCatalogSort,
} from "@/lib/brand-index";
import type { ShopBrand } from "@/lib/types";
import { masterDetailHref } from "@/lib/master-navigation";
import {
  shopBrandRankingBand,
  shopBrandRankingLabel,
  shopBrandRankingTag,
} from "@/lib/shop-brand-order";
import { BrandListFilters } from "./brand-list-filters";
import { BrandInfoLink } from "./brand-info-link";
import { BrandCardArt } from "./brand-card-art";

const shopSortOptions: Array<[BrandCatalogSort, string]> = [
  ["ranking", "ランキング順"],
  ["brand", "銘柄順"],
  ["brewery", "蔵元順"],
  ["region", "県順"],
  ["recent", "更新順"],
];

export function ShopBrandList({
  description,
  items,
}: {
  description?: string;
  items: ShopBrand[];
}) {
  const [query, setQuery] = useState("");
  const [selectedPrefectures, setSelectedPrefectures] = useState<Set<string>>(
    new Set(),
  );
  const [sort, setSort] = useState<BrandCatalogSort>("ranking");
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

  return (
    <>
      {description && <p className="hint availability-note">{description}</p>}
      <div className="shop-detail-brand-toolbar">
        <h2>
          取扱銘柄 <span>{items.length}</span>
        </h2>
        <BrandListFilters
          query={query}
          onQueryChange={setQuery}
          searchLabel="取扱銘柄・蔵元を検索"
          selectedPrefectures={selectedPrefectures}
          onPrefecturesChange={setSelectedPrefectures}
          sort={sort}
          defaultSort="ranking"
          onSortChange={setSort}
          sortOptions={shopSortOptions}
        />
      </div>
      <span className="sr-only" role="status">
        {visible.length}件表示
      </span>
      <div className="brand-list shop-detail-brand-list">
        {visible.map((relation) => {
          const brand = relation.brands;
          const brewery = brand.breweries;
          const prefecture = brewery?.prefecture;
          const unavailable = relation.status === "unavailable";
          const rankingTag = shopBrandRankingTag(brand);
          return (
            <div
              className={`brand-item shop-brand-item has-brand-art${unavailable ? " is-unavailable" : ""}`}
              key={relation.id}
            >
              <BrandCardArt brewery={brewery} interactive />
              <span className="brand-item-copy">
                <span className="brand-item-name">
                  {unavailable && (
                    <span className="sr-only">現在は取扱なし：</span>
                  )}
                  <BrandInfoLink
                    brandId={brand.id}
                    brandName={brand.name}
                    returnTo={`/shops/${relation.shop_id}`}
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
                      onClick={() =>
                        setSelectedPrefectures(new Set([prefecture]))
                      }
                    >
                      {prefecture}
                    </button>
                  )}
                  {brewery?.id && brewery.name ? (
                    <a
                      href={masterDetailHref(
                        "brewery",
                        brewery.id,
                        `/shops/${relation.shop_id}`,
                      )}
                      aria-label={`${brewery.name}の酒蔵情報`}
                    >
                      {brewery.name}
                    </a>
                  ) : (
                    <span>{brewery?.name ?? "酒蔵未登録"}</span>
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
        })}
        {visible.length === 0 && (
          <p className="brand-status">
            {hasFilterConflict
              ? "テキスト検索に一致しません。選択中の都道府県も確認してください。"
              : items.length
                ? "条件に合う取扱銘柄がありません"
                : "まだ取扱銘柄の登録がありません。"}
          </p>
        )}
      </div>
    </>
  );
}
