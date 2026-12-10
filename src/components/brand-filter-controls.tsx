"use client";

import { useId } from "react";
import { X } from "lucide-react";
import { prefectures } from "@/lib/brand-index";

export function toggleFilterValue<T>(current: ReadonlySet<T>, value: T) {
  const next = new Set(current);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
}

export function BrandPrefectureOptions({
  selectedPrefectures,
  onPrefecturesChange,
}: {
  selectedPrefectures: ReadonlySet<string>;
  onPrefecturesChange: (value: Set<string>) => void;
}) {
  return (
    <div
      className="filter-links filter-region-options"
      role="group"
      aria-label="県で絞り込む"
    >
      {prefectures.map((value) => (
        <button
          type="button"
          key={value}
          aria-label={value}
          aria-pressed={selectedPrefectures.has(value)}
          onClick={() =>
            onPrefecturesChange(toggleFilterValue(selectedPrefectures, value))
          }
        >
          {value === "北海道" ? value : value.replace(/[都府県]$/, "")}
        </button>
      ))}
    </div>
  );
}

export type FilterChipProps = {
  label: string;
  removeLabel: string;
  onRemove: () => void;
};

export function FilterChip({ label, removeLabel, onRemove }: FilterChipProps) {
  return (
    <button
      type="button"
      className="filter-selected-chip"
      aria-label={removeLabel}
      onClick={onRemove}
    >
      {label}
      <X size={14} aria-hidden="true" />
    </button>
  );
}

export function FilterRadioOptions<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: readonly (readonly [T, string])[];
}) {
  const name = useId();
  return (
    <fieldset className="filter-radio-group">
      <legend>{label}</legend>
      <div className="filter-radio-options">
        {options.map(([option, text]) => (
          <label key={option}>
            <input
              type="radio"
              name={name}
              value={option}
              checked={value === option}
              onChange={() => onChange(option)}
            />
            <span>{text}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function BrandFilterCount({
  visibleCount,
  totalCount,
}: {
  visibleCount: number;
  totalCount: number;
}) {
  return (
    <span className="brand-filter-count" aria-live="polite">
      {visibleCount}件表示 <span className="muted">/ {totalCount}件</span>
    </span>
  );
}
