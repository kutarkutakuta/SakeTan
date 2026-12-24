export const SHOP_COMMENT_MAX_LENGTH = 300;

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

export type LedgerProgress = {
  firstPrefecture: string | null;
  firstShop: boolean;
  shopCount: number | null;
  newBrands: number;
};

export function ledgerStampMessage(progress?: LedgerProgress, brandCount = 0) {
  const { firstPrefecture, firstShop, shopCount, newBrands = 0 } =
    progress ?? {};
  const lines: string[] = [];
  if (firstPrefecture)
    lines.push(`${firstPrefecture}に初めての足跡を残しました`);
  if (firstShop && shopCount) lines.push(`訪問した酒屋 ${shopCount}軒`);
  if (brandCount > 0 && newBrands !== brandCount)
    lines.push(`${brandCount}銘柄を記帳しました`);
  if (newBrands) lines.push(`新たに${newBrands}銘柄を記録しました`);
  return lines.join("\n") || null;
}
