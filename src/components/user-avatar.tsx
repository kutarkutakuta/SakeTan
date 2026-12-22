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
        <svg className="default-user-avatar" viewBox="0 0 32 32">
          <circle cx="16" cy="16" r="15.5" fill="#e8ede9" />
          <ellipse cx="16" cy="26" rx="8" ry="1.5" fill="#bfcac3" />
          <path
            d="M5.5 11.5 9.2 23c.6 3 13 3 13.6 0l3.7-11.5Z"
            fill="#fffdf7"
            stroke="#405d69"
            strokeWidth="1.35"
            strokeLinejoin="round"
          />
          <path
            d="M8 18q8 4 16 0M9 21q7 3 14 0"
            fill="none"
            stroke="#52798a"
            strokeWidth="1.5"
          />
          <ellipse
            cx="16"
            cy="11.5"
            rx="10.5"
            ry="4.6"
            fill="#fffdf7"
            stroke="#405d69"
            strokeWidth="1.35"
          />
          <ellipse
            cx="16"
            cy="11.5"
            rx="7.5"
            ry="3"
            fill="#dcebf0"
            stroke="#52798a"
            strokeWidth="1"
          />
          <ellipse
            cx="16"
            cy="11.5"
            rx="3.2"
            ry="1.25"
            fill="none"
            stroke="#52798a"
            strokeWidth="1"
          />
        </svg>
      )}
    </span>
  );
}
