"use client";
import { useState } from "react";

export type AvatarProfile = {
  image_url?: string | null;
  avatar_mode?: string;
  custom_avatar?: string | null;
};
export function UserAvatar({ profile }: { profile?: AvatarProfile | null }) {
  const source =
    profile?.avatar_mode === "default"
      ? null
      : profile?.avatar_mode === "custom"
        ? profile.custom_avatar
        : profile?.image_url;
  const url = source?.trim() || null;
  const isSiteLogo =
    profile?.avatar_mode !== "custom" &&
    /(?:^|\/)brand-icon\.png(?:[?#].*)?$/.test(url ?? "");
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <span className="user-avatar" aria-hidden="true">
      {url && !isSiteLogo && failed !== url ? (
        <img src={url} alt="" onError={() => setFailed(url)} />
      ) : (
        <svg className="sake-drinker-avatar" viewBox="0 0 64 64" fill="#393431">
          <circle cx="32" cy="32" r="32" fill="#f1e9d8" />
          <path d="M19.5 24C19.5 15 24 9 32 9s12.5 6 12.5 15c3.6 0 2.5 7.3-1.6 8q-1.4 4.7-4.7 6.7V42L32 52l-6.2-10v-3.3Q22.5 36.7 21 32c-4-.7-5-8-1.5-8Z" />
          <path d="m24 40 8 12 8-12 4 4c6 3 9 3 12 9a32 32 0 0 1-48 0c3-6 6-6 12-9Z" />
          <path
            d="m24 40 8 12 8-12M20 44l8.5 14M32 52l-7 12m19-20L32 64"
            fill="none"
            stroke="#f1e9d8"
            strokeWidth="1.5"
          />
          <path
            d="M24 30h2.3M37.7 30H40"
            stroke="#d25438"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <g
            fill="#fff8e9"
            stroke="#393431"
            strokeWidth="1.1"
            strokeLinejoin="round"
          >
            <path d="M19 22.5v-5Q32 13 45 17.5v5q-4-4-8-4-9 .4-18 4Z" />
            <path d="m38 18-5-3.2 2.2-3 4 5 4.7-5.5 2.8 3.2-6.7 4Z" />
            <path d="M38 15.2q4 0 3 3.1-.7 2-4.2.8 1.2-1.6 1.2-3.9Z" />
          </g>
        </svg>
      )}
    </span>
  );
}
