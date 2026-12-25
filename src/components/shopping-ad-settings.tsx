"use client";

import { useEffect, useState } from "react";
import {
  shoppingAdSettingsTable,
  publicShoppingAdVisibilityColumn,
  rankingAdPriorityColumn,
} from "@/lib/shopping-ad-settings";
import { supabase } from "@/lib/supabase/browser";
import { useToast } from "./toast-provider";

const local = process.env.NODE_ENV === "development";
const column = publicShoppingAdVisibilityColumn;
const priorityColumn = rankingAdPriorityColumn(local);

export function ShoppingAdSettings() {
  const [visible, setVisible] = useState<boolean>();
  const [deprioritized, setDeprioritized] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const { showToast } = useToast();

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      const db = await supabase();
      if (!db) throw new Error();
      const { data, error } = await db
        .from(shoppingAdSettingsTable)
        .select(`${column},${priorityColumn}`)
        .eq("singleton", true)
        .abortSignal(controller.signal)
        .single();
      if (error) throw error;
      if (!controller.signal.aborted) {
        setVisible(data[column]);
        setDeprioritized((data[priorityColumn] as string[]).join(", "));
      }
    })().catch(() => {
      if (!controller.signal.aborted) setError(true);
    });
    return () => controller.abort();
  }, []);

  async function save(next: boolean) {
    setSaving(true);
    try {
      const db = await supabase();
      if (!db) throw new Error();
      const { data, error } = await db
        .from(shoppingAdSettingsTable)
        .update({ [column]: next })
        .eq("singleton", true)
        .select(column)
        .single();
      if (error) throw error;
      setVisible(data[column]);
      showToast("広告の表示設定を保存しました");
    } catch {
      showToast("広告の表示設定を保存できませんでした", "error");
    } finally {
      setSaving(false);
    }
  }

  async function saveRankingPriorities() {
    const names = [
      ...new Set(
        deprioritized
          .split(/[,，、\r\n]+/u)
          .map((name) => name.trim())
          .filter(Boolean),
      ),
    ];
    if (names.length > 50 || names.some((name) => name.length > 80)) {
      showToast(
        "銘柄は50件まで、1件につき80文字以内で入力してください",
        "error",
      );
      return;
    }
    setSaving(true);
    try {
      const db = await supabase();
      if (!db) throw new Error();
      const { error } = await db
        .from(shoppingAdSettingsTable)
        .update({ [priorityColumn]: names })
        .eq("singleton", true)
        .select("singleton")
        .single();
      if (error) throw error;
      setDeprioritized(names.join(", "));
      showToast("「旬」の広告設定を保存しました");
    } catch {
      showToast("「旬」の広告設定を保存できませんでした", "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="card form-stack" aria-labelledby="shopping-ad-settings">
      <h2 id="shopping-ad-settings">広告の表示設定</h2>
      <label className="instagram-profile-visibility">
        <input
          type="checkbox"
          checked={visible ?? false}
          disabled={visible === undefined || saving}
          onChange={(event) => void save(event.currentTarget.checked)}
        />
        本番で商品カードを表示する
      </label>
      {visible !== undefined && (
        <form
          className="form-stack"
          onSubmit={(event) => {
            event.preventDefault();
            void saveRankingPriorities();
          }}
        >
          <label>
            「旬」の商品欄で優先しない銘柄（カンマ区切り）
            <textarea
              value={deprioritized}
              onChange={(event) => setDeprioritized(event.currentTarget.value)}
              rows={2}
              style={{ minHeight: 0 }}
              disabled={saving}
            />
          </label>
          <div>
            <button type="submit" className="button small" disabled={saving}>
              保存
            </button>
          </div>
        </form>
      )}
      {error && <p role="alert">広告の表示設定を読み込めませんでした。</p>}
      {visible === undefined && !error && (
        <p role="status">広告の表示設定を読み込んでいます…</p>
      )}
      {saving && <p role="status">保存しています…</p>}
    </section>
  );
}
