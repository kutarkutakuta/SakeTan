"use client";

import { ExternalLink } from "lucide-react";
import { useEffect, useId, useState, type ReactNode } from "react";
import type { Brand } from "@/lib/types";
import type {
  ShoppingProductsResult,
  ShoppingStore,
} from "@/lib/shopping-product-search";

const yen = new Intl.NumberFormat("ja-JP", {
  style: "currency",
  currency: "JPY",
});

const storeNames = { yahoo: "Yahoo!ショッピング", rakuten: "楽天市場" };

export function BrandShoppingProducts({
  brand,
  brewery,
  brandPicker,
  scope,
}: {
  brand: string;
  brewery?: string;
  brandPicker?: ReactNode;
  scope?: "brewery";
}) {
  const titleId = useId();
  const [selectedStore, setSelectedStore] = useState<ShoppingStore>();
  const [result, setResult] = useState<
    ShoppingProductsResult & { query: string }
  >();
  const params = new URLSearchParams({ brand });
  if (brewery) params.set("brewery", brewery);
  if (scope) params.set("scope", scope);
  if (selectedStore) params.set("store", selectedStore);
  const query = params.toString();
  const products = result?.query === query ? result.products : [];

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/shopping/products?" + query, {
      signal: controller.signal,
    })
      .then(async (response) => {
        const result: ShoppingProductsResult = await response.json();
        if (!controller.signal.aborted) setResult({ ...result, query });
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [query]);

  if (!result?.store || !result.stores.length) return null;
  const store =
    result.query === query ? result.store : (selectedStore ?? result.store);
  const storeName = storeNames[store];
  const search = encodeURIComponent([brand, brewery].filter(Boolean).join(" "));
  const searchUrl =
    store === "rakuten"
      ? `https://search.rakuten.co.jp/search/mall/${search}/100337/`
      : `https://shopping.yahoo.co.jp/search/${search}/1359/`;

  return (
    <section className="master-related-section" aria-labelledby={titleId}>
      <div className="shopping-product-heading">
        <h2 id={titleId}>{storeName}の商品</h2>
        {products.some((product) => product.affiliate) && (
          <span>広告・アフィリエイトリンク</span>
        )}
      </div>
      {brandPicker}
      {result.stores.length > 1 && (
        <div
          className="shopping-store-picker"
          role="group"
          aria-label="通販サイト"
        >
          {result.stores.map((choice) => (
            <button
              key={choice}
              type="button"
              className={
                choice === store ? "button small" : "button small ghost"
              }
              aria-pressed={choice === store}
              onClick={() => {
                if (choice !== store) setSelectedStore(choice);
              }}
            >
              {storeNames[choice]}
            </button>
          ))}
        </div>
      )}
      {products.length ? (
        <>
          <ul className="master-related-cards shopping-product-cards">
            {products.map((product) => (
              <li key={product.id}>
                <a
                  href={product.url}
                  target="_blank"
                  rel={product.affiliate ? "sponsored noopener" : "noopener"}
                >
                  {product.image && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={product.image}
                      alt=""
                      width={56}
                      height={56}
                      loading="lazy"
                    />
                  )}
                  <span className="shopping-product-info">
                    <span className="shopping-product-name">
                      {product.name}
                    </span>
                    {product.price !== undefined && (
                      <span className="shopping-product-price">
                        {yen.format(product.price)}
                      </span>
                    )}
                  </span>
                  <ExternalLink size={15} aria-hidden="true" />
                </a>
              </li>
            ))}
          </ul>
          <p className="shopping-product-credit">
            {store === "rakuten" ? (
              <a href="https://developers.rakuten.com/" target="_blank">
                Supported by Rakuten Developers
              </a>
            ) : (
              <span style={{ margin: "15px 15px 15px 15px" }}>
                <a href="https://developer.yahoo.co.jp/sitemap/">
                  Webサービス by Yahoo! JAPAN
                </a>
              </span>
            )}
          </p>
        </>
      ) : (
        <a
          className="button small ghost"
          href={searchUrl}
          target="_blank"
          rel="noopener"
        >
          {storeName}で探す
          <ExternalLink size={15} aria-hidden="true" />
        </a>
      )}
    </section>
  );
}

export function BreweryShoppingProducts({
  brewery,
  brands,
}: {
  brewery: string;
  brands: readonly Pick<Brand, "id" | "name" | "registration_status">[];
}) {
  const [selectedId, setSelectedId] = useState("");
  const choices = brands.filter(
    (brand) => brand.registration_status === "approved",
  );
  const selected =
    choices.find((brand) => brand.id === selectedId) ?? choices[0];
  if (!selected) return null;

  return (
    <BrandShoppingProducts
      brand={selected.name}
      brewery={brewery}
      scope="brewery"
      brandPicker={
        choices.length > 1 && (
          <label className="shopping-product-picker">
            <span>銘柄</span>
            <select
              value={selected.id}
              onChange={(event) => setSelectedId(event.target.value)}
            >
              {choices.map((brand) => (
                <option key={brand.id} value={brand.id}>
                  {brand.name}
                </option>
              ))}
            </select>
          </label>
        )
      }
    />
  );
}
