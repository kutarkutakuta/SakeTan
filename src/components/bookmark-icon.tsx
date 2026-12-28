import type { SVGProps } from "react";

export const bookmarkPath =
  "M9 5H7v17.5h10V5h-1.4 M10.2 1.8 12 8.4 M12 8.4l3.3-7 M13.7 8.8a1.7 1.7 0 1 1-3.4 0 1.7 1.7 0 1 1 3.4 0Z";

export function BookmarkIcon({
  size = 19,
  className,
  ...props
}: SVGProps<SVGSVGElement> & { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className={["bookmark-icon", className].filter(Boolean).join(" ")}
      aria-hidden={props["aria-label"] ? undefined : true}
      {...props}
    >
      <path d={bookmarkPath} />
    </svg>
  );
}
