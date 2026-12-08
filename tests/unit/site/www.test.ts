import { describe, expect, it } from "vitest";
import type { SiteJson } from "../../../site/build/generate.js";
import { PERSON_PITCH, TITLE } from "../../../site/build/positioning.js";
import {
  WWW_ASSETS,
  WWW_ORIGIN,
  checkDocsLinks,
  checkNoCollection,
  generateWww,
  wwwLinks,
  type DocsSite,
  type WwwPageMap,
} from "../../../site/build/www.js";
import wwwPageMap from "../../../site/www/pages.js";

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

const ASSETS = new Map([
  ["/logo-light.svg", bytes("<svg/>\n")],
  ["/logo.svg", bytes("<svg/>\n")],
  ["/og.png", bytes("png")],
  ["/tour.mp4", bytes("mp4")],
]);

function siteJson(files: ReadonlyMap<string, string>): unknown {
  return JSON.parse(files.get("site.json") ?? "{}");
}

describe("generateWww", () => {
  it("renders the phax.run home from the positioning store", () => {
    expect(wwwPageMap.pages.map((entry) => entry.route)).toEqual(["/"]);
    const result = generateWww({ pageMap: wwwPageMap, version: "0.17.0", assets: ASSETS });
    expect(result.findings).toEqual([]);
    expect([...result.files.keys()]).toEqual(["docs/index.md", "site.json", "theme.css"]);
    expect(result.files.get("docs/index.md")).toBe(
      [
        "---",
        `title: ${JSON.stringify(TITLE)}`,
        `description: ${JSON.stringify(PERSON_PITCH)}`,
        "phaxSite: www",
        "pageType: home",
        'titleSuffix: "Build your software factory with phax"',
        `hero: ${JSON.stringify({ name: TITLE, text: "The golden path, just facts.", tagline: PERSON_PITCH })}`,
        "---",
        "",
        "",
      ].join("\n"),
    );
    const release = "https://github.com/lbdremy/phax/releases/tag/v0.17.0";
    const expected: SiteJson = {
      version: "0.17.0",
      releaseUrl: release,
      nav: [
        { text: "Docs", link: "https://docs.phax.run/" },
        { text: "v0.17.0", link: release },
      ],
      sidebar: {},
      socialLinks: [{ icon: "github", mode: "link", content: "https://github.com/lbdremy/phax" }],
      routes: ["/"],
      headingIds: { "/": [] },
      description: PERSON_PITCH,
    };
    expect(siteJson(result.files)).toEqual(expected);
    expect([...result.publicFiles.keys()]).toEqual([...WWW_ASSETS]);
  });

  const ACME: WwwPageMap = {
    repository: "https://github.com/acme/widgets",
    pages: [
      {
        route: "/",
        title: "Acme Widgets.",
        description: "Acme Widgets make widgets.",
        hero: { name: "Acme Widgets.", text: "Widgets.", tagline: "Acme Widgets make widgets." },
        body: "",
      },
      {
        route: "/tech-leads",
        title: "For tech leads",
        description: "Acme Widgets for tech leads.",
        body: "## Why widgets\n\nBecause {braces} stay text.\n\n## How\n\nBy hand.\n",
      },
    ],
  };

  it("lists every route with its heading ids, and renders a page's Markdown", () => {
    const result = generateWww({ pageMap: ACME, version: "1.2.3", assets: ASSETS });
    expect(result.findings).toEqual([]);
    expect(siteJson(result.files)).toMatchObject({
      routes: ["/", "/tech-leads"],
      headingIds: { "/": [], "/tech-leads": ["why-widgets", "how"] },
      releaseUrl: "https://github.com/acme/widgets/releases/tag/v1.2.3",
    });
    const markdown = result.files.get("docs/tech-leads.md") ?? "";
    expect(markdown).toContain('title: "For tech leads"\n');
    expect(markdown).toContain("phaxSite: www\n");
    expect(markdown).not.toContain("pageType");
    expect(markdown).toContain("Because \\{braces\\} stay text.");
  });

  it("names a missing asset, a duplicate or unclean route, and a map without a home", () => {
    const leads = ACME.pages[1];
    if (leads === undefined) throw new Error("fixture");
    const result = generateWww({
      pageMap: { ...ACME, pages: [leads, leads, { ...leads, route: "/Tech_Leads/" }] },
      version: "1.2.3",
      assets: new Map([...ASSETS].filter(([path]) => path !== "/og.png")),
    });
    expect(result.files.size).toBe(0);
    expect(result.findings).toEqual([
      "✗ site/www/pages.ts: route /tech-leads is listed twice",
      '✗ site/www/pages.ts: route "/Tech_Leads/" is not a clean route',
      "✗ site/www/pages.ts: there is no home page (route /)",
      "✗ site/public/og.png: missing, and phax.run serves it",
    ]);
  });
});

const CLEAN_HOME =
  '<!doctype html><html><head><link rel="stylesheet" href="/static/css/styles.css">' +
  '<script>window.__state={"page":"/"}</script></head>' +
  '<body><a href="https://github.com/acme/widgets">GitHub</a><h1>Acme Widgets</h1></body></html>';

