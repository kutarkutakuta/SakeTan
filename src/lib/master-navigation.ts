import { z } from "zod";
import type { EntityType } from "./types";

export function masterReturnPath(value: string | null | undefined) {
  if (!value || !value.startsWith("/") || /[\\\u0000-\u0020]/u.test(value))
    return undefined;
  const pathname = value.split(/[?#]/u, 1)[0];
  if (
    [
      "/",
      "/brands",
      "/breweries",
      "/shops",
      "/footprints",
      "/shun",
      "/account",
      "/my-ledger",
      "/account/footprints",
      "/edit",
      "/history",
      "/help",
    ].includes(pathname)
  )
    return value;
  if (pathname === "/post") {
    const shopId = new URL(value, "https://example.test").searchParams.get(
      "shop_id",
    );
    return z.uuid().safeParse(shopId).success ? value : undefined;
  }
  const detail =
    /^\/(?:edit\/(?:brand|brewery|shop)|shops|brands|breweries)\/([^/]+)$/u.exec(
      pathname,
    );
  return detail && z.uuid().safeParse(detail[1]).success ? value : undefined;
}

export function masterRegistrationHref(type: EntityType, from?: string | null) {
  const path = `/edit/${type}/new`;
  const returnTo = masterReturnPath(from);
  return returnTo
    ? `${path}?${new URLSearchParams({ return_to: returnTo })}`
    : path;
}

export function masterDetailPath(type: "brand" | "brewery", id: string) {
  return `/${type === "brand" ? "brands" : "breweries"}/${id}`;
}

export function masterEditHref(
  type: EntityType,
  id: string,
  search?: URLSearchParams,
) {
  const query = new URLSearchParams(search);
  query.set("edit", "1");
  const encodedId = encodeURIComponent(id);
  const path =
    type === "shop" ? `/shops/${encodedId}` : masterDetailPath(type, encodedId);
  return `${path}?${query}`;
}

export function legacyEditIndexHref(
  type?: string | null,
  query?: string | null,
) {
  const path =
    type === "shop" ? "/shops" : type === "brewery" ? "/breweries" : "/brands";
  return query
    ? path + "?" + new URLSearchParams({ q: query.slice(0, 150) })
    : path;
}

export function legacyMasterEditHref(
  pathname: string,
  search: URLSearchParams,
) {
  const match = /^\/edit\/(shop|brand|brewery)\/([a-z0-9-]+)\/?$/iu.exec(
    pathname,
  );
  if (!match || match[2] === "new") return undefined;
  return masterEditHref(match[1].toLowerCase() as EntityType, match[2], search);
}

export function clearMasterEditRequest() {
  const url = new URL(window.location.href);
  if (!url.searchParams.has("edit")) return;
  url.searchParams.delete("edit");
  window.history.replaceState(window.history.state, "", url);
}

export function masterDetailHref(
  type: "brand" | "brewery",
  id: string,
  returnTo: string,
) {
  return `${masterDetailPath(type, id)}?${new URLSearchParams({ return_to: returnTo })}`;
}
