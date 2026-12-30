"use client";

import { useState } from "react";

type Preview = {
  count: number;
  sample: { name: string; location: string }[];
  format: "HTML" | "PDF";
};

export function DealerPageMode({
  url,
  brand,
  match,
  onChange,
}: {
  url: string;
  brand?: string;
  match: boolean;
  onChange: (enabled: boolean) => void;
}) {
  const [result, setResult] = useState<Preview>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function preview() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/dealer-preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, brand }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setResult(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "取得に失敗しました。");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="dealer-page">
      <div className="dealer-tools">
        <span className="dealer-url">{url}</span>
        <button
          type="button"
          className="button small ghost"
          disabled={busy}
          onClick={preview}
        >
          {busy ? "取得中…" : "プレビュー"}
        </button>
        <label>
          <input
            type="checkbox"
            checked={match}
            disabled={
              !match &&
              (!result?.count || result.count > 3000 || !!error || busy)
            }
            onChange={(e) => onChange(e.target.checked)}
          />{" "}
          店舗照合
        </label>
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : (
        result && (
          <div aria-live="polite">
            {result.count === 0 ? (
              <p>
                {result.format === "PDF"
                  ? "PDFの更新監視のみ対応しています。"
                  : "店名と住所を抽出できませんでした。更新監視は可能です。"}
              </p>
            ) : (
              <>
                <strong>抽出 {result.count}件</strong>{" "}
                {result.count > 3000
                  ? "照合上限を超えています。"
                  : result.count > result.sample.length
                    ? "（先頭8件）"
                    : ""}
                <ul>
                  {result.sample.map((r, i) => (
                    <li key={i}>
                      {r.name}　{r.location}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )
      )}
    </div>
  );
}

export type DealerChange = {
  url: string;
  at: string;
  before: string;
  after: string;
};
function difference(a: string, b: string) {
  const rest = new Map<string, number>();
  for (const line of b.split("\n")) rest.set(line, (rest.get(line) ?? 0) + 1);
  return a.split("\n").filter((line) => {
    const count = rest.get(line) ?? 0;
    if (count) rest.set(line, count - 1);
    return !!line && !count;
  });
}
export function DealerAlert({
  scope,
  change,
  date,
  busy,
  ack,
}: {
  scope: string;
  change: DealerChange;
  date: string;
  busy: boolean;
  ack: () => void;
}) {
  const [copied, setCopied] = useState("");
  const added = difference(change.after, change.before);
  const removed = difference(change.before, change.after);
  async function copy() {
    try {
      await navigator.clipboard.writeText(
        scope +
          " の公式取扱店一覧が更新されました。\n" +
          change.url +
          "\n既存の酒屋と照合し、取扱の登録漏れと要確認の店舗を教えてください。登録・削除はしないでください。",
      );
      setCopied("コピーしました");
    } catch {
      setCopied("コピーできませんでした");
    }
  }
  return (
    <div className="dealer-page">
      <div className="dealer-tools">
        <strong>更新あり　{date}</strong>
        <a
          className="dealer-url"
          href={change.url}
          target="_blank"
          rel="noreferrer"
        >
          {change.url}
        </a>
      </div>
      {added.length || removed.length ? (
        <details>
          <summary>
            本文・リンクの差分（追加 {added.length}行、削除 {removed.length}行）
          </summary>
          {[
            { lines: added, label: "追加" },
            { lines: removed, label: "削除" },
          ].map(
            ({ lines, label }) =>
              lines.length > 0 && (
                <div key={label}>
                  <b>{label}</b>
                  <ul>
                    {lines.slice(0, 30).map((line, i) => (
                      <li key={i}>{line.slice(0, 300)}</li>
                    ))}
                  </ul>
                </div>
              ),
          )}
          <small>先頭32,000文字を比較し、各30行まで表示します。</small>
        </details>
      ) : (
        <small>
          ファイルや掲載順などに変更があります。公式ページでご確認ください。
        </small>
      )}
      <div className="dealer-tools">
        <button className="button ghost small" onClick={copy}>
          照合依頼文をコピー
        </button>
        <button className="button small" disabled={busy} onClick={ack}>
          確認済みにする
        </button>
        <small role="status">{copied}</small>
      </div>
    </div>
  );
}
