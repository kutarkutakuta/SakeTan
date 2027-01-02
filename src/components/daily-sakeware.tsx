"use client";

import { useEffect, useId, useState } from "react";
import type { LedgerBanners } from "@/lib/ledger-banner";
import {
  shoppingProductPageSize,
  type ShoppingProduct,
  type ShoppingProductsResult,
} from "@/lib/shopping-product-search";
import { todayJapan } from "@/lib/utils";
import { ProductCard, YahooShoppingCredit } from "./shopping-product-card";

type LedgerScope = "ledger" | "banner";

function useLedgerAds(scope: LedgerScope | null) {
  const [result, setResult] = useState<{
    scope: LedgerScope;
    day: string;
    products: ShoppingProduct[];
    banners?: LedgerBanners;
  }>();

  useEffect(() => {
    if (!scope) return;
    const currentScope = scope;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      const day = todayJapan();
      let items: ShoppingProduct[] = [];
      let banners: LedgerBanners | undefined;
      try {
        const response = await fetch(
          "/api/shopping/products?store=yahoo&scope=" + currentScope,
          {
            signal: controller.signal,
          },
        );
        if (response.ok) {
          const data: ShoppingProductsResult = await response.json();
          banners = data.banners;
          if (data.store === "yahoo") items = data.products;
        }
      } catch {
        // Keep the ledger usable if the optional product feed is unavailable.
      }
      if (controller.signal.aborted) return;
      setResult({ scope: currentScope, day, products: items, banners });
      if (currentScope === "banner") return;
      const midnight = Date.parse(day + "T00:00:00+09:00") + 86_400_000;
      timer = setTimeout(load, Math.max(0, midnight - Date.now()));
    }
    void load();
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [scope]);

  return result?.scope === scope ? result : undefined;
}

export function usePublicLedgerAds(count: number) {
  const result = useLedgerAds(
    count >= 20 ? "ledger" : count >= 10 ? "banner" : null,
  );
  return {
    10: result && <MinsakaBanner banners={result.banners} />,
    20: result?.products.length ? (
      <SakewareCards key={result.day} products={result.products} />
    ) : null,
  };
}

function MinsakaBanner({ banners }: { banners?: LedgerBanners }) {
  const [wide, setWide] = useState<boolean>();
  const [failed, setFailed] = useState<string>();
  useEffect(() => {
    const media = window.matchMedia("(min-width: 800px)");
    const update = () => setWide(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  if (wide === undefined) return null;
  const desktop = wide && banners?.desktop;
  const banner = desktop || banners?.mobile;
  const preview = process.env.NODE_ENV === "development" && !banners;
  if (!preview && (!banner || failed === banner.src)) return null;
  return (
    <aside className="ledger-minsaka-banner" aria-label="みんなの酒屋の広告">
      <p>
        全国の酒蔵から、蔵元直送で。<span>広告</span>
      </p>
      {banner ? (
        <a href={banner.href} target="_blank" rel="sponsored nofollow noopener">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            key={banner.src}
            src={banner.src}
            alt="みんなの酒屋"
            width={desktop ? 728 : 320}
            height={desktop ? 90 : 100}
            onError={() => setFailed(banner.src)}
          />
        </a>
      ) : (
        <BannerPreview wide={wide} />
      )}
    </aside>
  );
}

function BannerPreview({ wide }: { wide: boolean }) {
  const width = wide ? 728 : 320;
  const height = wide ? 90 : 100;
  return (
    <svg
      role="img"
      aria-label="みんなの酒屋の仮バナー"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      style={{ maxWidth: "100%", height: "auto", minWidth: 0 }}
    >
      <rect width={width} height={height} fill="white" />
      <g transform={wide ? "translate(181 5)" : "translate(14 18) scale(.8)"}>
        <path
          fill="#d99405"
          d="M40 1C37 11 26 21 26 32a14 14 0 0 0 28 0C54 21 43 11 40 1Z"
        />
        <path
          fill="none"
          stroke="#233885"
          strokeWidth="5"
          strokeLinecap="round"
          d="M18 18a35 35 0 1 0 44 0M18 31a23 23 0 1 0 44 0"
        />
        <text
          x="94"
          y="60"
          fill="#211916"
          fontFamily="var(--font-display)"
          fontSize="46"
          fontWeight="700"
          letterSpacing="-2"
        >
          みんなの酒屋
        </text>
      </g>
    </svg>
  );
}

export function MyLedgerAds() {
  const result = useLedgerAds("ledger");
  if (!result) return null;
  return (
    <>
      <MinsakaBanner banners={result.banners} />
      <SakewareCards key={result.day} products={result.products} />
    </>
  );
}

function SakewareCards({ products }: { products: ShoppingProduct[] }) {
  const titleId = useId();
  const productsId = useId();
  const [limit, setLimit] = useState(shoppingProductPageSize);
  if (!products.length) return null;
  return (
    <section
      className="master-related-section daily-sakeware"
      aria-labelledby={titleId}
    >
      <div className="shopping-product-heading">
        <h2 id={titleId}>今日の酒器</h2>
        {products.some(({ affiliate }) => affiliate) && <span>広告</span>}
      </div>
      <ul id={productsId} className="master-related-cards shopping-product-cards">
        {products.slice(0, limit).map((product) => (
          <ProductCard key={product.id} store="yahoo" product={product} />
        ))}
      </ul>
      {limit < products.length && (
        <div className="shopping-products-more">
          <button
            type="button"
            className="button small ghost"
            aria-controls={productsId}
            onClick={() =>
              setLimit((current) => current + shoppingProductPageSize)
            }
          >
            もっと見る
          </button>
        </div>
      )}
      <p className="shopping-product-credit">
        <YahooShoppingCredit />
      </p>
    </section>
  );
}
