// phax.run, the marketing site, built beside docs.phax.run by `pnpm site:build`
// from its page map (site/www/pages.ts) and the positioning store, with its own
// Rspress config (site/build/www-rspress.config.ts) and the docs' theme. The
// generator renders the page map into site/generated/www/: one Markdown page
// per route (the home as site/theme/MarketingHome.tsx, the reader pages from
// the store's READERS, Work with us, the /compare index, and each comparison
// from its docs source with its links rewritten), site.json (the same shape as
// the docs', read by the checks), theme.css and the public assets the pages
// need from site/public. The checks read the built site: no page may collect
// anything (a form, a resource from another origin, a tracking call), every
// link into docs.phax.run must name a route or file the docs build holds, and
// an anchor its page carries, and each page says what the spec asks of it.
// Pure; readPackageVersion and readBuiltPaths are the only I/O.
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import type { Nodes } from "mdast";
import { themeCss } from "../theme/tokens.js";
import { THEME_CSS, frontmatter, pagePath, type SiteJson } from "./generate.js";
import { repositoryOf, rewriteLinks, type LinkTargets, type RepositoryIndex } from "./links.js";
import { liveRun } from "./liveRun.js";
import {
  applyEdits,
  parseMarkdown,
  plainText,
  transformMarkdown,
  type MarkdownTransform,
} from "./markdown.js";
import { OG_IMAGE_ALT, SITE_ORIGIN } from "./og.js";
import {
  isFilePage,
  isRendered,
  releaseNotePages,
  releaseUrl,
  type HomeVideo,
  type PageMap,
  type SiteNavigation,
} from "./pageMap.js";
import {
  AGENT_PITCH,
  PERSON_PITCH,
  READERS,
  TAGLINE,
  TITLE,
  checkProven,
  checkRejectedNames,
  checkVerifiedAgainst,
  type Proof,
  type PageText,
  type ReaderEntry,
} from "./positioning.js";
import {
  metaContent,
  remoteLoads,
  routeHtmlPaths,
  tagsNamed,
  type BuiltFiles,
} from "./postbuild.js";
import { README, splitReadme } from "./sources.js";

/** phax.run's origin. */
export const WWW_ORIGIN = "https://phax.run";

/** The accessible name of the golden path's section (site/theme/GoldenPath.tsx) on the home. */
const GOLDEN_PATH_LABEL = "The golden path";

/** phax.run's build output, as findings name it. */
export const WWW_OUT_LABEL = "site/www/doc_build";

/** A link the marketing home shows: its text and where it goes. */
export interface WwwHomeLink {
  readonly text: string;
  readonly link: string;
}

/** One reader's overview on the home: its label, its sentence and the reader page it links. */
export interface WwwOverview {
  readonly label: string;
  readonly text: string;
  readonly link: string;
}

/**
 * The marketing home, in order: the page title as its heading, the tagline,
 * the person pitch, the install command and the docs link, the live run and
 * the tour video, the overviews, and the footer row.
 */
export interface WwwHome {
  readonly tagline: string;
  readonly pitch: string;
  /** The command the install box shows and copies. */
  readonly install: string;
  readonly docs: WwwHomeLink;
  /** The tour, by its site/public paths; the build copies both files. */
  readonly video: HomeVideo;
  readonly overviews: ReadonlyArray<WwwOverview>;
  readonly footer: ReadonlyArray<WwwHomeLink>;
}

/** One phax.run page. */
export interface WwwPage {
  readonly route: string;
  /** The page title (the tab, search results, link previews); the home's heading. */
  readonly title: string;
  /** The meta description. */
  readonly description: string;
  /** The page's Markdown, under its frontmatter. */
  readonly body: string;
  /** The home's content; a page with one is rendered as the marketing home. */
  readonly home?: WwwHome;
}

/** A comparison page: rendered on phax.run from its docs source, at its /compare route. */
export interface Comparison {
  readonly route: string;
  readonly title: string;
  /** Repository-relative path of the source, under docs/comparisons/. */
  readonly source: string;
  readonly description: string;
}

