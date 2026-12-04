"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, Search, X } from "lucide-react";
import { errorMessage, fetchJson, mutate } from "@/lib/client";
import type { Shop } from "@/lib/types";

type CopyTargetSummary = {
  id: string;
  name: string;
  prefecture: string | null;
  city: string | null;
  add_count: number;
  skip_count: number;
};

export type ShopBrandCopyResult = {
  source_name: string;
  source_count: number;
  target_count: number;
  add_count: number;
  skip_count: number;
  copied_count?: number;
  targets: CopyTargetSummary[];
};

export type ShopBrandCopyDirection = "from" | "to";

function shopLocation(shop: Pick<Shop, "prefecture" | "city">) {
  return (
    [shop.prefecture, shop.city].filter(Boolean).join(" ") || "所在地未登録"
  );
}

export function ShopBrandCopyDialog({
  shop,
  direction,
  availableCount,
  onClose,
  onCopied,
}: {
  shop: Pick<Shop, "id" | "name">;
  direction: ShopBrandCopyDirection;
  availableCount: number;
  onClose: () => void;
  onCopied: (result: ShopBrandCopyResult) => Promise<void>;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Shop[]>([]);
  const [selected, setSelected] = useState<Map<string, Shop>>(new Map());
  const [searchBusy, setSearchBusy] = useState(false);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [copyBusy, setCopyBusy] = useState(false);
  const [preview, setPreview] = useState<ShopBrandCopyResult | null>(null);
  const [searchError, setSearchError] = useState("");
  const [copyError, setCopyError] = useState("");
  const incoming = direction === "from";
  const selectionLabel = incoming ? "コピー元" : "コピー先";
  const selection = useMemo(() => {
    const selectedIds = [...selected.keys()];
    if (!selectedIds.length) return null;
    return incoming
      ? { sourceId: selectedIds[0], targetIds: [shop.id] }
      : { sourceId: shop.id, targetIds: selectedIds };
  }, [incoming, selected, shop.id]);

  useEffect(() => {
    const dialog = dialogRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog?.showModal();
    searchRef.current?.focus();
    return () => {
      dialog?.close();
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  useEffect(() => {
    const normalizedQuery = query.trim();
    if (!normalizedQuery) {
      setResults([]);
      setSearchBusy(false);
      setSearchError("");
      return;
    }
    const abort = new AbortController();
    setSearchBusy(true);
    setSearchError("");
    setResults([]);
    const timer = setTimeout(async () => {
      try {
        const data = await fetchJson<{ shops?: Shop[] }>(
          `/api/search?scope=shops&q=${encodeURIComponent(normalizedQuery)}`,
          { signal: abort.signal },
          "酒屋を検索できませんでした",
        );
        if (!abort.signal.aborted)
          setResults(
            (data.shops ?? []).filter((result) => result.id !== shop.id),
          );
      } catch (reason) {
        if (!abort.signal.aborted)
          setSearchError(errorMessage(reason, "酒屋を検索できませんでした"));
      } finally {
        if (!abort.signal.aborted) setSearchBusy(false);
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [query, shop.id]);

  useEffect(() => {
    if (!selection) {
      setPreviewBusy(false);
      return;
    }
    const abort = new AbortController();
    setPreviewBusy(true);
    void (async () => {
      try {
        const params = new URLSearchParams({
          source_id: selection.sourceId,
          target_ids: selection.targetIds.join(","),
        });
        const data = await fetchJson<ShopBrandCopyResult>(
          `/api/shops/brands/copy-preview?${params}`,
          { signal: abort.signal },
          "コピー内容を確認できませんでした",
        );
        if (!abort.signal.aborted) setPreview(data);
      } catch (reason) {
        if (!abort.signal.aborted)
          setCopyError(
            errorMessage(reason, "コピー内容を確認できませんでした"),
          );
      } finally {
        if (!abort.signal.aborted) setPreviewBusy(false);
      }
    })();
    return () => abort.abort();
  }, [selection]);

  function toggleShop(shop: Shop) {
    setPreview(null);
    setCopyError("");
    setSelected((current) => {
      const next = new Map(current);
      if (next.delete(shop.id)) return next;
      if (incoming) next.clear();
      if (next.size < 10) next.set(shop.id, shop);
      return next;
    });
  }

  async function copyBrands() {
    if (!selection || !preview?.add_count || copyBusy) return;
    setCopyBusy(true);
    setCopyError("");
    try {
      const result = await mutate<ShopBrandCopyResult>({
        kind: "shop_brand_copy",
        source_shop_id: selection.sourceId,
        target_shop_ids: selection.targetIds,
      });
      await onCopied(result.id);
    } catch (reason) {
      setCopyError(errorMessage(reason, "コピーできませんでした"));
    } finally {
      setCopyBusy(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="shop-copy-overlay"
      aria-labelledby="shop-copy-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!copyBusy) onClose();
      }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !copyBusy) onClose();
      }}
    >
      <section className="shop-copy-dialog">
        <div className="shop-copy-handle" aria-hidden="true" />
        <div className="shop-copy-head">
          <div>
            <span className="eyebrow">
              {incoming ? `コピー先 ${shop.name}` : `${shop.name}の取扱情報`}
            </span>
            <h2 id="shop-copy-title">
              {incoming ? "他店舗からコピー" : "他店舗へコピー"}
            </h2>
          </div>
          <button
            type="button"
            className="shop-copy-close"
            aria-label="閉じる"
            disabled={copyBusy}
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>

        <p className="shop-copy-description">
          {incoming
            ? "選んだ酒屋の「取扱あり」の銘柄を追加します。登録済みの銘柄はスキップします。"
            : `「取扱あり」の${availableCount}銘柄をコピーします。コピー先にある情報と、発見日・投稿は変更しません。`}
        </p>

        <label className="shop-copy-search">
          <span>{selectionLabel}の酒屋を検索</span>
          <span className="searchbox">
            <Search size={19} />
            <input
              ref={searchRef}
              value={query}
              disabled={copyBusy}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="酒屋名・かな"
            />
            {query && (
              <button
                type="button"
                aria-label="検索をクリア"
                disabled={copyBusy}
                onClick={() => setQuery("")}
              >
                <X size={18} />
              </button>
            )}
          </span>
        </label>

        <div className="shop-copy-selection-head">
          <strong>{selectionLabel}</strong>
          {!incoming && <span>{selected.size}/10店舗</span>}
        </div>

        {selected.size > 0 && (
          <div
            className="shop-copy-selected"
            aria-label={`選択した${selectionLabel}`}
          >
            {[...selected.values()].map((shop) => (
              <button
                type="button"
                key={shop.id}
                onClick={() => toggleShop(shop)}
                disabled={copyBusy}
                aria-label={`${shop.name}を${selectionLabel}から外す`}
              >
                <span>{shop.name}</span>
                <X size={16} />
              </button>
            ))}
          </div>
        )}

        {query.trim() && (
          <div className="shop-copy-results" aria-live="polite">
            {searchBusy ? (
              <p>検索しています…</p>
            ) : searchError ? null : results.length ? (
              results.map((shop) => {
                const checked = selected.has(shop.id);
                return (
                  <label className="shop-copy-result" key={shop.id}>
                    <input
                      type={incoming ? "radio" : "checkbox"}
                      name="shop-copy-selection"
                      checked={checked}
                      disabled={
                        copyBusy ||
                        (!incoming && !checked && selected.size >= 10)
                      }
                      onChange={() => toggleShop(shop)}
                    />
                    <span>
                      <strong>{shop.name}</strong>
                      <small>{shopLocation(shop)}</small>
                    </span>
                    {checked && <Check size={19} aria-hidden="true" />}
                  </label>
                );
              })
            ) : (
              <p>条件に合う酒屋がありません。</p>
            )}
          </div>
        )}

        {selected.size > 0 && (
          <section className="shop-copy-preview" aria-live="polite">
            <h3>コピー内容</h3>
            {previewBusy ? (
              <p>確認しています…</p>
            ) : preview && !preview.source_count ? (
              <p>コピー元に「取扱あり」の銘柄がありません。</p>
            ) : preview ? (
              <>
                <div className="shop-copy-totals">
                  <div>
                    <strong>{preview.add_count}</strong>
                    <span>追加</span>
                  </div>
                  <div>
                    <strong>{preview.skip_count}</strong>
                    <span>既存のためスキップ</span>
                  </div>
                </div>
                {!incoming && (
                  <ul>
                    {preview.targets.map((target) => (
                      <li key={target.id}>
                        <span>{target.name}</span>
                        <span>
                          追加 {target.add_count}件／スキップ{" "}
                          {target.skip_count}件
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : null}
          </section>
        )}

        {searchError && (
          <p className="notice error" role="alert">
            {searchError}
          </p>
        )}
        {copyError && (
          <p className="notice error" role="alert">
            {copyError}
          </p>
        )}

        <div className="shop-copy-actions">
          <button
            type="button"
            className="button ghost"
            disabled={copyBusy}
            onClick={onClose}
          >
            キャンセル
          </button>
          <button
            type="button"
            className="button"
            disabled={copyBusy || previewBusy || !preview?.add_count}
            onClick={() => void copyBrands()}
          >
            <Copy size={18} />
            {copyBusy
              ? "コピーしています…"
              : preview?.add_count
                ? `${preview.add_count}件をコピー`
                : "コピー対象なし"}
          </button>
        </div>
      </section>
    </dialog>
  );
}
