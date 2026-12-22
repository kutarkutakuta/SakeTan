import type { SVGProps } from "react";
import {
  footprintSolePath,
  footprintToes,
  footprintTransforms,
} from "@/lib/footprint-icon";

function BareFoot({ transform }: { transform?: string }) {
  return (
    <g transform={transform}>
      <path d={footprintSolePath} />
      {footprintToes.map(([cx, cy, r]) => (
        <circle key={cx} cx={cx} cy={cy} r={r} />
      ))}
    </g>
  );
}

export function FootprintIcon({
  size = 24,
  ...props
}: SVGProps<SVGSVGElement> & { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden={props["aria-label"] ? undefined : true}
      {...props}
    >
      {footprintTransforms.map((transform) => (
        <BareFoot key={transform} transform={transform || undefined} />
      ))}
    </svg>
  );
}
