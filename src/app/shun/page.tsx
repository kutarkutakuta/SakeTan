import type { Metadata } from "next";
import { FootprintRankings } from "@/components/footprint-rankings";
import { publicMetadata } from "@/lib/seo";
import "./footprints.css";

export const metadata: Metadata = publicMetadata(
  "/shun",
  "旬のランキング",
  "みんなが探している銘柄・酒屋の閲覧ランキングです。最近の急上昇や累計閲覧数から、取扱店舗を探せます。",
);

export default function ShunPage() {
  return (
    <main id="main" className="page directory-page footprints-page">
      <header className="page-head directory-page-head">
        <h1>旬のランキング</h1>
      </header>
      <FootprintRankings />
    </main>
  );
}
