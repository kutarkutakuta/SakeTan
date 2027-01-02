"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { hasRetainedMap, navigateMapPage } from "@/lib/map-view";
import { CalendarDays, ChevronDown, ChevronRight, X } from "lucide-react";
import { createPortal } from "react-dom";
import { EditDetailClient } from "@/components/edit-detail-client";
import { RestoreButton } from "@/components/restore-button";
import { ToastOnMount } from "@/components/toast-provider";
import { ShopEditDialog } from "@/components/shop-edit-dialog";
import { errorMessage, fetchJson, isAbortError } from "@/lib/client";
import type { EntityType, History, HistoryGroup } from "@/lib/types";
import { directoryPaths } from "@/lib/directory-index";
import { instagramPermalink } from "@/lib/social-links";
import { changedFields, labels, lastSevenDaysJapan } from "@/lib/utils";
import { UserAvatar, type AvatarProfile } from "./user-avatar";
import { NavigationIcon } from "./navigation-icon";
import { useBackdropDismiss, useModalDialog } from "./use-modal-dialog";

const HistoryDateRangeEditor = dynamic(
  () => import("./history-date-range-editor"),
);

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
const historyOperationLabels: Record<string, string> = {
  create: "登録",
  update: "更新",
  deactivate: "削除",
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
  days: { day: string; count: number }[];
  count: number;
  page: number;
  hasNextPage: boolean;
  groupData?: HistoryGroupData;
  admin: boolean;
  canRestoreKana: boolean;
  canFilterSelf: boolean;
};

type HistoryGroupData = {
  groups: HistoryGroup[];
  groupCount: number;
  names: Record<string, string>;
  avatars: Record<string, AvatarProfile>;
};

type HistoryActor = "all" | "non_admin" | "self";
const detailPageSize = 20;

