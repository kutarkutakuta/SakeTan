"use client";

import { useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import type { RecordedBrand, RecordedShop } from "@/lib/shop-visits";
import { masterDetailHref } from "@/lib/master-navigation";
import { BrandCardArt } from "./brand-card-art";
import { ShopCardArt } from "./shop-card-art";
import { FootprintIcon } from "./footprint-icon";
import { NavigationIcon } from "./navigation-icon";
import { NumberedPagination } from "./numbered-pagination";
import { RecordedSortSelect, type RecordedSort } from "./recorded-sort-select";

const pageSize = 20;
const previewCount = 4;

function RecordedShopCard({
  shop,
  brands,
}: {
  shop: RecordedShop;
  brands: Map<string, RecordedBrand>;
}) {
  const [expanded, setExpanded] = useState(false);
  const extra = shop.brand_ids.length - previewCount;
  const ids = expanded ? shop.brand_ids : shop.brand_ids.slice(0, previewCount);
  return (
    <article className="recorded-brand-card recorded-shop-card">
      <header className="recorded-brand-header">
        <div className="recorded-brand-art">
          <ShopCardArt shop={shop} interactive={false} />
        </div>
        <div className="recorded-brand-info">
          <h3>
            {shop.is_active ? (
              <a href={`/shops/${shop.id}`}>{shop.name}</a>
            ) : (
              shop.name
            )}
            {shop.visited && (
              <FootprintIcon
                className="shop-visited-icon"
                size={19}
                aria-label="訪問済み"
              />
            )}
          </h3>
          <span className="muted">
            {[shop.prefecture, shop.city].filter(Boolean).join(" ")}
          </span>
        </div>
      </header>
      {ids.length > 0 && (
        <div className="recorded-shop-brands">
          {ids.map((id) => {
            const brand = brands.get(id);
            if (!brand) return null;
            const label = (
              <>
                <BrandCardArt brewery={brand.breweries} />
                <span className="recorded-shop-brand-name">{brand.name}</span>
              </>
            );
            return brand.is_active === false ? (
              <span key={id}>{label}</span>
            ) : (
              <a
                key={id}
                className="entity-name-link"
                href={masterDetailHref("brand", id, "/my-ledger")}
              >
                {label}
              </a>
            );
          })}
          {extra > 0 && (
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded((value) => !value)}
            >
              {expanded ? "閉じる" : `＋${extra}銘柄`}
              <ChevronDown size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </article>
  );
}

export function RecordedShops({
  shops,
  brands,
  viewSwitch,
}: {
  shops: RecordedShop[];
  brands: RecordedBrand[];
  viewSwitch: ReactNode;
}) {
  const [sort, setSort] = useState<RecordedSort>("recent");
  const [visitedOnly, setVisitedOnly] = useState(false);
  const [page, setPage] = useState(1);
  const ref = useRef<HTMLElement>(null);
  const byId = new Map(brands.map((brand) => [brand.id, brand]));
  const sorted = visitedOnly
    ? shops.filter((shop) => shop.visited)
    : [...shops];
  if (sort === "name")
    sorted.sort((a, b) =>
      (a.name_kana || a.name).localeCompare(b.name_kana || b.name, "ja"),
    );
  if (sort === "count")
    sorted.sort((a, b) => b.brand_ids.length - a.brand_ids.length);
  const current = Math.min(
    page,
    Math.max(1, Math.ceil(sorted.length / pageSize)),
  );
  const offset = (current - 1) * pageSize;
  return (
    <section
      ref={ref}
      className="personal-ledger-history"
      aria-label="記録した酒屋"
    >
      <div className="ledger-views recorded-brands-toolbar ledger-collection-toolbar">
        {viewSwitch}
        <button
          type="button"
          className="ledger-visited-filter"
          aria-pressed={visitedOnly}
          onClick={() => {
            setVisitedOnly((value) => !value);
            setPage(1);
          }}
        >
          <FootprintIcon size={16} />
          行った
        </button>
        <RecordedSortSelect
          type="shop"
          sort={sort}
          onChange={(value) => {
            setSort(value);
            setPage(1);
          }}
        />
        <span aria-live="polite">{sorted.length}軒</span>
      </div>
      {sorted.length ? (
        <div className="recorded-shops-grid">
          {sorted.slice(offset, offset + pageSize).map((shop) => (
            <RecordedShopCard key={shop.id} shop={shop} brands={byId} />
          ))}
        </div>
      ) : (
        <div className="card empty">
          <p>
            {visitedOnly
              ? "「行った」を付けた酒屋はまだありません。"
              : "「行った」を押した酒屋や、買った銘柄を記録した酒屋がここに並びます。"}
          </p>
          <a className="button ghost" href="/">
            <NavigationIcon name="map" />
            酒屋を探す
          </a>
        </div>
      )}
      <NumberedPagination
        page={current}
        count={sorted.length}
        pageSize={pageSize}
        label="酒屋"
        onChange={(next) => {
          setPage(next);
          ref.current?.scrollIntoView({ block: "start" });
        }}
      />
    </section>
  );
}
