import { boundedOutput, GIT_BOUND_MS } from "../../helpers/boundedSpawn.js";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Paragraph } from "mdast";
import { describe, expect, it } from "vitest";
import { generateSite, summaryLine, type SiteJson } from "../../../site/build/generate.js";
import { parseMarkdown, plainText } from "../../../site/build/markdown.js";
import { INTRO, definePageMap } from "../../../site/build/pageMap.js";
import { WWW_ORIGIN } from "../../../site/build/www.js";
import { AGENT_PITCH, PERSON_PITCH } from "../../../site/build/positioning.js";
import { readSources } from "../../../site/build/sources.js";

const README = [
  "# tool",
  "",
  "Tool runs plans <name> by name.",
  "",
  "## Quickstart",
  "",
  "Install it, then run it.",
  "",
  "```md",
  "## Not a section",
  "```",
  "",
  "## Run",
  "",
  "Runs every phase in order.",
  "",
  "## Locks",
  "",
  "One run per plan holds the lock.",
  "",
  "## Generated reference",
  "",
  "A generated summary nobody should see on the site.",
  "",
].join("\n");

const FILES = new Map([
  ["README.md", README],
  ["docs/security.md", "# Security\n\nSandboxes <!-- todo --> every agent.\n"],
  ["docs/blog/announcing.md", "# Announcing tool 1.0\n\nIt shipped.\n"],
]);

const DESCRIBED = "A page of the made-up tool these tests build, said in one sentence.";

const MAP = definePageMap({
  repository: "https://github.com/example/tool",
  readme: [
    { route: "/", title: "tool", sections: [INTRO, "Quickstart"] },
    {
      route: "/guide/run",
      title: "Running a plan",
      sections: ["Run", "Locks"],
      description: DESCRIBED,
    },
    { omit: ["Generated reference"], why: "generated" },
  ],
  files: [
    { route: "/security", title: "Security", source: "docs/security.md", description: DESCRIBED },
    {
      route: "/blog/announcing-tool-1-0",
      title: "Announcing tool 1.0",
      source: "docs/blog/announcing.md",
      holdUntil: "1.0.0",
      description: DESCRIBED,
    },
  ],
});

/** FILES with the three pages a contents page starts on. */
const CONTENTS_FILES = new Map([
  ...FILES,
  ["docs/install.md", "# Install\n\nGet it.\n"],
  ["docs/concepts.md", "# Concepts\n\nIdeas.\n"],
  ["docs/set-up.md", "# Set up\n\nConfigure it.\n"],
]);

/** A map whose / is the contents and the Quickstart, the docs home's shape. */
const CONTENTS_MAP = definePageMap({
  repository: MAP.repository,
  readme: [
    { route: "/", title: "tool documentation", sections: ["Quickstart"], generated: "contents" },
    MAP.readme[1]!,
    { omit: [INTRO, "Generated reference"], why: "elsewhere" },
  ],
  files: [
    {
      route: "/guide/install",
      title: "Installation",
      source: "docs/install.md",
      description: DESCRIBED,
    },
    {
      route: "/guide/concepts",
      title: "How tool works",
      source: "docs/concepts.md",
      description: DESCRIBED,
    },
    {
      route: "/guide/set-up",
      title: "Project setup",
      source: "docs/set-up.md",
      description: DESCRIBED,
    },
    ...MAP.files,
  ],
});

function generate(version: string) {
  return generateSite({ files: FILES, pageMap: MAP, version });
}

function siteJson(files: ReadonlyMap<string, string>): SiteJson {
  return JSON.parse(files.get("site.json") ?? "{}") as SiteJson;
}

