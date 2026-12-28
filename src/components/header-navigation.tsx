"use client";

import {
  Suspense,
  useEffect,
  useRef,
  useState,
  type FocusEvent,
  type MouseEvent,
} from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  ChartNoAxesColumn,
  CircleQuestionMark,
  History,
  Menu,
  Plus,
  Settings,
  ShieldCheck,
  X,
} from "lucide-react";
import { HeaderAuth, type HeaderViewer } from "@/components/header-auth";
import { BookmarkIcon } from "./bookmark-icon";
import { NavigationIcon } from "@/components/navigation-icon";
import { latestAnnouncementTime } from "@/lib/announcements";
import { supabase } from "@/lib/supabase/browser";
import { publicLedgerThreshold } from "@/lib/shop-visits";
import { fetchJson } from "@/lib/client";
import { masterRegistrationHref } from "@/lib/master-navigation";

const directoryLinks = [
  {
    href: "/shops",
    label: "酒屋",
    icon: (
      <NavigationIcon
        name="shop"
        size={24}
        className="header-directory-menu-icon"
      />
    ),
  },
  {
    href: "/brands",
    label: "銘柄",
    icon: (
      <NavigationIcon
        name="brand"
        size={24}
        className="header-directory-menu-icon"
      />
    ),
  },
  {
    href: "/breweries",
    label: "酒蔵",
    icon: (
      <NavigationIcon
        name="brewery"
        size={24}
        className="header-directory-menu-icon"
      />
    ),
  },
  {
    href: "/shun",
    label: "旬",
    icon: (
      <NavigationIcon
        name="trending"
        size={24}
        className="header-directory-menu-icon"
      />
    ),
  },
] as const;

const seenAnnouncementKey = "saketan:announcements:seen";

function useAnnouncementUnread(current: boolean) {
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

  return !current && hasUpdate;
}

