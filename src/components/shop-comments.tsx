"use client";

import { useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { errorMessage, mutate } from "@/lib/client";
import type { ShopComment } from "@/lib/types";
import { dateLabel } from "@/lib/utils";
import { CommentText } from "@/components/comment-text";

export function ShopComments({
  comments,
  userId = null,
  admin = false,
  onChanged,
}: {
  comments: ShopComment[];
  userId?: string | null;
  admin?: boolean;
  onChanged?: (countDelta: number) => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");

  async function updateComment(item: ShopComment, remove = false) {
    if (!onChanged || busy || (!remove && !editText.trim())) return;
    setBusy(true);
    setFeedback("");
    setError("");
    try {
      await mutate({
        kind: "shop_comment_edit",
        id: item.id,
        comment: remove ? item.comment : editText.trim(),
        is_deleted: remove,
      });
      setEditing(null);
      setFeedback(remove ? "コメントを削除しました" : "コメントを変更しました");
      onChanged(remove ? -1 : 0);
    } catch (reason) {
      setError(errorMessage(reason, "変更できませんでした"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="comments-list">
      {feedback && (
        <p role="status" className="muted">
          {feedback}
        </p>
      )}
      {error && (
        <p role="alert" className="notice error">
          {error}
        </p>
      )}
      {comments.map((item) => {
        const canEdit =
          onChanged && (admin || (userId !== null && item.user_id === userId));
        return (
          <article className="comment-item" key={item.id}>
            <div className="comment-meta">
              <strong>
                {item.posted_anonymously
                  ? "匿名"
                  : (item.users?.name ?? "ユーザー")}
              </strong>
              <span>{dateLabel(item.commented_on)}</span>
            </div>
            {canEdit && editing === item.id ? (
              <form
                className="comment-edit"
                onSubmit={(event) => {
                  event.preventDefault();
                  void updateComment(item);
                }}
              >
                <textarea
                  aria-label="コメントを編集"
                  value={editText}
                  onChange={(event) => setEditText(event.target.value)}
                  maxLength={1000}
                  required
                />
                <div className="actions">
                  <button
                    className="button small"
                    type="submit"
                    disabled={busy}
                  >
                    保存
                  </button>
                  <button type="button" onClick={() => setEditing(null)}>
                    キャンセル
                  </button>
                </div>
              </form>
            ) : (
              <p>
                <CommentText>{item.comment}</CommentText>
              </p>
            )}
            {canEdit && editing !== item.id && (
              <div className="comment-actions">
                <button
                  type="button"
                  onClick={() => {
                    setEditing(item.id);
                    setEditText(item.comment);
                  }}
                >
                  <Pencil size={15} />
                  編集
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm("このコメントを削除しますか？"))
                      void updateComment(item, true);
                  }}
                >
                  <Trash2 size={15} />
                  削除
                </button>
              </div>
            )}
          </article>
        );
      })}
      {!comments.length && <p className="muted">まだコメントがありません。</p>}
    </div>
  );
}
