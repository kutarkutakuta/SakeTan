"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { LoginOptions } from "@/components/login-options";
import { ToastOnMount } from "@/components/toast-provider";
import { configured, currentUser } from "@/lib/supabase/browser";
import { safeNext } from "@/lib/utils";
import {
  isIdentityProvider,
  loginProviderForIdentity,
} from "@/lib/auth-identities";
import Link from "next/link";
import { Check } from "lucide-react";

export function LoginPageClient() {
  const searchParams = useSearchParams();
  const next = safeNext(searchParams.get("next") ?? undefined);
  const error = searchParams.get("error");
  const [account, setAccount] = useState<{
    anonymous: boolean;
    signedIn: boolean;
    linked: string[];
  } | null>(null);

  useEffect(() => {
    let active = true;
    void currentUser()
      .then((user) => {
        if (active)
          setAccount({
            anonymous: Boolean(user?.is_anonymous),
            signedIn: Boolean(user && !user.is_anonymous),
            linked: (user?.identities ?? []).flatMap(
              ({ provider }: { provider: string }) =>
                isIdentityProvider(provider)
                  ? [loginProviderForIdentity(provider)]
                  : [],
            ),
          });
      })
      .catch(() => {
        if (active)
          setAccount({ anonymous: false, signedIn: false, linked: [] });
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <main id="main" className="page narrow login-page">
      <section className="card login-page-card">
        <header className="login-heading">
          <h1>{account?.signedIn ? "ログイン方法を追加" : "ログイン"}</h1>
          {account?.signedIn && (
            <p className="login-description">
              連携するサービスを選択してください。
            </p>
          )}
        </header>
        {!account?.signedIn && (
          <section
            className="login-benefits"
            aria-labelledby="login-benefits-title"
          >
            <h2 id="login-benefits-title">ログインしてできること</h2>
            <ul>
              <li>
                <Check size={18} aria-hidden="true" />
                新しい酒屋の登録
              </li>
              <li>
                <Check size={18} aria-hidden="true" />
                酒屋・酒蔵・銘柄の情報編集
              </li>
              <li>
                <Check size={18} aria-hidden="true" />
                表示名・プロフィール画像で記帳やコメント
              </li>
              <li>
                <Check size={18} aria-hidden="true" />
                酒帳や操作履歴を引き継ぎ、別の端末でも利用
              </li>
            </ul>
            <p className="login-benefits-link">
              <Link href="/help">このサイトについて</Link>
            </p>
          </section>
        )}
        {error && <ToastOnMount message={error} tone="error" />}
        {configured() ? (
          <LoginOptions
            next={next}
            linking={account?.signedIn}
            exclude={account?.signedIn ? account.linked : undefined}
          />
        ) : (
          <p className="notice">ログインにはSupabaseの接続設定が必要です。</p>
        )}
        <div className="login-privacy-note">
          <p>
            ログイン時に取得するメールアドレスは公開されることはありません。
            詳しくは<Link href="/privacy">プライバシーポリシー</Link>
            をご覧ください。
          </p>
          {account?.anonymous && (
            <p>
              ログイン後は、これまでの匿名投稿にも表示名とプロフィール画像が表示されます。
            </p>
          )}
        </div>
        {account?.signedIn && (
          <p className="login-note">
            <Link href="/account">アカウント設定へ</Link>
          </p>
        )}
      </section>
    </main>
  );
}