function AnnouncementLink({
  current,
  unread,
  inMenu = false,
}: {
  current: boolean;
  unread: boolean;
  inMenu?: boolean;
}) {
  const label = unread ? "お知らせ（新着あり）" : "お知らせ";
  return (
    <Link
      href="/announcements"
      className={
        inMenu ? "header-menu-announcement" : "header-announcement-link"
      }
      aria-label={label}
      title={label}
      aria-current={current ? "page" : undefined}
      data-unread={unread}
    >
      <span className="header-notification-art" aria-hidden="true" />
      {inMenu && <span>{label}</span>}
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

function usePublicLedgerVisibility(pathname: string, initialPostCount: number) {
  const [showFootprints, setShowFootprints] = useState(
    initialPostCount >= publicLedgerThreshold,
  );
  useEffect(() => {
    let controller: AbortController | undefined;
    async function refreshLedgerLink() {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      const db = await supabase();
      if (!db || signal.aborted) return;
      const { data } = await db
        .from("shop_comments")
        .select("id")
        .eq("is_deleted", false)
        .limit(publicLedgerThreshold)
        .abortSignal(signal);
      if (!signal.aborted && data)
        setShowFootprints(data.length >= publicLedgerThreshold);
    }
    void refreshLedgerLink();
    window.addEventListener("saketan:ledger-changed", refreshLedgerLink);
    return () => {
      controller?.abort();
      window.removeEventListener("saketan:ledger-changed", refreshLedgerLink);
    };
  }, [pathname]);
  return showFootprints;
}

function DirectoryLinks({
  pathname,
  showFootprints,
}: {
  pathname: string;
  showFootprints: boolean;
}) {
  return (
    <>
      <Link
        href="/"
        aria-label="地図"
        title="地図"
        aria-current={pathname === "/" ? "page" : undefined}
      >
        <NavigationIcon name="map" size={26} />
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
                  <NavigationIcon
                    name="ledger"
                    size={24}
                    className="header-directory-menu-icon"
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

function InterestLink({ pathname }: { pathname: string }) {
  const params = useSearchParams();
  const ledger = pathname === "/my-ledger";
  const interest = params.get("interest");
  const brand =
    pathname === "/brands" ||
    pathname.startsWith("/brands/") ||
    (ledger && (interest === "brand" || params.get("tab") === "brands"));
  return (
    <Link
      href={brand ? "/my-ledger?interest=brand" : "/my-ledger?interest=shop"}
      prefetch={false}
      aria-current={ledger && interest ? "page" : undefined}
    >
      <BookmarkIcon />
      気になる
    </Link>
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

export function HeaderNavigation({
  initialPostCount = 0,
}: {
  initialPostCount?: number;
}) {
  const pathname = usePathname();
  const navigationRef = useRef<HTMLElement>(null);
  const showFootprints = usePublicLedgerVisibility(pathname, initialPostCount);
  const [viewer, setViewer] = useState<HeaderViewer | null>();
  const announcementCurrent = pathname === "/announcements";
  const announcementUnread = useAnnouncementUnread(announcementCurrent);

  useEffect(() => {
    const element = navigationRef.current?.closest(".header");
    if (!(element instanceof HTMLElement)) return;
    const header = element;

    const directionThreshold = 12;
    const scrollPosition = () =>
      Math.max(
        0,
        Math.min(
          window.scrollY,
          document.documentElement.scrollHeight - window.innerHeight,
        ),
      );
    let anchor = scrollPosition();

    function showHeader() {
      header.removeAttribute("data-scroll-hidden");
      anchor = scrollPosition();
    }

    function updateHeader() {
      const top = scrollPosition();
      if (
        top <= header.offsetHeight ||
        header.querySelector(".header-menu-details[open], :focus-visible")
      ) {
        showHeader();
        return;
      }
      if (header.hasAttribute("data-scroll-hidden")) {
        anchor = Math.max(anchor, top);
        if (anchor - top >= directionThreshold) showHeader();
      } else {
        anchor = Math.min(anchor, top);
        if (top - anchor >= directionThreshold) {
          header.setAttribute("data-scroll-hidden", "");
          anchor = top;
        }
      }
    }

    showHeader();
    window.addEventListener("scroll", updateHeader, { passive: true });
    window.addEventListener("resize", showHeader);
    window.addEventListener("pageshow", showHeader);
    header.addEventListener("focusin", showHeader);
    return () => {
      window.removeEventListener("scroll", updateHeader);
      window.removeEventListener("resize", showHeader);
      window.removeEventListener("pageshow", showHeader);
      header.removeEventListener("focusin", showHeader);
      showHeader();
    };
  }, [pathname]);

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
          if (!request.signal.aborted)
            setViewer((previous) => previous ?? null);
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
    <nav
      ref={navigationRef}
      className="header-navigation"
      aria-label="メインメニュー"
    >
      <div className="header-directory-links">
        <DirectoryLinks pathname={pathname} showFootprints={showFootprints} />
      </div>

      <AnnouncementLink
        current={announcementCurrent}
        unread={announcementUnread}
      />

      <Link
        href="/my-ledger"
        className="header-personal-ledger-link"
        aria-label="わたしの酒帳"
        title="わたしの酒帳"
        aria-current={pathname === "/my-ledger" ? "page" : undefined}
      >
        <NavigationIcon name="personal-ledger" size={26} />
      </Link>

      <div className="header-account">
        <HeaderAuth viewer={viewer} current={pathname === "/account"} />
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
        <summary
          className="header-menu-trigger"
          data-announcement-unread={announcementUnread}
        >
          <Menu
            className="header-menu-open-icon"
            size={21}
            aria-hidden="true"
          />
          <X className="header-menu-close-icon" size={21} aria-hidden="true" />
          <span className="sr-only">
            {announcementUnread ? "メニュー（新着のお知らせあり）" : "メニュー"}
          </span>
        </summary>
        <span className="header-menu-backdrop" aria-hidden="true" />
        <div className="header-menu-panel">
          <div className="header-menu-section header-menu-mobile-only header-menu-directories">
            <DirectoryLinks
              pathname={pathname}
              showFootprints={showFootprints}
            />
          </div>
          <div className="header-menu-section">
            <AnnouncementLink
              current={announcementCurrent}
              unread={announcementUnread}
              inMenu
            />
            <Suspense>
              <InterestLink pathname={pathname} />
            </Suspense>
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
              <Link
                href="/admin/analytics"
                prefetch={false}
                aria-current={
                  pathname === "/admin/analytics" ? "page" : undefined
                }
              >
                <ChartNoAxesColumn size={19} aria-hidden="true" />
                アクセス解析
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
