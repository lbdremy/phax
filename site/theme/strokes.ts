// The paths of the icons drawn as the logo is (site/theme/icons.tsx), on its grid of 32.
export const STROKE_PATHS = {
  sun: "M14.5 10.2a6 6 0 0 0 0 11.6M17.5 10.2a6 6 0 0 1 0 11.6M16 1v5M16 26v5M1 16h5M26 16h5M5.4 5.4l3.5 3.5M23.1 23.1l3.5 3.5M5.4 26.6l3.5-3.5M23.1 8.9l3.5-3.5",
  moon: "M16.5 4H14A10 10 0 0 0 4 14v4a10 10 0 0 0 10 10h4a10 10 0 0 0 10-10v-2.5M15 7v5a5 5 0 0 0 5 5h5",
  github:
    "M4.5 13V3.5L11 7h10l6.5-3.5V13M4.5 12v2.5a8 8 0 0 0 8 8h1.5M27.5 12v2.5a8 8 0 0 1-8 8H18M12 22v9M20 22v9M12 27.5H8.5a4.5 4.5 0 0 1-4.5-4",
} as const;

/** The GitHub link's mark, as the SVG text Rspress's social links take. */
export const GITHUB_SVG = `<svg width="100%" height="100%" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="3"><path d="${STROKE_PATHS.github}"/></svg>`;
