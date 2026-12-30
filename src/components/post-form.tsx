"use client";

import { BrandApplicationDialog } from "./brand-application-dialog";
import { ShopBrandSharingNotice } from "./shop-brand-sharing";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Ellipsis,
  FilePenLine,
  FileSearch,
  MessageSquareText,
  Plus,
} from "lucide-react";
import {
  instagramUsername,
  type InstagramPost,
} from "@/lib/instagram-brand-review";
import { instagramPermalink } from "@/lib/social-links";
import { errorMessage, mutate } from "@/lib/client";
import {
  loadBrandCatalog,
  prioritizeDuplicateBrands,
} from "@/lib/brand-catalog";
import {
  brandPrefecture,
  matchesBrandQuery,
  sortBrands,
  type BrandCatalogSort,
} from "@/lib/brand-index";
import type {
  Brand,
  PostShop,
  PostShopRelation,
  ShopBrandStatus,
} from "@/lib/types";
import { BrandFilterCount } from "./brand-filter-controls";
import { BrandListFilters } from "./brand-list-filters";
import { BrandInfoLink } from "./brand-info-link";
import { BrandCardArt } from "./brand-card-art";
import { PostPageHeader } from "./post-page-header";
import { ShopCommentPanel } from "./shop-comment-panel";
import { useShopCommentThread } from "./shop-comments-loader";
import {
  InstagramBrandDialog,
  type InstagramBrandRequest,
} from "./instagram-brand-dialog";
import {
  ShopBrandCopyDialog,
  type ShopBrandCopyDirection,
  type ShopBrandCopyResult,
} from "./shop-brand-copy-dialog";
import { useToast } from "./toast-provider";

const statusLabels: Record<ShopBrandStatus, string> = {
  available: "取扱あり",
  unavailable: "現在は取扱なし",
  incorrect: "誤った取扱情報",
};

const postSortOptions = [
  ["brand", "銘柄順"],
  ["brewery", "蔵元順"],
  ["region", "県順"],
] as const;

function breweryName(brand: Brand) {
  return (
    brand.breweries?.name ??
    brand.brewery_name ??
    brand.requested_brewery_name ??
    "酒蔵未登録"
  );
}

