import { Lock } from "lucide-react";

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
