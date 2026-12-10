import type { ReactNode } from "react";

export function DetailLoading({
  label = "登録情報",
  children,
}: {
  label?: string;
  children?: ReactNode;
}) {
  return (
    <main id="main" className="page master-detail-page">
      <div className="page-head master-detail-head master-detail-banner">
        {children ? (
          <h1>{label}</h1>
        ) : (
          <div className="detail-loading-title" role="status">
            <span className="sr-only">{label}を読み込んでいます…</span>
          </div>
        )}
      </div>
      {children}
    </main>
  );
}
