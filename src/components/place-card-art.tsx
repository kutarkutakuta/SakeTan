export function PlaceCardArt({
  type,
  className = "brand-card-art place-card-art",
}: {
  type: "brewery" | "shop";
  className?: string;
}) {
  if (type === "shop") {
    return (
      <svg
        className={className}
        viewBox="0 0 48 56"
        width="40"
        height="48"
        aria-hidden="true"
        focusable="false"
      >
        <ellipse cx="24" cy="28" rx="23" ry="26" fill="#f5efe3" />
        <ellipse cx="24" cy="49" rx="19" ry="2.5" fill="#e7dccb" />
        <g stroke="#766452" strokeWidth="1.1" strokeLinejoin="round" strokeLinecap="round">
          <path d="M9 23h30v25H9Z" fill="#f9f3e7" />
          <path d="M4 22c4-3 7-7 9-12h22c2 5 5 9 9 12l-3 2H7Z" fill="#817a70" />
          <path d="M10 19h28M14 14h20m-15-3-4 8m10-8v8m6-8 4 8" fill="none" stroke="#c4b8a6" strokeWidth=".8" />
          <path d="M10 25h28M12 25v22m24-22v22" fill="none" />
          <path d="M15 34h10v14H15Z" fill="#d8c5a9" />
          <path d="M27 35h7v11h-7Z" fill="#eee3cd" />
          <path d="M30.5 35v11M27 40h7M18 35v12m4-12v12" fill="none" strokeWidth=".8" />
          <rect x="13" y="25" width="22" height="9" rx=".6" fill="#a45b49" stroke="#884b3d" />
          <text x="24" y="32" textAnchor="middle" fontSize="7.5" fontFamily="serif" fontWeight="700" fill="#fff8e9" stroke="none">酒</text>
          <path d="M8 48h32" stroke="#8d7359" />
          <path d="M31 39c2-1 7-1 9 0l1 10c-2 2-9 2-11 0Z" fill="#d9be89" />
          <ellipse cx="35.5" cy="39" rx="4.5" ry="1.7" fill="#ebd8af" />
          <path d="M31 42h9m-9 5h10m-7-7v9m3-9v9" fill="none" stroke="#a58b61" strokeWidth=".7" />
          <path d="M33 43h5v4h-5Z" fill="#f9f3e7" stroke="#a58b61" strokeWidth=".6" />
          <path d="M34 44h3m-3 1.5h3" stroke="#a45b49" strokeWidth=".7" />
        </g>
      </svg>
    );
  }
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
      </g>
    </svg>
  );
}
