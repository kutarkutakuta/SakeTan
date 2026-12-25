import type { Metadata } from "next";
import { AdminAccessAnalytics } from "@/components/admin-access-analytics";
import { AdminPageAccess } from "@/components/admin-page-access";
import "./analytics.css";

export const metadata: Metadata = {
  title: "アクセス解析",
  robots: { index: false, follow: false },
};

export default function AdminAnalyticsPage() {
  return (
    <AdminPageAccess title="アクセス解析" path="/admin/analytics" wide>
      <AdminAccessAnalytics />
    </AdminPageAccess>
  );
}
