// The docs site's page map: which route renders which README section or
// docs file, what is deliberately left out, and what is held until a
// release. `site/pages.ts` is the only instance; the generator refuses a map
// that leaves a source unassigned or names one that no longer exists.
import { compareReleases, isRelease } from "../../src/schemas/schemaUrl.js";

/** The README text before its first `##` heading. */
export const INTRO = "(intro)";

export interface ReadmePage {
  readonly route: string;
  readonly title: string;
  /** README `##` section names (heading plain text), in page order. */
  readonly sections: ReadonlyArray<string>;
  /** X.Y.Z: the page is rendered only by builds at or after this release. */
  readonly holdUntil?: string;
  /** A section the generator appends after `sections`: `served-schemas` lists every served schema URL. */
  readonly generated?: "served-schemas";
  /** `/` only: the page is the index of the docs, this opening and every topic with its pages. */
  readonly home?: Home;
  /**
   * What the page is about, for search results, link previews and llms.txt:
   * every page but `/`, whose description is README.md's first paragraph.
   */
  readonly description?: string;
}

/** The home page's opening; the topics of the map follow it. */
export interface Home {
  /** What phax is, for a reader who lands here first. */
  readonly tagline: string;
  /** Where phax is presented: the docs only document it. */
  readonly website: { readonly text: string; readonly url: string };
}

/** Pages a reader looks for together: a group of the sidebar and an entry of the home. */
export interface Topic {
  readonly text: string;
  /** What the topic answers, in one sentence. */
  readonly about: string;
  /** The topic's pages, in reading order. */
  readonly routes: ReadonlyArray<string>;
}

/** A page description's length: long enough to say something, short enough not to be cut in results. */
export const DESCRIPTION_LENGTH = { min: 50, max: 160 } as const;

export interface ReadmeOmission {
  readonly omit: ReadonlyArray<string>;
  readonly why: string;
}

export interface FilePage {
  readonly route: string;
  readonly title?: string;
  /** Repository-relative path of the rendered file. */
  readonly source: string;
  readonly holdUntil?: string;
  /** What the page is about, for search results, link previews and llms.txt. */
  readonly description: string;
}

export interface FileOmission {
  readonly omit: string;
  readonly why: string;
}

export type ReadmeEntry = ReadmePage | ReadmeOmission;
export type FileEntry = FilePage | FileOmission;

export interface PageMap {
  readonly repository: string;
  /** Every page under /guide, /reference and /security, by topic; without it the sidebar groups by first segment. */
  readonly topics?: ReadonlyArray<Topic>;
  readonly readme: ReadonlyArray<ReadmeEntry>;
  readonly files: ReadonlyArray<FileEntry>;
}

export function definePageMap(map: PageMap): PageMap {
  return map;
}

/** Where the release cut writes each release's notes. */
export const RELEASE_NOTES_DIRECTORY = "docs/releases";

/**
 * One page per `docs/releases/<X.Y.Z>.md` among `paths`, at `/releases/<X-Y-Z>`,
 * newest first; any other file in that directory is a finding. The pages come
 * from the files present, so no release edits the page map.
 */
export function releaseNotePages(paths: ReadonlyArray<string>): {
  readonly pages: ReadonlyArray<FilePage>;
  readonly findings: ReadonlyArray<string>;
} {
  const prefix = `${RELEASE_NOTES_DIRECTORY}/`;
  const pages: Array<FilePage & { readonly version: string }> = [];
  const findings: Array<string> = [];
  for (const path of paths.toSorted()) {
    if (!path.startsWith(prefix)) continue;
    const name = path.slice(prefix.length);
    const version = name.endsWith(".md") ? name.slice(0, -".md".length) : "";
    if (!isRelease(version)) {
      findings.push(`✗ ${path}: a release notes file is named X.Y.Z.md`);
      continue;
    }
    pages.push({
      route: `/releases/${version.replaceAll(".", "-")}`,
      title: `phax ${version}`,
      source: path,
      description: `What phax ${version} changes: the specs and plans it delivers, its fixes and its upgrade steps.`,
      version,
    });
  }
  pages.sort((left, right) => compareReleases(right.version, left.version));
  return {
    pages: pages.map(({ version: _version, ...page }) => page),
    findings,
  };
}

export function isReadmePage(entry: ReadmeEntry): entry is ReadmePage {
  return "route" in entry;
}

export function isFilePage(entry: FileEntry): entry is FilePage {
  return "route" in entry;
}

/** True when a build at `version` renders an entry held until `holdUntil`. */
export function isRendered(entry: { readonly holdUntil?: string }, version: string): boolean {
  return entry.holdUntil === undefined || compareReleases(version, entry.holdUntil) >= 0;
}

export function sectionLabel(name: string): string {
  return name === INTRO ? INTRO : `## ${name}`;
}

