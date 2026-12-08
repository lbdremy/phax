// The sites' one entry: `pnpm site:build|site:dev|site:preview`.
//   build    generate site/generated/ (docs.phax.run) and site/generated/www/
//            (phax.run), build them with Rspress into site/doc_build and
//            site/www/doc_build, then run both sites' post-build checks
//   dev      generate the docs, then serve them with Rspress's dev server
//   preview  serve the built site/doc_build
// Every finding is printed as a `✗ …` line and fails the build. Runs offline.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import pageMap from "../pages.js";
import wwwPageMap from "../www/pages.js";
import {
  generateSite,
  linksLine,
  readPublicAssets,
  schemasLine,
  summaryLine,
  writeGeneratedSite,
  type SiteJson,
} from "./generate.js";
import type { RepositoryIndex, SiteLink } from "./links.js";
import { isFilePage, releaseNotePages } from "./pageMap.js";
import { REDIRECTS_PATH, checkRedirects, redirectsFile } from "./redirects.js";
import {
  checkBuiltLlmsTxt,
  checkBuiltSite,
  checkLinkAnchors,
  checkServedSchemas,
  readBuiltPublic,
  readBuiltSite,
} from "./postbuild.js";
import { readSchemaSources } from "./schemas.js";
import { listSources, readSources } from "./sources.js";
import {
  WWW_ORIGIN,
  WWW_OUT_LABEL,
  checkDocsLinks,
  checkNoCollection,
  checkWwwPages,
  checkWwwWords,
  generateWww,
  readBuiltPaths,
  wwwLinks,
} from "./www.js";

const SITE_DIR = resolve(import.meta.dirname, "..");
const REPO_ROOT = resolve(SITE_DIR, "..");
const GENERATED_DIR = resolve(SITE_DIR, "generated");
const OUT_DIR = resolve(SITE_DIR, "doc_build");
const CONFIG_FILE = resolve(SITE_DIR, "rspress.config.ts");
const LLMS_TXT = resolve(OUT_DIR, "llms.txt");
const WWW_GENERATED_DIR = resolve(GENERATED_DIR, "www");
const WWW_OUT_DIR = resolve(SITE_DIR, "www/doc_build");
const WWW_CONFIG_FILE = resolve(SITE_DIR, "build/www-rspress.config.ts");

const MODES = ["build", "dev", "preview"] as const;
type Mode = (typeof MODES)[number];

function fail(findings: ReadonlyArray<string>): never {
  for (const finding of findings) process.stderr.write(`${finding}\n`);
  process.exit(1);
}

function rootVersion(): string {
  const manifest = JSON.parse(readFileSync(resolve(REPO_ROOT, "package.json"), "utf8")) as {
    readonly version?: unknown;
  };
  if (typeof manifest.version !== "string") throw new Error("package.json has no version");
  return manifest.version;
}

/**
 * The repository on disk. Names are matched case-exactly, as on GitHub, even
 * on a case-insensitive filesystem.
 */
function diskRepository(root: string): RepositoryIndex {
  const listings = new Map<string, ReadonlyMap<string, "file" | "directory">>();
  const listing = (directory: string): ReadonlyMap<string, "file" | "directory"> => {
    const cached = listings.get(directory);
    if (cached !== undefined) return cached;
    const entries = new Map<string, "file" | "directory">();
    try {
      for (const entry of readdirSync(resolve(root, directory), { withFileTypes: true })) {
        if (entry.isFile()) entries.set(entry.name, "file");
        else if (entry.isDirectory()) entries.set(entry.name, "directory");
      }
    } catch {
      // Not a directory: it lists nothing.
    }
    listings.set(directory, entries);
    return entries;
  };
  return {
    kind: (path) => {
      if (path === "") return "directory";
      const segments = path.split("/");
      let kind: "file" | "directory" | undefined = "directory";
      for (let index = 0; index < segments.length; index++) {
        if (kind !== "directory") return undefined;
        kind = listing(segments.slice(0, index).join("/")).get(segments[index] ?? "");
      }
      return kind;
    },
  };
}

/**
 * The YYYY-MM-DD each page source last changed in git, for the sitemap's
 * lastmod. A source git does not know yet (uncommitted, or no git) has none.
 */
function lastModified(): ReadonlyMap<string, string> {
  const sources = [
    "README.md",
    ...pageMap.files.filter(isFilePage).map((page) => page.source),
    ...releaseNotePages(listSources(REPO_ROOT)).pages.map((page) => page.source),
  ];
  const dates = new Map<string, string>();
  for (const source of sources) {
    const result = spawnSync("git", ["log", "-1", "--format=%cs", "--", source], {
      cwd: REPO_ROOT,
      encoding: "utf8",
    });
    const date = result.status === 0 ? result.stdout.trim() : "";
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) dates.set(source, date);
  }
  return dates;
}

