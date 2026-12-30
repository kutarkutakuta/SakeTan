"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import {
  MapPin,
  ChevronRight,
  ExternalLink,
  MessageSquareText,
  Pencil,
} from "lucide-react";
import { ShopBrandList } from "@/components/shop-brand-list";
import {
  ShopCommentPanel,
  shopCommentPanelMobileQuery,
} from "@/components/shop-comment-panel";
import { ShopComments } from "@/components/shop-comments";
import { useShopCommentThread } from "@/components/shop-comments-loader";
import { ShopDetailMap } from "@/components/shop-detail-map";
import { ShopEditDialog } from "@/components/shop-edit-dialog";
import { MasterExternalLinks } from "@/components/master-external-links";
import { ShopCardArt } from "@/components/shop-card-art";
import {
  ShopVisitEditor,
  type SavedShopVisit,
} from "@/components/shop-visit-editor";
import { HomeRedirect } from "@/components/home-redirect";
import { DetailHistoryButton } from "@/components/detail-history-button";
import {
  errorMessage,
  fetchJson,
  isAbortError,
  isMissingPageError,
} from "@/lib/client";
import { safeMapReturnPath } from "@/lib/map-view";
import {
  clearMasterEditRequest,
  masterEditHref,
} from "@/lib/master-navigation";
import { shopPageTitle } from "@/lib/shop-page-title";
import type { PublicShopData } from "@/lib/public-detail";
import type { Brand } from "@/lib/types";
import { useBrowserQuery } from "./use-browser-query";
import { useDetailCanonical } from "./use-detail-canonical";
import { useFootprintView } from "./use-footprint-view";
import { NavigationIcon } from "./navigation-icon";
import { googleMapsShopUrl } from "@/lib/utils";
import { MarkButtons, usePersonalMarks } from "./personal-marks";
import { useShopMarks } from "./use-shop-marks";
import { ToastOnMount } from "./toast-provider";

