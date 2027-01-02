"use client";

import { Download, Ellipsis, Pencil } from "lucide-react";
import { useEffect, useRef, useState, type RefObject } from "react";
import { isAvailableShopBrand, type PublicShopData } from "@/lib/public-detail";
import { DetailHistoryButton } from "./detail-history-button";
import { useToast } from "./toast-provider";

export function ShopDetailMenu({
  shop,
  relations,
  triggerRef,
  onEdit,
  onHistoryChange,
}: Pick<PublicShopData, "shop" | "relations"> & {
  triggerRef: RefObject<HTMLElement | null>;
  onEdit: () => void;
  onHistoryChange: () => void;
}) {
  const menu = useRef<HTMLDetailsElement>(null);
  const exporting = useRef(false);
  const [busy, setBusy] = useState(false);
  const { showToast } = useToast();
  const canDownload = shop.is_active && relations.some(isAvailableShopBrand);

  useEffect(() => {
    function dismiss(event: PointerEvent) {
      const details = menu.current;
      if (
        details?.open &&
        event.target instanceof Node &&
        !details.contains(event.target)
      )
        details.open = false;
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, []);

  function closeMenu() {
    if (menu.current) menu.current.open = false;
    triggerRef.current?.focus({ preventScroll: true });
  }

  async function download() {
    if (exporting.current || !canDownload) return;
    exporting.current = true;
    setBusy(true);
    try {
      const { downloadShopBrandPdf } = await import("@/lib/shop-brand-pdf");
      await downloadShopBrandPdf(shop, relations);
      if (menu.current?.open) closeMenu();
    } catch {
      showToast("PDFを作成できませんでした。もう一度お試しください。", "error");
    } finally {
      exporting.current = false;
      setBusy(false);
    }
  }

  return (
    <details
      ref={menu}
      className="shop-page-menu shop-detail-menu"
      onBlur={(event) => {
        if (
          event.relatedTarget &&
          !event.currentTarget.contains(event.relatedTarget)
        )
          event.currentTarget.open = false;
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !event.currentTarget.open) return;
        event.preventDefault();
        closeMenu();
      }}
    >
      <summary
        ref={triggerRef}
        className="shop-page-menu-trigger"
        aria-label="酒屋ページのメニュー"
        title="酒屋ページのメニュー"
      >
        <Ellipsis size={20} aria-hidden="true" />
      </summary>
      <div className="shop-page-menu-panel">
        {shop.is_active && (
          <button
            type="button"
            disabled={!canDownload || busy}
            title={canDownload ? undefined : "出力できる取扱銘柄がありません"}
            onClick={() => void download()}
          >
            <Download size={16} aria-hidden="true" />
            <span aria-live="polite">
              {busy ? "PDFを作成中…" : "取扱銘柄一覧をPDFで保存"}
            </span>
          </button>
        )}
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => {
            closeMenu();
            onEdit();
          }}
        >
          <Pencil size={16} aria-hidden="true" />
          <span>店舗を編集</span>
        </button>
        <DetailHistoryButton
          type="shop"
          id={shop.id}
          className=""
          onOpen={closeMenu}
          onChanged={onHistoryChange}
        />
      </div>
    </details>
  );
}
