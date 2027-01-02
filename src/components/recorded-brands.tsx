"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { BrandCardArt } from "./brand-card-art";
import { brandPrefecture, sortBrands } from "@/lib/brand-index";
import { masterDetailHref } from "@/lib/master-navigation";
import { dateLabel } from "@/lib/utils";
import {
  shopBrandRankingBand,
  shopBrandRankingLabel,
  shopBrandRankingTag,
} from "@/lib/shop-brand-order";
import type { RecordedBrand } from "@/lib/shop-visits";
import { NumberedPagination } from "./numbered-pagination";
import { NavigationIcon } from "./navigation-icon";
import { RecordedSortSelect, type RecordedSort } from "./recorded-sort-select";
import { useBackdropDismiss, useModalDialog } from "./use-modal-dialog";

const recordedBrandsPageSize = 60;
const shelfHref = "/my-ledger?tab=brands";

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
    <a className="entity-name-link" href={`/shops/${encounter.shop_id}`}>
      {encounter.shop_name}
    </a>
  );
}

function RecordedBrandDetails({
  brand,
  onClose,
}: {
  brand: RecordedBrand;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const ranking = shopBrandRankingTag(brand);
  const brewery = brand.breweries;
  const prefecture = brewery?.prefecture ?? brand.prefecture;
  const breweryName =
    brewery?.name || brand.requested_brewery_name || "酒蔵未登録";

  useModalDialog(dialog, { initialFocus: closeButton });
  const backdrop = useBackdropDismiss(close);

  function close() {
    dialog.current?.close();
    onClose();
  }

  return createPortal(
    <dialog
      ref={dialog}
      className="shop-copy-overlay recorded-brand-overlay"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      {...backdrop}
    >
      <section className="shop-copy-dialog recorded-brand-details">
        <header className="recorded-brand-detail-head">
          <BrandCardArt brewery={brewery} />
          <div>
            <h2 id={titleId}>
              {brand.is_active === false ? (
                brand.name
              ) : (
                <a
                  className="brand-name-link"
                  href={masterDetailHref("brand", brand.id, shelfHref)}
                >
                  {brand.name}
                </a>
              )}
            </h2>
            <div className="recorded-brand-detail-meta">
              {prefecture && <span>{prefecture}</span>}
              {brewery?.id && brewery.is_active !== false ? (
                <a
                  className="entity-name-link"
                  href={masterDetailHref("brewery", brewery.id, shelfHref)}
                >
                  {breweryName}
                </a>
              ) : (
                <span>{breweryName}</span>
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
              {brand.registration_status === "pending" && (
                <span className="status-badge pending">申請中</span>
              )}
            </div>
          </div>
          <button
            ref={closeButton}
            type="button"
            className="shop-copy-close"
            aria-label="閉じる"
            onClick={close}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </header>
        <div className="recorded-brand-encounters">
          <h3>
            記録した酒屋 <span>{brand.encounters.length}軒</span>
          </h3>
          <ul>
            {brand.encounters.map((encounter) => (
              <li key={encounter.shop_id}>
                <ShopEncounterLink encounter={encounter} />
                {Number.isFinite(Date.parse(encounter.created_at)) && (
                  <time dateTime={encounter.created_at}>
                    {dateLabel(encounter.created_at)}
                  </time>
                )}
              </li>
            ))}
          </ul>
        </div>
      </section>
    </dialog>,
    document.body,
  );
}

function RecordedBrandTile({
  brand,
  prefectureLabel,
  onChoose,
}: {
  brand: RecordedBrand;
  prefectureLabel?: string;
  onChoose: (button: HTMLButtonElement) => void;
}) {
  return (
    <li>
      {prefectureLabel && (
        <span className="recorded-brand-shelf-prefecture">{prefectureLabel}</span>
      )}
      <button
        type="button"
        className="recorded-brand-tile"
        aria-haspopup="dialog"
        title={brand.name}
        onClick={(event) => onChoose(event.currentTarget)}
      >
        <span className="recorded-brand-tile-art">
          <BrandCardArt brewery={brand.breweries} />
        </span>
        <span className="recorded-brand-tile-name">{brand.name}</span>
      </button>
    </li>
  );
}

export function RecordedBrands({
  brands,
  viewSwitch,
}: {
  brands: RecordedBrand[];
  viewSwitch: ReactNode;
}) {
  const [sort, setSort] = useState<RecordedSort>("region");
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string>();
  const selectedBrand = brands.find(({ id }) => id === selectedId);
  const detailTrigger = useRef<HTMLButtonElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const currentPage = Math.min(
    page,
    Math.max(1, Math.ceil(brands.length / recordedBrandsPageSize)),
  );
  const offset = (currentPage - 1) * recordedBrandsPageSize;
  const sortedBrands =
    sort === "region"
      ? sortBrands(brands, "geographic")
      : [...brands].sort((a, b) => {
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
  const visibleBrands = sortedBrands.slice(
    offset,
    offset + recordedBrandsPageSize,
  );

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
        <ul className="recorded-brands-shelf">
          {visibleBrands.map((brand, index) => {
            const prefecture = brandPrefecture(brand) || "その他";
            const previousPrefecture = index
              ? brandPrefecture(visibleBrands[index - 1]) || "その他"
              : undefined;
            return (
              <RecordedBrandTile
                key={brand.id}
                brand={brand}
                prefectureLabel={
                  sort === "region" && prefecture !== previousPrefecture
                    ? prefecture
                    : undefined
                }
                onChoose={(button) => {
                  detailTrigger.current = button;
                  setSelectedId(brand.id);
                }}
              />
            );
          })}
        </ul>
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
      {selectedBrand && (
        <RecordedBrandDetails
          brand={selectedBrand}
          onClose={() => {
            setSelectedId(undefined);
            detailTrigger.current?.focus({ preventScroll: true });
          }}
        />
      )}
    </section>
  );
}
