"use client";

import { useEffect, useRef, useState } from "react";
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
  onSaved,
}: {
  shopId: string;
  onSaved: (visit: SavedShopVisit) => void;
}) {
  const requestId = useRef<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const submitting = useRef(false);
  const { showToast } = useToast();
  const [comment, setComment] = useState("");
  const [privatePost, setPrivatePost] = useState(false);
  const commentLabel = privatePost ? "内緒のコメント" : "公開コメント";
  const [saving, setSaving] = useState(false);
  const [focused, setFocused] = useState(false);
  const hasComment = Boolean(comment.trim());
  const canSave = !saving && hasComment;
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
  }, []);

  async function save() {
    if (submitting.current || !canSave) return;
    submitting.current = true;
    setSaving(true);
    try {
      requestId.current ??= crypto.randomUUID();
      const { id } = await mutate({
        kind: "shop_post",
        id: requestId.current,
        shop_id: shopId,
        is_visited: false,
        is_private: privatePost,
        brand_ids: [],
        comment,
      });
      requestId.current = null;
      setComment("");
      setPrivatePost(false);
      setFocused(false);
      if (privatePost) {
        showToast("内緒で記帳しました", "success", "visits");
      } else {
        onSaved({ id, message: "コメントを投稿しました", ledger: "visits" });
      }
    } catch (reason) {
      showToast(
        errorMessage(reason, "コメントを投稿できませんでした"),
        "error",
      );
    } finally {
      submitting.current = false;
      setSaving(false);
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
        void save();
      }}
    >
      <textarea
        rows={expanded ? 2 : 1}
        aria-label={commentLabel}
        maxLength={SHOP_COMMENT_MAX_LENGTH}
        value={comment}
        disabled={saving}
        onFocus={() => setFocused(true)}
        onChange={(event) => setComment(event.target.value)}
        placeholder={commentLabel + "を書く"}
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
