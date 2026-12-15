import type { Metadata } from "next";
import { AdminSettings } from "@/components/admin-settings";

export const metadata: Metadata = {
  title: "管理設定",
  robots: { index: false, follow: false },
};

export default function AdminPage() {
  return <AdminSettings />;
}
