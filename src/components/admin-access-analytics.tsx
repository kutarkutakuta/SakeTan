"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase/browser";
import { pageRoutes } from "@/lib/footprints";
import { AdminLedgerRanking } from "./admin-ledger-ranking";

type Period = 7 | 30;
type DailyViews = {
  date: string;
  shop_views: number;
  brand_views: number;
  other_views?: Record<string, number>;
};
type RankedEntity = {
  id: string;
  name: string;
  subtitle: string | null;
  views: number;
};
type Analytics = {
  daily: DailyViews[];
  pages_since?: string | null;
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
          <DailyViewsSection
            daily={report.data.daily}
            since={report.data.pages_since}
          />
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
      <AdminLedgerRanking />
    </div>
  );
}

const pageLabels = [
  ["shop", "酒屋詳細"],
  ["brand", "銘柄詳細"],
  ["brewery", "酒蔵詳細"],
  ...Object.entries(pageRoutes).map(([key, [, label]]) => [key, label]),
];

function pageViews(day: DailyViews, key: string) {
  if (key === "shop") return day.shop_views;
  if (key === "brand") return day.brand_views;
  return day.other_views?.[key] ?? 0;
}

function PageViewBreakdown({
  pages,
  start,
  total,
  since,
}: {
  pages: { key: string; label: string; views: number }[];
  start: string;
  total: number;
  since?: string | null;
}) {
  const max = Math.max(1, pages[0].views);
  return (
    <section
      className="card admin-analytics-card"
      aria-labelledby="analytics-pages-title"
    >
      <header className="admin-analytics-toolbar">
        <h2 id="analytics-pages-title">ページ種類別の閲覧数</h2>
        <span>合計 {formatCount.format(total)}回</span>
      </header>
      <dl className="admin-analytics-pages">
        {pages.map(({ key, label, views }) => (
          <div key={key}>
            <dt>{label}</dt>
            <dd>
              <span className="admin-analytics-track" aria-hidden="true">
                <span style={{ width: `${(views / max) * 100}%` }} />
              </span>
              <strong>{formatCount.format(views)}回</strong>
              <span className="muted">
                {total ? ((views / total) * 100).toFixed(1) : "0.0"}%
              </span>
            </dd>
          </div>
        ))}
      </dl>
      <p className="muted admin-analytics-note">
        同じブラウザーで同じページを1時間以内に再表示した場合は1回と数えます。
        {since &&
          since >= start &&
          `酒屋・銘柄詳細以外は${shortDate(since)}からの集計です。`}
      </p>
    </section>
  );
}

function DailyViewsSection({
  daily,
  since,
}: {
  daily: DailyViews[];
  since?: string | null;
}) {
  const expanded = daily.some((day) => day.other_views !== undefined);
  const pages = pageLabels
    .map(([key, label]) => ({
      key,
      label,
      views: daily.reduce((sum, day) => sum + pageViews(day, key), 0),
    }))
    .sort((a, b) => b.views - a.views);
  const featuredPages = pages
    .filter(({ key, views }) => key !== "shop" && key !== "brand" && views > 0)
    .slice(0, 3);
  const days = daily.map((day) => {
    const other = Object.values(day.other_views ?? {}).reduce(
      (sum, n) => sum + n,
      0,
    );
    const featured = featuredPages.reduce(
      (sum, page) => sum + pageViews(day, page.key),
      0,
    );
    return {
      ...day,
      other: other - featured,
      total: day.shop_views + day.brand_views + other,
    };
  });
  const maxViews = Math.max(...days.map((day) => day.total));
  const scale = Math.max(2, Math.ceil(maxViews / 2) * 2);
  const otherTotal = days.reduce((total, day) => total + day.other, 0);
  const total = days.reduce((sum, day) => sum + day.total, 0);
  const series = [
    { key: "shop", label: "酒屋詳細", color: "shop" },
    { key: "brand", label: "銘柄詳細", color: "brand" },
    ...featuredPages.map(({ key, label }, index) => ({
      key,
      label,
      color: `featured-${index + 1}`,
    })),
  ].map((entry) => ({
    ...entry,
    count: (day: (typeof days)[number]) => pageViews(day, entry.key),
  }));
  if (otherTotal > 0)
    series.push({
      key: "other",
      label: "その他",
      color: "other",
      count: (day) => day.other,
    });
  return (
    <>
      <section
        className="card admin-analytics-card"
        aria-labelledby="analytics-daily-title"
      >
        <header className="admin-analytics-toolbar">
          <h2 id="analytics-daily-title">閲覧数の推移</h2>
          <span>
            {shortDate(daily[0].date)}〜
            {shortDate(daily[daily.length - 1].date)}
            （日本時間）
          </span>
        </header>
        <dl className="admin-analytics-totals">
          <div>
            <dt>合計</dt>
            <dd>{formatCount.format(total)}</dd>
          </div>
          {series.map(({ key, label, color, count }) => (
            <div key={key}>
              <dt className={`analytics-series-${color}`}>{label}</dt>
              <dd>
                {formatCount.format(
                  days.reduce((sum, day) => sum + count(day), 0),
                )}
              </dd>
            </div>
          ))}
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
            {days.map((day) => (
              <div
                className="admin-analytics-bar"
                key={day.date}
                title={[
                  `${shortDate(day.date)} 合計 ${formatCount.format(day.total)}`,
                  ...series.map(
                    ({ label, count }) =>
                      `${label} ${formatCount.format(count(day))}`,
                  ),
                ].join("・")}
              >
                {series.map(({ key, color, count }) => (
                  <span
                    key={key}
                    className={`analytics-series-${color}`}
                    style={{ height: `${(count(day) / scale) * 100}%` }}
                  />
                ))}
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
                {series.map(({ key, label }) => (
                  <th key={key} scope="col">
                    {label}
                  </th>
                ))}
                <th scope="col">合計</th>
              </tr>
            </thead>
            <tbody>
              {days.map((day) => (
                <tr key={day.date}>
                  <th scope="row">
                    <time dateTime={day.date}>{shortDate(day.date)}</time>
                  </th>
                  {series.map(({ key, count }) => (
                    <td key={key}>{formatCount.format(count(day))}</td>
                  ))}
                  <td>{formatCount.format(day.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      </section>
      {expanded && (
        <PageViewBreakdown
          pages={pages}
          start={daily[0].date}
          total={total}
          since={since}
        />
      )}
    </>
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
