import { z } from "zod";

export const footprintTypes = ["brand", "shop"] as const;
export type FootprintType = (typeof footprintTypes)[number];

export const footprintViewSchema = z.object({
  type: z.enum(footprintTypes),
  id: z.uuid(),
  browserId: z.uuid().optional(),
});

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
