"use client";

import { useEffect, useState } from "react";
import { SakeLedgerIcon } from "@/components/sake-ledger-icon";
import { JapanMapIcon } from "@/components/japan-map-icon";
import { LoginOptions } from "./login-options";
import { BrandBottleArt } from "./brand-card-art";
import { PlaceCardArt } from "./place-card-art";
import { RecordedBrands } from "./recorded-brands";
import { ShopComments } from "./shop-comments";
import { ToastOnMount } from "./toast-provider";
import { currentUser, supabase } from "@/lib/supabase/browser";
import { shopPostFields, type ShopVisitPage } from "@/lib/shop-visits";
import type { ShopComment } from "@/lib/types";

const pageSize = 10;
type PersonalLedgerPage = Omit<ShopVisitPage, "visits"> & {
  visits: ShopComment[];
  nextOffset: number;
  userId: string;
};

export function MyFootprints() {
  const [tab, setTab] = useState<"visits" | "brands">("visits");
  const [data, setData] = useState<PersonalLedgerPage | null>(null);
  const [login, setLogin] = useState(false);
  const [error, setError] = useState("");
  const [offset, setOffset] = useState(0);
  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void (async () => {
      const [db, user] = await Promise.all([supabase(), currentUser()]);
      if (controller.signal.aborted) return;
      if (!db || !user || user.is_anonymous) {
        setLogin(true);
        setData(null);
        return;
      }
      const result = await db
        .rpc("my_footprint_posts", { p_offset: offset, p_limit: pageSize })
        .abortSignal(controller.signal);
      if (controller.signal.aborted) return;
      if (result.error) throw result.error;
      const page = result.data as ShopVisitPage;
      const ids = page.visits.map((visit) => visit.id);
      const posts = ids.length
        ? await db
            .from("shop_comments")
            .select(
              `${shopPostFields},shops!inner(name,prefecture,city,is_active)`,
            )
            .in("id", ids)
            .eq("user_id", user.id)
            .eq("is_visited", true)
            .eq("is_deleted", false)
            .abortSignal(controller.signal)
        : null;
      if (controller.signal.aborted) return;
      if (posts?.error) throw posts.error;
      const postsById = new Map(
        ((posts?.data ?? []) as unknown as ShopComment[]).map((post) => [
          post.id,
          post,
        ]),
      );
      setData((previous) => ({
        ...page,
        userId: user.id,
        nextOffset: offset + ids.length,
        visits: [
          ...(offset && previous
            ? previous.visits.filter((post) => !postsById.has(post.id))
            : []),
          ...ids.flatMap((id) => {
            const post = postsById.get(id);
            return post ? [post] : [];
          }),
        ],
      }));
    })()
      .catch(() => {
        if (!controller.signal.aborted) setError("酒帳を取得できませんでした");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [offset, retry]);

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
      {login ? (
        <section className="card form-stack">
          <SakeLedgerIcon size={30} />
          <p>ログインすると訪れた酒屋や買ったお酒を酒帳に記録できます。</p>
          <LoginOptions next="/account#footprints" />
        </section>
      ) : (
        <>
          {data && (
            <>
              <section
                className="card footprint-summary"
                aria-label="訪問記録の集計"
              >
                <div className="footprint-stats">
                  <div>
                    <PlaceCardArt type="shop" className="footprint-stat-art" />
                    <strong>
                      {data.shop_count}
                      <small> 軒</small>
                    </strong>
                    <span>訪問した酒屋</span>
                  </div>
                  <div>
                    <JapanMapIcon size={28} />
                    <strong>
                      {data.prefecture_count}
                      <small> / 47</small>
                    </strong>
                    <span>制覇都道府県</span>
                  </div>
                  <div>
                    <BrandBottleArt className="footprint-stat-art" />
                    <strong>
                      {data.brand_count}
                      <small> 銘柄</small>
                    </strong>
                    <span>出会った銘柄</span>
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
                    <span>
                      {Math.round((data.prefecture_count / 47) * 100)}%
                    </span>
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
                  訪問履歴
                </button>
                <button
                  className="button ghost"
                  aria-pressed={tab === "brands"}
                  onClick={() => setTab("brands")}
                >
                  記録した銘柄
                </button>
              </div>
              {tab === "brands" && (
                <RecordedBrands brands={data.recorded_brands} />
              )}
              {tab === "visits" && (
                <>
                  {data.visits.length === 0 && (
                    <div className="card empty">
                      <p>
                        まだ記帳がありません。酒屋の詳細から足跡を残しましょう。
                      </p>
                      <a href="/" className="button ghost">
                        酒屋を探す
                      </a>
                    </div>
                  )}
                  {data.visits.length > 0 && (
                    <ShopComments
                      comments={data.visits}
                      userId={data.userId}
                      showBrandIcons
                      personalLedger
                      onChanged={() => {
                        setOffset(0);
                        setRetry((value) => value + 1);
                      }}
                    />
                  )}
                  {data.nextOffset < data.visit_count && (
                    <button
                      type="button"
                      className="button ghost full"
                      disabled={loading || Boolean(error)}
                      onClick={() => setOffset(data.nextOffset)}
                    >
                      もっと表示
                    </button>
                  )}
                </>
              )}
            </>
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
        </>
      )}
    </section>
  );
}