/** phax.run's page map: its own pages, the comparisons, and the repository its links point into. */
export interface WwwPageMap {
  readonly repository: string;
  readonly pages: ReadonlyArray<WwwPage>;
  readonly comparisons: ReadonlyArray<Comparison>;
}

/** The site/public files phax.run serves: the logos (the dark-accent one is the favicon), the social card and the tour. */
export const WWW_ASSETS: ReadonlyArray<string> = [
  "/logo-light.svg",
  "/logo.svg",
  "/og.png",
  "/tour.jpg",
  "/tour.mp4",
];

/** The Work with us page: its route, its title and the address it shows. */
export const WORK_WITH_US = {
  route: "/work-with-us",
  title: "Work with us",
  email: "hey@phax.run",
} as const;

/** The /compare index's title. */
const COMPARE_TITLE = "phax compared";

/** What a comparison's links resolve against: the docs sources and the docs page map. */
export interface WwwDocs {
  /** Every docs source, keyed by repository-relative path; README.md and the comparisons included. */
  readonly files: ReadonlyMap<string, string>;
  readonly pageMap: PageMap;
  /** What relative links may name; the sources alone when omitted. */
  readonly repository?: RepositoryIndex;
}

export interface GenerateWwwInput {
  readonly pageMap: WwwPageMap;
  /** The root package.json version the site is built from. */
  readonly version: string;
  /** site/public's files by URL path (`/logo.svg`) → bytes; WWW_ASSETS are copied. */
  readonly assets: ReadonlyMap<string, Uint8Array>;
  readonly docs: WwwDocs;
}

export interface GeneratedWww {
  /** Paths relative to site/generated/www/ → content. Empty when there are findings. */
  readonly files: ReadonlyMap<string, string>;
  /** Files Rspress copies verbatim, by URL path → bytes. Empty when there are findings. */
  readonly publicFiles: ReadonlyMap<string, Uint8Array>;
  readonly findings: ReadonlyArray<string>;
}

const PAGE_MAP_LABEL = "site/www/pages.ts";

// ---------------------------------------------------------------------------
// Pages rendered from the store.

/** A docs route's absolute URL on docs.phax.run. */
function docsUrl(path: string): string {
  return `${SITE_ORIGIN}${path}`;
}

/** How a reader page names a fact's proof: a docs link for a route, the command as code. */
function proofMarkdown(proof: Proof): string {
  return proof.kind === "route"
    ? `[docs.phax.run${proof.route}](${docsUrl(proof.route)})`
    : `\`${proof.command}\``;
}

/**
 * A reader's page: its title as the heading, its opening paragraphs, its
 * items each with its proof, and its links into the docs.
 */
export function readerPage(reader: ReaderEntry): WwwPage {
  const lines = [
    `# ${reader.title}`,
    "",
    ...reader.opening.flatMap((paragraph) => [paragraph, ""]),
    ...reader.items.map((item) => `- ${item.text}: ${proofMarkdown(item.proof)}`),
    ...(reader.links.length === 0
      ? []
      : [
          "",
          "## In the docs",
          "",
          ...reader.links.map(
            (link) => `- ${link.text}: [${link.href.replace(/^https:\/\//, "")}](${link.href})`,
          ),
        ]),
  ];
  return {
    route: reader.route,
    title: reader.title,
    description: reader.description,
    body: `${lines.join("\n")}\n`,
  };
}

/** The Work with us page: two sentences and the address as a mailto link, no form. */
export function workWithUsPage(): WwwPage {
  const { route, title, email } = WORK_WITH_US;
  return {
    route,
    title,
    description:
      "The maintainer of phax helps teams set phax up on their own repository: gates, specs and plans, review.",
    body: [
      `# ${title}`,
      "",
      `The maintainer of phax helps teams set phax up on their own repository: gates, specs and plans, review. Write to [${email}](mailto:${email}).`,
      "",
    ].join("\n"),
  };
}

/** The /compare index: every comparison with its title and description. */
export function compareIndexPage(comparisons: ReadonlyArray<Comparison>): WwwPage {
  return {
    route: "/compare",
    title: COMPARE_TITLE,
    description:
      "phax side by side with the spec tools, coding agents and agent runners around it, and against the agentic engineering practices the literature names.",
    body: [
      `# ${COMPARE_TITLE}`,
      "",
      "Each page sets phax beside one tool or practice, side by side.",
      "",
      ...comparisons.map(
        (comparison) => `- [${comparison.title}](${comparison.route}): ${comparison.description}`,
      ),
      "",
    ].join("\n"),
  };
}

