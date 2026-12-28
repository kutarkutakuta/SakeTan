import { PersonalMarksProvider } from "@/components/personal-marks";
import type { Metadata } from "next";
import Link from "next/link";
import { Instagram } from "lucide-react";
// Use the original font weights without synthetic bold.
import "@fontsource/zen-old-mincho/500.css";
import "@fontsource/zen-old-mincho/700.css";
import "./globals.css";
import { Header } from "@/components/header";
import { ToastProvider } from "@/components/toast-provider";
import { MapPageNavigation } from "@/components/map-page-navigation";
import { initialPublicPostCount } from "@/lib/static-details";
import { configured } from "@/lib/supabase/server";

const siteName = "さけのありか";
const siteUrl = new URL("https://xn--l8jsqp0k5g.jp/");
const socialImage = {
  url: "/og-image.png",
  width: 1728,
  height: 910,
  alt: "さけのありか — 飲みたい酒から酒屋を探せる、みんなで作る酒屋マップ",
};
const title = "みんなで作る酒屋マップ - さけのありか";
const description =
  "さけのありかは、みんなで作る酒屋マップです。飲みたい日本酒の取扱店舗や近くの酒屋を探せます。訪れた酒屋や購入した日本酒は「酒帳」に記録できます。";

export const metadata: Metadata = {
  metadataBase: siteUrl,
  applicationName: siteName,
  title: {
    default: title,
    template: "%s - さけのありか",
  },
  description,
  openGraph: {
    title,
    description,
    url: siteUrl,
    siteName,
    locale: "ja_JP",
    type: "website",
    images: [socialImage],
  },
  twitter: {
    card: "summary_large_image",
    title,
    description,
    images: [socialImage.url],
  },
};
export default function Layout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    // Browser extensions can add display attributes before hydration.
    <html lang="ja" suppressHydrationWarning>
      <body suppressHydrationWarning>
        <ToastProvider>
          <a href="#main" className="skip">
            本文へ移動
          </a>
          <Header initialPostCount={initialPublicPostCount()} />
          <PersonalMarksProvider>
            <MapPageNavigation ready={configured()}>
              {children}
            </MapPageNavigation>
          </PersonalMarksProvider>
          <footer>
            <p className="footer-tagline">酒が見つかる。店が見つかる。</p>
            <nav className="footer-links" aria-label="サイトのご案内">
              <Link href="/help">このサイトについて</Link>
              <Link href="/privacy">プライバシーポリシー</Link>
            </nav>
            <a
              className="footer-instagram"
              href="https://www.instagram.com/sakenoarika/"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="公式Instagram（新しいタブで開く）"
            >
              <Instagram size={18} aria-hidden="true" />
            </a>
          </footer>
        </ToastProvider>
      </body>
    </html>
  );
}
