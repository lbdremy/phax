// The one store of phax's positioning: its two names (the title and the
// person pitch for people, verified delegation for delegators), the agent
// pitch and its detail, the tagline, the home page's four moments, phax.run's
// readers (each one's overview and page), every claim those make with the
// docs route or phax command that proves it, the names phax is never given
// (with the exact texts allowed to say "software factory"), and the rules on
// "verified code" and "proven". `site/pages.ts`, `site/www/pages.ts` and
// `site/build/llms.ts` read from it; every other place (README.md's opening,
// both package.json descriptions, the docs site description, the CLI's summary
// with its usage spec, CLI reference and help fixture, context7.json, the
// phax-cli skill, the agent page and the comparison pages) is compared with it
// word for word by the checks below. The module is pure: callers read the
// files and hand their text to the readers and the checks.
import type { Nodes } from "mdast";
import { isBadgeParagraph, parseMarkdown, plainText } from "./markdown.js";
import type { HomeFeature, PageMap } from "./pageMap.js";

/** The title: phax.run's home heading. */
export const TITLE = "Build your software factory with phax.";

/** The line right under the title on phax.run's home. */
export const TAGLINE = "The golden path, just facts.";

/** The pitch to a person: README.md, both package.json files, the home tagline, the site description. */
export const PERSON_PITCH =
  "phax is the backbone of your software factory: it drives your AI coding agents (Claude Code, OpenAI Codex, Mistral Vibe) phase by phase through your project's own checks. You approve the plan, it ships verified code, and you keep the whole memory. Every phase passed your gates, every file is accounted for, every finding has a fate: facts, not claims.";

/** The one-sentence pitch to an agent: `phax --help`, the usage spec, the phax-cli skill, llms.txt, the agent page. */
export const AGENT_PITCH =
  "phax is verified delegation for AI coding agents: delegate a change to a coding agent and get results you can verify.";

/** The only texts allowed to say "software factory": each exact occurrence is set aside before the rejected names are matched. */
export const FACTORY_EXCEPTIONS: ReadonlyArray<string> = [TITLE, PERSON_PITCH];

/** The list directly under the agent pitch on the agent page and in the phax-cli skill; never in `phax --help` or llms.txt. */
export const AGENT_DETAIL: ReadonlyArray<string> = [
  "Each phase runs in an isolated Git worktree.",
  "Its gate commands must exit 0 before the next phase starts.",
  "The files it touched are reconciled with the plan.",
  "Run state outlives your context: phax resume picks up where the run stopped.",
  "Every command answers JSON with a schema.",
];

/** The home page's four moments, in order: author, run, review, keep. */
export const HOME_FEATURES: ReadonlyArray<HomeFeature> = [
  {
    key: "author",
    title: "Author",
    details:
      "Specs and plans with a status and an approval, drafted headless from a brief, open questions decided with <code>phax artifact decide</code>, plans linted, estimated and checked for overlap.",
    link: "/guide/specs-and-plans",
  },
  {
    key: "run",
    title: "Run",
    details:
      "Each phase in its own worktree with the agent you pick; nothing moves until your gates pass; every file planned vs. done.",
    link: "/guide/run",
  },
  {
    key: "review",
    title: "Review",
    details:
      "A compliance verdict against the plan, a headless code review whose findings each get a fate, and a pull request that explains itself.",
    link: "/guide/review-and-land",
  },
  {
    key: "keep",
    title: "Keep",
    details: "Each phase's record on <code>phax/records/v1</code> and a cost ledger per run.",
    link: "/guide/records",
  },
];

/** What proves a claim: a route every build of the site renders, or a command of phax's tree (`phax …`). */
export type Proof =
  | { readonly kind: "route"; readonly route: string }
  | { readonly kind: "command"; readonly command: string };

/** What a claim backs: a pitch, the agent detail, or one home feature by its key. */
export type ClaimOf =
  | "person pitch"
  | "agent pitch"
  | "agent detail"
  | `home feature ${string}`
  | `overview ${string}`
  | `reader ${string}`;

export interface Claim {
  readonly of: ClaimOf;
  /** Words the backed text says, matched case-insensitively. */
  readonly text: string;
  readonly proof: Proof;
}

const route = (path: string): Proof => ({ kind: "route", route: path });
const command = (path: `phax ${string}`): Proof => ({ kind: "command", command: path });

