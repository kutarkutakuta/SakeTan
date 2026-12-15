import { readFile, writeFile } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";
import postgres from "postgres";
import { instagramUsername } from "../src/lib/instagram-brand-review.ts";
import { loadInstagramProfile } from "../src/lib/instagram-profile-lookup.ts";

const root = "tmp/sakenomy-breweries";
const registration = JSON.parse(await readFile(root + "/instagram-registered.json", "utf8"));
const newlyLinked = new Set(registration.updated.map((row) => row.id));
const { DATABASE_URL, INSTAGRAM_BUSINESS_ACCOUNT_ID, INSTAGRAM_BUSINESS_ACCESS_TOKEN } = process.env;
if (!DATABASE_URL || !/^\d+$/.test(INSTAGRAM_BUSINESS_ACCOUNT_ID ?? "") || !INSTAGRAM_BUSINESS_ACCESS_TOKEN) {
  throw new Error("Database and Instagram connection settings are required");
}
const limit = process.argv.includes("--use-full-capacity")
  ? 100
  : process.argv.includes("--use-available-capacity") ? 99 : 70;
const db = postgres(DATABASE_URL, { ssl: "require", max: 1, prepare: false });
const resultPath = root + "/instagram-icon-results.json";

async function loadRows() {
  const rows = await db`
    select b.id,b.name,b.prefecture,b.social_urls,p.username as saved_username,p.image_url,p.checked_at
    from public.breweries b
    left join public.brewery_instagram_profiles p on p.brewery_id=b.id
    where b.is_active and cardinality(b.social_urls)>0
    order by p.checked_at nulls first,b.id
  `;
  return rows.map((row) => ({
    ...row, username: row.social_urls.map(instagramUsername).find(Boolean), newlyLinked: newlyLinked.has(row.id),
  })).filter((row) => row.username);
}

function needed(row) {
  return !row.image_url || row.saved_username !== row.username;
}

function safeError(error) {
  if (error?.code) return String(error.code);
  if (/^Meta request failed \(HTTP \d+, code (?:\d+|unknown)\)$/.test(error?.message ?? "")) return error.message;
  return error?.name ?? "UnknownError";
}