/** The marketing home's frontmatter: the page renders as site/theme/MarketingHome.tsx. */
function homeFrontmatter(page: WwwPage, home: WwwHome): ReadonlyArray<string> {
  const { install, video, ...content } = home;
  return [
    "pageType: home",
    // Rspress titles a home `<site title> - <titleSuffix>`: "phax - Build your software factory with phax".
    `titleSuffix: ${JSON.stringify(page.title.replace(/\.$/, ""))}`,
    `marketingHome: ${JSON.stringify({ title: page.title, ...content })}`,
    `install: ${JSON.stringify(install)}`,
    `video: ${JSON.stringify(video)}`,
    `liveRun: ${JSON.stringify(liveRun())}`,
  ];
}

/**
 * phax.run's nav and social links at `version`: the docs, the release label
 * (the release it was built from) and the repository. The generator writes
 * them into site.json; the Rspress config renders them.
 */
export function wwwNavigation(
  pageMap: Pick<WwwPageMap, "repository">,
  version: string,
): Pick<SiteNavigation, "releaseUrl" | "nav" | "socialLinks"> {
  const release = releaseUrl(pageMap, version);
  return {
    releaseUrl: release,
    nav: [
      { text: "Docs", link: `${SITE_ORIGIN}/` },
      { text: `v${version}`, link: release },
    ],
    socialLinks: [{ icon: "github", mode: "link", content: pageMap.repository }],
  };
}

/** The `version` of the package.json at `path`. */
export function readPackageVersion(path: string): string {
  const manifest: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (
    typeof manifest === "object" &&
    manifest !== null &&
    "version" in manifest &&
    typeof manifest.version === "string"
  ) {
    return manifest.version;
  }
  throw new Error(`${path} has no version`);
}

/**
 * What a comparison's links resolve against: the docs page map with the
 * comparisons in it (whatever the docs map still holds of them), every
 * rendered source's GitHub heading ids, and a route mapping that keeps a
 * comparison's route on phax.run and sends every other route to docs.phax.run.
 */
export function comparisonLinkTargets(
  docs: WwwDocs,
  comparisons: ReadonlyArray<Comparison>,
  version: string,
): LinkTargets {
  const sources = new Set(comparisons.map((comparison) => comparison.source));
  const routes = new Set(comparisons.map((comparison) => comparison.route));
  const pageMap: PageMap = {
    ...docs.pageMap,
    files: [
      ...docs.pageMap.files.filter(
        (entry) => !sources.has(isFilePage(entry) ? entry.source : entry.omit),
      ),
      ...comparisons,
      ...releaseNotePages([...docs.files.keys()]).pages,
    ],
  };
  const readme = docs.files.get(README) ?? "";
  const rendered = pageMap.files.filter(isFilePage).filter((page) => isRendered(page, version));
  return {
    pageMap,
    version,
    repository: docs.repository ?? repositoryOf(docs.files.keys()),
    headings: new Map([
      [README, transformMarkdown(README, readme).headings],
      ...rendered.map(
        (page) =>
          [
            page.source,
            transformMarkdown(page.source, docs.files.get(page.source) ?? "").headings,
          ] as const,
      ),
    ]),
    readmeSections: splitReadme(readme),
    routeUrl: (route) => (routes.has(route) ? route : docsUrl(route)),
  };
}

interface RenderedWww {
  readonly route: string;
  readonly content: string;
  readonly headingIds: ReadonlyArray<string>;
}

/** `transform` with `edits` merged in, in offset order. */
function withEdits(
  transform: MarkdownTransform,
  edits: MarkdownTransform["edits"],
): MarkdownTransform {
  return {
    ...transform,
    edits: [...transform.edits, ...edits].toSorted(
      (left, right) => left.start - right.start || left.end - right.end,
    ),
  };
}