/** One fact a reader's text states, with what proves it. */
export interface Fact {
  /** Words the text says, matched case-insensitively. */
  readonly text: string;
  readonly proof: Proof;
}

/** A link a reader's page ends on, into the docs. */
export interface ReaderLink {
  readonly text: string;
  readonly href: string;
}

/** One reader of phax.run: the overview on the home, and the page it links. */
export interface ReaderEntry {
  readonly key: "tech-leads" | "developers" | "delegation";
  readonly route: string;
  /** The overview's label on the home. */
  readonly label: string;
  /** The overview's one sentence on the home. */
  readonly overview: string;
  /** What the overview says, each with its proof. */
  readonly overviewFacts: ReadonlyArray<Fact>;
  /** The page's title and heading. */
  readonly title: string;
  /** The page's meta description. */
  readonly description: string;
  /** The page's paragraphs under its heading, before its items. */
  readonly opening: ReadonlyArray<string>;
  /** What the opening says, each with its proof. */
  readonly openingFacts: ReadonlyArray<Fact>;
  /** The page's list: each item names its proof beside it. */
  readonly items: ReadonlyArray<Fact>;
  /** Links into the docs under the list; none when empty. */
  readonly links: ReadonlyArray<ReaderLink>;
}

/** phax.run's readers, in the home's order: technical leads, developers, delegators. */
export const READERS: ReadonlyArray<ReaderEntry> = [
  {
    key: "tech-leads",
    route: "/tech-leads",
    label: "For technical leads",
    overview: "Approve every spec and plan, and keep the factory's memory in your repository.",
    overviewFacts: [
      { text: "Approve every spec and plan", proof: command("phax artifact approve") },
      { text: "keep the factory's memory in your repository", proof: route("/guide/records") },
    ],
    title: "Approve the plan, keep the memory",
    description:
      "phax for technical leads: approve every spec and plan, and keep each run's memory in your repository, in open, versioned formats.",
    opening: [
      "Your team's agents write the code; you approve what they build, and the record of what they did stays with your code.",
    ],
    openingFacts: [
      { text: "you approve what they build", proof: command("phax artifact approve") },
      { text: "the record of what they did stays with your code", proof: route("/guide/records") },
    ],
    items: [
      {
        text: "Specs and plans with a status and an approval",
        proof: command("phax artifact approve"),
      },
      {
        text: "The memory stays in your repository, in open, versioned formats",
        proof: route("/reference/formats"),
      },
      { text: "Each phase's record on phax/records/v1", proof: route("/guide/records") },
      { text: "A cost ledger per run", proof: command("phax cost") },
    ],
    links: [],
  },
  {
    key: "developers",
    route: "/developers",
    label: "For developers",
    overview: "A pull request every step of which passed your gates.",
    overviewFacts: [
      { text: "A pull request", proof: command("phax publish-pr") },
      { text: "every step of which passed your gates", proof: route("/guide/run") },
    ],
    title: "A pull request whose every step was checked",
    description:
      "phax for developers: a pull request whose every phase passed your gates, every file planned vs. done, and every review finding with a fate.",
    opening: [
      "Your agent's change reaches you as a pull request: each phase ran your project's own checks before the next one started, and its files were matched with the plan.",
    ],
    openingFacts: [
      { text: "reaches you as a pull request", proof: command("phax publish-pr") },
      {
        text: "each phase ran your project's own checks before the next one started",
        proof: route("/guide/run"),
      },
      { text: "its files were matched with the plan", proof: route("/guide/concepts") },
    ],
    items: [
      { text: "Nothing moves until your gates pass", proof: route("/guide/run") },
      { text: "Every file planned vs. done", proof: route("/guide/concepts") },
      { text: "Every finding has a fate", proof: command("phax finding list") },
      { text: "A pull request that explains itself", proof: command("phax publish-pr") },
    ],
    links: [],
  },
  {
    key: "delegation",
    route: "/delegation",
    label: "For delegators",
    overview: "Hand a change to a coding agent and get results you can verify.",
    overviewFacts: [{ text: "get results you can verify", proof: route("/guide/delegating") }],
    title: "Verified delegation",
    description:
      "phax for delegators: verified delegation for AI coding agents. Delegate a change to a coding agent and get results you can verify.",
    opening: [AGENT_PITCH],
    openingFacts: [{ text: "results you can verify", proof: route("/guide/delegating") }],
    items: [
      { text: "Every command answers JSON with a schema", proof: route("/reference/json-output") },
      { text: "A stopped run picks up where it stopped", proof: command("phax resume") },
    ],
    links: [
      { text: "How to delegate", href: "https://docs.phax.run/guide/delegating" },
      { text: "For agents", href: "https://docs.phax.run/llms.txt" },
    ],
  },
];

