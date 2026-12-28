"use client";

import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import { DetailLoading } from "@/components/detail-loading";
import { useDetailCanonical } from "@/components/use-detail-canonical";
import { useFootprintView } from "./use-footprint-view";
import { pageTypeForPath } from "@/lib/footprints";
import {
  browserMapLocation,
  mapNavigationEvent,
  navigateMapPage,
  navigateWithRetainedMap,
} from "@/lib/map-view";

const HomeEntry = lazy(() =>
  import("@/components/home-entry").then((module) => ({
    default: module.HomeEntry,
  })),
);

function clickedUrl(event: MouseEvent) {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey ||
    event.altKey
  )
    return null;
  const anchor =
    event.target instanceof Element
      ? event.target.closest<HTMLAnchorElement>("a[href]")
      : null;
  if (
    !anchor ||
    (anchor.target && anchor.target !== "_self") ||
    anchor.hasAttribute("download")
  )
    return null;
  const url = new URL(anchor.href);
  return url.origin === window.location.origin &&
    (url.pathname !== window.location.pathname ||
      url.search !== window.location.search)
    ? url
    : null;
}

function RouteObserver({ onChange }: { onChange: () => void }) {
  const pathname = usePathname();
  useFootprintView(pageTypeForPath(pathname), null, true);
  useEffect(onChange, [pathname, onChange]);
  return null;
}

function BrowserMapPage({
  ready,
  location,
}: {
  ready: boolean;
  location: NonNullable<ReturnType<typeof browserMapLocation>>;
}) {
  const isMap = location.pathname === "/";
  useDetailCanonical(isMap ? "/" : null);
  useEffect(() => {
    const isRegistration = location.pathname.startsWith("/edit/");
    if (!isMap && !isRegistration) return;
    const previousTitle = document.title;
    const title = isMap
      ? "みんなで作る酒屋マップ - さけのありか"
      : "登録情報 - さけのありか";
    document.title = title;
    return () => {
      if (document.title === title) document.title = previousTitle;
    };
  }, [isMap, location.pathname]);
  return (
    <HomeEntry ready={ready} browserLocation={location} detailShell={!isMap} />
  );
}

export function MapPageNavigation({
  children,
  ready,
}: {
  children: ReactNode;
  ready: boolean;
}) {
  const router = useRouter();
  const [location, setLocation] =
    useState<ReturnType<typeof browserMapLocation>>(null);
  const sync = useCallback(() => {
    const next = browserMapLocation();
    setLocation((current) =>
      current?.pathname === next?.pathname && current?.search === next?.search
        ? current
        : next,
    );
  }, []);

  useEffect(() => {
    // Ordinary internal anchors must also keep the map when moving between
    // pages that can be loaded in the current document.
    const followBrowserPage = (event: MouseEvent) => {
      const url = clickedUrl(event);
      if (url && navigateWithRetainedMap(url.href, (href) => router.push(href)))
        event.preventDefault();
    };
    const returnToMap = (event: MouseEvent) => {
      if (!browserMapLocation()) return;
      const url = clickedUrl(event);
      if (url?.pathname !== "/") return;
      event.preventDefault();
      navigateMapPage(url.href);
    };
    window.addEventListener(mapNavigationEvent, sync);
    window.addEventListener("popstate", sync);
    document.addEventListener("click", followBrowserPage);
    document.addEventListener("click", returnToMap, true);
    return () => {
      window.removeEventListener(mapNavigationEvent, sync);
      window.removeEventListener("popstate", sync);
      document.removeEventListener("click", followBrowserPage);
      document.removeEventListener("click", returnToMap, true);
    };
  }, [router, sync]);

  return (
    <>
      <Suspense fallback={null}>
        <RouteObserver onChange={sync} />
      </Suspense>
      {location ? (
        <Suspense fallback={<DetailLoading />}>
          <BrowserMapPage
            key={location.pathname + location.search}
            ready={ready}
            location={location}
          />
        </Suspense>
      ) : (
        children
      )}
    </>
  );
}
