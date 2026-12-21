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
import { ShopBrandInfoNotice } from "@/components/shop-brand-info-notice";
import { ShopCommentPanel } from "@/components/shop-comment-panel";
import { CommentText } from "@/components/comment-text";
import { useShopCommentThread } from "@/components/shop-comments-loader";
import { ShopDetailMap } from "@/components/shop-detail-map";
import { ShopEditDialog } from "@/components/shop-edit-dialog";
import { MasterExternalLinks } from "@/components/master-external-links";
import { ShopCardArt } from "@/components/shop-card-art";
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
import { useBrowserQuery } from "./use-browser-query";
import { useDetailCanonical } from "./use-detail-canonical";
import { useFootprintView } from "./use-footprint-view";
import { TokkuriIcon } from "./tokkuri-icon";
import { dateLabel, googleMapsShopUrl } from "@/lib/utils";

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
  useFootprintView("shop", id, Boolean(data?.shop.is_active && !missing));
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [commentsRequested, setCommentsRequested] = useState(false);
  const commentTrigger = useRef<HTMLButtonElement>(null);
  const commentThread = useShopCommentThread(id, commentsRequested);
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
        setCommentsRequested(true);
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

  function openComments() {
    if (commentsRequested) void commentThread.load();
    setCommentsRequested(true);
    setCommentsOpen(true);
  }

  function closeComments() {
    setCommentsOpen(false);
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

  useLayoutEffect(() => {
    if (savedScroll.current === null || loading) return;
    window.scrollTo({ top: savedScroll.current, behavior: "instant" });
    savedScroll.current = null;
  }, [data, loading]);

  useEffect(() => {
    if (!data?.shop.name) return;
    const previousTitle = document.title;
    document.title = shopPageTitle(
      data.shop.name,
      data.shop.prefecture,
      data.shop.city,
    );
    return () => {
      document.title = previousTitle;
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
            酒屋情報を読み込んでいます…
          </div>
        </div>
        {error && (
          <div className="card empty">
            <p className="notice">{error}</p>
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

  const count = commentThread.thread?.comments.length ?? data.commentCount;
  const commentAction = commentsOpen
    ? "閉じる"
    : !data.shop.is_active
      ? "見る"
      : count
        ? "見る・書く"
        : "書く";
  const latest = commentThread.thread
    ? (commentThread.thread.comments[0] ?? null)
    : data.latestComment;
  const latestCommentDate = latest ? dateLabel(latest.commented_on) : undefined;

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
                {data.shop.is_active && data.shop.seeking_brand_info && (
                  <ShopBrandInfoNotice />
                )}
              </div>
            </div>
          </div>
          <ShopDetailMap
            latitude={data.shop.latitude}
            longitude={data.shop.longitude}
            name={data.shop.name}
            mapHref={mapHref}
          />
          <div className="shop-detail-tools">
            {data.shop.is_active && (
              <Link
                className="button small shop-detail-brand-edit"
                href={`/post?shop_id=${id}`}
              >
                <TokkuriIcon size={18} />
                取扱銘柄の編集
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
      </header>

      <div className="shop-detail-comment-band">
        <div className="shop-detail-inner shop-detail-comment-trigger">
          <span className="shop-detail-comment-label">
            {count ? "最新コメント" : "コメント"}
          </span>
          <span className="shop-detail-comment-preview">
            {latest ? (
              <>
                <time
                  className="shop-detail-comment-date"
                  dateTime={latest.commented_on}
                  title={latestCommentDate}
                >
                  {latestCommentDate}
                </time>
                <CommentText>{latest.comment}</CommentText>
              </>
            ) : count ? (
              "コメントを確認する"
            ) : (
              "まだコメントはありません"
            )}
          </span>
          <button
            ref={commentTrigger}
            type="button"
            className="shop-detail-comment-action"
            aria-haspopup="dialog"
            aria-expanded={commentsOpen}
            aria-label={`コメント ${count}件。コメントを${commentAction}`}
            onClick={commentsOpen ? closeComments : openComments}
          >
            <MessageSquareText size={18} aria-hidden="true" />
            <span className="shop-detail-comment-action-label">
              コメント {count}件
            </span>
            <span
              className="shop-detail-comment-action-count"
              aria-hidden="true"
            >
              {count > 99 ? "99+" : count}
            </span>
            <ChevronRight
              className="shop-detail-comment-action-arrow"
              size={16}
              aria-hidden="true"
            />
          </button>
        </div>
      </div>

      <div className="shop-detail-inner shop-detail-brands">
        {!data.shop.is_active && (
          <p className="notice">この酒屋は無効化されています。</p>
        )}
        {error && (
          <p className="notice error" role="alert">
            {error}{" "}
            <button
              type="button"
              className="inline-link"
              onClick={() => void load()}
            >
              再読み込み
            </button>
          </p>
        )}
        <ShopBrandList items={listedBrands} />
      </div>
      {data.shop.is_active && (
        <div className="shop-detail-mobile-post">
          <Link className="button full" href={`/post?shop_id=${id}`}>
            <TokkuriIcon size={20} />
            取扱銘柄の編集
          </Link>
        </div>
      )}
      {commentsOpen && (
        <ShopCommentPanel
          shop={data.shop}
          {...commentThread}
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
