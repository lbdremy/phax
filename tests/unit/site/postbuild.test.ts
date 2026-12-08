import { describe, expect, it } from "vitest";
import type { SiteJson } from "../../../site/build/generate.js";
import type { SiteLink } from "../../../site/build/links.js";
import {
  checkBuiltLlmsTxt,
  checkBuiltSite,
  checkLinkAnchors,
  checkLlmsTxt,
  checkServedSchemas,
} from "../../../site/build/postbuild.js";
import { AGENT_PITCH, PERSON_PITCH } from "../../../site/build/positioning.js";

const RELEASE = "https://github.com/example/tool/releases/tag/v0.17.0";

const SITE: SiteJson = {
  version: "0.17.0",
  releaseUrl: RELEASE,
  nav: [{ text: "v0.17.0", link: RELEASE }],
  sidebar: { "/": [] },
  socialLinks: [],
  routes: ["/", "/guide/run"],
  headingIds: { "/": ["tool"], "/guide/run": ["run", "locks"] },
  description: "Tool runs plans.",
};

const FAVICON_LINK = '<link rel="icon" href="/logo.svg" type="image/svg+xml">';

const PREVIEW_TAGS =
  '<meta name="description" content="Tool runs plans.">' +
  '<meta property="og:image" content="https://docs.phax.run/og.png">' +
  '<meta name="twitter:card" content="summary_large_image">';

const NAV_TITLE =
  '<a href="/" class="rp-nav__title__link rp-link"><div class="rp-nav__title__logo">' +
  '<img src="/logo-light.svg" alt="logo"/><img src="/logo.svg" alt="logo"/></div><span>phax</span></a>';

function page(
  body: string,
  head = "",
  {
    icon = FAVICON_LINK,
    title = NAV_TITLE,
    preview = PREVIEW_TAGS,
    route = undefined as string | undefined,
  } = {},
): string {
  const canonicalLink =
    route === undefined ? "" : `<link rel="canonical" href="https://docs.phax.run${route}">`;
  return (
    `<!doctype html><html><head>${head}${canonicalLink}${preview}${icon}<link rel="stylesheet" href="/static/css/styles.css"></head>` +
    `<body><nav>${title}<a href="${RELEASE}" target="_blank" class="rp-link">v0.17.0</a>` +
    `<a href="https://github.com/example/tool">GitHub</a></nav>${body}</body></html>`
  );
}

type PageOptions = NonNullable<Parameters<typeof page>[2]>;

/** The home page, with its canonical link. */
function home(body: string, options: PageOptions = {}): string {
  return page(body, "", { route: "/", ...options });
}

/** The /guide/run page, with its canonical link. */
function run(body: string, options: PageOptions = {}): string {
  return page(body, "", { route: "/guide/run", ...options });
}

function built(overrides: Record<string, string> = {}): Map<string, string> {
  return new Map(
    Object.entries({
      "index.html": home('<h1 id="tool">tool</h1>'),
      "guide/run.html": run('<h2 id="run">Run</h2><h2 id="locks">Locks</h2>'),
      "static/css/styles.css": "body{background:url(/static/image/bg.png)}",
      "static/js/index.js": 'const page=import("./async/route.js");',
      ...overrides,
    }),
  );
}

