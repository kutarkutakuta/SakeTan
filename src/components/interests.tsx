"use client";

import Link from "next/link";
import { EntityDirectory } from "./entity-directory";
import { usePersonalMarks } from "./personal-marks";

export function Interests({ type }: { type: "brand" | "shop" }) {
  const { marks, ready, failed, retry } = usePersonalMarks();
  return (
    <section
      className="directory-page"
      aria-label={type === "shop" ? "気になる酒屋" : "気になる銘柄"}
    >
      {failed ? (
        <p role="alert">
          気になる酒屋・銘柄を読み込めませんでした。{" "}
          <button className="inline-link" onClick={retry}>
            再読み込み
          </button>
        </p>
      ) : !ready ? (
        <p role="status">読み込み中…</p>
      ) : marks[type].size ? (
        <EntityDirectory key={type} type={type} savedOnly />
      ) : (
        <p className="directory-feedback">
          <Link href={type === "shop" ? "/shops" : "/brands"}>
            {type === "shop" ? "酒屋一覧" : "銘柄一覧"}
          </Link>
          で、しおりを押すとここに表示されます。
        </p>
      )}
    </section>
  );
}
