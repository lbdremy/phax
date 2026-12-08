// docs.phax.run's redirects of the routes it gave the comparisons: each
// /compare/<name> answers 301 to the same path on phax.run. The `_redirects`
// file is generated from the COMPARISONS list phax.run renders (the Worker's
// static assets serve it with no script), and the build checks it against the
// routes phax.run built. At deploy, the docs preview check
// (site/build/preview-check.ts) requests one old route on the uploaded
// preview and requires the 301 itself. Pure: callers read the built files.
import { WWW_ORIGIN, type Comparison } from "./www.js";

/** The generated file's URL path in docs.phax.run's public files. */
export const REDIRECTS_PATH = "/_redirects";

/** What a finding names: the built file. */
const LABEL = "site/doc_build/_redirects";

const COMPARE_PREFIX = "/compare/";

/** The `_redirects` file: one `/compare/<name> https://phax.run/compare/<name> 301` line per comparison. */
export function redirectsFile(comparisons: ReadonlyArray<Pick<Comparison, "route">>): string {
  return comparisons
    .map((comparison) => `${comparison.route} ${WWW_ORIGIN}${comparison.route} 301\n`)
    .join("");
}

/**
 * Every finding about the redirect lines against the routes phax.run builds:
 * a phax.run /compare/<name> route with no 301 to it, a redirect whose target
 * is not a route phax.run builds, and a line that is not `<from> <to> 301`.
 * Blank lines and `#` comments are skipped.
 */
export function checkRedirects(
  redirectLines: ReadonlyArray<string>,
  wwwRoutes: ReadonlyArray<string>,
): ReadonlyArray<string> {
  const findings: Array<string> = [];
  const built = new Set(wwwRoutes);
  const redirected = new Set<string>();
  for (const raw of redirectLines) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    const [from, to, status, ...rest] = line.split(/\s+/);
    if (from === undefined || to === undefined || status !== "301" || rest.length > 0) {
      findings.push(`✗ ${LABEL}: "${line}" is not a "<from> <to> 301" line`);
      continue;
    }
    const target = to.startsWith(`${WWW_ORIGIN}/`) ? to.slice(WWW_ORIGIN.length) : undefined;
    if (target === undefined || !built.has(target)) {
      findings.push(`✗ ${LABEL}: ${from} redirects to ${to}, a route phax.run does not build`);
      continue;
    }
    if (target === from) redirected.add(target);
  }
  for (const route of [...built].toSorted()) {
    if (route.startsWith(COMPARE_PREFIX) && !redirected.has(route)) {
      findings.push(`✗ ${LABEL}: phax.run builds ${route}, which docs.phax.run does not redirect`);
    }
  }
  return findings;
}
