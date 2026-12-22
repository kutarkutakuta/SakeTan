import { loadInstagramProfile } from "./instagram-profile-lookup";

export const instagramRefreshUsageLimit = 70;

export type InstagramRefreshCandidate = {
  kind: "shop" | "brewery";
  id: string;
  social_urls: string[];
  username: string;
  image_url: string | null;
};

export function groupInstagramRefreshCandidates(
  rows: InstagramRefreshCandidate[],
) {
  const groups = new Map<string, InstagramRefreshCandidate[]>();
  for (const row of rows) {
    const records = groups.get(row.username);
    if (records) records.push(row);
    else groups.set(row.username, [row]);
  }
  return groups;
}

export async function refreshInstagramProfileBatch(
  groups: Map<string, InstagramRefreshCandidate[]>,
  accountId: string,
  token: string,
  save: (
    username: string,
    records: InstagramRefreshCandidate[],
    image: string | null,
  ) => Promise<number>,
  requestLimit: number,
  usageLimit = instagramRefreshUsageLimit,
) {
  let checked = 0;
  let saved = 0;
  let noImage = 0;
  let stopped: string | null = null;
  let pauseForRateLimit = false;
  for (const [username, records] of groups) {
    if (checked >= requestLimit) {
      stopped = "Request limit";
      break;
    }
    if (checked > 0) await new Promise((resolve) => setTimeout(resolve, 1000));
    const result = await loadInstagramProfile(username, accountId, token);
    if (result.throttled) {
      stopped = "Meta rate limit";
      pauseForRateLimit = true;
      break;
    }

    const updated = await save(username, records, result.image);
    checked++;
    saved += result.image ? updated : 0;
    noImage += result.image ? 0 : updated;
    if (result.peak >= usageLimit) {
      stopped = `Meta usage ${result.peak}%`;
      pauseForRateLimit = true;
      break;
    }
  }
  return {
    checked,
    saved,
    noImage,
    remaining: groups.size - checked,
    stopped,
    pauseForRateLimit,
  };
}
