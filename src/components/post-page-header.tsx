"use client";

import { ArrowLeft } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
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
  const start = useRef<HTMLSpanElement>(null);
  const [compact, setCompact] = useState(false);
  const shopLocation = [shop?.prefecture, shop?.city].filter(Boolean).join(" ");

  useEffect(() => {
    const marker = start.current;
    if (!marker) return;
    const observer = new IntersectionObserver(([entry]) => {
      setCompact(entry.boundingClientRect.bottom <= 0);
    });
    observer.observe(marker);
    return () => observer.disconnect();
  }, []);

  return (
    <>
      {children && (
        <span ref={start} className="post-page-start" aria-hidden="true" />
      )}
      <div className="post-page-head" data-compact={compact}>
        <div className="post-page-title">
          <div className="post-page-heading">
            <h1>取扱銘柄の編集</h1>
            <MasterExternalLinks
              variant="outline"
              website={shop?.official_website_url}
              onlineShop={shop?.online_shop_url}
              socials={shop?.social_urls}
              label="酒屋の外部リンク"
            />
          </div>
          {shopId && (
            <a
              className="post-shop"
              href={`/shops/${encodeURIComponent(shopId)}`}
              title={shop?.name}
            >
              <ArrowLeft size={16} aria-hidden="true" />
              <span className="post-shop-label">
                <span>{shop?.name ?? "酒屋に戻る"}</span>
                {shopLocation && (
                  <span className="shop-heading-location">{shopLocation}</span>
                )}
              </span>
            </a>
          )}
        </div>
        {children && <div className="post-page-tools">{children}</div>}
      </div>
    </>
  );
}
