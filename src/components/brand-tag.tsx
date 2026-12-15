import {
  shopBrandRankingBand,
  shopBrandRankingLabel,
} from "@/lib/shop-brand-order";
import type { Brand } from "@/lib/types";

export function BrandTag({
  brand,
  href,
  onClick,
}: {
  brand: Brand;
} & (
  { href: string; onClick?: never } | { href?: never; onClick: () => void }
)) {
  const pending = brand.registration_status === "pending";
  const ranking = shopBrandRankingLabel(brand, {
    includeAllRegionalRanks: true,
  });
  const label = `${brand.name}${pending ? "（申請中）" : ""}${ranking ? `（${ranking}）` : ""}`;
  const props = {
    className: `brand-tag${pending ? " has-pending" : ""}`,
    "data-ranking": shopBrandRankingBand(brand),
    title: ranking ?? undefined,
  };
  const content = (
    <>
      {brand.name}
      {pending && (
        <span className="pending-triangle" title="申請中" aria-hidden="true">
          △
        </span>
      )}
    </>
  );

  return href !== undefined ? (
    <a {...props} href={href} aria-label={label}>
      {content}
    </a>
  ) : (
    <button
      {...props}
      type="button"
      onClick={onClick}
      aria-label={`${label}で絞り込む`}
    >
      {content}
    </button>
  );
}
