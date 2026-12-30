import type { Metadata } from "next";
import { AdminDealers } from "@/components/admin-dealers";
import { AdminPageAccess } from "@/components/admin-page-access";
import "./dealers.css";

export const metadata: Metadata = {
  title: "酒蔵の取扱店チェック",
  robots: { index: false, follow: false },
};

export default function AdminDealersPage() {
  return (
    <AdminPageAccess title="酒蔵の取扱店チェック" path="/admin/dealers" wide>
      <AdminDealers />
    </AdminPageAccess>
  );
}
