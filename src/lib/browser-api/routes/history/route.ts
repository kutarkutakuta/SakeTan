import { authorization, supabase } from "@/lib/supabase/browser";
import type { History, HistoryGroup } from "@/lib/types";
import {
  historyRangeMaxDays,
  isHistoryRangeWithinLimit,
  lastSevenDaysJapan,
} from "@/lib/utils";
import { z } from "zod";

const entityTypes = new Set(["shop", "brand", "brewery", "shop_brand"]);
const actorFilters = new Set(["non_admin", "all", "self"]);

type HistoryRow = Omit<History, "users"> & {
  user_name: string;
};

function historyAuthor(name: string, reason: string | null) {
  return name === "削除済みユーザー" && reason === "匿名での銘柄追加"
    ? "匿名"
    : name;
}

type HistoryPageRow = HistoryRow &
  Omit<HistoryGroup, keyof History> & {
    total_count: number | string;
    group_total: number | string;
  };

async function historyNames(
  db: NonNullable<Awaited<ReturnType<typeof supabase>>>,
  histories: History[],
  signal: AbortSignal,
) {
  const references = [
    ["brewery_id", "breweries"],
    ["shop_id", "shops"],
    ["brand_id", "brands"],
    ["merged_into_brand_id", "brands"],
  ] as const;
  const results = await Promise.all(
    references.map(async ([field, table]) => {
      const ids = [
        ...new Set(
          histories
            .flatMap((history) => [
              history.before_data?.[field],
              history.after_data?.[field],
            ])
            .filter((value): value is string => typeof value === "string"),
        ),
      ];
      if (!ids.length) return [];
      const { data } = await db
        .from(table)
        .select("id,name")
        .in("id", ids)
        .abortSignal(signal);
      return data ?? [];
    }),
  );
  return Object.fromEntries(results.flat().map((row) => [row.id, row.name]));
}

