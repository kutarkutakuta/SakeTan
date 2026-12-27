"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ExternalLink, X } from "lucide-react";
import { useBackdropDismiss, useModalDialog } from "./use-modal-dialog";
import { ToastOnMount, useToast } from "./toast-provider";
import { RecordDate } from "./record-date";
import { brandPrefecture } from "@/lib/brand-index";
import { errorMessage, fetchJson } from "@/lib/client";
import {
  appendInstagramPosts,
  discoveryMarks,
  highlightInstagramCaption,
  matchInstagramPostBatches,
  type InstagramCaptionMarks,
  type InstagramPost,
  type InstagramPostFeed,
} from "@/lib/instagram-brand-review";
import type { InstagramDiscovery } from "@/lib/instagram-sake";
import { loadDirectoryCatalog } from "@/lib/directory-catalog";
import type { Brand, Brewery, PostShop, ShopBrandStatus } from "@/lib/types";

function PostDate({ post }: { post: InstagramPost }) {
  return Number.isFinite(Date.parse(post.timestamp)) ? (
    <RecordDate value={post.timestamp} label="投稿日" />
  ) : null;
}

export type InstagramBrandRequest = {
  post: InstagramPost;
  marksByPost: InstagramCaptionMarks;
  suggestedBrandName?: string;
};

export function InstagramPostDetails({
  posts,
  marksByPost,
  summary,
}: {
  posts: readonly InstagramPost[];
  marksByPost: InstagramCaptionMarks;
  summary?: string;
}) {
  return (
    <details className="instagram-brand-posts">
      <summary>{summary ?? `投稿文（${posts.length}件）`}</summary>
      <ol className="instagram-brand-post-list">
        {posts.map((post) => (
          <li key={post.id}>
            <div className="instagram-brand-post-meta">
              <PostDate post={post} />
              {post.permalink && (
                <a
                  href={post.permalink}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Instagramで投稿を開く"
                  title="Instagramで投稿を開く"
                >
                  <ExternalLink size={16} aria-hidden="true" />
                </a>
              )}
            </div>
            <p className="instagram-brand-caption">
              {highlightInstagramCaption(
                post.caption ?? "",
                marksByPost.get(post.id),
              ).map(({ text, marked }, index) =>
                marked ? <mark key={index}>{text}</mark> : text,
              )}
            </p>
          </li>
        ))}
      </ol>
    </details>
  );
}

