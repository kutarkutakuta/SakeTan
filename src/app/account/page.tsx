"use client";

import { useEffect, useState } from "react";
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
  anonymous: boolean;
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
    if (window.location.hash === "#footprints") {
      window.location.replace("/my-ledger" + window.location.search);
      return;
    }
    let active = true;
    void (async () => {
      const account = await viewerIdentity();
      const identities: Array<{ identity_id: string; provider: string }> =
        account.user?.identities ?? [];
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
          anonymous: !account.user || account.anonymous,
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

  return (
    <main id="main" className="page narrow account-page">
      <div className="page-head">
        <h1>アカウント設定</h1>
      </div>
      {!state ? (
        <>
          {error && <ToastOnMount message={error} tone="error" />}
          <p role="status" className="muted">
            {error
              ? "アカウント情報を表示できません。"
              : "アカウント情報を読み込んでいます…"}
          </p>
        </>
      ) : (
        <>
          {state.anonymous ? (
            <section className="card form-stack account-login-card">
              <h2>ログイン</h2>
              <p className="muted">
                ログインすると、現在のブラウザで記帳した酒帳や操作履歴を別の端末でも利用できます。
              </p>
              <LoginOptions next="/account" />
            </section>
          ) : (
            <>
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
        </>
      )}
    </main>
  );
}
