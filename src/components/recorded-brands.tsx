"use client";

import { useId, useRef, useState } from "react";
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

const recordedBrandsPageSize = 30;

type RecordedBrandSort = "recent" | "count" | "name";

function compareLatestRecord(a: RecordedBrand, b: RecordedBrand) {
  const first = a.encounters[0];
  const second = b.encounters[0];
  return (
    (second?.visited_on ?? "").localeCompare(first?.visited_on ?? "") ||
    (second?.created_at ?? "").localeCompare(first?.created_at ?? "")
  );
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
        {(ranking || multiple) && (
          <div className="recorded-brand-side">
            {multiple && (
              <span className="recorded-brand-count">
                {brand.encounters.length}回
              </span>
            )}
            {ranking && (
              <span
                className="brand-ranking-tag"
                data-ranking={shopBrandRankingBand(brand)}
                title={shopBrandRankingLabel(brand) ?? undefined}
              >
                {ranking.label}
              </span>
            )}
          </div>
        )}
      </div>
      {latest && (
        <div className="recorded-brand-latest">
          <span className="recorded-brand-latest-shop">
            <ShopEncounterLink encounter={latest} />
            {brand.encounters.some(
              (encounter) => encounter.shop_id !== latest.shop_id,
            ) && " ほか"}
          </span>
          {multiple ? (
            <button
              type="button"
              className="recorded-brand-history-trigger"
              aria-expanded={expanded}
              aria-controls={historyId}
              onClick={() => setExpanded((value) => !value)}
            >
              {expanded ? (
                "履歴"
              ) : (
                <time dateTime={latest.visited_on}>
                  {latest.visited_on.replaceAll("-", ".")}
                </time>
              )}
              <ChevronDown size={15} aria-hidden="true" />
            </button>
          ) : (
            <span className="recorded-brand-single-date">
              <time dateTime={latest.visited_on}>
                {latest.visited_on.replaceAll("-", ".")}
              </time>
              <span className="footprint-card-stamp" aria-hidden="true">
                記
              </span>
            </span>
          )}
        </div>
      )}
      {multiple && (
        <ul
          id={historyId}
          className="recorded-brand-history"
          hidden={!expanded}
        >
          {brand.encounters.map((encounter, index) => (
            <li
              key={`${encounter.shop_id}-${encounter.created_at ?? encounter.visited_on}-${index}`}
            >
              <time dateTime={encounter.visited_on}>
                {encounter.visited_on.replaceAll("-", ".")}
              </time>
              <ShopEncounterLink encounter={encounter} />
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

export function RecordedBrands({ brands }: { brands: RecordedBrand[] }) {
  const [sort, setSort] = useState<RecordedBrandSort>("recent");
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
      aria-label="記録した銘柄"
      ref={sectionRef}
      className="personal-ledger-history"
    >
      <div className="recorded-brands-toolbar">
        <label>
          並べ替え
          <select
            value={sort}
            onChange={(event) => {
              setSort(event.target.value as RecordedBrandSort);
              setPage(1);
            }}
          >
            <option value="recent">記帳日順</option>
            <option value="count">記録回数順</option>
            <option value="name">銘柄名順</option>
          </select>
        </label>
        <span aria-live="polite">
          {brands.length > recordedBrandsPageSize
            ? `${brands.length}件中 ${offset + 1}–${Math.min(offset + recordedBrandsPageSize, brands.length)}件`
            : `${brands.length}件の銘柄`}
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
        label="記録した銘柄"
        onChange={(next) => {
          setPage(next);
          sectionRef.current?.scrollIntoView({ block: "start" });
        }}
      />
    </section>
  );
}
