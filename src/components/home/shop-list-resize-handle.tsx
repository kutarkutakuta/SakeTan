"use client";

import { useEffect, useRef, useState } from "react";
import { GripVertical } from "lucide-react";

// Keep the keyboard and pointer limits in sync with .explore-grid.
const minWidth = 320;
const maxWidth = 640;
const maxGridFraction = 0.55;
const keyboardStep = 24;

export function ShopListResizeHandle() {
  const handleRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointerId: number; x: number; width: number } | null>(
    null,
  );
  const [dragging, setDragging] = useState(false);
  const [size, setSize] = useState<{ width: number; max: number }>();

  useEffect(() => {
    const handle = handleRef.current;
    const grid = handle?.parentElement;
    if (!handle || !grid) return;

    const measure = () => {
      if (!handle.offsetWidth) return;
      setSize({
        width: handle.offsetLeft,
        max: Math.min(maxWidth, Math.round(grid.clientWidth * maxGridFraction)),
      });
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    return () => observer.disconnect();
  }, []);

  function resize(handle: HTMLDivElement, requestedWidth: number) {
    if (!size) return;
    const width = Math.max(minWidth, Math.min(size.max, requestedWidth));
    handle.parentElement?.style.setProperty("--shop-list-width", `${width}px`);
    setSize({ ...size, width });
  }

  function finishDrag(pointerId: number) {
    if (drag.current?.pointerId !== pointerId) return;
    drag.current = null;
    setDragging(false);
  }

  return (
    <div
      ref={handleRef}
      className="shop-list-resize-handle"
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label="酒屋一覧の幅"
      aria-controls="map-shop-panel"
      aria-valuemin={minWidth}
      aria-valuemax={size?.max}
      aria-valuenow={size?.width}
      aria-valuetext={size && `${size.width}ピクセル`}
      data-dragging={dragging || undefined}
      onPointerDown={(event) => {
        if (event.button !== 0 || drag.current) return;
        const handle = event.currentTarget;
        drag.current = {
          pointerId: event.pointerId,
          x: event.clientX,
          width: handle.offsetLeft,
        };
        handle.setPointerCapture(event.pointerId);
        setDragging(true);
      }}
      onPointerMove={(event) => {
        const start = drag.current;
        if (start?.pointerId !== event.pointerId) return;
        resize(event.currentTarget, start.width + event.clientX - start.x);
      }}
      onPointerUp={(event) => finishDrag(event.pointerId)}
      onPointerCancel={(event) => finishDrag(event.pointerId)}
      onLostPointerCapture={(event) => finishDrag(event.pointerId)}
      onKeyDown={(event) => {
        if (!size) return;
        const keyboardWidths: Record<string, number> = {
          ArrowLeft: size.width - keyboardStep,
          ArrowRight: size.width + keyboardStep,
          Home: minWidth,
          End: size.max,
        };
        if (!Object.hasOwn(keyboardWidths, event.key)) return;
        event.preventDefault();
        resize(event.currentTarget, keyboardWidths[event.key]);
      }}
    >
      <GripVertical size={12} aria-hidden="true" />
    </div>
  );
}
