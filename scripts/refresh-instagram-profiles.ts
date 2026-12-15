import { setTimeout as wait } from "node:timers/promises";
import postgres from "postgres";
import { instagramUsername } from "../src/lib/instagram-brand-review";
import { loadInstagramProfile } from "../src/lib/instagram-profile-lookup";

const usageLimit = 70;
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
  checked_today: boolean;
};

async function main() {
  const {
    DATABASE_URL: databaseUrl,
    INSTAGRAM_BUSINESS_ACCOUNT_ID: accountId,
    INSTAGRAM_BUSINESS_ACCESS_TOKEN: token,
  } = process.env;
  if (!databaseUrl || !accountId || !/^\d+$/.test(accountId) || !token)
    throw new Error("Database and Instagram connection settings are required.");

  const db = postgres(databaseUrl, { ssl: "require", max: 1, prepare: false });
  try {
    const [lock] = await db`select pg_try_advisory_lock(749128528) as acquired`;
    if (!lock.acquired) {
      console.log("Instagram profiles: an update is already running.");
      return;
    }
    const [schema] = await db<{ brewery_profiles_available: boolean }[]>`
      select to_regclass('public.brewery_instagram_profiles') is not null
        as brewery_profiles_available
    `;
    const kinds: ProfileSource[] = schema.brewery_profiles_available
      ? ["shop", "brewery"]
      : ["shop"];
    const queries = kinds.map((kind) => {
      const { table, profiles, key } = profileSources[kind];
      return db`
        select s.id,${kind}::text as kind,s.social_urls,p.username as saved_username,
          p.checked_at,coalesce((p.checked_at at time zone 'Asia/Tokyo')::date =
            (now() at time zone 'Asia/Tokyo')::date,false) as checked_today
        from public.${db(table)} s
        left join public.${db(profiles)} p on p.${db(key)}=s.id
        where s.is_active and cardinality(s.social_urls)>0
      `;
    });
    const [shops, breweries] = queries;
    const rows = await db<ProfileRow[]>`
      ${shops}
      ${breweries ? db`union all ${breweries}` : db``}
      order by checked_at nulls first,kind,id
    `;
    const groups = new Map<string, ProfileRow[]>();
    for (const row of rows) {
      const username = row.social_urls.map(instagramUsername).find(Boolean);
      if (!username) continue;
      if (!groups.has(username)) groups.set(username, []);
      groups.get(username)!.push(row);
    }
    const pending = [...groups].filter(([username, records]) =>
      records.some(
        (record) => !record.checked_today || record.saved_username !== username,
      ),
    );
    let checked = 0;
    let saved = 0;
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
            returning ${tx(key)}
          `;
          count += savedRows.length;
        }
        return count;
      });
      checked += 1;
      saved += result.image ? updated : 0;
      if (result.peak >= usageLimit) {
        stopped = `Meta usage ${result.peak}%`;
        break;
      }
    }
    console.log(
      JSON.stringify({
        job: "instagram-profiles",
        checked,
        saved,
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
