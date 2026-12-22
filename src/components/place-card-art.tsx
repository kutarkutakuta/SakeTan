import { NavigationIcon } from "./navigation-icon";

export function PlaceCardArt({
  type,
  className = "brand-card-art place-card-art",
}: {
  type: "brewery" | "shop";
  className?: string;
}) {
  return <NavigationIcon name={type} size={48} className={className} />;
}
