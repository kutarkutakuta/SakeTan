import Link from "next/link";
import { HeaderNavigation } from "@/components/header-navigation";
import { initialPublicPostCount } from "@/lib/static-details";

export function Header() {
  return (
    // Display extensions can add classes to the header before hydration.
    <header className="header" suppressHydrationWarning>
      <Link href="/" className="logo" aria-label="さけのありか ホーム">
        <img className="logo-icon" src="/brand-icon.png" alt="" width="36" height="36" />
        <span className="logo-title">さけのありか</span>
      </Link>
      <HeaderNavigation initialPostCount={initialPublicPostCount()} />
    </header>
  );
}
