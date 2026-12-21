import {
  ExternalLink,
  Facebook,
  Globe,
  Instagram,
  ShoppingCart,
  type LucideIcon,
} from "lucide-react";
import { socialPlatform, socialUrls } from "@/lib/social-links";
import { websiteUrlSchema } from "@/lib/validation";

const linkLabels = {
  website: "公式サイト",
  shop: "通販サイト",
  x: "X",
  instagram: "Instagram",
  facebook: "Facebook",
  maps: "Google マップ",
};

type LinkKind = keyof typeof linkLabels;

const outlineIcons: Partial<Record<LinkKind, LucideIcon>> = {
  website: Globe,
  shop: ShoppingCart,
  instagram: Instagram,
  facebook: Facebook,
};

const filledPaths: Record<Exclude<LinkKind, "maps">, string> = {
  x: "M18.9 1.15h3.68l-8.04 9.2L24 22.85h-7.4l-5.8-7.59-6.64 7.59H.47l8.6-9.84L0 1.15h7.6l5.24 6.94zm-1.29 19.5h2.04L6.49 3.24H4.3z",
  website:
    "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20ZM5.1 8.7a7.8 7.8 0 0 1 3.2-3.3 12 12 0 0 0-1 3.3H5.1Zm3.8 0C9.5 5.5 10.8 3.6 12 3.6s2.5 1.9 3.1 5.1H8.9Zm7.8 0a12 12 0 0 0-1-3.3 7.8 7.8 0 0 1 3.2 3.3h-2.2ZM4.5 10.2H7a17 17 0 0 0 0 3.6H4.5a8.4 8.4 0 0 1 0-3.6Zm4.1 0h6.8a14 14 0 0 1 0 3.6H8.6a14 14 0 0 1 0-3.6Zm8.4 0h2.5a8.4 8.4 0 0 1 0 3.6H17a17 17 0 0 0 0-3.6ZM5.1 15.3h2.2a12 12 0 0 0 1 3.3 7.8 7.8 0 0 1-3.2-3.3Zm3.8 0h6.2c-.6 3.2-1.9 5.1-3.1 5.1s-2.5-1.9-3.1-5.1Zm7.8 0h2.2a7.8 7.8 0 0 1-3.2 3.3 12 12 0 0 0 1-3.3Z",
  shop: "M2 3h4l1 3h14a1 1 0 0 1 1 1.3L20 14a2 2 0 0 1-1.9 1.5H9L6.4 17H20v2H6.3a2 2 0 0 1-1-3.7l2-1.1L4.5 5H2V3Zm6 17a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Zm10 0a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Z",
  instagram:
    "M7 2h10a5 5 0 0 1 5 5v10a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5Zm5 5a5 5 0 1 0 0 10 5 5 0 0 0 0-10Zm0 2a3 3 0 1 1 0 6 3 3 0 0 1 0-6Zm5.4-3.5a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4Z",
  facebook:
    "M14.1 22v-8.7h2.9l.5-3.4h-3.4V7.7c0-1 .3-1.7 1.7-1.7h1.8V3a23 23 0 0 0-2.6-.2c-2.6 0-4.4 1.6-4.4 4.5v2.6H7.7v3.4h2.9V22h3.5Z",
};

export function MasterExternalLinks({
  website,
  onlineShop,
  socials,
  googleMaps,
  label,
  variant = "filled",
}: {
  website?: unknown;
  onlineShop?: unknown;
  socials?: unknown;
  googleMaps?: string;
  label: string;
  variant?: "filled" | "outline";
}) {
  const websiteUrl = websiteUrlSchema.safeParse(website).data;
  const onlineShopUrl = websiteUrlSchema.safeParse(onlineShop).data;
  const links = socialUrls(socials).flatMap<{ kind: LinkKind; href: string }>(
    (href) => {
      const platform = socialPlatform(href);
      return platform ? [{ kind: platform, href }] : [];
    },
  );
  if (onlineShopUrl) links.unshift({ kind: "shop", href: onlineShopUrl });
  if (websiteUrl) links.unshift({ kind: "website", href: websiteUrl });
  if (googleMaps) links.push({ kind: "maps", href: googleMaps });
  if (!links.length) return null;

  return (
    <nav
      className="master-external-links"
      data-variant={variant}
      aria-label={label}
    >
      {links.map(({ kind, href }) => {
        const OutlineIcon =
          variant === "outline" ? outlineIcons[kind] : undefined;
        return (
          <a
            key={kind}
            data-link-kind={kind}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`${linkLabels[kind]}（新しいタブで開く）`}
            title={linkLabels[kind]}
          >
            {kind === "maps" ? (
              <ExternalLink size={18} aria-hidden="true" />
            ) : OutlineIcon ? (
              <OutlineIcon size={18} aria-hidden="true" />
            ) : (
              <svg
                width={kind === "x" ? 16 : 18}
                height={kind === "x" ? 16 : 18}
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden="true"
              >
                <path d={filledPaths[kind]} fillRule="evenodd" />
              </svg>
            )}
          </a>
        );
      })}
    </nav>
  );
}
