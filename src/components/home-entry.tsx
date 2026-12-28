"use client";

import { lazy, Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { HomePageLoader } from "@/components/home-page-loader";
import { HomeRedirect } from "@/components/home-redirect";
import { DetailLoading } from "@/components/detail-loading";
import { legacyMasterEditHref } from "@/lib/master-navigation";
import type { EntityType } from "@/lib/types";

const ShopPageLoader = lazy(() =>
  import("@/components/shop-page-loader").then((module) => ({
    default: module.ShopPageLoader,
  })),
);
const EditDetailClient = lazy(() =>
  import("@/components/edit-detail-client").then((module) => ({
    default: module.EditDetailClient,
  })),
);

const entryParamNames = [
  "brand_id",
  "shop_id",
  "map_lat",
  "map_lng",
  "map_zoom",
  "map_prefecture",
  "region_prefecture",
  "region_city",
  "visit_filter",
  "interest",
  "error",
] as const;

export function HomeEntry({
  ready,
  detailShell = false,
  browserLocation,
}: {
  ready: boolean;
  detailShell?: boolean;
  browserLocation?: { pathname: string; search: string };
}) {
  const searchParams = useSearchParams();
  const [initialLocation, setLocation] = useState<{
    pathname: string;
    search: string;
  } | null>(null);
  const location = browserLocation ?? initialLocation;
  const legacyEdit = location
    ? legacyMasterEditHref(
        location.pathname,
        new URLSearchParams(location.search),
      )
    : undefined;
  useEffect(() => {
    setLocation({
      pathname: window.location.pathname,
      search: window.location.search,
    });
  }, []);
  useEffect(() => {
    if (!location) return;
    if (legacyEdit) {
      window.location.replace(legacyEdit);
      return;
    }
    const legacyBrand = /^\/shops\/([^/]+)\/brands\/[^/]+\/?$/.exec(
      location.pathname,
    );
    if (legacyBrand) window.location.replace(`/shops/${legacyBrand[1]}`);
    else if (location.pathname === "/admin/brand-requests")
      window.location.replace("/brands");
  }, [location, legacyEdit]);
  if (!location)
    return detailShell ? (
      <DetailLoading />
    ) : (
      <main id="main" className="explore" />
    );
  if (legacyEdit) return <DetailLoading />;
  if (location.pathname === "/") {
    const query = browserLocation?.search ?? searchParams.toString();
    const params = new URLSearchParams(query);
    const entryKey = entryParamNames
      .map((name) => `${name}=${params.get(name) ?? ""}`)
      .join("&");
    return <HomePageLoader key={entryKey} ready={ready} query={query} />;
  }
  const shop = /^\/shops\/([^/]+)\/?$/.exec(location.pathname);
  if (shop)
    return (
      <Suspense fallback={<DetailLoading label="酒屋情報" />}>
        <ShopPageLoader
          key={shop[1]}
          shopId={decodeURIComponent(shop[1])}
          query={location.search}
        />
      </Suspense>
    );
  const publicMaster = /^\/(brands|breweries)\/([^/]+)\/?$/.exec(
    location.pathname,
  );
  if (publicMaster) {
    const type = publicMaster[1] === "brands" ? "brand" : "brewery";
    return (
      <Suspense
        fallback={<DetailLoading label={type === "brand" ? "銘柄" : "酒蔵"} />}
      >
        <EditDetailClient
          key={`${type}:${publicMaster[2]}`}
          type={type}
          recordId={decodeURIComponent(publicMaster[2])}
          query={location.search}
        />
      </Suspense>
    );
  }
  const edit = /^\/edit\/(shop|brand|brewery)\/(new)\/?$/.exec(
    location.pathname,
  );
  if (edit)
    return (
      <Suspense fallback={<main id="main" className="page narrow" />}>
        <EditDetailClient
          type={edit[1] as EntityType}
          recordId={decodeURIComponent(edit[2])}
          query={location.search}
        />
      </Suspense>
    );
  return <HomeRedirect />;
}
