"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Check, TriangleAlert, X } from "lucide-react";
import { createPortal } from "react-dom";
import {
  consumeAuthToast,
  consumeNavigationToast,
  type ToastTone,
} from "@/lib/navigation-toast";

type Toast = {
  id: number;
  message: string;
  tone: ToastTone;
  ledger?: "brands" | "visits";
};

type ToastContextValue = {
  showToast: (
    message: string,
    tone?: ToastTone,
    ledger?: Toast["ledger"],
  ) => void;
};

const ToastContext = createContext<ToastContextValue | null>(null);

function ToastItem({
  toast,
  dismiss,
}: {
  toast: Toast;
  dismiss: (id: number) => void;
}) {
  useEffect(() => {
    if (toast.tone === "error" || toast.ledger) return;
    const timer = window.setTimeout(() => dismiss(toast.id), 5000);
    return () => window.clearTimeout(timer);
  }, [dismiss, toast.id, toast.tone, toast.ledger]);

  return (
    <ToastNotification
      message={toast.message}
      tone={toast.tone}
      ledger={toast.ledger}
      onDismiss={() => dismiss(toast.id)}
    />
  );
}

export function ToastNotification({
  message,
  tone = "success",
  ledger,
  onDismiss,
}: Pick<Toast, "message" | "ledger"> & {
  tone?: ToastTone;
  onDismiss: () => void;
}) {
  return (
    <div
      className={`toast-notification ${tone}`}
      role={tone === "error" ? "alert" : "status"}
      aria-atomic="true"
    >
      <span
        className={ledger ? "footprint-card-stamp toast-stamp" : "toast-icon"}
        aria-hidden="true"
      >
        {ledger ? (
          "記"
        ) : tone === "error" ? (
          <TriangleAlert size={17} />
        ) : (
          <Check size={17} />
        )}
      </span>
      <p>
        {message}
        {ledger && (
          <a
            href={
              ledger === "brands"
                ? "/my-ledger?tab=brands"
                : "/my-ledger?tab=visits"
            }
          >
            わたしの酒帳を見る
          </a>
        )}
      </p>
      <button type="button" aria-label="通知を閉じる" onClick={onDismiss}>
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const isRoot = useContext(ToastContext) === null;
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [modal, setModal] = useState<HTMLDialogElement | null>(null);
  const nextId = useRef(0);
  const regionRef = useRef<HTMLDivElement>(null);
  const hasToasts = toasts.length > 0;

  useLayoutEffect(() => {
    if (!isRoot || !hasToasts) return;
    function findModal() {
      const focused =
        document.activeElement?.closest<HTMLDialogElement>("dialog:modal");
      const open = document.querySelectorAll<HTMLDialogElement>("dialog:modal");
      setModal(focused ?? open.item(open.length - 1));
    }
    findModal();
    const observer = new MutationObserver(findModal);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["open"],
    });
    document.addEventListener("focusin", findModal);
    return () => {
      observer.disconnect();
      document.removeEventListener("focusin", findModal);
    };
  }, [hasToasts, isRoot]);

  useLayoutEffect(() => {
    const region = regionRef.current;
    if (!region || !hasToasts) return;

    const viewport = window.visualViewport;
    let frame = 0;

    function updatePosition() {
      if (!region) return;
      const visibleTop = viewport?.offsetTop ?? 0;
      const visibleBottom = Math.min(
        window.innerHeight,
        visibleTop + (viewport?.height ?? window.innerHeight),
      );
      let bottom = visibleBottom;
      for (const actions of document.querySelectorAll(
        ".shop-visit-editor, .post-page-fixed-actions",
      )) {
        if (
          actions.classList.contains("post-page-fixed-actions") &&
          getComputedStyle(actions).position !== "fixed"
        )
          continue;
        const rect = actions.getBoundingClientRect();
        if (rect.height > 0 && rect.top < bottom && rect.bottom > visibleTop)
          bottom = rect.top;
      }
      region.style.setProperty(
        "--toast-bottom-offset",
        `${Math.max(0, Math.ceil(window.innerHeight - bottom))}px`,
      );
    }

    function scheduleUpdate() {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(updatePosition);
    }

    updatePosition();
    window.addEventListener("resize", scheduleUpdate);
    window.addEventListener("scroll", scheduleUpdate, { passive: true });
    viewport?.addEventListener("resize", scheduleUpdate);
    viewport?.addEventListener("scroll", scheduleUpdate);

    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", scheduleUpdate);
      window.removeEventListener("scroll", scheduleUpdate);
      viewport?.removeEventListener("resize", scheduleUpdate);
      viewport?.removeEventListener("scroll", scheduleUpdate);
      region.style.removeProperty("--toast-bottom-offset");
    };
  }, [hasToasts, modal]);

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const showToast = useCallback(
    (
      message: string,
      tone: ToastTone = "success",
      ledger?: Toast["ledger"],
    ) => {
      const toast = { id: ++nextId.current, message, tone, ledger };
      setToasts((current) =>
        current.some(
          (active) => active.message === message && active.tone === tone,
        )
          ? current
          : [...current.slice(-2), toast],
      );
    },
    [],
  );

  useEffect(() => {
    if (!isRoot) return;
    for (const notice of [consumeNavigationToast(), consumeAuthToast()]) {
      if (notice) showToast(notice.message, notice.tone);
    }
  }, [isRoot, showToast]);

  const region = (
    <div className="toast-region" ref={regionRef}>
      {toasts.map((toast) => (
        <ToastItem key={toast.id} toast={toast} dismiss={dismiss} />
      ))}
    </div>
  );

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      {isRoot && hasToasts && modal?.open && modal.isConnected
        ? createPortal(region, modal)
        : region}
    </ToastContext.Provider>
  );
}

export function ToastOnMount({
  message,
  tone = "success",
}: {
  message: string;
  tone?: ToastTone;
}) {
  const { showToast } = useToast();

  useEffect(() => {
    showToast(message, tone);
  }, [message, showToast, tone]);

  return null;
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error("useToast must be used within a ToastProvider");
  return context;
}
