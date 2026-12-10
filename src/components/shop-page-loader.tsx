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
  ArrowLeft,
  ExternalLink,
  History,
  MessageCircle,
  Pencil,
} from "lucide-react";
import { ShopBrandList } from "@/components/shop-brand-list";
import { ShopPageTabs } from "@/components/shop-page-tabs";
import { ShopBrandInfoNotice } from "@/components/shop-brand-info-notice";
import { ShopCommentDialog } from "@/components/shop-comment-dialog";
import { ShopEditDialog } from "@/components/shop-edit-dialog";
import { MasterExternalLinks } from "@/components/master-external-links";
import { PlaceCardArt } from "@/components/place-card-art";
import { HomeRedirect } from "@/components/home-redirect";
import { DetailLoading } from "@/components/detail-loading";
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
  masterReturnPath,
} from "@/lib/master-navigation";
import { shopPageTitle } from "@/lib/shop-page-title";
import type { PublicShopData } from "@/lib/public-detail";
import { useBrowserQuery } from "./use-browser-query";
import { useDetailCanonical } from "./use-detail-canonical";
import { TokkuriIcon } from "./tokkuri-icon";
import { googleMapsShopUrl } from "@/lib/utils";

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
  const [commentDialogOpen, setCommentDialogOpen] = useState(false);
  const [editReturnPath, setEditReturnPath] = useState<string>();
  const shopEditTrigger = useRef<HTMLButtonElement>(null);
  const savedScroll = useRef<number | null>(null);
  const [commentCount, setCommentCount] = useState<number | null>(null);
  const [commentRevision, setCommentRevision] = useState(0);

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
  const origin = masterReturnPath(returnTo);
  const originPath = origin?.split(/[?#]/u, 1)[0];
  const backHref =
    origin && originPath !== "/" ? origin : safeMapReturnPath(returnTo, id);
  const backLabel =
    originPath === "/shops"
      ? "酒屋一覧に戻る"
      : originPath && originPath !== "/"
        ? "戻る"
        : "地図に戻る";
  if (missing) return <HomeRedirect />;
  if (!data)
    return (
      <DetailLoading label="酒屋情報">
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
      </DetailLoading>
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

  return (
    <main id="main" className="page shop-page master-detail-page">
      <div className="page-head shop-head master-detail-head master-detail-banner">
        <div>
          <h1 className="shop-title">
            <span className="detail-title-name">
              <PlaceCardArt type="shop" />
              <span>{data.shop.name}</span>
            </span>
            {data.shop.name_kana?.trim() && (
              <span className="shop-title-kana">{data.shop.name_kana}</span>
            )}
          </h1>
          <div className="master-detail-meta">
            {shopLocation && (
              <p className="shop-location master-detail-location">
                {shopLocation}
              </p>
            )}
            <MasterExternalLinks
              website={data.shop.official_website_url}
              onlineShop={data.shop.online_shop_url}
              socials={data.shop.social_urls}
              label="酒屋の外部リンク"
            />
          </div>
          <div className="shop-links">
            <Link href={backHref} className="text-link">
              <ArrowLeft size={16} aria-hidden="true" />
              {backLabel}
            </Link>
            <a
              className="text-link"
              href={googleMapsUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              <span className="shop-google-map-label">
                営業時間等をGoogle マップで確認
              </span>
              <span className="shop-google-map-label-short">Google マップ</span>
              <ExternalLink size={14} aria-hidden="true" />
            </a>
            {data.shop.is_active && data.shop.seeking_brand_info && (
              <ShopBrandInfoNotice />
            )}
          </div>
        </div>
        <div className="shop-detail-actions">
          <div className="shop-secondary-actions">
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
            <Link
              className="button small ghost"
              href={`/history?shop_id=${id}`}
              aria-label="更新履歴"
              title="更新履歴"
            >
              <History size={16} aria-hidden="true" />
              <span>更新履歴</span>
            </Link>
          </div>
          {data.shop.is_active && (
            <div className="shop-primary-actions">
              <Link className="button small" href={`/post?shop_id=${id}`}>
                <TokkuriIcon size={17} />
                取扱銘柄の編集
              </Link>
              <button
                type="button"
                className="button small"
                aria-haspopup="dialog"
                onClick={() => setCommentDialogOpen(true)}
              >
                <MessageCircle size={17} aria-hidden="true" />
                コメントする
              </button>
            </div>
          )}
        </div>
      </div>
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

      <ShopPageTabs
        initialTab={
          searchParams.get("tab") === "comments" ? "comments" : "brands"
        }
        brandCount={listedBrands.length}
        commentCount={commentCount ?? data.commentCount}
        commentRevision={commentRevision}
        onCommentCountChange={setCommentCount}
        shopId={id}
        brands={
          <div className="shop-content">
            <section className="card shop-brands-card">
              {listedBrands.length ? (
                <ShopBrandList items={listedBrands} />
              ) : (
                <p className="muted">まだ取扱銘柄の登録がありません。</p>
              )}
            </section>
          </div>
        }
      />

      {data.shop.is_active && (
        <div className="sticky-post">
          <Link className="button full" href={`/post?shop_id=${id}`}>
            <TokkuriIcon size={20} />
            取扱銘柄の編集
          </Link>
          <button
            type="button"
            className="button full"
            aria-haspopup="dialog"
            onClick={() => setCommentDialogOpen(true)}
          >
            <MessageCircle size={20} aria-hidden="true" />
            コメントする
          </button>
        </div>
      )}
      {commentDialogOpen && (
        <ShopCommentDialog
          shopId={id}
          shopName={data.shop.name}
          loginReturnPath={`/shops/${encodeURIComponent(id)}`}
          onClose={() => setCommentDialogOpen(false)}
          onChanged={(countDelta) => {
            setCommentCount((current) =>
              Math.max(0, (current ?? data.commentCount) + countDelta),
            );
            setCommentRevision((revision) => revision + 1);
          }}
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
