const options = [
  ["google", "Google"],
  ["x", "X"],
  ["facebook", "Facebook"],
] as const;

export function LoginOptions({
  next = "/",
  exclude = [],
  linking = false,
}: {
  next?: string;
  exclude?: string[];
  linking?: boolean;
}) {
  const availableOptions = options.filter(
    ([provider]) => !exclude.includes(provider),
  );
  if (availableOptions.length === 0) return null;

  return (
    <>
      {!linking && (
        <p className="muted">
          ログインすると、このブラウザからの匿名投稿にも表示名とプロフィール画像が公開されます。
        </p>
      )}
      <div className="login-options">
        {availableOptions.map(([provider, name]) => (
          <a
            className={`button social-login ${provider}`}
            href={
              "/auth/login?" +
              new URLSearchParams({ provider, next }).toString()
            }
            key={provider}
          >
            {linking ? `${name}をログイン方法に追加` : `${name}で続ける`}
          </a>
        ))}
      </div>
    </>
  );
}
