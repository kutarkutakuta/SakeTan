import { LockKeyhole } from "lucide-react";
import { FootprintIcon } from "./footprint-icon";

export type LedgerOptions = { visited: boolean; privatePost: boolean };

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
      <label title="チェックすると自分だけに表示。外すと酒帳に公開されます。">
        <input
          type="checkbox"
          checked={value.privatePost}
          onChange={(e) =>
            onChange({ ...value, privatePost: e.target.checked })
          }
          disabled={disabled}
        />
        <LockKeyhole size={16} aria-hidden="true" />
        内緒
      </label>
    </div>
  );
}
