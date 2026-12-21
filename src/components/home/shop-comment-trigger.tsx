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
  return (
    <button
      type="button"
      className={`shop-comment-trigger${open ? " active" : ""}`}
      aria-label={`${shopName}のコメント${count}件を表示`}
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
