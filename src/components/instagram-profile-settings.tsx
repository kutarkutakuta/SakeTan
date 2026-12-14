"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase/browser";

export function InstagramProfileSettings() {
  const [showPublicly, setShowPublicly] = useState<boolean>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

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
    setSaved(false);
    setError("");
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
      setShowPublicly(data.show_publicly);
      setSaved(true);
    } catch {
      setError("画像の公開設定を保存できませんでした。");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      className="card form-stack"
      aria-labelledby="instagram-profile-settings"
    >
      <div>
        <h2 id="instagram-profile-settings">Instagram画像の公開設定</h2>
        <p className="hint" id="instagram-profile-visibility-help">
          酒屋・酒蔵と所属銘柄の画像に適用します。管理者には公開設定にかかわらず表示されます。
        </p>
      </div>
      <label className="instagram-profile-visibility">
        <input
          type="checkbox"
          checked={showPublicly ?? false}
          disabled={showPublicly === undefined || saving}
          aria-describedby="instagram-profile-visibility-help"
          onChange={(event) => void save(event.currentTarget.checked)}
        />
        Instagramプロフィール画像を一般公開する
      </label>
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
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
      {saved && (
        <p className="hint" role="status">
          公開設定を保存しました。
        </p>
      )}
    </section>
  );
}
