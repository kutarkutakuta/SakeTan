import { Bookmark } from "lucide-react";
import { FootprintIcon } from "../footprint-icon";

export function MapMarkFilter<T extends string>({
  kind,
  options,
  value,
  onSelect,
}: {
  kind: "visit" | "interest";
  options: Record<T, string>;
  value: T;
  onSelect: (value: T) => void;
}) {
  const isVisit = kind === "visit";
  const label = isVisit ? "訪問状況" : "気になる";
  const title = label + "：" + options[value];
  return (
    <details
      className="map-visit-filter"
      data-active={value !== "all"}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget))
          event.currentTarget.open = false;
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.currentTarget.open = false;
          event.currentTarget.querySelector("summary")?.focus();
        }
      }}
    >
      <summary
        className="icon-button map-visit-filter-trigger"
        aria-label={title}
        title={title}
      >
        {isVisit ? (
          <FootprintIcon size={21} aria-hidden="true" />
        ) : (
          <Bookmark size={21} aria-hidden="true" />
        )}
      </summary>
      <div
        className="map-visit-filter-options"
        role="group"
        aria-label={label + "で酒屋を絞り込む"}
      >
        {(Object.keys(options) as T[]).map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={value === key}
            onClick={(event) => {
              const menu = event.currentTarget.closest("details");
              if (menu) {
                menu.open = false;
                menu.querySelector("summary")?.focus();
              }
              onSelect(key);
            }}
          >
            {options[key]}
          </button>
        ))}
      </div>
    </details>
  );
}
