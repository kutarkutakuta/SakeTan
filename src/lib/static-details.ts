import "server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { PublicDetailSnapshot } from "./public-detail";

let snapshot: PublicDetailSnapshot | undefined;

// This file is prepared once before next build; rendering pages never queries DB.
export function staticDetails() {
  snapshot ??= JSON.parse(
    readFileSync(join(process.cwd(), ".generated/public-details.json"), "utf8"),
  ) as PublicDetailSnapshot;
  return snapshot;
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
