import {
  groupInstagramRefreshCandidates,
  refreshInstagramProfileBatch,
  type InstagramRefreshCandidate,
} from "./instagram-profile-refresh";

const batchSize = 10;
const pauseKey = "instagram-profile-refresh:rate-limit";

type PauseStore = {
  get(key: string): Promise<string | null>;
  put(
    key: string,
    value: string,
    options: { expirationTtl: number },
  ): Promise<void>;
};

export async function refreshScheduledInstagramProfiles(
  env: Record<string, unknown>,
  expiredOnly = false,
) {
  const databaseUrl = env.NEXT_PUBLIC_SUPABASE_URL;
  const secret = env.SUPABASE_SECRET_KEY;
  const accountId = env.INSTAGRAM_BUSINESS_ACCOUNT_ID;
  const token = env.INSTAGRAM_BUSINESS_ACCESS_TOKEN;
  const pauseStore = env.INSTAGRAM_POSTS as PauseStore | undefined;
  if (
    typeof databaseUrl !== "string" ||
    !databaseUrl ||
    typeof secret !== "string" ||
    !secret ||
    typeof accountId !== "string" ||
    !/^\d+$/.test(accountId) ||
    typeof token !== "string" ||
    !token ||
    !pauseStore
  )
    throw new Error("Instagram profile refresh configuration is unavailable.");

  if (await pauseStore.get(pauseKey)) return;
  const headers = {
    apikey: secret,
    "Content-Type": "application/json",
    ...(secret.startsWith("sb_secret_")
      ? {}
      : { Authorization: `Bearer ${secret}` }),
  };
  async function rpc<T>(name: string, args: object) {
    const response = await fetch(
      new URL(`/rest/v1/rpc/${name}`, databaseUrl as string),
      {
        method: "POST",
        headers,
        body: JSON.stringify(args),
        redirect: "manual",
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!response.ok)
      throw new Error(
        `Instagram profile refresh RPC failed (HTTP ${response.status}).`,
      );
    return (await response.json()) as T;
  }

  const startedAt = new Date().toISOString();
  const rows = await rpc<InstagramRefreshCandidate[]>(
    "instagram_profile_refresh_candidates",
    {
      p_kind: null,
      p_retry_no_image: false,
      p_max_accounts: batchSize,
      p_expired_only: expiredOnly,
    },
  );
  const groups = groupInstagramRefreshCandidates(rows);
  if (!groups.size) return;

  const result = await refreshInstagramProfileBatch(
    groups,
    accountId,
    token,
    (username, records, image) =>
      rpc<number>("save_instagram_profile_refresh", {
        p_records: records,
        p_username: username,
        p_image_url: image,
        p_started_at: startedAt,
      }),
    batchSize,
  );
  if (result.pauseForRateLimit)
    await pauseStore.put(pauseKey, "1", { expirationTtl: 3600 });
  console.log("Instagram profile refresh", result);
}
