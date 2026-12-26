// docs.phax.run's redirects of the comparison pages, which moved to phax.run.
// COMPARED_SLUGS is the one list: the `_redirects` file is generated from it
// into the site's public files, where the Worker's static assets apply it
// before they look for a page and with no script, and the preview check
// (site/build/preview-check.ts) requests each redirect before a deploy is
// promoted. A page added on phax.run after the move never had an address
// here, so it is not added to the list.

const MARKETING_ORIGIN = "https://phax.run";

/** The generated file's URL path among the site's public files. */
export const REDIRECTS_PATH = "/_redirects";

/** The pages docs.phax.run served at `/compare/<slug>` before they moved. */
const COMPARED_SLUGS = [
  "openspec-vs-phax",
  "spec-kit-vs-phax",
  "claude-code-vs-phax",
  "codex-vs-phax",
  "kiro-vs-phax",
  "bmad-loop-vs-phax",
  "archon-vs-phax",
  "zeroshot-vs-phax",
  "fabro-vs-phax",
  "bernstein-vs-phax",
  "goose-vs-phax",
  "entire-vs-phax",
  "agentic-practices",
] as const;

/** What an old address ends with: the page, its two other spellings and its Markdown twin. */
const ENDINGS = ["", "/", ".html", ".md"] as const;

export interface Redirect {
  /** A path on docs.phax.run. */
  readonly from: string;
  /** The absolute URL it answers with, permanently. */
  readonly to: string;
}

/** Every redirect: the index, then each moved page under each of its old addresses. */
export const REDIRECTS: ReadonlyArray<Redirect> = [
  ...["/compare", "/compare/"].map((from) => ({ from, to: `${MARKETING_ORIGIN}/compare/` })),
  ...COMPARED_SLUGS.flatMap((slug) =>
    ENDINGS.map((ending) => ({
      from: `/compare/${slug}${ending}`,
      to: `${MARKETING_ORIGIN}/compare/${slug}/`,
    })),
  ),
];

/** The `_redirects` file: one `<from> <to> 301` line per redirect. */
export function redirectsFile(redirects: ReadonlyArray<Redirect> = REDIRECTS): string {
  return redirects.map(({ from, to }) => `${from} ${to} 301\n`).join("");
}
