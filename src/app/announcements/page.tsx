import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { announcements } from "@/lib/announcements";

export const metadata: Metadata = {
  alternates: { canonical: "/announcements" },
  title: "お知らせ",
  description: "さけのありかの新機能や運営からのご案内です。",
};

const announcementDate = new Intl.DateTimeFormat("ja-JP", {
  dateStyle: "long",
  timeZone: "Asia/Tokyo",
});

export default function AnnouncementsPage() {
  const ordered = announcements.toSorted(
    (a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt),
  );

  return (
    <main id="main" className="page narrow info-page">
      <Link className="back" href="/">
        <ArrowLeft size={17} aria-hidden="true" />
        地図に戻る
      </Link>
      <div className="page-head">
        <h1>お知らせ</h1>
      </div>
      {ordered.length ? (
        <div className="policy-sections">
          {ordered.map(({ id, publishedAt, title, body, link }) => (
            <article className="policy-section announcement-card" key={id}>
              <time dateTime={publishedAt}>
                {announcementDate.format(new Date(publishedAt))}
              </time>
              <h2>{title}</h2>
              <p>{body}</p>
              {link && (
                <p>
                  <Link href={link.href}>{link.label}</Link>
                </p>
              )}
            </article>
          ))}
        </div>
      ) : (
        <p className="notice">お知らせはありません。</p>
      )}
    </main>
  );
}