/** What the map is checked against: README section names and the other source paths. */
export interface SourceInventory {
  readonly readmeSections: ReadonlyArray<string>;
  readonly files: ReadonlyArray<string>;
}

const ROUTE = /^\/(?:[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)*)?$/;
const VERSION_SEGMENT = /^v?\d/;

function countBy(values: ReadonlyArray<string>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return counts;
}

/** Every finding about `map` against `sources`, as `✗ …` lines; empty when the map is sound. */
export function checkPageMap(map: PageMap, sources: SourceInventory): ReadonlyArray<string> {
  const findings: Array<string> = [];

  const mappedSections = map.readme.flatMap((entry) =>
    isReadmePage(entry) ? entry.sections : entry.omit,
  );
  const sectionCounts = countBy(mappedSections);
  for (const name of sources.readmeSections) {
    if (!sectionCounts.has(name)) {
      findings.push(`✗ README.md: section "${sectionLabel(name)}" is not in the page map`);
    }
  }
  const readmeSections = new Set(sources.readmeSections);
  for (const [name, count] of sectionCounts) {
    if (!readmeSections.has(name)) {
      findings.push(
        `✗ page map: names README section "${sectionLabel(name)}", which README.md no longer has`,
      );
    }
    if (count > 1) {
      findings.push(
        `✗ page map: README section "${sectionLabel(name)}" is assigned ${count} times`,
      );
    }
  }

  const mappedFiles = map.files.map((entry) => (isFilePage(entry) ? entry.source : entry.omit));
  const fileCounts = countBy(mappedFiles);
  for (const path of sources.files) {
    if (!fileCounts.has(path)) findings.push(`✗ ${path}: source file is not in the page map`);
  }
  const files = new Set(sources.files);
  for (const [path, count] of fileCounts) {
    if (!files.has(path)) findings.push(`✗ page map: names ${path}, which does not exist`);
    if (count > 1) findings.push(`✗ page map: ${path} is assigned ${count} times`);
  }

  const pages = [...map.readme.filter(isReadmePage), ...map.files.filter(isFilePage)];
  for (const [route, count] of countBy(pages.map((page) => page.route))) {
    if (count > 1) findings.push(`✗ page map: route ${route} is used ${count} times`);
  }
  for (const page of pages) {
    if (!ROUTE.test(page.route)) {
      findings.push(
        `✗ page map: route "${page.route}" is not a lowercase path starting with / and not ending with /`,
      );
    }
    const first = page.route.split("/")[1] ?? "";
    if (VERSION_SEGMENT.test(first)) {
      findings.push(`✗ page map: route ${page.route} starts with a version segment`);
    }
    if (page.route === "/") {
      if (page.description !== undefined) {
        findings.push(
          "✗ page map: / takes README.md's first paragraph as its description, not its own",
        );
      }
    } else if (page.description === undefined) {
      findings.push(`✗ page map: ${page.route} has no description`);
    } else if (
      page.description.length < DESCRIPTION_LENGTH.min ||
      page.description.length > DESCRIPTION_LENGTH.max
    ) {
      findings.push(
        `✗ page map: ${page.route}'s description is ${page.description.length} characters, not ${DESCRIPTION_LENGTH.min} to ${DESCRIPTION_LENGTH.max}`,
      );
    }
    if ("home" in page && page.home !== undefined) {
      if (page.route !== "/") {
        findings.push(`✗ page map: ${page.route} has a home, which only / may have`);
      }
    }
    if (page.holdUntil !== undefined && !isRelease(page.holdUntil)) {
      findings.push(
        `✗ page map: ${page.route} holds until "${page.holdUntil}", which is not X.Y.Z`,
      );
    }
  }
  if (map.topics !== undefined) findings.push(...checkTopics(map.topics, pages));
  return findings;
}

/** The first segments whose pages every topic list must place. */
const TOPIC_SEGMENTS: ReadonlySet<string> = new Set(["guide", "reference", "security"]);

function checkTopics(
  topics: ReadonlyArray<Topic>,
  pages: ReadonlyArray<ReadmePage | FilePage>,
): ReadonlyArray<string> {
  const findings: Array<string> = [];
  const placed = countBy(topics.flatMap((topic) => topic.routes));
  const routes = new Set(pages.map((page) => page.route));
  for (const [route, count] of placed) {
    if (!routes.has(route)) findings.push(`✗ page map: a topic names ${route}, which is no page`);
    if (count > 1) findings.push(`✗ page map: ${route} is in ${count} topics`);
  }
  for (const route of routes) {
    if (TOPIC_SEGMENTS.has(route.split("/")[1] ?? "") && !placed.has(route)) {
      findings.push(`✗ page map: ${route} is in no topic`);
    }
  }
  return findings;
}

export interface NavLink {
  readonly text: string;
  readonly link: string;
  readonly activeMatch?: string;
}

export interface SidebarLink {
  readonly text: string;
  readonly link: string;
}

