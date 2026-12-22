"use client";

import { useEffect, useState } from "react";
import { MyFootprints } from "@/components/my-footprints";
import type { AvatarProfile } from "@/components/user-avatar";
import { LoginOptions } from "@/components/login-options";
import {
  IdentityManager,
  type LinkedIdentity,
} from "@/components/identity-manager";
import { ProfileForm } from "@/components/profile-form";
import { DeleteAccountButton } from "@/components/delete-account-button";
import { ToastOnMount } from "@/components/toast-provider";
import { viewerIdentity } from "@/lib/supabase/browser";
import {
  isIdentityProvider,
  loginProviderForIdentity,
} from "@/lib/auth-identities";

type AccountState = {
  name: string | null;
  linkedIdentities: LinkedIdentity[];
  totalIdentityCount: number;
  linked: string[];
  avatar: AvatarProfile | null;
};

export default function AccountPage() {
  const [state, setState] = useState<AccountState | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void (async () => {
      const account = await viewerIdentity();
      if (!account.user || account.anonymous) {
        if (active)
          window.location.replace(
            "/login?next=" +
              encodeURIComponent("/account" + window.location.hash),
          );
        return;
      }
      const identities: Array<{ identity_id: string; provider: string }> =
        account.user.identities ?? [];
      const linkedIdentities: LinkedIdentity[] = identities.flatMap(
        (identity) =>
          isIdentityProvider(identity.provider)
            ? [
                {
                  identityId: identity.identity_id,
                  provider: identity.provider,
                },
              ]
            : [],
      );
      if (active)
        setState({
          name: account.name,
          linkedIdentities,
          totalIdentityCount: identities.length,
          linked: linkedIdentities.map((identity) =>
            loginProviderForIdentity(identity.provider),
          ),
          avatar: account.profile,
        });
    })().catch(() => {
      if (active) setError("アカウント情報を取得できませんでした");
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (state && window.location.hash === "#footprints") {
      document.getElementById("footprints")?.scrollIntoView();
    }
  }, [state]);

  return (
    <main id="main" className="page narrow account-page">
      {!state ? (
        <>
          <div className="page-head">
            <h1>わたしの酒帳</h1>
          </div>
          {error && <ToastOnMount message={error} tone="error" />}
          <p role="status" className="muted">
            {error
              ? "アカウント情報を表示できません。"
              : "アカウント情報を読み込んでいます…"}
          </p>
        </>
      ) : (
        <>
          <MyFootprints />
          <ProfileForm
            initialName={state.name ?? "日本酒さん"}
            initialAvatar={state.avatar}
          />
          <section className="card form-stack account-login-card">
            <h2>ログイン方法</h2>
            <IdentityManager
              identities={state.linkedIdentities}
              totalIdentityCount={state.totalIdentityCount}
            />
            <LoginOptions next="/account" exclude={state.linked} linking />
          </section>
          <div className="account-session-actions">
            <form action="/auth/signout" method="post">
              <button className="button ghost full" type="submit">
                ログアウト
              </button>
            </form>
            <DeleteAccountButton />
          </div>
        </>
      )}
    </main>
  );
}
