"use client";

import { ExternalLink } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { Brand } from "@/lib/types";
import {
  normalizeShoppingText,
  shoppingProductPageSize,
  type ShoppingProduct,
  type ShoppingProductsResult,
  type ShoppingStore,
} from "@/lib/shopping-product-search";
import {
  rankingPreferredProductsPerBrand,
  rankingProductLimit,
  rankingShoppingCandidates,
  rankingShoppingCards,
  type ShoppingBrand,
} from "@/lib/ranking-shopping";
import {
  rankingAdPriorityColumn,
  shoppingAdSettingsTable,
} from "@/lib/shopping-ad-settings";
import { supabase } from "@/lib/supabase/browser";
import { todayJapan } from "@/lib/utils";
import { RankingProductSearch } from "./ranking-product-search";
import { ProductCard, YahooShoppingCredit } from "./shopping-product-card";

const storeNames = {
  yahoo: "Yahoo!ショッピング",
  rakuten: "楽天市場",
  satofull: "ふるさと納税",
  minsaka: "みんなの酒屋",
};

export function BrandShoppingProducts({
  brand,
  brewery,
}: {
  brand: string;
  brewery?: string;
}) {
  const brands = useMemo(() => [brand], [brand]);
  return <ShoppingProducts brands={brands} brewery={brewery} />;
}

export function BreweryShoppingProducts({
  brewery,
  brands,
}: {
  brewery: string;
  brands: readonly Pick<Brand, "id" | "name" | "registration_status">[];
}) {
  const approved = useMemo(
    () => [
      ...new Set(
        brands
          .filter((brand) => brand.registration_status === "approved")
          .map((brand) => brand.name),
      ),
    ],
    [brands],
  );
  if (!approved.length) return null;
  return <ShoppingProducts brands={approved} brewery={brewery} grouped />;
}

export function RankingShoppingProducts({
  brands,
}: {
  brands: readonly ShoppingBrand[];
}) {
  const [deprioritized, setDeprioritized] = useState<string[]>();
  const day = todayJapan();
  useEffect(() => {
    const controller = new AbortController();
    const local = process.env.NODE_ENV === "development";
    const column = rankingAdPriorityColumn(local);
    void (async () => {
      const db = await supabase();
      if (!db || controller.signal.aborted) return;
      const { data, error } = await db
        .from(shoppingAdSettingsTable)
        .select(column)
        .eq("singleton", true)
        .abortSignal(controller.signal)
        .single();
      if (!error && !controller.signal.aborted) setDeprioritized(data[column]);
    })().catch(() => undefined);
    return () => controller.abort();
  }, []);

  const ranking = useMemo(() => {
    if (!deprioritized) return;
    const candidates = rankingShoppingCandidates(brands, deprioritized, day);
    return {
      names: candidates.map(({ name }) => name),
      breweries: new Map(
        candidates.map(({ name, brewery }) => [name, brewery]),
      ),
      lowerPriority: new Set(deprioritized.map(normalizeShoppingText)),
    };
  }, [brands, day, deprioritized]);

  if (!ranking) return null;
  return <ShoppingProducts brands={ranking.names} ranking={ranking} />;
}

type ProductGroup = {
  brand: string;
  products: ShoppingProduct[];
};

type ProductResult = {
  stores: ShoppingStore[];
  store: ShoppingStore | null;
  groups: ProductGroup[];
  gifts: ProductGroup[];
  minsaka: ProductGroup[];
  brands: readonly string[];
  brewery?: string;
  requestedStore?: ShoppingStore;
  searchedBrand?: ShoppingBrand;
};

type RankingCard = ReturnType<typeof rankingShoppingCards>[number];

function rankingCardKey({ brand, product }: RankingCard) {
  return JSON.stringify([brand, product.id]);
}

function unshownRankingCards(
  groups: ProductGroup[],
  lowerPriority: ReadonlySet<string>,
  visible: RankingCard[],
) {
  const shown = new Set(visible.map(rankingCardKey));
  return rankingShoppingCards(groups, lowerPriority, Infinity).filter(
    (card) => !shown.has(rankingCardKey(card)),
  );
}

