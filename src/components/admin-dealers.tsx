"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import { NumberedPagination } from "./numbered-pagination";
import { supabase } from "@/lib/supabase/browser";
import suggestions from "@/lib/dealer-url-suggestions.json";
import {
  DealerAlert,
  DealerPageMode,
  type DealerChange,
} from "./dealer-page-monitor";

const previous: Record<string, string[]> = suggestions;
type Named = { id: string; name: string };
type Brewery = Named & { prefecture: string; brands: Named[] };
const kinds = {
  add: "取扱追加候補",
  unknown: "未登録・照合できず",
  review: "要確認",
  missing: "掲載が消えた店",
  excluded: "除外中",
};
type Kind = keyof typeof kinds;
type Item = {
  key: string;
  kind: Exclude<Kind, "excluded">;
  ignored: boolean;
  name: string;
  shop: string | null;
  shop_id: string | null;
  location: string;
  url: string;
};
type Source = {
  id: string;
  revision: string;
  brewery_id: string;
  brand_id: string | null;
  brewery: string;
  brand: string | null;
  urls: string[];
  match_urls: string[];
  alerts: number;
  changes: DealerChange[] | null;
  enabled: boolean;
  last_success: string | null;
  last_error: string | null;
  next_check: string;
  pending: number;
  ready: boolean;
  completed: number;
  items: Item[] | null;
};

async function rpc<T>(name: string, args: object = {}) {
  const db = await supabase();
  if (!db) throw new Error("データベースに接続できません。");
  const { data, error } = await db.rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}
const date = (value: string) =>
  new Date(value).toLocaleString("ja-JP", {
    timeZone: "Asia/Tokyo",
    dateStyle: "short",
    timeStyle: "short",
  });
const load = (id?: string) =>
  rpc<Source[]>("admin_dealer_sources", { p_id: id ?? null });

