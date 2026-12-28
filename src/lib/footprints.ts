import { z } from "zod";

export const footprintTypes = ["brand", "shop"] as const;
export type FootprintType = (typeof footprintTypes)[number];

// Only fixed page types reach analytics. Never include filters or query strings.
export const pageRoutes = {
  map: ["/", "地図"],
  shops: ["/shops", "酒屋一覧"],
  brands: ["/brands", "銘柄一覧"],
  breweries: ["/breweries", "酒蔵一覧"],
  shun: ["/shun", "旬"],
  visits: ["/visits", "公開酒帳"],
  my_ledger: ["/my-ledger", "わたしの酒帳"],
  history: ["/history", "更新履歴"],
  announcements: ["/announcements", "お知らせ"],
  post: ["/post", "取扱銘柄の編集"],
  new_shop: ["/edit/shop/new", "酒屋登録"],
  new_brand: ["/edit/brand/new", "銘柄登録"],
  new_brewery: ["/edit/brewery/new", "酒蔵登録"],
  account: ["/account", "アカウント"],
  login: ["/login", "ログイン"],
  help: ["/help", "このサイトについて"],
  privacy: ["/privacy", "プライバシーポリシー"],
} as const;
const pageTypes = Object.keys(pageRoutes) as (keyof typeof pageRoutes)[];

export function pageTypeForPath(pathname: string) {
  const path = pathname.replace(/\/$/u, "") || "/";
  return pageTypes.find((key) => pageRoutes[key][0] === path) ?? null;
}

export const footprintViewSchema = z.union([
  z.object({
    type: z.enum([...footprintTypes, "brewery"]),
    id: z.uuid(),
    browserId: z.uuid().optional(),
  }),
  z.object({
    type: z.enum(pageTypes),
    id: z.null(),
    browserId: z.uuid().optional(),
  }),
]);
export type ViewType = z.infer<typeof footprintViewSchema>["type"];

export type FootprintRank = {
  ranking: "trend" | "total";
  rank_number: number;
  id: string;
  name: string;
  name_kana: string | null;
  subtitle: string | null;
  views: number;
  recent_views: number;
  previous_views: number;
  carrying_shop_count: number | null;
  sakenowa_rank: number | null;
  sakenowa_area_rank: number | null;
  sakenowa_area_name: string | null;
};

export function isFootprintBot(userAgent: string | null) {
  return (
    !userAgent?.trim() ||
    /bot|crawler|spider|slurp|headless|lighthouse|preview|prerender|googleother|google-inspectiontool|facebookexternalhit|facebookcatalog|curl|wget|python-requests|httpclient|go-http-client/i.test(
      userAgent,
    )
  );
}
