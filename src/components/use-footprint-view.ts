"use client";

import { useEffect } from "react";
import { isFootprintBot, type FootprintType } from "@/lib/footprints";
import { supabase } from "@/lib/supabase/browser";
import {
  recentlyRecordedView,
  rememberRecordedView,
} from "@/lib/footprint-view-cache";

const browserIdKey = "saketan:footprint-browser-id";
const pendingViews = new Set<string>();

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
        const visitorId = browserId();
        const key = visitorId ? `${visitorId}:${type}:${id}` : undefined;
        const storage = visitorId ? window.localStorage : undefined;
        if (
          key &&
          (pendingViews.has(key) || recentlyRecordedView(key, storage))
        )
          return;
        if (key) pendingViews.add(key);
        const startedAt = Date.now();
        void (async () => {
          const db = await supabase();
          if (!db) return;
          const { data, error } = await db.auth.getSession();
          if (error) return;
          const token = data.session?.access_token;
          const response = await fetch("/api/footprints/view", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            credentials: "omit",
            body: JSON.stringify({ type, id, browserId: visitorId }),
            keepalive: true,
          });
          if (
            key &&
            response.ok &&
            response.headers.get("X-Saketan-Footprint-Recorded") === "1"
          )
            rememberRecordedView(key, startedAt, storage);
        })()
          .catch(() => undefined)
          .finally(() => {
            if (key) pendingViews.delete(key);
          });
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
