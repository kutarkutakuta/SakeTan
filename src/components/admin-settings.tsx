"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase/browser";
import { InstagramProfileSettings } from "@/components/instagram-profile-settings";
import { ShoppingAdSettings } from "@/components/shopping-ad-settings";
import { AdminPageAccess } from "./admin-page-access";

function DealerUpdates() {
  const [count, setCount] = useState(0);
  useEffect(() => {
    void supabase().then(async (db) => {
      if (!db) return;
      const { data } = await db.rpc("admin_dealer_alert_count");
      if (typeof data === "number") setCount(data);
    });
  }, []);
  return count > 0 ? <>（更新{count}件）</> : null;
}

export function AdminSettings() {
  return (
    <AdminPageAccess title="管理設定" path="/admin">
      <div className="form-stack">
        <div>
          <Link className="button" href="/admin/analytics">
            アクセス解析
          </Link>{" "}
          <Link className="button" href="/admin/dealers">
            酒蔵の取扱店チェック
            <DealerUpdates />
          </Link>
        </div>
        <ShoppingAdSettings />
        <InstagramProfileSettings />
      </div>
    </AdminPageAccess>
  );
}
