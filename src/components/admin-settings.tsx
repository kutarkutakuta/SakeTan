"use client";

import Link from "next/link";
import { InstagramProfileSettings } from "@/components/instagram-profile-settings";
import { ShoppingAdSettings } from "@/components/shopping-ad-settings";
import { AdminPageAccess } from "./admin-page-access";

export function AdminSettings() {
  return (
    <AdminPageAccess title="管理設定" path="/admin">
      <div className="form-stack">
        <div>
          <Link className="button" href="/admin/analytics">
            アクセス解析
          </Link>
        </div>
        <ShoppingAdSettings />
        <InstagramProfileSettings />
      </div>
    </AdminPageAccess>
  );
}
