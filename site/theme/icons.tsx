// The icons phax.run draws in the strokes of the logo: a grid of 32, one
// stroke of 3 with square ends, a cut where two strokes would meet. Rspress
// takes the sun and the moon from the theme's exports, and the GitHub link's
// mark as SVG text in rspress.config.ts.
import type { ReactElement, SVGProps } from "react";
import { STROKE_PATHS } from "./strokes.js";

function stroke(path: string, props: SVGProps<SVGSVGElement>): ReactElement {
  return (
    <svg
      width="1em"
      height="1em"
      viewBox="0 0 32 32"
      {...props}
      fill="none"
      stroke="currentColor"
      strokeWidth={3}
    >
      <path d={path} />
    </svg>
  );
}

export function IconSun(props: SVGProps<SVGSVGElement>): ReactElement {
  return stroke(STROKE_PATHS.sun, props);
}

export function IconMoon(props: SVGProps<SVGSVGElement>): ReactElement {
  return stroke(STROKE_PATHS.moon, props);
}
