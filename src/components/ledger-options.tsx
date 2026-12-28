import { Lock } from "lucide-react";
import { FootprintIcon } from "./footprint-icon";

export type LedgerOptions = { visited: boolean; privatePost: boolean };

export function LedgerPrivateIcon() {
  return (
    <Lock className="ledger-private-icon" size={16} aria-hidden="true">
      <path
        d="M11 17.4a2 2 0 1 1 2 0l.5 2.1h-3z"
        fill="currentColor"
        stroke="none"
      />
    </Lock>
  );
}

export function LedgerPrivateOption({
  checked,
  onChange,
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled: boolean;
}) {
  return (
    <label title="チェックすると自分だけに表示。外すと酒帳に公開されます。">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        disabled={disabled}
      />
      <LedgerPrivateIcon />
      内緒
    </label>
  );
}

export function LedgerOptions({
  value,
  onChange,
  disabled,
}: {
  value: LedgerOptions;
  onChange: (options: LedgerOptions) => void;
  disabled: boolean;
}) {
  return (
    <div className="ledger-options">
      <label title="わたしの地図に足跡を残す">
        <input
          type="checkbox"
          checked={value.visited}
          onChange={(e) => onChange({ ...value, visited: e.target.checked })}
          disabled={disabled}
        />
        <FootprintIcon size={17} aria-hidden="true" />
        行った
      </label>
      <LedgerPrivateOption
        checked={value.privatePost}
        onChange={(privatePost) => onChange({ ...value, privatePost })}
        disabled={disabled}
      />
    </div>
  );
}