export interface SidebarGroup {
  readonly text: string;
  readonly items: ReadonlyArray<SidebarLink>;
}

export interface SocialLink {
  readonly icon: "github";
  readonly mode: "link";
  readonly content: string;
}

export interface SiteNavigation {
  readonly releaseUrl: string;
  readonly nav: ReadonlyArray<NavLink>;
  /** Rspress sidebar: one set of groups shared by every route. */
  readonly sidebar: Readonly<Record<string, ReadonlyArray<SidebarGroup>>>;
  readonly socialLinks: ReadonlyArray<SocialLink>;
}

/** Sidebar groups by a route's first segment, in display order; `/` joins the guide. */
const GROUPS: ReadonlyArray<{
  readonly segment: string;
  readonly text: string;
  readonly nav: boolean;
}> = [
  { segment: "guide", text: "Guide", nav: true },
  { segment: "reference", text: "Reference", nav: true },
  { segment: "security", text: "Security", nav: true },
  { segment: "blog", text: "Blog", nav: true },
  { segment: "releases", text: "Releases", nav: true },
  { segment: "contributing", text: "Contributing", nav: false },
];

function groupSegment(route: string): string {
  const first = route.split("/")[1] ?? "";
  return first === "" ? "guide" : first;
}

function titleCase(segment: string): string {
  return segment.charAt(0).toUpperCase() + segment.slice(1).replaceAll("-", " ");
}

export function releaseUrl(map: PageMap, version: string): string {
  return `${map.repository}/releases/tag/v${version}`;
}

function sidebarLink(page: ReadmePage | FilePage): SidebarLink {
  return {
    text: page.title ?? titleCase(page.route.split("/").at(-1) ?? ""),
    link: page.route,
  };
}

/** A topic with the links of its pages a build renders. */
export interface TopicGroup extends SidebarGroup {
  readonly about: string;
}

/** The map's topics at `version`, in order; a topic whose pages are all held is left out. */
export function topicGroups(map: PageMap, version: string): ReadonlyArray<TopicGroup> {
  const pages = new Map(
    [...map.readme.filter(isReadmePage), ...map.files.filter(isFilePage)]
      .filter((page) => isRendered(page, version))
      .map((page) => [page.route, page] as const),
  );
  return (map.topics ?? [])
    .map((topic) => ({
      text: topic.text,
      about: topic.about,
      items: topic.routes.flatMap((route) => {
        const page = pages.get(route);
        return page === undefined ? [] : [sidebarLink(page)];
      }),
    }))
    .filter((topic) => topic.items.length > 0);
}

/** The nav, sidebar and social links of a build at `version`; held entries appear nowhere. */
export function siteNavigation(map: PageMap, version: string): SiteNavigation {
  const pages = [...map.readme.filter(isReadmePage), ...map.files.filter(isFilePage)].filter(
    (page) => isRendered(page, version),
  );
  const segments = [
    ...GROUPS.map((group) => group.segment),
    ...[...new Set(pages.map((page) => groupSegment(page.route)))]
      .filter((segment) => !GROUPS.some((group) => group.segment === segment))
      .toSorted(),
  ];

  const nav: Array<NavLink> = [];
  const topics = topicGroups(map, version);
  const topicRoutes = topics.flatMap((topic) => topic.items.map((item) => item.link));
  const inTopics = new Set(topicRoutes);
  const groups: Array<SidebarGroup> = topics.map(({ text, items }) => ({ text, items }));
  for (const segment of segments) {
    const members = pages.filter((page) => groupSegment(page.route) === segment);
    const first = members[0];
    if (first === undefined) continue;
    const known = GROUPS.find((group) => group.segment === segment);
    const text = known?.text ?? titleCase(segment);
    // With topics, the home is the index of the pages and is in no group.
    const loose = members.filter(
      (page) => !inTopics.has(page.route) && (topics.length === 0 || page.route !== "/"),
    );
    if (loose.length > 0) groups.push({ text, items: loose.map(sidebarLink) });
    if (known?.nav !== true) continue;
    // The menu opens the page the sidebar lists first.
    const link =
      topicRoutes.find((route) => groupSegment(route) === segment) ??
      members.find((page) => page.route !== "/")?.route ??
      first.route;
    nav.push(
      link === `/${segment}` ? { text, link } : { text, link, activeMatch: `^/${segment}/` },
    );
  }

  const website = map.readme.filter(isReadmePage).find((page) => page.home !== undefined)?.home
    ?.website.url;
  if (website !== undefined) nav.push({ text: new URL(website).host, link: website });
  const release = releaseUrl(map, version);
  nav.push({ text: `v${version}`, link: release });
  return {
    releaseUrl: release,
    nav,
    sidebar: { "/": groups },
    socialLinks: [{ icon: "github", mode: "link", content: map.repository }],
  };
}
