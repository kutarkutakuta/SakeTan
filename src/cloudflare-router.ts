// Static assets bypass this Worker, keeping Next's server runtime out of
// ordinary page navigation.
import {
  legacyEditIndexHref,
  legacyMasterEditHref,
} from "./lib/master-navigation";
import { shoppingProducts } from "./lib/shopping-products";

type Assets = { fetch(request: Request): Promise<Response> };
type Env = { ASSETS: Assets } & Record<string, unknown>;

export default {
  async scheduled(controller: { scheduledTime: number }, env: Env) {
    const { refreshScheduledInstagramProfiles } =
      await import("./lib/instagram-profile-scheduled");
    const expiredOnly =
      new Date(controller.scheduledTime).getUTCMinutes() % 10 !== 0;
    const [instagram, dealers] = await Promise.allSettled([
      refreshScheduledInstagramProfiles(env, expiredOnly),
      expiredOnly &&
        import("./lib/dealer-scheduled").then(({ checkDealerPage }) =>
          checkDealerPage(env),
        ),
    ]);
    if (dealers.status === "rejected")
      console.error("Dealer check failed", dealers.reason);
    if (instagram.status === "rejected") throw instagram.reason;
  },
  async fetch(request: Request, env: Env, ctx: unknown) {
    const url = new URL(request.url);
    if (url.pathname === "/auth/login" && request.method !== "POST")
      return new Response(null, { status: 405, headers: { Allow: "POST" } });
    if (
      url.pathname.startsWith("/auth/") ||
      url.pathname === "/api/admin/dealer-preview" ||
      url.pathname === "/api/instagram/recent-posts" ||
      url.pathname === "/api/instagram/save-master" ||
      url.pathname === "/api/footprints/view" ||
      url.pathname === "/api/breweries/icon"
    ) {
      // @ts-ignore OpenNext generates this module after Next's type check.
      const { default: nextWorker } = await import("../.open-next/worker.js");
      return nextWorker.fetch(request, env, ctx);
    }

    if (request.method !== "GET" && request.method !== "HEAD")
      return new Response(null, { status: 405 });
    if (url.pathname === "/api/shopping/products") {
      if (request.method !== "GET") return new Response(null, { status: 405 });
      return shoppingProducts(request, env);
    }
    if (url.pathname.startsWith("/api/"))
      return Response.json(
        { error: "ページを再読み込みしてください" },
        { status: 410, headers: { "Cache-Control": "no-store" } },
      );

    const legacyBrand = /^\/shops\/([^/]+)\/brands\/[^/]+\/?$/.exec(
      url.pathname,
    );
    if (legacyBrand)
      return Response.redirect(new URL(`/shops/${legacyBrand[1]}`, url), 308);
    if (url.pathname === "/admin/brand-requests")
      return Response.redirect(new URL("/brands", url), 308);
    if (url.pathname === "/contribute" || url.pathname === "/contribute/")
      return Response.redirect(new URL("/help#contribute", url), 308);
    if (url.pathname === "/footprints" || url.pathname === "/footprints/") {
      url.pathname = "/shun";
      return Response.redirect(url, 308);
    }

    if (
      url.pathname === "/account/footprints" ||
      url.pathname === "/account/footprints/"
    ) {
      url.pathname = "/my-ledger";
      url.hash = "";
      return Response.redirect(url, 308);
    }

    if (url.pathname === "/robots.txt" || url.pathname === "/sitemap.xml")
      return env.ASSETS.fetch(request);

    if (url.pathname === "/edit" || url.pathname === "/edit/") {
      const { searchParams } = url;
      const destination = legacyEditIndexHref(
        searchParams.get("type"),
        searchParams.get("q"),
      );
      return Response.redirect(new URL(destination, url), 308);
    }

    const legacyMaster = legacyMasterEditHref(url.pathname, url.searchParams);
    if (legacyMaster) return Response.redirect(new URL(legacyMaster, url), 308);

    if (
      /^\/shops\/[^/]+\/?$/.test(url.pathname) ||
      /^\/(brands|breweries)\/[^/]+\/?$/.test(url.pathname) ||
      /^\/edit\/(shop|brand|brewery)\/[^/]+\/?$/.test(url.pathname)
    ) {
      // Built public details bypass this Worker via asset-first routing.
      // Only new records and edit URLs need the browser-driven fallback.
      const shell = new URL("/detail-shell", url);
      return env.ASSETS.fetch(new Request(shell, request));
    }
    // Missing scripts and images must not be replaced by home page HTML.
    if (
      url.pathname.startsWith("/_next/") ||
      /\/[^/]+\.[^/]+$/.test(url.pathname)
    )
      return new Response("Not Found", { status: 404 });
    return Response.redirect(new URL("/", url), 307);
  },
};
