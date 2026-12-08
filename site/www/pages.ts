// phax.run's page map: every page the marketing site renders. Its texts come
// from the positioning store (site/build/positioning.ts), which checks them;
// site/build/www.ts renders this map, and `pnpm site:build` builds it beside
// docs.phax.run. COMPARISONS are rendered here from their docs sources; the
// docs page map (site/pages.ts) omits them, and docs.phax.run answers each
// route with a 301 here (site/build/redirects.ts).
import { SITE_ORIGIN } from "../build/og.js";
import type { HomeVideo } from "../build/pageMap.js";
import { PERSON_PITCH, READERS, TAGLINE, TITLE } from "../build/positioning.js";
import {
  WORK_WITH_US,
  compareIndexPage,
  readerPage,
  workWithUsPage,
  type Comparison,
  type WwwPageMap,
} from "../build/www.js";

/** The repository both sites link into. */
export const REPOSITORY = "https://github.com/lbdremy/phax";

/** The install command the home shows; README.md carries it, and the build fails if it does not (generateWww). */
const INSTALL_COMMAND = "npm install -g @lbdremy/phax";

/** The tour the home plays in a dialog, by its site/public paths. */
const TOUR_VIDEO: HomeVideo = {
  label: "Watch the 26-second tour",
  src: "/tour.mp4",
  poster: "/tour.jpg",
};

/** The comparisons, at the /compare routes docs.phax.run gave them (and now redirects), in the order phax.run lists them. */
export const COMPARISONS: ReadonlyArray<Comparison> = [
  {
    route: "/compare/openspec-vs-phax",
    title: "OpenSpec vs. phax",
    source: "docs/comparisons/openspec-vs-phax.md",
    description:
      "OpenSpec vs. phax, side by side: a spec layer that stops where phax starts, against verified delegation of the approved plan in gated phases.",
  },
  {
    route: "/compare/spec-kit-vs-phax",
    title: "Spec Kit vs. phax",
    source: "docs/comparisons/spec-kit-vs-phax.md",
    description:
      "Spec Kit vs. phax, side by side: a methodology and prompt layer that runs your agent step by step, against verified delegation in gated, reviewable phases.",
  },
  {
    route: "/compare/claude-code-vs-phax",
    title: "Claude Code vs. phax",
    source: "docs/comparisons/claude-code-vs-phax.md",
    description:
      "Claude Code vs. phax, side by side: the agent with its own subagents, hooks and reviews, against verified delegation through that same agent in gated phases.",
  },
  {
    route: "/compare/codex-vs-phax",
    title: "Codex vs. phax",
    source: "docs/comparisons/codex-vs-phax.md",
    description:
      "Codex vs. phax, side by side: the agent with its own subagents, sandbox and cloud tasks, against verified delegation of an approved plan in gated phases.",
  },
  {
    route: "/compare/kiro-vs-phax",
    title: "Kiro vs. phax",
    source: "docs/comparisons/kiro-vs-phax.md",
    description:
      "Kiro vs. phax, side by side: an agent platform with specs, hooks and cloud sandboxes, against verified delegation to the agent you already run, in gated phases.",
  },
  {
    route: "/compare/bmad-loop-vs-phax",
    title: "BMad Loop vs. phax",
    source: "docs/comparisons/bmad-loop-vs-phax.md",
    description:
      "BMad Loop vs. phax, side by side: a loop that builds a BMAD backlog behind your verify commands, against verified delegation of a plan in gated phases.",
  },
  {
    route: "/compare/archon-vs-phax",
    title: "Archon vs. phax",
    source: "docs/comparisons/archon-vs-phax.md",
    description:
      "Archon vs. phax, side by side: a YAML workflow engine that runs the checks you write, against verified delegation of an approved plan in gated phases.",
  },
  {
    route: "/compare/zeroshot-vs-phax",
    title: "zeroshot vs. phax",
    source: "docs/comparisons/zeroshot-vs-phax.md",
    description:
      "zeroshot vs. phax, side by side: a graph of agents where separate sessions review the work, against verified delegation in phases gated by your own checks.",
  },
  {
    route: "/compare/fabro-vs-phax",
    title: "Fabro vs. phax",
    source: "docs/comparisons/fabro-vs-phax.md",
    description:
      "Fabro vs. phax, side by side: workflow graphs you write, with the checks each graph declares, against verified delegation through one fixed sequence of phases.",
  },
  {
    route: "/compare/bernstein-vs-phax",
    title: "Bernstein vs. phax",
    source: "docs/comparisons/bernstein-vs-phax.md",
    description:
      "Bernstein vs. phax, side by side: a deterministic scheduler for many parallel agents, against verified delegation of one approved plan in gated phases.",
  },
  {
    route: "/compare/goose-vs-phax",
    title: "Goose vs. phax",
    source: "docs/comparisons/goose-vs-phax.md",
    description:
      "Goose vs. phax, side by side: a general agent whose recipes can carry shell checks, against verified delegation to other vendors' agents in gated phases.",
  },
  {
    route: "/compare/entire-vs-phax",
    title: "Entire vs. phax",
    source: "docs/comparisons/entire-vs-phax.md",
    description:
      "Entire vs. phax, side by side: a Git forge that keeps every agent session with its commit, against verified delegation that runs the work behind your gates.",
  },
  {
    route: "/compare/agentic-practices",
    title: "phax and agentic practice",
    source: "docs/comparisons/agentic-practices.md",
    description:
      "Where phax stands against the agentic engineering practices the literature names: what it covers, what it covers in part, and what it does not do yet.",
  },
];

const pageMap: WwwPageMap = {
  repository: REPOSITORY,
  pages: [
    {
      route: "/",
      title: TITLE,
      description: PERSON_PITCH,
      body: "",
      home: {
        tagline: TAGLINE,
        pitch: PERSON_PITCH,
        install: INSTALL_COMMAND,
        docs: { text: "Read the docs", link: `${SITE_ORIGIN}/` },
        video: TOUR_VIDEO,
        overviews: READERS.map((reader) => ({
          label: reader.label,
          text: reader.overview,
          link: reader.route,
        })),
        footer: [
          { text: "Compare", link: "/compare" },
          { text: WORK_WITH_US.title, link: WORK_WITH_US.route },
          { text: "Docs", link: `${SITE_ORIGIN}/` },
          { text: "GitHub", link: REPOSITORY },
        ],
      },
    },
    ...READERS.map(readerPage),
    workWithUsPage(),
    compareIndexPage(COMPARISONS),
  ],
  comparisons: COMPARISONS,
};

export default pageMap;
