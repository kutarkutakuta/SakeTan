"use client";

import {
  useBackdropDismiss,
  useModalDialog,
} from "@/components/use-modal-dialog";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { MapPin, Star, X } from "lucide-react";
import { BrandCardArt } from "@/components/brand-card-art";
import { ToastOnMount } from "@/components/toast-provider";
import { prefectures } from "@/lib/brand-index";
import { errorMessage, fetchJson } from "@/lib/client";
import type { MapRegion } from "@/lib/map-view";
import type { Brand } from "@/lib/types";

export type ExplorePickerMode = "popular" | "region";

export function ExplorePickerButtons({
  className,
  onOpen,
  showPopular = true,
  children,
}: {
  className: string;
  onOpen: (mode: ExplorePickerMode) => void;
  showPopular?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className={`explore-picker-buttons ${className}`}>
      {showPopular && (
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => onOpen("popular")}
        >
          <Star size={16} aria-hidden="true" />
          <span>
            人気銘柄<span className="picker-label-suffix">から</span>
          </span>
        </button>
      )}
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => onOpen("region")}
      >
        <MapPin size={16} aria-hidden="true" />
        <span>
          地域<span className="picker-label-suffix">から</span>
        </span>
      </button>
      {children}
    </div>
  );
}

export function ExplorePicker({
  mode,
  region,
  onClose,
  onBrand,
  onRegion,
  directory = false,
}: {
  mode: ExplorePickerMode | null;
  region?: MapRegion;
  onClose: () => void;
  onBrand: (brand: Brand) => void;
  onRegion: (region?: MapRegion) => void;
  directory?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [prefecture, setPrefecture] = useState("");
  const [query, setQuery] = useState("");
  const [brands, setBrands] = useState<Brand[]>();
  const [citiesByPrefecture, setCitiesByPrefecture] = useState<
    Record<string, string[]>
  >({});
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const cities = citiesByPrefecture[prefecture];

  useEffect(() => {
    if (mode !== "region") return;
    setPrefecture(region?.prefecture ?? "");
    setQuery("");
  }, [mode, region]);

  useModalDialog(ref, { open: Boolean(mode) });
  const backdrop = useBackdropDismiss(close);

  useEffect(() => {
    if (!mode || (mode === "popular" ? brands : !prefecture || cities)) return;
    const controller = new AbortController();
    setError("");
    const params = new URLSearchParams();
    if (mode === "region") {
      params.set("prefecture", prefecture);
      if (directory) params.set("directory", "1");
    }
    const query = params.size ? "?" + params : "";
    void fetchJson<{ brands?: Brand[]; cities?: string[] }>(
      "/api/explore-options" + query,
      { signal: controller.signal },
      "候補を読み込めませんでした",
    )
      .then((data) => {
        if (controller.signal.aborted) return;
        if (mode === "popular") setBrands(data.brands ?? []);
        else
          setCitiesByPrefecture((current) => ({
            ...current,
            [prefecture]: data.cities ?? [],
          }));
      })
      .catch((reason) => {
        if (!controller.signal.aborted)
          setError(errorMessage(reason, "候補を読み込めませんでした"));
      });
    return () => controller.abort();
  }, [mode, prefecture, brands, cities, retry, directory]);

  function close() {
    ref.current?.close();
    setPrefecture(region?.prefecture ?? "");
    setQuery("");
    setError("");
    onClose();
  }

  if (!mode) return null;

  const filteredCities = cities?.filter((city) =>
    city.includes(query.trim().normalize("NFKC")),
  );

  return (
    <dialog
      ref={ref}
      className="shop-copy-overlay"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      {...backdrop}
    >
      <section
        className={`shop-copy-dialog explore-picker explore-picker-${mode}`}
      >
        <div className="shop-copy-handle" aria-hidden="true" />
        <header className="shop-copy-head">
          <h2 id={titleId}>
            {mode === "popular" ? "人気銘柄から探す" : "地域から探す"}
          </h2>
          <button
            type="button"
            className="shop-copy-close"
            aria-label="閉じる"
            onClick={close}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </header>
        {mode === "popular" && (
          <>
            {brands && (
              <ul className="explore-popular-brands">
                {brands.map((brand) => (
                  <li key={brand.id}>
                    <button
                      type="button"
                      onClick={() => {
                        close();
                        onBrand(brand);
                      }}
                    >
                      <BrandCardArt brewery={brand.breweries} />
                      {brand.name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {brands?.length === 0 && (
              <p className="muted">表示できる人気銘柄がありません。</p>
            )}
            <a className="inline-link" href="/brands">
              銘柄一覧へ
            </a>
          </>
        )}
        {mode === "region" && (
          <>
            <label>
              都道府県
              <select
                value={prefecture}
                onChange={(event) => {
                  setPrefecture(event.target.value);
                  setQuery("");
                  setError("");
                }}
              >
                <option value="">都道府県を選ぶ</option>
                {prefectures.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
            {prefecture && (
              <>
                <label>
                  市区町村
                  <input
                    type="search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="市区町村名で絞り込む"
                    onKeyDown={(event) => {
                      if (
                        event.key !== "Enter" ||
                        event.nativeEvent.isComposing
                      )
                        return;
                      const input = query.trim().normalize("NFKC");
                      if (!input) return;
                      const city =
                        filteredCities?.find((name) => name === input) ??
                        (filteredCities?.length === 1
                          ? filteredCities[0]
                          : undefined);
                      if (city) {
                        close();
                        onRegion({ prefecture, city });
                      }
                    }}
                  />
                </label>
                {filteredCities &&
                  (filteredCities.length ? (
                    <div
                      className="filter-links explore-city-options"
                      role="group"
                      aria-label="市区町村の候補"
                    >
                      {filteredCities.map((city) => (
                        <button
                          key={city}
                          type="button"
                          aria-pressed={
                            region?.prefecture === prefecture &&
                            region.city === city
                          }
                          onClick={() => {
                            close();
                            onRegion({ prefecture, city });
                          }}
                        >
                          {city}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="muted">該当する市区町村がありません。</p>
                  ))}
              </>
            )}
            <div className="explore-region-actions">
              {prefecture && (
                <button
                  className="button small"
                  type="button"
                  onClick={() => {
                    close();
                    onRegion({ prefecture });
                  }}
                >
                  {prefecture}全体を表示
                </button>
              )}
            </div>
          </>
        )}
        {error ? (
          <div>
            <ToastOnMount message={error} tone="error" />
            <button
              className="inline-link"
              type="button"
              onClick={() => setRetry((value) => value + 1)}
            >
              再読み込み
            </button>
          </div>
        ) : (
          (mode === "popular"
            ? !brands
            : mode === "region" && prefecture && !cities) && (
            <p className="muted" role="status">
              候補を読み込んでいます…
            </p>
          )
        )}
      </section>
    </dialog>
  );
}
