import { mutate } from "./client";
import { instagramUsername } from "./instagram-brand-review";
import { masterSchemas, placeIconUrl } from "./validation";
import type { Brewery } from "./types";

type BreweryRegistration = {
  name: string;
  nameKana: string;
  prefecture: string;
  websiteUrl: string;
  socialUrls?: string[];
  iconUrl?: string;
};
type SaveBrewery = (
  body: unknown,
  source?: "instagram-profile",
) => Promise<{ id: string }>;

export async function registerBrewery(
  input: BreweryRegistration,
  save: SaveBrewery = mutate,
): Promise<Brewery> {
  if (!input.name.trim()) throw new Error("酒蔵名を入力してください");
  const socialUrls = input.socialUrls?.map((url) => url.trim()).filter(Boolean);
  const parsed = masterSchemas.brewery.safeParse({
    name: input.name.trim(),
    name_kana: input.nameKana.trim() || null,
    prefecture: input.prefecture || null,
    website_url: input.websiteUrl.trim() || null,
    ...(socialUrls?.length ? { social_urls: socialUrls } : {}),
  });
  if (!parsed.success)
    throw new Error(
      parsed.error.issues.find(({ path }) => path[0] === "social_urls")
        ?.message ?? "酒蔵名・かな・公式サイトの入力内容を確認してください",
    );
  const iconUrl = placeIconUrl.safeParse(input.iconUrl);
  if (!iconUrl.success) throw new Error("HTTPSの画像URLを指定してください");
  const icon = iconUrl.data
    ? { image_url: iconUrl.data, use_image_url: true }
    : undefined;
  const hasInstagram = parsed.data.social_urls?.some(instagramUsername);
  const result = await save(
    {
      kind: "master",
      type: "brewery",
      id: null,
      data: parsed.data,
      reason: null,
      ...(icon ? { breweryIconUrl: icon.image_url } : {}),
    },
    hasInstagram ? "instagram-profile" : undefined,
  );
  return {
    id: result.id,
    ...parsed.data,
    is_active: true,
    ...(icon ? { icon } : {}),
  };
}
