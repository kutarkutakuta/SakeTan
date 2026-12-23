import { ChevronRight } from "lucide-react";
import { ProviderIcon } from "@/components/provider-icon";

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
    <div className="login-options">
      {availableOptions.map(([provider, name]) => (
        <a
          className="button ghost social-login"
          href={
            "/auth/login?" + new URLSearchParams({ provider, next }).toString()
          }
          key={provider}
        >
          <ProviderIcon provider={provider} />
          <span>
            {linking ? `${name}をログイン方法に追加` : `${name}でログイン`}
          </span>
          {!linking && <ChevronRight size={17} aria-hidden="true" />}
        </a>
      ))}
    </div>
  );
}
