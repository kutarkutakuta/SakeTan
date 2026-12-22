"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { NavigationIcon } from "./navigation-icon";
import { DirectoryCard } from "./directory-card";
import { ToastOnMount } from "./toast-provider";
import {
  useDirectoryBrandFilter,
  useDirectoryBrandSuggestions,
  useDirectoryBreweryBrandSearch,
  useDirectoryCatalog,
  useDirectoryRelatedData,
} from "./use-directory-data";
import {
  FilterRadioOptions,
  type FilterChipProps,
} from "./brand-filter-controls";
import { BrandListFilters } from "./brand-list-filters";
import { ExploreBrandSearchResult } from "./home/explore-search-results";
import {
  ExplorePicker,
  ExplorePickerButtons,
  type ExplorePickerMode,
} from "./home/explore-picker";
import {
  directoryDefaultSort,
  directoryFilters,
  directoryLabels,
  directoryPage,
  directoryPaths,
  directorySearchParams,
  type DirectoryFilters,
  type DirectorySort,
} from "@/lib/directory-index";
import { mapReturnPath } from "@/lib/map-view";
import type { Brand, Brewery, EntityType } from "@/lib/types";

const shopBrandInfoOptions = [
  ["all", "すべて"],
  ["seeking", "銘柄情報求むのみ"],
] as const;

const registrationOptions = [
  ["all", "すべて"],
  ["approved", "登録済み"],
  ["pending", "申請中"],
] as const;

