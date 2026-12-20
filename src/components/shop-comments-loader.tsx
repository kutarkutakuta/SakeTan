"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage, fetchJson, isAbortError } from "@/lib/client";
import type { ShopCommentThread } from "@/lib/types";

export function useShopCommentThread(shopId: string, enabled = true) {
  const [thread, setThread] = useState<ShopCommentThread | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const requestRef = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    const { signal } = controller;
    setLoading(true);
    setError("");
    try {
      const result = await fetchJson<ShopCommentThread>(
        `/api/shops/${shopId}/comment-thread`,
        { cache: "no-store", signal },
        "コメントを取得できませんでした",
      );
      if (!signal.aborted) setThread(result);
    } catch (reason) {
      if (signal.aborted || isAbortError(reason)) return;
      setError(errorMessage(reason, "コメントを取得できませんでした"));
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [shopId]);

  useEffect(() => {
    if (!enabled) return;
    void load();
    return () => requestRef.current?.abort();
  }, [load, enabled]);

  return { thread, error, loading, load };
}
