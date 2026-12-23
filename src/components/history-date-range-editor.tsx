"use client";

import { useRef, useState } from "react";
import { DayPicker, type DateRange } from "react-day-picker";
import { ja } from "react-day-picker/locale/ja";
import "react-day-picker/style.css";
import {
  historyRangeMaxDays,
  isHistoryRangeWithinLimit,
  todayJapan,
} from "@/lib/utils";
import { useBackdropDismiss, useModalDialog } from "./use-modal-dialog";

function localDateString(date: Date) {
  return [
    String(date.getFullYear()).padStart(4, "0"),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

export default function HistoryDateRangeEditor({
  from,
  to,
  onApply,
  onCancel,
}: {
  from: string | null;
  to: string | null;
  onApply: (from?: string, to?: string) => void;
  onCancel: () => void;
}) {
  const today = new Date(`${todayJapan()}T00:00:00`);
  const [range, setRange] = useState<DateRange | undefined>(() =>
    from || to
      ? {
          from: new Date(`${from ?? to}T00:00:00`),
          to: to ? new Date(`${to}T00:00:00`) : undefined,
        }
      : undefined,
  );
  const ref = useRef<HTMLDialogElement>(null);
  const initialFocus = useRef<HTMLButtonElement>(null);
  useModalDialog(ref, { initialFocus });
  const backdrop = useBackdropDismiss(onCancel);
  const selectedFrom = range?.from && localDateString(range.from);
  const selectedTo = range?.to && localDateString(range.to);
  const canApply = Boolean(
    selectedFrom &&
      selectedTo &&
      isHistoryRangeWithinLimit(selectedFrom, selectedTo),
  );

  return (
    <dialog
      ref={ref}
      className="ledger-date-dialog history-date-range-dialog"
      aria-label="期間指定"
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
      {...backdrop}
    >
      <form
        className="ledger-date-editor"
        onSubmit={(event) => {
          event.preventDefault();
          if (canApply) onApply(selectedFrom, selectedTo);
        }}
      >
        <DayPicker
          className="ledger-date-picker"
          mode="range"
          max={historyRangeMaxDays - 1}
          locale={ja}
          defaultMonth={range?.from ?? today}
          selected={range}
          onSelect={setRange}
          today={today}
          startMonth={new Date(1900, 0, 1)}
          endMonth={today}
          disabled={[
            { after: today },
            (date) => {
              if (!selectedFrom || selectedTo) return false;
              const candidate = localDateString(date);
              return !isHistoryRangeWithinLimit(
                candidate < selectedFrom ? candidate : selectedFrom,
                candidate < selectedFrom ? selectedFrom : candidate,
              );
            },
          ]}
          captionLayout="dropdown"
          navLayout="after"
          reverseYears
          resetOnSelect
        />
        <p className="history-range-selection" aria-live="polite">
          {range?.from
            ? localDateString(range.from).replaceAll("-", ".")
            : "開始日"}
          {" ～ "}
          {range?.to
            ? localDateString(range.to).replaceAll("-", ".")
            : "終了日"}
        </p>
        <p className="muted history-range-selection">
          最大{historyRangeMaxDays}日間
        </p>
        <div className="ledger-date-actions">
          <button
            type="button"
            className="button small ghost history-range-clear"
            onClick={() => onApply()}
          >
            直近1週間
          </button>
          <button
            ref={initialFocus}
            type="button"
            className="button small ghost"
            onClick={onCancel}
          >
            キャンセル
          </button>
          <button
            type="submit"
            className="button small"
            disabled={!canApply}
          >
            適用
          </button>
        </div>
      </form>
    </dialog>
  );
}
