"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ChevronDown } from "lucide-react";
import { EditDetailClient } from "@/components/edit-detail-client";
import { RestoreButton } from "@/components/restore-button";
import { ShopEditDialog } from "@/components/shop-edit-dialog";
import { errorMessage, fetchJson, isAbortError } from "@/lib/client";
import type { EntityType, History } from "@/lib/types";
import { directoryPaths } from "@/lib/directory-index";
import { changedFields, labels } from "@/lib/utils";

const types: Record<string, string> = {
  shop: "酒屋",
  brand: "銘柄",
  brewery: "酒蔵",
};
const verbs: Record<string, string> = {
  create: "登録",
  update: "更新",
  deactivate: "無効化",
  restore: "復元",
};
const statusNames: Record<string, string> = {
  available: "取扱あり",
  unavailable: "現在は取扱なし",
  incorrect: "誤った取扱情報",
  removed: "取扱登録を削除",
  pending: "申請中",
  approved: "登録済み",
  rejected: "却下",
  merged: "既存銘柄へ統合",
};

type HistoryData = {
  histories: History[];
  count: number;
  page: number;
  admin: boolean;
  canRestoreKana: boolean;
  names: Record<string, string>;
  error?: string;
};

const historyDayKey = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Tokyo",
  dateStyle: "short",
});
const historyDate = new Intl.DateTimeFormat("ja-JP", {
  year: "numeric",
  month: "long",
  day: "numeric",
  timeZone: "Asia/Tokyo",
});
const historyTime = new Intl.DateTimeFormat("ja-JP", {
  timeStyle: "short",
  timeZone: "Asia/Tokyo",
});

const referenceTypes: Record<string, EntityType> = {
  shop_id: "shop",
  brand_id: "brand",
  brewery_id: "brewery",
  merged_into_brand_id: "brand",
};

function HistoryEntityLink({
  type,
  id,
  name,
  onNavigate,
}: {
  type: EntityType;
  id: unknown;
  name: string;
  onNavigate?: () => void;
}) {
  return typeof id === "string" && id ? (
    <Link
      href={directoryPaths[type] + "/" + encodeURIComponent(id)}
      prefetch={false}
      onNavigate={onNavigate}
    >
      {name}
    </Link>
  ) : (
    name
  );
}

function historyAction(history: History, fields: string[]) {
  if (
    history.entity_type === "shop_brand" &&
    (history.action === "create" || history.action === "update")
  ) {
    const status = history.after_data?.status;
    if (
      (history.action === "create" || fields.includes("status")) &&
      typeof status === "string" &&
      statusNames[status]
    )
      return statusNames[status];
    return "取扱情報を更新";
  }
  if (history.action === "update" && fields.length === 1)
    return labels[fields[0]] + "を変更";
  return verbs[history.action] ?? "更新";
}

export function HistoryLoader() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const shopId = searchParams.get("shop_id");
  const id = searchParams.get("id");
  const backShopId =
    shopId || (searchParams.get("type") === "shop" ? id : null);

  return (
    <main id="main" className="page">
      <a className="back" href={backShopId ? `/shops/${backShopId}` : "/"}>
        <ArrowLeft size={17} />
        戻る
      </a>
      <HistoryContent
        query={searchParams.toString()}
        onQueryChange={(next) => router.push(historyPath(next))}
      />
    </main>
  );
}

function historyPath(query: string) {
  return query ? `/history?${query}` : "/history";
}

