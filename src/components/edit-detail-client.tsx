"use client";

import { useModalDialog } from "@/components/use-modal-dialog";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ChevronRight,
  Ellipsis,
  History,
  Pencil,
  X,
} from "lucide-react";
import { z } from "zod";
import { HomeRedirect } from "@/components/home-redirect";
import { DetailLoading } from "@/components/detail-loading";
import { BrandCardArt } from "@/components/brand-card-art";
import { PlaceCardArt } from "@/components/place-card-art";
import { BrandShopList } from "@/components/brand-shop-list";
import { BrandReviewPanel } from "@/components/brand-review-panel";
import { LoginRequired } from "@/components/login-required";
import { MasterForm } from "@/components/master-form";
import { sortBrands } from "@/lib/brand-index";
import { shopEditorFields } from "@/lib/shop-api";
import {
  masterDetailHref,
  masterDetailPath,
  masterReturnPath,
} from "@/lib/master-navigation";
import { authorization, configured, supabase } from "@/lib/supabase/browser";
import type { Brand, Brewery, EntityType } from "@/lib/types";
import type { PublicMasterData } from "@/lib/public-detail";
import { MasterExternalLinks } from "@/components/master-external-links";
import { useBrowserQuery } from "./use-browser-query";
import { useDetailCanonical } from "./use-detail-canonical";

const entities = {
  shop: { table: "shops", name: "酒屋" },
  brand: { table: "brands", name: "銘柄" },
  brewery: { table: "breweries", name: "酒蔵" },
} as const;

type DetailState = {
  initial: Record<string, unknown>;
  brewery: Brewery | null;
  brands: Brand[];
  signedIn: boolean;
  admin: boolean;
  canDeactivate: boolean;
  found: boolean;
};

