import type { Shop } from "@/lib/types";
import { InstagramProfileArt } from "./instagram-profile-art";
import { PlaceCardArt } from "./place-card-art";

export function ShopCardArt({
  shop,
  eager = false,
  interactive = true,
}: {
  shop: Pick<
    Shop,
    "name" | "social_urls" | "is_active" | "instagram_profile" | "icon"
  >;
  eager?: boolean;
  interactive?: boolean;
}) {
  return (
    <InstagramProfileArt
      account={shop}
      fallback={<PlaceCardArt type="shop" />}
      eager={eager}
      interactive={interactive}
    />
  );
}
