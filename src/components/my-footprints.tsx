"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { PurchaseIcon } from "./purchase-icon";
import { BookmarkIcon } from "./bookmark-icon";
import Link from "next/link";
import { Interests } from "./interests";
import { useVisitRevision } from "./personal-marks";
import { mapReturnPath } from "@/lib/map-view";
import { JapanMapIcon } from "@/components/japan-map-icon";
import { NavigationIcon } from "./navigation-icon";
import { BrandBottleArt } from "./brand-card-art";
import { PlaceCardArt } from "./place-card-art";
import { RecordedShops } from "./recorded-shops";
import { RecordedBrands } from "./recorded-brands";
import { MyLedgerAds } from "./daily-sakeware";
import { ShopComments } from "./shop-comments";
import { ToastOnMount } from "./toast-provider";
import { authorization, supabase } from "@/lib/supabase/browser";
import {
  ledgerSummary,
  loadLedgerPage,
  type LedgerCollection,
} from "@/lib/shop-visits";
import type { ShopComment } from "@/lib/types";
import { NumberedPagination } from "./numbered-pagination";

const ledgerPageSize = 10;

type PersonalLedgerPage = ReturnType<typeof ledgerSummary> & {
  userId: string | null;
  anonymous: boolean;
  admin: boolean;
};

type LedgerTab = "shops" | "visits" | "brands";

function selectTab(tab: LedgerTab, saved = false) {
  const query =
    saved && tab !== "visits"
      ? "?interest=" + (tab === "brands" ? "brand" : "shop")
      : tab === "shops"
        ? ""
        : "?tab=" + tab;
  window.history.replaceState(null, "", "/my-ledger" + query);
}