/** phax.run's generated files for `input`, or every finding that prevents them. */
export function generateWww(input: GenerateWwwInput): GeneratedWww {
  const { pageMap, version } = input;
  const findings: Array<string> = [];
  const routes = [
    ...pageMap.pages.map((page) => page.route),
    ...pageMap.comparisons.map((comparison) => comparison.route),
  ];
  for (const [index, route] of routes.entries()) {
    if (!/^\/(?:[a-z0-9-]+(?:\/[a-z0-9-]+)*)?$/.test(route)) {
      findings.push(`✗ ${PAGE_MAP_LABEL}: route "${route}" is not a clean route`);
    }
    if (routes.indexOf(route) !== index) {
      findings.push(`✗ ${PAGE_MAP_LABEL}: route ${route} is listed twice`);
    }
  }
  if (!routes.includes("/")) findings.push(`✗ ${PAGE_MAP_LABEL}: there is no home page (route /)`);

  const rendered: Array<RenderedWww> = [];
  for (const page of pageMap.pages) {
    const transform = transformMarkdown(`${PAGE_MAP_LABEL} ${page.route}`, page.body);
    findings.push(...transform.findings.map((finding) => finding.message));
    // The `marketingHome` key homeFrontmatter writes is what the shared
    // theme's HomeLayout renders MarketingHome from; no other page has it.
    const extra = page.home === undefined ? [] : homeFrontmatter(page, page.home);
    const body = applyEdits(page.body, transform.edits).trim();
    rendered.push({
      route: page.route,
      content: `${frontmatter(page.title, page.description, extra)}${body === "" ? "" : `${body}\n`}`,
      headingIds: transform.headings.map((heading) => heading.id),
    });
  }

  if (pageMap.comparisons.length > 0) {
    const targets = comparisonLinkTargets(input.docs, pageMap.comparisons, version);
    for (const comparison of pageMap.comparisons) {
      const text = input.docs.files.get(comparison.source);
      if (text === undefined) {
        findings.push(
          `✗ ${PAGE_MAP_LABEL}: comparison ${comparison.route} names ${comparison.source}, which does not exist`,
        );
        continue;
      }
      const transform = transformMarkdown(comparison.source, text);
      const links = rewriteLinks(comparison.source, text, targets);
      findings.push(
        ...transform.findings.map((finding) => finding.message),
        ...links.findings.map((finding) => finding.message),
      );
      const body = applyEdits(text, withEdits(transform, links.edits).edits).trimEnd();
      rendered.push({
        route: comparison.route,
        content: `${frontmatter(comparison.title, comparison.description)}${body}\n`,
        headingIds: transform.headings.map((heading) => heading.id),
      });
    }
  }

  const publicFiles = new Map<string, Uint8Array>();
  for (const path of WWW_ASSETS) {
    const bytes = input.assets.get(path);
    if (bytes === undefined) findings.push(`✗ site/public${path}: missing, and phax.run serves it`);
    else publicFiles.set(path, bytes);
  }
  const readme = input.docs.files.get(README) ?? "";
  for (const page of pageMap.pages) {
    if (page.home !== undefined && !readme.includes(page.home.install)) {
      findings.push(
        `✗ ${PAGE_MAP_LABEL}: the home's install command "${page.home.install}" is not in ${README}`,
      );
    }
    const video = page.home?.video;
    for (const path of video === undefined ? [] : [video.src, video.poster]) {
      if (!WWW_ASSETS.includes(path)) {
        findings.push(
          `✗ ${PAGE_MAP_LABEL}: the home's video names ${path}, which phax.run does not serve`,
        );
      }
    }
  }
  if (findings.length > 0) return { files: new Map(), publicFiles: new Map(), findings };

  const output = new Map(rendered.map((page) => [pagePath(page.route), page.content]));
  const headingIds = new Map(rendered.map((page) => [page.route, page.headingIds]));
  const sortedRoutes = routes.toSorted();
  const home = pageMap.pages.find((page) => page.route === "/");
  const site: SiteJson = {
    version,
    ...wwwNavigation(pageMap, version),
    sidebar: {},
    routes: sortedRoutes,
    headingIds: Object.fromEntries(
      sortedRoutes.map((route) => [route, headingIds.get(route) ?? []]),
    ),
    description: home?.description ?? "",
  };
  output.set("site.json", `${JSON.stringify(site, null, 2)}\n`);
  output.set(THEME_CSS, themeCss());
  return {
    files: new Map([...output].toSorted(([left], [right]) => (left < right ? -1 : 1))),
    publicFiles,
    findings: [],
  };
}

