"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ChevronRight, Search, X } from "lucide-react";
import { fetchJson } from "@/lib/client";
import type { ShoppingBrand } from "@/lib/ranking-shopping";
import type { Brand } from "@/lib/types";

export function RankingProductSearch({
  selected,
  onSelect,
}: {
  selected?: ShoppingBrand;
  onSelect: (brand: ShoppingBrand | undefined) => void;
}) {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [composing, setComposing] = useState(false);
  const [result, setResult] = useState<{
    query: string;
    brands: Brand[];
    failed?: boolean;
  }>();
  const input = useRef<HTMLInputElement>(null);
  const suggestions = useRef<HTMLDivElement>(null);
  const suggestionsId = useId();
  const query = text.trim();
  const searchQuery = open && !composing ? query : "";
  const current = result?.query === searchQuery ? result : undefined;

  useEffect(() => {
    if (!searchQuery) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({ q: searchQuery, scope: "brands" });
      void fetchJson<{ brands: Brand[] }>(
        `/api/search?${params}`,
        { signal: controller.signal },
        "銘柄を検索できませんでした。",
      )
        .then(({ brands }) => {
          if (controller.signal.aborted) return;
          setResult({
            query: searchQuery,
            brands: brands
              .filter(
                (brand) =>
                  brand.registration_status === "approved" &&
                  brand.is_active !== false,
              )
              .slice(0, 8),
          });
        })
        .catch(() => {
          if (!controller.signal.aborted)
            setResult({ query: searchQuery, brands: [], failed: true });
        });
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery]);

  function closeSuggestions() {
    input.current?.focus();
    setOpen(false);
  }

  function choose(brand: Brand) {
    closeSuggestions();
    setText(brand.name);
    onSelect({
      name: brand.name,
      brewery: brand.breweries?.name ?? brand.brewery_name ?? undefined,
    });
  }

  return (
    <div className="shun-product-search">
      <div
        className="searchbox shop-brand-search shun-product-searchbox"
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget))
            setOpen(false);
        }}
        onKeyDown={(event) => {
          if (
            !searchQuery ||
            composing ||
            event.nativeEvent.isComposing ||
            event.nativeEvent.keyCode === 229
          )
            return;
          if (event.key === "Escape") {
            event.preventDefault();
            closeSuggestions();
            return;
          }
          if (
            event.key === "Enter" &&
            event.target === input.current &&
            current?.brands.length === 1
          ) {
            event.preventDefault();
            choose(current.brands[0]);
            return;
          }
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          const options = [
            ...(suggestions.current?.querySelectorAll<HTMLButtonElement>(
              "button.search-result",
            ) ?? []),
          ];
          if (!options.length) return;
          event.preventDefault();
          const index = options.findIndex((option) => option === event.target);
          const next =
            event.key === "ArrowDown"
              ? index + 1
              : index < 0
                ? options.length - 1
                : index - 1;
          if (next < 0) input.current?.focus();
          else options[Math.min(next, options.length - 1)].focus();
        }}
      >
        <Search size={19} aria-hidden="true" />
        <input
          ref={input}
          type="text"
          aria-label="商品を探す銘柄"
          aria-controls={searchQuery ? suggestionsId : undefined}
          placeholder="銘柄名・読みで商品を探す"
          maxLength={80}
          value={text}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={() => setComposing(false)}
          onChange={(event) => {
            setText(event.target.value);
            setOpen(true);
          }}
        />
        {text && !selected && (
          <button
            type="button"
            aria-label="検索をクリア"
            onClick={() => {
              setText("");
              input.current?.focus();
            }}
          >
            <X size={18} aria-hidden="true" />
          </button>
        )}
        {searchQuery && (
          <div
            ref={suggestions}
            id={suggestionsId}
            className="search-results directory-brand-suggestions"
            role="region"
            aria-label="銘柄候補"
          >
            <div className="directory-brand-suggestions-head">
              <h3>銘柄候補</h3>
              <button
                type="button"
                className="directory-brand-suggestions-close"
                onClick={closeSuggestions}
                aria-label="銘柄候補を閉じる"
              >
                <X size={16} aria-hidden="true" />
                閉じる
              </button>
            </div>
            {current?.brands.length ? (
              current.brands.map((brand) => (
                <button
                  key={brand.id}
                  type="button"
                  className="search-result"
                  onClick={() => choose(brand)}
                >
                  <span className="search-result-copy">
                    <strong>{brand.name}</strong>
                    <small>{brand.breweries?.name ?? brand.brewery_name}</small>
                  </span>
                  <ChevronRight
                    className="search-result-arrow"
                    size={16}
                    aria-hidden="true"
                  />
                </button>
              ))
            ) : (
              <p className="hint" role="status">
                {current?.failed
                  ? "銘柄を検索できませんでした。"
                  : current
                    ? "銘柄が見つかりませんでした。"
                    : "銘柄を検索しています…"}
              </p>
            )}
          </div>
        )}
      </div>
      {selected && (
        <button
          type="button"
          className="inline-link"
          onClick={() => {
            setText("");
            setOpen(false);
            onSelect(undefined);
          }}
        >
          銘柄指定を解除
        </button>
      )}
    </div>
  );
}
