import { ChevronRight } from "lucide-react";
import { MarkButtons } from "../personal-marks";
import { shopMarkerLevel } from "@/lib/shop-marker";
import type { Shop } from "@/lib/types";
import { googleMapsShopUrl } from "@/lib/utils";
import { ShopBrandInfoNotice } from "@/components/shop-brand-info-notice";
import { ShopCardArt } from "@/components/shop-card-art";
import { MasterExternalLinks } from "@/components/master-external-links";
import { ShopBrandTags } from "./shop-brand-tags";
import { ShopCommentTrigger } from "./shop-comment-trigger";
import type { MapBrand, ShopBrandPreview } from "@/lib/shop-api";
import { followMapShopLink } from "@/lib/map-view";

export function ShopListCard({
  brandCount,
  brands,
  commentOpen,
  expanded,
  commentCount,
  loading,
  onBrandSelect,
  onCommentToggle,
  onHighlight,
  onSelect,
  onShopNavigate,
  onToggleBrands,
  preview,
  selected,
  shop,
  shopHref,
}: {
  brandCount?: number;
  brands?: MapBrand[];
  commentOpen: boolean;
  expanded: boolean;
  commentCount: number;
  loading: boolean;
  onBrandSelect: (brand: MapBrand) => void;
  onCommentToggle: (anchor: HTMLElement) => void;
  onHighlight: (shopId: string | null) => void;
  onSelect: () => void;
  onShopNavigate: () => void;
  onToggleBrands: () => void;
  preview?: ShopBrandPreview;
  selected: boolean;
  shop: Shop;
  shopHref: string;
}) {
  const location = [shop.prefecture, shop.city].filter(Boolean).join(" ");
  const count = brandCount ?? preview?.total;

  return (
    <div
      className={"shop-card " + (selected ? "active" : "")}
      onMouseEnter={() => onHighlight(shop.id)}
      onMouseLeave={() => onHighlight(null)}
      onFocus={() => onHighlight(shop.id)}
      onBlur={(event) => {
        if (
          !(event.relatedTarget instanceof Node) ||
          !event.currentTarget.contains(event.relatedTarget)
        )
          onHighlight(null);
      }}
    >
      <button
        type="button"
        className="shop-card-select"
        aria-label={`${shop.name}を地図で選択`}
        aria-pressed={selected}
        onClick={onSelect}
      />
      <div className="shop-card-head">
        <ShopCardArt shop={shop} />
        <h3>
          <a
            className="shop-card-title-link"
            href={shopHref}
            onClick={(event) => followMapShopLink(event, onShopNavigate)}
          >
            <span>{shop.name}</span>
            <span className="shop-card-title-end">
              {count !== undefined && (
                <span
                  className={`shop-card-count-tag shop-map-marker-level-${shopMarkerLevel(count) ?? 0}`}
                >
                  <span className="sr-only">取扱銘柄数 </span>
                  {count}
                </span>
              )}
              <ChevronRight size={14} strokeWidth={1.8} aria-hidden="true" />
            </span>
          </a>
          {shop.seeking_brand_info && (
            <span className="shop-card-brand-count">
              <ShopBrandInfoNotice compact />
            </span>
          )}
        </h3>
        <div className="shop-card-actions">
          <ShopCommentTrigger
            shopName={shop.name}
            count={commentCount}
            open={commentOpen}
            onToggle={onCommentToggle}
          />
          <MarkButtons type="shop" name={shop.name} id={shop.id} />
        </div>
        <div className="shop-card-details">
          {location && <span className="shop-card-location">{location}</span>}
          <MasterExternalLinks
            website={shop.official_website_url}
            onlineShop={shop.online_shop_url}
            socials={shop.social_urls}
            googleMaps={googleMapsShopUrl(shop)}
            label={`${shop.name}の外部リンク`}
          />
        </div>
      </div>
      {count !== 0 && (
        <ShopBrandTags
          brands={brands}
          expanded={expanded}
          loading={loading}
          onBrandSelect={onBrandSelect}
          onToggle={onToggleBrands}
          preview={preview}
          shopId={shop.id}
        />
      )}
    </div>
  );
}