// ---------------------------------------------------------------------------
// The text of phax.run's own pages, for the store's checks.

/** Every paragraph, heading and table cell of a Markdown body, as one line of plain text each. */
function markdownParagraphs(markdown: string): ReadonlyArray<string> {
  const paragraphs: Array<string> = [];
  const visit = (node: Nodes): void => {
    if (node.type === "paragraph" || node.type === "heading" || node.type === "tableCell") {
      paragraphs.push(plainText(node).replace(/\s+/g, " ").trim());
      return;
    }
    if ("children" in node) for (const child of node.children) visit(child);
  };
  visit(parseMarkdown(markdown));
  return paragraphs;
}

/**
 * The text of phax.run's own pages (the home, the reader pages, Work with us,
 * the /compare index), paragraph by paragraph, each labelled
 * `phax.run <route>`: the title, the description, the body and the home's
 * texts. The comparisons are not among them: they speak of other tools in
 * those tools' words, and are checked through their name places instead.
 */
export function wwwPageTexts(pageMap: WwwPageMap): ReadonlyArray<PageText> {
  return pageMap.pages.map((page) => ({
    label: `phax.run ${page.route}`,
    paragraphs: [
      page.title,
      page.description,
      ...markdownParagraphs(page.body),
      ...(page.home === undefined
        ? []
        : [
            page.home.tagline,
            page.home.pitch,
            page.home.docs.text,
            page.home.video.label,
            ...page.home.overviews.map((overview) => `${overview.label} ${overview.text}`),
            ...page.home.footer.map((link) => link.text),
          ]),
    ],
  }));
}

/**
 * Every "verified code" without its checks, every "proven" and every rejected
 * name (outside the exact title and person pitch) on phax.run's own pages.
 */
export function checkWwwWords(pageMap: WwwPageMap): ReadonlyArray<string> {
  const pages = wwwPageTexts(pageMap);
  return [
    ...checkVerifiedAgainst(pages),
    ...checkProven(pages),
    ...checkRejectedNames(
      pages.map((page) => ({
        label: page.label,
        reader: "name",
        text: page.paragraphs.join("\n"),
      })),
    ),
  ];
}

// ---------------------------------------------------------------------------
// Checks over the built phax.run.

/** An absolute URL that is not on phax.run's origin, or undefined. */
function otherOrigin(url: string): string | undefined {
  try {
    return new URL(url, WWW_ORIGIN).origin === WWW_ORIGIN ? undefined : url;
  } catch {
    return url;
  }
}

