import type { Metadata } from "next";
import { PublicFootprints } from "@/components/public-footprints";
import { publicMetadata } from "@/lib/seo";
export const metadata: Metadata = publicMetadata(
  "/visits",
  "酒帳",
  "みんなが訪れた酒屋や出会ったお酒の記録",
);
export default function VisitsPage() {
  return <PublicFootprints />;
}