export function PostForm({
  shop,
  initialCommentCount,
  shopRelations,
  relationStatuses,
  onRelationStatusChange,
  onReloadRelations,
  copyAllowed,
  admin,
  onBrandInfoRequestChange,
}: {
  shop: PostShop;
  initialCommentCount: number | null;
  shopRelations: PostShopRelation[];
  relationStatuses: ReadonlyMap<string, ShopBrandStatus>;
  onRelationStatusChange: (
    brandId: string,
    status: ShopBrandStatus | null,
  ) => void;
  onReloadRelations: () => Promise<void>;
  copyAllowed: boolean;
  admin: boolean;
  onBrandInfoRequestChange: (shopId: string, enabled: boolean) => void;
}) {
  const { showToast } = useToast();
  const [query, setQuery] = useState("");
  const queryRevision = useRef(0);
  const [catalog, setCatalog] = useState<Brand[]>([]);
  const [selectedPrefectures, setSelectedPrefectures] = useState<Set<string>>(
    new Set(),
  );
  const [sort, setSort] = useState<BrandCatalogSort>("brand");
  const [catalogBusy, setCatalogBusy] = useState(true);
  const [working, setWorking] = useState<Set<string>>(new Set());
  const pendingAdds = useRef(new Set<string>());
  const [requestSource, setRequestSource] = useState<
    "manual" | InstagramBrandRequest | null
  >(null);
  const requestOpen = requestSource !== null;
  const [commentOpen, setCommentOpen] = useState(false);
  const commentButtonRef = useRef<HTMLButtonElement>(null);
  const commentThread = useShopCommentThread(shop.id, commentOpen);
  const commentCount =
    commentThread.thread?.comments.length ?? initialCommentCount;
  const commentLabel = commentCount == null ? "酒帳" : `酒帳 ${commentCount}件`;
  const [instagramOpen, setInstagramOpen] = useState(false);
  const [copyDirection, setCopyDirection] =
    useState<ShopBrandCopyDirection | null>(null);
  const [brandInfoSaving, setBrandInfoSaving] = useState(false);
  const actionMenuRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const abort = new AbortController();
    void (async () => {
      try {
        const data = await loadBrandCatalog(abort.signal);
        if (!abort.signal.aborted) setCatalog(data);
      } catch (reason) {
        if (!abort.signal.aborted)
          showToast(
            errorMessage(reason, "銘柄一覧を取得できませんでした"),
            "error",
          );
      } finally {
        if (!abort.signal.aborted) setCatalogBusy(false);
      }
    })();
    return () => abort.abort();
  }, [showToast]);

  const isBrowsingCatalog =
    query.trim().length > 0 || selectedPrefectures.size > 0;

  const visibleBrands = useMemo(() => {
    const source = isBrowsingCatalog
      ? catalog
      : catalog.filter(
          (brand) =>
            relationStatuses.has(brand.id) &&
            relationStatuses.get(brand.id) !== "incorrect",
        );
    const filtered = source.filter(
      (brand) =>
        matchesBrandQuery(brand, query) &&
        (selectedPrefectures.size === 0 ||
          selectedPrefectures.has(brandPrefecture(brand) ?? "")),
    );
    if (sort === "recent") {
      const relationOrder = new Map(
        shopRelations.map((relation, index) => [relation.brand_id, index]),
      );
      return [...filtered].sort((a, b) => {
        const aOrder = relationOrder.get(a.id) ?? Number.MAX_SAFE_INTEGER;
        const bOrder = relationOrder.get(b.id) ?? Number.MAX_SAFE_INTEGER;
        return aOrder - bOrder;
      });
    }
    const ordered = sortBrands(filtered, sort, query);
    return isBrowsingCatalog
      ? prioritizeDuplicateBrands(ordered, query)
      : ordered;
  }, [
    catalog,
    isBrowsingCatalog,
    query,
    relationStatuses,
    selectedPrefectures,
    shopRelations,
    sort,
  ]);

  const availableCount = [...relationStatuses.values()].filter(
    (status) => status === "available",
  ).length;
  const hasFilterConflict =
    !catalogBusy &&
    query.trim().length > 0 &&
    visibleBrands.length === 0 &&
    selectedPrefectures.size > 0;
  const firstAddableBrand =
    !catalogBusy &&
    isBrowsingCatalog &&
    visibleBrands.length > 0 &&
    !relationStatuses.has(visibleBrands[0].id) &&
    !working.has(visibleBrands[0].id)
      ? visibleBrands[0]
      : null;

  async function copied(result: ShopBrandCopyResult) {
    const count = result.copied_count ?? result.add_count;
    const message =
      copyDirection === "from"
        ? `${result.source_name}から${count}件を追加しました`
        : `${count}件を${result.target_count}店舗へコピーしました`;
    if (copyDirection === "from") await onReloadRelations();
    setCopyDirection(null);
    showToast(
      `${message}${result.skip_count ? `（${result.skip_count}件は既存のためスキップ）` : ""}`,
    );
  }

  function chooseCopyDirection(direction: ShopBrandCopyDirection) {
    const menu = actionMenuRef.current;
    if (menu) {
      menu.querySelector("summary")?.focus();
      menu.open = false;
    }
    setCopyDirection(direction);
  }

  async function changeBrandInfoRequest(enabled: boolean) {
    setBrandInfoSaving(true);
    try {
      await mutate({
        kind: "shop_brand_info",
        shop_id: shop.id,
        seeking_brand_info: enabled,
      });
      onBrandInfoRequestChange(shop.id, enabled);
      showToast(
        enabled ? "銘柄情報求むを表示しました" : "銘柄情報求むを解除しました",
      );
    } catch (reason) {
      showToast(
        errorMessage(reason, "銘柄情報求むを変更できませんでした"),
        "error",
      );
    } finally {
      setBrandInfoSaving(false);
    }
  }

  function changeQuery(value: string) {
    queryRevision.current += 1;
    setQuery(value);
  }

  async function addBrand(
    brand: Brand,
    onAdded?: () => void,
    source?: InstagramPost,
  ) {
    if (pendingAdds.current.has(brand.id)) return false;
    pendingAdds.current.add(brand.id);
    setWorking((current) => new Set(current).add(brand.id));
    try {
      await mutate(
        {
          kind: "shop_brand_status",
          shop_id: shop.id,
          brand_id: brand.id,
          status: "available",
          reason: instagramPermalink(source?.permalink) ?? null,
        },
        source ? "instagram" : undefined,
      );
      onRelationStatusChange(brand.id, "available");
      if (!source) showToast(`${brand.name}を「取扱あり」にしました`);
      onAdded?.();
      return true;
    } catch (reason) {
      if (!source)
        showToast(
          reason instanceof Error ? reason.message : "追加できませんでした",
          "error",
        );
      return false;
    } finally {
      pendingAdds.current.delete(brand.id);
      setWorking((current) => {
        const next = new Set(current);
        next.delete(brand.id);
        return next;
      });
    }
  }

  async function changeStatus(
    brand: Brand,
    nextStatus: ShopBrandStatus | "remove",
  ) {
    const previous = relationStatuses.get(brand.id);
    if (!previous || previous === nextStatus || working.has(brand.id)) return;
    if (
      nextStatus === "remove" &&
      (!admin || !window.confirm(`「${brand.name}」の取扱登録を削除しますか？`))
    )
      return;
    setWorking((current) => new Set(current).add(brand.id));
    try {
      const target = { shop_id: shop.id, brand_id: brand.id };
      if (nextStatus === "remove") {
        await mutate({ kind: "admin_remove_shop_brand", ...target });
        onRelationStatusChange(brand.id, null);
        showToast(`「${brand.name}」の取扱登録を削除しました`);
      } else {
        await mutate({
          kind: "shop_brand_status",
          ...target,
          status: nextStatus,
          reason: null,
        });
        onRelationStatusChange(brand.id, nextStatus);
        showToast(
          `${brand.name}を「${statusLabels[nextStatus]}」に変更しました`,
        );
      }
    } catch (reason) {
      showToast(
        reason instanceof Error
          ? reason.message
          : "取扱登録を更新できませんでした",
        "error",
      );
    } finally {
      setWorking((current) => {
        const next = new Set(current);
        next.delete(brand.id);
        return next;
      });
    }
  }

  return (
    <div className="quick-post">
      <PostPageHeader shopId={shop.id} shop={shop}>
        {!catalogBusy && (
          <div className="post-page-fixed-actions">
            <button
              type="button"
              className="button"
              aria-haspopup="dialog"
              onClick={() => setRequestSource("manual")}
            >
              <FilePenLine size={17} aria-hidden="true" />
              新規銘柄の申請
            </button>
          </div>
        )}
        {shop.is_active && shop.social_urls?.some(instagramUsername) && (
          <button
            type="button"
            className="button small ghost post-header-action"
            aria-label="Instagramから銘柄を探す"
            title="Instagramから銘柄を探す"
            aria-haspopup="dialog"
            disabled={catalogBusy || !catalog.length || working.size > 0}
            onClick={() => setInstagramOpen(true)}
          >
            <FileSearch size={16} aria-hidden="true" />
            <span className="post-header-action-label">
              Instagramから銘柄を探す
            </span>
            <span className="post-header-action-mobile-label">銘柄検索</span>
          </button>
        )}
        <button
          ref={commentButtonRef}
          type="button"
          className="button ghost post-header-action post-comment-action"
          title={commentOpen ? "酒帳を閉じる" : "酒帳を開く"}
          aria-label={commentLabel}
          aria-haspopup="dialog"
          aria-expanded={commentOpen}
          aria-controls={commentOpen ? "latest-shop-comment" : undefined}
          onClick={() => setCommentOpen((open) => !open)}
        >
          <MessageSquareText size={16} aria-hidden="true" />
          <span className="post-header-action-label">{commentLabel}</span>
          {commentCount != null && (
            <span
              className="post-header-action-mobile-label"
              aria-hidden="true"
            >
              {commentCount > 99 ? "99+" : commentCount}
            </span>
          )}
        </button>
        {(copyAllowed || admin) && (
          <details
            ref={actionMenuRef}
            className="shop-page-menu"
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget))
                event.currentTarget.open = false;
            }}
            onKeyDown={(event) => {
              if (event.key !== "Escape" || !event.currentTarget.open) return;
              event.preventDefault();
              event.currentTarget.open = false;
              event.currentTarget.querySelector("summary")?.focus();
            }}
          >
            <summary
              className="shop-page-menu-trigger"
              aria-label="取扱銘柄の編集メニュー"
            >
              <Ellipsis size={20} aria-hidden="true" />
            </summary>
            <div className="shop-page-menu-panel">
              {admin && (
                <label className="shop-page-menu-check">
                  <input
                    type="checkbox"
                    checked={shop.seeking_brand_info === true}
                    disabled={brandInfoSaving}
                    onChange={(event) =>
                      void changeBrandInfoRequest(event.currentTarget.checked)
                    }
                  />
                  銘柄情報求む
                </label>
              )}
              {copyAllowed && (
                <>
                  <button
                    type="button"
                    disabled={working.size > 0 || requestOpen}
                    aria-haspopup="dialog"
                    onClick={() => chooseCopyDirection("from")}
                  >
                    他店舗からコピー
                  </button>
                  <button
                    type="button"
                    disabled={
                      !availableCount || working.size > 0 || requestOpen
                    }
                    aria-haspopup="dialog"
                    onClick={() => chooseCopyDirection("to")}
                  >
                    他店舗へコピー
                  </button>
                </>
              )}
            </div>
          </details>
        )}
      </PostPageHeader>
      {admin && <ShopBrandSharingNotice shopId={shop.id} />}
      {instagramOpen && (
        <InstagramBrandDialog
          key={shop.id}
          shop={shop}
          catalog={catalog}
          statuses={relationStatuses}
          open={!requestOpen}
          onAdd={(brand, source) =>
            relationStatuses.get(brand.id) === "available"
              ? Promise.resolve(false)
              : addBrand(brand, undefined, source)
          }
          onClose={() => setInstagramOpen(false)}
          onRequestBrand={setRequestSource}
        />
      )}
      <BrandListFilters
        query={query}
        onQueryChange={changeQuery}
        searchInputProps={{
          onCompositionStart: () => {
            queryRevision.current += 1;
          },
        }}
        onSearchKeyDown={(event) => {
          if (
            event.repeat ||
            event.nativeEvent.isComposing ||
            event.nativeEvent.keyCode === 229
          )
            return;
          if (event.key === "Escape" && query) {
            event.preventDefault();
            changeQuery("");
            return;
          }
          if (event.key !== "Enter" || !firstAddableBrand) return;
          event.preventDefault();
          const submittedRevision = queryRevision.current;
          void addBrand(firstAddableBrand, () => {
            if (queryRevision.current === submittedRevision) changeQuery("");
          });
        }}
        searchLabel="銘柄名・酒蔵名・かなで検索"
        searchKeyShortcuts={
          [query && "Escape", firstAddableBrand && "Enter"]
            .filter(Boolean)
            .join(" ") || undefined
        }
        selectedPrefectures={selectedPrefectures}
        onPrefecturesChange={setSelectedPrefectures}
        sort={sort}
        defaultSort="brand"
        onSortChange={setSort}
        sortOptions={postSortOptions}
      />

      <div className="brand-options" aria-live="polite">
        <div className="brand-options-title">
          <span className="brand-options-title-text">
            {isBrowsingCatalog ? "絞り込み結果" : "この酒屋の取扱情報"}
          </span>
          <BrandFilterCount
            visibleCount={visibleBrands.length}
            totalCount={catalog.length}
          />
          {firstAddableBrand && (
            <span className="brand-options-shortcut" key={firstAddableBrand.id}>
              Enterで先頭を追加
            </span>
          )}
        </div>
        {visibleBrands.length > 0 && (
          <div className="brand-list post-brand-list">
            {visibleBrands.map((brand) => {
              const isWorking = working.has(brand.id);
              const relationStatus = relationStatuses.get(brand.id);
              const resolvedBreweryName = breweryName(brand);
              const prefecture = brandPrefecture(brand);
              return (
                <div
                  className={
                    "brand-item has-brand-art brand-option" +
                    (firstAddableBrand?.id === brand.id
                      ? " brand-option-keyboard-target"
                      : "")
                  }
                  key={brand.id}
                >
                  <BrandCardArt brewery={brand.breweries} interactive />
                  <span className="brand-item-copy">
                    <span className="brand-option-name">
                      <BrandInfoLink
                        brandId={brand.id}
                        brandName={brand.name}
                        returnTo={`/post?shop_id=${shop.id}`}
                      />
                      {brand.registration_status === "pending" && (
                        <span className="status-badge pending">申請中</span>
                      )}
                      {brand.name_kana && (
                        <span className="brand-option-kana">
                          {brand.name_kana}
                        </span>
                      )}
                    </span>
                    <span className="brand-option-meta">
                      {prefecture && (
                        <button
                          className="brand-option-prefecture"
                          type="button"
                          aria-label={`${prefecture}で絞り込む`}
                          onClick={() =>
                            setSelectedPrefectures(new Set([prefecture]))
                          }
                        >
                          {prefecture}
                        </button>
                      )}
                      {resolvedBreweryName === "酒蔵未登録" ? (
                        <span>{resolvedBreweryName}</span>
                      ) : (
                        <button
                          type="button"
                          aria-label={`${resolvedBreweryName}の銘柄に絞り込む`}
                          onClick={() => changeQuery(resolvedBreweryName)}
                        >
                          {resolvedBreweryName}
                        </button>
                      )}
                    </span>
                  </span>
                  {relationStatus ? (
                    <label className="brand-status-select">
                      <span className="sr-only">{brand.name}の取扱状況</span>
                      <select
                        value={relationStatus}
                        data-status={relationStatus}
                        disabled={isWorking}
                        onChange={(event) =>
                          void changeStatus(
                            brand,
                            event.currentTarget.value as
                              ShopBrandStatus | "remove",
                          )
                        }
                      >
                        <option value="available">取扱あり</option>
                        <option value="unavailable">現在は取扱なし</option>
                        <option value="incorrect">誤った取扱情報</option>
                        {admin && (
                          <option value="remove">取扱登録を削除…</option>
                        )}
                      </select>
                    </label>
                  ) : (
                    <button
                      type="button"
                      className="quick-add"
                      disabled={isWorking}
                      onClick={() => void addBrand(brand)}
                      aria-label={`${brand.name}を取扱ありとして追加`}
                    >
                      <Plus size={20} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
        {catalogBusy && <p className="brand-status">読み込んでいます…</p>}
        {!catalogBusy && visibleBrands.length === 0 && (
          <p className="brand-status">
            {hasFilterConflict
              ? "テキスト検索に一致しません。選択中の都道府県も確認してください。"
              : isBrowsingCatalog
                ? "条件に合う銘柄がありません"
                : "取扱情報はありません。検索または都道府県を選んで追加してください。"}
          </p>
        )}
      </div>

      {requestSource && (
        <BrandApplicationDialog
          shopId={shop.id}
          instagramRequest={
            requestSource === "manual" ? undefined : requestSource
          }
          onClose={() => setRequestSource(null)}
          onAdded={(pendingBrand) => {
            setCatalog((current) =>
              current.some((brand) => brand.id === pendingBrand.id)
                ? current
                : [pendingBrand, ...current],
            );
            onRelationStatusChange(pendingBrand.id, "available");
            showToast(
              `「${pendingBrand.name}」を申請中の銘柄として追加しました`,
            );
          }}
        />
      )}
      {commentOpen && (
        <ShopCommentPanel
          shop={shop}
          {...commentThread}
          onClose={() => {
            setCommentOpen(false);
            window.requestAnimationFrame(() =>
              commentButtonRef.current?.focus({ preventScroll: true }),
            );
          }}
        />
      )}
      {copyDirection && (
        <ShopBrandCopyDialog
          shop={shop}
          direction={copyDirection}
          availableCount={availableCount}
          onClose={() => setCopyDirection(null)}
          onCopied={copied}
        />
      )}
    </div>
  );
}
