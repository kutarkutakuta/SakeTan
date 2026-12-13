"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { useBackdropDismiss, useModalDialog } from "./use-modal-dialog";
import { useToast } from "./toast-provider";
import { errorMessage, fetchJson } from "@/lib/client";
import {
  matchInstagramBrands,
  type InstagramPost,
} from "@/lib/instagram-brand-review";
import type { Brand, PostShop, ShopBrandStatus } from "@/lib/types";

export function InstagramBrandDialog({
  shop,
  catalog,
  statuses,
  onAdd,
  onClose,
}: {
  shop: PostShop;
  catalog: readonly Brand[];
  statuses: ReadonlyMap<string, ShopBrandStatus>;
  onAdd: (brand: Brand) => Promise<boolean>;
  onClose: () => void;
}) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  const [posts, setPosts] = useState<InstagramPost[] | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const { showToast } = useToast();
  useModalDialog(dialog);
  const backdrop = useBackdropDismiss(onClose, busy);

  useEffect(() => {
    const controller = new AbortController();
    void fetchJson<{ posts: InstagramPost[] }>(
      "/api/instagram/recent-posts?shop_id=" + encodeURIComponent(shop.id),
      { signal: controller.signal, cache: "no-store" },
      "Instagramの投稿を取得できませんでした",
    )
      .then((result) => setPosts(result.posts))
      .catch((reason: unknown) => {
        if (!controller.signal.aborted)
          setError(
            errorMessage(reason, "Instagramの投稿を取得できませんでした"),
          );
      });
    return () => controller.abort();
  }, [shop.id, attempt]);

  const candidates = useMemo(
    () =>
      matchInstagramBrands(
        posts ?? [],
        catalog,
        (id) => statuses.get(id) === "available",
      ),
    [posts, catalog, statuses],
  );
  const chosen = candidates.filter(({ brand }) => selected.has(brand.id));

  async function addSelected() {
    if (saving.current || !chosen.length) return;
    saving.current = true;
    setBusy(true);
    setError("");
    const failed = new Set<string>();
    try {
      for (const { brand } of chosen) {
        if (!(await onAdd(brand))) failed.add(brand.id);
      }
      const added = chosen.length - failed.size;
      if (added) showToast(added + "銘柄を「取扱あり」にしました");
      setSelected(failed);
      if (failed.size)
        setError(
          failed.size +
            "銘柄を追加できませんでした。選択したまま再試行できます。",
        );
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      className="shop-copy-overlay"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!saving.current) onClose();
      }}
      {...backdrop}
    >
      <section className="shop-copy-dialog instagram-brand-dialog">
        <header className="shop-copy-head">
          <h2 id={titleId}>Instagramから銘柄を探す</h2>
          <button
            type="button"
            className="shop-copy-close"
            aria-label="閉じる"
            disabled={busy}
            onClick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </header>
        {error && (
          <p className="notice error" role="alert">
            {error}
          </p>
        )}
        {!posts &&
          (error ? (
            <button
              type="button"
              className="button ghost small"
              onClick={() => {
                setError("");
                setAttempt(attempt + 1);
              }}
            >
              再試行
            </button>
          ) : (
            <p className="muted" role="status">
              Instagramの投稿を読み込んでいます…
            </p>
          ))}
        {posts && (
          <>
            <p className="muted" role="status">
              {posts.length}投稿から{candidates.length}銘柄
            </p>
            {candidates.length > 0 && (
              <>
                <ul className="instagram-brand-candidates">
                  {candidates.map(({ brand, post, excerpt, count }) => (
                    <li key={brand.id}>
                      <label>
                        <input
                          type="checkbox"
                          checked={selected.has(brand.id)}
                          disabled={busy}
                          onChange={(event) => {
                            const checked = event.currentTarget.checked;
                            setSelected((current) => {
                              const next = new Set(current);
                              if (checked) next.add(brand.id);
                              else next.delete(brand.id);
                              return next;
                            });
                          }}
                        />
                        <span>
                          <strong>{brand.name}</strong>{" "}
                          <small className="muted">
                            {brand.breweries?.name ?? brand.brewery_name}
                          </small>
                          <span className="instagram-brand-excerpt muted">
                            {excerpt}
                          </span>
                        </span>
                      </label>
                      {post.permalink && (
                        <a
                          href={post.permalink}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={brand.name + "の投稿を開く"}
                        >
                          投稿{count > 1 ? "（" + count + "件）" : ""}
                        </a>
                      )}
                    </li>
                  ))}
                </ul>
                <div className="instagram-brand-actions">
                  <button
                    className="button"
                    type="button"
                    disabled={busy || !chosen.length}
                    onClick={() => void addSelected()}
                  >
                    {busy ? "追加しています…" : chosen.length + "銘柄を追加"}
                  </button>
                </div>
              </>
            )}
          </>
        )}
      </section>
    </dialog>
  );
}
