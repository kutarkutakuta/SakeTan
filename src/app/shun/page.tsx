import type { Metadata } from "next";
import { FootprintRankings } from "@/components/footprint-rankings";
import { publicMetadata } from "@/lib/seo";
import "./footprints.css";

export const metadata: Metadata = publicMetadata(
  "/shun",
  "旬",
  "みんなが探している銘柄・酒屋の閲覧ランキングです。最近の急上昇や累計閲覧数から、取扱酒屋を探せます。",
);

export default function ShunPage() {
  return (
    <main id="main" className="page directory-page footprints-page">
      <header className="page-head directory-page-head">
        <div className="directory-heading-inline">
          <h1>旬</h1>
          <p>いま探されている旬の銘柄・話題の酒屋</p>
        </div>
      </header>
      <FootprintRankings />
    </main>
  );
}
