"use client";

import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { supabase } from "@/lib/supabase/browser";

const metrics = [
  ["shop_count", "行った酒屋"],
  ["prefecture_count", "制覇都道府県"],
  ["brand_count", "買った銘柄"],
  ["record_count", "記帳回数"],
  ["interest_count", "気になる"],
] as const;
const columns = [
  ["display_name", "ユーザー"],
  ...metrics,
  ["last_used", "最終利用日"],
] as const;
type Entry = Record<(typeof metrics)[number][0], number> & {
  display_name: string;
  last_used: string;
};
type Sort = { key: keyof Entry; desc: boolean };
const number = new Intl.NumberFormat("ja-JP");

export function AdminLedgerRanking() {
  const [sort, setSort] = useState<Sort>({ key: "record_count", desc: true });
  const [result, setResult] = useState<{ sort: Sort; rows: Entry[] | null }>();

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      const db = await supabase();
      if (controller.signal.aborted) return;
      if (!db) throw new Error();
      const { data, error } = await db
        .rpc("admin_ledger_ranking", { p_sort: sort.key, p_desc: sort.desc })
        .abortSignal(controller.signal);
      if (error || !data) throw new Error();
      if (!controller.signal.aborted)
        setResult({ sort, rows: data as Entry[] });
    })().catch(() => {
      if (!controller.signal.aborted) setResult({ sort, rows: null });
    });
    return () => controller.abort();
  }, [sort]);

  const loading = result?.sort !== sort;
  const rows = result?.rows;
  return (
    <section
      className="card admin-analytics-card admin-ledger-ranking"
      aria-labelledby="ledger-ranking-title"
    >
      <div className="admin-analytics-toolbar">
        <h2 id="ledger-ranking-title">酒帳の利用状況</h2>
        <span className="muted admin-analytics-note">
          累計・上位20人（管理者を除く）
        </span>
      </div>
      {loading && !rows ? (
        <p role="status">酒帳の利用状況を読み込んでいます…</p>
      ) : !rows ? (
        <div role="alert" className="admin-analytics-toolbar">
          酒帳の利用状況を読み込めませんでした。
          <button
            type="button"
            className="button small ghost"
            onClick={() => setSort({ ...sort })}
          >
            再読み込み
          </button>
        </div>
      ) : !rows.length ? (
        <p>酒帳の利用記録はありません。</p>
      ) : (
        <>
          <div className="admin-ledger-scroll" aria-busy={loading}>
            <table aria-labelledby="ledger-ranking-title">
              <thead>
                <tr>
                  {columns.map(([key, label]) => {
                    const active = sort.key === key;
                    const Icon = !active
                      ? ArrowUpDown
                      : sort.desc
                        ? ArrowDown
                        : ArrowUp;
                    return (
                      <th
                        key={key}
                        scope="col"
                        aria-sort={
                          active
                            ? sort.desc
                              ? "descending"
                              : "ascending"
                            : undefined
                        }
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setSort({
                              key,
                              desc: active
                                ? !sort.desc
                                : key !== "display_name",
                            })
                          }
                        >
                          {label}
                          <Icon size={14} aria-hidden="true" />
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr key={index}>
                    <th scope="row">
                      <span className="muted">{index + 1}</span>
                      {row.display_name}
                    </th>
                    {metrics.map(([key]) => (
                      <td key={key}>{number.format(row[key])}</td>
                    ))}
                    <td>
                      <time dateTime={row.last_used}>
                        {row.last_used.replaceAll("-", ".")}
                      </time>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted admin-analytics-note">
            「内緒」も集計に含みます。「気になる」は酒屋と銘柄の合計です。
            最終利用日は、記帳やチェックの記録に残っている最後の操作日です。
          </p>
        </>
      )}
    </section>
  );
}
