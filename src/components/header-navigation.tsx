"use client";

import { useEffect, useState, type FocusEvent, type MouseEvent } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bell,
  CircleQuestionMark,
  TrendingUp,
  History,
  Map,
  Menu,
  Plus,
  Settings,
  ShieldCheck,
  X,
} from "lucide-react";
import { HeaderAuth, type HeaderViewer } from "@/components/header-auth";
import { SakeLedgerIcon } from "@/components/sake-ledger-icon";
import { BrandBottleArt } from "@/components/brand-card-art";
import { PlaceCardArt } from "@/components/place-card-art";
import { latestAnnouncementTime } from "@/lib/announcements";
import { supabase } from "@/lib/supabase/browser";
import { fetchJson } from "@/lib/client";
import { masterRegistrationHref } from "@/lib/master-navigation";

const directoryLinks = [
  {
    href: "/shops",
    label: "酒屋",
    icon: <PlaceCardArt type="shop" className="header-directory-menu-icon" />,
  },
  {
    href: "/brands",
    label: "銘柄",
    icon: <BrandBottleArt className="header-directory-menu-icon" />,
  },
  {
    href: "/breweries",
    label: "酒蔵",
    icon: (
      <PlaceCardArt type="brewery" className="header-directory-menu-icon" />
    ),
  },
  {
    href: "/shun",
    label: "旬",
    icon: (
      <TrendingUp
        className="header-directory-menu-icon"
        size={19}
        aria-hidden="true"
      />
    ),
  },
] as const;

const seenAnnouncementKey = "saketan:announcements:seen";

