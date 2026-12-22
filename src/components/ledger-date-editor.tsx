"use client";

import { useRef, useState } from "react";
import { DayPicker } from "react-day-picker";
import { ja } from "react-day-picker/locale/ja";
import "react-day-picker/style.css";
import { todayJapan } from "@/lib/utils";
import { useBackdropDismiss, useModalDialog } from "./use-modal-dialog";

function localDateString(date: Date) {
  return [
    String(date.getFullYear()).padStart(4, "0"),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

export default function LedgerDateEditor({
  initialDate,
  busy,
  onSave,
  onCancel,
}: {
  initialDate: string;
  busy: boolean;
  onSave: (date: string) => void;
  onCancel: () => void;
}) {
  const [date, setDate] = useState(() => new Date(`${initialDate}T00:00:00`));
  const today = new Date(`${todayJapan()}T00:00:00`);
  const selected = localDateString(date);
  const ref = useRef<HTMLDialogElement>(null);
  const initialFocus = useRef<HTMLButtonElement>(null);
  useModalDialog(ref, { initialFocus });
  const backdrop = useBackdropDismiss(onCancel, busy);

  return (
    <dialog
      ref={ref}
      className="ledger-date-dialog"
      aria-label="記帳日の変更"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onCancel();
      }}
      {...backdrop}
    >
      <form
        className="ledger-date-editor"
        onSubmit={(event) => {
          event.preventDefault();
          onSave(selected);
        }}
      >
        <h2>記帳日</h2>
        <DayPicker
          className="ledger-date-picker"
          mode="single"
          required
          locale={ja}
          defaultMonth={date}
          selected={date}
          onSelect={setDate}
          today={today}
          startMonth={new Date(Math.min(1900, date.getFullYear()), 0, 1)}
          endMonth={today}
          disabled={busy ? true : { after: today }}
          captionLayout="dropdown"
          navLayout="after"
          reverseYears
        />
        <div className="ledger-date-actions">
          <button
            ref={initialFocus}
            type="button"
            className="button small ghost"
            onClick={onCancel}
            disabled={busy}
          >
            キャンセル
          </button>
          <button
            type="submit"
            className="button small"
            disabled={
              busy || selected === initialDate || selected > todayJapan()
            }
          >
            保存
          </button>
        </div>
      </form>
    </dialog>
  );
}
