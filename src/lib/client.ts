import { browserApi } from "@/lib/browser-api";
import type { InstagramProfileStatus } from "@/lib/types";
import { invalidateDataCaches } from "@/lib/read-cache";
export { getMutationRevision } from "@/lib/read-cache";

type ApiError = { error?: unknown };

export class ApiRequestError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "ApiRequestError";
  }
}

export function isMissingPageError(reason: unknown) {
  return (
    reason instanceof ApiRequestError &&
    (reason.status === 400 || reason.status === 404)
  );
}

function apiErrorMessage(data: unknown, fallback: string) {
  const error =
    data && typeof data === "object" && "error" in data
      ? (data as ApiError).error
      : undefined;
  if (typeof error === "string") return error;
  return fallback;
}

export async function fetchJson<T>(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  fallback: string,
) {
  const signal =
    init?.signal ?? (input instanceof Request ? input.signal : undefined);
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
  const request = browserApi(input, init).then(
    (response) => response ?? fetch(input, init),
  );
  let onAbort: (() => void) | undefined;
  const response = signal
    ? await Promise.race([
        request,
        new Promise<never>((_, reject) => {
          onAbort = () => reject(new DOMException("Aborted", "AbortError"));
          signal.addEventListener("abort", onAbort, { once: true });
        }),
      ]).finally(() => {
        if (onAbort) signal.removeEventListener("abort", onAbort);
      })
    : await request;
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok)
    throw new ApiRequestError(apiErrorMessage(data, fallback), response.status);
  if (data === null) throw new Error(fallback);
  return data as T;
}

export function errorMessage(reason: unknown, fallback: string) {
  return reason instanceof Error ? reason.message : fallback;
}

export function isAbortError(reason: unknown) {
  return reason instanceof DOMException && reason.name === "AbortError";
}

export async function mutate<T = string>(
  body: unknown,
  source?: "instagram" | "instagram-profile",
) {
  const result = await fetchJson<{
    id: T;
    progress?: import("./shop-post-content").LedgerProgress;
    instagramProfileStatus?: InstagramProfileStatus;
  }>(
    source === "instagram"
      ? "/api/instagram/recent-posts"
      : source === "instagram-profile"
        ? "/api/instagram/save-master"
        : "/api/action",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
    "保存できませんでした",
  );
  invalidateDataCaches();
  return result;
}
