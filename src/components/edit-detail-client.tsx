"use client";
import { MarkButtons } from "./personal-marks";

import {
  useBackdropDismiss,
  useModalDialog,
} from "@/components/use-modal-dialog";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ChevronRight, Ellipsis, MapPin, Pencil, X } from "lucide-react";
import { z } from "zod";
import { HomeRedirect } from "@/components/home-redirect";
import { DetailHistoryButton } from "@/components/detail-history-button";
import { DetailLoading } from "@/components/detail-loading";
import { ToastOnMount } from "@/components/toast-provider";
import { BrandCardArt } from "@/components/brand-card-art";
import { PlaceCardArt } from "@/components/place-card-art";
import { InstagramProfileArt } from "@/components/instagram-profile-art";
import {
  BrandShoppingProducts,
  BreweryShoppingProducts,
} from "@/components/brand-shopping-products";
import { BrandShopList } from "@/components/brand-shop-list";
import { BrandReviewPanel } from "@/components/brand-review-panel";
import { LoginRequired } from "@/components/login-required";
import { ListingCorrectionLink } from "@/components/listing-correction-link";
import { MasterForm } from "@/components/master-form";
import { loadBreweryBrands } from "@/lib/brewery-brands";
import { withBreweryProfile } from "@/lib/shop-instagram-profile";
import {
  clearMasterEditRequest,
  masterDetailHref,
  masterDetailPath,
  masterEditHref,
  masterReturnPath,
} from "@/lib/master-navigation";
import { authorization, configured, supabase } from "@/lib/supabase/browser";
import type { Brand, Brewery, EntityType } from "@/lib/types";
import type { PublicMasterData } from "@/lib/public-detail";
import { MasterExternalLinks } from "@/components/master-external-links";
import { useBrowserQuery } from "./use-browser-query";
import { useDetailCanonical } from "./use-detail-canonical";
import { useFootprintView } from "./use-footprint-view";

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
  found: boolean;
};