/** Every claim a reader's overview and page make: one per fact, in READERS order. */
function readerClaims(readers: ReadonlyArray<ReaderEntry>): ReadonlyArray<Claim> {
  return readers.flatMap((reader) => [
    ...reader.overviewFacts.map((fact): Claim => ({
      of: `overview ${reader.key}`,
      text: fact.text,
      proof: fact.proof,
    })),
    ...[...reader.openingFacts, ...reader.items].map((fact): Claim => ({
      of: `reader ${reader.key}`,
      text: fact.text,
      proof: fact.proof,
    })),
  ]);
}

export const CLAIMS: ReadonlyArray<Claim> = [
  {
    of: "person pitch",
    text: "drives your AI coding agents (Claude Code, OpenAI Codex, Mistral Vibe)",
    proof: route("/guide/providers-and-security"),
  },
  {
    of: "person pitch",
    text: "phase by phase through your project's own checks",
    proof: route("/guide/run"),
  },
  { of: "person pitch", text: "You approve the plan", proof: command("phax artifact approve") },
  { of: "person pitch", text: "you keep the whole memory", proof: route("/guide/records") },
  { of: "person pitch", text: "Every phase passed your gates", proof: route("/guide/run") },
  { of: "person pitch", text: "every file is accounted for", proof: route("/guide/concepts") },
  { of: "person pitch", text: "every finding has a fate", proof: route("/guide/findings") },
  { of: "agent pitch", text: "results you can verify", proof: route("/guide/delegating") },
  { of: "agent detail", text: AGENT_DETAIL[0] ?? "", proof: command("phax run") },
  { of: "agent detail", text: AGENT_DETAIL[1] ?? "", proof: route("/guide/set-up") },
  { of: "agent detail", text: AGENT_DETAIL[2] ?? "", proof: command("phax review-handoff") },
  { of: "agent detail", text: AGENT_DETAIL[3] ?? "", proof: command("phax resume") },
  { of: "agent detail", text: AGENT_DETAIL[4] ?? "", proof: route("/reference/json-output") },
  {
    of: "home feature author",
    text: "Specs and plans with a status and an approval",
    proof: route("/guide/specs-and-plans"),
  },
  {
    of: "home feature author",
    text: "open questions decided with phax artifact decide",
    proof: command("phax artifact decide"),
  },
  { of: "home feature author", text: "plans linted", proof: command("phax plans lint") },
  { of: "home feature author", text: "estimated", proof: command("phax plans estimate") },
  { of: "home feature author", text: "checked for overlap", proof: command("phax plans overlap") },
  { of: "home feature run", text: "Each phase in its own worktree", proof: command("phax run") },
  {
    of: "home feature run",
    text: "nothing moves until your gates pass",
    proof: route("/guide/run"),
  },
  { of: "home feature run", text: "every file planned vs. done", proof: route("/guide/concepts") },
  {
    of: "home feature review",
    text: "A compliance verdict against the plan",
    proof: command("phax review-compliance"),
  },
  {
    of: "home feature review",
    text: "a headless code review whose findings each get a fate",
    proof: route("/guide/findings"),
  },
  {
    of: "home feature review",
    text: "a pull request that explains itself",
    proof: command("phax publish-pr"),
  },
  {
    of: "home feature keep",
    text: "Each phase's record on phax/records/v1",
    proof: route("/guide/records"),
  },
  { of: "home feature keep", text: "a cost ledger per run", proof: command("phax cost") },
  ...readerClaims(READERS),
];

/** Names phax is never given, matched as whole words in any letter case, plural included. */
export const REJECTED_NAMES: ReadonlyArray<string> = [
  "harness",
  "orchestrator",
  "orchestration engine",
  "control plane",
  "software factory",
];

/**
 * Who a place speaks to: a person, an agent, no one in particular (it carries
 * the name but no pitch), or anyone reading the title (phax.run's home heading).
 */