const SCRIPT_BODY = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;
const SEND_BEACON = /\bnavigator\s*\.\s*sendBeacon\s*\([^)]{0,200}\)?/g;
const GTAG = /\bgtag\s*\([^)]{0,200}\)?/g;
const FETCH = /\bfetch\s*\(\s*(["'`])((?:[a-z][a-z0-9+.-]*:)?\/\/[^"'`]*)\1/gi;
const XHR_OPEN =
  /\.open\s*\(\s*["'`][a-z]+["'`]\s*,\s*(["'`])((?:[a-z][a-z0-9+.-]*:)?\/\/[^"'`]*)\1/gi;

/**
 * The one other-origin fetch the stock theme's bundle holds but never makes:
 * Rspress's GitHub star count (SocialLinks/GithubStars.js) fetches
 * `https://api.github.com/repos/${repo}` only for a social link in
 * `github-stars` mode, and pageMap.ts's SocialLink allows `link` mode alone.
 * Matched as the exact template literal, whatever the minifier named `repo`.
 */
const INERT_THEME_FETCH = /^`https:\/\/api\.github\.com\/repos\/\$\{[A-Za-z_$][\w$]*\}`$/;

/** Every analytics or tracking call in a script's source. */
function trackingCalls(script: string): ReadonlyArray<string> {
  const calls = [
    ...[...script.matchAll(SEND_BEACON)].map((match) => match[0]),
    ...[...script.matchAll(GTAG)].map((match) => match[0]),
    ...[...script.matchAll(FETCH)]
      .filter((match) => otherOrigin(match[2] ?? "") !== undefined)
      .map((match) => `${match[1]}${match[2]}${match[1]}`)
      .filter((literal) => !INERT_THEME_FETCH.test(literal))
      .map((literal) => `fetch(${literal})`),
  ];
  if (/\bXMLHttpRequest\b/.test(script)) {
    for (const match of script.matchAll(XHR_OPEN)) {
      if (otherOrigin(match[2] ?? "") !== undefined) {
        calls.push(`XMLHttpRequest to ${match[2] ?? ""}`);
      }
    }
  }
  return calls;
}

/**
 * Every way a built phax.run file collects something, as
 * `✗ site/www/doc_build/<path>: <element>` lines: a `<form>`, a script,
 * stylesheet or other resource loaded from another origin (the docs build's
 * own rule, with the same wording), and an analytics or tracking call
 * (navigator.sendBeacon, gtag, fetch or XMLHttpRequest to another origin) in
 * a JS file or an HTML page's inline script.
 */
export function checkNoCollection(built: BuiltFiles): ReadonlyArray<string> {
  const findings: Array<string> = [];
  for (const [path, content] of built) {
    const at = `✗ ${WWW_OUT_LABEL}/${path}`;
    const html = path.endsWith(".html");
    if (html) {
      for (const form of tagsNamed(content, "form")) findings.push(`${at}: ${form.source}`);
    }
    for (const load of remoteLoads(path, content)) {
      findings.push(`${at}: loads ${load} from another origin`);
    }
    const scripts = html
      ? [...content.matchAll(SCRIPT_BODY)].map((match) => match[1] ?? "")
      : /\.m?js$/.test(path)
        ? [content]
        : [];
    for (const call of scripts.flatMap(trackingCalls)) {
      findings.push(`${at}: tracking call ${call}`);
    }
  }
  return findings;
}

/** A link on a built phax.run page: the page's built path and the link's href. */
export interface WwwLink {
  readonly page: string;
  readonly href: string;
}

function decodeEntities(text: string): string {
  return text
    .replaceAll("&quot;", '"')
    .replaceAll("&#x27;", "'")
    .replaceAll("&#39;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&nbsp;", " ")
    .replaceAll("&amp;", "&");
}

/** Every `<a href>` on the built HTML pages, page by page. */
export function wwwLinks(built: BuiltFiles): ReadonlyArray<WwwLink> {
  const links: Array<WwwLink> = [];
  for (const [path, content] of built) {
    if (!path.endsWith(".html")) continue;
    for (const anchor of tagsNamed(content, "a")) {
      const href = anchor.attributes.get("href");
      if (href !== undefined) links.push({ page: path, href: decodeEntities(href) });
    }
  }
  return links;
}

/** What the docs build holds, as a link into docs.phax.run may name it. */
export interface DocsSite {
  /** The docs routes and their heading ids: the docs site.json. */
  readonly site: Pick<SiteJson, "routes" | "headingIds">;
  /** Every file in site/doc_build, by URL path (`/llms.txt`). */
  readonly files: ReadonlySet<string>;
}

/**
 * Every link from a phax.run page into docs.phax.run that names neither a
 * route the docs site.json lists nor a file site/doc_build holds, or whose
 * anchor is not one of its route's heading ids, as
 * `✗ site/www/doc_build/<page>: <link> — …` lines.
 */
export function checkDocsLinks(
  links: ReadonlyArray<WwwLink>,
  docs: DocsSite,
): ReadonlyArray<string> {
  const findings: Array<string> = [];
  const routes = new Set(docs.site.routes);
  for (const link of links) {
    let url: URL;
    try {
      url = new URL(link.href, WWW_ORIGIN);
    } catch {
      continue;
    }
    if (url.origin !== SITE_ORIGIN) continue;
    const at = `✗ ${WWW_OUT_LABEL}/${link.page}: ${link.href}`;
    const path = decodeURIComponent(url.pathname);
    const route = path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
    const anchor = decodeURIComponent(url.hash.slice(1));
    if (routes.has(route)) {
      if (anchor !== "" && !(docs.site.headingIds[route] ?? []).includes(anchor)) {
        findings.push(`${at} — no such anchor on docs.phax.run ${route}`);
      }
    } else if (!docs.files.has(path)) {
      findings.push(`${at} — docs.phax.run builds no such route or file`);
    }
  }
  return findings;
}

/** Every file under `directory` (site/doc_build), by URL path. */
export function readBuiltPaths(directory: string): ReadonlySet<string> {
  const paths = new Set<string>();
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile()) paths.add(`/${relative(directory, path).split("\\").join("/")}`);
    }
  };
  walk(directory);
  return paths;
}

