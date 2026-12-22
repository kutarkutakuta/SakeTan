export function hasShopPostContent(
  isVisited: boolean,
  brandCount: number,
  comment: string,
) {
  return isVisited || brandCount > 0 || Boolean(comment.trim());
}

export function shopPostActionText(isVisited: boolean, brandCount: number) {
  if (brandCount > 0) return isVisited ? "購入しました" : "記録しました";
  return isVisited ? "立ち寄りました" : null;
}
