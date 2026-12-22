import type { Brewery } from "@/lib/types";
import { InstagramProfileArt } from "./instagram-profile-art";
import { NavigationIcon } from "./navigation-icon";

export function BrandCardArt({
  brewery,
  eager = false,
  interactive = false,
}: {
  brewery?: Brewery | null;
  eager?: boolean;
  interactive?: boolean;
}) {
  return (
    <InstagramProfileArt
      account={brewery}
      fallback={<BrandBottleArt />}
      eager={eager}
      interactive={interactive}
    />
  );
}

export function BrandBottleArt({
  className = "brand-card-art",
}: {
  className?: string;
}) {
  return <NavigationIcon name="brand" size={48} className={className} />;
}