describe("checkBuiltSite", () => {
  it("passes a complete local build, outbound links included", () => {
    expect(checkBuiltSite(SITE, built())).toEqual([]);
  });

  it("accepts a route served as a directory index", () => {
    const files = built();
    files.set("guide/run/index.html", files.get("guide/run.html") ?? "");
    files.delete("guide/run.html");
    expect(checkBuiltSite(SITE, files)).toEqual([]);
  });

  it("names a route without its page", () => {
    const files = built();
    files.delete("guide/run.html");
    expect(checkBuiltSite(SITE, files)).toEqual([
      "✗ site/doc_build: route /guide/run has no page (guide/run.html or guide/run/index.html)",
    ]);
  });

  it("names a page without its canonical link or with another URL", () => {
    const findings = checkBuiltSite(
      SITE,
      built({
        "index.html": page('<h1 id="tool">tool</h1>'),
        "guide/run.html": page('<h2 id="run">Run</h2><h2 id="locks">Locks</h2>', "", {
          route: "/guide/run.html",
        }),
      }),
    );
    expect(findings).toEqual([
      "✗ site/doc_build/index.html: canonical is missing, not https://docs.phax.run/",
      "✗ site/doc_build/guide/run.html: canonical is https://docs.phax.run/guide/run.html, not https://docs.phax.run/guide/run",
    ]);
  });

  it("names a page without its link-preview card or with another one", () => {
    const findings = checkBuiltSite(
      SITE,
      built({
        "guide/run.html": run('<h2 id="run">Run</h2><h2 id="locks">Locks</h2>', {
          preview: '<meta property="og:image" content="/og.png">',
        }),
      }),
    );
    expect(findings).toEqual([
      '✗ site/doc_build/guide/run.html: og:image is "/og.png", not "https://docs.phax.run/og.png"',
      '✗ site/doc_build/guide/run.html: twitter:card is missing, not "summary_large_image"',
    ]);
  });

  it("checks another site's canonical links and card against its own origin and label", () => {
    const files = new Map(
      [...built()].map(([path, content]) => [
        path,
        content.replaceAll("https://docs.phax.run", "https://phax.run"),
      ]),
    );
    expect(checkBuiltSite(SITE, files, "site/www/doc_build", "https://phax.run")).toEqual([]);
    expect(checkBuiltSite(SITE, built(), "site/www/doc_build", "https://phax.run")).toEqual([
      "✗ site/www/doc_build/index.html: canonical is https://docs.phax.run/, not https://phax.run/",
      '✗ site/www/doc_build/index.html: og:image is "https://docs.phax.run/og.png", not "https://phax.run/og.png"',
      "✗ site/www/doc_build/guide/run.html: canonical is https://docs.phax.run/guide/run, not https://phax.run/guide/run",
      '✗ site/www/doc_build/guide/run.html: og:image is "https://docs.phax.run/og.png", not "https://phax.run/og.png"',
    ]);
  });

  it("names a page without the release label", () => {
    const files = built({
      "guide/run.html": run('<h2 id="run">Run</h2><h2 id="locks">Locks</h2>').replace(
        `href="${RELEASE}"`,
        'href="/"',
      ),
    });
    expect(checkBuiltSite(SITE, files)).toEqual([
      `✗ site/doc_build/guide/run.html: does not show v0.17.0 linking to ${RELEASE}`,
    ]);
  });

  it("names a page whose release link shows another version", () => {
    const files = built({
      "index.html": home('<h1 id="tool">tool</h1>').replace(">v0.17.0<", ">v0.16.0<"),
    });
    expect(checkBuiltSite(SITE, files)).toEqual([
      `✗ site/doc_build/index.html: does not show v0.17.0 linking to ${RELEASE}`,
    ]);
  });

  it("names a heading id that did not reach the HTML", () => {
    const files = built({
      "guide/run.html": run('<h2 id="run">Run</h2><h2 id="locking">Locks</h2>'),
    });
    expect(checkBuiltSite(SITE, files)).toEqual([
      "✗ site/doc_build/guide/run.html: heading id #locks of route /guide/run is missing",
    ]);
  });

  it("names a page whose favicon is missing or is not the logo", () => {
    const files = built({
      "index.html": home('<h1 id="tool">tool</h1>', { icon: "" }),
      "guide/run.html": run('<h2 id="run">Run</h2><h2 id="locks">Locks</h2>', {
        icon: '<link rel="icon" href="/favicon.ico">',
      }),
    });
    expect(checkBuiltSite(SITE, files)).toEqual([
      "✗ site/doc_build/index.html: favicon is missing, not /logo.svg",
      "✗ site/doc_build/guide/run.html: favicon is /favicon.ico, not /logo.svg",
    ]);
  });

  it("names a page whose nav does not show the lowercase wordmark", () => {
    const files = built({
      "index.html": home('<h1 id="tool">tool</h1>', {
        title: NAV_TITLE.replace(">phax<", ">Phax<"),
      }),
      "guide/run.html": run('<h2 id="run">Run</h2><h2 id="locks">Locks</h2>', { title: "" }),
    });
    expect(checkBuiltSite(SITE, files)).toEqual([
      '✗ site/doc_build/index.html: nav shows "Phax", not the wordmark "phax"',
      '✗ site/doc_build/guide/run.html: nav shows no wordmark, not the wordmark "phax"',
    ]);
  });

  // Each load sits in a page that is no route (404.html), so only the load is reported.
  it.each([
    ["script src", "404.html", page("", '<script src="https://cdn.example.com/a.js"></script>')],
    [
      "stylesheet",
      "404.html",
      page("", '<link rel="stylesheet" href="https://fonts.example.com/a.css">'),
    ],
    ["preload", "404.html", page("", "<link rel=preload href=https://cdn.example.com/f.woff2>")],
    [
      "modulepreload",
      "404.html",
      page("", '<link rel="modulepreload" href="//cdn.example.com/m.js">'),
    ],
    ["icon", "404.html", page("", '<link rel="shortcut icon" href="https://example.com/i.svg">')],
    ["manifest", "404.html", page("", '<link rel="manifest" href="https://example.com/m.json">')],
    ["img src", "404.html", page('<img src="https://example.com/logo.png">')],
    [
      "img srcset",
      "404.html",
      page('<img src="/a.png" srcset="/a2.png 2x, https://example.com/a3.png 3x">'),
    ],
    [
      "source srcset",
      "404.html",
      page('<picture><source srcset="https://example.com/a.webp"></picture>'),
    ],
    [
      "inline style",
      "404.html",
      page("<style>body{background:url('https://example.com/bg.png')}</style>"),
    ],
    [
      "style attribute",
      "404.html",
      page('<div style="background:url(https://example.com/bg.png)"></div>'),
    ],
    [
      "CSS url()",
      "static/css/styles.css",
      "@font-face{src:url(https://fonts.example.com/f.woff2)}",
    ],
    ["CSS @import", "static/css/styles.css", '@import "https://fonts.example.com/f.css";'],
    ["CSS @import url()", "static/css/styles.css", "@import url(https://fonts.example.com/f.css);"],
    ["JS import()", "static/js/index.js", 'const m=import("https://cdn.example.com/m.js");'],
    ["JS static import", "static/js/index.js", 'import x from"https://cdn.example.com/m.js";'],
  ])("refuses a remote load through %s", (_form, path, content) => {
    const findings = checkBuiltSite(SITE, built({ [path]: content }));
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatch(
      new RegExp(`^✗ site/doc_build/${path.replaceAll(".", "\\.")}: loads .+ from another origin$`),
    );
  });
});