export function ShopPageLoader({
  shopId,
  query,
  initialData,
}: {
  shopId: string;
  query?: string;
  initialData?: PublicShopData;
}) {
  const searchParams = useBrowserQuery(query);
  const requestedEdit = searchParams.get("edit") === "1";
  const id = shopId;
  const [data, setData] = useState<PublicShopData | null>(initialData ?? null);
  useDetailCanonical(`/shops/${encodeURIComponent(id)}`);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [savedVisit, setSavedVisit] = useState<SavedShopVisit>();
  const [previewPulse, setPreviewPulse] = useState<"waiting" | "playing">();
  useFootprintView("shop", id, Boolean(data?.shop.is_active && !missing));
  const [commentsOpen, setCommentsOpen] = useState(false);
  const commentTrigger = useRef<HTMLButtonElement>(null);
  const latestCommentBand = useRef<HTMLDivElement>(null);
  const commentThread = useShopCommentThread(id, true);
  const latestPost = commentThread.thread?.comments[0];
  const savedPostIsInThread = Boolean(
    savedVisit &&
    commentThread.thread?.comments.some((post) => post.id === savedVisit.id),
  );
  const [editReturnPath, setEditReturnPath] = useState<string>();
  const shopEditTrigger = useRef<HTMLButtonElement>(null);
  const savedScroll = useRef<number | null>(null);
  useEffect(() => {
    function syncCommentsFromUrl() {
      const url = new URL(window.location.href);
      if (
        url.hash === "#comments" ||
        url.searchParams.get("tab") === "comments"
      ) {
        setCommentsOpen(true);
      }
    }
    syncCommentsFromUrl();
    window.addEventListener("hashchange", syncCommentsFromUrl);
    window.addEventListener("popstate", syncCommentsFromUrl);
    return () => {
      window.removeEventListener("hashchange", syncCommentsFromUrl);
      window.removeEventListener("popstate", syncCommentsFromUrl);
    };
  }, []);

  useLayoutEffect(() => {
    const band = latestCommentBand.current;
    if (!band || previewPulse !== "waiting") return;

    if (commentsOpen) {
      if (
        !savedPostIsInThread ||
        window.matchMedia(shopCommentPanelMobileQuery).matches
      )
        return;
      const { top, bottom } = band.getBoundingClientRect();
      if (bottom > 0 && top < window.innerHeight) setPreviewPulse("playing");
      return;
    }

    if (commentThread.loading) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      observer.disconnect();
      setPreviewPulse("playing");
    });
    observer.observe(band);
    return () => observer.disconnect();
  }, [previewPulse, commentsOpen, commentThread.loading, savedPostIsInThread]);

  function openComments(visit?: SavedShopVisit) {
    setSavedVisit(visit);
    if (visit) setPreviewPulse("waiting");
    void commentThread.load();
    setCommentsOpen(true);
  }

  function closeComments() {
    setCommentsOpen(false);
    setSavedVisit(undefined);
    const url = new URL(window.location.href);
    if (url.searchParams.get("tab") === "comments")
      url.searchParams.delete("tab");
    if (url.hash === "#comments") url.hash = "";
    window.history.replaceState(
      window.history.state,
      "",
      url.pathname + url.search + url.hash,
    );
    requestAnimationFrame(() =>
      commentTrigger.current?.focus({ preventScroll: true }),
    );
  }

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError("");
      setMissing(false);
      try {
        const result = await fetchJson<PublicShopData>(
          `/api/shops/${id}/page-data`,
          { cache: "no-store", signal },
          "酒屋情報を読み込めませんでした",
        );
        setData(result);
      } catch (reason) {
        if (isAbortError(reason)) return;
        if (isMissingPageError(reason)) {
          setMissing(true);
          return;
        }
        setError(errorMessage(reason, "酒屋情報を読み込めませんでした"));
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [id],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  useEffect(() => {
    if (!requestedEdit) return;
    setEditReturnPath(
      masterEditHref("shop", id, new URLSearchParams(window.location.search)),
    );
    clearMasterEditRequest();
  }, [id, requestedEdit]);

  const { marks: personal } = usePersonalMarks();
  const [pastPurchases, setPastPurchases] = useState(false);
  const [selection, setSelection] = useState(new Map<string, Brand>());
  const [savingVisit, setSavingVisit] = useState(false);
  const marks = useShopMarks(pastPurchases ? id : null, load);

  function toggleSelection(brand: Brand) {
    setSelection((current) => {
      const next = new Map(current);
      if (!next.delete(brand.id)) next.set(brand.id, brand);
      return next;
    });
  }

  useLayoutEffect(() => {
    if (savedScroll.current === null || loading) return;
    window.scrollTo({ top: savedScroll.current, behavior: "instant" });
    savedScroll.current = null;
  }, [data, loading]);

  useEffect(() => {
    if (!data?.shop.name) return;
    const previousTitle = document.title;
    const title = shopPageTitle(
      data.shop.name,
      data.shop.prefecture,
      data.shop.city,
    );
    document.title = title;
    return () => {
      if (document.title === title) document.title = previousTitle;
    };
  }, [data?.shop.name, data?.shop.prefecture, data?.shop.city]);

  const returnTo =
    (query === undefined
      ? searchParams.get("return_to")
      : new URLSearchParams(query).get("return_to")) ?? undefined;
  const mapHref = safeMapReturnPath(returnTo, id);
  if (missing) return <HomeRedirect />;
  if (!data)
    return (
      <main id="main" className="shop-detail-page">
        <div className="shop-detail-hero">
          <div className="shop-detail-inner shop-detail-loading" role="status">
            {error ? "酒屋情報" : "酒屋情報を読み込んでいます…"}
          </div>
        </div>
        {error && (
          <div className="card empty">
            <ToastOnMount message={error} tone="error" />
            <button
              className="button small"
              type="button"
              onClick={() => void load()}
            >
              再読み込み
            </button>
          </div>
        )}
      </main>
    );

  const listedBrands = data.relations.filter(
    (relation) =>
      (relation.status === "available" || relation.status === "unavailable") &&
      relation.brands?.is_active,
  );
  const googleMapsUrl = googleMapsShopUrl(data.shop);
  const shopLocation = [data.shop.prefecture, data.shop.city]
    .filter(Boolean)
    .join(" ");

  const count = commentThread.thread?.total ?? data.commentCount;
  const commentCountLabel = `全${count}件`;
  const commentActionLabel = `${commentCountLabel}の記帳一覧を${commentsOpen ? "閉じる" : "開く"}`;
  const latest = commentThread.thread
    ? (commentThread.thread.comments[0] ?? null)
    : data.latestComment;

  return (
    <main
      id="main"
      className="shop-detail-page"
      data-comments-open={commentsOpen}
    >
      <header className="shop-detail-hero">
        <div className="shop-detail-inner shop-detail-hero-layout">
          <div className="shop-detail-profile">
            <ShopCardArt shop={data.shop} eager />
            <div className="shop-detail-identity">
              <h1>{data.shop.name}</h1>
              {data.shop.name_kana?.trim() && (
                <p className="shop-detail-kana">{data.shop.name_kana}</p>
              )}
              {shopLocation && (
                <p className="shop-detail-location">
                  <MapPin size={16} aria-hidden="true" />
                  {shopLocation}
                </p>
              )}
              <div className="shop-detail-links">
                <MasterExternalLinks
                  website={data.shop.official_website_url}
                  onlineShop={data.shop.online_shop_url}
                  socials={data.shop.social_urls}
                  label="酒屋の外部リンク"
                />
                <a
                  href={googleMapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="shop-detail-map-link"
                >
                  Google マップ
                  <ExternalLink size={14} aria-hidden="true" />
                </a>
              </div>
            </div>
          </div>
          <ShopDetailMap
            latitude={data.shop.latitude}
            longitude={data.shop.longitude}
            googlePlaceId={data.shop.google_place_id}
            name={data.shop.name}
            mapHref={mapHref}
          />
          <div className="shop-detail-actions">
            {data.shop.is_active && (
              <MarkButtons type="shop" id={id} name={data.shop.name} detail />
            )}
            <div className="shop-detail-tools">
              {data.shop.is_active && (
                <Link
                  className="button small ghost shop-detail-brand-edit"
                  href={`/post?shop_id=${id}`}
                  aria-label="取扱銘柄の編集"
                  title="取扱銘柄の編集"
                >
                  <NavigationIcon name="brand" size={20} />
                  <span>取扱銘柄の編集</span>
                </Link>
              )}
              <button
                ref={shopEditTrigger}
                type="button"
                className="button small ghost"
                aria-label="店舗を編集"
                title="店舗を編集"
                aria-haspopup="dialog"
                onClick={() =>
                  setEditReturnPath(
                    masterEditHref(
                      "shop",
                      id,
                      new URLSearchParams(window.location.search),
                    ),
                  )
                }
              >
                <Pencil size={16} aria-hidden="true" />
                <span>店舗を編集</span>
              </button>
              <DetailHistoryButton
                type="shop"
                id={id}
                onChanged={() => void load()}
              />
            </div>
          </div>
        </div>
      </header>

      <div
        ref={latestCommentBand}
        className="shop-detail-comment-band"
        data-highlighted={previewPulse === "playing" || undefined}
        onAnimationEnd={(event) => {
          if (
            event.target === event.currentTarget &&
            event.animationName === "shop-ledger-background"
          )
            setPreviewPulse(undefined);
        }}
      >
        <div className="shop-detail-inner shop-detail-comment-trigger">
          <div className="shop-detail-comment-label">
            最新の記帳
            <button
              ref={commentTrigger}
              type="button"
              className="button small ghost shop-detail-comment-action"
              aria-haspopup="dialog"
              aria-expanded={commentsOpen}
              title={commentActionLabel}
              aria-label={commentActionLabel}
              onClick={commentsOpen ? closeComments : () => openComments()}
            >
              <MessageSquareText size={14} aria-hidden="true" />
              <span>{commentCountLabel}</span>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>
          <div className="footprint-latest">
            {latestPost ? (
              <ShopComments comments={[latestPost]} authorInHeader={false} />
            ) : (
              <p className="muted">
                {latest
                  ? latest.comment || "酒帳を読み込んでいます…"
                  : "まだ記帳がありません"}
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="shop-detail-inner shop-detail-brands">
        {!data.shop.is_active && (
          <p className="notice">この酒屋は無効化されています。</p>
        )}
        {error && (
          <p>
            <ToastOnMount message={error} tone="error" />
            <button
              type="button"
              className="inline-link"
              onClick={() => void load()}
            >
              再読み込み
            </button>
          </p>
        )}
        {pastPurchases && marks.error && data.shop.is_active && (
          <p role="alert">
            {marks.error}{" "}
            <button type="button" className="inline-link" onClick={marks.retry}>
              再読み込み
            </button>
          </p>
        )}
        <ShopBrandList
          key={id}
          items={listedBrands}
          shopId={id}
          seekingBrandInfo={data.shop.is_active && data.shop.seeking_brand_info}
          interested={personal.brand}
          purchases={
            data.shop.is_active
              ? {
                  past: pastPurchases,
                  onModeChange: setPastPurchases,
                  selected: pastPurchases ? marks.selected : selection,
                  pending: marks.pending,
                  disabled: pastPurchases ? marks.disabled : savingVisit,
                  toggle: pastPurchases
                    ? marks.toggle
                    : (brand, _addListing, applied) => {
                        toggleSelection(brand);
                        if (applied) void load();
                      },
                }
              : undefined
          }
        />
      </div>
      {data.shop.is_active && (
        <ShopVisitEditor
          key={id}
          shopId={id}
          hidden={pastPurchases}
          selected={selection}
          onRemove={toggleSelection}
          saving={savingVisit}
          onSavingChange={setSavingVisit}
          onSaved={(visit) => {
            if (selection.size) {
              setSelection(new Map());
              void load();
            }
            if (visit) openComments(visit);
          }}
        />
      )}
      {commentsOpen && (
        <ShopCommentPanel
          shop={data.shop}
          {...commentThread}
          savedVisit={savedVisit}
          onClose={closeComments}
        />
      )}
      {editReturnPath && (
        <ShopEditDialog
          shopId={id}
          loginReturnPath={editReturnPath}
          onClose={() => {
            setEditReturnPath(undefined);
            shopEditTrigger.current?.focus({ preventScroll: true });
          }}
          onSaved={() => {
            savedScroll.current = window.scrollY;
            void load();
          }}
        />
      )}
    </main>
  );
}