function AnnouncementLink({ current }: { current: boolean }) {
  const [hasUpdate, setHasUpdate] = useState(false);

  useEffect(() => {
    if (!latestAnnouncementTime) return;
    try {
      const storage = window.localStorage;
      const lastSeen = Number(storage.getItem(seenAnnouncementKey)) || 0;
      if (current && lastSeen < latestAnnouncementTime)
        storage.setItem(seenAnnouncementKey, String(latestAnnouncementTime));
      setHasUpdate(!current && lastSeen < latestAnnouncementTime);
    } catch {
      setHasUpdate(false);
    }
    function onStorage(event: StorageEvent) {
      if (event.key === seenAnnouncementKey || event.key === null)
        setHasUpdate(
          !current && Number(event.newValue) < latestAnnouncementTime,
        );
    }
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [current]);

  const unread = !current && hasUpdate;
  const label = unread ? "お知らせ（新着あり）" : "お知らせ";
  return (
    <Link
      href="/announcements"
      className="header-announcement-link"
      aria-label={label}
      title={label}
      aria-current={current ? "page" : undefined}
      data-unread={unread}
    >
      <Bell size={20} aria-hidden="true" />
    </Link>
  );
}

function HistoryLink() {
  const pathname = usePathname();
  return (
    <Link
      href="/history"
      aria-label="更新履歴"
      aria-current={
        pathname === "/history" || pathname.startsWith("/history/")
          ? "page"
          : undefined
      }
    >
      <History size={19} aria-hidden="true" />
      更新履歴
    </Link>
  );
}

function DirectoryLinks() {
  const pathname = usePathname();
  const [showFootprints, setShowFootprints] = useState(false);
  useEffect(() => {
    let active = true;
    void (async () => {
      const db = await supabase();
      if (!db) return;
      const { count } = await db
        .from("shop_comments")
        .select("id", { head: true, count: "exact" })
        .eq("is_deleted", false);
      if (active) setShowFootprints((count ?? 0) >= 10);
    })();
    return () => {
      active = false;
    };
  }, [pathname]);
  return (
    <>
      <Link
        href="/"
        aria-label="地図"
        title="地図"
        aria-current={pathname === "/" ? "page" : undefined}
      >
        <Map size={19} aria-hidden="true" />
        <span>地図</span>
      </Link>
      {[
        ...directoryLinks,
        ...(showFootprints
          ? [
              {
                href: "/visits",
                label: "酒帳",
                icon: (
                  <SakeLedgerIcon
                    className="header-directory-menu-icon"
                    size={19}
                  />
                ),
              },
            ]
          : []),
      ].map(({ href, label, icon }) => (
        <Link
          key={href}
          href={href}
          aria-current={
            pathname === href || pathname.startsWith(`${href}/`)
              ? "page"
              : undefined
          }
        >
          {icon}
          <span>{label}</span>
        </Link>
      ))}
    </>
  );
}

function closeAfterNavigation(event: MouseEvent<HTMLDetailsElement>) {
  if (event.target instanceof Element && event.target.closest("a"))
    event.currentTarget.removeAttribute("open");
}

function closeOnFocusOut(event: FocusEvent<HTMLDetailsElement>) {
  const nextTarget = event.relatedTarget;
  if (
    !(nextTarget instanceof Node) ||
    !event.currentTarget.contains(nextTarget)
  )
    event.currentTarget.removeAttribute("open");
}

export function HeaderNavigation() {
  const pathname = usePathname();
  const [viewer, setViewer] = useState<HeaderViewer | null>();

  useEffect(() => {
    let controller: AbortController | undefined;
    function refreshViewer() {
      controller?.abort();
      const request = new AbortController();
      controller = request;
      void fetchJson<HeaderViewer>(
        "/api/viewer",
        { cache: "no-store", signal: request.signal },
        "アカウント情報を取得できませんでした",
      )
        .then((result) => {
          if (!request.signal.aborted) setViewer(result);
        })
        .catch(() => {
          if (!request.signal.aborted) setViewer(null);
        });
    }
    refreshViewer();
    window.addEventListener("saketan:profile-changed", refreshViewer);
    return () => {
      controller?.abort();
      window.removeEventListener("saketan:profile-changed", refreshViewer);
    };
  }, []);

  return (
    <nav className="header-navigation" aria-label="メインメニュー">
      <div className="header-directory-links">
        <DirectoryLinks />
      </div>

      <AnnouncementLink current={pathname === "/announcements"} />

      <div className="header-account">
        <HeaderAuth viewer={viewer} />
      </div>

      <details
        className="header-menu-details"
        onClick={closeAfterNavigation}
        onBlur={closeOnFocusOut}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || !event.currentTarget.open) return;
          event.preventDefault();
          event.currentTarget.open = false;
          event.currentTarget.querySelector("summary")?.focus();
        }}
      >
        <summary className="header-menu-trigger">
          <Menu
            className="header-menu-open-icon"
            size={21}
            aria-hidden="true"
          />
          <X className="header-menu-close-icon" size={21} aria-hidden="true" />
          <span className="sr-only">メニュー</span>
        </summary>
        <span className="header-menu-backdrop" aria-hidden="true" />
        <div className="header-menu-panel">
          <div className="header-menu-section header-menu-mobile-only header-menu-directories">
            <DirectoryLinks />
          </div>
          <div className="header-menu-section">
            <HistoryLink />
            <Link
              href="/help"
              aria-current={pathname === "/help" ? "page" : undefined}
            >
              <CircleQuestionMark size={19} aria-hidden="true" />
              このサイトについて
            </Link>
            <Link
              href="/privacy"
              aria-current={pathname === "/privacy" ? "page" : undefined}
            >
              <ShieldCheck size={19} aria-hidden="true" />
              プライバシーポリシー
            </Link>
          </div>
          {viewer?.admin && (
            <div className="header-menu-section">
              <Link href="/admin" prefetch={false}>
                <Settings size={19} aria-hidden="true" />
                管理設定
              </Link>
            </div>
          )}
          <div className="header-menu-section header-menu-mobile-only">
            <a
              className="button"
              href={masterRegistrationHref("shop", pathname)}
              onClick={(event) => {
                const { pathname, search } = window.location;
                event.currentTarget.href = masterRegistrationHref(
                  "shop",
                  pathname + search,
                );
              }}
            >
              <Plus size={19} aria-hidden="true" />
              新しい酒屋を登録
            </a>
          </div>
        </div>
      </details>
    </nav>
  );
}
