"use client";

import { useSyncExternalStore } from "react";
import { getMutationRevision, subscribeDataChanges } from "@/lib/read-cache";

export function useDataRevision() {
  return useSyncExternalStore(
    subscribeDataChanges,
    getMutationRevision,
    () => 0,
  );
}
