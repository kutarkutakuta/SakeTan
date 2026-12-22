const storageKey = "saketan:navigation-toast";
const noticeLifetime = 5 * 60 * 1000;

export type ToastTone = "success" | "error";
type ToastMessage = { message: string; tone: ToastTone };

export function queueNavigationToast(
  message: string,
  tone: ToastTone = "success",
) {
  try {
    window.sessionStorage.setItem(
      storageKey,
      JSON.stringify({ message, tone, expiresAt: Date.now() + noticeLifetime }),
    );
  } catch {
    // Navigation remains available when session storage is disabled.
  }
}

export function consumeNavigationToast(): ToastMessage | undefined {
  try {
    const saved = window.sessionStorage.getItem(storageKey);
    if (!saved) return undefined;
    window.sessionStorage.removeItem(storageKey);
    const notice = JSON.parse(saved);
    if (
      typeof notice?.message === "string" &&
      (notice.tone === "success" || notice.tone === "error") &&
      typeof notice.expiresAt === "number" &&
      notice.expiresAt > Date.now()
    )
      return { message: notice.message, tone: notice.tone };
  } catch {
    return undefined;
  }
}

const authToasts = {
  login: { message: "ログインしました", tone: "success" },
  linked: { message: "ログイン方法を追加しました", tone: "success" },
  logout: { message: "ログアウトしました", tone: "success" },
  "logout-error": { message: "ログアウトできませんでした", tone: "error" },
} satisfies Record<string, ToastMessage>;

export function consumeAuthToast(): ToastMessage | undefined {
  const url = new URL(window.location.href);
  const code = url.searchParams.get("toast");
  if (!code || !Object.hasOwn(authToasts, code)) return;
  url.searchParams.delete("toast");
  window.history.replaceState(window.history.state, "", url);
  return authToasts[code as keyof typeof authToasts];
}
