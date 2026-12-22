"use client";

import { useEffect, useId, useRef, useState } from "react";
import { X } from "lucide-react";
import { SakeLedgerIcon } from "@/components/sake-ledger-icon";
import { FootprintIcon } from "@/components/footprint-icon";
import { useBackdropDismiss, useModalDialog } from "./use-modal-dialog";
import { LoginOptions } from "./login-options";
import { useToast } from "./toast-provider";
import { errorMessage, mutate } from "@/lib/client";
import { hasShopPostContent } from "@/lib/shop-post-content";
import type { Brand, Shop } from "@/lib/types";

export function ShopVisitLoginDialog({
  shop,
  onClose,
}: {
  shop: Pick<Shop, "id" | "name">;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useModalDialog(dialogRef);
  const backdrop = useBackdropDismiss(onClose);
  return (
    <dialog
      ref={dialogRef}
      className="shop-copy-overlay"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      {...backdrop}
    >
      <section className="shop-copy-dialog shop-visit-dialog">
        <div className="shop-copy-handle" aria-hidden="true" />
        <header className="shop-copy-head">
          <h2 id={titleId}>
            <SakeLedgerIcon size={18} /> 記帳
          </h2>
          <button
            type="button"
            className="shop-copy-close"
            aria-label="閉じる"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </header>
        <h3>{shop.name}</h3>
        <div className="form-stack">
          <p>ログインすると訪れた酒屋や買ったお酒を酒帳に記録できます。</p>
          <LoginOptions next={`/shops/${shop.id}`} />
        </div>
      </section>
    </dialog>
  );
}

export function ShopVisitEditor({
  shopId,
  selected,
  checkingLogin,
  saving,
  onSavingChange,
  onSaved,
  onLogin,
}: {
  shopId: string;
  selected: ReadonlyMap<string, Brand> | null;
  checkingLogin: boolean;
  saving: boolean;
  onSavingChange: (saving: boolean) => void;
  onSaved: (visit: boolean) => void;
  onLogin: () => void;
}) {
  const requestId = useRef<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const submitting = useRef(false);
  const { showToast } = useToast();
  const [comment, setComment] = useState("");
  const [visited, setVisited] = useState(true);
  const [focused, setFocused] = useState(false);
  const hasComment = Boolean(comment.trim());
  const brandCount = selected?.size ?? 0;
  const expanded = focused || hasComment;

  useEffect(() => {
    const viewport = window.visualViewport;
    const form = formRef.current;
    if (!viewport || !form || !focused) return;
    const update = () => {
      form.style.setProperty(
        "--visit-keyboard-offset",
        `${Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)}px`,
      );
    };
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
      form.style.removeProperty("--visit-keyboard-offset");
    };
  }, [focused]);

  useEffect(() => {
    const form = formRef.current;
    const page = form?.closest<HTMLElement>(".shop-detail-page");
    if (!form || !page) return;
    const observer = new ResizeObserver(() =>
      page.style.setProperty("--visit-bar-height", form.offsetHeight + "px"),
    );
    observer.observe(form);
    return () => {
      observer.disconnect();
      page.style.removeProperty("--visit-bar-height");
    };
  }, []);

  async function save(visit: boolean) {
    if (submitting.current || !hasShopPostContent(visit, brandCount, comment))
      return;
    if (visit && !selected) {
      onLogin();
      return;
    }
    submitting.current = true;
    onSavingChange(true);
    try {
      requestId.current ??= crypto.randomUUID();
      await mutate({
        kind: "shop_post",
        id: requestId.current,
        shop_id: shopId,
        is_visited: visit,
        brand_ids: [...(selected?.keys() ?? [])],
        comment,
      });
      requestId.current = null;
      setComment("");
      setFocused(false);
      showToast(
        visit || brandCount ? "記帳しました" : "コメントを投稿しました",
        "success",
      );
      onSaved(visit);
    } catch (reason) {
      showToast(
        errorMessage(
          reason,
          visit || brandCount
            ? "記帳できませんでした"
            : "コメントを投稿できませんでした",
        ),
        "error",
      );
    } finally {
      submitting.current = false;
      onSavingChange(false);
    }
  }

  return (
    <form
      ref={formRef}
      className="shop-visit-editor"
      data-expanded={expanded}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          setFocused(false);
      }}
      onSubmit={(event) => {
        event.preventDefault();
        void save(visited);
      }}
    >
      <textarea
        rows={expanded ? 2 : 1}
        aria-label="公開コメント（任意）"
        maxLength={1000}
        value={comment}
        disabled={saving}
        onFocus={() => setFocused(true)}
        onChange={(event) => setComment(event.target.value)}
        placeholder="コメント（任意）"
      />
      <div className="shop-visit-controls">
        <label>
          <input
            type="checkbox"
            checked={visited}
            onChange={(e) => setVisited(e.target.checked)}
            disabled={saving}
          />
          <FootprintIcon size={17} aria-hidden="true" />
          足跡を残す
        </label>
        <button
          type="submit"
          className="button small"
          disabled={
            saving ||
            checkingLogin ||
            !hasShopPostContent(visited, brandCount, comment)
          }
        >
          {saving ? (
            "保存中…"
          ) : (
            <span>
              記帳
              <span className="shop-visit-count">（{brandCount}銘柄）</span>
            </span>
          )}
        </button>
      </div>
    </form>
  );
}
