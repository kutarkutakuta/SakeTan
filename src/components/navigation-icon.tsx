export function NavigationIcon({
  name,
  size = 20,
  className,
}: {
  name:
    | "map"
    | "brand"
    | "trending"
    | "recent-trend"
    | "views"
    | "ledger"
    | "personal-ledger"
    | "shop"
    | "brewery";
  size?: number;
  className?: string;
}) {
  return (
    <img
      src={`/header-icons/${name}.png`}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      className={["navigation-art-icon", className].filter(Boolean).join(" ")}
    />
  );
}