export function EntityDirectory({ type }: { type: EntityType }) {
  const searchParams = useSearchParams();
  const filters = useMemo(
    () => directoryFilters(new URLSearchParams(searchParams.toString()), type),
    [searchParams, type],
  );
  const [query, setQuery] = useState(filters.query);
  const [picker, setPicker] = useState<ExplorePickerMode | null>(null);
  const [chosenBrand, setChosenBrand] = useState<Brand>();
  const composing = useRef(false);

  useEffect(() => {
    if (!composing.current) setQuery(filters.query);
  }, [filters.query]);

  const {
    items,
    counts: shopBrandCounts,
    breweryCounts,
    loading,
    error,
    retry,
  } = useDirectoryCatalog(type);
  const brandFilter = useDirectoryBrandFilter(filters.brandId, type);
  const shopBrandSuggestions = useDirectoryBrandSuggestions(
    type === "shop" ? filters.query : undefined,
  );
  const breweryBrandSearch = useDirectoryBreweryBrandSearch(
    type === "brewery" ? filters.query : undefined,
    type === "brewery" ? (items as Brewery[]) : undefined,
  );
  const brandSuggestions =
    type === "brewery" ? breweryBrandSearch : shopBrandSuggestions;
  const directoryLoading =
    loading || brandFilter.loading || breweryBrandSearch.loading;
  const directoryError = error || brandFilter.error || breweryBrandSearch.error;
  const label = directoryLabels[type];
  const pathname = directoryPaths[type];

  const result = useMemo(
    () =>
      directoryPage(
        type,
        items,
        filters,
        brandFilter.shopIds,
        shopBrandCounts,
        breweryCounts,
        breweryBrandSearch.breweryIds,
        brandFilter.breweryId,
      ),
    [
      type,
      items,
      filters,
      brandFilter.shopIds,
      shopBrandCounts,
      breweryCounts,
      breweryBrandSearch.breweryIds,
      brandFilter.breweryId,
    ],
  );
  const relatedData = useDirectoryRelatedData(
    type,
    type !== "shop" && !directoryLoading && !directoryError
      ? result.items.map((item) => item.id)
      : [],
  );

  const returnTo = pageHref(result.page);
  const sortOptions: Array<[DirectorySort, string]> = [
    type === "shop"
      ? ["brand-count", "取扱銘柄数順"]
      : ["ranking", type === "brand" ? "人気順" : "人気銘柄順"],
    ["brand", `${label}順`],
    ...(type === "brand"
      ? [["brewery", "蔵元順"] as [DirectorySort, string]]
      : []),
    ["region", type === "shop" ? "地域順" : "県順"],
    ["recent", "登録順"],
  ];

  function updateFilters(patch: Partial<DirectoryFilters>) {
    // Merge against the latest URL while Next.js is updating useSearchParams.
    const current = directoryFilters(
      new URLSearchParams(window.location.search),
      type,
    );
    const next = directorySearchParams({ ...current, page: 1, ...patch }, type);
    const href = pathname + (next.size ? `?${next}` : "");
    if (href === window.location.pathname + window.location.search) return;
    window.history.replaceState(null, "", href);
  }

  function pageHref(page: number) {
    const params = directorySearchParams({ ...filters, page }, type);
    return pathname + (params.size ? `?${params}` : "");
  }

  function renderPageNumbers(nearbyCount: number, className: string) {
    const firstNearbyPage = Math.max(
      1,
      Math.min(
        result.page - Math.floor(nearbyCount / 2),
        result.pageCount - nearbyCount + 1,
      ),
    );
    const pageNumbers = [
      ...new Set([
        1,
        ...Array.from(
          { length: Math.min(nearbyCount, result.pageCount) },
          (_, index) => firstNearbyPage + index,
        ),
        result.pageCount,
      ]),
    ];

    return (
      <div className={`directory-page-numbers ${className}`}>
        {pageNumbers.map((page, index) => (
          <Fragment key={page}>
            {index > 0 && page - pageNumbers[index - 1] > 1 && (
              <span className="directory-page-gap" aria-hidden="true">
                …
              </span>
            )}
            {page === result.page ? (
              <span
                className="directory-page-number"
                aria-current="page"
                aria-label={`${page}ページ、全${result.pageCount}ページ`}
              >
                {page}
              </span>
            ) : (
              <Link
                className="directory-page-number"
                href={pageHref(page)}
                aria-label={`${page}ページ`}
                prefetch={false}
              >
                {page}
              </Link>
            )}
          </Fragment>
        ))}
      </div>
    );
  }

  const filterConflict = Boolean(
    filters.query.trim() &&
    !result.count &&
    (filters.prefectures.size || filters.region),
  );

  const [legacyPrefecture] = filters.prefectures;
  const mapRegion =
    filters.region ??
    (filters.prefectures.size === 1
      ? { prefecture: legacyPrefecture }
      : undefined);
  const mapHref =
    type === "shop" && (mapRegion || filters.brandId)
      ? mapReturnPath({ region: mapRegion, brandId: filters.brandId })
      : undefined;

  const chips: FilterChipProps[] = [];
  if (type === "brand" && filters.status !== "all") {
    chips.push({
      label: filters.status === "pending" ? "申請中" : "登録済み",
      removeLabel: "登録状態の絞り込みを解除",
      onRemove: () => updateFilters({ status: "all" }),
    });
  }

  if (type === "shop" && filters.seekingBrandInfo) {
    chips.push({
      label: "銘柄情報求む",
      removeLabel: "銘柄情報求むの絞り込みを解除",
      onRemove: () => updateFilters({ seekingBrandInfo: false }),
    });
  }
  if (filters.brandId) {
    const name =
      chosenBrand?.id === filters.brandId
        ? chosenBrand.name
        : (brandFilter.name ?? "銘柄");
    chips.push({
      label: name,
      removeLabel: name + "の銘柄フィルタを解除",
      onRemove: () => updateFilters({ brandId: undefined }),
    });
  }
  if (type === "shop") {
    if (filters.region) {
      const regionLabel = filters.region.city ?? filters.region.prefecture;
      chips.push({
        label: regionLabel,
        removeLabel: regionLabel + "の地域フィルタを解除",
        onRemove: () => updateFilters({ region: undefined }),
      });
    }
  }

  function changeQuery(value: string) {
    setQuery(value);
    if (!composing.current) updateFilters({ query: value });
  }

  return (
    <>
      <BrandListFilters
        query={query}
        onQueryChange={changeQuery}
        searchLabel={
          type === "brand"
            ? "銘柄名・酒蔵名・かなで検索"
            : type === "shop"
              ? "銘柄名・酒蔵名・酒屋名で検索"
              : "酒蔵名・銘柄名・かなで検索"
        }
        searchInputProps={{
          maxLength: 150,
          onCompositionStart: () => {
            composing.current = true;
          },
          onCompositionEnd: (event) => {
            composing.current = false;
            changeQuery(event.currentTarget.value);
          },
        }}
        selectedPrefectures={filters.prefectures}
        onPrefecturesChange={(prefectures) => updateFilters({ prefectures })}
        sort={filters.sort}
        defaultSort={directoryDefaultSort[type]}
        onSortChange={(sort) => updateFilters({ sort })}
        sortOptions={sortOptions}
        additionalFilters={
          type === "brand"
            ? {
                chips,
                onClear: () =>
                  updateFilters({ prefectures: new Set(), status: "all" }),
                options: (
                  <FilterRadioOptions
                    label="登録状態"
                    value={filters.status}
                    onChange={(status) => updateFilters({ status })}
                    options={registrationOptions}
                  />
                ),
              }
            : type === "shop"
              ? {
                  chips,
                  options: (
                    <FilterRadioOptions
                      label="銘柄情報の募集"
                      value={filters.seekingBrandInfo ? "seeking" : "all"}
                      onChange={(value) =>
                        updateFilters({ seekingBrandInfo: value === "seeking" })
                      }
                      options={shopBrandInfoOptions}
                    />
                  ),
                  chipActions: mapHref && (
                    <a
                      className="directory-map-link"
                      href={mapHref}
                      title="銘柄・地域の条件を地図で表示"
                    >
                      <NavigationIcon name="map" size={20} />
                      地図で確認
                    </a>
                  ),
                  onClear: () =>
                    updateFilters({
                      brandId: undefined,
                      region: undefined,
                      seekingBrandInfo: false,
                      prefectures: new Set(),
                    }),
                }
              : {
                  chips,
                  onClear: () =>
                    updateFilters({
                      brandId: undefined,
                      prefectures: new Set(),
                    }),
                }
        }
        showPrefectureOptions={type !== "shop"}
        searchSuggestions={
          brandSuggestions.error ? (
            <p className="hint" role="status">
              <ToastOnMount message={brandSuggestions.error} tone="error" />
              <button
                type="button"
                className="inline-link"
                onClick={brandSuggestions.retry}
              >
                再読み込み
              </button>
            </p>
          ) : brandSuggestions.brands.length ? (
            <>
              {brandSuggestions.brands.map((brand) => (
                <ExploreBrandSearchResult
                  key={brand.id}
                  brand={brand}
                  onChoose={() => {
                    setChosenBrand(brand);
                    setQuery("");
                    updateFilters({ brandId: brand.id, query: "" });
                  }}
                />
              ))}
            </>
          ) : type !== "brand" ? null : undefined
        }
        searchActions={
          type === "shop" && (
            <ExplorePickerButtons
              className="directory-explore-picker"
              onOpen={setPicker}
            />
          )
        }
      />
      {type === "shop" && (
        <ExplorePicker
          directory
          mode={picker}
          region={filters.region}
          onClose={() => setPicker(null)}
          onBrand={(brand) => {
            setChosenBrand(brand);
            updateFilters({ brandId: brand.id });
          }}
          onRegion={(region) =>
            updateFilters({ region, prefectures: new Set() })
          }
        />
      )}
      {directoryLoading && (
        <p className="directory-feedback" role="status">
          {label}一覧を読み込んでいます…
        </p>
      )}
      {directoryError && (
        <div className="directory-feedback">
          <ToastOnMount message={directoryError} tone="error" />
          <button
            className="button small ghost"
            type="button"
            onClick={
              error
                ? retry
                : brandFilter.error
                  ? brandFilter.retry
                  : breweryBrandSearch.retry
            }
          >
            再読み込み
          </button>
        </div>
      )}
      {!directoryLoading && !directoryError && (
        <>
          <p className="directory-count" aria-live="polite">
            {result.count
              ? `${result.count}件中 ${result.start + 1}–${result.start + result.items.length}件`
              : "0件"}
            {(filters.query ||
              filters.prefectures.size > 0 ||
              filters.brandId ||
              filters.seekingBrandInfo ||
              filters.region ||
              (type === "brand" && filters.status !== "all")) && (
              <span>（全{items.length}件）</span>
            )}
          </p>
          <div className="brand-list directory-list">
            {result.items.map((item) => {
              return (
                <DirectoryCard
                  key={item.id}
                  type={type}
                  item={item}
                  returnTo={returnTo}
                  relatedCount={
                    (type === "shop" ? shopBrandCounts : relatedData.counts)[
                      item.id
                    ]
                  }
                  breweryBrands={relatedData.brands[item.id]}
                  error={Boolean(relatedData.error)}
                  onFilterChange={updateFilters}
                />
              );
            })}
          </div>
          {relatedData.error && (
            <div className="directory-feedback">
              <ToastOnMount message={relatedData.error} tone="error" />
              <button
                className="button small ghost"
                type="button"
                onClick={relatedData.retry}
              >
                再読み込み
              </button>
            </div>
          )}
          {!result.count && (
            <p className="directory-feedback">
              {filterConflict
                ? "テキスト検索に一致しません。選択中の都道府県も確認してください。"
                : `条件に合う${label}がありません`}
            </p>
          )}
          {result.pageCount > 1 && (
            <nav
              className="directory-paging"
              aria-label={`${label}一覧のページ切り替え`}
            >
              {result.page > 1 ? (
                <Link
                  className="button small ghost directory-page-step"
                  href={pageHref(result.page - 1)}
                  aria-label="前のページ"
                >
                  <ChevronLeft size={17} aria-hidden="true" />
                  <span>前へ</span>
                </Link>
              ) : (
                <span />
              )}
              {renderPageNumbers(3, "directory-page-numbers-compact")}
              {renderPageNumbers(11, "directory-page-numbers-wide")}
              {result.page < result.pageCount ? (
                <Link
                  className="button small ghost directory-page-step"
                  href={pageHref(result.page + 1)}
                  aria-label="次のページ"
                >
                  <span>次へ</span>
                  <ChevronRight size={17} aria-hidden="true" />
                </Link>
              ) : (
                <span />
              )}
            </nav>
          )}
        </>
      )}
    </>
  );
}
