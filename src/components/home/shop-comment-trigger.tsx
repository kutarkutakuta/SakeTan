import { MessageSquareText } from "lucide-react";

export function ShopCommentTrigger({
  shopName,
  count,
  open,
  onToggle,
}: {
  shopName: string;
  count: number;
  open: boolean;
  onToggle: (anchor: HTMLElement) => void;
}) {
  const label = `酒帳（${count}件）を${open ? "閉じる" : "開く"}`;
  return (
    <button
      type="button"
      className={`shop-comment-trigger${open ? " active" : ""}`}
      title={label}
      aria-label={`${shopName}の${label}`}
      aria-expanded={open}
      aria-haspopup="dialog"
      aria-controls={open ? "latest-shop-comment" : undefined}
      onClick={(event) => onToggle(event.currentTarget)}
    >
      <MessageSquareText size={18} aria-hidden="true" />
      {count > 0 && (
        <span className="shop-comment-count" aria-hidden="true">
          {count}
        </span>
      )}
    </button>
  );
}
