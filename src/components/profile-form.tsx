"use client";

import { useId, useState } from "react";
import { mutate } from "@/lib/client";
import { useToast } from "@/components/toast-provider";

export function ProfileForm({ initialName }: { initialName: string }) {
  const { showToast } = useToast();
  const nameId = useId();
  const [name, setName] = useState(initialName);
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      await mutate({ kind: "profile", name });
      showToast("表示名を変更しました");
      window.location.reload();
    } catch (reason) {
      showToast(
        reason instanceof Error
          ? reason.message
          : "表示名を変更できませんでした",
        "error",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="card profile-form"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <h2>
        <label htmlFor={nameId}>表示名</label>
      </h2>
      <input
        id={nameId}
        value={name}
        onChange={(event) => setName(event.target.value)}
        required
        maxLength={30}
        autoComplete="nickname"
      />
      <button className="button" type="submit" disabled={busy || !name.trim()}>
        {busy ? "保存中…" : "保存"}
      </button>
    </form>
  );
}
