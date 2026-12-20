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

type ToastTone = "success" | "error";

type Toast = {
  id: number;
  message: string;
  tone: ToastTone;
};

type ToastContextValue = {
  showToast: (message: string, tone?: ToastTone) => void;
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
    if (toast.tone === "error") return;
    const timer = window.setTimeout(() => dismiss(toast.id), 5000);
    return () => window.clearTimeout(timer);
  }, [dismiss, toast.id, toast.tone]);

  return (
    <div
      className={`toast-notification ${toast.tone}`}
      role={toast.tone === "error" ? "alert" : "status"}
      aria-atomic="true"
    >
      <span className="toast-icon" aria-hidden="true">
        {toast.tone === "error" ? (
          <TriangleAlert size={17} />
        ) : (
          <Check size={17} />
        )}
      </span>
      <p>{toast.message}</p>
      <button
        type="button"
        aria-label="通知を閉じる"
        onClick={() => dismiss(toast.id)}
      >
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(0);
  const regionRef = useRef<HTMLDivElement>(null);
  const hasToasts = toasts.length > 0;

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
        ".shop-detail-mobile-post, .post-page-fixed-actions",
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
  }, [hasToasts]);

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, tone: ToastTone = "success") => {
      const toast = { id: ++nextId.current, message, tone };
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

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div className="toast-region" ref={regionRef}>
        {toasts.map((toast) => (
          <ToastItem key={toast.id} toast={toast} dismiss={dismiss} />
        ))}
      </div>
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
