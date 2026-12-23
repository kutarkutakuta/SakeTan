"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase/browser";
import { invalidateDataCaches } from "@/lib/read-cache";
import { ToastOnMount, useToast } from "@/components/toast-provider";

export function InstagramProfileSettings() {
  const [showPublicly, setShowPublicly] = useState<boolean>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const { showToast } = useToast();

  useEffect(() => {
    const abort = new AbortController();
    void (async () => {
      const db = await supabase();
      if (!db) throw new Error();
      const { data, error } = await db
        .from("instagram_profile_settings")
        .select("show_publicly")
        .eq("singleton", true)
        .abortSignal(abort.signal)
        .single();
      if (abort.signal.aborted) return;
      if (error || !data) throw error ?? new Error();
      setShowPublicly(data.show_publicly);
    })().catch(() => {
      if (!abort.signal.aborted)
        setError("画像の公開設定を読み込めませんでした。");
    });
    return () => abort.abort();
  }, []);

  async function save(next: boolean) {
    setSaving(true);
    try {
      const db = await supabase();
      if (!db) throw new Error();
      const { data, error } = await db
        .from("instagram_profile_settings")
        .update({ show_publicly: next })
        .eq("singleton", true)
        .select("show_publicly")
        .single();
      if (error || !data) throw error ?? new Error();
      invalidateDataCaches();
      setShowPublicly(data.show_publicly);
      showToast("公開設定を保存しました");
    } catch {
      showToast("画像の公開設定を保存できませんでした", "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      className="card form-stack"
      aria-labelledby="instagram-profile-settings"
    >
      <h2 id="instagram-profile-settings">アイコン画像の公開設定</h2>
      <label className="instagram-profile-visibility">
        <input
          type="checkbox"
          checked={showPublicly ?? false}
          disabled={showPublicly === undefined || saving}
          onChange={(event) => void save(event.currentTarget.checked)}
        />
        アイコン画像を一般公開する
      </label>
      {error && (
        <>
          <ToastOnMount message={error} tone="error" />
          <p className="hint">公開設定を表示できません。</p>
        </>
      )}
      {showPublicly === undefined && !error && (
        <p className="hint" role="status">
          公開設定を読み込んでいます…
        </p>
      )}
      {saving && (
        <p className="hint" role="status">
          保存しています…
        </p>
      )}
    </section>
  );
}
