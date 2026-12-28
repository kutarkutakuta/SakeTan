import "server-only";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { PublicDetailSnapshot } from "./public-detail";

const snapshotPath = join(process.cwd(), ".generated/public-details.json");
let snapshot: PublicDetailSnapshot | undefined;

// This file is prepared once before next build; rendering pages never queries DB.
export function staticDetails() {
  snapshot ??= JSON.parse(readFileSync(snapshotPath, "utf8")) as PublicDetailSnapshot;
  return snapshot;
}

export function publishedDirectoryStats() {
  // A fresh local checkout may not have run the sitemap generator yet.
  if (!existsSync(snapshotPath)) return null;
  const { shops, brands, breweries } = staticDetails();
  return {
    shops: Object.keys(shops).length,
    brands: Object.keys(brands).length,
    breweries: Object.keys(breweries).length,
    month: statSync(snapshotPath).mtime.toLocaleDateString("ja-JP", {
      timeZone: "Asia/Tokyo",
      year: "numeric",
      month: "long",
    }),
  };
}

export function initialPublicPostCount() {
  if (process.env.NODE_ENV !== "production") return 0;
  try {
    return staticDetails().publicPostCount ?? 0;
  } catch {
    // The client refreshes the public ledger visibility if the snapshot is unavailable.
    return 0;
  }
}
