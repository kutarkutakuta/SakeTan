import { z } from "zod";
import { instagramProfileImageUrl } from "./shop-instagram-profile";

const throttleCodes = new Set([4, 17, 32, 341, 613, 80000, 80004]);
const usage = z.object({
  call_count: z.number().optional(),
  total_cputime: z.number().optional(),
  total_time: z.number().optional(),
});
const businessUsage = z.record(z.string(), z.array(usage));
const graphReply = z.object({
  business_discovery: z
    .object({ profile_picture_url: z.string().optional() })
    .optional(),
  error: z.object({ code: z.number() }).optional(),
});

export async function loadInstagramProfile(
  username: string,
  accountId: string,
  token: string,
  request = fetch,
) {
  const url = new URL("https://graph.facebook.com/v27.0/" + accountId);
  url.searchParams.set(
    "fields",
    `business_discovery.username(${username}){profile_picture_url}`,
  );
  const response = await request(url, {
    headers: { Authorization: "Bearer " + token },
    cache: "no-store",
    redirect: "manual",
    signal: AbortSignal.timeout(8000),
  });
  const usageHeader = response.headers.get("x-app-usage");
  const counters = usageHeader
    ? usage.safeParse(JSON.parse(usageHeader)).data
    : undefined;
  const businessUsageHeader = response.headers.get("x-business-use-case-usage");
  const businessCounters = businessUsageHeader
    ? businessUsage.safeParse(JSON.parse(businessUsageHeader)).data
    : undefined;
  const peak = Math.max(
    0,
    ...[counters, ...Object.values(businessCounters ?? {}).flat()].flatMap(
      (counter) => [
        counter?.call_count ?? 0,
        counter?.total_cputime ?? 0,
        counter?.total_time ?? 0,
      ],
    ),
  );
  const reply = graphReply.safeParse(
    await response.json().catch(() => null),
  ).data;
  if (response.status === 429 || throttleCodes.has(reply?.error?.code ?? 0))
    return { throttled: true } as const;
  if (!response.ok && !(response.status === 400 && reply?.error?.code === 110))
    throw new Error(
      `Meta request failed (HTTP ${response.status}, code ${reply?.error?.code ?? "unknown"})`,
    );
  if (response.ok && !reply?.business_discovery)
    throw new Error("Unexpected Meta profile response");
  return {
    throttled: false,
    image: instagramProfileImageUrl(
      reply?.business_discovery?.profile_picture_url,
    ),
    peak,
  } as const;
}
