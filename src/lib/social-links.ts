const socialDomains = {
  x: ["x.com", "twitter.com"],
  instagram: ["instagram.com"],
  facebook: ["facebook.com", "fb.com", "fb.me"],
} as const;

type SocialPlatform = keyof typeof socialDomains;
export const socialLinkSlots = 3;

export function instagramPermalink(value?: string | null) {
  if (!value) return undefined;
  const match =
    /^https:\/\/(?:www\.)?instagram\.com\/(p|reel|tv)\/([a-z\d_-]{1,128})\/?(?:[?#]\S*)?$/i.exec(
      value,
    );
  return match
    ? "https://www.instagram.com/" + match[1] + "/" + match[2] + "/"
    : undefined;
}

export function socialPlatform(value: string) {
  if (!/^https?:\/\//i.test(value) || /[\s\\]/.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.username || url.password) return null;
    const entries = Object.entries(socialDomains) as [
      SocialPlatform,
      readonly string[],
    ][];
    return (
      entries.find(([, domains]) =>
        domains.some(
          (domain) =>
            url.hostname === domain || url.hostname.endsWith(`.${domain}`),
        ),
      )?.[0] ?? null
    );
  } catch {
    return null;
  }
}

export function socialUrls(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  return values.filter((value): value is string => typeof value === "string");
}
