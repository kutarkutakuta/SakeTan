import {
  shopBrandRankingBand,
  shopBrandRankingLabel,
} from "@/lib/shop-brand-order";
import type { MapBrand } from "@/lib/shop-api";
import type { ReactNode } from "react";

export function BrandTag({
  brand,
  href,
  onClick,
  art,
}: {
  brand: MapBrand;
  art?: ReactNode;
} & (
  { href?: string; onClick?: never } | { href?: never; onClick: () => void }
)) {
  const pending = brand.registration_status === "pending";
  const ranking = shopBrandRankingLabel(brand, {
    includeAllRegionalRanks: true,
  });
  const label = `${brand.name}${pending ? "（申請中）" : ""}${ranking ? `（${ranking}）` : ""}`;
  const props = {
    className: `brand-tag${pending ? " has-pending" : ""}${art ? " has-art" : ""}`,
    "data-ranking": shopBrandRankingBand(brand),
    title: ranking ?? undefined,
  };
  const text = (
    <>
      {brand.name}
      {pending && (
        <span className="pending-triangle" title="申請中" aria-hidden="true">
          △
        </span>
      )}
    </>
  );
  const content = art ? (
    <>
      {art}
      <span className="brand-tag-name">{text}</span>
    </>
  ) : (
    text
  );

  return href !== undefined ? (
    <a {...props} href={href} aria-label={label}>
      {content}
    </a>
  ) : onClick ? (
    <button
      {...props}
      type="button"
      onClick={onClick}
      aria-label={`${label}で絞り込む`}
    >
      {content}
    </button>
  ) : (
    <span {...props}>{content}</span>
  );
}
