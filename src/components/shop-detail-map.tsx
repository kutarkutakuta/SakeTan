"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { NavigationIcon } from "./navigation-icon";
import { googleMapId, loadGoogleMaps } from "@/lib/google-maps";

export function ShopDetailMap({
  latitude,
  longitude,
  name,
  mapHref,
}: {
  latitude?: number | null;
  longitude?: number | null;
  name: string;
  mapHref: string;
}) {
  const element = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const hasPosition =
    typeof latitude === "number" &&
    Number.isFinite(latitude) &&
    typeof longitude === "number" &&
    Number.isFinite(longitude);

  useEffect(() => {
    if (!hasPosition || !element.current) return;
    const node = element.current;
    let cancelled = false;
    let marker: google.maps.marker.AdvancedMarkerElement | undefined;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      void loadGoogleMaps()
        .then(({ maps, marker: markers }) => {
          if (cancelled) return;
          const position = { lat: latitude!, lng: longitude! };
          const map = new maps.Map(node, {
            center: position,
            zoom: 15,
            mapId: googleMapId(),
            disableDefaultUI: true,
            gestureHandling: "cooperative",
            zoomControl: false,
            keyboardShortcuts: true,
            clickableIcons: false,
          });
          const pin = new markers.PinElement({
            background: "#b84a3a",
            borderColor: "#fff",
            glyphColor: "#fff",
          });
          marker = new markers.AdvancedMarkerElement({
            map,
            position,
            content: pin,
            title: name,
          });
          setFailed(false);
        })
        .catch(() => {
          if (!cancelled) setFailed(true);
        });
    });
    observer.observe(node);
    return () => {
      cancelled = true;
      observer.disconnect();
      if (marker) marker.map = null;
      node.replaceChildren();
    };
  }, [hasPosition, latitude, longitude, name]);

  return (
    <div className="shop-detail-map">
      {hasPosition && (
        <div
          ref={element}
          className="shop-detail-map-canvas"
          aria-label={`${name}の地図`}
        />
      )}
      {hasPosition && !failed ? (
        <Link className="shop-detail-map-open" href={mapHref}>
          <NavigationIcon name="map" size={18} />
          <span>地図を開く</span>
          <ChevronRight size={14} aria-hidden="true" />
        </Link>
      ) : (
        <Link className="shop-detail-map-fallback" href={mapHref}>
          <NavigationIcon name="map" size={22} />
          地図を開く
        </Link>
      )}
    </div>
  );
}