function ShoppingProducts({
  brands,
  brewery,
  grouped = false,
  ranking,
}: {
  brands: readonly string[];
  brewery?: string;
  grouped?: boolean;
  ranking?: {
    breweries: ReadonlyMap<string, string | undefined>;
    lowerPriority: ReadonlySet<string>;
  };
}) {
  const titleId = useId();
  const [selectedStore, setSelectedStore] = useState<ShoppingStore>();
  const [showGifts, setShowGifts] = useState(false);
  const [searchedBrand, setSearchedBrand] = useState<ShoppingBrand>();
  const [searchFailed, setSearchFailed] = useState(false);
  const [detailProductLimit, setDetailProductLimit] = useState(
    shoppingProductPageSize,
  );
  const [result, setResult] = useState<ProductResult>();
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [more, setMore] = useState<{
    source: ProductResult;
    groups: ProductGroup[];
    minsaka: ProductGroup[];
    cards: RankingCard[];
    failed: boolean;
  }>();
  const [loadingMore, setLoadingMore] = useState(false);
  const moreRequest = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setSearchFailed(false);
    setDetailProductLimit(shoppingProductPageSize);
    setLoadingProducts(true);
    setLoadingMore(false);
    setMore(undefined);
    void (async () => {
      let groups: ProductGroup[] = [];
      let gifts: ProductGroup[] = [];
      let minsaka: ProductGroup[] = [];
      const names = searchedBrand ? [searchedBrand.name] : brands;
      // The availability check keeps brand search available even when the ranking is empty.
      for (const brand of names.length ? names : [""]) {
        if (
          !searchedBrand &&
          ranking?.lowerPriority.has(normalizeShoppingText(brand)) &&
          groups.reduce(
            (count, { products }) =>
              count +
              Math.min(products.length, rankingPreferredProductsPerBrand),
            0,
          ) >= rankingProductLimit
        )
          break;
        const params = new URLSearchParams({ brand });
        params.set("include", "satofull");
        params.append("include", "minsaka");
        const brandBrewery = searchedBrand
          ? searchedBrand.brewery
          : (ranking?.breweries.get(brand) ?? brewery);
        if (brandBrewery) params.set("brewery", brandBrewery);
        if (!brand) params.set("scope", "availability");
        else if (grouped || (searchedBrand && brandBrewery))
          params.set("scope", "brewery");
        if (!ranking) params.set("view", "detail");
        if (selectedStore) params.set("store", selectedStore);
        const response = await fetch("/api/shopping/products?" + params, {
          signal: controller.signal,
        });
        const {
          stores,
          store,
          products,
          satofullProducts,
          minsakaProducts,
        }: ShoppingProductsResult = await response.json();
        if (controller.signal.aborted) return;
        groups = store && brand ? [...groups, { brand, products }] : [];
        if (brand && minsakaProducts?.length)
          minsaka = [...minsaka, { brand, products: minsakaProducts }];
        if (
          store &&
          brand &&
          store !== "satofull" &&
          stores.includes("satofull")
        )
          gifts = [...gifts, { brand, products: satofullProducts ?? [] }];
        setResult({
          stores,
          store,
          groups,
          gifts,
          minsaka,
          brands,
          brewery,
          requestedStore: selectedStore,
          searchedBrand,
        });
        if (searchedBrand && !response.ok) setSearchFailed(true);
        if (
          !store ||
          (ranking &&
            groups.filter(({ products }) => products.length > 0).length >=
              rankingProductLimit)
        )
          break;
      }
    })()
      .catch(() => {
        if (searchedBrand && !controller.signal.aborted) setSearchFailed(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingProducts(false);
      });
    return () => {
      controller.abort();
      moreRequest.current?.abort();
      moreRequest.current = null;
    };
  }, [brands, brewery, grouped, ranking, selectedStore, searchedBrand]);

  if (!result?.store || !result.stores.length) return null;
  const showingCurrentSearch =
    result.requestedStore === selectedStore &&
    result.brands === brands &&
    result.brewery === brewery &&
    result.searchedBrand === searchedBrand;
  const primaryStore = showingCurrentSearch
    ? result.store
    : (selectedStore ?? result.store);
  const hasGifts =
    showingCurrentSearch &&
    result.gifts.some(({ products }) => products.length > 0);
  const onlyGifts =
    hasGifts &&
    !loadingProducts &&
    (grouped || ranking) &&
    !result.groups.some(({ products }) => products.length > 0);
  const stores = result.stores.filter((choice) =>
    choice === "minsaka"
      ? primaryStore === "minsaka"
      : choice === "satofull"
        ? hasGifts || primaryStore === "satofull"
        : !onlyGifts || choice !== primaryStore,
  );
  const store =
    (showGifts || onlyGifts) && hasGifts ? "satofull" : primaryStore;
  const isGift = store === "satofull";
  const itemName = isGift ? "返礼品" : "商品";
  const currentGroups = !showingCurrentSearch
    ? []
    : isGift && hasGifts
      ? result.gifts
      : result.groups;
  const availableGroups = grouped
    ? currentGroups.filter(({ products }) => products.length > 0)
    : currentGroups;
  const groups = ranking
    ? availableGroups
    : availableGroups.map(({ brand, products }) => ({
        brand,
        products: products.slice(0, detailProductLimit),
      }));
  const canExpandDetails =
    !ranking &&
    availableGroups.some(
      ({ products }) => products.length > detailProductLimit,
    );
  const rankingCards =
    ranking &&
    !searchedBrand &&
    rankingShoppingCards(groups, ranking.lowerPriority);
  const currentMore =
    showingCurrentSearch && more?.source === result ? more : undefined;
  const featured = showingCurrentSearch
    ? rankingShoppingCards(
        currentMore?.minsaka ?? result.minsaka,
        ranking?.lowerPriority ?? new Set<string>(),
      ).filter(
        ({ product }, index, cards) =>
          cards.findIndex((card) => card.product.id === product.id) === index,
      )
    : [];
  const visibleCards = currentMore?.cards ?? rankingCards;
  const loadedGroups = currentMore?.groups ?? groups;
  const loadedBrands = new Set(loadedGroups.map(({ brand }) => brand));
  const pendingBrands = brands.filter((brand) => !loadedBrands.has(brand));
  const canLoadMore =
    ranking &&
    showingCurrentSearch &&
    visibleCards &&
    visibleCards.length > 0 &&
    !loadingProducts &&
    (pendingBrands.length > 0 ||
      unshownRankingCards(loadedGroups, ranking.lowerPriority, visibleCards)
        .length > 0);

  async function loadMore() {
    if (
      !canLoadMore ||
      !ranking ||
      !result ||
      !visibleCards ||
      moreRequest.current
    )
      return;
    const controller = new AbortController();
    moreRequest.current = controller;
    setLoadingMore(true);
    const nextGroups = [...loadedGroups];
    const minsaka = [...(currentMore?.minsaka ?? result.minsaka)];
    const lowerPriority = ranking.lowerPriority;
    let nextCards = unshownRankingCards(
      nextGroups,
      lowerPriority,
      visibleCards,
    );
    let failed = false;
    try {
      for (const brand of pendingBrands) {
        if (nextCards.length >= rankingProductLimit) break;
        const params = new URLSearchParams({ brand, store });
        params.append("include", "minsaka");
        const brandBrewery = ranking.breweries.get(brand);
        if (brandBrewery) params.set("brewery", brandBrewery);
        const response = await fetch("/api/shopping/products?" + params, {
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("商品を取得できませんでした");
        const data: ShoppingProductsResult = await response.json();
        if (data.store !== store) throw new Error("通販サイトが利用できません");
        nextGroups.push({ brand, products: data.products });
        if (data.minsakaProducts?.length)
          minsaka.push({ brand, products: data.minsakaProducts });
        nextCards = unshownRankingCards(
          nextGroups,
          lowerPriority,
          visibleCards,
        );
      }
    } catch {
      failed = true;
    } finally {
      if (!controller.signal.aborted) {
        setMore({
          source: result,
          groups: nextGroups,
          minsaka,
          cards: [...visibleCards, ...nextCards.slice(0, rankingProductLimit)],
          failed,
        });
        moreRequest.current = null;
        setLoadingMore(false);
      }
    }
  }

  const hasProducts = visibleCards
    ? visibleCards.length > 0
    : groups.some(({ products }) => products.length > 0);
  const isAffiliate = visibleCards
    ? visibleCards.some(({ product }) => product.affiliate)
    : groups.some(({ products }) =>
        products.some(({ affiliate }) => affiliate),
      );
  const hasFeatured = featured.length > 0;
  const onlyFeatured = !hasProducts && stores.length === 1 && hasFeatured;
  if (
    !hasProducts &&
    !hasFeatured &&
    stores.length === 1 &&
    (grouped || ((isGift || store === "minsaka") && !ranking))
  )
    return null;

  const storeHeading = (
    <div className="shopping-product-heading">
      <h2 id={hasFeatured ? undefined : titleId}>
        {isGift ? "さとふるの返礼品" : storeNames[store] + "の商品"}
      </h2>
      {isAffiliate && <span>広告</span>}
    </div>
  );
  return (
    <section className="master-related-section" aria-labelledby={titleId}>
      {hasFeatured ? (
        <div className="shopping-product-heading">
          <h2 id={titleId}>みんなの酒屋の商品</h2>
          <span>広告</span>
        </div>
      ) : (
        storeHeading
      )}
      {ranking && (
        <RankingProductSearch
          selected={searchedBrand}
          onSelect={setSearchedBrand}
        />
      )}
      {hasFeatured && (
        <ul className="master-related-cards shopping-product-cards">
          {featured.map(({ brand, product }) => (
            <ProductCard
              key={product.id}
              brand={brand}
              store="minsaka"
              product={product}
            />
          ))}
        </ul>
      )}
      {hasFeatured && !onlyFeatured && storeHeading}
      {stores.length > 1 && (
        <div
          className="shopping-store-picker"
          role="group"
          aria-label="商品・返礼品の切り替え"
        >
          {stores.map((choice) => (
            <button
              key={choice}
              type="button"
              className={
                choice === store ? "button small" : "button small ghost"
              }
              aria-pressed={choice === store}
              onClick={() => {
                if (choice === store) return;
                moreRequest.current?.abort();
                moreRequest.current = null;
                setLoadingMore(false);
                setMore(undefined);
                setDetailProductLimit(shoppingProductPageSize);
                setShowGifts(choice === "satofull");
                if (choice !== "satofull" && choice !== primaryStore)
                  setSelectedStore(choice);
              }}
            >
              {ranking && choice === "yahoo" ? "日本酒" : storeNames[choice]}
            </button>
          ))}
        </div>
      )}
      {onlyFeatured ? null : searchedBrand && !hasProducts ? (
        <p role="status">
          {searchFailed
            ? `${itemName}を検索できませんでした。`
            : !showingCurrentSearch
              ? `${searchedBrand.name}の${itemName}を検索しています…`
              : `${searchedBrand.name}の${itemName}が見つかりませんでした。`}
        </p>
      ) : visibleCards ? (
        <ul className="master-related-cards shopping-product-cards">
          {visibleCards.map(({ brand, product }) => (
            <ProductCard
              key={rankingCardKey({ brand, product })}
              brand={brand}
              store={store}
              product={product}
            />
          ))}
        </ul>
      ) : (
        <div className={grouped ? "shopping-brand-groups" : undefined}>
          {groups.map(({ brand, products }) => (
            <div key={brand}>
              <ProductCards
                brand={brand}
                brewery={searchedBrand?.brewery ?? brewery}
                store={store}
                products={products}
              />
            </div>
          ))}
        </div>
      )}
      {(canLoadMore || canExpandDetails) && (
        <div className="shopping-products-more">
          <button
            type="button"
            className="button small ghost"
            disabled={loadingMore}
            onClick={() => {
              if (ranking) void loadMore();
              else
                setDetailProductLimit(
                  (limit) => limit + shoppingProductPageSize,
                );
            }}
          >
            {loadingMore ? "読み込んでいます…" : "もっと見る"}
          </button>
          {currentMore?.failed && (
            <p role="status">
              {itemName}を追加できませんでした。もう一度お試しください。
            </p>
          )}
        </div>
      )}
      {hasProducts && (store === "yahoo" || store === "rakuten") && (
        <p className="shopping-product-credit">
          {store === "rakuten" ? (
            <a href="https://developers.rakuten.com/" target="_blank">
              Supported by Rakuten Developers
            </a>
          ) : (
            <YahooShoppingCredit />
          )}
        </p>
      )}
    </section>
  );
}

function ProductCards({
  brand,
  brewery,
  store,
  products,
}: {
  brand: string;
  brewery?: string;
  store: ShoppingStore;
  products: ShoppingProduct[];
}) {
  if (!products.length) {
    if (store === "satofull" || store === "minsaka") return null;
    const search = encodeURIComponent(
      [brand, brewery].filter(Boolean).join(" "),
    );
    const searchUrl =
      store === "rakuten"
        ? `https://search.rakuten.co.jp/search/mall/${search}/100337/`
        : `https://shopping.yahoo.co.jp/search/${search}/1359/`;
    return (
      <a
        className="button small ghost"
        href={searchUrl}
        target="_blank"
        rel="noopener"
      >
        {storeNames[store]}で探す
        <ExternalLink size={15} aria-hidden="true" />
      </a>
    );
  }
  return (
    <ul className="master-related-cards shopping-product-cards">
      {products.map((product) => (
        <ProductCard
          key={product.id}
          brand={brand}
          store={store}
          product={product}
        />
      ))}
    </ul>
  );
}
