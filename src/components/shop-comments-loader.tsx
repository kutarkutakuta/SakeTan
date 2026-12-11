"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage, fetchJson, isAbortError } from "@/lib/client";
import type { ShopCommentThread } from "@/lib/types";
import { ShopComments } from "./shop-comments";

export function useShopCommentThread(shopId: string, revision = 0) {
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
    void load();
    return () => requestRef.current?.abort();
  }, [load, revision]);

  return { thread, error, loading, load };
}

export function ShopCommentsLoader({
  shopId,
  revision,
  onCountChange,
}: {
  shopId: string;
  revision: number;
  onCountChange: (count: number) => void;
}) {
  const { thread, error, loading, load } = useShopCommentThread(
    shopId,
    revision,
  );

  useEffect(() => {
    if (thread) onCountChange(thread.comments.length);
  }, [onCountChange, thread]);

  if (loading && !thread)
    return (
      <section id="comments" className="comments-section">
        <p className="muted">コメントを読み込んでいます…</p>
      </section>
    );

  return (
    <section id="comments" className="comments-section">
      {error && (
        <>
          <p className="notice" role="alert">
            {error}
          </p>
          <button
            className="button small"
            type="button"
            onClick={() => void load()}
          >
            再読み込み
          </button>
        </>
      )}
      {thread && (
        <ShopComments
          comments={thread.comments}
          userId={thread.userId}
          admin={thread.admin}
          onChanged={() => void load()}
        />
      )}
    </section>
  );
}
