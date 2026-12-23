// All caches are bounded, in-memory browser data. A successful write invalidates
// them together, including reads which were still in flight when it completed.
let revision = 0;
const clearCaches = new Set<() => void>();
const listeners = new Set<() => void>();
const revisionKey = "saketan:data-cache-revision";

export function getMutationRevision() {
  return revision;
}

export function subscribeDataChanges(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function invalidateDataCaches(broadcast = true) {
  revision += 1;
  for (const clear of clearCaches) clear();
  for (const listener of listeners) listener();
  if (broadcast && typeof window !== "undefined") {
    try {
      window.localStorage.setItem(
        revisionKey,
        `${Date.now()}:${Math.random()}`,
      );
    } catch {
      // The current tab has already invalidated its caches.
    }
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === revisionKey) invalidateDataCaches(false);
  });
}

export class ReadCache<T> {
  private entries = new Map<string, { value: T; expires: number }>();

  constructor(
    private ttl: number,
    private limit: number,
  ) {
    clearCaches.add(() => this.entries.clear());
  }

  get(key: string): T | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    this.entries.delete(key);
    if (entry.expires <= Date.now()) return undefined;
    this.entries.set(key, entry);
    return entry.value;
  }

  set(key: string, value: T, readRevision: number) {
    if (readRevision !== revision) return;
    this.entries.delete(key);
    this.entries.set(key, { value, expires: Date.now() + this.ttl });
    while (this.entries.size > this.limit) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  async read(
    key: string,
    signal: AbortSignal,
    load: () => Promise<T>,
    refresh = false,
  ): Promise<T> {
    signal.throwIfAborted();
    const cached = refresh ? undefined : this.get(key);
    if (cached !== undefined) return cached;
    const readRevision = revision;
    const value = await load();
    signal.throwIfAborted();
    if (readRevision !== revision) return this.read(key, signal, load, refresh);
    this.set(key, value, readRevision);
    return value;
  }
}
