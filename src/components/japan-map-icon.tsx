import type { SVGProps } from "react";

export function JapanMapIcon({
  size = 24,
  ...props
}: SVGProps<SVGSVGElement> & { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="-0.5 -0.5 49 49"
      fill="currentColor"
      aria-hidden={props["aria-label"] ? undefined : true}
      {...props}
    >
      <g stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
        <path
          transform="translate(.5 -.9)"
          d="m35.2 2.4 2.5-.5 3.1 5.1 3.3 2.6 2.3-.8-1 3.6-2.8.8-3.4-1.2-1.5 3-1.5.1-2.6-2.2-1.1 1.3 1.3 1.5-2.1.6-1.1-3.8 3.5-3.4 1.6-2.8z"
        />
        <path d="m32.6 17.3 1.5-1.3 1.6.7.5 3.4-1.5 3.4-1 3.3-.2 2-1.8 2.8-1.3 3.2-2.5 1.2-.8-1.7-1.5 1.9-2.7.1-1.5 2.2-2.4-.5-1.7.9-1.6-1.2-2.2.5-2.5 1.1-2.9-.5-.3-1.3 2.5-2.1 3.5-1 3.2.4 2.1-1.9 2.1-.5 1.2-2 2.3-1 .8-2.2 1.9-.7 1.8-3 1.6-4.3 1.1-1.7z" />
        <path
          transform="translate(0 .6)"
          d="m15 39.7 3.3-.7 2 .8-1.2 1.7-2.6-.1-1.6 1.7-1.5-.7.6-1.9z"
        />
        <path
          transform="translate(-.5 .6)"
          d="m7.9 39.7 2.7.8 1.4 2-1.1 2-2 1.1-.7 1.2-1.7-.2-.6-1.7.4-2.1-2 .6-.9-1.4 1.6-2.1z"
        />
      </g>
      <path d="m3.1 44.1 1.2.1-.2 1.5-1.8.4-.8-.9zm-.6 2.3.9.4-.7.9-1.3-.2z" />
      <path d="m25.1 28.9.8-1.5 1.1.1-.5 1.6z" />
    </svg>
  );
}