// ---------------------------------------------------------------------------
// What each built page says.

/** An element's text: tags (and a heading's `#` anchor) dropped, entities decoded, spaces collapsed. */
function elementText(inner: string): string {
  return decodeEntities(
    inner
      .replace(/<a\b[^>]*\bclass=["'][^"']*\bheader-anchor\b[^"']*["'][^>]*>[\s\S]*?<\/a>/g, "")
      .replace(/<[^>]*>/g, ""),
  )
    .replace(/\s+/g, " ")
    .trim();
}

interface Element {
  /** Offset of the start tag in the page. */
  readonly start: number;
  /** Offset one past the end tag. */
  readonly end: number;
  readonly text: string;
}

/** Every `<tag>…</tag>` of `html` (not nested in one of its own kind), in page order. */
function elements(html: string, tag: string): ReadonlyArray<Element> {
  const pattern = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, "gi");
  return [...html.matchAll(pattern)].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
    text: elementText(match[1] ?? ""),
  }));
}

/** The page's `<h1>` and the paragraphs after it, in order; undefined without an h1. */
function headingAndParagraphs(
  html: string,
): { readonly heading: Element; readonly paragraphs: ReadonlyArray<Element> } | undefined {
  const heading = elements(html, "h1")[0];
  if (heading === undefined) return undefined;
  return {
    heading,
    paragraphs: elements(html, "p").filter((paragraph) => paragraph.start >= heading.end),
  };
}

/** A link's href as a phax.run path: same-origin only, its trailing slash and `.html` dropped. */
function wwwPath(href: string): string | undefined {
  let url: URL;
  try {
    url = new URL(href, WWW_ORIGIN);
  } catch {
    return undefined;
  }
  if (url.origin !== WWW_ORIGIN) return undefined;
  const path = url.pathname.replace(/\.html$/, "").replace(/(.)\/$/, "$1");
  return path === "/index" ? "/" : path;
}

/** How many sentences a text holds: each ends on `.`, `!` or `?` before a space or its end. */
function sentenceCount(text: string): number {
  return [...text.matchAll(/[.!?](?=\s|$)/g)].length;
}

/**
 * Every way a built phax.run page differs from what it must say, as
 * `✗ site/www/doc_build/<page>: …` lines: the home's h1 is the title, the
 * first text after it the tagline and the next paragraph the person pitch,
 * it holds the golden path, its overviews link the reader routes in READERS
 * order, each one built, and
 * its og:image:alt is OG_IMAGE_ALT; /delegation opens with the agent pitch and
 * links the docs' agent page and llms.txt; Work with us has its title, at most
 * two sentences and the mailto link; every comparison of the map is built.
 */
