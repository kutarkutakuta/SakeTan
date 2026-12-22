import postgres from "postgres";
import {
  groupInstagramRefreshCandidates,
  instagramRefreshUsageLimit,
  refreshInstagramProfileBatch,
  type InstagramRefreshCandidate,
} from "../src/lib/instagram-profile-refresh";

async function main() {
  const args = process.argv.slice(2);
  const missingBreweries = args.includes("--missing-breweries");
  const missingShops = args.includes("--missing-shops");
  const missingKind = missingBreweries
    ? "brewery"
    : missingShops
      ? "shop"
      : null;
  const dryRun = args.includes("--dry-run");
  const retryNoImage = args.includes("--retry-no-image");
  const requestLimitArg = args.find((arg) => arg.startsWith("--max-requests="));
  const requestLimit = requestLimitArg
    ? Number(requestLimitArg.slice("--max-requests=".length))
    : Infinity;
  const usageLimit = args.includes("--up-to-meta-limit")
    ? 100
    : instagramRefreshUsageLimit;
  if (
    args.some(
      (arg) =>
        arg !== requestLimitArg &&
        ![
          "--missing-breweries",
          "--missing-shops",
          "--dry-run",
          "--retry-no-image",
          "--up-to-meta-limit",
        ].includes(arg),
    ) ||
    (requestLimitArg &&
      (!Number.isSafeInteger(requestLimit) || requestLimit < 1)) ||
    (missingBreweries && missingShops) ||
    (retryNoImage && !missingKind)
  ) {
    throw new Error(
      "Usage: refresh-instagram-profiles [--missing-shops|--missing-breweries [--retry-no-image]] [--max-requests=N] [--up-to-meta-limit] [--dry-run]",
    );
  }

  const {
    DATABASE_URL: databaseUrl,
    INSTAGRAM_BUSINESS_ACCOUNT_ID: accountId,
    INSTAGRAM_BUSINESS_ACCESS_TOKEN: token,
  } = process.env;
  if (!databaseUrl) throw new Error("DATABASE_URL is required.");
  const db = postgres(databaseUrl, { ssl: "require", max: 1, prepare: false });
  try {
    if (!dryRun) {
      const [lock] =
        await db`select pg_try_advisory_lock(749128528) as acquired`;
      if (!lock.acquired) {
        console.log("Instagram profiles: an update is already running.");
        return;
      }
    }
    const startedAt = new Date();
    const rows = await db<InstagramRefreshCandidate[]>`
      select * from public.instagram_profile_refresh_candidates(${missingKind},${retryNoImage},null)
    `;
    const groups = groupInstagramRefreshCandidates(rows);
    const job = missingKind
      ? `missing-${missingKind}-instagram-icons`
      : "instagram-profiles";
    if (dryRun || missingKind)
      console.log(
        JSON.stringify({
          job,
          dryRun,
          pendingAccounts: groups.size,
          plannedRequests: Math.min(groups.size, requestLimit),
        }),
      );
    if (dryRun || !groups.size) return;
    if (!accountId || !/^\d+$/.test(accountId) || !token)
      throw new Error("Instagram connection settings are required.");

    const result = await refreshInstagramProfileBatch(
      groups,
      accountId,
      token,
      async (username, records, image) => {
        const [row] = await db<{ saved: number }[]>`
        select public.save_instagram_profile_refresh(${db.json(records)}::jsonb,${username},${image},${startedAt}) as saved
      `;
        return row.saved;
      },
      requestLimit,
      usageLimit,
    );
    console.log(JSON.stringify({ job, ...result }));
  } finally {
    await db.end();
  }
}

main().catch((error: unknown) => {
  // Print only the controlled error message or the database error code.
  if (error instanceof Error && "code" in error)
    console.error("Instagram profile update failed:", error.code);
  else
    console.error(
      error instanceof Error
        ? error.message
        : "Instagram profile update failed.",
    );
  process.exitCode = 1;
});
