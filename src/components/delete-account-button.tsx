"use client";

import { useId, useRef, useState } from "react";
import { useModalDialog } from "@/components/use-modal-dialog";
import { errorMessage, fetchJson } from "@/lib/client";
import { useToast } from "@/components/toast-provider";
import { queueNavigationToast } from "@/lib/navigation-toast";

export function DeleteAccountButton() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const { showToast } = useToast();
  const [keepComments, setKeepComments] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  useModalDialog(dialogRef, { open, initialFocus: cancelRef });

  async function deleteAccount() {
    setBusy(true);
    try {
      await fetchJson(
        "/auth/delete-account",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ confirm: true, keepComments }),
        },
        "アカウントを削除できませんでした",
      );
      queueNavigationToast("アカウントを削除しました");
      window.location.replace("/");
    } catch (reason) {
      showToast(
        errorMessage(reason, "アカウントを削除できませんでした"),
        "error",
      );
      setBusy(false);
    }
  }

  return (
    <>
      <button
        className="button ghost full account-delete-trigger"
        type="button"
        aria-haspopup="dialog"
        onClick={() => {
          setKeepComments(false);
          setOpen(true);
        }}
      >
        アカウントを削除
      </button>
      <dialog
        ref={dialogRef}
        className="account-delete-dialog"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        onCancel={(event) => {
          event.preventDefault();
          if (!busy) setOpen(false);
        }}
      >
        <h2 id={titleId}>アカウントを削除しますか？</h2>
        <div id={descriptionId}>
          <p>アカウントを削除すると元に戻せません。</p>
          <p>
            酒屋・酒蔵・銘柄の登録情報や取扱情報、変更履歴は、アカウントとの紐付けを外して残ります。
          </p>
          <p>コメントは初期設定では削除されます。</p>
        </div>
        <label className="account-delete-keep-comments">
          <input
            type="checkbox"
            checked={keepComments}
            disabled={busy}
            onChange={(event) => setKeepComments(event.target.checked)}
          />
          コメントを匿名で残す
        </label>
        <div className="actions">
          <button
            ref={cancelRef}
            className="button ghost"
            type="button"
            disabled={busy}
            onClick={() => setOpen(false)}
          >
            キャンセル
          </button>
          <button
            className="button account-delete-confirm"
            type="button"
            disabled={busy}
            onClick={() => void deleteAccount()}
          >
            {busy ? "削除中…" : "削除する"}
          </button>
        </div>
      </dialog>
    </>
  );
}
