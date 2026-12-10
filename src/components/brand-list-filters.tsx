"use client";
import { useBackdropDismiss } from "@/components/use-modal-dialog";

import {
  useId,
  useRef,
  type ComponentProps,
  type KeyboardEventHandler,
  type ReactNode,
} from "react";
import { Search, SlidersHorizontal, X } from "lucide-react";
import type { BrandCatalogSort } from "@/lib/brand-index";
import {
  BrandPrefectureOptions,
  FilterChip,
  FilterRadioOptions,
  type FilterChipProps,
} from "./brand-filter-controls";

export function BrandListFilters({
  query,
  onQueryChange,
  searchLabel,
  onSearchKeyDown,
  searchKeyShortcuts,
  searchInputProps,
  selectedPrefectures,
  onPrefecturesChange,
  sort,
  defaultSort,
  onSortChange,
  sortOptions,
  additionalFilters,
}: {
  query: string;
  onQueryChange: (value: string) => void;
  searchLabel: string;
  onSearchKeyDown?: KeyboardEventHandler<HTMLInputElement>;
  searchKeyShortcuts?: string;
  searchInputProps?: Pick<
    ComponentProps<"input">,
    "maxLength" | "onCompositionStart" | "onCompositionEnd"
  >;
  selectedPrefectures: ReadonlySet<string>;
  onPrefecturesChange: (value: Set<string>) => void;
  sort: BrandCatalogSort;
  defaultSort: BrandCatalogSort;
  onSortChange: (value: BrandCatalogSort) => void;
  sortOptions: readonly (readonly [BrandCatalogSort, string])[];
  additionalFilters?: {
    options: ReactNode;
    chips: readonly FilterChipProps[];
    onClear: () => void;
  };
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const backdrop = useBackdropDismiss(() => dialogRef.current?.close());
  const dialogId = useId();
  const hasChips =
    selectedPrefectures.size > 0 || Boolean(additionalFilters?.chips.length);
  const hasFilterSettings = hasChips || sort !== defaultSort;
  const dialogLabel = additionalFilters ? "絞り込み・並び順" : "地域・並び順";

  return (
    <div className="brand-list-filters">
      <div className="searchbox brand-list-search shop-brand-search">
        <Search size={19} aria-hidden="true" />
        <input
          {...searchInputProps}
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          onKeyDown={onSearchKeyDown}
          placeholder={searchLabel}
          aria-label={searchLabel}
          aria-keyshortcuts={searchKeyShortcuts}
        />
        {query && (
          <button
            type="button"
            onClick={() => onQueryChange("")}
            aria-label="検索をクリア"
          >
            <X size={18} aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          className={`shop-brand-filter-trigger${hasFilterSettings ? " is-active" : ""}`}
          aria-label={`${dialogLabel}を選ぶ`}
          aria-haspopup="dialog"
          aria-controls={dialogId}
          onClick={() => dialogRef.current?.showModal()}
        >
          <SlidersHorizontal size={19} aria-hidden="true" />
        </button>
      </div>
      {hasChips && (
        <div className="filter-selected" aria-label="選択中の絞り込み条件">
          {[...selectedPrefectures].map((prefecture) => (
            <FilterChip
              key={prefecture}
              label={prefecture}
              removeLabel={`${prefecture}の絞り込みを解除`}
              onRemove={() => {
                const next = new Set(selectedPrefectures);
                next.delete(prefecture);
                onPrefecturesChange(next);
              }}
            />
          ))}
          {additionalFilters?.chips.map((chip) => (
            <FilterChip key={chip.removeLabel} {...chip} />
          ))}
          <button
            type="button"
            className="clear-filters"
            onClick={
              additionalFilters?.onClear ??
              (() => onPrefecturesChange(new Set()))
            }
          >
            すべて解除
          </button>
        </div>
      )}
      <dialog
        id={dialogId}
        ref={dialogRef}
        className="shop-brand-filter-dialog"
        aria-labelledby={`${dialogId}-title`}
        {...backdrop}
      >
        <div className="shop-brand-filter-panel">
          <header className="shop-brand-filter-heading">
            <h3 id={`${dialogId}-title`}>{dialogLabel}</h3>
            <button
              type="button"
              className="shop-copy-close"
              aria-label="閉じる"
              onClick={() => dialogRef.current?.close()}
            >
              <X size={20} aria-hidden="true" />
            </button>
          </header>
          <FilterRadioOptions
            label="並び順"
            value={sort}
            onChange={onSortChange}
            options={sortOptions}
          />
          {additionalFilters?.options}
          <section aria-labelledby={`${dialogId}-region`}>
            <div className="filter-options-heading">
              <h4 id={`${dialogId}-region`} className="filter-options-label">
                都道府県
              </h4>
              <span>複数選択できます</span>
            </div>
            <BrandPrefectureOptions
              selectedPrefectures={selectedPrefectures}
              onPrefecturesChange={onPrefecturesChange}
            />
          </section>
        </div>
      </dialog>
    </div>
  );
}
