import type { ReactNode } from "react";
import { ArrowLeft, Store } from "lucide-react";

export function PostPageHeader({
  shopId,
  shopName,
  children,
}: {
  shopId?: string;
  shopName?: string;
  children?: ReactNode;
}) {
  return (
    <div className="page-head directory-page-head post-page-head">
      <div className="post-page-title">
        <h1>取扱銘柄の編集</h1>
        {shopId && (
          <a
            className="post-shop"
            href={`/shops/${encodeURIComponent(shopId)}`}
            title={shopName}
          >
            {shopName ? (
              <Store size={16} aria-hidden="true" />
            ) : (
              <ArrowLeft size={16} aria-hidden="true" />
            )}
            <span>{shopName ?? "酒屋に戻る"}</span>
          </a>
        )}
      </div>
      {children}
    </div>
  );
}