export function checkWwwPages(
  pageMap: WwwPageMap,
  site: Pick<SiteJson, "routes">,
  built: BuiltFiles,
): ReadonlyArray<string> {
  const findings: Array<string> = [];
  const page = (route: string): { readonly path: string; readonly html: string } | undefined => {
    for (const path of routeHtmlPaths(route)) {
      const html = built.get(path);
      if (html !== undefined) return { path, html };
    }
    findings.push(
      `✗ ${WWW_OUT_LABEL}: route ${route} has no page (${routeHtmlPaths(route).join(" or ")})`,
    );
    return undefined;
  };
  const routesBuilt = new Set(site.routes);

  const home = page("/");
  if (home !== undefined) {
    const at = `✗ ${WWW_OUT_LABEL}/${home.path}`;
    const opening = headingAndParagraphs(home.html);
    if (opening?.heading.text !== TITLE) {
      findings.push(
        `${at}: the h1 is ${opening === undefined ? "missing" : `"${opening.heading.text}"`}, not the title "${TITLE}"`,
      );
    }
    if (opening !== undefined) {
      const [tagline, pitch] = opening.paragraphs;
      const between =
        tagline === undefined
          ? ""
          : elementText(home.html.slice(opening.heading.end, tagline.start));
      if (tagline?.text !== TAGLINE || between !== "") {
        findings.push(`${at}: the first text after the h1 is not the tagline "${TAGLINE}"`);
      }
      if (pitch?.text !== PERSON_PITCH) {
        findings.push(`${at}: the paragraph after the tagline is not the person pitch`);
      }
    }
    const path = tagsNamed(home.html, "section").some(
      (section) =>
        /\bphax-path\b/.test(section.attributes.get("class") ?? "") &&
        section.attributes.get("aria-label") === GOLDEN_PATH_LABEL,
    );
    if (!path) findings.push(`${at}: the golden path (site/theme/GoldenPath.tsx) is missing`);
    const overviews = tagsNamed(home.html, "a")
      .filter((anchor) => /\bphax-www__overview\b/.test(anchor.attributes.get("class") ?? ""))
      .map((anchor) => wwwPath(decodeEntities(anchor.attributes.get("href") ?? "")) ?? "");
    const readers = READERS.map((reader) => reader.route);
    if (overviews.join(" ") !== readers.join(" ")) {
      findings.push(
        `${at}: the overviews link ${overviews.join(", ") || "nothing"}, not ${readers.join(", ")}`,
      );
    }
    for (const route of overviews.filter((link) => !routesBuilt.has(link))) {
      findings.push(`${at}: an overview links ${route}, which phax.run does not build`);
    }
    const alt = metaContent(home.html, "property", "og:image:alt");
    if (alt !== OG_IMAGE_ALT) {
      findings.push(
        `${at}: og:image:alt is ${alt === undefined ? "missing" : `"${alt}"`}, not "${OG_IMAGE_ALT}"`,
      );
    }
  }

  const delegation = page("/delegation");
  if (delegation !== undefined) {
    const at = `✗ ${WWW_OUT_LABEL}/${delegation.path}`;
    if (headingAndParagraphs(delegation.html)?.paragraphs[0]?.text !== AGENT_PITCH) {
      findings.push(`${at}: the first paragraph is not the agent pitch`);
    }
    const hrefs = new Set(
      wwwLinks(new Map([[delegation.path, delegation.html]])).map((link) => link.href),
    );
    for (const href of [`${SITE_ORIGIN}/guide/delegating`, `${SITE_ORIGIN}/llms.txt`]) {
      if (!hrefs.has(href)) findings.push(`${at}: does not link ${href}`);
    }
  }

  const work = page(WORK_WITH_US.route);
  if (work !== undefined) {
    const at = `✗ ${WWW_OUT_LABEL}/${work.path}`;
    const content = headingAndParagraphs(work.html);
    if (content?.heading.text !== WORK_WITH_US.title) {
      findings.push(`${at}: the h1 is not "${WORK_WITH_US.title}"`);
    }
    // The body: what the page shows after its h1, up to the doc footer.
    const start = content?.heading.end ?? 0;
    const footer = work.html.indexOf("<footer", start);
    const sentences = sentenceCount(
      elementText(work.html.slice(start, footer === -1 ? undefined : footer)),
    );
    if (sentences > 2) findings.push(`${at}: the body says ${sentences} sentences, more than two`);
    const mailto = tagsNamed(work.html, "a").some(
      (anchor) => anchor.attributes.get("href") === `mailto:${WORK_WITH_US.email}`,
    );
    if (!mailto) findings.push(`${at}: no link to mailto:${WORK_WITH_US.email}`);
  }

  for (const comparison of pageMap.comparisons) page(comparison.route);
  return findings;
}
