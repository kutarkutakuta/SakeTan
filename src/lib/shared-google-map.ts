import { googleMapId, loadGoogleMaps } from "./google-maps";
import { markMapInitialized } from "./map-view";

export type GoogleMapLibraries = Awaited<ReturnType<typeof loadGoogleMaps>>;

type MapEntry = {
  instance: google.maps.Map;
  canvas: HTMLDivElement;
  libraries: GoogleMapLibraries;
};

let retainedMap: MapEntry | undefined;

export function loadSharedMapLibraries() {
  return retainedMap
    ? Promise.resolve(retainedMap.libraries)
    : loadGoogleMaps();
}

export function attachSharedGoogleMap(
  host: HTMLDivElement,
  libraries: GoogleMapLibraries,
  camera: { center: google.maps.LatLngLiteral; zoom: number },
) {
  let entry: MapEntry;
  let reused = false;
  if (retainedMap && !retainedMap.canvas.parentElement) {
    entry = retainedMap;
    host.append(entry.canvas);
    try {
      entry.instance.moveCamera(camera);
    } catch (error) {
      entry.canvas.remove();
      throw error;
    }
    reused = true;
  } else {
    // If two maps are actually visible at the same time, neither may steal the
    // other's canvas. Only the first map is kept after its host is removed.
    const canvas = document.createElement("div");
    canvas.className = "google-map-canvas";
    host.append(canvas);
    try {
      const instance = new libraries.maps.Map(canvas, {
        ...camera,
        mapId: googleMapId(),
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: false,
        clickableIcons: false,
        gestureHandling: "greedy",
      });
      entry = { instance, canvas, libraries };
    } catch (error) {
      canvas.remove();
      throw error;
    }
    if (!retainedMap) {
      retainedMap = entry;
      markMapInitialized();
    }
  }
  return {
    ...entry,
    reused,
    release() {
      if (entry.canvas.parentElement === host) entry.canvas.remove();
    },
  };
}
