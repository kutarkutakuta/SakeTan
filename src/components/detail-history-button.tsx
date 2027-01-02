"use client";

import dynamic from "next/dynamic";
import { History, X } from "lucide-react";
import { createPortal } from "react-dom";
import { useId, useRef, useState } from "react";
import { useBackdropDismiss, useModalDialog } from "./use-modal-dialog";
import type { EntityType } from "@/lib/types";

const HistoryContent = dynamic(
  () => import("./history-loader").then((module) => module.HistoryContent),
  {
    loading: () => (
      <p className="muted" role="status">
        更新履歴を読み込んでいます…
      </p>
    ),
  },
);

export function DetailHistoryButton({
  type,
  id,
  onChanged,
  className = "button ghost small",
  onOpen,
}: {
  type: EntityType;
  id: string;
  onChanged: () => void;
  className?: string;
  onOpen?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const loginReturnPath = useRef("");
  const changed = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  useModalDialog(dialog, { open, initialFocus: closeButton });
  const backdrop = useBackdropDismiss(close);

  function close() {
    dialog.current?.close();
    setOpen(false);
    if (changed.current) onChanged();
  }

  return (
    <>
      <button
        type="button"
        className={className}
        aria-label="更新履歴"
        title="更新履歴"
        aria-haspopup="dialog"
        onClick={() => {
          onOpen?.();
          const { pathname, search } = window.location;
          loginReturnPath.current = pathname + search;
          changed.current = false;
          setQuery(
            new URLSearchParams(
              type === "shop" ? { shop_id: id } : { type, id },
            ).toString(),
          );
          setOpen(true);
        }}
      >
        <History size={16} aria-hidden="true" />
        <span>更新履歴</span>
      </button>
      {open &&
        createPortal(
          <dialog
            ref={dialog}
            className="shop-copy-overlay"
            aria-labelledby={titleId}
            onCancel={(event) => {
              if (event.target !== event.currentTarget) return;
              event.preventDefault();
              close();
            }}
            {...backdrop}
          >
            <section ref={panel} className="shop-copy-dialog history-dialog">
              <header className="shop-copy-head">
                <h2 id={titleId}>更新履歴</h2>
                <button
                  ref={closeButton}
                  type="button"
                  className="shop-copy-close"
                  aria-label="閉じる"
                  onClick={close}
                >
                  <X size={20} aria-hidden="true" />
                </button>
              </header>
              <HistoryContent
                query={query}
                onQueryChange={(next) => {
                  panel.current?.scrollTo({ top: 0 });
                  setQuery(next);
                }}
                dialog={{
                  scope: { type, id },
                  loginReturnPath: loginReturnPath.current,
                  onNavigate: close,
                  onChanged: () => {
                    changed.current = true;
                  },
                }}
              />
            </section>
          </dialog>,
          document.body,
        )}
    </>
  );
}
