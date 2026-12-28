"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowUp, ChevronRight } from "lucide-react";
import Link from "next/link";
import { NavigationIcon } from "./navigation-icon";
import { currentUser, supabase } from "@/lib/supabase/browser";
import type { ShopComment } from "@/lib/types";
import { ShopComments } from "@/components/shop-comments";
import { usePublicLedgerAds } from "./daily-sakeware";
import { ToastOnMount } from "@/components/toast-provider";
import { loadLedgerPage } from "@/lib/shop-visits";
import type { MapRegion } from "@/lib/map-view";
import { BrandListFilters } from "./brand-list-filters";
import type { FilterChipProps } from "./brand-filter-controls";
import {
  ExplorePicker,
  ExplorePickerButtons,
  type ExplorePickerMode,
} from "./home/explore-picker";

const pageSize = 20;
const emptyPrefectures = new Set<string>();
const postFilterOptions = [
  ["brands", "銘柄あり"],
  ["excludeAdmin", "管理メッセージは除く"],
] as const;
type PostFilters = Record<(typeof postFilterOptions)[number][0], boolean>;
const sortOptions = [
  ["recent", "新着順"],
  ["oldest", "古い順"],
] as const;

type LedgerPosition = {
  query: string;
  region?: MapRegion;
  postFilters: PostFilters;
  sort: (typeof sortOptions)[number][0];
  top: number;
};

