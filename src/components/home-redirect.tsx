"use client";

import { useEffect } from "react";
import { hasRetainedMap, navigateMapPage } from "@/lib/map-view";

export function HomeRedirect() {
  useEffect(() => {
    if (
      hasRetainedMap() &&
      window.location.pathname + window.location.search !== "/"
    ) {
      navigateMapPage("/", true);
      return;
    }
    // Reload the static shell too, clearing any context saved from the old URL.
    window.location.replace("/");
  }, []);
  return null;
}
