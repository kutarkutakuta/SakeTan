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
    <form className="login-options" method="post" action="/auth/login">
      <input type="hidden" name="next" value={next} />
      {availableOptions.map(([provider, name]) => (
        <button
          className="button ghost social-login"
          type="submit"
          name="provider"
          value={provider}
          key={provider}
        >
          <ProviderIcon provider={provider} />
          <span>
            {linking ? `${name}をログイン方法に追加` : `${name}でログイン`}
          </span>
          {!linking && <ChevronRight size={17} aria-hidden="true" />}
        </button>
      ))}
    </form>
  );
}
