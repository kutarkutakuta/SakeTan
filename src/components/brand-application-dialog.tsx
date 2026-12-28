"use client";
import { useEffect, useId, useRef, useState } from "react";
import { X } from "lucide-react";
import { instagramPermalink } from "@/lib/social-links";
import { errorMessage, fetchJson, mutate } from "@/lib/client";
import { prioritizeBrewerySearchResults } from "@/lib/brewery-search";
import type { Brand, Brewery } from "@/lib/types";
import { useBackdropDismiss, useModalDialog } from "./use-modal-dialog";
import {
  InstagramPostDetails,
  type InstagramBrandRequest,
} from "./instagram-brand-dialog";
import { useToast } from "./toast-provider";

export function BrandApplicationDialog({
  shopId,
  instagramRequest,
  initialName = instagramRequest?.suggestedBrandName ?? "",
  onClose,
  onAdded,
  purchase,
}: {
  shopId: string;
  instagramRequest?: InstagramBrandRequest;
  initialName?: string;
  onClose: () => void;
  onAdded: (brand: Brand) => void;
  purchase?: "past" | "draft";
}) {
  const { showToast } = useToast();
  const requestTitleId = useId();
  const requestDialogRef = useRef<HTMLDialogElement>(null);
  const requestNameRef = useRef<HTMLInputElement>(null);
  const [requestBrandName, setRequestBrandName] = useState(initialName);
  const [requestBrandKana, setRequestBrandKana] = useState("");
  const [requestBreweryId, setRequestBreweryId] = useState<string | null>(null);
  const [requestBreweryName, setRequestBreweryName] = useState("");
  const [requestBreweryResults, setRequestBreweryResults] = useState<Brewery[]>(
    [],
  );
  const [requestBreweryBusy, setRequestBreweryBusy] = useState(false);
  const [requestNote, setRequestNote] = useState(
    instagramPermalink(instagramRequest?.post.permalink) ?? "",
  );
  const [requestBusy, setRequestBusy] = useState(false);

  useModalDialog(requestDialogRef, {
    open: true,
    initialFocus: requestNameRef,
  });
  const backdrop = useBackdropDismiss(closeBrandRequest, requestBusy);

  useEffect(() => {
    if (requestBreweryId || !requestBreweryName.trim()) {
      setRequestBreweryResults([]);
      setRequestBreweryBusy(false);
      return;
    }
    const abort = new AbortController();
    setRequestBreweryBusy(true);
    const timer = setTimeout(async () => {
      try {
        const data = await fetchJson<Brewery[]>(
          "/api/breweries?q=" + encodeURIComponent(requestBreweryName),
          { signal: abort.signal },
          "酒蔵候補を取得できませんでした",
        );
        setRequestBreweryResults(
          prioritizeBrewerySearchResults(data, requestBreweryName),
        );
      } catch (reason) {
        if (!abort.signal.aborted)
          showToast(
            errorMessage(reason, "酒蔵候補を取得できませんでした"),
            "error",
          );
      } finally {
        if (!abort.signal.aborted) setRequestBreweryBusy(false);
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [requestBreweryId, requestBreweryName, showToast]);

  function closeBrandRequest() {
    requestDialogRef.current?.close();
    onClose();
  }

  async function submitMissingBrand() {
    const brandName = requestBrandName.trim();
    const brandKana = requestBrandKana.trim();
    const requestedBreweryName = requestBreweryName.trim();
    if (requestBusy) return;
    if (!brandName || !brandKana || !requestedBreweryName) {
      showToast("銘柄名・銘柄かな・酒蔵名を入力してください。", "error");
      return;
    }
    setRequestBusy(true);
    try {
      const result = await mutate<string>(
        {
          kind: "brand_application",
          name: brandName,
          name_kana: brandKana,
          brewery_id: requestBreweryId,
          brewery_name: requestedBreweryName,
          reason: requestNote.trim() || null,
          shop_id: shopId,
        },
        instagramRequest ? "instagram" : undefined,
      );
      const pendingBrand: Brand = {
        id: result.id,
        name: brandName,
        name_kana: brandKana,
        brewery_id: requestBreweryId,
        brewery_name: requestedBreweryName,
        requested_brewery_name: requestBreweryId ? null : requestedBreweryName,
        registration_status: "pending",
        registered_at: null,
        is_active: true,
      };

      closeBrandRequest();
      onAdded(pendingBrand);
    } catch (reason) {
      showToast(errorMessage(reason, "登録を申請できませんでした"), "error");
    } finally {
      setRequestBusy(false);
    }
  }

  return (
    <dialog
      ref={requestDialogRef}
      className="shop-copy-overlay"
      aria-labelledby={requestTitleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!requestBusy) closeBrandRequest();
      }}
      {...backdrop}
    >
      <section className="shop-copy-dialog">
        <div className="shop-copy-handle" aria-hidden="true" />
        <header className="shop-copy-head">
          <h2 id={requestTitleId}>新規銘柄の申請</h2>
          <button
            type="button"
            className="shop-copy-close"
            aria-label="閉じる"
            disabled={requestBusy}
            onClick={closeBrandRequest}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </header>
        <form
          className="form-stack missing-brand-form"
          onSubmit={(event) => {
            event.preventDefault();
            void submitMissingBrand();
          }}
        >
          {instagramRequest && (
            <InstagramPostDetails
              summary="元投稿を見る"
              posts={[instagramRequest.post]}
              marksByPost={instagramRequest.marksByPost}
            />
          )}
          <div className="brand-application-fields">
            <label>
              銘柄名
              <input
                ref={requestNameRef}
                value={requestBrandName}
                onChange={(event) => setRequestBrandName(event.target.value)}
                maxLength={150}
                readOnly={requestBusy}
                required
                placeholder="見つからない銘柄名"
              />
            </label>
            <label>
              銘柄かな <span className="required">必須</span>
              <input
                value={requestBrandKana}
                onChange={(event) => setRequestBrandKana(event.target.value)}
                maxLength={150}
                readOnly={requestBusy}
                required
                placeholder="銘柄かな"
              />
            </label>
            <label className="brand-application-brewery">
              酒蔵名
              <input
                value={requestBreweryName}
                onChange={(event) => {
                  setRequestBreweryId(null);
                  setRequestBreweryName(event.target.value);
                }}
                maxLength={150}
                readOnly={requestBusy}
                required
                placeholder="酒蔵名"
                aria-describedby="brand-application-brewery-hint"
              />
              {requestBreweryBusy && (
                <span className="brand-application-brewery-hint">
                  候補を検索中…
                </span>
              )}
              {requestBreweryResults.length > 0 && (
                <div className="brand-application-brewery-results">
                  {requestBreweryResults.map((brewery) => (
                    <button
                      type="button"
                      className="brand-application-brewery-option"
                      key={brewery.id}
                      disabled={requestBusy}
                      onClick={() => {
                        setRequestBreweryId(brewery.id);
                        setRequestBreweryName(brewery.name);
                        setRequestBreweryResults([]);
                      }}
                    >
                      <strong>{brewery.name}</strong>
                      {brewery.prefecture && <span>{brewery.prefecture}</span>}
                    </button>
                  ))}
                </div>
              )}
              <span
                id="brand-application-brewery-hint"
                className="brand-application-brewery-hint"
              >
                {requestBreweryId
                  ? "既存の酒蔵を選択中"
                  : "候補を選ぶか、名前をそのまま入力できます"}
              </span>
            </label>
          </div>
          <label>
            申請理由 <span className="muted">任意</span>
            <textarea
              value={requestNote}
              onChange={(event) => setRequestNote(event.target.value)}
              maxLength={500}
              readOnly={requestBusy}
              placeholder="例：店頭で商品を確認"
            />
          </label>
          <div className="shop-copy-actions">
            <button type="submit" className="button" disabled={requestBusy}>
              {requestBusy
                ? "申請しています…"
                : purchase === "draft"
                  ? "申請して記帳する銘柄に追加"
                  : purchase === "past"
                    ? "申請して購入銘柄に追加"
                    : "申請して取扱に追加"}
            </button>
            <button
              type="button"
              className="button ghost"
              disabled={requestBusy}
              onClick={closeBrandRequest}
            >
              キャンセル
            </button>
          </div>
        </form>
      </section>
    </dialog>
  );
}
