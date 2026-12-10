"use client";

import { useEffect, type RefObject } from "react";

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