function DiscoveryList({
  title,
  rows,
  onRequestBrand,
  busy,
}: {
  title: string;
  rows: InstagramDiscovery[];
  onRequestBrand?: (source: InstagramBrandRequest) => void;
  busy: boolean;
}) {
  if (!rows.length) return null;
  return (
    <details className="instagram-discovery">
      <summary className="instagram-brand-batch-heading">
        {title}（{rows.length}件）
      </summary>
      <ul className="instagram-brand-candidates">
        {rows.map(({ post, posts, names, related, suggestedBrandName }) => {
          const marks = new Map(
            posts.map((p) => [p.id, discoveryMarks(p, names)]),
          );
          const text = post.caption ?? "";
          const first = marks.get(post.id)?.[0];
          const start = Math.max(0, (first?.start ?? 0) - 24);
          const end = Math.min(text.length, (first?.end ?? 0) + 54);
          return (
            <li key={post.id}>
              <div className="instagram-brand-post-meta">
                <PostDate post={post} />
                {related.length > 0 && (
                  <span className="instagram-related-label">
                    {[...new Set(related)].join("・")} 関連
                  </span>
                )}
                {post.permalink && (
                  <a
                    href={post.permalink}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Instagramで投稿を開く"
                  >
                    <ExternalLink size={16} aria-hidden="true" />
                  </a>
                )}
              </div>
              <div className="instagram-brand-excerpt">
                {start > 0 && "…"}
                {first ? (
                  <>
                    {text.slice(start, first.start)}
                    <mark>{text.slice(first.start, first.end)}</mark>
                    {text.slice(first.end, end)}
                  </>
                ) : (
                  text.slice(start, end)
                )}
                {end < text.length && "…"}
              </div>
              <InstagramPostDetails posts={posts} marksByPost={marks} />
              {onRequestBrand && (
                <button
                  className="button ghost small"
                  type="button"
                  aria-haspopup="dialog"
                  disabled={busy}
                  onClick={() =>
                    onRequestBrand({
                      post,
                      marksByPost: marks,
                      suggestedBrandName,
                    })
                  }
                >
                  新規銘柄の申請
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </details>
  );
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
  onAdd: (brand: Brand, source: InstagramPost) => Promise<boolean>;
  onClose: () => void;
  onRequestBrand: (source: InstagramBrandRequest) => void;
}) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  const [canManage, setCanManage] = useState(false);
  const [feed, setFeed] = useState<InstagramPostFeed | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadRequest, setLoadRequest] = useState<{ after?: string }>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  // The same brand can appear in multiple batches. Keep the post the user checked.
  const [selected, setSelected] = useState<Map<string, InstagramPost>>(
    new Map(),
  );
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
    void fetchJson<{
      posts: InstagramPost[];
      nextCursor: string | null;
      canManage: boolean;
    }>(
      "/api/instagram/recent-posts?" + params,
      { signal: controller.signal, cache: "no-store" },
      "Instagramの投稿を取得できませんでした",
    )
      .then((result) => {
        if (controller.signal.aborted) return;
        setFeed((current) =>
          appendInstagramPosts(
            loadRequest.after ? current : null,
            result.posts,
          ),
        );
        setNextCursor(result.nextCursor);
        setCanManage(result.canManage === true);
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

  const { batches, brands, evidence, newCandidates, seriesCandidates } =
    useMemo(
      () =>
        matchInstagramPostBatches(
          feed ?? [],
          catalog,
          breweries,
          (id) => statuses.get(id) === "available",
        ),
      [feed, catalog, breweries, statuses],
    );
  const chosen = brands.filter((brand) => selected.has(brand.id));

  async function addSelected() {
    if (!canManage || saving.current || !chosen.length) return;
    saving.current = true;
    setBusy(true);
    const failed = new Map<string, InstagramPost>();
    try {
      for (const brand of chosen) {
        const source = selected.get(brand.id)!;
        if (!(await onAdd(brand, source))) failed.set(brand.id, source);
      }
      const added = chosen.length - failed.size;
      if (added) showToast(added + "銘柄を「取扱あり」にしました");
      setSelected(failed);
      if (failed.size)
        showToast(
          failed.size +
            "銘柄を追加できませんでした。選択したまま再試行できます。",
          "error",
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
        {!feed &&
          (loadError ? (
            <>
              <ToastOnMount message={loadError} tone="error" />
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
        {feed && (
          <>
            {breweryError && (
              <ToastOnMount
                message="酒蔵一覧を取得できなかったため、銘柄名で照合しています。"
                tone="error"
              />
            )}
            <DiscoveryList
              title="未登録の可能性がある投稿"
              rows={newCandidates}
              busy={busy}
              onRequestBrand={canManage ? onRequestBrand : undefined}
            />
            <DiscoveryList
              title="シリーズの可能性"
              rows={seriesCandidates}
              busy={busy}
              onRequestBrand={canManage ? onRequestBrand : undefined}
            />
            {batches.map(({ postCount, candidates }, index) => (
              <section className="instagram-brand-batch" key={index}>
                <h3 className="instagram-brand-batch-heading">
                  {index + 1}回目の照合（{postCount}投稿・{candidates.length}
                  銘柄）
                </h3>
                {candidates.length > 0 && (
                  <ul className="instagram-brand-candidates">
                    {candidates.map((candidate) => {
                      const { brand, post, excerpt } = candidate;
                      const { posts, marksByPost } =
                        evidence.get(brand.id) ?? candidate;
                      const Candidate = canManage ? "label" : "div";
                      return (
                        <li key={brand.id}>
                          <Candidate>
                            {canManage && (
                              <input
                                type="checkbox"
                                checked={selected.has(brand.id)}
                                disabled={busy}
                                onChange={(event) => {
                                  const checked = event.currentTarget.checked;
                                  setSelected((current) => {
                                    const next = new Map(current);
                                    if (checked) next.set(brand.id, post);
                                    else next.delete(brand.id);
                                    return next;
                                  });
                                }}
                              />
                            )}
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
                              <span className="instagram-brand-excerpt muted">
                                <PostDate post={post} /> {excerpt.before}
                                <mark>{excerpt.match}</mark>
                                {excerpt.after}
                              </span>
                            </span>
                          </Candidate>
                          <InstagramPostDetails
                            posts={posts}
                            marksByPost={marksByPost}
                          />
                        </li>
                      );
                    })}
                  </ul>
                )}
                {!candidates.length && (
                  <p className="muted">候補は見つかりませんでした。</p>
                )}
              </section>
            ))}
            {loadError && <ToastOnMount message={loadError} tone="error" />}
            {!nextCursor && !loading && !loadError && (
              <p className="muted" role="status">
                取得できる投稿はここまでです。
              </p>
            )}
            {(nextCursor || (canManage && brands.length > 0)) && (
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
                {canManage && brands.length > 0 && (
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
