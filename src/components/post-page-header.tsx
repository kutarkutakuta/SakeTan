import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import type { PostShop } from "@/lib/types";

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
    <div className="page-head directory-page-head post-page-head">
      <div className="post-page-title">
        <h1>取扱銘柄の編集</h1>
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
      {children}
    </div>
  );
}
