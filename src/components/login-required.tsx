import { LogIn } from "lucide-react";
import Link from "next/link";
import { loginHref } from "@/lib/utils";
export function LoginRequired({
  next,
  ready = true,
}: {
  next: string;
  ready?: boolean;
}) {
  return (
    <div className="card login-card">
      <LogIn size={30} />
      <p>
        {ready
          ? "投稿・登録・編集にはログインが必要です。"
          : "投稿・登録・編集は、Supabase接続設定後に利用できます。"}
      </p>
      {ready && (
        <Link className="button" href={loginHref(next)} prefetch={false}>
          ログイン
        </Link>
      )}
    </div>
  );
}
