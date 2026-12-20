import type { Shop } from "@/lib/types";
import { Store } from "lucide-react";
import { InstagramProfileArt } from "./instagram-profile-art";
import { PlaceCardArt } from "./place-card-art";

export function ShopCardArt({
  shop,
  eager = false,
  detail = false,
}: {
  shop: Pick<
    Shop,
    "name" | "social_urls" | "is_active" | "instagram_profile" | "icon"
  >;
  eager?: boolean;
  detail?: boolean;
}) {
  return (
    <InstagramProfileArt
      account={shop}
      fallback={
        detail ? (
          <Store
            className="brand-card-art shop-detail-store"
            strokeWidth={1.35}
            aria-hidden="true"
          />
        ) : (
          <PlaceCardArt type="shop" />
        )
      }
      eager={eager}
      interactive
    />
  );
}