export function PublicFootprints() {
  const heading = useRef<HTMLHeadingElement>(null);
  const sentinel = useRef<HTMLDivElement>(null);
  const restoreTop = useRef<number | null>(null);
  const [items, setItems] = useState<ShopComment[]>([]);
  const ledgerAds = usePublicLedgerAds(items.length);
  const [query, setQuery] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const composing = useRef(false);
  const [region, setRegion] = useState<MapRegion>();
  const [picker, setPicker] = useState<ExplorePickerMode | null>(null);
  const [postFilters, setPostFilters] = useState<PostFilters>({
    brands: false,
    excludeAdmin: true,
  });
  const [sort, setSort] = useState<(typeof sortOptions)[number][0]>("recent");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [retry, setRetry] = useState(0);
  const [userId, setUserId] = useState<string | null>(null);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const hasPostFilters = postFilterOptions.some(([key]) => postFilters[key]);
  const filtered = Boolean(searchQuery || region || postFilters.brands);
  useEffect(() => {
    function updateBackToTop() {
      setShowBackToTop(window.scrollY > window.innerHeight);
    }
    updateBackToTop();
    window.addEventListener("scroll", updateBackToTop, { passive: true });
    window.addEventListener("resize", updateBackToTop);
    return () => {
      window.removeEventListener("scroll", updateBackToTop);
      window.removeEventListener("resize", updateBackToTop);
    };
  }, []);
  useLayoutEffect(() => {
    const saved: LedgerPosition | undefined =
      window.history.state?.ledgerPosition;
    if (!saved) return;
    window.history.replaceState(
      { ...window.history.state, ledgerPosition: null },
      "",
    );
    setQuery(saved.query);
    setSearchQuery(saved.query);
    setRegion(saved.region);
    setPostFilters(saved.postFilters);
    setSort(saved.sort);
    restoreTop.current = saved.top;
  }, []);

  useLayoutEffect(() => {
    if (loading || error || restoreTop.current === null) return;
    const top = restoreTop.current;
    if (
      hasMore &&
      document.documentElement.scrollHeight < top + window.innerHeight
    ) {
      setLoading(true);
      setOffset((value) => value + pageSize);
      return;
    }
    window.scrollTo({ top, behavior: "instant" });
    restoreTop.current = null;
  }, [loading, error, hasMore]);

  useEffect(() => {
    const target = sentinel.current;
    if (
      !target ||
      !hasMore ||
      loading ||
      error ||
      restoreTop.current !== null ||
      !window.IntersectionObserver
    )
      return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        setLoading(true);
        setOffset(offset + pageSize);
      },
      { rootMargin: "0px 0px 400px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [hasMore, loading, error, offset]);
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
          const { items: posts, hasMore } = await loadLedgerPage(
            db,
            {
              query: searchQuery,
              prefecture: region?.prefecture,
              city: region?.city,
              hasBrands: postFilters.brands,
              excludeAdmin: postFilters.excludeAdmin,
            },
            { offset, pageSize, sort, signal: abort.signal },
          );
          if (!abort.signal.aborted) {
            setItems((current) => {
              if (!offset) return posts;
              const knownIds = new Set(current.map((post) => post.id));
              return [
                ...current,
                ...posts.filter((post) => !knownIds.has(post.id)),
              ];
            });
            setHasMore(hasMore);
          }
        })()
          .catch(() => {
            if (!abort.signal.aborted) setError("酒帳を取得できませんでした");
          })
          .finally(() => {
            if (!abort.signal.aborted) setLoading(false);
          });
      },
      searchQuery && !offset ? 250 : 0,
    );
    return () => {
      window.clearTimeout(timer);
      abort.abort();
    };
  }, [searchQuery, region, postFilters, sort, offset, retry]);

  function resetFeed() {
    restoreTop.current = null;
    setOffset(0);
    setItems([]);
    setLoading(true);
    setHasMore(false);
    setError("");
    setRetry((value) => value + 1);
  }

  function changeQuery(value: string) {
    setQuery(value);
    const normalized = value.normalize("NFKC").trim();
    if (!composing.current && normalized !== searchQuery) {
      setSearchQuery(normalized);
      resetFeed();
    }
  }

  function changeRegion(value?: MapRegion) {
    setRegion(value);
    resetFeed();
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
    <main
      id="main"
      className="page directory-page public-footprints-page"
      onClickCapture={(event) => {
        if (
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          !(event.target instanceof Element) ||
          !event.target.closest(".comments-list .comment-item a")
        )
          return;
        const ledgerPosition: LedgerPosition = {
          query: searchQuery,
          region,
          postFilters,
          sort,
          top: window.scrollY,
        };
        window.history.replaceState(
          { ...window.history.state, ledgerPosition },
          "",
        );
      }}
    >
      <header className="ledger-heading">
        <h1 ref={heading} tabIndex={-1}>
          酒帳
          <span className="footprint-card-stamp" aria-hidden="true">
            記
          </span>
        </h1>
        <Link className="button small ghost" href="/my-ledger">
          <NavigationIcon name="personal-ledger" />
          わたしの酒帳
          <ChevronRight size={15} aria-hidden="true" />
        </Link>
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
          resetFeed();
        }}
        sortOptions={sortOptions}
        additionalFilters={{
          chips,
          active: hasPostFilters,
          onClear: () => {
            changeRegion();
            setPostFilters({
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
                        resetFeed();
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
      {(items.length > 0 || (!loading && !error)) &&
        (items.length === 0 && filtered ? (
          <p className="muted">条件に合う記帳がありません。</p>
        ) : (
          <ShopComments
            comments={items}
            insertAfter={ledgerAds}
            userId={userId}
            showBrandIcons
            onChanged={resetFeed}
          />
        ))}
      <div ref={sentinel} className="ledger-feed-status muted" role="status">
        {loading ? (
          "読込中…"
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
        ) : hasMore ? (
          !window.IntersectionObserver && (
            <button
              className="button small ghost"
              type="button"
              onClick={() => setOffset(offset + pageSize)}
            >
              もっと表示
            </button>
          )
        ) : items.length > 0 ? (
          "すべての記帳を表示しました"
        ) : null}
      </div>
      {showBackToTop && (
        <button
          className="button ghost ledger-back-to-top"
          type="button"
          title="ページの先頭へ"
          aria-label="ページの先頭へ"
          onClick={() => {
            heading.current?.focus({ preventScroll: true });
            window.scrollTo({ top: 0, behavior: "instant" });
          }}
        >
          <ArrowUp size={20} aria-hidden="true" />
        </button>
      )}
    </main>
  );
}
