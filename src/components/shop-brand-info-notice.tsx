const requestTooltip = "銘柄情報を教えてください！";

export function ShopBrandInfoNotice({
  compact = false,
}: {
  compact?: boolean;
}) {
  if (compact)
    return (
      <span
        className="shop-brand-info-notice compact"
        role="img"
        aria-label={requestTooltip}
        tabIndex={0}
      >
        <span className="shop-brand-info-emoji" aria-hidden="true">
          🙏
        </span>
        <span className="shop-brand-info-tooltip" aria-hidden="true">
          {requestTooltip}
        </span>
      </span>
    );

  return (
    <span className="shop-brand-info-notice">
      <span className="shop-brand-info-emoji" aria-hidden="true">
        🙏
      </span>
      銘柄教えて
    </span>
  );
}