export function HistoryContent({
  query,
  onQueryChange,
  dialog,
}: {
  query: string;
  onQueryChange: (query: string) => void;
  dialog?: {
    scope: { type: EntityType; id: string };
    loginReturnPath: string;
    onChanged: () => void;
    onNavigate: () => void;
  };
}) {
  const [result, setResult] = useState<{ query: string; data: HistoryData }>();
  const data = result?.query === query ? result.data : null;
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<{ type: EntityType; id: string }>();
  const editTrigger = useRef<HTMLButtonElement>(null);
  const request = useRef<AbortController | null>(null);
  const loginReturnPath = dialog?.loginReturnPath ?? historyPath(query);
  const closeEditor = () => {
    setEditing(undefined);
    editTrigger.current?.focus({ preventScroll: true });
  };

  const load = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setLoading(true);
    setError("");
    try {
      const response = await fetchJson<HistoryData>(
        `/api/history${query ? `?${query}` : ""}`,
        {
          cache: "no-store",
          signal,
        },
        "履歴を取得できませんでした",
      );
      if (!signal.aborted) setResult({ query, data: response });
    } catch (reason) {
      if (signal.aborted || isAbortError(reason)) return;
      setError(errorMessage(reason, "履歴を取得できませんでした"));
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    void load();
    return () => request.current?.abort();
  }, [load]);

  const actor =
    new URLSearchParams(query).get("actor") === "non_admin"
      ? "non_admin"
      : "all";
  const changeActor = (value: "non_admin" | "all") => {
    const next = new URLSearchParams(query);
    if (value === "non_admin") next.set("actor", value);
    else next.delete("actor");
    next.delete("page");
    onQueryChange(next.toString());
  };
  const paging = (page: number) => {
    const next = new URLSearchParams(query);
    next.set("page", String(page));
    return next.toString();
  };
  const refreshHistory = () => {
    dialog?.onChanged();
    return load();
  };
  const display = (value: unknown) =>
    value === null || value === undefined
      ? "未登録"
      : typeof value === "boolean"
        ? value
          ? "有効"
          : "無効"
        : (statusNames[String(value)] ??
          data?.names[String(value)] ??
          String(value));

  const days = new Map<string, History[]>();
  for (const history of data?.histories ?? []) {
    const day = historyDayKey.format(new Date(history.created_at));
    const entries = days.get(day) ?? [];
    entries.push(history);
    days.set(day, entries);
  }

  function displayChange(field: string, value: unknown) {
    const name = typeof value === "string" ? data?.names[value] : undefined;
    return name && referenceTypes[field] ? (
      <HistoryEntityLink
        type={referenceTypes[field]}
        id={value}
        name={name}
        onNavigate={dialog?.onNavigate}
      />
    ) : (
      display(value)
    );
  }

  return (
    <>
      <div
        className={
          dialog ? "history-dialog-controls" : "page-head history-page-head"
        }
      >
        {!dialog && <h1>更新履歴</h1>}
        <div className="history-head-actions">
          <label className="history-actor-filter">
            <span className="sr-only">表示するユーザー</span>
            <select
              value={actor}
              onChange={(event) =>
                changeActor(event.target.value as "non_admin" | "all")
              }
            >
              <option value="all">全ユーザー</option>
              <option value="non_admin">管理者を除く</option>
            </select>
          </label>
          {data && (
            <span className="history-count">
              {data.count.toLocaleString("ja-JP")}件
            </span>
          )}
        </div>
      </div>
      {loading && !data && !error && (
        <p className="muted">更新履歴を読み込んでいます…</p>
      )}
      {error && (
        <div className="card empty">
          <p className="notice">{error}</p>
          <button
            className="button small"
            type="button"
            disabled={loading}
            onClick={() => void load()}
          >
            再読み込み
          </button>
        </div>
      )}
      {data &&
        [...days].map(([day, entries]) => (
          <section
            className="history-day"
            key={day}
            aria-label={historyDate.format(new Date(entries[0].created_at))}
          >
            <h2>
              <time dateTime={day}>
                {historyDate.format(new Date(entries[0].created_at))}
              </time>
            </h2>
            <ul className="history-feed">
              {entries.map((history) => {
                const fields = changedFields(
                  history.before_data,
                  history.after_data,
                );
                const entityType = history.entity_type;
                const canRestoreKana =
                  (entityType === "brand" || entityType === "brewery") &&
                  fields.includes("name_kana") &&
                  data.canRestoreKana;
                const shopId =
                  history.after_data?.shop_id ?? history.before_data?.shop_id;
                const brandId =
                  history.after_data?.brand_id ?? history.before_data?.brand_id;
                return (
                  <li className="history-entry" key={history.id}>
                    <div className="history-title">
                      <span className="history-byline">
                        <time dateTime={history.created_at}>
                          {historyTime.format(new Date(history.created_at))}
                        </time>
                        <span aria-hidden="true"> · </span>
                        {history.users?.name ?? "ユーザー"}
                      </span>
                      <strong className="history-entities">
                        {entityType === "shop_brand" ? (
                          <>
                            <HistoryEntityLink
                              onNavigate={dialog?.onNavigate}
                              type="shop"
                              id={shopId}
                              name={data.names[String(shopId)] ?? "酒屋"}
                            />
                            <span aria-hidden="true"> / </span>
                            <HistoryEntityLink
                              onNavigate={dialog?.onNavigate}
                              type="brand"
                              id={brandId}
                              name={data.names[String(brandId)] ?? "銘柄"}
                            />
                          </>
                        ) : (
                          <HistoryEntityLink
                            onNavigate={dialog?.onNavigate}
                            type={entityType}
                            id={history.entity_id}
                            name={String(
                              history.after_data?.name ??
                                history.before_data?.name ??
                                types[entityType],
                            )}
                          />
                        )}
                      </strong>
                      <span className="history-action">
                        {historyAction(history, fields)}
                      </span>
                    </div>
                    {(fields.length > 0 ||
                      history.reason ||
                      entityType !== "shop_brand" ||
                      data.admin) && (
                      <details className="history-details">
                        <summary>
                          <ChevronDown size={16} aria-hidden="true" />
                          変更内容
                        </summary>
                        {fields.length > 0 && (
                          <dl className="history-changes">
                            {fields.map((field) => (
                              <div key={field} className="diff">
                                <dt>{labels[field]}</dt>
                                <dd>
                                  <span className="sr-only">変更前 </span>
                                  <span className="before">
                                    {displayChange(
                                      field,
                                      history.before_data?.[field],
                                    )}
                                  </span>
                                  <span aria-hidden="true"> → </span>
                                  <span className="sr-only">変更後 </span>
                                  <span className="after">
                                    {displayChange(
                                      field,
                                      history.after_data?.[field],
                                    )}
                                  </span>
                                </dd>
                              </div>
                            ))}
                          </dl>
                        )}
                        {history.reason && (
                          <p className="history-reason">
                            変更理由：{history.reason}
                          </p>
                        )}
                        <div className="history-entry-actions">
                          {entityType !== "shop_brand" && (
                            <button
                              type="button"
                              className="inline-link"
                              aria-haspopup="dialog"
                              onClick={(event) => {
                                editTrigger.current = event.currentTarget;
                                setEditing({
                                  type: entityType,
                                  id: history.entity_id,
                                });
                              }}
                            >
                              編集
                            </button>
                          )}
                          {(canRestoreKana ||
                            (data.admin &&
                              (!dialog || dialog.scope.type === "shop"))) && (
                            <RestoreButton
                              id={history.id}
                              kanaOnly={canRestoreKana}
                              label={
                                dialog?.scope.type === "shop" && data.admin
                                  ? entityType === "shop_brand"
                                    ? "この取扱情報を戻す"
                                    : "酒屋の基本情報を戻す"
                                  : undefined
                              }
                              onChanged={refreshHistory}
                            />
                          )}
                          {data.admin && dialog && (
                            <RestoreButton
                              id={history.id}
                              scope={dialog.scope}
                              onChanged={refreshHistory}
                            />
                          )}
                        </div>
                      </details>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      {data && !data.histories.length && (
        <div className="card empty">
          <h2>条件に合う更新履歴がありません</h2>
          <p>
            {actor === "non_admin"
              ? "全ユーザーへ切り替えると、管理者による更新も表示できます。"
              : "酒屋・銘柄・酒蔵の登録や編集が記録されます。"}
          </p>
        </div>
      )}
      {data && (
        <div className="actions">
          {data.page > 1 &&
            (dialog ? (
              <button
                className="button ghost small"
                type="button"
                onClick={() => onQueryChange(paging(data.page - 1))}
              >
                前の30件
              </button>
            ) : (
              <Link
                className="button ghost small"
                href={historyPath(paging(data.page - 1))}
              >
                前の30件
              </Link>
            ))}
          {data.count > data.page * 30 &&
            (dialog ? (
              <button
                className="button ghost small"
                type="button"
                onClick={() => onQueryChange(paging(data.page + 1))}
              >
                次の30件
              </button>
            ) : (
              <Link
                className="button ghost small"
                href={historyPath(paging(data.page + 1))}
              >
                次の30件
              </Link>
            ))}
        </div>
      )}
      {editing?.type === "shop" ? (
        <ShopEditDialog
          shopId={editing.id}
          loginReturnPath={loginReturnPath}
          onClose={closeEditor}
          onSaved={() => void refreshHistory()}
        />
      ) : editing ? (
        <EditDetailClient
          key={`${editing.type}:${editing.id}`}
          type={editing.type}
          recordId={editing.id}
          inPlaceEdit={{
            loginReturnPath,
            onClose: closeEditor,
            onSaved: () => void refreshHistory(),
          }}
        />
      ) : null}
    </>
  );
}
