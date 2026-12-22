"use client";

import { useEffect, useRef, useState } from "react";
import { JapanMapIcon } from "@/components/japan-map-icon";
import { NavigationIcon } from "./navigation-icon";
import { BrandBottleArt } from "./brand-card-art";
import { PlaceCardArt } from "./place-card-art";
import { RecordedBrands } from "./recorded-brands";
import { ShopComments } from "./shop-comments";
import { ToastOnMount } from "./toast-provider";
import { authorization, supabase } from "@/lib/supabase/browser";
import {
  publicLedgerQuery,
  shopPostFields,
  type ShopVisitPage,
} from "@/lib/shop-visits";
import type { ShopComment } from "@/lib/types";
import { LedgerPagination, ledgerPageSize } from "./ledger-pagination";

type PersonalLedgerPage = Omit<ShopVisitPage, "visits"> & {
  userId: string | null;
  anonymous: boolean;
  admin: boolean;
  recordCount: number;
};

export function MyFootprints() {
  const [tab, setTab] = useState<"visits" | "brands">("visits");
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
    if (window.location.hash === "#brands") setTab("brands");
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
          visit_count: 0,
          shop_count: 0,
          prefecture_count: 0,
          brand_count: 0,
          prefectures: [],
          recorded_brands: [],
          userId: null,
          anonymous: true,
          admin: false,
          recordCount: 0,
        });
        return;
      }
      if (!db) throw new Error("酒帳を取得できませんでした");
      const [result, recordCountResult] = await Promise.all([
        db
          .rpc("my_footprint_posts", { p_offset: 0, p_limit: 1 })
          .abortSignal(controller.signal),
        db
          .rpc(
            "search_public_shop_posts",
            {
              ...publicLedgerQuery(false),
              p_has_footprint: true,
              p_has_brands: true,
            },
            { count: "exact" },
          )
          .select("id")
          .eq("user_id", user.id)
          .limit(1)
          .abortSignal(controller.signal),
      ]);
      if (controller.signal.aborted) return;
      if (result.error) throw result.error;
      if (recordCountResult.error) throw recordCountResult.error;
      const summary = result.data as ShopVisitPage;
      setData({
        ...summary,
        userId: user.id,
        anonymous: Boolean(user.is_anonymous),
        admin,
        recordCount: recordCountResult.count ?? 0,
      });
    })()
      .catch(() => {
        if (!controller.signal.aborted) setError("酒帳を取得できませんでした");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [retry]);

  const userId = data?.userId;
  const excludeAdminMessages = Boolean(data?.admin && excludeAdmin);
  const historyFiltered = hasFootprint || hasBrands || excludeAdminMessages;
  useEffect(() => {
    if (userId === undefined) return;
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
      const result = await db
        .rpc(
          "search_public_shop_posts",
          {
            ...publicLedgerQuery(excludeAdminMessages),
            p_has_footprint: hasFootprint,
            p_has_brands: hasBrands,
          },
          { count: "exact" },
        )
        .select(`${shopPostFields},shops!inner(name,prefecture,city,is_active)`)
        .eq("user_id", userId)
        .order("commented_on", { ascending: sort === "oldest" })
        .order("created_at", { ascending: sort === "oldest" })
        .order("id", { ascending: sort === "oldest" })
        .range(offset, offset + ledgerPageSize - 1)
        .abortSignal(controller.signal);
      if (controller.signal.aborted) return;
      if (result.error) throw result.error;
      const items = (result.data ?? []) as unknown as ShopComment[];
      const count = result.count ?? offset + items.length;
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
    userId,
    page,
    sort,
    hasFootprint,
    hasBrands,
    excludeAdminMessages,
    retry,
  ]);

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
                <span>出会った銘柄</span>
              </div>
              <div>
                <div className="footprint-stat-value">
                  <NavigationIcon
                    name="ledger"
                    size={29}
                    className="footprint-stat-art"
                  />
                  <strong>
                    {data.recordCount.toLocaleString("ja-JP")}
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
            <button
              className="button ghost"
              aria-pressed={tab === "visits"}
              onClick={() => setTab("visits")}
            >
              記帳履歴
            </button>
            <button
              className="button ghost"
              aria-pressed={tab === "brands"}
              onClick={() => setTab("brands")}
            >
              記録した銘柄
            </button>
          </div>
          {tab === "brands" && <RecordedBrands brands={data.recorded_brands} />}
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
                    {historyFiltered
                      ? "条件に合う記帳がありません。"
                      : "まだ記帳履歴がありません。酒屋の詳細から記帳しましょう。"}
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
                  <LedgerPagination
                    page={page}
                    count={history.count}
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
      {loading && (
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
    </section>
  );
}
