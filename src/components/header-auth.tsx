"use client";

import Link from "next/link";
import { UserAvatar, type AvatarProfile } from "./user-avatar";
import { loginHref } from "@/lib/utils";

export type HeaderViewer = {
  signedIn: boolean;
  admin?: boolean;
  anonymous: boolean;
  name: string | null;
  avatar?: AvatarProfile | null;
};

export function HeaderAuth({
  viewer,
  current = false,
}: {
  viewer: HeaderViewer | null | undefined;
  current?: boolean;
}) {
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

  return (
    <Link
      className="button small ghost header-auth-link header-auth-avatar"
      href={viewer?.signedIn === false ? loginHref("/account") : "/account"}
      prefetch={false}
      aria-current={current ? "page" : undefined}
      aria-label="アカウント設定"
      title={
        viewer?.name && viewer.signedIn
          ? viewer.name + "（アカウント設定）"
          : "アカウント設定"
      }
    >
      <UserAvatar profile={viewer?.signedIn ? viewer.avatar : null} />
    </Link>
  );
}
