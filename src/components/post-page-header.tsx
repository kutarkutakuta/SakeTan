"use client";

import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";
import type { PostShop } from "@/lib/types";
import { MasterExternalLinks } from "./master-external-links";

export function PostPageHeader({
  shopId,
  shop,
  children,
}: {
  shopId?: string;
  shop?: PostShop;
  children?: ReactNode;
}) {
  const shopLocation = [shop?.prefecture, shop?.city].filter(Boolean).join(" ");

  return (
    <div className="post-page-head">
      <div className="post-page-title">
        <h1 className="post-page-heading">取扱銘柄の編集</h1>
        {shopId && (
          <div className="post-shop-line">
            <a
              className="post-shop"
              href={`/shops/${encodeURIComponent(shopId)}`}
              title={shop?.name}
            >
              <ArrowLeft size={16} aria-hidden="true" />
              <span>{shop?.name ?? "酒屋に戻る"}</span>
            </a>
            <div className="post-shop-meta">
              {shopLocation && (
                <span className="shop-heading-location">{shopLocation}</span>
              )}
              <MasterExternalLinks
                website={shop?.official_website_url}
                onlineShop={shop?.online_shop_url}
                socials={shop?.social_urls}
                label="酒屋の外部リンク"
              />
            </div>
          </div>
        )}
      </div>
      {children && <div className="post-page-tools">{children}</div>}
    </div>
  );
}
