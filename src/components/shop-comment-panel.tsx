"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MessageSquareText, X } from "lucide-react";
import type { Shop, ShopCommentThread } from "@/lib/types";
import { errorMessage, mutate } from "@/lib/client";
import { useBackdropDismiss } from "./use-modal-dialog";
import { ShopComments } from "./shop-comments";
import { useShopCommentThread } from "./shop-comments-loader";
import { ToastOnMount, ToastProvider } from "./toast-provider";
import "./shop-detail.css";

type CommentPanelShop = Pick<
  Shop,
  "id" | "name" | "is_active" | "prefecture" | "city"
>;

export function ShopCommentPanelLoader({
  shop,
  onClose,
  onChanged,
}: {
  shop: CommentPanelShop;
  onClose: () => void;
  onChanged?: () => void;
}) {
  const thread = useShopCommentThread(shop.id);
  return (
    <ShopCommentPanel
      shop={shop}
      {...thread}
      load={async () => {
        await thread.load();
        onChanged?.();
      }}
      onClose={onClose}
    />
  );
}

export function ShopCommentPanel({
  shop,
  thread,
  loading,
  error,
  load,
  onClose,
}: {
  shop: CommentPanelShop;
  thread: ShopCommentThread | null;
  loading: boolean;
  error: string;
  load: () => Promise<void>;
  onClose: () => void;
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const swipeStart = useRef<number | null>(null);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [postError, setPostError] = useState("");
  const [posted, setPosted] = useState(false);
  const backdrop = useBackdropDismiss(onClose, busy);
  const location = [shop.prefecture, shop.city].filter(Boolean).join(" ");

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const mobile = window.matchMedia("(max-width: 800px)");
    const previousOverflow = document.body.style.overflow;
    const viewport = window.visualViewport;
    const header = document.querySelector(".header");
    function alignWithHeader() {
      if (!dialog || mobile.matches) return;
      const top = Math.max(0, header?.getBoundingClientRect().bottom ?? 0);
      dialog.style.setProperty("--shop-panel-top", `${top}px`);
    }
    function updateViewport() {
      if (!dialog) return;
      if (mobile.matches && viewport) {
        dialog.style.setProperty(
          "--shop-panel-viewport-height",
          `${Math.round(viewport.height * 0.85)}px`,
        );
        dialog.style.setProperty(
          "--shop-panel-viewport-bottom",
          `${Math.max(0, Math.round(window.innerHeight - viewport.offsetTop - viewport.height))}px`,
        );
      } else {
        dialog.style.removeProperty("--shop-panel-viewport-height");
        dialog.style.removeProperty("--shop-panel-viewport-bottom");
      }
    }
    function show() {
      if (!dialog) return;
      if (dialog.open) dialog.close();
      document.body.style.overflow = previousOverflow;
      if (mobile.matches) {
        dialog.showModal();
        document.body.style.overflow = "hidden";
      } else {
        dialog.show();
        alignWithHeader();
      }
      closeRef.current?.focus({ preventScroll: true });
      updateViewport();
    }
    show();
    window.addEventListener("scroll", alignWithHeader, { passive: true });
    viewport?.addEventListener("resize", updateViewport);
    viewport?.addEventListener("scroll", updateViewport);
    mobile.addEventListener("change", show);
    return () => {
      window.removeEventListener("scroll", alignWithHeader);
      mobile.removeEventListener("change", show);
      viewport?.removeEventListener("resize", updateViewport);
      viewport?.removeEventListener("scroll", updateViewport);
      dialog.close();
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  async function postComment() {
    const text = comment.trim();
    if (!thread?.ready || !text || busy || !shop.is_active) return;
    setBusy(true);
    setPostError("");
    setPosted(false);
    try {
      await mutate({ kind: "shop_comment", shop_id: shop.id, comment: text });
      setComment("");
      const active = document.activeElement;
      if (active instanceof HTMLElement && formRef.current?.contains(active))
        active.blur();
      setPosted(true);
      await load();
      listRef.current?.scrollTo({ top: 0 });
    } catch (reason) {
      setPostError(errorMessage(reason, "コメントを投稿できませんでした"));
    } finally {
      setBusy(false);
    }
  }

  return createPortal(
    <dialog
      ref={dialogRef}
      className="shop-detail-comment-panel"
      id="latest-shop-comment"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          if (!busy) onClose();
        }
      }}
      {...backdrop}
    >
      <div className="shop-detail-comment-panel-inner">
        <ToastProvider>
          <header
            className="shop-detail-comment-panel-head"
            onTouchStart={(event) => {
              swipeStart.current = event.touches[0]?.clientY ?? null;
            }}
            onTouchEnd={(event) => {
              const start = swipeStart.current;
              swipeStart.current = null;
              if (
                !busy &&
                start !== null &&
                event.changedTouches[0].clientY - start > 65 &&
                window.matchMedia("(max-width: 800px)").matches
              )
                onClose();
            }}
          >
            <span className="shop-detail-comment-handle" aria-hidden="true" />
            <div>
              <h2 id={titleId}>
                酒帳
                {thread ? `（${thread.total ?? thread.comments.length}）` : ""}
              </h2>
              <p className="shop-detail-comment-shop-name">{shop.name}</p>
              {location && <p>{location}</p>}
            </div>
            <button
              ref={closeRef}
              type="button"
              className="shop-copy-close"
              aria-label="閉じる"
              disabled={busy}
              onClick={onClose}
            >
              <X size={22} aria-hidden="true" />
            </button>
          </header>
          <div
            ref={listRef}
            className="shop-detail-comment-scroll"
            aria-busy={loading}
          >
            {error && (
              <div className="shop-detail-comment-error">
                <ToastOnMount message={error} tone="error" />
                <button
                  className="button small ghost"
                  type="button"
                  disabled={loading}
                  onClick={() => void load()}
                >
                  再読み込み
                </button>
              </div>
            )}
            {loading && !thread && !error && (
              <p className="muted" role="status">
                酒帳を読み込んでいます…
              </p>
            )}
            {thread && (
              <ShopComments
                comments={thread.comments}
                userId={thread.userId}
                admin={thread.admin}
                showBrandIcons
                cardLayout
                onChanged={() => void load()}
              />
            )}
          </div>
          {thread?.ready && shop.is_active && (
            <form
              ref={formRef}
              className="comment-form shop-detail-comment-compose"
              onSubmit={(event) => {
                event.preventDefault();
                void postComment();
              }}
            >
              <textarea
                aria-label="コメント"
                value={comment}
                onChange={(event) => {
                  setComment(event.target.value);
                  setPosted(false);
                }}
                maxLength={1000}
                rows={1}
                disabled={busy}
                placeholder="公開コメントを書く"
                required
              />
              <button
                className="button small"
                type="submit"
                disabled={busy || !comment.trim()}
              >
                <MessageSquareText size={17} aria-hidden="true" />
                {busy ? "投稿中" : "投稿"}
              </button>
              {postError && <ToastOnMount message={postError} tone="error" />}
              {posted && <ToastOnMount message="コメントを投稿しました" />}
            </form>
          )}
          {thread && !thread.ready && (
            <p className="shop-detail-comment-compose muted">
              酒帳を利用できません。
            </p>
          )}
        </ToastProvider>
      </div>
    </dialog>,
    document.body,
  );
}
