import type { Metadata } from "next";
import { Suspense } from "react";
import { MyFootprints } from "@/components/my-footprints";

export const metadata: Metadata = {
  title: "わたしの酒帳",
  description: "あなたの酒屋巡りと銘酒の記録",
  robots: { index: false, follow: false },
};

export default function MyLedgerPage() {
  return (
    <main id="main" className="page narrow my-ledger-page">
      <Suspense fallback={<p role="status">酒帳を読み込んでいます…</p>}>
        <MyFootprints />
      </Suspense>
    </main>
  );
}
