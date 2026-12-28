"use client";
import { useEffect, useRef, type ReactNode } from "react";
import { BrandInfoLink } from "./brand-info-link";
import { BrandCardArt } from "./brand-card-art";
import { BrandTag } from "./brand-tag";
import { PlaceCardArt } from "./place-card-art";
import { InstagramProfileArt } from "./instagram-profile-art";
import { ShopCardArt } from "./shop-card-art";
import { MasterExternalLinks } from "./master-external-links";
import { ShopBrandInfoNotice } from "./shop-brand-info-notice";
import {
  directoryPrefecture,
  type DirectoryFilters,
  type DirectoryItem,
} from "@/lib/directory-index";
import { masterDetailHref } from "@/lib/master-navigation";
import { googleMapsShopUrl } from "@/lib/utils";
import {
  shopBrandRankingBand,
  shopBrandRankingLabel,
  shopBrandRankingTag,
} from "@/lib/shop-brand-order";
import type { BreweryBrand } from "@/lib/brewery-brands";
import type { Brand, Brewery, EntityType, Shop } from "@/lib/types";

export function DirectoryCard({
  type,
  item,
  returnTo,
  relatedCount,
  breweryBrands,
  titleAction,
  personalActions,
  footer,
  error,
  onFilterChange,
}: {
  type: EntityType;
  item: DirectoryItem;
  returnTo: string;
  relatedCount?: number;
  breweryBrands?: BreweryBrand[];
  titleAction?: ReactNode;
  personalActions?: ReactNode;
  footer?: ReactNode;
  error: boolean;
  onFilterChange?: (patch: Partial<DirectoryFilters>) => void;
}) {
  const brand = type === "brand" ? (item as Brand) : null;
  const shop = type === "shop" ? (item as Shop) : null;
  const brewery = type === "brewery" ? (item as Brewery) : null;
  const shopNameRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const name = shopNameRef.current;
    if (!name) return;

    const fitName = () => {
      name.removeAttribute("data-name-size");
      if (name.scrollWidth > name.clientWidth) {
        name.dataset.nameSize = "compact";
      }
      if (name.scrollWidth > name.clientWidth) {
        name.dataset.nameSize = "minimum";
      }
    };

    let lastWidth = -1;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;
      if (width === lastWidth) return;
      lastWidth = width;
      fitName();
    });
    observer.observe(name);
    document.fonts.addEventListener("loadingdone", fitName);
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener("loadingdone", fitName);
    };
  }, [type, item.name]);

  const rankingTag = brand ? shopBrandRankingTag(brand) : null;
  const prefecture = directoryPrefecture(type, item);
  const breweryId = brand?.breweries?.id;
  const breweryName =
    brand?.breweries?.name || brand?.requested_brewery_name || "酒蔵未登録";
  const href =
    type === "shop"
      ? `/shops/${item.id}?${new URLSearchParams({ return_to: returnTo })}`
      : masterDetailHref(type, item.id, returnTo);
  return (
    <article
      className={`brand-item directory-item has-brand-art directory-${type}-item`}
    >
      {brand?.registration_status === "pending" && (
        <span className="status-badge pending directory-pending-badge">
          申請中
        </span>
      )}
      {brand ? (
        <BrandCardArt brewery={brand.breweries} interactive />
      ) : shop ? (
        <div className="directory-shop-art">
          <ShopCardArt shop={shop} />
          <div className="directory-shop-count">
            <span
              className="directory-related-count"
              title={
                relatedCount === undefined
                  ? error
                    ? "銘柄数不明"
                    : "銘柄数確認中"
                  : undefined
              }
            >
              {relatedCount !== undefined
                ? `${relatedCount}銘柄`
                : error
                  ? "不明"
                  : "確認中"}
            </span>
            {shop.seeking_brand_info && <ShopBrandInfoNotice compact />}
          </div>
        </div>
      ) : (
        <InstagramProfileArt
          account={brewery}
          fallback={<PlaceCardArt type="brewery" />}
          interactive
        />
      )}
      <div className="brand-item-copy">
        <div className="brand-item-name">
          {brand ? (
            <BrandInfoLink
              brandId={item.id}
              brandName={item.name}
              returnTo={returnTo}
            />
          ) : (
            <div className="directory-place-title">
              <a
                className="brand-name-link"
                href={href}
                title={shop ? item.name : undefined}
              >
                <strong ref={shop ? shopNameRef : undefined}>
                  {item.name}
                </strong>
              </a>
            </div>
          )}
          {!brand && personalActions && (
            <div className="directory-personal">{personalActions}</div>
          )}
          {item.name_kana && (
            <span className="brand-item-kana">{item.name_kana}</span>
          )}
        </div>
        {brand && personalActions && (
          <div className="directory-personal">{personalActions}</div>
        )}
        {titleAction && (
          <div className="directory-card-title-action">{titleAction}</div>
        )}
        <div className="brand-item-meta">
          {prefecture &&
            (onFilterChange ? (
              <button
                type="button"
                aria-label={`${prefecture}で絞り込む`}
                onClick={() =>
                  onFilterChange(
                    shop
                      ? { region: { prefecture }, prefectures: new Set() }
                      : { prefectures: new Set([prefecture]) },
                  )
                }
              >
                {prefecture}
              </button>
            ) : (
              <span>{prefecture}</span>
            ))}
          {breweryId ? (
            <a
              className="directory-brewery-link"
              href={masterDetailHref("brewery", breweryId, returnTo)}
            >
              {breweryName}
            </a>
          ) : brand ? (
            <span>{breweryName}</span>
          ) : null}
          {!brand &&
            (shop ? (
              <span>{shop.city || "所在地未登録"}</span>
            ) : !prefecture ? (
              <span>所在地未登録</span>
            ) : null)}
          {brewery && (
            <MasterExternalLinks
              website={brewery.website_url}
              socials={brewery.social_urls}
              label={`${item.name}の外部リンク`}
            />
          )}
          {shop && (
            <MasterExternalLinks
              website={shop.official_website_url}
              onlineShop={shop.online_shop_url}
              socials={shop.social_urls}
              googleMaps={googleMapsShopUrl(shop)}
              label={`${item.name}の外部リンク`}
            />
          )}
        </div>
        {brand && (
          <div className="directory-brand-related">
            {rankingTag && (
              <span
                className="brand-ranking-tag"
                data-ranking={shopBrandRankingBand(brand)}
                title={shopBrandRankingLabel(brand) ?? undefined}
              >
                {rankingTag.label}
              </span>
            )}
            <span className="directory-related-count">
              取扱{" "}
              {relatedCount !== undefined
                ? `${relatedCount}店`
                : error
                  ? "不明"
                  : "確認中"}
            </span>
          </div>
        )}
        {footer && <div className="directory-card-footer">{footer}</div>}
      </div>
      {type === "brewery" &&
        (breweryBrands?.length ? (
          <ul
            className="directory-brewery-brands"
            aria-label={`${item.name}の銘柄`}
          >
            {breweryBrands.map((breweryBrand) => (
              <li key={breweryBrand.id}>
                <BrandTag
                  brand={breweryBrand}
                  href={masterDetailHref("brand", breweryBrand.id, returnTo)}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="directory-brewery-brands-status">
            {breweryBrands
              ? "登録銘柄なし"
              : error
                ? "銘柄を取得できませんでした"
                : "銘柄を確認中…"}
          </p>
        ))}
    </article>
  );
}
