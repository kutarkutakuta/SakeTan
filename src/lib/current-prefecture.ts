import { prefectureAt, type PrefectureBoundary } from "./prefecture-boundaries";

type CurrentLocation = { latitude: number; longitude: number };

const locationKey = "saketan:current-location";
const locationMaxAge = 300000;
let lastLocation: CurrentLocation | undefined;
let boundaries: Promise<PrefectureBoundary[]> | undefined;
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
      Number.isFinite(location.latitude) &&
      Math.abs(location.latitude) <= 90 &&
      Number.isFinite(location.longitude) &&
      Math.abs(location.longitude) <= 180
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
  const permission = await navigator.permissions?.query({
    name: "geolocation",
  });
  if (permission?.state === "denied") return null;
  if (
    !savedLocation &&
    (!navigator.geolocation || permission?.state !== "granted")
  )
    return null;

  const location =
    savedLocation ??
    rememberCurrentPosition(
      await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          timeout: 5000,
          maximumAge: locationMaxAge,
        });
      }),
    );
  boundaries ??= fetch("/prefecture-boundaries-2026.json", {
    signal: AbortSignal.timeout(5000),
  })
    .then(async (response) => {
      if (!response.ok) throw new Error("都道府県の境界を取得できませんでした");
      const data: { boundaries: PrefectureBoundary[] } = await response.json();
      return data.boundaries;
    })
    .catch((error: unknown) => {
      boundaries = undefined;
      throw error;
    });
  return prefectureAt(await boundaries, location.latitude, location.longitude);
}

export function currentPrefecture() {
  pending ??= resolveCurrentPrefecture()
    .catch(() => null)
    .finally(() => {
      pending = undefined;
    });
  return pending;
}
