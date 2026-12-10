"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { MessageCircle, X } from "lucide-react";
import { errorMessage, mutate } from "@/lib/client";
import { useToast } from "./toast-provider";
import { ShopComments } from "./shop-comments";
import { useShopCommentThread } from "./shop-comments-loader";

export function ShopCommentDialog({
  shopId,
  shopName,
  loginReturnPath,
  onClose,
  onChanged,
}: {
  shopId: string;
  shopName: string;
  loginReturnPath: string;
  onClose: () => void;
  onChanged: (countDelta: number) => void;
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { showToast } = useToast();
  const {
    thread,
    loading,
    error: loadError,
    load,
  } = useShopCommentThread(shopId);
  const editableComments = thread?.userId
    ? thread.comments.filter(
        (item) => thread.admin || item.user_id === thread.userId,
      )
    : [];

  useEffect(() => {
    const dialog = dialogRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog?.showModal();
    return () => {
      dialog?.close();
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  useEffect(() => {
    if (thread?.userId) inputRef.current?.focus();
  }, [thread?.userId]);

  function closeDialog() {
    dialogRef.current?.close();
    onClose();
  }

  async function postComment() {
    const text = comment.trim();
    if (!thread?.userId || !text || busy) return;
    setBusy(true);
    setError("");
    try {
      await mutate({ kind: "shop_comment", shop_id: shopId, comment: text });
    } catch (reason) {
      setError(errorMessage(reason, "コメントできませんでした"));
      setBusy(false);
      return;
    }
    onChanged(1);
    closeDialog();
    showToast("コメントを投稿しました");
  }

  return (
    <dialog
      ref={dialogRef}
      className="shop-copy-overlay"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) closeDialog();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) closeDialog();
      }}
    >
      <section className="shop-copy-dialog shop-comment-dialog">
        <div className="shop-copy-handle" aria-hidden="true" />
        <header className="shop-copy-head">
          <div>
            <h2 id={titleId}>コメントする</h2>
            <p className="muted">{shopName}</p>
          </div>
          <button
            type="button"
            className="shop-copy-close"
            aria-label="閉じる"
            disabled={busy}
            onClick={closeDialog}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </header>
        {loadError && (
          <div>
            <p className="notice error" role="alert">
              {loadError}
            </p>
            <button
              className="button small"
              type="button"
              disabled={loading}
              onClick={() => void load()}
            >
              再読み込み
            </button>
          </div>
        )}
        {loading && !thread && !loadError && (
          <p role="status" className="muted">
            読み込んでいます…
          </p>
        )}
        {thread?.userId ? (
          <>
            <form
              className="comment-form"
              onSubmit={(event) => {
                event.preventDefault();
                void postComment();
              }}
            >
              <textarea
                ref={inputRef}
                aria-label="コメント"
                value={comment}
                onChange={(event) => setComment(event.target.value)}
                maxLength={1000}
                disabled={busy}
                placeholder="訪問時の様子や取扱銘柄についてなど"
                required
              />
              {error && (
                <p className="notice error" role="alert">
                  {error}
                </p>
              )}
              <button
                className="button"
                type="submit"
                disabled={busy || !comment.trim()}
              >
                <MessageCircle size={18} aria-hidden="true" />
                {busy ? "投稿しています…" : "投稿する"}
              </button>
            </form>
            {editableComments.length > 0 && (
              <details className="shop-comment-edit-list">
                <summary>投稿済みコメントの編集</summary>
                <ShopComments
                  comments={editableComments}
                  userId={thread.userId}
                  admin={thread.admin}
                  onChanged={(countDelta) => {
                    onChanged(countDelta);
                    if (dialogRef.current?.open) void load();
                  }}
                />
              </details>
            )}
          </>
        ) : thread?.ready ? (
          <Link
            className="button"
            href={`/login?next=${encodeURIComponent(loginReturnPath)}`}
            prefetch={false}
          >
            ログインしてコメント
          </Link>
        ) : thread ? (
          <p className="muted">コメント機能を利用できません。</p>
        ) : null}
      </section>
    </dialog>
  );
}
