"use client";

import { useEffect, useState } from "react";
import { InstagramProfileSettings } from "@/components/instagram-profile-settings";
import { ShoppingAdSettings } from "@/components/shopping-ad-settings";
import { ToastOnMount } from "@/components/toast-provider";
import { authorization } from "@/lib/supabase/browser";

export function AdminSettings() {
  const [access, setAccess] = useState<
    "loading" | "admin" | "denied" | "error"
  >("loading");

  useEffect(() => {
    let active = true;
    void authorization()
      .then(({ user, anonymous, admin }) => {
        if (!active) return;
        if (!user || anonymous) {
          window.location.replace("/login?next=/admin");
          return;
        }
        setAccess(admin ? "admin" : "denied");
      })
      .catch(() => {
        if (active) setAccess("error");
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <main id="main" className="page narrow">
      <div className="page-head">
        <h1>管理設定</h1>
      </div>
      {access === "admin" && (
        <div className="form-stack">
          <ShoppingAdSettings />
          <InstagramProfileSettings />
        </div>
      )}
      {access === "loading" && (
        <p className="muted" role="status">
          管理者権限を確認しています…
        </p>
      )}
      {access === "denied" && <p className="notice">管理者権限が必要です。</p>}
      {access === "error" && (
        <>
          <ToastOnMount
            message="管理者権限を確認できませんでした。"
            tone="error"
          />
          <p className="notice">管理画面を表示できません。</p>
        </>
      )}
    </main>
  );
}
