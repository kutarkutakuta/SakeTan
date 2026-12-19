"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ExternalLink, X } from "lucide-react";
import { useBackdropDismiss, useModalDialog } from "./use-modal-dialog";
import { useToast } from "./toast-provider";
import { RecordDate } from "./record-date";
import { brandPrefecture } from "@/lib/brand-index";
import { errorMessage, fetchJson } from "@/lib/client";
import {
  appendInstagramPosts,
  highlightInstagramCaption,
  matchInstagramPostBatches,
  type InstagramCaptionMarks,
  type InstagramIntakeEvidence,
  type InstagramPost,
  type InstagramPostFeed,
} from "@/lib/instagram-brand-review";
import { loadDirectoryCatalog } from "@/lib/directory-catalog";
import type { Brand, Brewery, PostShop, ShopBrandStatus } from "@/lib/types";

function PostDate({ post }: { post: InstagramPost }) {
  return Number.isFinite(Date.parse(post.timestamp)) ? (
    <RecordDate value={post.timestamp} label="投稿日" />
  ) : null;
}

function IntakeExcerpt({ evidence }: { evidence: InstagramIntakeEvidence }) {
  return (
    <>
      <span className="instagram-intake-label">
        {evidence.kind === "first" ? "初入荷 · 要確認" : "取扱開始"}
      </span>
      <span className="instagram-brand-excerpt muted">
        <PostDate post={evidence.post} />{" "}
        {evidence.excerpt.map(({ text, marked }, index) =>
          marked ? <mark key={index}>{text}</mark> : text,
        )}
      </span>
    </>
  );
}

function PostDetails({
  posts,
  marksByPost,
}: {
  posts: readonly InstagramPost[];
  marksByPost: InstagramCaptionMarks;
}) {
  return (
    <details className="instagram-brand-posts">
      <summary>投稿文（{posts.length}件）</summary>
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
  const [canManage, setCanManage] = useState(false);
  const [feed, setFeed] = useState<InstagramPostFeed | null>(null);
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

  const { batches, brands } = useMemo(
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
    setError("");
    const failed = new Set<string>();
    try {
      for (const brand of chosen) {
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
        {!feed &&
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
        {feed && (
          <>
            {breweryError && (
              <p className="muted" role="status">
                酒蔵一覧を取得できなかったため、銘柄名で照合しています。
              </p>
            )}
            {batches.map(
              ({ postCount, candidates, breweryCandidates }, index) => (
                <section className="instagram-brand-batch" key={index}>
                  <h3 className="instagram-brand-batch-heading">
                    {index + 1}回目の照合（{postCount}投稿・{candidates.length}
                    銘柄）
                  </h3>
                  {breweryCandidates.length > 0 && (
                    <section aria-label="酒蔵の取扱開始候補">
                      <h4 className="instagram-intake-heading">
                        銘柄名の確認が必要な投稿
                      </h4>
                      <ul className="instagram-brand-candidates">
                        {breweryCandidates.map((evidence) => (
                          <li key={evidence.brewery.id}>
                            <div>
                              <strong>{evidence.brewery.name}</strong>{" "}
                              <small className="muted">
                                {evidence.brewery.prefecture}
                              </small>{" "}
                              <IntakeExcerpt evidence={evidence} />
                              {canManage && (
                                <button
                                  type="button"
                                  className="button ghost small"
                                  aria-haspopup="dialog"
                                  disabled={busy}
                                  onClick={onRequestBrand}
                                >
                                  新規銘柄の申請
                                </button>
                              )}
                            </div>
                            <PostDetails
                              posts={evidence.posts}
                              marksByPost={evidence.marksByPost}
                            />
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}
                  {candidates.length > 0 && (
                    <ul className="instagram-brand-candidates">
                      {candidates.map((candidate) => {
                        const {
                          brand,
                          source,
                          excerpt,
                          posts,
                          intake,
                          marksByPost,
                        } = candidate;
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
                                      const next = new Set(current);
                                      if (checked) next.add(brand.id);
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
                                {intake ? (
                                  <>
                                    {" "}
                                    <IntakeExcerpt evidence={intake} />
                                  </>
                                ) : (
                                  <span className="instagram-brand-excerpt muted">
                                    <PostDate post={source} />{" "}
                                    {excerpt.before}
                                    <mark>{excerpt.match}</mark>
                                    {excerpt.after}
                                  </span>
                                )}
                              </span>
                            </Candidate>
                            <PostDetails
                              posts={posts}
                              marksByPost={marksByPost}
                            />
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {!candidates.length && !breweryCandidates.length && (
                    <p className="muted">候補は見つかりませんでした。</p>
                  )}
                </section>
              ),
            )}
            {loadError && (
              <p className="notice error" role="alert">
                {loadError}
              </p>
            )}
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
