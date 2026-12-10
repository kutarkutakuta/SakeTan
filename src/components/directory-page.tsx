import { Suspense } from "react";
import { EntityDirectory } from "./entity-directory";
import { DirectoryRegistrationButton } from "./directory-registration-button";
import { directoryLabels } from "@/lib/directory-index";
import type { EntityType } from "@/lib/types";

export function DirectoryPage({ type }: { type: EntityType }) {
  const label = directoryLabels[type];
  return (
    <main id="main" className="page directory-page">
      <header className="page-head directory-page-head">
        <h1>{label}一覧</h1>
        <Suspense fallback={null}>
          <DirectoryRegistrationButton type={type} />
        </Suspense>
      </header>
      <Suspense fallback={<p role="status">{label}一覧を読み込んでいます…</p>}>
        <EntityDirectory type={type} />
      </Suspense>
    </main>
  );
}