const historyDate = new Intl.DateTimeFormat("sv-SE", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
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
  const href = directoryPaths[type] + "/" + encodeURIComponent(String(id));
  return typeof id === "string" && id ? (
    <Link
      href={href}
      prefetch={false}
      onNavigate={(event) => {
        onNavigate?.();
        if (hasRetainedMap()) {
          event.preventDefault();
          navigateMapPage(href);
        }
      }}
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

function HistoryTarget({
  history,
  names,
  onNavigate,
}: {
  history: History;
  names: Record<string, string>;
  onNavigate?: () => void;
}) {
  const shopId = history.after_data?.shop_id ?? history.before_data?.shop_id;
  return (
    <span className="history-target">
      <NavigationIcon
        name={
          history.entity_type === "shop_brand" ? "shop" : history.entity_type
        }
        size={19}
      />
      <span className="history-target-name">
        {history.entity_type === "shop_brand" ? (
          <HistoryEntityLink
            type="shop"
            id={shopId}
            name={names[String(shopId)] ?? "酒屋"}
            onNavigate={onNavigate}
          />
        ) : (
          <HistoryEntityLink
            type={history.entity_type}
            id={history.entity_id}
            name={String(
              history.after_data?.name ??
                history.before_data?.name ??
                types[history.entity_type],
            )}
            onNavigate={onNavigate}
          />
        )}
      </span>
    </span>
  );
}

function HistoryAuthor({
  group,
  avatars,
}: {
  group: HistoryGroup;
  avatars: HistoryGroupData["avatars"];
}) {
  return (
    <span className="history-author">
      <UserAvatar
        profile={group.changed_by ? avatars[group.changed_by] : null}
      />
      <span title={group.users?.name ?? "ユーザー"}>
        {group.users?.name ?? "ユーザー"}
      </span>
    </span>
  );
}

function HistoryAction({ group }: { group: HistoryGroup }) {
  const targetType =
    group.entity_type === "shop_brand"
      ? "取扱銘柄"
      : group.entity_type === "shop"
        ? "店舗"
        : types[group.entity_type];
  return (
    <span className="history-action-part">
      {targetType}
      {historyOperationLabels[group.group_operation] ?? "更新"}
      {group.entity_type === "shop_brand" && (
        <span className="history-count">
          {group.group_count.toLocaleString("ja-JP")}件
        </span>
      )}
    </span>
  );
}

function HistoryModalList({
  data,
  onSelect,
}: {
  data: HistoryGroupData;
  onSelect: (group: HistoryGroup, data: HistoryGroupData) => void;
}) {
  if (!data.groups.length) return null;
  return (
    <>
      <div className="history-modal-grid history-modal-head">
        <span>更新日</span>
        <span>更新者</span>
        <span>内容</span>
      </div>
      <ul className="history-modal-feed">
        {data.groups.map((group) => (
          <li key={group.id}>
            <button
              type="button"
              className="history-modal-grid history-modal-row"
              aria-haspopup="dialog"
              onClick={() => onSelect(group, data)}
            >
              <time className="history-time" dateTime={group.created_at}>
                {historyDate
                  .format(new Date(group.created_at))
                  .replaceAll("-", ".")}
              </time>
              <HistoryAuthor group={group} avatars={data.avatars} />
              <span className="history-action">
                <HistoryAction group={group} />
              </span>
              <ChevronRight size={19} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

type HistoryScope = { type: EntityType; id: string };

function HistoryDetailPanel({
  group,
  data,
  query,
  scope,
  onClose,
  onNavigate,
  onChanged,
  onEdit,
}: {
  group: HistoryGroup;
  data: HistoryGroupData & Pick<HistoryData, "admin" | "canRestoreKana">;
  query: string;
  scope?: HistoryScope;
  onClose: () => void;
  onNavigate: () => void;
  onChanged: () => void | Promise<void>;
  onEdit: (type: EntityType, id: string, trigger: HTMLButtonElement) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const request = useRef<AbortController | null>(null);
  const [entries, setEntries] = useState<History[]>([]);
  const [names, setNames] = useState(data.names);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [hasMore, setHasMore] = useState(false);
  useModalDialog(dialog, { initialFocus: closeButton });
  const backdrop = useBackdropDismiss(onClose);

  const load = useCallback(
    async (offset: number) => {
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams(query);
        params.set("first_id", group.id);
        params.set("last_id", group.last_id);
        params.set("offset", String(offset));
        const result = await fetchJson<{
          histories: History[];
          names: Record<string, string>;
        }>(
          `/api/history?${params}`,
          { signal: controller.signal, cache: "no-store" },
          "変更内容を取得できませんでした",
        );
        if (controller.signal.aborted) return;
        setEntries((previous) =>
          offset ? [...previous, ...result.histories] : result.histories,
        );
        setNames((previous) => ({ ...previous, ...result.names }));
        setHasMore(
          result.histories.length === detailPageSize &&
            offset + result.histories.length < group.group_count,
        );
      } catch (reason) {
        if (!controller.signal.aborted && !isAbortError(reason))
          setError(errorMessage(reason, "変更内容を取得できませんでした"));
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    },
    [group.id, group.last_id, group.group_count, query],
  );

  useEffect(() => {
    void load(0);
    return () => request.current?.abort();
  }, [load]);

  function displayChange(field: string, value: unknown) {
    const name = typeof value === "string" ? names[value] : undefined;
    if (name && referenceTypes[field])
      return (
        <HistoryEntityLink
          type={referenceTypes[field]}
          id={value}
          name={name}
          onNavigate={onNavigate}
        />
      );
    if (value === null || value === undefined) return "未登録";
    if (typeof value === "boolean") return value ? "有効" : "無効";
    return statusNames[String(value)] ?? names[String(value)] ?? String(value);
  }

  return createPortal(
    <dialog
      ref={dialog}
      className="shop-copy-overlay history-panel-overlay"
      aria-labelledby={titleId}
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        onClose();
      }}
      {...backdrop}
    >
      <section className="history-detail-panel">
        <header className="history-panel-head">
          <h2 id={titleId}>
            <span className="sr-only">変更内容 </span>
            <HistoryTarget
              history={group}
              names={names}
              onNavigate={onNavigate}
            />
            <span className="history-count">
              {group.group_count.toLocaleString("ja-JP")}件
            </span>
          </h2>
          <button
            ref={closeButton}
            className="shop-copy-close"
            type="button"
            aria-label="閉じる"
            onClick={onClose}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </header>
        <div className="history-panel-summary">
          <div className="history-panel-byline">
            <time dateTime={group.created_at}>
              {historyDate
                .format(new Date(group.created_at))
                .replaceAll("-", ".")}
            </time>
            <HistoryAuthor group={group} avatars={data.avatars} />
          </div>
        </div>
        <div className="history-panel-body" aria-busy={loading}>
          {entries.map((history) => {
            const fields = changedFields(
              history.before_data,
              history.after_data,
            );
            const entityType = history.entity_type;
            const instagramUrl =
              entityType === "shop_brand" && instagramPermalink(history.reason);
            const canRestoreKana =
              (entityType === "brand" || entityType === "brewery") &&
              fields.includes("name_kana") &&
              data.canRestoreKana;
            return (
              <details
                className="history-panel-entry"
                key={history.id}
                open={group.group_count === 1}
              >
                <summary className="history-panel-entry-title">
                  <time dateTime={history.created_at}>
                    {historyTime.format(new Date(history.created_at))}
                  </time>
                  {entityType === "shop_brand" && (
                    <strong>
                      <HistoryEntityLink
                        type="brand"
                        id={
                          history.after_data?.brand_id ??
                          history.before_data?.brand_id
                        }
                        name={
                          names[
                            String(
                              history.after_data?.brand_id ??
                                history.before_data?.brand_id,
                            )
                          ] ?? "銘柄"
                        }
                        onNavigate={onNavigate}
                      />
                    </strong>
                  )}
                  <span>{historyAction(history, fields)}</span>
                  <ChevronDown size={16} aria-hidden="true" />
                </summary>
                <div className="history-panel-entry-content">
                  {fields.length > 0 && (
                    <dl className="history-changes">
                      {fields.map((field) => (
                        <div className="diff" key={field}>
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
                      変更理由：
                      {instagramUrl ? (
                        <a
                          href={instagramUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Instagramの元投稿
                        </a>
                      ) : (
                        history.reason
                      )}
                    </p>
                  )}
                  <div className="history-entry-actions">
                    {entityType !== "shop_brand" && (
                      <button
                        type="button"
                        className="inline-link"
                        aria-haspopup="dialog"
                        onClick={(event) =>
                          onEdit(
                            entityType,
                            history.entity_id,
                            event.currentTarget,
                          )
                        }
                      >
                        編集
                      </button>
                    )}
                    {(canRestoreKana ||
                      (data.admin && (!scope || scope.type === "shop"))) && (
                      <RestoreButton
                        id={history.id}
                        kanaOnly={canRestoreKana}
                        label={
                          scope?.type === "shop" && data.admin
                            ? entityType === "shop_brand"
                              ? "この取扱情報を戻す"
                              : "酒屋の基本情報を戻す"
                            : undefined
                        }
                        onChanged={onChanged}
                      />
                    )}
                    {data.admin && scope && (
                      <RestoreButton
                        id={history.id}
                        scope={scope}
                        onChanged={onChanged}
                      />
                    )}
                  </div>
                </div>
              </details>
            );
          })}
          {loading && (
            <p className="muted" role="status">
              変更内容を読み込んでいます…
            </p>
          )}
          {error && (
            <div className="card empty">
              <p>{error}</p>
              <button
                type="button"
                className="button ghost small"
                onClick={() => void load(entries.length)}
              >
                再読み込み
              </button>
            </div>
          )}
          {!loading && !error && !entries.length && (
            <p className="muted">変更内容がありません。</p>
          )}
          {hasMore && !loading && !error && (
            <button
              type="button"
              className="button ghost history-more"
              onClick={() => void load(entries.length)}
            >
              さらに表示
            </button>
          )}
        </div>
      </section>
    </dialog>,
    document.body,
  );
}

function HistoryDayGroups({
  day,
  query,
  onSelect,
  onNavigate,
}: {
  day: string;
  query: string;
  onSelect: (group: HistoryGroup, data: HistoryGroupData) => void;
  onNavigate?: () => void;
}) {
  const [data, setData] = useState<HistoryGroupData>();
  const [loadedCount, setLoadedCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  const load = useCallback(
    async (offset: number) => {
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams(query);
        params.set("day", day);
        params.set("offset", String(offset));
        const result = await fetchJson<HistoryGroupData>(
          `/api/history?${params}`,
          { signal: controller.signal, cache: "no-store" },
          "履歴を取得できませんでした",
        );
        if (!controller.signal.aborted) {
          setLoadedCount(offset + result.groups.length);
          setData((previous) =>
            offset && previous
              ? {
                  ...result,
                  groups: [
                    ...new Map(
                      [...previous.groups, ...result.groups].map((group) => [
                        group.id,
                        group,
                      ]),
                    ).values(),
                  ],
                  names: { ...previous.names, ...result.names },
                  avatars: { ...previous.avatars, ...result.avatars },
                }
              : result,
          );
        }
      } catch (reason) {
        if (!controller.signal.aborted && !isAbortError(reason))
          setError(errorMessage(reason, "履歴を取得できませんでした"));
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    },
    [query, day],
  );

  useEffect(() => {
    void load(0);
    return () => request.current?.abort();
  }, [load]);

  return (
    <>
      {data && (
        <>
          <div
            className="history-table-head history-row-grid"
            aria-hidden="true"
          >
            <span>時刻</span>
            <span>更新者</span>
            <span>対象</span>
            <span>内容</span>
            <span />
          </div>
          <ul className="history-feed">
            {data.groups.map((group) => {
              const grouped = group.group_count > 1;
              return (
                <li
                  className="history-entry history-row-grid"
                  key={group.id}
                  onClick={(event) => {
                    if (
                      event.target instanceof Element &&
                      event.target.closest("a, button")
                    )
                      return;
                    onSelect(group, data);
                  }}
                >
                  <time
                    className="history-time"
                    dateTime={group.created_at}
                    title={
                      grouped
                        ? `${historyTime.format(new Date(group.last_created_at))}〜${historyTime.format(new Date(group.created_at))}`
                        : undefined
                    }
                  >
                    {historyTime.format(new Date(group.created_at))}
                  </time>
                  <HistoryAuthor group={group} avatars={data.avatars} />
                  <span className="history-entities">
                    <HistoryTarget
                      history={group}
                      names={data.names}
                      onNavigate={onNavigate}
                    />
                  </span>
                  <span className="history-action">
                    <HistoryAction group={group} />
                  </span>
                  <button
                    type="button"
                    className="history-detail-trigger"
                    aria-label={`変更内容を表示（${group.group_count}件）`}
                    aria-haspopup="dialog"
                    title="変更内容"
                    onClick={() => onSelect(group, data)}
                  >
                    <ChevronRight size={19} aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {loading && (
        <p className="history-day-status muted" role="status">
          履歴を読み込んでいます…
        </p>
      )}
      {error && (
        <div className="history-day-status">
          <p>{error}</p>
          <button
            type="button"
            className="button ghost small"
            onClick={() => void load(loadedCount)}
          >
            再読み込み
          </button>
        </div>
      )}
      {data && loadedCount < data.groupCount && !loading && !error && (
        <button
          type="button"
          className="button ghost history-more"
          onClick={() => void load(loadedCount)}
        >
          さらに表示
        </button>
      )}
    </>
  );
}

export function HistoryLoader() {
  const router = useRouter();
  const searchParams = useSearchParams();
  return (
    <main id="main" className="page history-page">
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
  query: rawQuery,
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
  const initialParams = new URLSearchParams(rawQuery);
  if (dialog) {
    initialParams.delete("from");
    initialParams.delete("to");
  } else {
    initialParams.delete("page");
    if (!initialParams.has("from") && !initialParams.has("to")) {
      const { from, to } = lastSevenDaysJapan();
      initialParams.set("from", from);
      initialParams.set("to", to);
    }
  }
  const query = initialParams.toString();
  const [result, setResult] = useState<{ query: string; data: HistoryData }>();
  const data = result?.query === query ? result.data : null;
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<{
    group: HistoryGroup;
    data: HistoryGroupData;
  }>();
  const [revision, setRevision] = useState(0);
  const [rangeOpen, setRangeOpen] = useState(false);
  const [dayOpen, setDayOpen] = useState<Record<string, boolean>>({});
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
    setSelected(undefined);
    void load();
    return () => request.current?.abort();
  }, [load]);

  const params = new URLSearchParams(query);
  const requestedActor = params.get("actor");
  const actor: HistoryActor =
    requestedActor === "non_admin" || requestedActor === "self"
      ? requestedActor
      : "all";
  const target = params.get("type") ?? "";
  const from = params.get("from");
  const to = params.get("to");
  const rangeLabel =
    from || to
      ? `${from?.replaceAll("-", ".") ?? ""} ～ ${to?.replaceAll("-", ".") ?? ""}`
      : "期間指定";
  const canFilterTarget = dialog
    ? dialog.scope.type === "shop"
    : !params.has("id");
  const changeFilter = (key: "actor" | "type", value: string) => {
    const next = new URLSearchParams(query);
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete("page");
    setDayOpen({});
    setSelected(undefined);
    onQueryChange(next.toString());
  };
  const changePage = (page: number) => {
    const next = new URLSearchParams(query);
    next.set("page", String(page));
    setDayOpen({});
    setSelected(undefined);
    onQueryChange(next.toString());
  };
  const changeRange = (start?: string, end?: string) => {
    const next = new URLSearchParams(query);
    if (start) next.set("from", start);
    else next.delete("from");
    if (end) next.set("to", end);
    else next.delete("to");
    setRangeOpen(false);
    setDayOpen({});
    setSelected(undefined);
    onQueryChange(next.toString());
  };
  const refreshHistory = () => {
    dialog?.onChanged();
    setRevision((value) => value + 1);
    return load();
  };

  return (
    <>
      <div
        className={
          dialog ? "history-dialog-controls" : "page-head history-page-head"
        }
      >
        {!dialog && <h1>更新履歴</h1>}
        <div className="history-head-actions">
          {canFilterTarget && (
            <label className="history-filter">
              <span className="sr-only">更新対象</span>
              <select
                value={target}
                onChange={(event) => changeFilter("type", event.target.value)}
              >
                <option value="">すべての対象</option>
                <option value="shop">酒屋</option>
                {!dialog && <option value="brand">銘柄</option>}
                {!dialog && <option value="brewery">酒蔵</option>}
                <option value="shop_brand">取扱銘柄</option>
              </select>
            </label>
          )}
          <label className="history-filter">
            <span className="sr-only">表示するユーザー</span>
            <select
              value={actor}
              onChange={(event) => changeFilter("actor", event.target.value)}
            >
              <option value="all">全ユーザー</option>
              <option value="non_admin">管理者を除く</option>
              {(data?.canFilterSelf || actor === "self") && (
                <option value="self">自分</option>
              )}
            </select>
          </label>
          {!dialog && (
            <button
              type="button"
              className="button small ghost history-range-trigger"
              aria-haspopup="dialog"
              onClick={() => setRangeOpen(true)}
            >
              <CalendarDays size={16} aria-hidden="true" />
              {rangeLabel}
            </button>
          )}
          {data && (
            <span className="history-count">
              {data.count.toLocaleString("ja-JP")}件
            </span>
          )}
        </div>
      </div>
      {loading && !data && !error && (
        <p className="muted" role="status">
          更新履歴を読み込んでいます…
        </p>
      )}
      {error && (
        <div className="card empty">
          <ToastOnMount message={error} tone="error" />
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
      {dialog && data?.groupData && (
        <HistoryModalList
          data={data.groupData}
          onSelect={(group, groupData) =>
            setSelected({ group, data: groupData })
          }
        />
      )}
      {!dialog &&
        data &&
        data.days.map(({ day, count }, index) => {
          const open = dayOpen[day] ?? index === 0;
          const date = day.replaceAll("-", ".");
          return (
            <section className="history-day" key={day} aria-label={date}>
              <h2>
                <button
                  type="button"
                  className="history-day-toggle"
                  aria-expanded={open}
                  onClick={() =>
                    setDayOpen((previous) => ({ ...previous, [day]: !open }))
                  }
                >
                  <CalendarDays
                    size={17}
                    className="history-day-icon"
                    aria-hidden="true"
                  />
                  <time dateTime={day}>{date}</time>
                  <span className="history-count">
                    {count.toLocaleString("ja-JP")}件
                  </span>
                  <ChevronDown
                    size={17}
                    className="history-day-chevron"
                    aria-hidden="true"
                  />
                </button>
              </h2>
              {open && (
                <HistoryDayGroups
                  key={query + ":" + day + ":" + revision}
                  query={query}
                  day={day}
                  onSelect={(group, groupData) =>
                    setSelected({ group, data: groupData })
                  }
                />
              )}
            </section>
          );
        })}
      {data && !(dialog ? data.groupData?.groups.length : data.days.length) && (
        <div className="card empty">
          <h2>条件に合う更新履歴がありません</h2>
          <p>
            {actor === "non_admin"
              ? "全ユーザーへ切り替えると、管理者による更新も表示できます。"
              : "酒屋・銘柄・酒蔵の登録や編集が記録されます。"}
          </p>
        </div>
      )}
      {dialog && data && (data.page > 1 || data.hasNextPage) && (
        <div className="actions">
          {data.page > 1 && (
            <button
              className="button ghost small"
              type="button"
              onClick={() => changePage(data.page - 1)}
            >
              前へ
            </button>
          )}
          {data.hasNextPage && (
            <button
              className="button ghost small"
              type="button"
              onClick={() => changePage(data.page + 1)}
            >
              次へ
            </button>
          )}
        </div>
      )}
      {!dialog &&
        rangeOpen &&
        createPortal(
          <HistoryDateRangeEditor
            from={from}
            to={to}
            onApply={changeRange}
            onCancel={() => setRangeOpen(false)}
          />,
          document.body,
        )}
      {selected && data && (
        <HistoryDetailPanel
          key={selected.group.id}
          group={selected.group}
          query={query}
          data={{
            ...selected.data,
            admin: data.admin,
            canRestoreKana: data.canRestoreKana,
          }}
          scope={dialog?.scope}
          onClose={() => setSelected(undefined)}
          onNavigate={() => {
            setSelected(undefined);
            dialog?.onNavigate();
          }}
          onChanged={refreshHistory}
          onEdit={(type, id, trigger) => {
            editTrigger.current = trigger;
            setEditing({ type, id });
          }}
        />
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