try {
  const resume = process.argv.includes("--resume");
  const lockDeadline = Date.now() + (resume ? 20 * 60 * 1000 : 0);
  while (true) {
    try {
      const [lock] = await db`select pg_try_advisory_lock(749128528) as acquired`;
      if (lock.acquired) break;
    } catch (error) {
      if (Date.now() >= lockDeadline) throw error;
    }
    if (Date.now() >= lockDeadline) {
      throw new Error("Another Instagram profile update is already running");
    }
    await wait(15000);
  }
  const linked = await loadRows();
  const targets = linked.filter(needed);
  const groups = new Map();
  for (const target of targets) {
    if (!groups.has(target.username)) groups.set(target.username, []);
    groups.get(target.username).push(target);
  }
  const previous = resume
    ? JSON.parse(await readFile(resultPath, "utf8"))
    : null;
  const originals = [...(previous?.originals ?? [])];
  const tracked = new Set(originals.map((row) => row.id + ":" + row.username));
  for (const { id, name, prefecture, username, newlyLinked } of targets) {
    if (!tracked.has(id + ":" + username)) {
      originals.push({ id, name, prefecture, username, newlyLinked });
    }
  }
  const outcomes = new Map((previous?.outcomes ?? []).map((row) => [row.username, row]));
  const queue = [...groups].filter(([username]) => !outcomes.has(username));
  const summary = {
    linked: linked.length, invited: originals.length, uniqueAccounts: new Set(originals.map((row) => row.username)).size,
    newLinked: registration.updated.length, newLinkedInvited: originals.filter((row) => row.newlyLinked).length,
    newLinkedAlreadyAvailable: linked.filter((row) => row.newlyLinked && !needed(row)).length,
  };
  console.log(JSON.stringify({ ...summary, pendingAccounts: queue.length }));

  let stopped = null;
  let startedAt = 0;
  let progress = 0;
  let peak = 0;
  for (const [username, records] of queue) {
    await wait(Math.max(0, startedAt + 1000 - Date.now()));
    startedAt = Date.now();
    let result;
    try {
      result = await loadInstagramProfile(username, INSTAGRAM_BUSINESS_ACCOUNT_ID, INSTAGRAM_BUSINESS_ACCESS_TOKEN);
    } catch (firstError) {
      const first = safeError(firstError);
      if (first.endsWith("code 190)") || first.endsWith("code 10)") || first.endsWith("code 200)")) {
        stopped = first;
        break;
      }
      await wait(2000);
      startedAt = Date.now();
      try {
        result = await loadInstagramProfile(username, INSTAGRAM_BUSINESS_ACCOUNT_ID, INSTAGRAM_BUSINESS_ACCESS_TOKEN);
      } catch (error) {
        outcomes.set(username, { username, result: "request-error", error: safeError(error), rows: [] });
        progress++;
        continue;
      }
    }
    if (result.throttled) {
      stopped = "Meta rate limit";
      break;
    }
    peak = Math.max(peak, result.peak);
    const payload = records.map(({ id, social_urls }) => ({ id, social_urls }));
    const saved = await db`
      insert into public.brewery_instagram_profiles(brewery_id,username,image_url)
      select b.id,${username},${result.image}
      from jsonb_to_recordset(${db.json(payload)}::jsonb) as candidate(id uuid,social_urls text[])
      join public.breweries b on b.id=candidate.id and b.social_urls=candidate.social_urls
      where b.is_active
      on conflict(brewery_id) do update
      set username=excluded.username,image_url=excluded.image_url,checked_at=excluded.checked_at
      where public.brewery_instagram_profiles.image_url is null
        or public.brewery_instagram_profiles.username is distinct from excluded.username
      returning brewery_id
    `;
    outcomes.set(username, {
      username, result: result.image ? "image-returned" : "no-image",
      rows: saved.map((row) => row.brewery_id),
    });
    progress++;
    if (progress % 25 === 0) {
      console.log(JSON.stringify({ checkedAccounts: outcomes.size, remainingAccounts: queue.length - progress, peak }));
      await writeFile(resultPath, JSON.stringify({ originals, outcomes: [...outcomes.values()] }, null, 2) + "\n");
    }
    if (result.peak >= limit) {
      stopped = "Meta usage " + result.peak + "%";
      break;
    }
  }

  const after = await loadRows();
  const map = new Map(after.map((row) => [row.id, row]));
  const statuses = originals.map((original) => {
    const current = map.get(original.id);
    const check = outcomes.get(original.username);
    const status = current?.username !== original.username ? "link-changed"
      : !needed(current) ? "available"
      : check?.result === "request-error" ? "request-error"
      : check?.result === "no-image" ? "no-image"
      : check ? "not-saved" : "unattempted";
    return { ...original, status };
  });
  const counts = (rows) => Object.fromEntries([...new Set(rows.map((row) => row.status))]
    .map((status) => [status, rows.filter((row) => row.status === status).length]));
  const finished = {
    ...summary, peak, stopped, checkedAccounts: outcomes.size,
    batch: counts(statuses), newLinks: counts(statuses.filter((row) => row.newlyLinked)),
    currentlyAvailable: after.filter((row) => !needed(row)).length,
    currentlyMissing: after.filter(needed).length,
    newlyLinkedCurrentlyAvailable: after.filter((row) => row.newlyLinked && !needed(row)).length,
  };
  await writeFile(resultPath, JSON.stringify({ originals, outcomes: [...outcomes.values()], statuses, summary: finished }, null, 2) + "\n");
  console.log(JSON.stringify(finished));
} finally {
  await db.end();
}
