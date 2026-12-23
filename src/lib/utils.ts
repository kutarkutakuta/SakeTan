export function todayJapan() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(
    new Date(),
  );
}
export function lastSevenDaysJapan() {
  const to = todayJapan();
  const start = new Date(`${to}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - 6);
  return { from: start.toISOString().slice(0, 10), to };
}
export const historyRangeMaxDays = 31;

export function isHistoryRangeWithinLimit(from: string, to: string) {
  const days = (Date.parse(to) - Date.parse(from)) / 86400000 + 1;
  return days >= 1 && days <= historyRangeMaxDays;
}
export function safeNext(value: unknown) {
  return typeof value === "string" &&
    value.startsWith("/") &&
    !value.startsWith("//") &&
    !value.includes("\\")
    ? value
    : "/";
}
export function loginHref(next: string, error?: string) {
  const params = new URLSearchParams({ next: safeNext(next) });
  if (error) params.set("error", error);
  return `/login?${params}`;
}
export function dateLabel(value: string) {
  return new Intl.DateTimeFormat("ja-JP", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "Asia/Tokyo",
  }).format(new Date(value));
}
export function hasUsableCoordinates<
  T extends {
    latitude: number | null;
    longitude: number | null;
    geocode_source?: string | null;
    geocoded_at?: string | null;
  },
>(value: T): value is T & { latitude: number; longitude: number } {
  if (
    typeof value.latitude !== "number" ||
    typeof value.longitude !== "number" ||
    !Number.isFinite(value.latitude) ||
    !Number.isFinite(value.longitude)
  )
    return false;
  return true;
}

export function googleMapsShopUrl(shop: {
  name: string;
  prefecture?: string | null;
  city?: string | null;
  google_place_id?: string | null;
}) {
  const area = [shop.prefecture, shop.city].filter(Boolean).join("");
  const query = [shop.name, area].filter(Boolean).join(",");
  const url = new URL("https://www.google.com/maps/search/");
  url.searchParams.set("api", "1");
  url.searchParams.set("query", query);
  if (shop.google_place_id)
    url.searchParams.set("query_place_id", shop.google_place_id);
  return url.toString();
}
export const labels: Record<string, string> = {
  name: "名前",
  name_kana: "かな",
  prefecture: "都道府県",
  city: "市区町村",
  latitude: "緯度",
  longitude: "経度",
  google_place_id: "Google マップの店舗",
  website_url: "公式サイト",
  official_website_url: "公式サイト",
  online_shop_url: "通販サイト",
  social_urls: "SNS",
  brewery_id: "酒蔵",
  is_active: "有効",
  seeking_brand_info: "銘柄情報求む",
  first_seen_at: "最初に見つけた日",
  last_seen_at: "最後に見つけた日",
  shop_id: "酒屋",
  brand_id: "銘柄",
  status: "取扱状況",
  external_url: "銘柄ページURL",
  registration_status: "登録状態",
  requested_brewery_name: "申請された酒蔵名",
  registered_at: "登録日",
  merged_into_brand_id: "統合先の銘柄",
};
export function changedFields(
  before: Record<string, unknown> | null,
  after: Record<string, unknown> | null,
) {
  return Object.keys(labels).filter(
    (key) =>
      JSON.stringify(before?.[key] ?? null) !==
      JSON.stringify(after?.[key] ?? null),
  );
}
