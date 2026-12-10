import { Facebook, Globe, Instagram, ShoppingCart } from "lucide-react";
import { socialPlatform, socialUrls } from "@/lib/social-links";
import { websiteUrlSchema } from "@/lib/validation";

const socialLinks = {
  x: {
    label: "X",
    icon: (
      <svg
        width={18}
        height={18}
        viewBox="0 0 24 24"
        fill="currentColor"
        aria-hidden="true"
      >
        <path d="M18.9 1.15h3.68l-8.04 9.2L24 22.85h-7.4l-5.8-7.59-6.64 7.59H.47l8.6-9.84L0 1.15h7.6l5.24 6.94zm-1.29 19.5h2.04L6.49 3.24H4.3z" />
      </svg>
    ),
  },
  instagram: {
    label: "Instagram",
    icon: <Instagram size={18} aria-hidden="true" />,
  },
  facebook: {
    label: "Facebook",
    icon: <Facebook size={18} aria-hidden="true" />,
  },
};

export function MasterExternalLinks({
  website,
  onlineShop,
  socials,
  label,
}: {
  website?: unknown;
  onlineShop?: unknown;
  socials?: unknown;
  label: string;
}) {
  const websiteUrl = websiteUrlSchema.safeParse(website).data;
  const onlineShopUrl = websiteUrlSchema.safeParse(onlineShop).data;
  const links = socialUrls(socials).flatMap((href) => {
    const platform = socialPlatform(href);
    return platform ? [{ ...socialLinks[platform], href }] : [];
  });
  if (onlineShopUrl)
    links.unshift({
      label: "通販サイト",
      icon: <ShoppingCart size={18} aria-hidden="true" />,
      href: onlineShopUrl,
    });
  if (websiteUrl)
    links.unshift({
      label: "公式サイト",
      icon: <Globe size={18} aria-hidden="true" />,
      href: websiteUrl,
    });
  if (!links.length) return null;

  return (
    <nav className="master-external-links" aria-label={label}>
      {links.map(({ label, icon, href }) => (
        <a
          key={label}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${label}（新しいタブで開く）`}
          title={label}
        >
          {icon}
        </a>
      ))}
    </nav>
  );
}