describe("generateSite", () => {
  it("writes one page per mapped route holding exactly its sections", () => {
    const result = generate("0.17.0");
    expect(result.findings).toEqual([]);
    expect([...result.files.keys()]).toEqual([
      "docs/guide/run.md",
      "docs/index.md",
      "docs/security.md",
      "links.json",
      "site.json",
      "theme.css",
    ]);
    expect(result.files.get("docs/index.md")).toBe(
      [
        "---",
        'title: "tool"',
        'description: "Tool runs plans <name> by name."',
        "---",
        "",
        "# tool \\{#tool\\}",
        "",
        "Tool runs plans \\<name\\> by name.",
        "",
        "## Quickstart \\{#quickstart\\}",
        "",
        "Install it, then run it.",
        "",
        "```md",
        "## Not a section",
        "```",
        "",
      ].join("\n"),
    );
    expect(result.files.get("docs/guide/run.md")).toBe(
      [
        "---",
        'title: "Running a plan"',
        `description: ${JSON.stringify(DESCRIBED)}`,
        "---",
        "",
        "## Run \\{#run\\}",
        "",
        "Runs every phase in order.",
        "",
        "## Locks \\{#locks\\}",
        "",
        "One run per plan holds the lock.",
        "",
      ].join("\n"),
    );
    expect(result.files.get("docs/security.md")).toBe(
      `---\ntitle: "Security"\ndescription: ${JSON.stringify(DESCRIBED)}\n---\n\n# Security \\{#security\\}\n\nSandboxes  every agent.\n`,
    );
  });

  it("puts the omitted section on no page", () => {
    for (const [, content] of generate("0.17.0").files) {
      expect(content).not.toContain("Generated reference");
      expect(content).not.toContain("nobody should see");
    }
  });

  it("holds the post until its release", () => {
    const before = generate("0.17.0");
    expect(before.files.has("docs/blog/announcing-tool-1-0.md")).toBe(false);
    expect(before.files.get("site.json")).not.toContain("/blog/");
    const after = generate("1.0.0");
    expect(after.files.get("docs/blog/announcing-tool-1-0.md")).toContain("It shipped.");
    expect(siteJson(after.files).routes).toContain("/blog/announcing-tool-1-0");
  });

  it("records routes, heading ids and the release in site.json", () => {
    const site = siteJson(generate("0.17.0").files);
    expect(site.version).toBe("0.17.0");
    expect(site.releaseUrl).toBe("https://github.com/example/tool/releases/tag/v0.17.0");
    expect(site.routes).toEqual(["/", "/guide/run", "/security"]);
    expect(site.headingIds).toEqual({
      "/": ["tool", "quickstart"],
      "/guide/run": ["run", "locks"],
      "/security": ["security"],
    });
  });

  it("summarises pages, sources and README sections", () => {
    expect(summaryLine(generate("0.17.0").summary)).toBe(
      "site: v0.17.0 — 3 pages from 2 sources (README: 4 sections, 1 omitted, 0 held)",
    );
    expect(summaryLine(generate("1.0.0").summary)).toBe(
      "site: v1.0.0 — 4 pages from 3 sources (README: 4 sections, 1 omitted, 0 held)",
    );
  });

  it("is deterministic: two runs give byte-identical output", () => {
    const first = generate("0.17.0");
    const second = generate("0.17.0");
    expect([...second.files]).toEqual([...first.files]);
  });

  it("writes nothing and names every unmapped section", () => {
    const files = new Map(FILES);
    files.set("README.md", `${README}\n## Contributing\n\nSend patches.\n`);
    const result = generateSite({ files, pageMap: MAP, version: "0.17.0" });
    expect(result.files.size).toBe(0);
    expect(result.findings).toEqual([
      '✗ README.md: section "## Contributing" is not in the page map',
    ]);
  });

  it("fails on raw HTML in a rendered section only", () => {
    const files = new Map(FILES);
    files.set("README.md", README.replace("A generated summary", "<details>A generated summary"));
    expect(generateSite({ files, pageMap: MAP, version: "0.17.0" }).findings).toEqual([]);
    files.set("README.md", README.replace("Runs every phase", "<details>Runs every phase"));
    expect(generateSite({ files, pageMap: MAP, version: "0.17.0" }).findings).toEqual([
      "✗ README.md:15: raw HTML <details> is not supported; write Markdown",
    ]);
  });

  it("opens a contents page on Start, Guides and Reference, then phax.run, before its Quickstart", () => {
    const result = generateSite({
      files: CONTENTS_FILES,
      pageMap: CONTENTS_MAP,
      version: "0.17.0",
    });
    expect(result.findings).toEqual([]);
    expect(result.files.get("docs/index.md")).toBe(
      [
        "---",
        'title: "tool documentation"',
        'description: "Tool runs plans <name> by name."',
        "---",
        "",
        "**Start**",
        "",
        "- [Installation](/guide/install)",
        "- [How tool works](/guide/concepts)",
        "- [Project setup](/guide/set-up)",
        "- [Quickstart ↓](#quickstart)",
        "",
        "**Guides**",
        "",
        "- [Running a plan](/guide/run)",
        "",
        "**Reference**",
        "",
        "- [Security](/security)",
        "",
        `What phax is, for whom, and how it compares → [phax.run](${WWW_ORIGIN})`,
        "",
        "## Quickstart \\{#quickstart\\}",
        "",
        "Install it, then run it.",
        "",
        "```md",
        "## Not a section",
        "```",
        "",
      ].join("\n"),
    );
    expect(siteJson(result.files).headingIds["/"]).toEqual(["quickstart"]);
  });

  it("leaves release notes and held posts out of the contents", () => {
    const files = new Map(CONTENTS_FILES);
    files.set("docs/releases/0.9.0.md", "# phax 0.9.0\n");
    const page =
      generateSite({ files, pageMap: CONTENTS_MAP, version: "1.0.0" }).files.get("docs/index.md") ??
      "";
    expect(page).not.toContain("/releases/");
    expect(page).not.toContain("/blog/");
  });

  it("refuses contents whose Start route is not rendered, or a page with no #quickstart", () => {
    const map = definePageMap({
      ...CONTENTS_MAP,
      readme: [
        { route: "/", title: "tool documentation", sections: ["Locks"], generated: "contents" },
        { route: "/guide/run", title: "Running a plan", sections: ["Run"], description: DESCRIBED },
        { omit: [INTRO, "Quickstart", "Generated reference"], why: "not here" },
      ],
      files: [
        ...CONTENTS_MAP.files.filter(
          (entry) => !("route" in entry) || entry.route !== "/guide/set-up",
        ),
        { omit: "docs/set-up.md", why: "not here" },
      ],
    });
    expect(
      generateSite({ files: CONTENTS_FILES, pageMap: map, version: "0.17.0" }).findings,
    ).toEqual([
      "✗ page map: / lists the contents, but carries no #quickstart heading",
      "✗ page map: the contents of / start with /guide/set-up, which is not rendered",
    ]);
  });

  it("refuses a page title whose heading id a section already uses", () => {
    const map = definePageMap({
      ...MAP,
      readme: [
        MAP.readme[0]!,
        { route: "/guide/run", title: "Run", sections: ["Run", "Locks"], description: DESCRIBED },
        MAP.readme[2]!,
      ],
    });
    expect(generateSite({ files: FILES, pageMap: map, version: "0.17.0" }).findings).toEqual([
      '✗ page map: /guide/run has title "Run", whose heading id #run a section already uses',
    ]);
  });
});

