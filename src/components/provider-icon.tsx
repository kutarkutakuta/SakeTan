export const providerIconPaths = {
  x: "M18.9 1.15h3.68l-8.04 9.2L24 22.85h-7.4l-5.8-7.59-6.64 7.59H.47l8.6-9.84L0 1.15h7.6l5.24 6.94zm-1.29 19.5h2.04L6.49 3.24H4.3z",
  facebook:
    "M14.1 22v-8.7h2.9l.5-3.4h-3.4V7.7c0-1 .3-1.7 1.7-1.7h1.8V3a23 23 0 0 0-2.6-.2c-2.6 0-4.4 1.6-4.4 4.5v2.6H7.7v3.4h2.9V22h3.5Z",
};

export function ProviderIcon({
  provider,
}: {
  provider: "google" | "x" | "facebook";
}) {
  if (provider === "google") {
    return (
      <svg width="21" height="21" viewBox="0 0 48 48" aria-hidden="true">
        <path
          fill="#4285f4"
          d="M43.6 20.5H42V20H24v8h11.3c-1.6 4.7-6.1 8-11.3 8v8c11 0 20-9 20-20 0-1.3-.1-2.5-.4-3.5Z"
        />
        <path
          fill="#34a853"
          d="M24 44c5.2 0 10-2 13.5-5.2l-6.2-5.2A12 12 0 0 1 12.7 28l-6.6 5.1A20 20 0 0 0 24 44Z"
        />
        <path
          fill="#fbbc05"
          d="M12 24c0-1.6.3-3.1.9-4.5l-6.6-4.8A20 20 0 0 0 6.1 33l6.6-5.1A12 12 0 0 1 12 24Z"
        />
        <path
          fill="#ea4335"
          d="M24 12c3.2 0 6.2 1.2 8.4 3.3l5.7-5.6A20 20 0 0 0 6.3 14.7l6.6 4.8A12 12 0 0 1 24 12Z"
        />
      </svg>
    );
  }
  return (
    <svg
      width="21"
      height="21"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill={provider === "facebook" ? "#1877f2" : "#151515"}
    >
      <path d={providerIconPaths[provider]} fillRule="evenodd" />
    </svg>
  );
}
