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