export function MyFootprints() {
  const params = useSearchParams();
  const visitRevision = useVisitRevision();
  const interest = params.get("interest");
  const saved = interest === "shop" || interest === "brand";
  const selected = saved ? interest + "s" : params.get("tab");
  const tab: LedgerTab =
    selected === "brands" || selected === "visits" ? selected : "shops";
  const type = tab === "brands" ? "brand" : "shop";
  const [data, setData] = useState<PersonalLedgerPage | null>(null);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<"recent" | "oldest">("recent");
  const [hasFootprint, setHasFootprint] = useState(false);
  const [hasBrands, setHasBrands] = useState(false);
  const [excludeAdmin, setExcludeAdmin] = useState(true);
  const [history, setHistory] = useState<{
    items: ShopComment[];
    count: number;
  } | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const historyRef = useRef<HTMLDivElement>(null);
  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    function syncTab() {
      const hash = window.location.hash;
      if (hash === "#brands" || hash === "#visits")
        selectTab(hash === "#brands" ? "brands" : "visits");
    }
    syncTab();
    window.addEventListener("hashchange", syncTab);
    return () => window.removeEventListener("hashchange", syncTab);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void (async () => {
      const [db, { user, admin }] = await Promise.all([
        supabase(),
        authorization(),
      ]);
      if (controller.signal.aborted) return;
      if (!user) {
        setData({
          ...ledgerSummary({ shops: [], recorded_brands: [], record_count: 0 }),
          userId: null,
          anonymous: true,
          admin: false,
        });
        return;
      }
      if (!db) throw new Error("酒帳を取得できませんでした");
      const result = await db
        .rpc("my_ledger_collection")
        .abortSignal(controller.signal);
      if (controller.signal.aborted) return;
      if (result.error) throw result.error;
      setData({
        ...ledgerSummary(result.data as LedgerCollection),
        userId: user.id,
        anonymous: Boolean(user.is_anonymous),
        admin,
      });
    })()
      .catch(() => {
        if (!controller.signal.aborted) setError("酒帳を取得できませんでした");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [retry, visitRevision]);

  const userId = data?.userId;
  const excludeAdminMessages = Boolean(data?.admin && excludeAdmin);
  const historyFiltered = hasFootprint || hasBrands || excludeAdminMessages;
  useEffect(() => {
    if (userId === undefined || tab !== "visits") return;
    if (userId === null) {
      setHistory({ items: [], count: 0 });
      setHistoryError("");
      setHistoryLoading(false);
      return;
    }
    const controller = new AbortController();
    setHistoryLoading(true);
    setHistoryError("");
    void (async () => {
      const db = await supabase();
      if (!db) throw new Error("酒帳を取得できませんでした");
      const offset = (page - 1) * ledgerPageSize;
      const { items, count } = await loadLedgerPage(
        db,
        {
          userId,
          excludeAdmin: excludeAdminMessages,
          hasFootprint,
          hasBrands,
        },
        {
          offset,
          pageSize: ledgerPageSize,
          sort,
          signal: controller.signal,
        },
      );
      if (controller.signal.aborted) return;
      const lastPage = Math.max(1, Math.ceil(count / ledgerPageSize));
      if (page > lastPage) {
        setPage(lastPage);
      } else {
        setHistory({ items, count });
      }
    })()
      .catch(() => {
        if (!controller.signal.aborted)
          setHistoryError("記帳履歴を取得できませんでした");
      })
      .finally(() => {
        if (!controller.signal.aborted) setHistoryLoading(false);
      });
    return () => controller.abort();
  }, [
    tab,
    userId,
    page,
    sort,
    hasFootprint,
    hasBrands,
    excludeAdminMessages,
    retry,
  ]);

  const viewSwitch = (
    <div
      role="group"
      aria-label={type === "shop" ? "酒屋の表示" : "銘柄の表示"}
    >
      <button
        type="button"
        aria-pressed={!saved}
        onClick={() => selectTab(tab)}
      >
        {type === "brand" && <PurchaseIcon />}
        {type === "shop" ? "すべて" : "買った"}
      </button>
      <button
        type="button"
        aria-pressed={saved}
        onClick={() => selectTab(tab, true)}
      >
        <BookmarkIcon
          size={16}
          className={saved ? "personal-saved" : undefined}
        />
        気になる
      </button>
    </div>
  );

  return (
    <section
      id="footprints"
      className="personal-footprints-section"
      aria-labelledby="personal-footprints-heading"
    >
      <div className="ledger-heading">
        <h1 id="personal-footprints-heading">
          わたしの酒帳
          <span className="footprint-card-stamp" aria-hidden="true">
            記
          </span>
        </h1>
        <Link className="button small ghost" href="/visits">
          <NavigationIcon name="ledger" />
          みんなの酒帳
          <ChevronRight size={15} aria-hidden="true" />
        </Link>
        <p>あなたの酒屋巡りと銘酒の記録</p>
      </div>
      {data && (
        <>
          <section className="card footprint-summary" aria-label="酒帳の集計">
            <div className="footprint-stats">
              <div>
                <div className="footprint-stat-value">
                  <PlaceCardArt type="shop" className="footprint-stat-art" />
                  <strong>
                    {data.shop_count}
                    <small> 軒</small>
                  </strong>
                </div>
                <span>訪問した酒屋</span>
              </div>
              <div>
                <div className="footprint-stat-value">
                  <JapanMapIcon size={28} />
                  <strong>
                    {data.prefecture_count}
                    <small> / 47</small>
                  </strong>
                </div>
                <span>制覇都道府県</span>
              </div>
              <div>
                <div className="footprint-stat-value">
                  <BrandBottleArt className="footprint-stat-art" />
                  <strong>
                    {data.brand_count}
                    <small> 銘柄</small>
                  </strong>
                </div>
                <span>買った銘柄</span>
              </div>
              <div>
                <div className="footprint-stat-value">
                  <NavigationIcon
                    name="ledger"
                    size={29}
                    className="footprint-stat-art"
                  />
                  <strong>
                    {data.record_count.toLocaleString("ja-JP")}
                    <small> 回</small>
                  </strong>
                </div>
                <span>記帳回数</span>
              </div>
            </div>
            <div className="prefecture-stamps">
              <div className="prefecture-stamps-heading">
                <h3>都道府県の訪問記録</h3>
                <progress
                  aria-label="都道府県の制覇率"
                  value={data.prefecture_count}
                  max={47}
                />
                <span>{Math.round((data.prefecture_count / 47) * 100)}%</span>
              </div>
              {data.prefectures.length > 0 && (
                <div className="prefecture-stamp-list">
                  {data.prefectures.map((p) => (
                    <span key={p.prefecture}>
                      {p.prefecture} {p.count}軒
                    </span>
                  ))}
                </div>
              )}
            </div>
          </section>
          <div className="footprint-tabs">
            {(
              [
                ["shops", "酒屋"],
                ["brands", "銘柄"],
                ["visits", "記帳履歴"],
              ] as const
            ).map(([key, label]) => (
              <button
                type="button"
                key={key}
                className="button ghost"
                aria-pressed={tab === key}
                onClick={() => selectTab(key, saved)}
              >
                {label}
              </button>
            ))}
          </div>
          {saved ? (
            <>
              <div className="ledger-views">
                {viewSwitch}
                <Link
                  href={mapReturnPath({ interest: type })}
                  prefetch={false}
                  aria-label={
                    type === "shop"
                      ? "気になる酒屋を地図で見る"
                      : "気になる銘柄の取扱店を地図で見る"
                  }
                >
                  <NavigationIcon name="map" size={19} />
                  地図
                </Link>
              </div>
              <Interests type={type} />
            </>
          ) : tab === "shops" ? (
            <RecordedShops
              shops={data.shops}
              brands={data.recorded_brands}
              viewSwitch={viewSwitch}
            />
          ) : (
            tab === "brands" && (
              <RecordedBrands
                brands={data.recorded_brands}
                viewSwitch={viewSwitch}
              />
            )
          )}
          {tab === "visits" && (
            <div ref={historyRef} className="personal-ledger-history">
              <div className="recorded-brands-toolbar">
                <div className="personal-ledger-history-controls">
                  <label>
                    並べ替え
                    <select
                      value={sort}
                      onChange={(event) => {
                        setSort(event.target.value as "recent" | "oldest");
                        setPage(1);
                      }}
                    >
                      <option value="recent">新しい順</option>
                      <option value="oldest">古い順</option>
                    </select>
                  </label>
                  <button
                    type="button"
                    className="button ghost small"
                    aria-pressed={hasFootprint}
                    onClick={() => {
                      setHasFootprint((value) => !value);
                      setPage(1);
                    }}
                  >
                    足跡あり
                  </button>
                  <button
                    type="button"
                    className="button ghost small"
                    aria-pressed={hasBrands}
                    onClick={() => {
                      setHasBrands((value) => !value);
                      setPage(1);
                    }}
                  >
                    銘柄あり
                  </button>
                  {data.admin && (
                    <button
                      type="button"
                      className="button ghost small"
                      aria-pressed={excludeAdmin}
                      onClick={() => {
                        setExcludeAdmin((value) => !value);
                        setPage(1);
                      }}
                    >
                      管理メッセージは除く
                    </button>
                  )}
                </div>
                <span aria-live="polite">
                  {history &&
                    !historyLoading &&
                    !historyError &&
                    (history.count > ledgerPageSize
                      ? `${history.count}件中 ${(page - 1) * ledgerPageSize + 1}–${(page - 1) * ledgerPageSize + history.items.length}件`
                      : `${history.count}件`)}
                </span>
              </div>
              {historyError ? (
                <p>
                  <ToastOnMount message={historyError} tone="error" />
                  <button
                    className="inline-link"
                    onClick={() => setRetry((value) => value + 1)}
                  >
                    再読み込み
                  </button>
                </p>
              ) : historyLoading || !history ? (
                <p role="status" className="muted">
                  記帳履歴を読み込んでいます…
                </p>
              ) : history.items.length === 0 ? (
                <div className="card empty">
                  <p>
                    {historyFiltered ? (
                      "条件に合う記帳がありません。"
                    ) : (
                      <>
                        まだ記帳履歴がありません。
                        <br />
                        酒屋のページでコメントを記帳できます。
                      </>
                    )}
                  </p>
                  {historyFiltered ? (
                    <button
                      type="button"
                      className="button ghost"
                      onClick={() => {
                        setHasFootprint(false);
                        setHasBrands(false);
                        setExcludeAdmin(false);
                        setPage(1);
                      }}
                    >
                      絞り込みを解除
                    </button>
                  ) : (
                    <a href="/" className="button ghost">
                      <NavigationIcon name="map" />
                      酒屋を探す
                    </a>
                  )}
                </div>
              ) : (
                <>
                  <ShopComments
                    comments={history.items}
                    userId={data.userId}
                    showBrandIcons
                    personalLedger
                    onChanged={() => {
                      setPage(1);
                      setRetry((value) => value + 1);
                    }}
                  />
                  <NumberedPagination
                    page={page}
                    count={history.count}
                    pageSize={ledgerPageSize}
                    label="記帳履歴"
                    onChange={(next) => {
                      setPage(next);
                      historyRef.current?.scrollIntoView({ block: "start" });
                    }}
                  />
                </>
              )}
            </div>
          )}
        </>
      )}
      {data?.anonymous && (
        <div className="my-ledger-login-note">
          <p className="muted">
            ログインしておくと、PCでもスマホでも同じ酒帳を使えます。
          </p>
          <a href="/login?next=/my-ledger" className="button small">
            ログイン
          </a>
        </div>
      )}
      {loading && !data && (
        <p role="status" className="muted">
          酒帳を読み込んでいます…
        </p>
      )}
      {error && (
        <p>
          <ToastOnMount message={error} tone="error" />
          <button
            className="inline-link"
            onClick={() => setRetry((value) => value + 1)}
          >
            再読み込み
          </button>
        </p>
      )}
      {data && <MyLedgerAds />}
    </section>
  );
}