export async function GET(request: Request) {
  const searchParams = new URL(request.url).searchParams;
  const db = await supabase();
  const requestedType = searchParams.get("type") ?? "";
  const type = entityTypes.has(requestedType) ? requestedType : "";
  const requestedId = searchParams.get("id");
  const id = requestedId ? z.uuid().safeParse(requestedId) : null;
  if (id && !id.success)
    return Response.json({ error: "対象IDが不正です" }, { status: 400 });
  const firstId = searchParams.get("first_id");
  const lastId = searchParams.get("last_id");
  if (firstId || lastId) {
    const first = z.uuid().safeParse(firstId);
    const last = z.uuid().safeParse(lastId);
    if (!first.success || !last.success)
      return Response.json({ error: "対象IDが不正です" }, { status: 400 });
    if (!db) return Response.json({ histories: [], names: {} });
    const offset = Math.max(
      0,
      Math.min(1000000, Math.floor(Number(searchParams.get("offset"))) || 0),
    );
    const result = await db
      .rpc("history_operation_group_details", {
        p_first_id: first.data,
        p_last_id: last.data,
        p_offset: offset,
        p_limit: 20,
        p_entity_type: type || null,
        p_entity_id: id?.success ? id.data : null,
      })
      .abortSignal(request.signal);
    if (result.error)
      return Response.json(
        { error: "変更内容を取得できませんでした" },
        { status: 500 },
      );
    const histories: History[] = ((result.data ?? []) as HistoryRow[]).map(
      ({ user_name, ...history }) => ({
        ...history,
        users: { name: historyAuthor(user_name, history.reason) },
      }),
    );
    return Response.json({
      histories,
      names: await historyNames(db, histories, request.signal),
    });
  }
  const requestedShopId = searchParams.get("shop_id");
  const shopId = requestedShopId ? z.uuid().safeParse(requestedShopId) : null;
  if (shopId && !shopId.success)
    return Response.json({ error: "酒屋IDが不正です" }, { status: 400 });
  const requestedActor = searchParams.get("actor") ?? "non_admin";
  if (!actorFilters.has(requestedActor))
    return Response.json({ error: "ユーザー条件が不正です" }, { status: 400 });
  const requestedDay = searchParams.get("day");
  const day = requestedDay ? z.iso.date().safeParse(requestedDay) : null;
  if (day && !day.success)
    return Response.json({ error: "日付が不正です" }, { status: 400 });
  const requestedFrom = searchParams.get("from");
  const requestedTo = searchParams.get("to");
  const from = requestedFrom ? z.iso.date().safeParse(requestedFrom) : null;
  const to = requestedTo ? z.iso.date().safeParse(requestedTo) : null;
  if (
    (from && !from.success) ||
    (to && !to.success) ||
    Boolean(from) !== Boolean(to) ||
    (from?.success && to?.success && from.data > to.data) ||
    (day?.success && from?.success && day.data < from.data) ||
    (day?.success && to?.success && day.data > to.data)
  )
    return Response.json({ error: "期間が不正です" }, { status: 400 });
  if (
    from?.success &&
    to?.success &&
    !isHistoryRangeWithinLimit(from.data, to.data)
  )
    return Response.json(
      { error: `期間は最大${historyRangeMaxDays}日間まで指定できます` },
      { status: 400 },
    );
  const scopedPaging = Boolean(shopId?.success || id?.success) && !from && !to;
  const page = scopedPaging
    ? Math.max(
        1,
        Math.min(10000, Math.floor(Number(searchParams.get("page"))) || 1),
      )
    : 1;
  if (!db && day?.success)
    return Response.json({ groups: [], groupCount: 0, names: {}, avatars: {} });
  if (!db)
    return Response.json({
      days: [],
      count: 0,
      page,
      hasNextPage: false,
      ...(scopedPaging
        ? { groupData: { groups: [], groupCount: 0, names: {}, avatars: {} } }
        : {}),
      admin: false,
      canRestoreKana: false,
      canFilterSelf: false,
    });
  const filters = {
    p_entity_type: type || null,
    p_entity_id: id?.success ? id.data : null,
    p_shop_id: shopId?.success ? shopId.data : null,
    p_actor: requestedActor,
  };
  if (!day?.success && !scopedPaging) {
    const defaultRange = lastSevenDaysJapan();
    const daysRequest = db.rpc("history_feed_days_in_range", {
      ...filters,
      p_offset: 0,
      p_limit: historyRangeMaxDays,
      p_from: from?.success ? from.data : defaultRange.from,
      p_to: to?.success ? to.data : defaultRange.to,
    });
    const [result, account] = await Promise.all([
      daysRequest.abortSignal(request.signal),
      authorization(),
    ]);
    if (result.error)
      return Response.json(
        { error: "履歴を取得できませんでした" },
        { status: 500 },
      );
    const rows = (result.data ?? []) as {
      day: string;
      day_count: number;
      total_count: number;
    }[];
    return Response.json(
      {
        days: rows.map(({ day, day_count }) => ({
          day,
          count: Number(day_count),
        })),
        count: Number(rows[0]?.total_count ?? 0),
        page,
        hasNextPage: false,
        admin: account.admin,
        canRestoreKana: Boolean(account.user && !account.anonymous),
        canFilterSelf: Boolean(account.user),
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  }
  const pageSize = day?.success ? 30 : 15;
  const offset = day?.success
    ? Math.max(
        0,
        Math.min(1000000, Math.floor(Number(searchParams.get("offset"))) || 0),
      )
    : (page - 1) * pageSize;
  const historyRequest = day?.success
    ? db.rpc("history_feed_operation_page", {
        ...filters,
        p_day: day.data,
        p_offset: offset,
        p_limit: pageSize,
      })
    : db.rpc("history_feed_scoped_operation_page", {
        ...filters,
        p_offset: offset,
        p_limit: pageSize,
      });
  const historyResult = await historyRequest.abortSignal(request.signal);
  if (historyResult.error)
    return Response.json(
      { error: "履歴を取得できませんでした" },
      { status: 500 },
    );

  const rows = (historyResult.data ?? []) as unknown as HistoryPageRow[];
  const groups: HistoryGroup[] = rows.map(
    ({
      user_name,
      total_count: _totalCount,
      group_total: _groupTotal,
      ...history
    }) => ({
      ...history,
      group_count: Number(history.group_count),
      day_count: Number(history.day_count),
      users: { name: historyAuthor(user_name, history.reason) },
    }),
  );
  const actorIds = [
    ...new Set(
      groups.flatMap((group) => (group.changed_by ? [group.changed_by] : [])),
    ),
  ];
  const [names, profiles, account] = await Promise.all([
    historyNames(db, groups, request.signal),
    actorIds.length
      ? db
          .from("users")
          .select("id,image_url,avatar_mode,custom_avatar")
          .in("id", actorIds)
          .abortSignal(request.signal)
      : { data: [] },
    day?.success ? null : authorization(),
  ]);
  const avatars = Object.fromEntries(
    (profiles.data ?? []).map(
      ({
        id,
        ...profile
      }: {
        id: string;
        image_url: string | null;
        avatar_mode: string;
        custom_avatar: string | null;
      }) => [id, profile],
    ),
  );

  const groupData = {
    groups,
    groupCount: Number(rows[0]?.group_total ?? 0),
    names,
    avatars,
  };
  return Response.json(
    account
      ? {
          days: [],
          groupData,
          count: Number(rows[0]?.total_count ?? 0),
          page,
          hasNextPage: offset + groups.length < groupData.groupCount,
          admin: account.admin,
          canRestoreKana: Boolean(account.user && !account.anonymous),
          canFilterSelf: Boolean(account.user),
        }
      : groupData,
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