const pageSize = 50;
const shortDate = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  month: "numeric",
  day: "numeric",
});
const directoryFilters = {
  すべて: () => true,
  更新あり: (s: Source) => s.alerts > 0,
  要確認: (s: Source) => !!s.last_error,
  候補あり: (s: Source) => s.pending > 0,
  停止中: (s: Source) => !s.enabled,
};
type DirectoryView = {
  query: string;
  filter: keyof typeof directoryFilters;
  page: number;
};
export function AdminDealers() {
  const [view, setView] = useState<DirectoryView>({
    query: "",
    filter: "すべて",
    page: 1,
  });
  const [sources, setSources] = useState<Source[]>([]);
  const [catalog, setCatalog] = useState<Brewery[]>([]);
  const [id, setId] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const current = sources.find((s) => s.id === id);
  useEffect(() => {
    let active = true;
    load()
      .then((data) => {
        if (active) setSources(data);
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, []);
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "処理に失敗しました。");
    } finally {
      setBusy(false);
    }
  }
  async function open(next: string) {
    setSources(await load(next || undefined));
    setId(next);
    setEditing(false);
  }
  function edit(source?: Source) {
    void run(async () => {
      if (!source && !catalog.length)
        setCatalog(await rpc<Brewery[]>("admin_dealer_catalog"));
      setId(source?.id ?? "");
      setEditing(true);
    });
  }
  function update(action: string, keys?: string[]) {
    if (!current) return;
    void run(async () => {
      const count = await rpc<number>("admin_update_dealer_source", {
        p_id: id,
        p_revision: current.revision,
        p_action: action,
        p_keys: keys ?? [],
      });
      await open(id);
      if (action === "approve") setMessage(count + "件の取扱を追加しました。");
      if (action === "run") setMessage("次の巡回に追加しました。");
    });
  }
  return (
    <section className="dealers" aria-busy={busy}>
      <div className="dealer-tools dealer-toolbar">
        <strong>巡回先 {sources.length}件</strong>
        <button
          className="button ghost small"
          disabled={busy || editing}
          onClick={() => void run(() => open(id))}
        >
          更新
        </button>
        <button
          className="button small"
          disabled={busy || editing}
          onClick={() => edit()}
        >
          巡回先を登録
        </button>
      </div>
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      <span role="status">{busy ? "読み込み中…" : message}</span>
      {editing ? (
        <DealerForm
          source={current}
          catalog={catalog}
          busy={busy}
          cancel={() => {
            setEditing(false);
            setError("");
          }}
          save={(brewery, brand, urls, matchUrls) =>
            void run(async () => {
              const result = await rpc<string>("admin_save_dealer_source", {
                p_id: current?.id ?? null,
                p_revision: current?.revision ?? null,
                p_brewery: brewery,
                p_brand: brand || null,
                p_urls: urls,
                p_match_urls: matchUrls,
              });
              await open(result);
              setMessage("巡回先を保存しました。");
            })
          }
        />
      ) : current ? (
        <>
          <div className="dealer-tools">
            <button
              className="button ghost small"
              disabled={busy}
              onClick={() => {
                setId("");
                setMessage("");
                setError("");
              }}
            >
              一覧へ
            </button>
            <h2>
              {current.brewery}　{current.brand ?? "銘柄指定なし"}
            </h2>
            <button
              className="button ghost small"
              disabled={busy}
              onClick={() => edit(current)}
            >
              URL・照合設定
            </button>
            {current.enabled && (
              <button
                className="button ghost small"
                disabled={busy}
                onClick={() => update("pause")}
              >
                停止
              </button>
            )}
            <button
              className="button ghost small"
              disabled={busy || current.completed > 0}
              onClick={() => update("run")}
            >
              {current.enabled ? "再チェックを予約" : "巡回を再開"}
            </button>
          </div>
          <div className="muted">
            前回の確認　
            {current.last_success ? date(current.last_success) : "未確認"}　
            {statusText(current)}
          </div>
          {current.last_error && (
            <p role="alert" className="notice">
              {current.last_error}（前回の結果を保持）
            </p>
          )}
          <details>
            <summary>登録URL（{current.urls.length}件）</summary>
            {current.urls.map((url) => (
              <div key={url}>
                {current.match_urls.includes(url)
                  ? "店舗照合あり"
                  : "更新監視のみ"}
                　
                <a href={url} rel="noreferrer" target="_blank">
                  {url}
                </a>
              </div>
            ))}
          </details>
          {current.changes?.map((change) => (
            <DealerAlert
              key={change.url}
              change={change}
              scope={[current.brewery, current.brand].filter(Boolean).join(" ")}
              date={date(change.at)}
              busy={busy}
              ack={() => update("ack", [change.url])}
            />
          ))}
          {current.match_urls.length > 0 ? (
            <Review
              key={current.revision}
              source={current}
              busy={busy}
              update={update}
            />
          ) : (
            !current.alerts && (
              <p className="muted">未確認の更新はありません。</p>
            )
          )}
        </>
      ) : (
        <DealerDirectory
          sources={sources}
          busy={busy}
          view={view}
          setView={setView}
          onOpen={(next) => void run(() => open(next))}
        />
      )}
    </section>
  );
}
function DealerDirectory({
  sources,
  busy,
  view,
  setView,
  onOpen,
}: {
  sources: Source[];
  busy: boolean;
  view: DirectoryView;
  setView: (value: DirectoryView) => void;
  onOpen: (id: string) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const normalize = (text: string) =>
    text.normalize("NFKC").toLowerCase().replace(/\s/g, "");
  const query = normalize(view.query);
  const found = sources.filter(
    (s) =>
      !query || normalize(s.brewery + " " + (s.brand ?? "")).includes(query),
  );
  const filtered = found.filter(directoryFilters[view.filter]);
  const page = Math.min(
    view.page,
    Math.max(1, Math.ceil(filtered.length / pageSize)),
  );
  const start = (page - 1) * pageSize;
  const visible = filtered.slice(start, start + pageSize);

  return (
    <div className="dealer-directory" ref={list}>
      <div className="dealer-search">
        <input
          type="search"
          placeholder="酒蔵・銘柄を検索"
          aria-label="酒蔵・銘柄を検索"
          value={view.query}
          onChange={(e) => setView({ ...view, query: e.target.value, page: 1 })}
        />
        <select
          aria-label="巡回先の絞り込み"
          value={view.filter}
          onChange={(e) =>
            setView({
              ...view,
              filter: e.target.value as DirectoryView["filter"],
              page: 1,
            })
          }
        >
          {Object.entries(directoryFilters).map(([label, include]) => (
            <option key={label} value={label}>
              {label}（{found.filter(include).length}）
            </option>
          ))}
        </select>
        <span className="muted" aria-live="polite">
          {filtered.length
            ? start + 1 + "〜" + (start + visible.length) + " / "
            : ""}
          {filtered.length}件
        </span>
      </div>
      {visible.length > 0 ? (
        <>
          <div className="dealer-columns dealer-head" aria-hidden="true">
            <span>酒蔵</span>
            <span>銘柄</span>
            <span>URL数</span>
            <span>店舗照合</span>
            <span>巡回状況</span>
          </div>
          {visible.map((s) => (
            <button
              type="button"
              className="dealer-columns dealer-source"
              key={s.id}
              disabled={busy}
              onClick={() => onOpen(s.id)}
            >
              <span className="dealer-brewery">{s.brewery}</span>
              <span className="dealer-brand">{s.brand ?? "酒蔵共通"}</span>
              <span className="dealer-mode">
                <span className="dealer-count">
                  {s.urls.length}
                  <span className="sr-only">URL</span>
                </span>
                <span className="dealer-match">
                  {s.match_urls.length
                    ? "照合 " + s.match_urls.length + "件"
                    : "監視のみ"}
                </span>
              </span>
              <span className="dealer-state" title={statusText(s)}>
                {s.alerts > 0 && (
                  <strong className="dealer-alert">更新 {s.alerts}件</strong>
                )}
                {s.last_error && (
                  <strong className="dealer-alert">要確認</strong>
                )}
                {s.pending > 0 && <span>候補 {s.pending}件</span>}
                {!s.enabled ? (
                  <span>停止中</span>
                ) : (
                  !s.alerts &&
                  !s.last_error &&
                  !s.pending && (
                    <span>
                      {s.completed || Date.parse(s.next_check) <= Date.now()
                        ? statusText(s)
                        : "次回 " + shortDate.format(new Date(s.next_check))}
                    </span>
                  )
                )}
              </span>
              <ChevronRight size={15} aria-hidden="true" />
            </button>
          ))}
        </>
      ) : (
        !busy && (
          <p className="muted">
            {sources.length
              ? "該当する巡回先はありません。"
              : "巡回先が登録されていません。"}
          </p>
        )
      )}
      <NumberedPagination
        page={page}
        pageSize={pageSize}
        count={filtered.length}
        label="巡回先"
        onChange={(next) => {
          setView({ ...view, page: next });
          list.current?.scrollIntoView({ block: "start" });
        }}
      />
    </div>
  );
}

function statusText(s: Source) {
  if (!s.enabled) return "停止中";
  if (s.completed) return "巡回中 " + s.completed + " / " + s.urls.length;
  return Date.parse(s.next_check) <= Date.now()
    ? "巡回待ち"
    : "次回 " + date(s.next_check) + " 以降";
}

function DealerForm({
  source,
  catalog,
  busy,
  save,
  cancel,
}: {
  source?: Source;
  catalog: Brewery[];
  busy: boolean;
  save: (
    brewery: string,
    brand: string,
    urls: string[],
    matchUrls: string[],
  ) => void;
  cancel: () => void;
}) {
  const [query, setQuery] = useState("");
  const [brewery, setBrewery] = useState(source?.brewery_id ?? "");
  const [brand, setBrand] = useState(source?.brand_id ?? "");
  const [text, setText] = useState(source?.urls.join("\n") ?? "");
  const [matchUrls, setMatchUrls] = useState<string[]>(
    source?.match_urls ?? [],
  );
  const selected = catalog.find((b) => b.id === brewery);
  const filter = query.trim();
  const candidates = catalog.filter(
    (b) =>
      b.name.includes(filter) || b.brands.some((x) => x.name.includes(filter)),
  );
  const urls = [
    ...new Set(
      text
        .split(/\r?\n/)
        .map((u) => u.trim())
        .filter(Boolean)
        .map((u) => {
          try {
            const link = new URL(u);
            link.hash = "";
            return link.href;
          } catch {
            return u;
          }
        }),
    ),
  ];
  const prior = previous[brand]?.filter((u) => !urls.includes(u)) ?? [];
  function changeBrand(next: string) {
    setMatchUrls([]);
    if (previous[brand]) {
      setText(urls.filter((u) => !previous[brand].includes(u)).join("\n"));
    }
    setBrand(next);
  }
  return (
    <form
      className="form-stack"
      onSubmit={(e) => {
        e.preventDefault();
        save(
          brewery,
          brand,
          urls,
          urls.filter((u) => matchUrls.includes(u)),
        );
      }}
    >
      {source ? (
        <h2>
          {source.brewery}　{source.brand ?? "銘柄指定なし"}
        </h2>
      ) : (
        <>
          <label>
            酒蔵・銘柄を検索
            <input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setBrewery("");
                changeBrand("");
              }}
            />
          </label>
          <div className="dealer-tools">
            <label>
              酒蔵
              <select
                required
                value={brewery}
                onChange={(e) => {
                  setBrewery(e.target.value);
                  changeBrand("");
                }}
              >
                <option value="">酒蔵を選択</option>
                {candidates.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}（{b.prefecture}）
                    {b.brands.some((x) => previous[x.id])
                      ? "・URL候補あり"
                      : ""}
                  </option>
                ))}
              </select>
            </label>
            <label>
              銘柄
              <select
                disabled={!selected}
                value={brand}
                onChange={(e) => changeBrand(e.target.value)}
              >
                <option value="">指定なし（確認のみ）</option>
                {selected?.brands.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                    {previous[b.id] ? "・URL候補あり" : ""}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </>
      )}
      <label>
        公式取扱店一覧のURL（HTTPS・1行に1件）
        <textarea
          required
          rows={6}
          placeholder="https://example.jp/shops/kanto/"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <div className="dealer-tools">
        {prior.length > 0 && (
          <button
            type="button"
            className="button ghost small"
            onClick={() => setText([...urls, ...prior].join("\n"))}
          >
            前回調査のURLを追加（{prior.length}件）
          </button>
        )}
        <span className="muted">
          地域別や2ページ目以降も個別に指定してください。
        </span>
      </div>
      {urls.length > 60 ? (
        <p role="alert">60ページ以内にしてください。</p>
      ) : (
        urls.length > 0 && (
          <>
            <p>
              初期設定は更新監視のみです。店舗照合を使う場合はプレビューで抽出結果をご確認ください。
            </p>
            {urls.map((url) => (
              <DealerPageMode
                key={brewery + brand + url}
                url={url}
                brand={
                  source?.brand ??
                  selected?.brands.find((b) => b.id === brand)?.name
                }
                match={matchUrls.includes(url)}
                onChange={(enabled) =>
                  setMatchUrls((old) =>
                    enabled ? [...old, url] : old.filter((u) => u !== url),
                  )
                }
              />
            ))}
          </>
        )
      )}
      <div className="dealer-tools">
        <button
          disabled={busy || !brewery || !urls.length || urls.length > 60}
          className="button"
        >
          保存（{urls.length}ページ）
        </button>
        <button
          type="button"
          disabled={busy}
          className="button ghost"
          onClick={cancel}
        >
          キャンセル
        </button>
      </div>
    </form>
  );
}

