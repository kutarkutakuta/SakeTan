"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { BrandCardArt } from "./brand-card-art";
import { masterDetailHref } from "@/lib/master-navigation";
import {
  shopBrandRankingBand,
  shopBrandRankingLabel,
  shopBrandRankingTag,
} from "@/lib/shop-brand-order";
import type { RecordedBrand } from "@/lib/shop-visits";
import { NumberedPagination } from "./numbered-pagination";
import { NavigationIcon } from "./navigation-icon";
import { RecordedSortSelect, type RecordedSort } from "./recorded-sort-select";

const recordedBrandsPageSize = 30;

function compareLatestRecord(a: RecordedBrand, b: RecordedBrand) {
  const first = a.encounters[0];
  const second = b.encounters[0];
  return (second?.created_at ?? "").localeCompare(first?.created_at ?? "");
}

function ShopEncounterLink({
  encounter,
}: {
  encounter: RecordedBrand["encounters"][number];
}) {
  return encounter.shop_active === false ? (
    <span>{encounter.shop_name}</span>
  ) : (
    <a href={`/shops/${encounter.shop_id}`}>{encounter.shop_name}</a>
  );
}

function RecordedBrandCard({ brand }: { brand: RecordedBrand }) {
  const [expanded, setExpanded] = useState(false);
  const historyId = useId();
  const latest = brand.encounters[0];
  const multiple = brand.encounters.length > 1;
  const ranking = shopBrandRankingTag(brand);
  const brewery = brand.breweries;
  const prefecture = brewery?.prefecture ?? brand.prefecture;
  const breweryName =
    brewery?.name || brand.requested_brewery_name || "酒蔵未登録";
  return (
    <article className="recorded-brand-card">
      <div className="recorded-brand-header">
        <div className="recorded-brand-art">
          <BrandCardArt brewery={brewery} />
        </div>
        <div className="recorded-brand-info">
          <div className="brand-item-name">
            {brand.is_active === false ? (
              <strong>{brand.name}</strong>
            ) : (
              <a
                className="recorded-brand-identity brand-name-link"
                href={masterDetailHref("brand", brand.id, "/my-ledger")}
              >
                <strong>{brand.name}</strong>
              </a>
            )}
            {brand.registration_status === "pending" && (
              <span className="status-badge pending">申請中</span>
            )}
          </div>
          <div className="brand-item-meta">
            {prefecture && (
              <span className="recorded-brand-prefecture">{prefecture}</span>
            )}
            {brewery?.id && brewery.is_active !== false ? (
              <a
                className="recorded-brand-brewery directory-brewery-link"
                href={masterDetailHref("brewery", brewery.id, "/my-ledger")}
              >
                {breweryName}
              </a>
            ) : (
              <span className="recorded-brand-brewery">{breweryName}</span>
            )}
          </div>
        </div>
        {latest && (ranking || multiple) && (
          <div className="recorded-brand-side">
            {ranking && (
              <span
                className="brand-ranking-tag"
                data-ranking={shopBrandRankingBand(brand)}
                title={shopBrandRankingLabel(brand) ?? undefined}
              >
                {ranking.label}
              </span>
            )}
            {multiple && (
              <span className="recorded-brand-count">
                {brand.encounters.length}軒
              </span>
            )}
          </div>
        )}
      </div>
      {latest && (
        <div className="recorded-brand-latest">
          <span className="recorded-brand-latest-shop">
            <ShopEncounterLink encounter={latest} />
          </span>
          {multiple ? (
            <button
              type="button"
              className="recorded-brand-history-trigger"
              aria-expanded={expanded}
              aria-controls={historyId}
              onClick={() => setExpanded((value) => !value)}
            >
              {expanded ? "閉じる" : `ほか${brand.encounters.length - 1}軒`}
              <ChevronDown size={15} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      )}
      {multiple && (
        <ul
          id={historyId}
          className="recorded-brand-history"
          hidden={!expanded}
        >
          {brand.encounters.slice(1).map((encounter) => (
            <li key={encounter.shop_id}>
              <ShopEncounterLink encounter={encounter} />
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

export function RecordedBrands({
  brands,
  viewSwitch,
}: {
  brands: RecordedBrand[];
  viewSwitch: ReactNode;
}) {
  const [sort, setSort] = useState<RecordedSort>("recent");
  const [page, setPage] = useState(1);
  const sectionRef = useRef<HTMLElement>(null);
  const currentPage = Math.min(
    page,
    Math.max(1, Math.ceil(brands.length / recordedBrandsPageSize)),
  );
  const offset = (currentPage - 1) * recordedBrandsPageSize;
  const sortedBrands = [...brands].sort((a, b) => {
    const nameOrder =
      (a.name_kana || a.name).localeCompare(b.name_kana || b.name, "ja") ||
      a.id.localeCompare(b.id);
    if (sort === "name") return nameOrder;
    const recent = compareLatestRecord(a, b);
    return (
      (sort === "count" ? b.encounters.length - a.encounters.length : 0) ||
      recent ||
      nameOrder
    );
  });

  return (
    <section
      aria-label="買った銘柄"
      ref={sectionRef}
      className="personal-ledger-history"
    >
      <div className="ledger-views recorded-brands-toolbar ledger-collection-toolbar">
        {viewSwitch}
        <RecordedSortSelect
          type="brand"
          sort={sort}
          onChange={(value) => {
            setSort(value);
            setPage(1);
          }}
        />
        <span aria-live="polite">
          {brands.length}銘柄
          {brands.length > recordedBrandsPageSize && (
            <span className="brand-page-range">
              中 {offset + 1}–
              {Math.min(offset + recordedBrandsPageSize, brands.length)}件
            </span>
          )}
        </span>
      </div>
      {sortedBrands.length ? (
        <div className="recorded-brands-grid">
          {sortedBrands
            .slice(offset, offset + recordedBrandsPageSize)
            .map((brand) => (
              <RecordedBrandCard key={brand.id} brand={brand} />
            ))}
        </div>
      ) : (
        <div className="card empty">
          <p>
            まだ銘柄の記録がありません。
            <br />
            出会った日本酒を、酒帳に残してみませんか？
          </p>
          <a href="/" className="button ghost">
            <NavigationIcon name="map" />
            酒屋を探す
          </a>
        </div>
      )}
      <NumberedPagination
        page={currentPage}
        count={brands.length}
        pageSize={recordedBrandsPageSize}
        label="買った銘柄"
        onChange={(next) => {
          setPage(next);
          sectionRef.current?.scrollIntoView({ block: "start" });
        }}
      />
    </section>
  );
}