export type Reader = "person" | "agent" | "name" | "title";

/** What one place says about phax. `label` is what a finding names: a file path or a surface. */
export interface Place {
  readonly label: string;
  readonly reader: Reader;
  readonly text: string;
}

/** The text of one page or place, paragraph by paragraph. `label` is what a finding names. */
export interface PageText {
  readonly label: string;
  readonly paragraphs: ReadonlyArray<string>;
}

// ---------------------------------------------------------------------------
// Readers: a source text in, what the place says out.

function normalise(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * README.md's opening, the site's description too: its first paragraph that is
 * not badges and whose plain text is not the title (the bold title line
 * README.md may open on).
 */
export function readmeOpening(readme: string): string {
  for (const node of parseMarkdown(readme).children) {
    if (node.type !== "paragraph" || isBadgeParagraph(node)) continue;
    const text = normalise(plainText(node));
    if (text !== TITLE) return text;
  }
  return "";
}

/** A JSON file's `description` field (package.json, context7.json); empty when there is none. */
export function packageDescription(jsonText: string): string {
  const parsed: unknown = JSON.parse(jsonText);
  if (typeof parsed !== "object" || parsed === null || !("description" in parsed)) return "";
  return typeof parsed.description === "string" ? normalise(parsed.description) : "";
}

const KDL_ESCAPES: Readonly<Record<string, string>> = {
  n: "\n",
  r: "\r",
  t: "\t",
  b: "\b",
  f: "\f",
  s: " ",
  '"': '"',
  "\\": "\\",
  "/": "/",
};

/** The string of a usage spec's top-level `about "…"` line, unescaped; empty when there is none. */
export function usageAbout(kdlText: string): string {
  for (const line of kdlText.split("\n")) {
    const match = /^about\s+"((?:[^"\\]|\\.)*)"/.exec(line);
    if (match === null) continue;
    return normalise(
      (match[1] ?? "").replace(
        /\\(.)/g,
        (_all, escaped: string) => KDL_ESCAPES[escaped] ?? escaped,
      ),
    );
  }
  return "";
}

export interface SectionOpening {
  /** The first paragraph under the heading, as one line of plain text. */
  readonly paragraph: string;
  /** The items of the list directly after that paragraph; empty when the next node is not a list. */
  readonly list: ReadonlyArray<string>;
}

/**
 * The opening of a Markdown section: the first paragraph under the heading
 * whose plain text is `heading` (the `#` title included) and the list right
 * after it. A missing heading or paragraph reads as empty.
 */
export function sectionOpening(markdown: string, heading: string): SectionOpening {
  const nodes: ReadonlyArray<Nodes> = parseMarkdown(markdown).children;
  const start = nodes.findIndex(
    (node) => node.type === "heading" && normalise(plainText(node)) === heading,
  );
  const empty: SectionOpening = { paragraph: "", list: [] };
  const opener = nodes[start];
  if (opener?.type !== "heading") return empty;
  for (let index = start + 1; index < nodes.length; index += 1) {
    const node = nodes[index];
    if (node === undefined) break;
    if (node.type === "heading" && node.depth <= opener.depth) break;
    if (node.type !== "paragraph") continue;
    const next = nodes[index + 1];
    return {
      paragraph: normalise(plainText(node)),
      list: next?.type === "list" ? next.children.map((item) => normalise(plainText(item))) : [],
    };
  }
  return empty;
}

/**
 * The first paragraph of a Markdown document, at any depth (a list item's
 * included), whose plain text starts with `prefix`, as one line; empty when
 * there is none.
 */
export function paragraphStartingWith(markdown: string, prefix: string): string {
  const found = (node: Nodes): string => {
    if (node.type === "paragraph") {
      const text = normalise(plainText(node));
      return text.startsWith(prefix) ? text : "";
    }
    if (!("children" in node)) return "";
    for (const child of node.children) {
      const text = found(child);
      if (text !== "") return text;
    }
    return "";
  };
  return found(parseMarkdown(markdown));
}

