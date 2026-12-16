import type { Brewery } from "@/lib/types";
import { InstagramProfileArt } from "./instagram-profile-art";

export function BrandCardArt({
  brewery,
  eager = false,
  interactive = false,
}: {
  brewery?: Brewery | null;
  eager?: boolean;
  interactive?: boolean;
}) {
  return (
    <InstagramProfileArt
      account={brewery}
      fallback={<BrandBottleArt />}
      eager={eager}
      interactive={interactive}
    />
  );
}

export function BrandBottleArt({
  className = "brand-card-art",
}: {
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
        cx="25"
        cy="49"
        rx="17"
        ry="2.5"
        fill="var(--card-art-shadow, #e7dccb)"
      />
      <g
        stroke="var(--card-art-outline, #9b8068)"
        strokeWidth="var(--card-art-outline-width, 1.3)"
        strokeLinejoin="round"
      >
        <path
          d="M17 8h11l-2 5v7c0 3 2 6 4 10 3 4 5 8 5 12 0 5-5 8-12.5 8S10 47 10 42c0-4 2-8 5-12 2-4 4-7 4-10v-7Z"
          fill="#fffdf7"
        />
        <ellipse cx="22.5" cy="8" rx="5.5" ry="1.5" fill="#efe3d0" />
        <path d="M19 15q3.5 1.5 7 0" fill="none" strokeLinecap="round" />
      </g>
      <ellipse
        cx="22.5"
        cy="36"
        rx="4"
        ry="5"
        transform="rotate(-12 22.5 36)"
        fill="var(--card-art-accent, #bc7966)"
      />
      <path
        d="m22 33 1 6m-2-3 3-1"
        stroke="#fff8ed"
        strokeWidth="1"
        strokeLinecap="round"
      />
      <g
        stroke="var(--card-art-outline, #9b8068)"
        strokeWidth="var(--card-art-outline-width, 1.3)"
        strokeLinejoin="round"
      >
        <path d="M30 39h12l-2 9c-1 2-7 2-8 0Z" fill="#fffdf7" />
        <ellipse cx="36" cy="39" rx="6" ry="2" fill="#efe3d0" />
        <path
          d="M32 45q4 1.5 8 0"
          fill="none"
          stroke="var(--card-art-accent, #bc7966)"
          strokeLinecap="round"
        />
      </g>
    </svg>
  );
}
