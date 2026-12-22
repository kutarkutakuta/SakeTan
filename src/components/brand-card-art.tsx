import type { Brewery } from "@/lib/types";
import { InstagramProfileArt } from "./instagram-profile-art";
import { DefaultEntityArt } from "./place-card-art";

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
  return <DefaultEntityArt type="brand" className={className} />;
}
