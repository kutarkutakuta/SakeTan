"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase/browser";

type Period = 7 | 30;
type DailyViews = { date: string; shop_views: number; brand_views: number };
type RankedEntity = {
  id: string;
  name: string;
  subtitle: string | null;
  views: number;
};
type Analytics = {
  daily: DailyViews[];
  shops: RankedEntity[];
  brands: RankedEntity[];
};
type Report = { period: Period; data: Analytics | null };

const periods = [7, 30] as const;
const formatCount = new Intl.NumberFormat("ja-JP");

function shortDate(date: string) {
  const [, month, day] = date.split("-");
  return `${Number(month)}/${Number(day)}`;
}

export function AdminAccessAnalytics() {
  const [period, setPeriod] = useState<Period>(7);
  const [report, setReport] = useState<Report>();

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      const db = await supabase();
      if (controller.signal.aborted) return;
      if (!db) throw new Error();
      const { data, error } = await db
        .rpc("admin_access_analytics", { p_days: period })
        .abortSignal(controller.signal);
      if (error || !data) throw new Error();
      if (!controller.signal.aborted)
        setReport({ period, data: data as Analytics });
    })().catch(() => {
      if (!controller.signal.aborted) setReport({ period, data: null });
    });
    return () => controller.abort();
  }, [period]);

  return (
    <div className="admin-analytics-content">
      <div className="admin-analytics-toolbar">
        <Link className="inline-link" href="/admin">
          管理設定に戻る
        </Link>
        <div
          role="group"
          aria-label="集計期間"
          className="admin-analytics-periods"
        >
          {periods.map((days) => (
            <button
              key={days}
              type="button"
              className="button small ghost"
              aria-pressed={days === period}
              onClick={() => {
                if (days === period) return;
                setReport(undefined);
                setPeriod(days);
              }}
            >
              直近{days}日
            </button>
          ))}
        </div>
      </div>
      {report?.period !== period ? (
        <p role="status">閲覧数を読み込んでいます…</p>
      ) : report.data ? (
        <>
          <DailyViewsSection daily={report.data.daily} />
          <div className="admin-analytics-rankings">
            <PopularEntities
              title="よく見られた酒屋"
              directory="shops"
              items={report.data.shops}
            />
            <PopularEntities
              title="よく見られた銘柄"
              directory="brands"
              items={report.data.brands}
            />
          </div>
        </>
      ) : (
        <p role="alert" className="notice">
          閲覧数を読み込めませんでした。
        </p>
      )}
    </div>
  );
}

function DailyViewsSection({ daily }: { daily: DailyViews[] }) {
  const maxViews = Math.max(
    ...daily.map((day) => day.shop_views + day.brand_views),
  );
  const scale = Math.max(2, Math.ceil(maxViews / 2) * 2);
  const shopTotal = daily.reduce((total, day) => total + day.shop_views, 0);
  const brandTotal = daily.reduce((total, day) => total + day.brand_views, 0);
  return (
    <section
      className="card admin-analytics-card"
      aria-labelledby="analytics-daily-title"
    >
      <header className="admin-analytics-toolbar">
        <h2 id="analytics-daily-title">閲覧数の推移</h2>
        <span>
          {shortDate(daily[0].date)}〜{shortDate(daily[daily.length - 1].date)}
          （日本時間）
        </span>
      </header>
      <dl className="admin-analytics-totals">
        <div>
          <dt>合計</dt>
          <dd>{formatCount.format(shopTotal + brandTotal)}</dd>
        </div>
        <div>
          <dt className="analytics-series-shop">酒屋</dt>
          <dd>{formatCount.format(shopTotal)}</dd>
        </div>
        <div>
          <dt className="analytics-series-brand">銘柄</dt>
          <dd>{formatCount.format(brandTotal)}</dd>
        </div>
      </dl>
      <div className="admin-analytics-chart" aria-hidden="true">
        <div className="admin-analytics-axis">
          <span>{formatCount.format(scale)}</span>
          <span>{formatCount.format(scale / 2)}</span>
          <span>0</span>
        </div>
        <div
          className="admin-analytics-bars"
          style={{
            gridTemplateColumns: `repeat(${daily.length}, minmax(0, 1fr))`,
          }}
        >
          {daily.map((day) => (
            <div
              className="admin-analytics-bar"
              key={day.date}
              title={`${shortDate(day.date)} 酒屋 ${formatCount.format(day.shop_views)}・銘柄 ${formatCount.format(day.brand_views)}`}
            >
              <span
                className="analytics-series-brand"
                style={{ height: `${(day.brand_views / scale) * 100}%` }}
              />
              <span
                className="analytics-series-shop"
                style={{ height: `${(day.shop_views / scale) * 100}%` }}
              />
            </div>
          ))}
        </div>
        <div className="admin-analytics-dates">
          {[
            daily[0],
            daily[Math.floor(daily.length / 2)],
            daily[daily.length - 1],
          ].map((day) => (
            <span key={day.date}>{shortDate(day.date)}</span>
          ))}
        </div>
      </div>
      <details>
        <summary>日別の閲覧数</summary>
        <table className="admin-analytics-daily" aria-label="日別の閲覧数">
          <thead>
            <tr>
              <th scope="col">日付</th>
              <th scope="col">酒屋</th>
              <th scope="col">銘柄</th>
              <th scope="col">合計</th>
            </tr>
          </thead>
          <tbody>
            {daily.map((day) => (
              <tr key={day.date}>
                <th scope="row">
                  <time dateTime={day.date}>{shortDate(day.date)}</time>
                </th>
                <td>{formatCount.format(day.shop_views)}</td>
                <td>{formatCount.format(day.brand_views)}</td>
                <td>{formatCount.format(day.shop_views + day.brand_views)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}

function PopularEntities({
  title,
  directory,
  items,
}: {
  title: string;
  directory: "shops" | "brands";
  items: RankedEntity[];
}) {
  return (
    <section
      className="card admin-analytics-card"
      aria-labelledby={`analytics-${directory}-title`}
    >
      <h2 id={`analytics-${directory}-title`}>{title}</h2>
      {items.length ? (
        <ol className="admin-analytics-list">
          {items.map(({ id, name, subtitle, views }) => (
            <li key={id}>
              <div className="admin-analytics-entry">
                <div>
                  <Link href={`/${directory}/${id}`}>{name}</Link>
                  {subtitle && <small>{subtitle}</small>}
                </div>
                <span>{formatCount.format(views)}回</span>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p>期間内の閲覧はありません。</p>
      )}
    </section>
  );
}
