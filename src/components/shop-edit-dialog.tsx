"use client";

import {
  useBackdropDismiss,
  useModalDialog,
} from "@/components/use-modal-dialog";

import { useEffect, useId, useRef, useState } from "react";
import { X } from "lucide-react";
import { LoginRequired } from "@/components/login-required";
import { MasterForm } from "@/components/master-form";
import { ToastOnMount } from "@/components/toast-provider";
import { errorMessage } from "@/lib/client";
import { shopEditorFields } from "@/lib/shop-api";
import { withShopIcon } from "@/lib/shop-instagram-profile";
import { authorization, configured, supabase } from "@/lib/supabase/browser";

type ShopEditorState =
  | { status: "login" }
  | {
      status: "ready";
      initial: Record<string, unknown>;
      admin: boolean;
      canDeactivate: boolean;
    }
  | { status: "error"; message: string };

export function ShopEditDialog({
  shopId,
  loginReturnPath,
  onClose,
  onSaved,
}: {
  shopId: string;
  loginReturnPath: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pageScroll = useRef(0);
  const [state, setState] = useState<ShopEditorState>();
  const [retry, setRetry] = useState(0);
  const [saving, setSaving] = useState(false);

  useModalDialog(dialogRef, { scrollPosition: pageScroll });
  const backdrop = useBackdropDismiss(closeDialog, saving);

  useEffect(() => {
    const controller = new AbortController();
    setState(undefined);
    void (async () => {
      const [db, access] = await Promise.all([supabase(), authorization()]);
      if (controller.signal.aborted) return;
      if (!db || !access.user || access.anonymous) {
        setState({ status: "login" });
        return;
      }
      const { data, error } = await withShopIcon(shopEditorFields, (fields) =>
        db
          .from("shops")
          .select(fields)
          .eq("id", shopId)
          .abortSignal(controller.signal)
          .maybeSingle(),
      );
      if (controller.signal.aborted) return;
      if (error || !data)
        throw new Error("店舗の登録情報を取得できませんでした");
      setState({
        status: "ready",
        initial: data,
        admin: access.admin,
        canDeactivate: access.admin || access.user.id === data.created_by,
      });
    })().catch((reason) => {
      if (!controller.signal.aborted)
        setState({
          status: "error",
          message: errorMessage(reason, "店舗の登録情報を取得できませんでした"),
        });
    });
    return () => controller.abort();
  }, [shopId, retry]);

  function closeDialog() {
    dialogRef.current?.close();
    window.scrollTo({ top: pageScroll.current, behavior: "instant" });
    onClose();
  }

  return (
    <dialog
      ref={dialogRef}
      className="shop-copy-overlay"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!saving) closeDialog();
      }}
      {...backdrop}
    >
      <section className="shop-copy-dialog master-detail-dialog">
        <div className="shop-copy-handle" aria-hidden="true" />
        <header className="shop-copy-head">
          <h2 id={titleId}>店舗を編集</h2>
          <button
            type="button"
            className="shop-copy-close"
            aria-label="閉じる"
            disabled={saving}
            onClick={closeDialog}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </header>
        {!state ? (
          <p role="status" className="muted">
            店舗の登録情報を読み込んでいます…
          </p>
        ) : state.status === "login" ? (
          <LoginRequired next={loginReturnPath} ready={configured()} />
        ) : state.status === "error" ? (
          <>
            <ToastOnMount message={state.message} tone="error" />
            <button
              type="button"
              className="button small"
              onClick={() => setRetry((count) => count + 1)}
            >
              再読み込み
            </button>
          </>
        ) : (
          <MasterForm
            type="shop"
            id={shopId}
            initial={state.initial}
            initialBrewery={null}
            admin={state.admin}
            canDeactivate={state.canDeactivate}
            compact
            onSavingChange={setSaving}
            onSaved={() => {
              closeDialog();
              onSaved();
            }}
          />
        )}
      </section>
    </dialog>
  );
}
