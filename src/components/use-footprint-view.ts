"use client";

import { useEffect } from "react";
import { isFootprintBot, type FootprintType } from "@/lib/footprints";

const browserIdKey = "saketan:footprint-browser-id";

function browserId() {
  try {
    const stored = localStorage.getItem(browserIdKey);
    if (stored && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(stored))
      return stored;
    const id = crypto.randomUUID();
    localStorage.setItem(browserIdKey, id);
    return id;
  } catch {
    return undefined;
  }
}

export function useFootprintView(
  type: FootprintType | null,
  id: string | null,
  enabled: boolean,
) {
  useEffect(() => {
    if (!type || !id || !enabled || isFootprintBot(navigator.userAgent)) return;
    let sent = false;
    let timer = 0;

    function schedule() {
      window.clearTimeout(timer);
      if (sent || document.visibilityState !== "visible") return;
      timer = window.setTimeout(() => {
        if (document.visibilityState !== "visible") return;
        sent = true;
        void fetch("/api/footprints/view", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ type, id, browserId: browserId() }),
          keepalive: true,
        }).catch(() => undefined);
      }, 0);
    }
    schedule();
    document.addEventListener("visibilitychange", schedule);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [type, id, enabled]);
}