export function EditDetailClient({
  type,
  recordId,
  query,
  initialData,
}: {
  type: EntityType;
  recordId: string;
  query?: string;
  initialData?: PublicMasterData;
}) {
  const params = useBrowserQuery(query);
  const shopId = params.get("shop_id") ?? undefined;
  const requestedName = params.get("name")?.slice(0, 150) ?? "";
  const returnTo = masterReturnPath(params.get("return_to"));
  const id = recordId === "new" ? null : recordId;
  const entity = entities[type];
  const nextParams = new URLSearchParams();
  if (shopId) nextParams.set("shop_id", shopId);
  if (requestedName) nextParams.set("name", requestedName);
  if (returnTo) nextParams.set("return_to", returnTo);
  const next =
    (type === "brand" || type === "brewery"
      ? masterDetailPath(type, recordId)
      : `/edit/shop/${recordId}`) +
    (nextParams.size ? `?${nextParams.toString()}` : "");
  const [state, setState] = useState<DetailState | null>(() =>
    initialData
      ? {
          initial: initialData.initial,
          brewery: initialData.brewery,
          brands: initialData.brands,
          signedIn: false,
          admin: false,
          canDeactivate: false,
          found: true,
        }
      : null,
  );
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [detailDialog, setDetailDialog] = useState<
    "edit" | "merge" | "review" | null
  >(null);
  const [saving, setSaving] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const dialogScroll = useRef(0);
  const savedScroll = useRef<number | null>(null);
  const dialogTitleId = useId();
  useDetailCanonical(id && type !== "shop" ? masterDetailPath(type, id) : null);

  useEffect(() => {
    if (id && !z.uuid().safeParse(id).success) return;
    let active = true;
    void (async () => {
      const [db, access] = await Promise.all([supabase(), authorization()]);
      let initial: Record<string, unknown> =
        !id && type === "brand" && requestedName ? { name: requestedName } : {};
      let brewery: Brewery | null = null;
      let brands: Brand[] = [];
      let found = true;
      let canDeactivate = type !== "shop" || access.admin;
      if (id && db) {
        const fields = {
          shop: shopEditorFields,
          brand:
            "id,name,name_kana,brewery_id,is_active,registration_status,requested_brewery_name",
          brewery:
            "id,name,name_kana,prefecture,website_url,social_urls,is_active,brands(id,name,name_kana,brewery_id,registration_status)",
        }[type];
        let request = db.from(entity.table).select(fields).eq("id", id);
        if (type === "brewery") {
          request = request
            .eq("brands.is_active", true)
            .in("brands.registration_status", ["pending", "approved"]);
        }
        const { data: rawData, error: queryError } =
          await request.maybeSingle();
        if (queryError) throw new Error("登録情報を取得できませんでした");
        if (!rawData) found = false;
        else {
          initial = rawData as unknown as Record<string, unknown>;
          if (type === "brewery") {
            const { brands: relatedBrands, ...record } = initial;
            initial = record;
            brands = sortBrands((relatedBrands ?? []) as Brand[], "brand");
          }
          if (type === "shop") {
            canDeactivate =
              access.admin ||
              access.user?.id === (initial.created_by as string | null);
          }
          if (type === "brand" && typeof initial.brewery_id === "string") {
            const { data } = await db
              .from("breweries")
              .select("id,name,name_kana,prefecture,website_url,is_active")
              .eq("id", initial.brewery_id)
              .maybeSingle();
            brewery = data;
          }
        }
      }
      if (active)
        setState({
          initial,
          brewery,
          brands,
          signedIn: Boolean(access.user && !access.anonymous),
          admin: access.admin,
          canDeactivate,
          found,
        });
    })().catch((reason) => {
      if (active)
        setError(
          reason instanceof Error
            ? reason.message
            : "登録情報を取得できませんでした",
        );
    });
    return () => {
      active = false;
    };
  }, [entity.table, id, requestedName, type, revision]);

  const publicRecord =
    id && state?.found && type !== "shop" ? state.initial : null;
  const recordName =
    typeof publicRecord?.name === "string" ? publicRecord.name.trim() : "";
  const recordKana =
    typeof publicRecord?.name_kana === "string"
      ? publicRecord.name_kana.trim()
      : "";
  const recordBrewery = type === "brand" ? state?.brewery : null;
  const recordPrefecture =
    type === "brand"
      ? (recordBrewery?.prefecture?.trim() ?? "")
      : typeof publicRecord?.prefecture === "string"
        ? publicRecord.prefecture.trim()
        : "";
  const titleContext = [recordBrewery?.name?.trim(), recordPrefecture]
    .filter(Boolean)
    .join("・");
  const publicTitle = recordName
    ? `${recordName}${titleContext ? `｜${titleContext}` : ""} - さけのありか`
    : "";

  useEffect(() => {
    if (!publicTitle) return;
    const previousTitle = document.title;
    document.title = publicTitle;
    return () => {
      document.title = previousTitle;
    };
  }, [publicTitle]);

  useModalDialog(dialogRef, {
    open: Boolean(detailDialog),
    scrollPosition: dialogScroll,
  });

  useLayoutEffect(() => {
    if (savedScroll.current === null) return;
    window.scrollTo({ top: savedScroll.current, behavior: "instant" });
    savedScroll.current = null;
  }, [state]);

  const back = shopId
    ? `/post?shop_id=${encodeURIComponent(shopId)}`
    : returnTo
      ? returnTo
      : type === "shop" && id
        ? `/shops/${id}`
        : `/edit?type=${type}`;

  if ((id && !z.uuid().safeParse(id).success) || (state && !state.found))
    return <HomeRedirect />;

  if (id && type !== "shop" && !state)
    return (
      <DetailLoading label={entity.name}>
        {error && (
          <p className="notice error" role="alert">
            {error}
          </p>
        )}
      </DetailLoading>
    );

  const isMasterDetail = Boolean(recordName);
  const editLabel = `${entity.name}を編集`;
  const pending = publicRecord?.registration_status === "pending";
  const canReviewBrand =
    type === "brand" &&
    isMasterDetail &&
    state?.admin &&
    publicRecord?.is_active !== false &&
    (pending || publicRecord?.registration_status === "approved");

  function closeDetailDialog() {
    dialogRef.current?.close();
    window.scrollTo({ top: dialogScroll.current, behavior: "instant" });
    setDetailDialog(null);
  }

  function refreshDetail() {
    savedScroll.current = dialogScroll.current;
    closeDetailDialog();
    setRevision((value) => value + 1);
  }

  const historyLink = id && (
    <a
      className="button ghost small"
      href={`/history?type=${type}&id=${id}`}
      aria-label="更新履歴"
    >
      <History size={16} aria-hidden="true" />
      <span>更新履歴</span>
    </a>
  );

  const masterForm = state && (
    <MasterForm
      key={`${type}-${id}-${revision}`}
      type={type}
      id={id}
      initial={state.initial}
      initialBrewery={state.brewery}
      shopId={shopId}
      afterSaveHref={returnTo}
      breweryReturnTo={type === "brand" ? next : undefined}
      kanaOnly={(type === "brand" || type === "brewery") && !state.admin}
      canDeactivate={state.canDeactivate}
      admin={state.admin}
      compact={isMasterDetail}
      onSaved={
        isMasterDetail && !(type === "brand" && shopId)
          ? refreshDetail
          : undefined
      }
      onSavingChange={isMasterDetail ? setSaving : undefined}
    />
  );

  return (
    <main
      id="main"
      className={
        isMasterDetail ? "page narrow master-detail-page" : "page narrow"
      }
    >
      {!isMasterDetail && (
        <a className="back" href={back}>
          <ArrowLeft size={17} />
          戻る
        </a>
      )}
      <div
        className={
          "page-head master-detail-head" +
          (isMasterDetail ? " master-detail-banner" : "")
        }
      >
        <div>
          <h1 className={recordName ? "shop-title" : undefined}>
            {recordName ? (
              <>
                <span className="detail-title-name">
                  {type === "brand" ? (
                    <BrandCardArt />
                  ) : (
                    <PlaceCardArt type="brewery" />
                  )}
                  <span>{recordName}</span>
                </span>
                {recordKana && (
                  <span className="shop-title-kana">{recordKana}</span>
                )}
              </>
            ) : id ? (
              state ? (
                `${entity.name}を編集`
              ) : (
                <span className="sr-only">
                  {entity.name}の登録情報を読み込んでいます…
                </span>
              )
            ) : (
              `新しい${entity.name}を登録`
            )}
          </h1>
          {recordName && type === "brand" && (
            <p className="shop-location master-detail-location">
              {recordBrewery ? (
                <a href={masterDetailHref("brewery", recordBrewery.id, next)}>
                  {recordBrewery.name}
                  {recordPrefecture && `（${recordPrefecture}）`}
                </a>
              ) : (
                "酒蔵未登録"
              )}
            </p>
          )}
          {recordName && type === "brewery" && (
            <div className="master-detail-meta">
              {recordPrefecture && (
                <p className="shop-location master-detail-location">
                  {recordPrefecture}
                </p>
              )}
              <MasterExternalLinks
                website={publicRecord?.website_url}
                socials={publicRecord?.social_urls}
                label="酒蔵の外部リンク"
              />
            </div>
          )}
        </div>
        {isMasterDetail ? (
          <div className="master-detail-actions">
            <button
              className="button ghost small"
              type="button"
              aria-label={editLabel}
              aria-haspopup="dialog"
              onClick={() => setDetailDialog("edit")}
            >
              <Pencil size={16} aria-hidden="true" />
              <span>{editLabel}</span>
            </button>
            {historyLink}
            {canReviewBrand && (
              <details
                className="shop-page-menu"
                onBlur={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget))
                    event.currentTarget.open = false;
                }}
                onKeyDown={(event) => {
                  if (event.key !== "Escape" || !event.currentTarget.open)
                    return;
                  event.preventDefault();
                  event.currentTarget.open = false;
                  event.currentTarget.querySelector("summary")?.focus();
                }}
                onClick={(event) => {
                  if (
                    !(event.target instanceof Element) ||
                    !event.target.closest("button")
                  )
                    return;
                  event.currentTarget.open = false;
                  event.currentTarget.querySelector("summary")?.focus();
                }}
              >
                <summary
                  className="shop-page-menu-trigger"
                  aria-label="銘柄の管理メニュー"
                >
                  <Ellipsis size={20} aria-hidden="true" />
                </summary>
                <div className="shop-page-menu-panel">
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    onClick={() => setDetailDialog("merge")}
                  >
                    既存銘柄に統合
                  </button>
                  {pending && (
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      onClick={() => setDetailDialog("review")}
                    >
                      申請を確認
                    </button>
                  )}
                </div>
              </details>
            )}
          </div>
        ) : (
          historyLink
        )}
      </div>
      {recordName && publicRecord?.is_active === false && (
        <p className="notice">この{entity.name}は無効化されています。</p>
      )}
      {recordName && type === "brewery" && state && (
        <section
          className="master-related-section"
          aria-labelledby="brewery-brands-heading"
        >
          <h2 id="brewery-brands-heading">この酒蔵の銘柄</h2>
          {state.brands.length ? (
            <ul className="master-related-cards brewery-brand-list">
              {state.brands.map((brand) => (
                <li key={brand.id}>
                  <a href={masterDetailHref("brand", brand.id, next)}>
                    <BrandCardArt />
                    <div>
                      <span className="master-related-card-name">
                        {brand.name}
                      </span>
                      {brand.name_kana && (
                        <span className="master-related-card-meta">
                          {brand.name_kana}
                        </span>
                      )}
                      {brand.registration_status === "pending" && (
                        <span className="brewery-brand-pending">申請中</span>
                      )}
                    </div>
                    <ChevronRight size={15} aria-hidden="true" />
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">登録されている銘柄はありません。</p>
          )}
        </section>
      )}
      {recordName && type === "brand" && id && (
        <BrandShopList
          key={id}
          brandId={id}
          initialShops={initialData?.shops}
          revision={revision}
        />
      )}
      {recordName && type === "brewery" && id && (
        <BrandShopList
          key={id}
          breweryId={id}
          preferredPrefecture={recordPrefecture}
          revision={revision}
        />
      )}
      {isMasterDetail && detailDialog && (
        <dialog
          ref={dialogRef}
          className="shop-copy-overlay"
          aria-labelledby={dialogTitleId}
          onCancel={(event) => {
            event.preventDefault();
            if (!saving) closeDetailDialog();
          }}
          onClick={(event) => {
            if (!saving && event.target === event.currentTarget)
              closeDetailDialog();
          }}
        >
          <section className="shop-copy-dialog master-detail-dialog">
            <div className="shop-copy-handle" aria-hidden="true" />
            <header className="shop-copy-head">
              <h2 id={dialogTitleId}>
                {detailDialog === "merge"
                  ? "既存銘柄に統合"
                  : detailDialog === "review"
                    ? "申請情報"
                    : pending &&
                        state?.admin &&
                        publicRecord?.is_active !== false
                      ? "申請内容を確認して承認"
                      : editLabel}
              </h2>
              <button
                className="shop-copy-close"
                type="button"
                aria-label="閉じる"
                disabled={saving}
                onClick={closeDetailDialog}
              >
                <X size={20} aria-hidden="true" />
              </button>
            </header>
            {detailDialog === "edit" ? (
              state?.signedIn ? (
                masterForm
              ) : (
                <LoginRequired next={next} ready={configured()} />
              )
            ) : canReviewBrand && id ? (
              <BrandReviewPanel
                brandId={id}
                pending={pending}
                onReviewed={refreshDetail}
                onSavingChange={setSaving}
                showMerge={detailDialog === "merge"}
              />
            ) : null}
          </section>
        </dialog>
      )}
      {error ? (
        <p className="notice error" role="alert">
          {error}
        </p>
      ) : !state ? (
        <p className="muted">登録情報を読み込んでいます…</p>
      ) : isMasterDetail ? null : (type === "brand" || type === "brewery") &&
        !id &&
        !state.admin ? (
        <div className="card">
          <h2>{entity.name}マスタは管理者が管理しています</h2>
          <p className="hint">
            新しい{entity.name}の登録は管理者のみ行えます。
          </p>
        </div>
      ) : state.signedIn ? (
        <>
          {recordName && (
            <h2 className="master-edit-heading">{`${entity.name}を編集`}</h2>
          )}
          {masterForm}
        </>
      ) : (
        <LoginRequired next={next} ready={configured()} />
      )}
    </main>
  );
}
