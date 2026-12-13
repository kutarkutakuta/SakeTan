"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { useBackdropDismiss, useModalDialog } from "./use-modal-dialog";
import { useToast } from "./toast-provider";
import { RecordDate } from "./record-date";
import { brandPrefecture } from "@/lib/brand-index";
import { errorMessage, fetchJson } from "@/lib/client";
import {
  matchInstagramBrands,
  matchInstagramIntakes,
  type InstagramIntakeEvidence,
  type InstagramPost,
} from "@/lib/instagram-brand-review";
import { loadDirectoryCatalog } from "@/lib/directory-catalog";
import type { Brand, Brewery, PostShop, ShopBrandStatus } from "@/lib/types";

function IntakeExcerpt({ evidence }: { evidence: InstagramIntakeEvidence }) {
  return (
    <span className="instagram-brand-excerpt muted">
      {evidence.excerpt.map(({ text, marked }, index) =>
        marked ? <mark key={index}>{text}</mark> : text,
      )}
    </span>
  );
}

function intakeLabel(evidence: InstagramIntakeEvidence) {
  return evidence.kind === "first" ? "初入荷 · 要確認" : "取扱開始";
}

export function InstagramBrandDialog({
  shop,
  catalog,
  statuses,
  open,
  onAdd,
  onClose,
  onRequestBrand,
}: {
  shop: PostShop;
  catalog: readonly Brand[];
  statuses: ReadonlyMap<string, ShopBrandStatus>;
  open: boolean;
  onAdd: (brand: Brand) => Promise<boolean>;
  onClose: () => void;
  onRequestBrand: () => void;
}) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  const [posts, setPosts] = useState<InstagramPost[] | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadRequest, setLoadRequest] = useState<{ after?: string }>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [breweries, setBreweries] = useState<Brewery[]>([]);
  const [breweryError, setBreweryError] = useState(false);
  const { showToast } = useToast();
  useModalDialog(dialog, { open });
  const backdrop = useBackdropDismiss(onClose, busy);

  useEffect(() => {
    const controller = new AbortController();
    void loadDirectoryCatalog("brewery", controller.signal)
      .then((items) => {
        if (!controller.signal.aborted) setBreweries(items);
      })
      .catch(() => {
        if (!controller.signal.aborted) setBreweryError(true);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ shop_id: shop.id });
    if (loadRequest.after) params.set("after", loadRequest.after);
    void fetchJson<{ posts: InstagramPost[]; nextCursor: string | null }>(
      "/api/instagram/recent-posts?" + params,
      { signal: controller.signal, cache: "no-store" },
      "Instagramの投稿を取得できませんでした",
    )
      .then((result) => {
        if (controller.signal.aborted) return;
        setPosts((current) => {
          if (!loadRequest.after || !current) return result.posts;
          const unique = new Map(current.map((post) => [post.id, post]));
          for (const post of result.posts)
            if (!unique.has(post.id)) unique.set(post.id, post);
          return [...unique.values()].sort(
            (a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp),
          );
        });
        setNextCursor(result.nextCursor);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted)
          setLoadError(
            errorMessage(reason, "Instagramの投稿を取得できませんでした"),
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [shop.id, loadRequest]);

  function loadPosts(after?: string) {
    setLoadError("");
    setLoading(true);
    setLoadRequest({ after });
  }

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
  const intakes = useMemo(
    () =>
      matchInstagramIntakes(
        posts ?? [],
        catalog,
        breweries,
        (id) => statuses.get(id) === "available",
      ),
    [posts, catalog, breweries, statuses],
  );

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
          (loadError ? (
            <>
              <p className="notice error" role="alert">
                {loadError}
              </p>
              <button
                type="button"
                className="button ghost small"
                onClick={() => loadPosts()}
              >
                再試行
              </button>
            </>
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
            {breweryError && (
              <p className="muted" role="status">
                酒蔵一覧を取得できなかったため、銘柄名で照合しています。
              </p>
            )}
            {intakes.byBrewery.length > 0 && (
              <section aria-label="酒蔵の取扱開始候補">
                <h3 className="instagram-intake-heading">
                  銘柄名の確認が必要な投稿
                </h3>
                <ul className="instagram-brand-candidates">
                  {intakes.byBrewery.map((evidence) => (
                    <li key={evidence.brewery.id}>
                      <div>
                        <strong>{evidence.brewery.name}</strong>{" "}
                        <small className="muted">
                          {evidence.brewery.prefecture}
                        </small>{" "}
                        <span className="instagram-intake-label">
                          {intakeLabel(evidence)}
                        </span>
                        <IntakeExcerpt evidence={evidence} />
                        <button
                          type="button"
                          className="button ghost small"
                          aria-haspopup="dialog"
                          disabled={busy}
                          onClick={onRequestBrand}
                        >
                          新規銘柄の申請
                        </button>
                      </div>
                      <div className="instagram-brand-post-meta">
                        {Number.isFinite(
                          Date.parse(evidence.post.timestamp),
                        ) && (
                          <RecordDate
                            value={evidence.post.timestamp}
                            label="投稿日"
                          />
                        )}
                        {evidence.post.permalink && (
                          <a
                            href={evidence.post.permalink}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            投稿
                          </a>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {candidates.length > 0 && (
              <ul className="instagram-brand-candidates">
                {candidates.map(({ brand, post, excerpt, count }) => {
                  const intake = intakes.byBrand.get(brand.id);
                  const source = intake?.post ?? post;
                  return (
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
                            {[
                              brand.breweries?.name ?? brand.brewery_name,
                              brandPrefecture(brand),
                            ]
                              .filter(Boolean)
                              .join(" ")}
                          </small>
                          {intake ? (
                            <>
                              {" "}
                              <span className="instagram-intake-label">
                                {intakeLabel(intake)}
                              </span>
                              <IntakeExcerpt evidence={intake} />
                            </>
                          ) : (
                            <span className="instagram-brand-excerpt muted">
                              {excerpt.before}
                              <mark>{excerpt.match}</mark>
                              {excerpt.after}
                            </span>
                          )}
                        </span>
                      </label>
                      <div className="instagram-brand-post-meta">
                        {Number.isFinite(Date.parse(source.timestamp)) && (
                          <RecordDate value={source.timestamp} label="投稿日" />
                        )}
                        {source.permalink && (
                          <a
                            href={source.permalink}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={brand.name + "の投稿を開く"}
                          >
                            投稿{count > 1 ? "（" + count + "件）" : ""}
                          </a>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            {loadError && (
              <p className="notice error" role="alert">
                {loadError}
              </p>
            )}
            {(nextCursor || candidates.length > 0) && (
              <div className="instagram-brand-actions">
                {nextCursor && (
                  <button
                    className="button ghost"
                    type="button"
                    disabled={loading || busy}
                    onClick={() => loadPosts(nextCursor)}
                  >
                    {loading
                      ? "読み込み中…"
                      : loadError
                        ? "再試行"
                        : "さらに100件を照合"}
                  </button>
                )}
                {candidates.length > 0 && (
                  <button
                    className="button"
                    type="button"
                    disabled={busy || loading || !chosen.length}
                    onClick={() => void addSelected()}
                  >
                    {busy ? "追加しています…" : chosen.length + "銘柄を追加"}
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </section>
    </dialog>
  );
}