function built(overrides: Record<string, string> = {}): Map<string, string> {
  return new Map(
    Object.entries({
      "index.html": CLEAN_HOME,
      "static/css/styles.css": "body{background:url(/static/image/bg.png)}",
      "static/js/index.js": 'fetch("/static/search.json");fetch(`${base}/page.json`);',
      ...overrides,
    }),
  );
}

describe("checkNoCollection", () => {
  it("finds nothing on a clean build, its outbound links and same-origin fetches included", () => {
    expect(checkNoCollection(built())).toEqual([]);
  });

  it("names the page and the form", () => {
    const html = CLEAN_HOME.replace(
      "<h1>",
      '<form action="https://tracker.example.test/subscribe" method="post"><input name="email"></form><h1>',
    );
    expect(checkNoCollection(built({ "index.html": html }))).toEqual([
      '✗ site/www/doc_build/index.html: <form action="https://tracker.example.test/subscribe" method="post">',
    ]);
  });

  it("names the page and a script loaded from another origin", () => {
    const html = CLEAN_HOME.replace(
      "</head>",
      '<script src="https://tracker.example.test/t.js"></script></head>',
    );
    expect(checkNoCollection(built({ "tech-leads.html": html }))).toEqual([
      "✗ site/www/doc_build/tech-leads.html: loads https://tracker.example.test/t.js (script src) from another origin",
    ]);
  });

  it("names the page and a beacon in an inline script", () => {
    const html = CLEAN_HOME.replace(
      "</body>",
      '<script>navigator.sendBeacon("https://tracker.example.test/c", data)</script></body>',
    );
    expect(checkNoCollection(built({ "index.html": html }))).toEqual([
      '✗ site/www/doc_build/index.html: tracking call navigator.sendBeacon("https://tracker.example.test/c", data)',
    ]);
  });

  it("names gtag, and fetch or XMLHttpRequest to another origin, in a JS file", () => {
    const js =
      'gtag("event","view");fetch("https://tracker.example.test/e",{method:"POST"});' +
      'const x=new XMLHttpRequest();x.open("POST","//tracker.example.test/x");' +
      'fetch("https://phax.run/static/a.json");';
    expect(checkNoCollection(built({ "static/js/acme.js": js }))).toEqual([
      '✗ site/www/doc_build/static/js/acme.js: tracking call gtag("event","view")',
      '✗ site/www/doc_build/static/js/acme.js: tracking call fetch("https://tracker.example.test/e")',
      "✗ site/www/doc_build/static/js/acme.js: tracking call XMLHttpRequest to //tracker.example.test/x",
    ]);
  });

  it("leaves the stock theme's GitHub star count, which a link-mode social link never fetches", () => {
    const js = "return fetch(`https://api.github.com/repos/${n}`).then(e=>e.json())";
    expect(checkNoCollection(built({ "static/js/theme.js": js }))).toEqual([]);
    const other = "fetch(`https://api.github.com/repos/acme/widgets`)";
    expect(checkNoCollection(built({ "static/js/theme.js": other }))).toEqual([
      "✗ site/www/doc_build/static/js/theme.js: tracking call fetch(`https://api.github.com/repos/acme/widgets`)",
    ]);
  });
});

const DOCS: DocsSite = {
  site: {
    routes: ["/", "/guide/findings", "/guide/run"],
    headingIds: { "/": ["acme"], "/guide/findings": ["fates"], "/guide/run": ["gates"] },
  },
  files: new Set(["/index.html", "/llms.txt", "/guide/run.md"]),
};

function page(...hrefs: ReadonlyArray<string>): string {
  return `<html><body>${hrefs.map((href) => `<a href="${href}">link</a>`).join("")}</body></html>`;
}

describe("checkDocsLinks", () => {
  it("passes links to docs routes, their anchors and the files the docs build holds", () => {
    const links = wwwLinks(
      built({
        "index.html": page(
          "https://docs.phax.run/",
          "https://docs.phax.run/guide/findings#fates",
          "https://docs.phax.run/guide/run/",
          "https://docs.phax.run/llms.txt",
          "https://docs.phax.run/guide/run.md",
          "https://github.com/acme/widgets#readme",
          "/tech-leads#why",
          `${WWW_ORIGIN}/compare`,
        ),
      }),
    );
    expect(links).toHaveLength(8);
    expect(checkDocsLinks(links, DOCS)).toEqual([]);
  });

  it("names the page and a link to a route the docs site does not build", () => {
    const links = wwwLinks(
      built({ "delegation.html": page("https://docs.phax.run/guide/findings-old") }),
    );
    expect(checkDocsLinks(links, DOCS)).toEqual([
      "✗ site/www/doc_build/delegation.html: https://docs.phax.run/guide/findings-old — docs.phax.run builds no such route or file",
    ]);
  });

  it("names the page and a link to an anchor the docs route lacks", () => {
    const links = wwwLinks(
      built({ "index.html": page("https://docs.phax.run/guide/run#resume&amp;more") }),
    );
    expect(checkDocsLinks(links, DOCS)).toEqual([
      "✗ site/www/doc_build/index.html: https://docs.phax.run/guide/run#resume&more — no such anchor on docs.phax.run /guide/run",
    ]);
  });
});
