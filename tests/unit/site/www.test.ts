import { statSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import docsPageMap from "../../../site/pages.js";
import type { RepositoryIndex } from "../../../site/build/links.js";
import { definePageMap, INTRO } from "../../../site/build/pageMap.js";
import {
  AGENT_PITCH,
  PERSON_PITCH,
  READERS,
  TAGLINE,
  TITLE,
} from "../../../site/build/positioning.js";
import { readSources } from "../../../site/build/sources.js";
import {
  WORK_WITH_US,
  WWW_ASSETS,
  WWW_ORIGIN,
  checkDocsLinks,
  checkNoCollection,
  checkWwwPages,
  checkWwwWords,
  compareIndexPage,
  generateWww,
  readerPage,
  workWithUsPage,
  wwwLinks,
  wwwPageTexts,
  type DocsSite,
  type WwwDocs,
  type WwwPageMap,
} from "../../../site/build/www.js";
import wwwPageMap, { COMPARISONS } from "../../../site/www/pages.js";

const ROOT = resolve(import.meta.dirname, "../../..");

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

const ASSETS = new Map([
  ["/logo-light.svg", bytes("<svg/>\n")],
  ["/logo.svg", bytes("<svg/>\n")],
  ["/og.png", bytes("png")],
  ["/tour.jpg", bytes("jpg")],
  ["/tour.mp4", bytes("mp4")],
]);

function siteJson(files: ReadonlyMap<string, string>): unknown {
  return JSON.parse(files.get("site.json") ?? "{}");
}

/** Docs with nothing in them: what a map without comparisons resolves against. */
const NO_DOCS: WwwDocs = {
  files: new Map(),
  pageMap: definePageMap({ repository: "https://github.com/acme/widgets", readme: [], files: [] }),
};

/** The repository on disk, as the site build sees it. */
const DISK: RepositoryIndex = {
  kind: (path) => {
    try {
      const stats = statSync(resolve(ROOT, path));
      return stats.isDirectory() ? "directory" : stats.isFile() ? "file" : undefined;
    } catch {
      return undefined;
    }
  },
};

const REAL_DOCS: WwwDocs = { files: readSources(ROOT), pageMap: docsPageMap, repository: DISK };

describe("generateWww", () => {
  const result = generateWww({
    pageMap: wwwPageMap,
    version: "0.17.0",
    assets: ASSETS,
    docs: REAL_DOCS,
  });

  it("builds every phax.run route: the home, the reader pages, Work with us, /compare and each comparison", () => {
    expect(result.findings).toEqual([]);
    const routes = [
      "/",
      "/tech-leads",
      "/developers",
      "/delegation",
      "/work-with-us",
      "/compare",
      ...COMPARISONS.map((comparison) => comparison.route),
    ];
    expect(siteJson(result.files)).toMatchObject({ routes: routes.toSorted() });
    expect(COMPARISONS).toHaveLength(13);
    for (const route of routes) {
      expect(result.files.has(route === "/" ? "docs/index.md" : `docs${route}.md`), route).toBe(
        true,
      );
    }
    expect([...result.publicFiles.keys()]).toEqual([...WWW_ASSETS]);
  });

  it("renders the home as the marketing home: title, tagline, pitch, start, tour, overviews in reader order, footer", () => {
    const home = result.files.get("docs/index.md") ?? "";
    const lines = home.split("\n");
    expect(lines.slice(0, 5)).toEqual([
      "---",
      `title: ${JSON.stringify(TITLE)}`,
      `description: ${JSON.stringify(PERSON_PITCH)}`,
      "pageType: home",
      'titleSuffix: "Build your software factory with phax"',
    ]);
    const content: unknown = JSON.parse(
      (lines.find((line) => line.startsWith("marketingHome: ")) ?? "").slice(
        "marketingHome: ".length,
      ),
    );
    expect(content).toEqual({
      title: TITLE,
      tagline: TAGLINE,
      pitch: PERSON_PITCH,
      docs: { text: "Read the docs", link: "https://docs.phax.run/" },
      overviews: READERS.map((reader) => ({
        label: reader.label,
        text: reader.overview,
        link: reader.route,
      })),
      footer: [
        { text: "Compare", link: "/compare" },
        { text: "Work with us", link: "/work-with-us" },
        { text: "Docs", link: "https://docs.phax.run/" },
        { text: "GitHub", link: "https://github.com/lbdremy/phax" },
      ],
    });
    expect(lines).toContain('install: "npm install -g @lbdremy/phax"');
    expect(lines).toContain(
      'video: {"label":"Watch the 26-second tour","src":"/tour.mp4","poster":"/tour.jpg"}',
    );
    expect(lines.some((line) => line.startsWith("liveRun: [{"))).toBe(true);
  });

  it("renders a comparison at its /compare route with the docs' title and description", () => {
    const page = result.files.get("docs/compare/spec-kit-vs-phax.md") ?? "";
    expect(page).toContain('title: "Spec Kit vs. phax"\n');
    expect(page).not.toContain("marketingHome");
    expect(page).toContain("](https://docs.phax.run/guide/findings)");
    expect(page).not.toContain("](../findings.md)");
  });

  const ACME: WwwPageMap = {
    repository: "https://github.com/acme/widgets",
    pages: [
      {
        route: "/",
        title: "Acme Widgets.",
        description: "Acme Widgets make widgets.",
        body: "",
        home: {
          tagline: "Widgets.",
          pitch: "Acme Widgets make widgets.",
          install: "npm install -g acme-widgets",
          docs: { text: "Read the docs", link: "https://docs.phax.run/" },
          video: { label: "Watch", src: "/tour.mp4", poster: "/tour.jpg" },
          overviews: [],
          footer: [],
        },
      },
      {
        route: "/tech-leads",
        title: "For tech leads",
        description: "Acme Widgets for tech leads.",
        body: "## Why widgets\n\nBecause {braces} stay text.\n\n## How\n\nBy hand.\n",
      },
    ],
    comparisons: [],
  };

  /** Docs whose README carries ACME's install command. */
  const ACME_DOCS: WwwDocs = {
    ...NO_DOCS,
    files: new Map([["README.md", "# Acme Widgets\n\n```sh\nnpm install -g acme-widgets\n```\n"]]),
  };

  it("lists every route with its heading ids, and renders a page's Markdown", () => {
    const acme = generateWww({ pageMap: ACME, version: "1.2.3", assets: ASSETS, docs: ACME_DOCS });
    expect(acme.findings).toEqual([]);
    expect(siteJson(acme.files)).toMatchObject({
      routes: ["/", "/tech-leads"],
      headingIds: { "/": [], "/tech-leads": ["why-widgets", "how"] },
      releaseUrl: "https://github.com/acme/widgets/releases/tag/v1.2.3",
    });
    const markdown = acme.files.get("docs/tech-leads.md") ?? "";
    expect(markdown).toContain('title: "For tech leads"\n');
    expect(markdown).not.toContain("marketingHome");
    expect(markdown).not.toContain("pageType");
    expect(markdown).toContain("Because \\{braces\\} stay text.");
  });

  it("names a home whose install command README.md does not carry", () => {
    const docs: WwwDocs = {
      ...NO_DOCS,
      files: new Map([
        ["README.md", "# Acme Widgets\n\n```sh\nnpm install -g acme-gadgets\n```\n"],
      ]),
    };
    const acme = generateWww({ pageMap: ACME, version: "1.2.3", assets: ASSETS, docs });
    expect(acme.files.size).toBe(0);
    expect(acme.findings).toEqual([
      '✗ site/www/pages.ts: the home\'s install command "npm install -g acme-widgets" is not in README.md',
    ]);
  });

  it("names a missing asset, a duplicate or unclean route, and a map without a home", () => {
    const leads = ACME.pages[1];
    if (leads === undefined) throw new Error("fixture");
    const broken = generateWww({
      pageMap: { ...ACME, pages: [leads, leads, { ...leads, route: "/Tech_Leads/" }] },
      version: "1.2.3",
      assets: new Map([...ASSETS].filter(([path]) => path !== "/og.png")),
      docs: NO_DOCS,
    });
    expect(broken.files.size).toBe(0);
    expect(broken.findings).toEqual([
      "✗ site/www/pages.ts: route /tech-leads is listed twice",
      '✗ site/www/pages.ts: route "/Tech_Leads/" is not a clean route',
      "✗ site/www/pages.ts: there is no home page (route /)",
      "✗ site/public/og.png: missing, and phax.run serves it",
    ]);
  });
});

describe("a comparison's links", () => {
  const COMPARISON = [
    "# X vs. acme",
    "",
    "See [Review findings](../findings.md), their [fates](../findings.md#fates),",
    "[Y vs. acme](./y-vs-acme.md#the-loop), [an idea](../ideas/z.md),",
    "[the run guide](../../README.md#run-a-plan) and [a section](#the-loop).",
    "",
    "## The loop",
    "",
  ].join("\n");
  const docs: WwwDocs = {
    files: new Map([
      ["README.md", "# acme\n\nIntro.\n\n## Run a plan\n\nRun it.\n"],
      ["docs/findings.md", "# Review findings\n\n## Fates\n\nFive.\n"],
      ["docs/ideas/z.md", "# Z\n"],
      ["docs/comparisons/x-vs-acme.md", COMPARISON],
      ["docs/comparisons/y-vs-acme.md", "# Y vs. acme\n\n## The loop\n"],
    ]),
    pageMap: definePageMap({
      repository: "https://github.com/acme/widgets",
      readme: [
        { route: "/", title: "acme", sections: [INTRO] },
        { route: "/guide/run", title: "Running", sections: ["Run a plan"], description: "Run." },
      ],
      files: [
        { route: "/guide/findings", source: "docs/findings.md", description: "Findings." },
        { omit: "docs/ideas/z.md", why: "fixture" },
      ],
    }),
  };
  const map: WwwPageMap = {
    repository: "https://github.com/acme/widgets",
    pages: [{ route: "/", title: "Acme.", description: "Acme.", body: "" }],
    comparisons: [
      {
        route: "/compare/x-vs-acme",
        title: "X vs. acme",
        source: "docs/comparisons/x-vs-acme.md",
        description: "X vs. acme, side by side.",
      },
      {
        route: "/compare/y-vs-acme",
        title: "Y vs. acme",
        source: "docs/comparisons/y-vs-acme.md",
        description: "Y vs. acme, side by side.",
      },
    ],
  };

  it("go to docs.phax.run for a docs page, stay on /compare for a comparison, and to GitHub for an unrendered file", () => {
    const result = generateWww({ pageMap: map, version: "1.2.3", assets: ASSETS, docs });
    expect(result.findings).toEqual([]);
    const page = result.files.get("docs/compare/x-vs-acme.md") ?? "";
    expect(page).toContain(
      [
        "See [Review findings](https://docs.phax.run/guide/findings), their [fates](https://docs.phax.run/guide/findings#fates),",
        "[Y vs. acme](/compare/y-vs-acme#the-loop), [an idea](https://github.com/acme/widgets/blob/v1.2.3/docs/ideas/z.md),",
        "[the run guide](https://docs.phax.run/guide/run#run-a-plan) and [a section](#the-loop).",
      ].join("\n"),
    );
    expect(siteJson(result.files)).toMatchObject({
      headingIds: { "/compare/x-vs-acme": ["x-vs-acme", "the-loop"] },
    });
  });

  it("names a broken link and a missing source", () => {
    const result = generateWww({
      pageMap: {
        ...map,
        comparisons: [
          ...map.comparisons,
          {
            route: "/compare/gone",
            title: "Gone",
            source: "docs/comparisons/gone.md",
            description: "Gone.",
          },
        ],
      },
      version: "1.2.3",
      assets: ASSETS,
      docs: {
        ...docs,
        files: new Map([
          ...docs.files,
          ["docs/comparisons/x-vs-acme.md", "# X\n\n[fates](../findings.md#no-such)\n"],
        ]),
      },
    });
    expect(result.findings).toEqual([
      "✗ docs/comparisons/x-vs-acme.md:3: ../findings.md#no-such — no such anchor on /guide/findings",
      "✗ site/www/pages.ts: comparison /compare/gone names docs/comparisons/gone.md, which does not exist",
    ]);
  });
});

describe("the pages rendered from the store", () => {
  it("gives each reader a page: its title, its opening, each item with its proof, its links", () => {
    expect(READERS.map((reader) => readerPage(reader).route)).toEqual([
      "/tech-leads",
      "/developers",
      "/delegation",
    ]);
    const [leads, , delegation] = READERS.map(readerPage);
    if (leads === undefined || delegation === undefined) throw new Error("READERS");
    expect(leads.body).toContain("- A cost ledger per run: `phax cost`\n");
    expect(leads.body).toContain(
      "- The memory stays in your repository, in open, versioned formats: [docs.phax.run/reference/formats](https://docs.phax.run/reference/formats)\n",
    );
    expect(delegation.body.split("\n").slice(0, 3)).toEqual([
      "# Verified delegation",
      "",
      AGENT_PITCH,
    ]);
    expect(delegation.body).toContain("](https://docs.phax.run/guide/delegating)");
    expect(delegation.body).toContain("](https://docs.phax.run/llms.txt)");
  });

  it("names approvals and the memory in open, versioned formats for technical leads, and a checked pull request and findings with a fate for developers", () => {
    const [leads, developers] = READERS.map((reader) => readerPage(reader).body);
    expect(leads).toMatch(/approval/i);
    expect(leads).toContain("open, versioned formats");
    expect(developers).toMatch(/pull request whose every step was checked/i);
    expect(developers).toContain("Every finding has a fate");
  });

  it("gives Work with us its title, two sentences and the mailto link, no form", () => {
    const page = workWithUsPage();
    expect(page.route).toBe(WORK_WITH_US.route);
    expect(page.title).toBe("Work with us");
    expect(page.body).toBe(
      "# Work with us\n\nThe maintainer of phax helps teams set phax up on their own repository: gates, specs and plans, review. Write to [hey@phax.run](mailto:hey@phax.run).\n",
    );
  });

  it("lists every comparison on /compare with its title and description", () => {
    const page = compareIndexPage(COMPARISONS);
    expect(page.route).toBe("/compare");
    for (const comparison of COMPARISONS) {
      expect(page.body).toContain(
        `- [${comparison.title}](${comparison.route}): ${comparison.description}\n`,
      );
    }
  });
});

describe("checkWwwWords", () => {
  it("finds nothing on phax.run's own pages", () => {
    expect(wwwPageTexts(wwwPageMap).map((page) => page.label)).toEqual([
      "phax.run /",
      "phax.run /tech-leads",
      "phax.run /developers",
      "phax.run /delegation",
      "phax.run /work-with-us",
      "phax.run /compare",
    ]);
    expect(checkWwwWords(wwwPageMap)).toEqual([]);
  });

  it("names the page that says proven, verified code without its checks, or a rejected name", () => {
    const page = {
      route: "/developers",
      title: "For developers",
      description: "phax for developers.",
      body: "# For developers\n\nphax ships verified code.\n\nA proven harness.\n",
    };
    expect(checkWwwWords({ ...wwwPageMap, pages: [page] })).toEqual([
      '✗ phax.run /developers: says "verified code" without naming your project\'s own checks or your gates: "phax ships verified code."',
      '✗ phax.run /developers: says "proven"',
      '✗ phax.run /developers: names phax "harness"',
    ]);
    expect(
      checkWwwWords({
        ...wwwPageMap,
        pages: [{ ...page, body: "# For developers\n\nBuild your software factory.\n" }],
      }),
    ).toEqual(['✗ phax.run /developers: names phax "software factory"']);
  });
});

/** A built page: an h1 then paragraphs, as Rspress renders a doc page. */
function docPage(h1: string, body: string): string {
  return (
    `<html><head><meta property="og:image:alt" content="phax — the golden path, just facts"></head><body>` +
    `<div class="rp-doc"><h1 id="x"><a href="#x" class="rp-header-anchor rp-link">#</a>${h1}<!-- --> </h1>${body}</div>` +
    `<footer class="rp-doc-footer"><p>Elsewhere. Twice. Thrice.</p></footer></body></html>`
  );
}

function homePage(
  overrides: { title?: string; tagline?: string; links?: string[]; goldenPath?: boolean } = {},
): string {
  const links = overrides.links ?? READERS.map((reader) => reader.route);
  return docPage(
    overrides.title ?? TITLE,
    `<p class="phax-www__tagline">${overrides.tagline ?? TAGLINE}</p><p>${PERSON_PITCH.replaceAll("'", "&#x27;")}</p>` +
      (overrides.goldenPath === false
        ? ""
        : '<section class="phax-path" aria-label="The golden path"><svg></svg></section>') +
      links.map((link) => `<a class="phax-www__overview" href="${link}">o</a>`).join("") +
      '<a href="/compare">Compare</a>',
  );
}

function builtWww(overrides: Record<string, string> = {}): Map<string, string> {
  return new Map(
    Object.entries({
      "index.html": homePage(),
      "delegation.html": docPage(
        "Verified delegation",
        `<p>${AGENT_PITCH}</p><a href="https://docs.phax.run/guide/delegating">d</a><a href="https://docs.phax.run/llms.txt">l</a>`,
      ),
      "work-with-us.html": docPage(
        "Work with us",
        '<p>The maintainer helps. Write to <a href="mailto:hey@phax.run">hey@phax.run</a>.</p>',
      ),
      ...Object.fromEntries(
        COMPARISONS.map((comparison) => [`${comparison.route.slice(1)}.html`, ""]),
      ),
      ...overrides,
    }),
  );
}

const WWW_SITE = { routes: ["/", "/tech-leads", "/developers", "/delegation"] };

describe("checkWwwPages", () => {
  it("passes a build that says what each page must", () => {
    expect(checkWwwPages(wwwPageMap, WWW_SITE, builtWww())).toEqual([]);
  });

  it("names the home whose h1, tagline, overviews or alt text differ", () => {
    const home = homePage({
      title: "Build your factory with phax.",
      tagline: "Just facts.",
      links: ["/developers", "/tech-leads"],
    }).replace("phax — the golden path, just facts", "phax");
    expect(checkWwwPages(wwwPageMap, WWW_SITE, builtWww({ "index.html": home }))).toEqual([
      `✗ site/www/doc_build/index.html: the h1 is "Build your factory with phax.", not the title "${TITLE}"`,
      `✗ site/www/doc_build/index.html: the first text after the h1 is not the tagline "${TAGLINE}"`,
      "✗ site/www/doc_build/index.html: the overviews link /developers, /tech-leads, not /tech-leads, /developers, /delegation",
      '✗ site/www/doc_build/index.html: og:image:alt is "phax", not "phax — the golden path, just facts"',
    ]);
  });

  it("names a home without the golden path", () => {
    const home = homePage({ goldenPath: false });
    expect(checkWwwPages(wwwPageMap, WWW_SITE, builtWww({ "index.html": home }))).toEqual([
      "✗ site/www/doc_build/index.html: the golden path (site/theme/GoldenPath.tsx) is missing",
    ]);
  });

  it("names an overview that links a route phax.run does not build", () => {
    expect(
      checkWwwPages(wwwPageMap, { routes: ["/", "/tech-leads", "/developers"] }, builtWww()),
    ).toEqual([
      "✗ site/www/doc_build/index.html: an overview links /delegation, which phax.run does not build",
    ]);
  });

  it("names /delegation without the agent pitch first or a docs link", () => {
    const page = docPage("Verified delegation", `<p>Something else.</p><p>${AGENT_PITCH}</p>`);
    expect(checkWwwPages(wwwPageMap, WWW_SITE, builtWww({ "delegation.html": page }))).toEqual([
      "✗ site/www/doc_build/delegation.html: the first paragraph is not the agent pitch",
      "✗ site/www/doc_build/delegation.html: does not link https://docs.phax.run/guide/delegating",
      "✗ site/www/doc_build/delegation.html: does not link https://docs.phax.run/llms.txt",
    ]);
  });

  it("names Work with us with three sentences, another title or no mailto link", () => {
    const page = docPage(
      "Work for us",
      '<p>One. Two. Three, at <a href="https://example.test/form">a form</a>.</p>',
    );
    expect(checkWwwPages(wwwPageMap, WWW_SITE, builtWww({ "work-with-us.html": page }))).toEqual([
      '✗ site/www/doc_build/work-with-us.html: the h1 is not "Work with us"',
      "✗ site/www/doc_build/work-with-us.html: the body says 3 sentences, more than two",
      "✗ site/www/doc_build/work-with-us.html: no link to mailto:hey@phax.run",
    ]);
  });

  it("names every comparison phax.run did not build", () => {
    const files = builtWww();
    files.delete("compare/kiro-vs-phax.html");
    expect(checkWwwPages(wwwPageMap, WWW_SITE, files)).toEqual([
      "✗ site/www/doc_build: route /compare/kiro-vs-phax has no page (compare/kiro-vs-phax.html or compare/kiro-vs-phax/index.html)",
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

function linking(...hrefs: ReadonlyArray<string>): string {
  return `<html><body>${hrefs.map((href) => `<a href="${href}">link</a>`).join("")}</body></html>`;
}

describe("checkDocsLinks", () => {
  it("passes links to docs routes, their anchors and the files the docs build holds", () => {
    const links = wwwLinks(
      built({
        "index.html": linking(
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
      built({ "delegation.html": linking("https://docs.phax.run/guide/findings-old") }),
    );
    expect(checkDocsLinks(links, DOCS)).toEqual([
      "✗ site/www/doc_build/delegation.html: https://docs.phax.run/guide/findings-old — docs.phax.run builds no such route or file",
    ]);
  });

  it("names the page and a link to an anchor the docs route lacks", () => {
    const links = wwwLinks(
      built({ "index.html": linking("https://docs.phax.run/guide/run#resume&amp;more") }),
    );
    expect(checkDocsLinks(links, DOCS)).toEqual([
      "✗ site/www/doc_build/index.html: https://docs.phax.run/guide/run#resume&more — no such anchor on docs.phax.run /guide/run",
    ]);
  });
});
