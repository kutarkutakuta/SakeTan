const storageKey = "saketan:recent-footprint-views";
const windowMs = 60 * 60_000;
const limit = 500;
const recentViews = new Map<string, number>();

function readRecentViews(storage: Storage | undefined, now: number) {
  try {
    const raw = storage?.getItem(storageKey);
    if (raw) {
      for (const [key, expires] of Object.entries(
        JSON.parse(raw) as Record<string, unknown>,
      )) {
        if (
          typeof expires === "number" &&
          Number.isFinite(expires) &&
          expires > now &&
          expires <= now + windowMs
        )
          recentViews.set(key, expires);
      }
    }
  } catch {
    // Keep using the in-memory entries if storage is unavailable.
  }
  for (const [key, expires] of recentViews) {
    if (expires <= now || expires > now + windowMs) recentViews.delete(key);
  }
  while (recentViews.size > limit) {
    const oldest = recentViews.keys().next().value;
    if (oldest === undefined) break;
    recentViews.delete(oldest);
  }
  return recentViews;
}

export function recentlyRecordedView(
  key: string,
  storage: Storage | undefined,
  now = Date.now(),
) {
  return readRecentViews(storage, now).has(key);
}

export function rememberRecordedView(
  key: string,
  startedAt: number,
  storage: Storage | undefined,
  now = Date.now(),
) {
  const recent = readRecentViews(storage, now);
  // The database starts the window after the request starts. Ending a little
  // earlier is safe; a duplicate response must never start a new window.
  const expires = startedAt + windowMs;
  if (expires <= now || expires > now + windowMs) return;
  recent.delete(key);
  recent.set(key, expires);
  if (recent.size > limit) {
    const oldest = recent.keys().next().value;
    if (oldest !== undefined) recent.delete(oldest);
  }
  try {
    storage?.setItem(storageKey, JSON.stringify(Object.fromEntries(recent)));
  } catch {
    // The same tab can still suppress its duplicate requests.
  }
}
