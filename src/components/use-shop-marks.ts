"use client";

import { useEffect, useState } from "react";
import { errorMessage, mutate } from "@/lib/client";
import { currentUser, supabase } from "@/lib/supabase/browser";
import type { Brand } from "@/lib/types";
import { useToast } from "./toast-provider";

type Marks = {
  shopId: string;
  brands: Set<string>;
};

function changed(marks: Marks, brand: Brand, checked: boolean) {
  const brands = new Set(marks.brands);
  if (checked) brands.add(brand.id);
  else brands.delete(brand.id);
  return { ...marks, brands };
}

export function useShopMarks(shopId: string | null, reload: () => Promise<void>) {
  const { showToast } = useToast();
  const [marks, setMarks] = useState<Marks>();
  const [pending, setPending] = useState(new Set<string>());
  const [guest, setGuest] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    setMarks(undefined);
    setError("");
    setPending(new Set());
    if (!shopId) return;
    const controller = new AbortController();
    const { signal } = controller;
    void (async () => {
      const db = await supabase();
      const user = await currentUser();
      if (signal.aborted) return;
      setGuest(!user);
      if (!user || !db) {
        setMarks({ shopId, brands: new Set() });
        return;
      }
      const result = await db
        .rpc("my_shop_marks", { p_shop_id: shopId })
        .abortSignal(signal);
      if (signal.aborted) return;
      if (result.error) throw result.error;
      setMarks({
        shopId,
        brands: new Set(result.data.brands),
      });
    })().catch(() => {
      if (!signal.aborted) setError("酒帳の記録を読み込めませんでした。");
    });
    return () => controller.abort();
  }, [shopId, retry]);

  const active = marks?.shopId === shopId ? marks : undefined;
  // Serialize the first anonymous sign-in. Later checks can save independently.
  const disabled = !active || (guest && pending.size > 0);
  async function toggle(brand: Brand, addListing = false, applied = false) {
    const key = brand.id;
    if (!shopId || !active || disabled || pending.has(key)) return;
    const checked = !active.brands.has(brand.id);
    const update = (value: boolean) =>
      setMarks((current) =>
        current?.shopId === shopId ? changed(current, brand, value) : current,
      );
    setPending((current) => new Set(current).add(key));
    update(checked);
    try {
      await mutate({
        kind: "shop_mark",
        shop_id: shopId,
        brand_id: brand.id,
        checked,
        add_listing: addListing,
      });
      setGuest(false);
      if (applied) showToast("申請した銘柄を酒帳に追加しました");
      else if (addListing && checked)
        showToast("取扱銘柄に追加し、酒帳に記録しました");
    } catch (reason) {
      update(!checked);
      showToast(
        applied
          ? "申請は完了しました。購入のチェックをもう一度お試しください。"
          : errorMessage(reason, "酒帳に保存できませんでした"),
        "error",
      );
    } finally {
      setPending((current) => {
        const next = new Set(current);
        next.delete(key);
        return next;
      });
      if (applied || (addListing && checked)) void reload();
    }
  }
  return {
    selected: active?.brands ?? new Set<string>(),
    pending,
    disabled,
    toggle,
    error,
    retry: () => setRetry((x) => x + 1),
  };
}
