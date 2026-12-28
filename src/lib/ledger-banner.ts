// Read a static NAINS banner tag. Never execute scripts or inject the supplied HTML.
export type LedgerBanner = { href: string; src: string };
export type LedgerBanners = { desktop?: LedgerBanner; mobile?: LedgerBanner };

function readBanner(tag: unknown): LedgerBanner | undefined {
  if (typeof tag !== "string" || tag.length > 4096) return;
  const parts = tag.trim().match(/^<a\s+([^>]+)>\s*<img\s+([^>]+)>\s*<\/a>$/iu);
  if (!parts) return;
  const href = parts[1]
    .match(
      /(?:^|\s)href=["']((?:https:)?\/\/ck\.jp\.ap\.valuecommerce\.com\/servlet\/referral\?sid=\d+&(?:amp;)?pid=\d+)["']/iu,
    )?.[1]
    ?.replace("&amp;", "&");
  const src = parts[2]
    .match(
      /(?:^|\s)src=["']((?:https:)?\/\/ad\.jp\.ap\.valuecommerce\.com\/servlet\/gifbanner\?sid=\d+&(?:amp;)?pid=\d+)["']/iu,
    )?.[1]
    ?.replace("&amp;", "&");
  if (!href || !src || href.split("?")[1] !== src.split("?")[1]) return;
  return { href, src };
}

export function ledgerBanners(
  env: Record<string, unknown>,
): LedgerBanners | undefined {
  const desktop = readBanner(env.MINSAKA_BANNER_728X90);
  const mobile = readBanner(env.MINSAKA_BANNER_320X100);
  if (desktop || mobile) return { desktop, mobile };
}
