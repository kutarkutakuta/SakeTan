"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ToastOnMount } from "@/components/toast-provider";
import { authorization } from "@/lib/supabase/browser";

export function AdminPageAccess({
  title,
  path,
  wide = false,
  children,
}: {
  title: string;
  path: string;
  wide?: boolean;
  children: ReactNode;
}) {
  const [access, setAccess] = useState<
    "loading" | "admin" | "denied" | "error"
  >("loading");

  useEffect(() => {
    let active = true;
    void authorization()
      .then(({ user, anonymous, admin }) => {
        if (!active) return;
        if (!user || anonymous) {
          window.location.replace(`/login?next=${encodeURIComponent(path)}`);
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
  }, [path]);

  return (
    <main id="main" className={wide ? "page admin-analytics" : "page narrow"}>
      <div className="page-head">
        <h1>{title}</h1>
      </div>
      {access === "admin" && children}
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
