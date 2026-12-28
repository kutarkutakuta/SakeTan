"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import type { Brand } from "@/lib/types";
import { NavigationIcon } from "@/components/navigation-icon";
import { LedgerPrivateOption } from "./ledger-options";
import { useToast } from "./toast-provider";
import { errorMessage, mutate } from "@/lib/client";
import { SHOP_COMMENT_MAX_LENGTH } from "@/lib/shop-post-content";

export type SavedShopVisit = {
  id: string;
  message: string;
  ledger: "visits";
};

export function ShopVisitEditor({
  shopId,
  hidden,
  selected,
  onRemove,
  saving,
  onSavingChange,
  onSaved,
}: {
  shopId: string;
  hidden: boolean;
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
  const [privatePost, setPrivatePost] = useState(false);
  const commentLabel = "コメント（任意）";
  const [focused, setFocused] = useState(false);
  const hasComment = Boolean(comment.trim());
  const canSave = !hidden && !saving && (hasComment || selected.size > 0);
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
  }, [focused, hidden]);

  useEffect(() => {
    const form = formRef.current;
    if (!form) return;
    const body = form.ownerDocument.body;
    const observer = new ResizeObserver(() =>
      body.style.setProperty("--visit-bar-height", form.offsetHeight + "px"),
    );
    observer.observe(form);
    return () => {
      observer.disconnect();
      body.style.removeProperty("--visit-bar-height");
    };
  }, [hidden]);

  async function save() {
    if (submitting.current || !canSave) return;
    submitting.current = true;
    onSavingChange(true);
    try {
      requestId.current ??= crypto.randomUUID();
      const { id } = await mutate({
        kind: "shop_post",
        id: requestId.current,
        shop_id: shopId,
        is_visited: false,
        is_private: privatePost,
        brand_ids: [...selected.keys()],
        comment,
      });
      requestId.current = null;
      setComment("");
      setPrivatePost(false);
      setFocused(false);
      if (privatePost) {
        showToast("内緒で記帳しました", "success", "visits");
        onSaved(null);
      } else {
        onSaved({
          id,
          message: selected.size
            ? `${selected.size}銘柄を記帳しました`
            : "コメントを投稿しました",
          ledger: "visits",
        });
      }
    } catch (reason) {
      showToast(errorMessage(reason, "記帳できませんでした"), "error");
    } finally {
      submitting.current = false;
      onSavingChange(false);
    }
  }

  if (hidden) return null;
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
        void save();
      }}
    >
      {selected.size > 0 && (
        <div className="shop-visit-summary">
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
          <span aria-live="polite">
            {privatePost
              ? "自分の酒帳だけに表示されます。"
              : "記帳すると酒帳に公開されます。"}
          </span>
        </div>
      )}
      <textarea
        rows={expanded ? 2 : 1}
        aria-label={commentLabel}
        maxLength={SHOP_COMMENT_MAX_LENGTH}
        value={comment}
        disabled={saving}
        onFocus={() => setFocused(true)}
        onChange={(event) => setComment(event.target.value)}
        placeholder={commentLabel}
      />
      <div className="shop-visit-controls">
        <div className="ledger-options">
          <LedgerPrivateOption
            checked={privatePost}
            onChange={setPrivatePost}
            disabled={saving}
          />
        </div>
        <button
          type="submit"
          className="button small"
          aria-busy={saving}
          disabled={!canSave}
        >
          <NavigationIcon name="ledger" size={20} />
          {saving ? "保存中…" : "記帳"}
        </button>
      </div>
    </form>
  );
}