/** The `description` of a skill's frontmatter, unquoted; empty when there is none. */
export function skillDescription(skillText: string): string {
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(skillText);
  if (frontmatter === null) return "";
  const line = /^description:[ \t]*(.*)$/m.exec(frontmatter[1] ?? "");
  if (line === null) return "";
  const value = (line[1] ?? "").trim();
  const quoted = /^(["'])(.*)\1$/.exec(value);
  return normalise(quoted === null ? value : (quoted[2] ?? ""));
}

/** The introduction of an llms.txt: the first `> ` line after its `# ` title; empty when there is none. */
export function llmsIntroduction(llmsText: string): string {
  const lines = llmsText.split("\n");
  const title = lines.findIndex((line) => line.startsWith("# "));
  if (title === -1) return "";
  const quote = lines.slice(title + 1).find((line) => line.startsWith("> "));
  return quote === undefined ? "" : normalise(quote.slice(2));
}

// ---------------------------------------------------------------------------
// Proofs: what the site builds and what phax has.

/** The routes every build renders: each README page and file page of the map with no `holdUntil`. */
export function builtRoutes(pageMap: PageMap): ReadonlySet<string> {
  const routes = new Set<string>();
  for (const entry of [...pageMap.readme, ...pageMap.files]) {
    if ("route" in entry && entry.holdUntil === undefined) routes.add(entry.route);
  }
  return routes;
}

/** The group a flattened command stands in, and the group that one stands in when nested. */
export interface CommandGroup {
  readonly name: string;
  readonly parent?: CommandGroup;
}

/**
 * A command of the program's tree, or a group holding more of them; typed by
 * shape so `src/cli` is never imported. `defineProgram` flattens its groups:
 * each command then carries its `group` chain instead of sitting in a group.
 */
export type CommandNode =
  | { readonly name: string; readonly group?: CommandGroup }
  | { readonly name: string; readonly commands: ReadonlyArray<CommandNode> };

export interface CommandTree {
  readonly name: string;
  readonly commands: ReadonlyArray<CommandNode>;
}

/** Every command's and group's path, `phax <word> …`. */
export function commandPaths(tree: CommandTree): ReadonlySet<string> {
  const paths = new Set<string>();
  // A flattened command's groups, outermost first, each one's path added.
  const groupPrefix = (prefix: string, group: CommandGroup | undefined): string => {
    if (group === undefined) return prefix;
    const path = `${groupPrefix(prefix, group.parent)} ${group.name}`;
    paths.add(path);
    return path;
  };
  const visit = (prefix: string, nodes: ReadonlyArray<CommandNode>): void => {
    for (const node of nodes) {
      if ("commands" in node) {
        const path = `${prefix} ${node.name}`;
        paths.add(path);
        visit(path, node.commands);
      } else {
        paths.add(`${groupPrefix(prefix, node.group)} ${node.name}`);
      }
    }
  };
  visit(tree.name, tree.commands);
  return paths;
}

// ---------------------------------------------------------------------------
// Checks: each returns `✗ …` findings, empty when sound.

const PITCHES: Readonly<Record<Exclude<Reader, "name">, string>> = {
  person: PERSON_PITCH,
  agent: AGENT_PITCH,
  title: TITLE,
};

/** A person or agent place that does not carry its reader's pitch word for word. */
export function checkPitches(places: ReadonlyArray<Place>): ReadonlyArray<string> {
  return places.flatMap((place) =>
    place.reader !== "name" && place.text !== PITCHES[place.reader]
      ? [`✗ ${place.label}: does not carry the ${place.reader} pitch word for word`]
      : [],
  );
}

/** A place that does not say "verified delegation". */
export function checkName(places: ReadonlyArray<Place>): ReadonlyArray<string> {
  return places.flatMap((place) =>
    /\bverified\s+delegation\b/i.test(place.text)
      ? []
      : [`✗ ${place.label}: does not name verified delegation`],
  );
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const REJECTED_PATTERN = new RegExp(
  `\\b(?:${REJECTED_NAMES.map((name) => escapeRegExp(name).replace(/ /g, "\\s+")).join("|")})(?:e?s)?\\b`,
  "gi",
);

/**
 * Each rejected name a place uses, as written in its text. Every exact
 * occurrence of a FACTORY_EXCEPTIONS text is set aside first, so "software
 * factory" passes inside the title and the person pitch and nowhere else.
 */
export function checkRejectedNames(places: ReadonlyArray<Place>): ReadonlyArray<string> {
  return places.flatMap((place) => {
    const text = FACTORY_EXCEPTIONS.reduce(
      (remaining, exception) => remaining.split(exception).join(" "),
      place.text,
    );
    return [...text.matchAll(REJECTED_PATTERN)].map(
      (match) => `✗ ${place.label}: names phax "${match[0]}"`,
    );
  });
}

const VERIFIED_CODE = /\bverified\s+code\b/i;
const VERIFIED_AGAINST: ReadonlyArray<string> = ["your project's own checks", "your gates"];

/** A paragraph saying "verified code" without naming your project's own checks or your gates. */
export function checkVerifiedAgainst(pages: ReadonlyArray<PageText>): ReadonlyArray<string> {
  return pages.flatMap((page) =>
    page.paragraphs.flatMap((paragraph) => {
      if (!VERIFIED_CODE.test(paragraph)) return [];
      const said = normalise(paragraph).toLowerCase();
      return VERIFIED_AGAINST.some((words) => said.includes(words))
        ? []
        : [
            `✗ ${page.label}: says "verified code" without naming your project's own checks or your gates: "${normalise(paragraph)}"`,
          ];
    }),
  );
}

const PROVEN = /\bproven\b/i;

/** A paragraph using the whole word "proven". */
export function checkProven(pages: ReadonlyArray<PageText>): ReadonlyArray<string> {
  return pages.flatMap((page) =>
    page.paragraphs.flatMap((paragraph) =>
      PROVEN.test(paragraph) ? [`✗ ${page.label}: says "proven"`] : [],
    ),
  );
}

/** A list under the agent pitch that is not AGENT_DETAIL, item for item and in order. */
export function checkAgentDetail(
  label: string,
  items: ReadonlyArray<string>,
): ReadonlyArray<string> {
  const same =
    items.length === AGENT_DETAIL.length &&
    items.every((item, index) => item === AGENT_DETAIL[index]);
  return same ? [] : [`✗ ${label}: the agent detail under the pitch differs from the store`];
}

/** What the site builds and what phax has, the proofs a claim may name. */
export interface Shipped {
  readonly routes: ReadonlySet<string>;
  readonly commands: ReadonlySet<string>;
}

function stripTags(html: string): string {
  return html.replace(/<[^>]*>/g, "");
}

/** A reader page's text as a claim is checked against: its title, opening, items and links. */
export function readerPageText(reader: ReaderEntry): string {
  return [
    reader.title,
    ...reader.opening,
    ...reader.items.map((item) => item.text),
    ...reader.links.map((link) => link.text),
  ].join(" ");
}

/**
 * The text each claim of the store backs: the pitches, the joined detail,
 * each feature's title and details untagged, each reader's overview (label
 * and sentence) and each reader's page.
 */
export function claimTexts(
  features: ReadonlyArray<HomeFeature> = HOME_FEATURES,
  readers: ReadonlyArray<ReaderEntry> = READERS,
): Readonly<Record<string, string>> {
  const texts: Record<string, string> = {
    "person pitch": PERSON_PITCH,
    "agent pitch": AGENT_PITCH,
    "agent detail": AGENT_DETAIL.join(" "),
  };
  for (const feature of features) {
    texts[`home feature ${feature.key}`] = `${feature.title} ${stripTags(feature.details)}`;
  }
  for (const reader of readers) {
    texts[`overview ${reader.key}`] = `${reader.label} ${reader.overview}`;
    texts[`reader ${reader.key}`] = readerPageText(reader);
  }
  return texts;
}

/** A claim whose proof is not shipped, or whose words the text it backs does not say. */
export function checkClaims(
  claims: ReadonlyArray<Claim>,
  shipped: Shipped,
  texts: Readonly<Record<string, string>>,
): ReadonlyArray<string> {
  return claims.flatMap((claim) => {
    const findings: Array<string> = [];
    const name = `claim "${claim.text}" (${claim.of})`;
    if (claim.proof.kind === "route" && !shipped.routes.has(claim.proof.route)) {
      findings.push(`✗ ${name}: proof ${claim.proof.route} is not a route the site builds`);
    }
    if (claim.proof.kind === "command" && !shipped.commands.has(claim.proof.command)) {
      findings.push(`✗ ${name}: proof ${claim.proof.command} is not a command phax has`);
    }
    const backed = texts[claim.of];
    if (
      backed === undefined ||
      !normalise(backed).toLowerCase().includes(normalise(claim.text).toLowerCase())
    ) {
      findings.push(`✗ ${name}: not said by its ${claim.of}`);
    }
    return findings;
  });
}
