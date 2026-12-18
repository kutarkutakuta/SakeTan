import { prefectures } from "./brand-index";
import { addressComponent } from "./google-address";
import { loadGoogleGeocoding } from "./google-maps";

type CurrentLocation = { latitude: number; longitude: number };

const locationKey = "saketan:current-location";
const locationMaxAge = 300000;
let lastLocation: CurrentLocation | undefined;
let cached: {
  location: CurrentLocation;
  retryAfter?: number;
  prefecture: string | null;
} | undefined;
let pending: Promise<string | null> | undefined;

export function rememberCurrentPosition(position: GeolocationPosition) {
  const location = {
    latitude: position.coords.latitude,
    longitude: position.coords.longitude,
  };
  lastLocation = location;
  try {
    window.sessionStorage.setItem(locationKey, JSON.stringify(location));
  } catch {
    // The position is still available during client-side navigation.
  }
  return location;
}

function readCurrentLocation(): CurrentLocation | undefined {
  if (lastLocation) return lastLocation;
  try {
    const saved = window.sessionStorage.getItem(locationKey);
    const location = saved ? (JSON.parse(saved) as CurrentLocation) : undefined;
    if (
      location &&
      Number.isFinite(location.latitude) && Math.abs(location.latitude) <= 90 &&
      Number.isFinite(location.longitude) && Math.abs(location.longitude) <= 180
    ) {
      lastLocation = location;
      return location;
    }
  } catch {
    // Fall back to the browser's location API.
  }
}

async function resolveCurrentPrefecture() {
  const savedLocation = readCurrentLocation();
  const permission = await navigator.permissions?.query({ name: "geolocation" });
  if (permission?.state === "denied") return null;
  if (!savedLocation && (!navigator.geolocation || permission?.state !== "granted"))
    return null;

  const location = savedLocation ?? rememberCurrentPosition(
    await new Promise<GeolocationPosition>((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        timeout: 5000,
        maximumAge: locationMaxAge,
      });
    }),
  );
  if (
    cached && (cached.retryAfter === undefined || Date.now() < cached.retryAfter) &&
    cached.location.latitude === location.latitude &&
    cached.location.longitude === location.longitude
  ) return cached.prefecture;

  const { Geocoder } = await loadGoogleGeocoding();
  const { results } = await new Geocoder().geocode({
    location: { lat: location.latitude, lng: location.longitude },
  });
  const prefecture = addressComponent(
    results[0]?.address_components,
    ["administrative_area_level_1"],
  );
  const result = prefectures.some((name) => name === prefecture) ? prefecture : null;
  cached = {
    location,
    prefecture: result,
    retryAfter: result ? undefined : Date.now() + 15000,
  };
  return result;
}

export function currentPrefecture() {
  pending ??= resolveCurrentPrefecture()
    .catch(() => null)
    .finally(() => {
      pending = undefined;
    });
  return pending;
}
