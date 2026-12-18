export function PlaceCardArt({
  type,
  className = "brand-card-art place-card-art",
}: {
  type: "brewery" | "shop";
  className?: string;
}) {
  return (
    <svg
      className={className}
      viewBox="0 0 48 56"
      width="40"
      height="48"
      aria-hidden="true"
      focusable="false"
    >
      <ellipse
        cx="24"
        cy="28"
        rx="23"
        ry="26"
        fill="var(--card-art-background, #f5efe3)"
      />
      <ellipse
        cx="24"
        cy="49"
        rx="19"
        ry="2.5"
        fill="var(--card-art-shadow, #e7dccb)"
      />
      <g
        stroke="var(--card-art-outline, #9b8068)"
        strokeWidth="var(--card-art-outline-width, 1.3)"
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        {type === "brewery" ? (
          <>
            <path d="M24 2c-3 3-1 6 0 9m0 2v6" fill="none" stroke="#795f46" />
            <path
              d="M4 14 22 6l5 4-16 10Z"
              fill="#ad8e71"
              stroke="#775e49"
            />
            <path
              d="m22 6 20 8 2 5-17-9Z"
              fill="#bca286"
              stroke="#775e49"
            />
            <path d="m6 15 16-7m8 2 11 5" fill="none" stroke="#dfc8a9" />
            <path d="m22 6 5 4-3 3" fill="none" stroke="#775e49" />
            <path
              d="M24 18c3-1 5 0 7 1l2 1 2 3 2 1 1 4v3l-1 2v3l-2 3-3 2-2 1-3 1-3-1-3 1-3-1-3-2-3-2-1-3-1-3v-3l1-3 1-3 3-3 3-1 3-1Z"
              fill="#84765b"
              stroke="#66583f"
              strokeWidth="1.1"
            />
            <path
              d="m16 26 1-1m5-2 1 1m9 1 1 1m-14 7 1-1m8-3 1 1m4 5-1 1m-9 3 1-1m-8-1 1 1"
              fill="none"
              stroke="#6c604a"
              strokeWidth="0.8"
            />
            <path d="M24 43v5" fill="none" stroke="#795f46" />
            <path d="m21 47 6 0-1 7-6-1Z" fill="#d5be94" stroke="#8e7356" />
          </>
        ) : (
          <>
            <path d="M8 23h32v25H8Z" fill="#fffdf7" />
            <rect
              x="13"
              y="13"
              width="22"
              height="8"
              rx="1.5"
              fill="var(--card-art-accent, #bc7966)"
            />
            <path d="M17 17h14" stroke="#fff8ed" />
            <path d="M8 23h32l4 7H4Z" fill="#fffdf7" />
            <path
              d="M9 23h5l-1 7H5Zm11 0h5v7h-6Zm11 0h5l3 7h-7Z"
              fill="var(--card-art-accent, #bc7966)"
              stroke="none"
            />
            <path d="M4 30h40" />
            <path d="M25 34h10v14H25Z" fill="#e4d3b8" />
            <path d="M12 34h9v9h-9Z" fill="#efe3d0" />
            <path d="M16.5 34v9m-4.5-4.5h9" fill="none" />
            <path d="M28 40v3" stroke="#bc7966" />
          </>
        )}
      </g>
    </svg>
  );
}
