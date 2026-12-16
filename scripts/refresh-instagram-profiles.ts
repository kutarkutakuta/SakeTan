import { setTimeout as wait } from "node:timers/promises";
import postgres from "postgres";
import { instagramUsername } from "../src/lib/instagram-brand-review";
import { loadInstagramProfile } from "../src/lib/instagram-profile-lookup";

const defaultUsageLimit = 70;
const profileSources = {
  shop: { table: "shops", profiles: "shop_instagram_profiles", key: "shop_id" },
  brewery: {
    table: "breweries",
    profiles: "brewery_instagram_profiles",
    key: "brewery_id",
  },
} as const;

type ProfileSource = keyof typeof profileSources;
type ProfileRow = {
  id: string;
  kind: ProfileSource;
  social_urls: string[];
  saved_username: string | null;
  image_url: string | null;
  checked_today: boolean;
  checked_recently: boolean;
};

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
  const usageLimit = args.includes("--up-to-meta-limit")
    ? 100
    : defaultUsageLimit;
  if (
    args.some(
      (arg) =>
        ![
          "--missing-breweries",
          "--missing-shops",
          "--dry-run",
          "--retry-no-image",
          "--up-to-meta-limit",
        ].includes(arg),
    ) ||
    (missingBreweries && missingShops) ||
    (retryNoImage && !missingKind)
  ) {
    throw new Error(
      "Usage: refresh-instagram-profiles [--missing-shops|--missing-breweries [--retry-no-image]] [--up-to-meta-limit] [--dry-run]",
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
    const [schema] = await db<{ brewery_profiles_available: boolean }[]>`
      select to_regclass('public.brewery_instagram_profiles') is not null
        as brewery_profiles_available
    `;
    if (missingBreweries && !schema.brewery_profiles_available) {
      throw new Error("The brewery Instagram profile table is missing.");
    }
    const kinds: ProfileSource[] = missingKind
      ? [missingKind]
      : schema.brewery_profiles_available
        ? ["shop", "brewery"]
        : ["shop"];
    const queries = kinds.map((kind) => {
      const { table, profiles, key } = profileSources[kind];
      return db`
        select s.id,${kind}::text as kind,s.social_urls,p.username as saved_username,p.image_url,
          p.checked_at,coalesce((p.checked_at at time zone 'Asia/Tokyo')::date =
            (now() at time zone 'Asia/Tokyo')::date,false) as checked_today,
          coalesce(p.checked_at > now() - interval '24 hours',false) as checked_recently
        from public.${db(table)} s
        left join public.${db(profiles)} p on p.${db(key)}=s.id
        where s.is_active and cardinality(s.social_urls)>0
      `;
    });
    const [first, second] = queries;
    const rows = await db<ProfileRow[]>`
      ${first}
      ${second ? db`union all ${second}` : db``}
      order by checked_at nulls first,kind,id
    `;
    const groups = new Map<string, ProfileRow[]>();
    let missing = 0;
    let recentNoImage = 0;
    for (const row of rows) {
      const username = row.social_urls.map(instagramUsername).find(Boolean);
      if (!username) continue;
      if (missingKind) {
        const sameAccount = row.saved_username === username;
        if (sameAccount && row.image_url) continue;
        missing++;
        if (sameAccount && row.checked_recently && !retryNoImage) {
          recentNoImage++;
          continue;
        }
      }
      if (!groups.has(username)) groups.set(username, []);
      groups.get(username)!.push(row);
    }
    const pending = [...groups].filter(
      ([username, records]) =>
        missingKind !== null ||
        records.some(
          (record) =>
            !record.checked_today || record.saved_username !== username,
        ),
    );
    const job = missingKind
      ? `missing-${missingKind}-instagram-icons`
      : "instagram-profiles";
    if (missingKind || dryRun) {
      console.log(
        JSON.stringify({
          job,
          dryRun,
          ...(missingKind ? { missing, recentNoImage } : {}),
          pendingAccounts: pending.length,
        }),
      );
    }
    if (dryRun || !pending.length) return;
    if (!accountId || !/^\d+$/.test(accountId) || !token) {
      throw new Error("Instagram connection settings are required.");
    }
    let checked = 0;
    let saved = 0;
    let noImage = 0;
    let stopped: string | null = null;
    for (const [username, records] of pending) {
      if (checked > 0) await wait(1000);
      const result = await loadInstagramProfile(username, accountId, token);
      if (result.throttled) {
        stopped = "Meta rate limit";
        break;
      }
      const updated = await db.begin(async (tx) => {
        let count = 0;
        for (const kind of kinds) {
          const candidates = records
            .filter((record) => record.kind === kind)
            .map(({ id, social_urls }) => ({ id, social_urls }));
          if (!candidates.length) continue;
          const { table, profiles, key } = profileSources[kind];
          const savedRows = await tx`
            insert into public.${tx(profiles)}(${tx(key)},username,image_url)
            select s.id,${username},${result.image}
            from jsonb_to_recordset(${tx.json(candidates)}::jsonb)
              as candidate(id uuid,social_urls text[])
            join public.${tx(table)} s
              on s.id=candidate.id and s.social_urls=candidate.social_urls
            where s.is_active
            on conflict(${tx(key)}) do update
            set username=excluded.username,image_url=excluded.image_url,checked_at=excluded.checked_at
            ${
              missingKind
                ? tx`where public.${tx(profiles)}.image_url is null
                or public.${tx(profiles)}.username is distinct from excluded.username`
                : tx``
            }
            returning ${tx(key)}
          `;
          count += savedRows.length;
        }
        return count;
      });
      checked += 1;
      saved += result.image ? updated : 0;
      noImage += result.image ? 0 : updated;
      if (missingKind && checked % 25 === 0) {
        console.log(
          JSON.stringify({
            job,
            checked,
            saved,
            noImage,
            remaining: pending.length - checked,
          }),
        );
      }
      if (result.peak >= usageLimit) {
        stopped = `Meta usage ${result.peak}%`;
        break;
      }
    }
    console.log(
      JSON.stringify({
        job,
        checked,
        saved,
        noImage,
        remaining: pending.length - checked,
        stopped,
      }),
    );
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
