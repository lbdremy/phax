import { describe, expect, it } from "vitest";
import pageMap from "../../../site/pages.js";
import { builtRoutes } from "../../../site/build/positioning.js";
import { REDIRECTS, redirectsFile } from "../../../site/build/redirects.js";

/**
 * The /compare routes docs.phax.run served until its comparison pages moved,
 * written out here and not read from the generator's list, so that a page
 * dropped from that list fails.
 */
const MOVED_ROUTES = [
  "/compare/agentic-practices",
  "/compare/archon-vs-phax",
  "/compare/bernstein-vs-phax",
  "/compare/bmad-loop-vs-phax",
  "/compare/claude-code-vs-phax",
  "/compare/codex-vs-phax",
  "/compare/entire-vs-phax",
  "/compare/fabro-vs-phax",
  "/compare/goose-vs-phax",
  "/compare/kiro-vs-phax",
  "/compare/openspec-vs-phax",
  "/compare/spec-kit-vs-phax",
  "/compare/zeroshot-vs-phax",
];

const lines = redirectsFile().trimEnd().split("\n");

describe("the redirects of the comparison pages", () => {
  it.each(MOVED_ROUTES)("sends every old address of %s to its page on phax.run", (route) => {
    for (const ending of ["", "/", ".html", ".md"]) {
      expect(lines).toContain(`${route}${ending} https://phax.run${route}/ 301`);
    }
  });

  it("sends /compare, with and without a slash, to the index on phax.run", () => {
    expect(lines).toContain("/compare https://phax.run/compare/ 301");
    expect(lines).toContain("/compare/ https://phax.run/compare/ 301");
  });

  it("holds nothing else, and each address once", () => {
    expect(lines).toHaveLength(MOVED_ROUTES.length * 4 + 2);
    expect(new Set(REDIRECTS.map(({ from }) => from)).size).toBe(lines.length);
  });

  it("hides no page the docs site builds: a redirect is applied before a page is looked for", () => {
    const routes = builtRoutes(pageMap);
    expect(REDIRECTS.filter(({ from }) => routes.has(from))).toEqual([]);
  });
});