export function EditDetailClient({
  type,
  recordId,
  query,
  initialData,
  inPlaceEdit,
}: {
  type: EntityType;
  recordId: string;
  query?: string;
  initialData?: PublicMasterData;
  inPlaceEdit?: {
    loginReturnPath: string;
    onClose: () => void;
    onSaved: () => void;
  };
}) {
  const params = useBrowserQuery(query);
  const inPlace = Boolean(inPlaceEdit);
  const requestedEdit = !inPlace && params.get("edit") === "1";
  const shopId = inPlace ? undefined : (params.get("shop_id") ?? undefined);
  const requestedName = inPlace
    ? ""
    : (params.get("name")?.slice(0, 150) ?? "");
  const returnTo = inPlace
    ? undefined
    : masterReturnPath(params.get("return_to"));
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
          found: true,
        }
      : null,
  );
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [detailDialog, setDetailDialog] = useState<
    "edit" | "merge" | "review" | null
  >(inPlace ? "edit" : null);
  const [saving, setSaving] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const dialogScroll = useRef(0);
  const savedScroll = useRef<number | null>(null);
  const dialogTitleId = useId();
  useDetailCanonical(
    !inPlace && id && type !== "shop" ? masterDetailPath(type, id) : null,
  );

  useEffect(() => {
    if (id && !z.uuid().safeParse(id).success) return;
    let active = true;
    const controller = new AbortController();
    void (async () => {
      const [db, access] = await Promise.all([supabase(), authorization()]);
      let initial: Record<string, unknown> =
        !id && type === "brand" && requestedName ? { name: requestedName } : {};
      let brewery: Brewery | null = null;
      let brands: Brand[] = [];
      let found = true;
      if (id && db && type !== "shop") {
        const brandFields =
          "id,name,name_kana,brewery_id,is_active,registration_status,requested_brewery_name";
        const { data: rawData, error: queryError } = await (type === "brewery"
          ? withBreweryProfile((fields) =>
              db
                .from("breweries")
                .select(`${fields},website_url`)
                .eq("id", id)
                .maybeSingle(),
            )
          : db
              .from(entity.table)
              .select(brandFields)
              .eq("id", id)
              .maybeSingle());
        if (queryError) throw new Error("登録情報を取得できませんでした");
        if (!rawData) found = false;
        else {
          initial = rawData as unknown as Record<string, unknown>;
          if (type === "brewery" && !inPlace) {
            const relatedBrands = await loadBreweryBrands(
              db,
              [id],
              controller.signal,
            );
            brands = relatedBrands[id];
          }
          if (type === "brand" && typeof initial.brewery_id === "string") {
            const breweryId = initial.brewery_id;
            const { data } = await withBreweryProfile((fields) =>
              db
                .from("breweries")
                .select(`${fields},website_url`)
                .eq("id", breweryId)
                .maybeSingle(),
            );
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
      controller.abort();
    };
  }, [entity.table, id, inPlace, requestedName, type, revision]);

  const publicRecord =
    id && state?.found && type !== "shop" ? state.initial : null;
  const recordName =
    typeof publicRecord?.name === "string" ? publicRecord.name.trim() : "";
  const isMasterDetail = Boolean(recordName);
  useFootprintView(
    type === "brand" || type === "brewery" ? type : null,
    id,
    !inPlace && isMasterDetail && publicRecord?.is_active !== false,
  );
  const recordKana =
    typeof publicRecord?.name_kana === "string"
      ? publicRecord.name_kana.trim()
      : "";
  const recordBrewery = type === "brand" ? state?.brewery : null;
  const breweryAccount =
    type === "brewery" ? (publicRecord as Brewery | null) : null;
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
    if (inPlace || !publicTitle) return;
    const previousTitle = document.title;
    document.title = publicTitle;
    return () => {
      if (document.title === publicTitle) document.title = previousTitle;
    };
  }, [inPlace, publicTitle]);

  useEffect(() => {
    if (!isMasterDetail || !requestedEdit) return;
    setDetailDialog("edit");
    clearMasterEditRequest();
  }, [id, isMasterDetail, requestedEdit]);

  useModalDialog(dialogRef, {
    open: Boolean(detailDialog),
    scrollPosition: dialogScroll,
  });
  const backdrop = useBackdropDismiss(closeDetailDialog, saving);

  useLayoutEffect(() => {
    if (savedScroll.current === null) return;
    window.scrollTo({ top: savedScroll.current, behavior: "instant" });
    savedScroll.current = null;
  }, [state]);

  const missingRecord =
    (id && (type === "shop" || !z.uuid().safeParse(id).success)) ||
    state?.found === false;
  if (!inPlace && missingRecord) return <HomeRedirect />;

  if (!inPlace && id && type !== "shop" && !state)
    return (
      <DetailLoading label={entity.name}>
        {error && (
          <>
            <ToastOnMount message={error} tone="error" />
            <p className="muted">登録情報を表示できません。</p>
          </>
        )}
      </DetailLoading>
    );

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
    inPlaceEdit?.onClose();
  }

  function refreshDetail() {
    if (inPlaceEdit) {
      closeDetailDialog();
      inPlaceEdit.onSaved();
      return;
    }
    savedScroll.current = dialogScroll.current;
    closeDetailDialog();
    setRevision((value) => value + 1);
  }

  const historyButton = id && (
    <DetailHistoryButton
      type={type}
      id={id}
      onChanged={() => setRevision((value) => value + 1)}
    />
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
      admin={state.admin}
      compact={isMasterDetail || inPlace}
      onSaved={
        (inPlace || isMasterDetail) && !(type === "brand" && shopId)
          ? refreshDetail
          : undefined
      }
      onSavingChange={isMasterDetail || inPlace ? setSaving : undefined}
    />
  );

  const dialog =
    (isMasterDetail || inPlace) && detailDialog ? (
      <dialog
        ref={dialogRef}
        className="shop-copy-overlay"
        aria-labelledby={dialogTitleId}
        onCancel={(event) => {
          event.preventDefault();
          if (!saving) closeDetailDialog();
        }}
        {...backdrop}
      >
        <section className="shop-copy-dialog master-detail-dialog">
          <div className="shop-copy-handle" aria-hidden="true" />
          <header className="shop-copy-head">
            <h2 id={dialogTitleId}>
              {detailDialog === "merge"
                ? "既存銘柄に統合"
                : detailDialog === "review"
                  ? "申請情報"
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
            error || missingRecord ? (
              <>
                <ToastOnMount
                  message={error || "登録情報が見つかりませんでした"}
                  tone="error"
                />
                <p className="muted">登録情報を表示できません。</p>
              </>
            ) : !state ? (
              <p className="muted" role="status">
                登録情報を読み込んでいます…
              </p>
            ) : state.signedIn ? (
              masterForm
            ) : (
              <LoginRequired
                next={
                  inPlaceEdit?.loginReturnPath ??
                  (id ? masterEditHref(type, id, nextParams) : next)
                }
                ready={configured()}
              />
            )
          ) : canReviewBrand && id ? (
            <BrandReviewPanel
              brandId={id}
              onReviewed={refreshDetail}
              onSavingChange={setSaving}
              showMerge={detailDialog === "merge"}
            />
          ) : null}
        </section>
      </dialog>
    ) : null;

  if (inPlace) return dialog;

  return (
    <main
      id="main"
      className={
        isMasterDetail ? "page narrow master-detail-page" : "page narrow"
      }
    >
      <div
        className={
          "page-head master-detail-head" +
          (isMasterDetail ? " master-detail-banner" : "")
        }
      >
        {recordName ? (
          <div className="master-detail-profile" data-type={type}>
            {type === "brand" ? (
              <BrandCardArt brewery={recordBrewery} eager interactive />
            ) : (
              <InstagramProfileArt
                account={breweryAccount}
                fallback={<PlaceCardArt type="brewery" />}
                eager
                interactive
              />
            )}
            <div className="master-detail-identity">
              <h1>
                {recordName}
                {recordKana && (
                  <span className="master-detail-kana"> {recordKana}</span>
                )}
              </h1>
              <div className="master-detail-meta">
                {type === "brand" ? (
                  recordBrewery ? (
                    <a
                      href={masterDetailHref("brewery", recordBrewery.id, next)}
                    >
                      {recordBrewery.name}
                      {recordPrefecture && `（${recordPrefecture}）`}
                      <ChevronRight size={15} aria-hidden="true" />
                    </a>
                  ) : (
                    "酒蔵未登録"
                  )
                ) : (
                  <>
                    {recordPrefecture && (
                      <span>
                        <MapPin size={16} aria-hidden="true" />
                        {recordPrefecture}
                      </span>
                    )}
                    <MasterExternalLinks
                      website={publicRecord?.website_url}
                      socials={publicRecord?.social_urls}
                      label="酒蔵の外部リンク"
                    />
                  </>
                )}
              </div>
            </div>
          </div>
        ) : (
          <h1>
            {!id ? (
              `新しい${entity.name}を登録`
            ) : state ? (
              `${entity.name}を編集`
            ) : (
              <span className="sr-only">
                {entity.name}の登録情報を読み込んでいます…
              </span>
            )}
          </h1>
        )}
        {isMasterDetail &&
          type === "brand" &&
          id &&
          publicRecord?.is_active !== false && (
            <MarkButtons type="brand" id={id} name={recordName} detail />
          )}
        {isMasterDetail ? (
          <div className="master-detail-actions">
            <button
              className="button ghost small"
              type="button"
              aria-label={editLabel}
              title={editLabel}
              aria-haspopup="dialog"
              onClick={() => setDetailDialog("edit")}
            >
              <Pencil size={16} aria-hidden="true" />
              <span>{editLabel}</span>
            </button>
            {historyButton}
            {type === "brewery" && recordName && <ListingCorrectionLink />}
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
          historyButton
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
          <h2 id="brewery-brands-heading">
            この酒蔵の銘柄（{state.brands.length}）
          </h2>
          {state.brands.length ? (
            <ul className="master-related-cards brewery-brand-list">
              {state.brands.map((brand) => (
                <li key={brand.id}>
                  <a href={masterDetailHref("brand", brand.id, next)}>
                    <BrandCardArt brewery={breweryAccount} />
                    <div>
                      <span
                        className="master-related-card-name"
                        title={brand.name}
                      >
                        {brand.name}
                      </span>
                      {brand.name_kana && (
                        <span
                          className="master-related-card-meta"
                          title={brand.name_kana}
                        >
                          {brand.name_kana}
                        </span>
                      )}
                      {brand.registration_status === "pending" && (
                        <span className="brewery-brand-pending">申請中</span>
                      )}
                    </div>
                    <span className="brewery-brand-card-end">
                      {brand.carrying_shop_count !== undefined && (
                        <span>取扱 {brand.carrying_shop_count}店</span>
                      )}
                      <ChevronRight size={15} aria-hidden="true" />
                    </span>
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
      {recordName &&
        type === "brand" &&
        id &&
        !pending &&
        publicRecord?.is_active !== false && (
          <BrandShoppingProducts
            key={JSON.stringify([id, recordName, recordBrewery?.name])}
            brand={recordName}
            brewery={recordBrewery?.name}
          />
        )}
      {recordName && type === "brewery" && id && (
        <BrandShopList
          key={id}
          breweryId={id}
          breweryName={publicRecord?.is_active !== false ? recordName : undefined}
          revision={revision}
        />
      )}
      {dialog}
      {error ? (
        <>
          <ToastOnMount message={error} tone="error" />
          <p className="muted">登録情報を表示できません。</p>
        </>
      ) : !state ? (
        <p className="muted">登録情報を読み込んでいます…</p>
      ) : id ? null : (type === "brand" || type === "brewery") &&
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
      {recordName &&
        type === "brewery" &&
        id &&
        state &&
        publicRecord?.is_active !== false && (
          <BreweryShoppingProducts
            key={`brewery-shopping-${id}`}
            brewery={recordName}
            brands={state.brands}
          />
        )}
    </main>
  );
}