function link(anchor: string | null): SiteLink {
  return {
    source: "README.md",
    line: 12,
    link: anchor === null ? "docs/run.md" : `docs/run.md#${anchor}`,
    route: "/guide/run",
    anchor,
  };
}

describe("checkLinkAnchors", () => {
  it("passes an anchor the target page carries, and a link without one", () => {
    expect(checkLinkAnchors([link("locks"), link(null)], built())).toEqual([]);
  });

  it("names the source, line and link of an anchor the target page lacks", () => {
    expect(checkLinkAnchors([link("resume")], built())).toEqual([
      "✗ README.md:12: docs/run.md#resume — no such anchor on /guide/run",
    ]);
  });
});

function bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

describe("checkServedSchemas", () => {
  const expected = new Map([
    ["/_headers", bytes("/schemas/*\n  Content-Type: application/json\n")],
    [
      "/schemas/index.json",
      bytes('{"releases":["0.17.0"],"paths":["/schemas/registry/0.17.0.json"]}\n'),
    ],
    ["/schemas/registry/0.17.0.json", bytes('{"type":"object"}\n')],
  ]);

  it("passes a build holding every served file byte for byte", () => {
    expect(checkServedSchemas(expected, new Map(expected))).toEqual([]);
  });

  it("fails a missing or altered file", () => {
    const output = new Map(expected);
    output.delete("/_headers");
    output.set("/schemas/registry/0.17.0.json", bytes('{ "type": "object" }\n'));
    expect(checkServedSchemas(expected, output)).toEqual([
      "✗ site/doc_build/_headers: missing",
      "✗ site/doc_build/schemas/registry/0.17.0.json: differs from what the build served",
    ]);
  });

  it("fails a logo that is missing or differs from site/public", () => {
    const logos = new Map([
      ["/logo-light.svg", bytes('<svg stroke="#A87A0A"/>\n')],
      ["/logo.svg", bytes('<svg stroke="#E2B33C"/>\n')],
    ]);
    const output = new Map([...expected, ["/logo.svg", bytes('<svg stroke="#FFD700"/>\n')]]);
    expect(checkServedSchemas(new Map([...expected, ...logos]), output)).toEqual([
      "✗ site/doc_build/logo-light.svg: missing",
      "✗ site/doc_build/logo.svg: differs from what the build served",
    ]);
  });

  it("fails a pre-schema or next file under schemas/", () => {
    const output = new Map([
      ...expected,
      ["/schemas/registry/pre-schema.json", bytes("{}\n")],
      ["/schemas/run-status/next.json", bytes("{}\n")],
    ]);
    expect(checkServedSchemas(expected, output)).toEqual([
      "✗ site/doc_build/schemas/registry/pre-schema.json: names a snapshot that is never served",
      "✗ site/doc_build/schemas/run-status/next.json: names a snapshot that is never served",
    ]);
  });
});

describe("checkLlmsTxt", () => {
  const listing = [
    "",
    "## Guide",
    "",
    "- [Delegating from an agent](https://docs.phax.run/guide/delegating.md): Delegate a change.",
    "- [Running a plan](https://docs.phax.run/guide/run.md)",
  ];

  it("finds nothing in an llms.txt that opens with the agent pitch and lists the agent page", () => {
    expect(checkLlmsTxt(["# phax", "", `> ${AGENT_PITCH}`, ...listing].join("\n"))).toEqual([]);
  });

  it("names llms.txt when it opens with the person pitch", () => {
    expect(checkLlmsTxt(["# phax", "", `> ${PERSON_PITCH}`, ...listing].join("\n"))).toEqual([
      "✗ site/doc_build/llms.txt: does not open with the agent pitch",
    ]);
  });

  it("names llms.txt when it does not list /guide/delegating", () => {
    const text = [
      "# phax",
      "",
      `> ${AGENT_PITCH}`,
      "",
      "## Guide",
      "",
      "- [Running a plan](https://docs.phax.run/guide/run.md)",
    ].join("\n");
    expect(checkLlmsTxt(text)).toEqual([
      "✗ site/doc_build/llms.txt: does not list /guide/delegating",
    ]);
  });

  it("names llms.txt when the build wrote none", () => {
    expect(checkBuiltLlmsTxt(undefined)).toEqual(["✗ site/doc_build/llms.txt: missing"]);
  });
});
