export const shopInstagramProfileFields =
  "instagram_profile:shop_instagram_profiles(username,image_url)";

export async function withShopIcon<
  T extends PromiseLike<{ error: { code: string } | null }>,
>(fields: string, query: (fields: string) => T): Promise<Awaited<T>> {
  const result = await query(
    `${fields},icon:shop_icons(image_url,use_image_url)`,
  );
  return result.error?.code === "PGRST200" ? await query(fields) : result;
}

const breweryCardFields = "id,name,name_kana,prefecture,social_urls,is_active";

export async function withBreweryProfile<
  T extends PromiseLike<{ error: { code: string } | null }>,
>(query: (fields: string) => T): Promise<Awaited<T>> {
  const instagramFields = `${breweryCardFields},instagram_profile:brewery_instagram_profiles(username,image_url)`;
  let result = await query(
    `${instagramFields},icon:brewery_icons(image_url,use_image_url)`,
  );
  if (result.error?.code === "PGRST200") result = await query(instagramFields);
  // The application can serve the existing cards while PostgREST reloads the new relationship.
  return result.error?.code === "PGRST200"
    ? await query(breweryCardFields)
    : result;
}

export function instagramProfileImageUrl(value: string | null | undefined) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      /(?:^|\.)(?:cdninstagram\.com|fbcdn\.net)$/.test(url.hostname)
    )
      return url.href;
  } catch {
    return null;
  }
  return null;
}
