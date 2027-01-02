import { ChevronDown } from "lucide-react";

export type RecordedSort = "recent" | "count" | "name" | "region";

export function RecordedSortSelect({
  type,
  sort,
  onChange,
}: {
  type: "shop" | "brand";
  sort: RecordedSort;
  onChange: (sort: RecordedSort) => void;
}) {
  const shop = type === "shop";
  const short = {
    recent: "新しい順",
    count: shop ? "銘柄数順" : "酒屋数順",
    name: shop ? "酒屋名順" : "銘柄名順",
    region: "地域順",
  };
  return (
    <label>
      <span className="sort-label">並べ替え</span>
      <span className="compact-sort" aria-hidden="true">
        {short[sort]}
        <ChevronDown size={14} />
      </span>
      <select
        aria-label="並べ替え"
        value={sort}
        onChange={(event) => onChange(event.target.value as RecordedSort)}
      >
        <option value="recent">最近の記録順</option>
        <option value="count">
          {shop ? "買った銘柄が多い順" : "購入した酒屋が多い順"}
        </option>
        <option value="name">{short.name}</option>
        {!shop && <option value="region">{short.region}</option>}
      </select>
    </label>
  );
}
