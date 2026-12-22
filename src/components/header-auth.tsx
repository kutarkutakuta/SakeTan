"use client";

import Link from "next/link";
import { LogIn } from "lucide-react";
import { UserAvatar, type AvatarProfile } from "./user-avatar";

export type HeaderViewer = {
  signedIn: boolean;
  admin?: boolean;
  anonymous: boolean;
  name: string | null;
  avatar?: AvatarProfile | null;
};

export function HeaderAuth({
  viewer,
}: {
  viewer: HeaderViewer | null | undefined;
}) {
  // Undefined is pending; null is a failed lookup, not a signed-out viewer.
  if (viewer === undefined)
    return (
      <span
        className="button small ghost header-auth-link header-auth-avatar header-auth-pending"
        role="status"
        aria-label="アカウント情報を確認中"
        aria-busy="true"
      >
        <UserAvatar />
      </span>
    );

  if (viewer === null || viewer.signedIn)
    return (
      <Link
        className="button small ghost header-auth-link header-auth-avatar"
        href="/account"
        prefetch={false}
        aria-label={viewer?.name ?? "アカウント"}
        title={viewer?.name ?? "アカウント"}
      >
        <UserAvatar profile={viewer?.avatar} />
      </Link>
    );

  const label = viewer.anonymous ? "アカウントを保存" : "ログイン";
  return (
    <Link
      className="button small ghost header-auth-link"
      href="/login"
      prefetch={false}
      aria-label={label}
    >
      <LogIn size={17} />
      <span className="header-auth-label">{label}</span>
    </Link>
  );
}