/** Generates site/generated/ and returns the files Rspress must copy verbatim. */
function generate(): ReadonlyMap<string, Uint8Array> {
  const result = generateSite({
    files: readSources(REPO_ROOT),
    pageMap,
    version: rootVersion(),
    repository: diskRepository(REPO_ROOT),
    schemas: readSchemaSources(REPO_ROOT),
    // The old /compare routes' 301s to phax.run go in beside site/public's files.
    assets: new Map([
      ...readPublicAssets(resolve(SITE_DIR, "public")),
      [REDIRECTS_PATH, new TextEncoder().encode(redirectsFile(wwwPageMap.comparisons))],
    ]),
    lastModified: lastModified(),
  });
  if (result.findings.length > 0) {
    fail(
      result.summary.links.broken > 0
        ? [...result.findings, linksLine(result.summary)]
        : result.findings,
    );
  }
  writeGeneratedSite(GENERATED_DIR, result.files, result.publicFiles);
  const lines = [
    summaryLine(result.summary),
    linksLine(result.summary),
    schemasLine(result.summary),
  ];
  for (const line of lines) if (line !== undefined) process.stdout.write(`${line}\n`);
  return result.publicFiles;
}

/**
 * Generates phax.run into site/generated/www/, after the docs (whose writer
 * replaces site/generated/), and returns the files Rspress must copy verbatim.
 */
function generateWwwSite(): ReadonlyMap<string, Uint8Array> {
  const result = generateWww({
    pageMap: wwwPageMap,
    version: rootVersion(),
    assets: readPublicAssets(resolve(SITE_DIR, "public")),
    docs: { files: readSources(REPO_ROOT), pageMap, repository: diskRepository(REPO_ROOT) },
  });
  const findings = [...result.findings, ...checkWwwWords(wwwPageMap)];
  if (findings.length > 0) fail(findings);
  writeGeneratedSite(WWW_GENERATED_DIR, result.files, result.publicFiles);
  process.stdout.write(
    `site: phax.run — ${wwwPageMap.pages.length} pages and ${wwwPageMap.comparisons.length} comparisons\n`,
  );
  return result.publicFiles;
}

/**
 * Runs the installed Rspress CLI in a plain Node process. @rspress/core
 * exports build/dev/serve, but under tsx's loader its SSG step imports the
 * server bundle without a default export and fails, so the CLI is spawned.
 */
function rspress(command: "build" | "dev" | "preview", config = CONFIG_FILE): void {
  const require = createRequire(import.meta.url);
  const bin = resolve(dirname(require.resolve("@rspress/core/package.json")), "bin/rspress.js");
  const result = spawnSync(process.execPath, [bin, command, "--config", config], {
    cwd: REPO_ROOT,
    stdio: "inherit",
  });
  if (result.status !== 0)
    fail([`✗ rspress ${command} exited with ${result.status ?? result.signal}`]);
}

/** A site.json the generators wrote in this build. */
function readSiteJson(directory: string): SiteJson {
  return JSON.parse(readFileSync(resolve(directory, "site.json"), "utf8")) as SiteJson;
}

/** Every finding about the built phax.run, its links into the built docs included. */
function checkWww(
  docsSite: SiteJson,
  publicFiles: ReadonlyMap<string, Uint8Array>,
): ReadonlyArray<string> {
  const site = readSiteJson(WWW_GENERATED_DIR);
  const built = readBuiltSite(WWW_OUT_DIR);
  const redirects = resolve(OUT_DIR, REDIRECTS_PATH.slice(1));
  const findings = [
    ...checkRedirects(
      existsSync(redirects) ? readFileSync(redirects, "utf8").split("\n") : [],
      site.routes,
    ),
    ...checkBuiltSite(site, built, WWW_OUT_LABEL, WWW_ORIGIN),
    ...checkNoCollection(built),
    ...checkWwwPages(wwwPageMap, site, built),
    ...checkDocsLinks(wwwLinks(built), { site: docsSite, files: readBuiltPaths(OUT_DIR) }),
    ...checkServedSchemas(
      publicFiles,
      readBuiltPublic(WWW_OUT_DIR, publicFiles.keys()),
      WWW_OUT_LABEL,
    ),
  ];
  // A remote load is a finding of both the build check and the collection check: said once.
  return [...new Set(findings)];
}

function run(mode: Mode): void {
  if (mode === "preview") return rspress("preview");
  const publicFiles = generate();
  if (mode === "dev") return rspress("dev");
  const wwwPublicFiles = generateWwwSite();
  rspress("build");
  rspress("build", WWW_CONFIG_FILE);
  const site = readSiteJson(GENERATED_DIR);
  const links = JSON.parse(
    readFileSync(resolve(GENERATED_DIR, "links.json"), "utf8"),
  ) as ReadonlyArray<SiteLink>;
  const built = readBuiltSite(OUT_DIR);
  const findings = [
    ...checkBuiltSite(site, built),
    ...checkLinkAnchors(links, built),
    ...checkServedSchemas(publicFiles, readBuiltPublic(OUT_DIR, publicFiles.keys())),
    ...checkBuiltLlmsTxt(existsSync(LLMS_TXT) ? readFileSync(LLMS_TXT, "utf8") : undefined),
    ...checkWww(site, wwwPublicFiles),
  ];
  if (findings.length > 0) fail(findings);
  process.stdout.write(`site: built site/doc_build and ${WWW_OUT_LABEL}\n`);
}

const mode = process.argv[2];
if (!MODES.includes(mode as Mode)) {
  process.stderr.write(`usage: tsx site/build/site.ts <${MODES.join("|")}>\n`);
  process.exit(2);
}
run(mode as Mode);