function Review({
  source,
  busy,
  update,
}: {
  source: Source;
  busy: boolean;
  update: (action: string, keys: string[]) => void;
}) {
  const groups = Object.keys(kinds) as Kind[];
  const items = source.items ?? [];
  const byKind = (k: Kind) =>
    items.filter((i) => (i.ignored ? k === "excluded" : i.kind === k));
  const [kind, setKind] = useState<Kind>(
    () => groups.find((k) => byKind(k).length) ?? "add",
  );
  const [checked, setChecked] = useState<string[]>([]);
  const rows = byKind(kind);
  if (!items.length) return <p className="muted">確認する候補はありません。</p>;
  return (
    <>
      <div className="dealer-tools">
        {groups.map((k) => (
          <button
            key={k}
            className="button small ghost"
            aria-pressed={kind === k}
            onClick={() => {
              setKind(k);
              setChecked([]);
            }}
          >
            {kinds[k]} {byKind(k).length}
          </button>
        ))}
      </div>
      <p className="muted">
        {
          {
            add: "公式ページで銘柄と店舗をご確認ください。選択した取扱だけを追加します。",
            unknown: "店名や所在地が一致しない店舗です。表記違いも含みます。",
            review: "銘柄の指定がない店舗や、過去に取扱を解除した店舗です。",
            missing:
              "全ページから掲載が消えた店舗です。登録済みの取扱は維持します。",
            excluded: "この巡回先で今後の候補から除外した店舗です。",
          }[kind]
        }
      </p>
      {rows.length > 0 && (
        <div className="dealer-tools">
          <label>
            <input
              type="checkbox"
              checked={checked.length === rows.length}
              onChange={(e) =>
                setChecked(e.target.checked ? rows.map((i) => i.key) : [])
              }
            />{" "}
            すべて選択
          </label>
          {kind === "add" && (
            <button
              className="button small"
              disabled={busy || !checked.length || !source.ready}
              onClick={() => update("approve", checked)}
            >
              取扱を追加（{checked.length}件）
            </button>
          )}
          <button
            className="button small ghost"
            disabled={busy || !checked.length}
            onClick={() =>
              update(kind === "excluded" ? "restore" : "exclude", checked)
            }
          >
            {kind === "excluded" ? "除外を解除" : "今後除外"}
          </button>
        </div>
      )}
      {rows.map((r) => (
        <div className="dealer-row" key={r.key}>
          <label>
            <input
              type="checkbox"
              disabled={busy}
              checked={checked.includes(r.key)}
              onChange={(e) =>
                setChecked(
                  e.target.checked
                    ? [...checked, r.key]
                    : checked.filter((k) => k !== r.key),
                )
              }
            />
            <span>
              {r.name}
              {r.shop && r.name !== r.shop ? " → " + r.shop : ""}
              <small>{r.location}</small>
            </span>
          </label>
          <a href={r.url} rel="noreferrer" target="_blank">
            公式ページ
          </a>
        </div>
      ))}
    </>
  );
}