const NOTES = (version: string): string =>
  `# phax ${version}\n\n## What's new\n\n- A sentence. \`phax x\`\n\n  Now:\n\n  \`\`\`text\n  x\n  \`\`\`\n\n  <details>\n  <summary>Before</summary>\n\n  \`\`\`text\n  y\n  \`\`\`\n\n  </details>\n`;

describe("release notes pages", () => {
  it("renders one page per notes file, newest first, and the page map still checks clean", () => {
    const files = new Map(FILES);
    files.set("docs/releases/0.9.0.md", NOTES("0.9.0"));
    files.set("docs/releases/0.10.0.md", NOTES("0.10.0"));
    const result = generateSite({ files, pageMap: MAP, version: "0.17.0" });
    expect(result.findings).toEqual([]);
    expect(result.files.has("docs/releases/0-9-0.md")).toBe(true);
    expect(result.files.has("docs/releases/0-10-0.md")).toBe(true);
    expect(result.files.get("docs/releases/0-10-0.md")).toContain(":::details Before");
    const nav = siteJson(result.files);
    expect(nav.sidebar["/"]?.find((group) => group.text === "Releases")?.items).toEqual([
      { text: "phax 0.10.0", link: "/releases/0-10-0" },
      { text: "phax 0.9.0", link: "/releases/0-9-0" },
    ]);
  });

  it("names a misnamed notes file", () => {
    const files = new Map(FILES);
    files.set("docs/releases/next.md", "# next\n");
    expect(generateSite({ files, pageMap: MAP, version: "0.17.0" }).findings).toContain(
      "✗ docs/releases/next.md: a release notes file is named X.Y.Z.md",
    );
  });
});

describe("the committed site", () => {
  const ROOT = resolve(import.meta.dirname, "../../..");

  it("keeps the generated directories and both sites' build output out of git", () => {
    const ignored = readFileSync(join(ROOT, ".gitignore"), "utf8").split("\n");
    expect(ignored).toContain("site/generated/");
    expect(ignored).toContain("site/doc_build/");
    expect(ignored).toContain("site/www/doc_build/");
  });

  it("copies no source prose into a committed file", () => {
    const paragraphs = [...readSources(ROOT).values()].flatMap((text) =>
      parseMarkdown(text)
        .children.filter((node): node is Paragraph => node.type === "paragraph")
        .map((node) => plainText(node).replace(/\s+/g, " ").trim())
        .filter((paragraph) => paragraph.length >= 60)
        // The positioning store owns the pitches; the sources carry them word
        // for word and the positioning checks keep the two equal.
        .filter((paragraph) => paragraph !== PERSON_PITCH && paragraph !== AGENT_PITCH),
    );
    expect(paragraphs.length).toBeGreaterThan(0);
    // The files git tracks under site/, so local renders and the ignored
    // generated directories are never read.
    const tracked = boundedOutput("git", ["ls-files", "-z", "--", "site"], {
      cwd: ROOT,
      boundMs: GIT_BOUND_MS,
    })
      .split("\0")
      // A tracked file the working tree deletes holds no prose.
      .filter((name) => name !== "" && existsSync(join(ROOT, name)));
    expect(tracked.length).toBeGreaterThan(0);
    const committed = tracked.map((name) =>
      readFileSync(join(ROOT, name), "utf8").replace(/\s+/g, " "),
    );
    for (const content of committed) {
      for (const paragraph of paragraphs) expect(content).not.toContain(paragraph);
    }
  });
});
