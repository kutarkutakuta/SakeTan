"use client";

import { useEffect, useRef, useState } from "react";
import { MessageSquareText, X } from "lucide-react";
import { FootprintIcon } from "@/components/footprint-icon";
import { NavigationIcon } from "@/components/navigation-icon";
import { useToast } from "./toast-provider";
import { errorMessage, mutate } from "@/lib/client";
import {
  hasShopPostContent,
  ledgerStampMessage,
  SHOP_COMMENT_MAX_LENGTH,
} from "@/lib/shop-post-content";
import type { Brand } from "@/lib/types";

export type SavedShopVisit = {
  id: string;
  message: string;
  ledger: "visits" | "brands";
};

export function ShopVisitEditor({
  shopId,
  selected,
  onRemove,
  saving,
  onSavingChange,
  onSaved,
}: {
  shopId: string;
  selected: ReadonlyMap<string, Brand>;
  onRemove: (brand: Brand) => void;
  saving: boolean;
  onSavingChange: (saving: boolean) => void;
  onSaved: (visit: SavedShopVisit | null) => void;
}) {
  const requestId = useRef<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const submitting = useRef(false);
  const { showToast } = useToast();
  const [comment, setComment] = useState("");
  const [visited, setVisited] = useState(true);
  const [focused, setFocused] = useState(false);
  const hasComment = Boolean(comment.trim());
  const brandCount = selected.size;
  const commentOnly = hasComment && !visited && brandCount === 0;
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
    if (submitting.current) return;
    if (!hasShopPostContent(visit, brandCount, comment)) {
      showToast(
        "足跡や銘柄をチェックするか、コメントを入力してください。",
        "error",
      );
      return;
    }
    submitting.current = true;
    onSavingChange(true);
    try {
      requestId.current ??= crypto.randomUUID();
      const { id, progress } = await mutate({
        kind: "shop_post",
        id: requestId.current,
        shop_id: shopId,
        is_visited: visit,
        brand_ids: [...selected.keys()],
        comment,
      });
      requestId.current = null;
      setComment("");
      setVisited(true);
      setFocused(false);
      if (visit || brandCount > 0) {
        onSaved({
          id,
          message:
            ledgerStampMessage(progress, brandCount) ?? "足跡を残しました",
          ledger: visit ? "visits" : "brands",
        });
      } else {
        showToast("コメントを投稿しました");
        onSaved(null);
      }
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
      <div className="shop-visit-summary">
        <span id="shop-visit-disclosure">
          {brandCount
            ? "酒帳に公開し、選んだ銘柄を取扱情報に反映します。"
            : "記帳内容は酒帳に公開されます。"}
        </span>
        {brandCount > 0 && (
          <ul aria-label="選択した銘柄">
            {[...selected.values()].map((brand) => (
              <li key={brand.id}>
                <button
                  type="button"
                  disabled={saving}
                  aria-label={`${brand.name}の選択を解除`}
                  onClick={() => onRemove(brand)}
                >
                  {brand.name}
                  <X size={15} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <textarea
        rows={expanded ? 2 : 1}
        aria-label="公開コメント（任意）"
        maxLength={SHOP_COMMENT_MAX_LENGTH}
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
          aria-describedby="shop-visit-disclosure"
          className="button small"
          disabled={saving}
        >
          {commentOnly ? (
            <MessageSquareText size={17} aria-hidden="true" />
          ) : (
            <NavigationIcon name="ledger" size={20} />
          )}
          {saving ? (
            "保存中…"
          ) : (
            <span>
              {commentOnly ? "投稿" : "記帳"}
              {brandCount > 0 && (
                <span className="shop-visit-count">（{brandCount}銘柄）</span>
              )}
            </span>
          )}
        </button>
      </div>
    </form>
  );
}
