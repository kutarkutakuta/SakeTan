import Link from "next/link";
import { ChevronRight } from "lucide-react";

export function ListingCorrectionLink() {
  return (
    <p className="listing-correction-link">
      <Link href="/help#listing-corrections" className="entity-name-link">
        掲載内容の修正・掲載停止
        <ChevronRight size={14} aria-hidden="true" />
      </Link>
    </p>
  );
}
