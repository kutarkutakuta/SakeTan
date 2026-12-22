"use client";
import { useState } from "react";
import { mutate } from "@/lib/client";
import { useToast } from "@/components/toast-provider";
import { queueNavigationToast } from "@/lib/navigation-toast";
import type { EntityType } from "@/lib/types";

const scopeNames: Record<EntityType, string> = {
  shop: "酒屋全体",
  brand: "銘柄情報",
  brewery: "酒蔵情報",
};

export function RestoreButton({
  id,
  kanaOnly = false,
  scope,
  label,
  onChanged,
}: {
  id: string;
  kanaOnly?: boolean;
  scope?: { type: EntityType; id: string };
  label?: string;
  onChanged?: () => void | Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const { showToast } = useToast();
  const scopeName = scope ? scopeNames[scope.type] : undefined;
  return (
    <div className="history-restore">
      <button
        className="button ghost small"
        disabled={busy}
        onClick={async () => {
          if (
            !window.confirm(
              scope?.type === "shop"
                ? "この時点まで酒屋全体の基本情報と取扱銘柄を戻しますか？ 以降に追加した取扱銘柄は取り消されます。復元操作も履歴に記録されます。"
                : scopeName
                  ? `${scopeName}をこの時点に戻しますか？ 復元操作も履歴に記録されます。`
                  : kanaOnly
                    ? "この変更前のかなに戻しますか？ 復元操作も履歴に記録されます。"
                    : "この時点の状態に戻しますか？ 復元操作も履歴に記録されます。",
            )
          )
            return;
          setBusy(true);
          try {
            await mutate(
              scope
                ? {
                    kind: "restore_entity",
                    type: scope.type,
                    entity_id: scope.id,
                    id,
                  }
                : { kind: kanaOnly ? "restore_master_kana" : "restore", id },
            );
            const message = scopeName
              ? `${scopeName}をこの時点の状態に戻しました`
              : kanaOnly
                ? "変更前のかなに戻しました"
                : "この時点の状態に戻しました";
            if (onChanged) {
              showToast(message);
              await onChanged();
            } else {
              queueNavigationToast(message);
              window.location.reload();
            }
          } catch (e) {
            showToast(
              e instanceof Error ? e.message : "復元できませんでした",
              "error",
            );
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy
          ? "復元しています…"
          : scopeName
            ? `${scopeName}をこの時点に戻す`
            : (label ??
              (kanaOnly ? "変更前のかなに戻す" : "この時点の状態に戻す"))}
      </button>
    </div>
  );
}
