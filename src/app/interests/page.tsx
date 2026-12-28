"use client";

import { useEffect } from "react";

export default function InterestsPage() {
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    params.set("interest", params.get("tab") === "brand" ? "brand" : "shop");
    params.delete("tab");
    window.location.replace("/my-ledger?" + params);
  }, []);
  return <p role="status">わたしの酒帳を開いています…</p>;
}
