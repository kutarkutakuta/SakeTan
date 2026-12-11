"use client";
import { useBackdropDismiss } from "@/components/use-modal-dialog";

import {
  useId,
  useRef,
  useState,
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
  searchActions,
  searchSuggestions,
  showPrefectureOptions = true,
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
    options?: ReactNode;
    chips: readonly FilterChipProps[];
    chipActions?: ReactNode;
    onClear: () => void;
  };
  searchActions?: ReactNode;
  searchSuggestions?: ReactNode;
  showPrefectureOptions?: boolean;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const suggestionsRef = useRef<HTMLDivElement>(null);
  const [searchFocused, setSearchFocused] = useState(false);
  const backdrop = useBackdropDismiss(() => dialogRef.current?.close());
  const dialogId = useId();
  const supportsSuggestions = searchSuggestions !== undefined;
  const showSuggestions = searchFocused && Boolean(searchSuggestions);

  function closeSuggestions() {
    searchRef.current?.focus();
    setSearchFocused(false);
  }
  const hasChips =
    selectedPrefectures.size > 0 || Boolean(additionalFilters?.chips.length);
  const hasFilterSettings =
    sort !== defaultSort || (showPrefectureOptions && hasChips);
  const dialogLabel = showPrefectureOptions
    ? additionalFilters
      ? "絞り込み・並び順"
      : "地域・並び順"
    : "並び順";

  return (
    <div className="brand-list-filters">
      <div className="brand-list-filter-row">
        <div
          className="searchbox brand-list-search shop-brand-search"
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget))
              setSearchFocused(false);
          }}
          onKeyDown={(event) => {
            const suggestions = suggestionsRef.current;
            if (
              !supportsSuggestions ||
              event.nativeEvent.isComposing ||
              event.nativeEvent.keyCode === 229
            )
              return;
            if (
              searchFocused &&
              (event.key === "Escape" ||
                (event.key === "Enter" && event.target === searchRef.current))
            ) {
              event.preventDefault();
              closeSuggestions();
              return;
            }
            if (
              !suggestions ||
              (event.key !== "ArrowDown" && event.key !== "ArrowUp")
            )
              return;
            if (
              event.target !== searchRef.current &&
              !suggestions.contains(event.target as Node)
            )
              return;
            const options = [
              ...suggestions.querySelectorAll<HTMLButtonElement>(
                "button.search-result",
              ),
            ];
            if (!options.length) return;
            const current = options.findIndex(
              (option) => option === document.activeElement,
            );
            const next =
              event.key === "ArrowDown"
                ? current + 1
                : current < 0
                  ? options.length - 1
                  : current - 1;
            event.preventDefault();
            if (next < 0) searchRef.current?.focus();
            else options[Math.min(next, options.length - 1)]?.focus();
          }}
        >
          <Search size={19} aria-hidden="true" />
          <input
            {...searchInputProps}
            ref={searchRef}
            value={query}
            onFocus={() => setSearchFocused(true)}
            onClick={() => setSearchFocused(true)}
            aria-controls={
              showSuggestions ? `${dialogId}-suggestions` : undefined
            }
            onChange={(event) => {
              setSearchFocused(true);
              onQueryChange(event.target.value);
            }}
            onKeyDown={onSearchKeyDown}
            enterKeyHint={supportsSuggestions ? "search" : undefined}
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
          {showSuggestions && (
            <div
              ref={suggestionsRef}
              id={`${dialogId}-suggestions`}
              className="search-results directory-brand-suggestions"
              role="region"
              aria-label="銘柄候補"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => searchRef.current?.focus()}
            >
              <div className="directory-brand-suggestions-head">
                <h3>銘柄候補</h3>
                <button
                  type="button"
                  className="shop-copy-close"
                  onClick={closeSuggestions}
                  aria-label="銘柄候補を閉じる"
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>
              {searchSuggestions}
            </div>
          )}
        </div>
        {searchActions}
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
          {additionalFilters?.chipActions}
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
          {showPrefectureOptions && (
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
          )}
        </div>
      </dialog>
    </div>
  );
}
