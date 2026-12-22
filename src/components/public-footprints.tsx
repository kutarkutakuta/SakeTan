"use client";
import { useEffect, useRef, useState } from "react";
import { currentUser, supabase } from "@/lib/supabase/browser";
import type { ShopComment } from "@/lib/types";
import { ShopComments } from "@/components/shop-comments";
import { ToastOnMount } from "@/components/toast-provider";
import { publicLedgerQuery, shopPostFields } from "@/lib/shop-visits";
import type { MapRegion } from "@/lib/map-view";
import { BrandListFilters } from "./brand-list-filters";
import type { FilterChipProps } from "./brand-filter-controls";
import {
  ExplorePicker,
  ExplorePickerButtons,
  type ExplorePickerMode,
} from "./home/explore-picker";

const pageSize = 30;
const emptyPrefectures = new Set<string>();
const postFilterOptions = [
  ["visited", "足跡あり"],
  ["brands", "銘柄あり"],
  ["excludeAdmin", "管理メッセージは除く"],
] as const;
type PostFilters = Record<(typeof postFilterOptions)[number][0], boolean>;
const sortOptions = [
  ["recent", "新着順"],
  ["oldest", "古い順"],
] as const;

export function PublicFootprints() {
  const [items, setItems] = useState<ShopComment[]>([]);
  const [query, setQuery] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const composing = useRef(false);
  const [region, setRegion] = useState<MapRegion>();
  const [picker, setPicker] = useState<ExplorePickerMode | null>(null);
  const [postFilters, setPostFilters] = useState<PostFilters>({
    visited: false,
    brands: false,
    excludeAdmin: true,
  });
  const [sort, setSort] = useState<(typeof sortOptions)[number][0]>("recent");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [totalCount, setTotalCount] = useState(0);
  const [allCount, setAllCount] = useState<number | null>(null);
  const [retry, setRetry] = useState(0);
  const [userId, setUserId] = useState<string | null>(null);
  const hasPostFilters = Object.values(postFilters).some(Boolean);
  const filtered = Boolean(
    searchQuery || region || postFilters.visited || postFilters.brands,
  );
  useEffect(() => {
    let active = true;
    void currentUser()
      .then((user) => {
        if (active) setUserId(user?.id ?? null);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    const abort = new AbortController();
    setLoading(true);
    setError("");
    const timer = window.setTimeout(
      () => {
        void (async () => {
          const db = await supabase();
          if (!db) throw new Error("接続できませんでした");
          const [{ data, error, count }, overall] = await Promise.all([
            db
              .rpc(
                "search_public_shop_posts",
                {
                  p_query: searchQuery,
                  p_prefecture: region?.prefecture ?? null,
                  p_city: region?.city ?? null,
                  p_has_footprint: postFilters.visited,
                  p_has_brands: postFilters.brands,
                  p_exclude_admin_messages: postFilters.excludeAdmin,
                },
                { count: "exact" },
              )
              .select(
                `${shopPostFields},shops!inner(name,prefecture,city,is_active)`,
              )
              .order("commented_on", { ascending: sort === "oldest" })
              .order("created_at", { ascending: sort === "oldest" })
              .order("id", { ascending: sort === "oldest" })
              .range(offset, offset + pageSize - 1)
              .abortSignal(abort.signal),
            filtered
              ? db
                  .rpc(
                    "search_public_shop_posts",
                    publicLedgerQuery(postFilters.excludeAdmin),
                    { count: "exact" },
                  )
                  .select("id,shops!inner(id)")
                  .limit(1)
                  .abortSignal(abort.signal)
              : Promise.resolve(null),
          ]);
          if (error) throw error;
          if (!abort.signal.aborted) {
            const posts = (data ?? []) as unknown as ShopComment[];
            setItems((current) => {
              if (!offset) return posts;
              const knownIds = new Set(current.map((post) => post.id));
              return [
                ...current,
                ...posts.filter((post) => !knownIds.has(post.id)),
              ];
            });
            setTotalCount(count ?? offset + posts.length);
            setAllCount(
              filtered && !overall?.error ? (overall?.count ?? null) : null,
            );
            setHasMore(
              count === null
                ? posts.length === pageSize
                : offset + posts.length < count,
            );
          }
        })()
          .catch(() => {
            if (!abort.signal.aborted) setError("酒帳を取得できませんでした");
          })
          .finally(() => {
            if (!abort.signal.aborted) setLoading(false);
          });
      },
      searchQuery ? 250 : 0,
    );
    return () => {
      window.clearTimeout(timer);
      abort.abort();
    };
  }, [searchQuery, region, postFilters, sort, offset, retry, filtered]);

  function changeQuery(value: string) {
    setQuery(value);
    if (!composing.current) {
      setSearchQuery(value.normalize("NFKC").trim());
      setOffset(0);
    }
  }

  function changeRegion(value?: MapRegion) {
    setRegion(value);
    setOffset(0);
  }

  const chips: FilterChipProps[] = [];
  if (region) {
    const label = [region.prefecture, region.city].filter(Boolean).join(" ");
    chips.push({
      label,
      removeLabel: `${label}の地域フィルタを解除`,
      onRemove: () => changeRegion(),
    });
  }
  return (
    <main id="main" className="page directory-page public-footprints-page">
      <header className="ledger-heading">
        <h1>
          酒帳
          <span className="footprint-card-stamp" aria-hidden="true">
            記
          </span>
        </h1>
        <p>みんなが訪れた酒屋や出会ったお酒の記録</p>
      </header>
      <BrandListFilters
        query={query}
        onQueryChange={changeQuery}
        searchLabel="酒屋・銘柄・酒蔵・コメントで検索"
        searchInputProps={{
          maxLength: 150,
          onCompositionStart: () => {
            composing.current = true;
          },
          onCompositionEnd: (event) => {
            composing.current = false;
            changeQuery(event.currentTarget.value);
          },
        }}
        selectedPrefectures={emptyPrefectures}
        onPrefecturesChange={() => undefined}
        showPrefectureOptions={false}
        sort={sort}
        defaultSort="recent"
        onSortChange={(value) => {
          setSort(value);
          setOffset(0);
        }}
        sortOptions={sortOptions}
        additionalFilters={{
          chips,
          active: hasPostFilters,
          onClear: () => {
            changeRegion();
            setPostFilters({
              visited: false,
              brands: false,
              excludeAdmin: false,
            });
          },
          options: (
            <fieldset className="filter-radio-group">
              <legend>記帳内容</legend>
              <div className="public-footprint-filter-options">
                {postFilterOptions.map(([key, label]) => (
                  <label key={key}>
                    <input
                      type="checkbox"
                      name={key}
                      checked={postFilters[key]}
                      onChange={(event) => {
                        const checked = event.currentTarget.checked;
                        setPostFilters((current) => ({
                          ...current,
                          [key]: checked,
                        }));
                        setOffset(0);
                      }}
                    />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>
          ),
        }}
        searchActions={
          <ExplorePickerButtons
            className="directory-explore-picker"
            onOpen={setPicker}
            showPopular={false}
          />
        }
      />
      <ExplorePicker
        directory
        mode={picker}
        region={region}
        onClose={() => setPicker(null)}
        onBrand={() => undefined}
        onRegion={changeRegion}
      />
      {loading ? (
        <p role="status">読込中…</p>
      ) : error ? (
        <>
          <ToastOnMount message={error} tone="error" />
          <button
            className="button small ghost"
            type="button"
            onClick={() => setRetry((value) => value + 1)}
          >
            再読み込み
          </button>
        </>
      ) : (
        <>
          <p className="directory-count" aria-live="polite">
            {hasMore
              ? `${totalCount}件中 1–${items.length}件`
              : `${totalCount}件`}
            {filtered && allCount !== null && <span>（全{allCount}件）</span>}
          </p>
          {items.length === 0 && filtered ? (
            <p className="muted">条件に合う記帳がありません。</p>
          ) : (
            <ShopComments
              comments={items}
              userId={userId}
              showBrandIcons
              onChanged={() => {
                setOffset(0);
                setRetry((value) => value + 1);
              }}
            />
          )}
          {hasMore && (
            <button
              className="button ghost full"
              onClick={() => setOffset((value) => value + pageSize)}
            >
              もっと表示
            </button>
          )}
        </>
      )}
    </main>
  );
}
