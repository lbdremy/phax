import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import pageMap from "../../../site/pages.js";
import { builtRoutes } from "../../../site/build/positioning.js";
import { checkRedirects, redirectsFile } from "../../../site/build/redirects.js";
import wwwPageMap, { COMPARISONS } from "../../../site/www/pages.js";

/** The docs routes every build rendered before docs.phax.run became the contents (§5.20). */
const frozen: unknown = JSON.parse(
  readFileSync(
    resolve(import.meta.dirname, "fixtures/docs-routes-before-marketing-site.json"),
    "utf8",
  ),
);
const ROUTES_BEFORE: ReadonlyArray<string> = Array.isArray(frozen)
  ? frozen.filter((route): route is string => typeof route === "string")
  : [];

/** The routes phax.run builds for the real map: its own pages and every comparison. */
const WWW_ROUTES = [
  ...wwwPageMap.pages.map((page) => page.route),
  ...wwwPageMap.comparisons.map((comparison) => comparison.route),
];

const lines = (file: string): ReadonlyArray<string> => file.split("\n");

describe("redirectsFile", () => {
  it("answers each comparison's old docs route with a 301 to the same path on phax.run", () => {
    expect(lines(redirectsFile(COMPARISONS))).toEqual([
      ...COMPARISONS.map(
        (comparison) => `${comparison.route} https://phax.run${comparison.route} 301`,
      ),
      "",
    ]);
    expect(COMPARISONS).toHaveLength(13);
    expect(lines(redirectsFile(COMPARISONS))).toContain(
      "/compare/spec-kit-vs-phax https://phax.run/compare/spec-kit-vs-phax 301",
    );
  });

  it("checks clean against the routes phax.run builds", () => {
    expect(checkRedirects(lines(redirectsFile(COMPARISONS)), WWW_ROUTES)).toEqual([]);
  });
});

describe("checkRedirects", () => {
  it("names a phax.run comparison route with no redirect", () => {
    expect(
      checkRedirects(lines(redirectsFile(COMPARISONS)), [...WWW_ROUTES, "/compare/acme-vs-phax"]),
    ).toEqual([
      "✗ site/doc_build/_redirects: phax.run builds /compare/acme-vs-phax, which docs.phax.run does not redirect",
    ]);
  });

  it("names a redirect whose target phax.run does not build", () => {
    const file = redirectsFile([...COMPARISONS, { route: "/compare/acme-vs-phax" }]);
    expect(checkRedirects(lines(file), WWW_ROUTES)).toEqual([
      "✗ site/doc_build/_redirects: /compare/acme-vs-phax redirects to https://phax.run/compare/acme-vs-phax, a route phax.run does not build",
    ]);
  });

  it("names the route whose line is removed from the generated file", () => {
    const removed = lines(redirectsFile(COMPARISONS)).filter(
      (line) => !line.startsWith("/compare/goose-vs-phax "),
    );
    expect(checkRedirects(removed, WWW_ROUTES)).toEqual([
      "✗ site/doc_build/_redirects: phax.run builds /compare/goose-vs-phax, which docs.phax.run does not redirect",
    ]);
  });

  it("names a line that is not a 301, and a redirect to another phax.run path", () => {
    expect(
      checkRedirects(
        [
          "/compare/codex-vs-phax https://phax.run/compare/codex-vs-phax 302",
          "/compare/kiro-vs-phax https://phax.run/compare 301",
          "# a comment",
        ],
        ["/compare", "/compare/codex-vs-phax", "/compare/kiro-vs-phax"],
      ),
    ).toEqual([
      '✗ site/doc_build/_redirects: "/compare/codex-vs-phax https://phax.run/compare/codex-vs-phax 302" is not a "<from> <to> 301" line',
      "✗ site/doc_build/_redirects: phax.run builds /compare/codex-vs-phax, which docs.phax.run does not redirect",
      "✗ site/doc_build/_redirects: phax.run builds /compare/kiro-vs-phax, which docs.phax.run does not redirect",
    ]);
  });
});

describe("the docs routes", () => {
  it("froze every route the docs map built before the marketing site", () => {
    expect(ROUTES_BEFORE).toHaveLength(47);
    expect(ROUTES_BEFORE).toEqual(ROUTES_BEFORE.toSorted());
  });

  it("still builds every route built before, except /compare/* routes, each of which redirects", () => {
    const now = builtRoutes(pageMap);
    const redirects = new Set(lines(redirectsFile(COMPARISONS)));
    for (const route of ROUTES_BEFORE) {
      if (route.startsWith("/compare/")) {
        expect(now.has(route), route).toBe(false);
        expect(redirects.has(`${route} https://phax.run${route} 301`), route).toBe(true);
      } else {
        expect(now.has(route), route).toBe(true);
      }
    }
  });

  it("renders no /compare route on docs.phax.run", () => {
    expect([...builtRoutes(pageMap)].filter((route) => route.startsWith("/compare"))).toEqual([]);
  });
});
