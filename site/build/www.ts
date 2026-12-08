// phax.run, the marketing site, built beside docs.phax.run by `pnpm site:build`
// from its page map (site/www/pages.ts) and the positioning store, with its own
// Rspress config (site/build/www-rspress.config.ts) and the docs' theme. The
// generator renders the page map into site/generated/www/: one Markdown page
// per route, site.json (the same shape as the docs', read by the checks),
// theme.css and the public assets the pages need from
// site/public. The checks read the built site: no page may collect anything
// (a form, a resource from another origin, a tracking call), and every link
// into docs.phax.run must name a route or file the docs build holds, and an
// anchor its page carries. Pure; readPackageVersion and readBuiltPaths are
// the only I/O.
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { themeCss } from "../theme/tokens.js";
import { THEME_CSS, frontmatter, pagePath, type SiteJson } from "./generate.js";
import { applyEdits, transformMarkdown } from "./markdown.js";
import { SITE_ORIGIN } from "./og.js";
import { releaseUrl, type SiteNavigation } from "./pageMap.js";
import { remoteLoads, tagsNamed, type BuiltFiles } from "./postbuild.js";

/** phax.run's origin. */
export const WWW_ORIGIN = "https://phax.run";

/** phax.run's build output, as findings name it. */
export const WWW_OUT_LABEL = "site/www/doc_build";

/**
 * The frontmatter value that marks a phax.run page for the shared theme
 * (`phaxSite: www`): site/theme/index.tsx gives such a home Rspress's own hero
 * and layout instead of the docs home's live run and golden path.
 */
export const WWW_SITE_MARK = "www";

/** A home's hero: its heading, the line under it and the tagline under that. */
export interface WwwHero {
  readonly name: string;
  readonly text: string;
  readonly tagline: string;
}

/** One phax.run page. */
export interface WwwPage {
  readonly route: string;
  /** The page title (the tab, search results, link previews). */
  readonly title: string;
  /** The meta description. */
  readonly description: string;
  /** The page's Markdown, under its frontmatter. */
  readonly body: string;
  /** A home page's hero; a page with one is rendered as a home. */
  readonly hero?: WwwHero;
}

/** phax.run's page map: every page it renders, and the repository its release label links into. */
export interface WwwPageMap {
  readonly repository: string;
  readonly pages: ReadonlyArray<WwwPage>;
}

/** The site/public files phax.run serves: the logos (the dark-accent one is the favicon) and the social card. */
export const WWW_ASSETS: ReadonlyArray<string> = ["/logo-light.svg", "/logo.svg", "/og.png"];

export interface GenerateWwwInput {
  readonly pageMap: WwwPageMap;
  /** The root package.json version the site is built from. */
  readonly version: string;
  /** site/public's files by URL path (`/logo.svg`) → bytes; WWW_ASSETS are copied. */
  readonly assets: ReadonlyMap<string, Uint8Array>;
}

export interface GeneratedWww {
  /** Paths relative to site/generated/www/ → content. Empty when there are findings. */
  readonly files: ReadonlyMap<string, string>;
  /** Files Rspress copies verbatim, by URL path → bytes. Empty when there are findings. */
  readonly publicFiles: ReadonlyMap<string, Uint8Array>;
  readonly findings: ReadonlyArray<string>;
}

const PAGE_MAP_LABEL = "site/www/pages.ts";

/**
 * A home's frontmatter. Rspress titles a home `<site title> - <titleSuffix>`,
 * so the page title goes in as the suffix: "phax - Build your software
 * factory with phax".
 */
function homeFrontmatter(page: WwwPage, hero: WwwHero): ReadonlyArray<string> {
  return [
    "pageType: home",
    `titleSuffix: ${JSON.stringify(page.title.replace(/\.$/, ""))}`,
    `hero: ${JSON.stringify(hero)}`,
  ];
}

/**
 * phax.run's nav and social links at `version`: the docs, the release label
 * (the release it was built from) and the repository. The generator writes
 * them into site.json; the Rspress config renders them.
 */
export function wwwNavigation(
  pageMap: WwwPageMap,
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

/** phax.run's generated files for `input`, or every finding that prevents them. */
export function generateWww(input: GenerateWwwInput): GeneratedWww {
  const { pageMap, version } = input;
  const findings: Array<string> = [];
  const routes = pageMap.pages.map((page) => page.route);
  for (const [index, route] of routes.entries()) {
    if (!/^\/(?:[a-z0-9-]+(?:\/[a-z0-9-]+)*)?$/.test(route)) {
      findings.push(`✗ ${PAGE_MAP_LABEL}: route "${route}" is not a clean route`);
    }
    if (routes.indexOf(route) !== index) {
      findings.push(`✗ ${PAGE_MAP_LABEL}: route ${route} is listed twice`);
    }
  }
  if (!routes.includes("/")) findings.push(`✗ ${PAGE_MAP_LABEL}: there is no home page (route /)`);

  const output = new Map<string, string>();
  const headingIds: Record<string, ReadonlyArray<string>> = {};
  for (const page of pageMap.pages) {
    const transform = transformMarkdown(`${PAGE_MAP_LABEL} ${page.route}`, page.body);
    findings.push(...transform.findings.map((finding) => finding.message));
    const extra = [
      `phaxSite: ${WWW_SITE_MARK}`,
      ...(page.hero === undefined ? [] : homeFrontmatter(page, page.hero)),
    ];
    const body = applyEdits(page.body, transform.edits).trim();
    output.set(
      pagePath(page.route),
      `${frontmatter(page.title, page.description, extra)}${body === "" ? "" : `${body}\n`}`,
    );
    headingIds[page.route] = transform.headings.map((heading) => heading.id);
  }

  const publicFiles = new Map<string, Uint8Array>();
  for (const path of WWW_ASSETS) {
    const bytes = input.assets.get(path);
    if (bytes === undefined) findings.push(`✗ site/public${path}: missing, and phax.run serves it`);
    else publicFiles.set(path, bytes);
  }
  if (findings.length > 0) return { files: new Map(), publicFiles: new Map(), findings };

  const sortedRoutes = routes.toSorted();
  const home = pageMap.pages.find((page) => page.route === "/");
  const site: SiteJson = {
    version,
    ...wwwNavigation(pageMap, version),
    sidebar: {},
    routes: sortedRoutes,
    headingIds: Object.fromEntries(sortedRoutes.map((route) => [route, headingIds[route] ?? []])),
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
