"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { NavigationIcon } from "./navigation-icon";

// Encode a full Plus Code from the registered coordinates, without an API call.
function plusCode(latitude: number, longitude: number) {
  const alphabet = "23456789CFGHJMPQRVWX";
  let lat = Math.min(Math.floor((latitude + 90) * 8000), 1439999);
  let lng = Math.floor((longitude === 180 ? 0 : longitude + 180) * 8000);
  let code = "";
  for (let pair = 0; pair < 5; pair++) {
    code = alphabet[lat % 20] + alphabet[lng % 20] + code;
    lat = Math.floor(lat / 20);
    lng = Math.floor(lng / 20);
  }
  return code.slice(0, 8) + "+" + code.slice(8);
}

export function ShopDetailMap({
  latitude,
  longitude,
  googlePlaceId,
  name,
  mapHref,
}: {
  latitude?: number | null;
  longitude?: number | null;
  googlePlaceId?: string | null;
  name: string;
  mapHref: string;
}) {
  const hasPosition =
    typeof latitude === "number" &&
    Number.isFinite(latitude) &&
    Math.abs(latitude) <= 90 &&
    typeof longitude === "number" &&
    Number.isFinite(longitude) &&
    Math.abs(longitude) <= 180;
  const key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
  const embedUrl =
    hasPosition && key
      ? `https://www.google.com/maps/embed/v1/place?${new URLSearchParams({
          key,
          q: googlePlaceId?.trim()
            ? `place_id:${googlePlaceId.trim()}`
            : plusCode(latitude, longitude),
          center: `${latitude},${longitude}`,
          zoom: "15",
          language: "ja",
          region: "JP",
        })}`
      : null;

  return (
    <div className="shop-detail-map">
      {embedUrl ? (
        <>
          <iframe
            src={embedUrl}
            className="shop-detail-map-canvas"
            title={`${name}の地図`}
            loading="lazy"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
          />
          <Link
            className="shop-detail-map-open"
            href={mapHref}
            aria-label="地図を開く"
            title="地図を開く"
          >
            <NavigationIcon name="map" size={18} />
            <span>地図</span>
            <ChevronRight size={14} aria-hidden="true" />
          </Link>
        </>
      ) : (
        <Link className="shop-detail-map-fallback" href={mapHref}>
          <NavigationIcon name="map" size={22} />
          地図を開く
        </Link>
      )}
    </div>
  );
}
