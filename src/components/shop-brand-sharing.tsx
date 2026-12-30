"use client";

import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { fetchJson } from "@/lib/client";
import { supabase } from "@/lib/supabase/browser";
import type { Shop } from "@/lib/types";

type Source = Pick<Shop, "id" | "name" | "prefecture" | "city">;
type Sharing = {
  source: Source | null;
  shared: boolean;
  revision: string | null;
  inheritedCount: number;
  targets: string[];
};
export type ShopSharingChange = {
  sourceId: string | null;
  shared: boolean;
  keep: boolean;
  revision: string | null;
};

const empty: Sharing = {
  source: null,
  shared: false,
  revision: null,
  inheritedCount: 0,
  targets: [],
};

function useShopSharing(shopId: string | null) {
  const [result, setResult] = useState<{ id: string; data: Sharing | null }>();
  useEffect(() => {
    if (!shopId) return;
    let active = true;
    const load = async () => {
      const db = await supabase();
      if (!db) return null;
      const { data, error } = await db.rpc("admin_shop_brand_sharing", {
        p_shop_id: shopId,
      });
      return error ? null : (data as Sharing);
    };
    void load()
      .catch(() => null)
      .then((data) => {
        if (active) setResult({ id: shopId, data });
      });
    return () => {
      active = false;
    };
  }, [shopId]);
  return shopId === null
    ? empty
    : result?.id === shopId
      ? result.data
      : undefined;
}

export function ShopBrandSharingNotice({ shopId }: { shopId: string }) {
  const config = useShopSharing(shopId);
  if (config?.shared && config.source)
    return (
      <p className="hint">
        「{config.source.name}
        」から共有中です。この店での変更は他店に反映されません。
      </p>
    );
  if (config?.targets.length)
    return (
      <p className="hint">
        取扱銘柄の変更は共有先の{config.targets.length}店舗にも反映されます。
      </p>
    );
  return null;
}

function SourcePicker({
  shopId,
  onPick,
}: {
  shopId: string | null;
  onPick: (shop: Source) => void;
}) {
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<Source[] | null>();
  const term = query.trim();
  useEffect(() => {
    if (!term) return;
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const result = await fetchJson<{ shops: Source[] }>(
          "/api/search?scope=shops&shop_match=name&shop_limit=20&q=" +
            encodeURIComponent(term),
          { signal: abort.signal },
          "酒屋を検索できませんでした",
        );
        if (!abort.signal.aborted)
          setMatches(result.shops.filter((shop) => shop.id !== shopId));
      } catch {
        if (!abort.signal.aborted) setMatches(null);
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [term, shopId]);

  return (
    <div>
      <label className="searchbox">
        <Search size={18} aria-hidden="true" />
        <input
          type="search"
          placeholder="共有元の店名・かなを検索"
          aria-label="共有元の酒屋を検索"
          value={query}
          maxLength={150}
          onChange={(e) => {
            if (e.target.value.trim() !== term) setMatches(undefined);
            setQuery(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing)
              e.preventDefault();
          }}
        />
      </label>
      {term && (
        <div className="shop-sharing-results">
          {matches?.map((shop) => (
            <button
              type="button"
              className="search-result"
              key={shop.id}
              onClick={() => onPick(shop)}
            >
              <span>
                {shop.name}
                <small>
                  {shop.prefecture} {shop.city}
                </small>
              </span>
            </button>
          ))}
          {!matches?.length && (
            <p role="status" className="hint">
              {matches === undefined
                ? "検索中…"
                : matches === null
                  ? "検索できませんでした"
                  : "該当する酒屋がありません"}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function ShopBrandSharingFields({
  shopId,
  onChange,
}: {
  shopId: string | null;
  onChange: (value: ShopSharingChange | undefined) => void;
}) {
  const initial = useShopSharing(shopId);
  const [choosing, setChoosing] = useState(false);
  const [draft, setDraft] = useState<{
    source: Source | null;
    shared: boolean;
    keep: boolean;
  }>();
  if (initial === undefined)
    return <p className="hint">取扱銘柄の共有設定を読み込んでいます…</p>;
  if (!initial)
    return (
      <p className="hint">
        取扱銘柄の共有設定を読み込めませんでした。共有設定は変更されません。
      </p>
    );

  const { source, shared, keep } = draft ?? { ...initial, keep: true };
  const leaving =
    initial.shared && (!shared || source?.id !== initial.source?.id);
  const change = (next: Source | null, enabled: boolean, retain = true) => {
    setChoosing(false);
    const unchanged =
      next?.id === initial.source?.id && enabled === initial.shared;
    setDraft(
      unchanged ? undefined : { source: next, shared: enabled, keep: retain },
    );
    onChange(
      unchanged
        ? undefined
        : {
            sourceId: next?.id ?? null,
            shared: enabled,
            keep: retain,
            revision: initial.revision,
          },
    );
  };

  return (
    <div className="shop-sharing-fields">
      <div className="shop-sharing-row">
        <strong>取扱銘柄の共有</strong>
        {!initial.targets.length && (
          <button
            type="button"
            className="inline-link"
            onClick={() => setChoosing(!choosing)}
          >
            {choosing ? "キャンセル" : source ? "共有元を変更" : "共有元を選ぶ"}
          </button>
        )}
        {draft && (
          <button
            type="button"
            className="inline-link"
            onClick={() => change(initial.source, initial.shared)}
          >
            元に戻す
          </button>
        )}
      </div>
      {initial.targets.length > 0 && (
        <p className="hint">共有先　{initial.targets.join("、")}</p>
      )}
      {choosing && (
        <SourcePicker shopId={shopId} onPick={(shop) => change(shop, true)} />
      )}
      {source && (
        <>
          <div className="shop-sharing-row">
            <span>
              {source.name}{" "}
              <small className="muted">
                {source.prefecture} {source.city}
              </small>
            </span>
            <button
              type="button"
              className="inline-link"
              onClick={() => change(null, false)}
            >
              設定を外す
            </button>
          </div>
          {!initial.targets.length && (
            <select
              aria-label="取扱銘柄の管理方法"
              value={shared ? "share" : "local"}
              onChange={(e) => change(source, e.target.value === "share")}
            >
              <option value="share">この酒屋から共有</option>
              <option value="local">独自に管理</option>
            </select>
          )}
          {shared && (
            <p className="hint">
              共有元の追加・削除がこの店に反映されます。この店だけの追加・除外もできます。
            </p>
          )}
        </>
      )}
      {leaving && initial.inheritedCount > 0 && (
        <label>
          共有中の{initial.inheritedCount}銘柄
          <select
            value={keep ? "keep" : "remove"}
            onChange={(e) => change(source, shared, e.target.value === "keep")}
          >
            <option value="keep">現在の取扱銘柄を引き継ぐ</option>
            <option value="remove">この店独自の銘柄だけ残す</option>
          </select>
        </label>
      )}
    </div>
  );
}
