"use client";

import { useEffect, useRef, type DOMAttributes, type RefObject } from "react";

export function useModalDialog(
  ref: RefObject<HTMLDialogElement | null>,
  {
    open = true,
    initialFocus,
    scrollPosition,
  }: {
    open?: boolean;
    initialFocus?: RefObject<HTMLElement | null>;
    scrollPosition?: RefObject<number>;
  } = {},
) {
  useEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    if (scrollPosition) scrollPosition.current = window.scrollY;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.showModal();
    initialFocus?.current?.focus();
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
    };
  }, [ref, open, initialFocus, scrollPosition]);
}

export function useBackdropDismiss(onDismiss: () => void, disabled = false) {
  const pointer = useRef<number | null>(null);
  const releasedOnBackdrop = useRef(false);

  return {
    onPointerDown(event) {
      releasedOnBackdrop.current = false;
      pointer.current =
        event.button === 0 && event.target === event.currentTarget
          ? event.pointerId
          : null;
    },
    onPointerUp(event) {
      releasedOnBackdrop.current =
        pointer.current === event.pointerId &&
        event.target === event.currentTarget;
      pointer.current = null;
    },
    onPointerCancel() {
      pointer.current = null;
      releasedOnBackdrop.current = false;
    },
    onClick(event) {
      // A drag that starts inside the form can dispatch its click on the dialog.
      const dismiss =
        releasedOnBackdrop.current && event.target === event.currentTarget;
      releasedOnBackdrop.current = false;
      if (dismiss && !disabled) onDismiss();
    },
  } satisfies Pick<
    DOMAttributes<HTMLElement>,
    "onPointerDown" | "onPointerUp" | "onPointerCancel" | "onClick"
  >;
}
