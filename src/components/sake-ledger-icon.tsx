import type { SVGProps } from "react";

export function SakeLedgerIcon({
  size = 24,
  ...props
}: SVGProps<SVGSVGElement> & { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={props["aria-label"] ? undefined : true}
      {...props}
    >
      <path
        d="M12 5.6C9.4 4 6.6 3.6 3.5 4.5v14.2c3.1-.9 5.9-.5 8.5 1.2 2.6-1.7 5.4-2.1 8.5-1.2V4.5C17.4 3.6 14.6 4 12 5.6Z"
        fill="#fcf8ef"
      />
      <path d="M12 5.6v14.3M6.5 7.5v7.3M9 8.5v7" />
      <rect
        x="14.7"
        y="9"
        width="3.9"
        height="4.1"
        rx=".5"
        stroke="#a54938"
        strokeWidth={1.35}
      />
    </svg>
  );
}

export function GoshuinBookIcon({
  size = 24,
  ...props
}: SVGProps<SVGSVGElement> & { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={props["aria-label"] ? undefined : true}
      {...props}
    >
      <path
        d="M6 4h13v16.5H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z"
        fill="#f7efdf"
        stroke="#405d69"
        strokeWidth="1.15"
      />
      <path
        d="M6 2.5h12.5v16H6a2 2 0 0 0-2 2v-16a2 2 0 0 1 2-2Z"
        fill="#405d69"
        stroke="#405d69"
        strokeWidth="1.2"
      />
      <path d="M6 4.5v13M16.5 4.5h.1v12" stroke="#bca775" strokeWidth=".65" />
      <rect x="8.4" y="4.5" width="5.9" height="11.7" rx=".4" fill="#fffaf0" />
      <path
        d="M10.4 7.1h1.9M10.4 9h1.9M10.4 10.9h1.9"
        stroke="#66584a"
        strokeWidth=".8"
      />
      <rect
        x="10.15"
        y="12.6"
        width="2.4"
        height="2.1"
        rx=".25"
        fill="#a54938"
      />
      <path d="M6 20h11.8" stroke="#c6b38f" strokeWidth=".65" />
    </svg>
  );
}
