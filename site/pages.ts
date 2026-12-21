// The docs site's structure: every README `##` section and every docs source
// is assigned here exactly once — rendered on a route, or omitted with a
// reason. `pnpm site:build` fails naming any section or file this map misses
// or names in vain.
import { INTRO, definePageMap } from "./build/pageMap.js";
import { HOME_FEATURES, PERSON_PITCH } from "./build/positioning.js";

export default definePageMap({
  repository: "https://github.com/lbdremy/phax",
  readme: [
    {
      route: "/",
      title: "phax",
      sections: [INTRO, "Quickstart"],
      home: {
        name: "phax",
        text: "The golden path, just facts.",
        tagline: PERSON_PITCH,
        actions: [
          { text: "Get started", link: "/guide/install", theme: "brand" },
          { text: "How phax works", link: "/guide/concepts", theme: "alt" },
        ],
        install: "npm install -g @lbdremy/phax",
        video: { label: "Watch the 26-second tour", src: "/tour.mp4", poster: "/tour.jpg" },
        features: HOME_FEATURES,
      },
    },
    {
      route: "/guide/install",
      title: "Installation",
      sections: ["Install"],
      description:
        "Install the phax CLI with npm (@lbdremy/phax), a launcher that fetches and caches the binary for your platform, and set up shell completions.",
    },
    {
      route: "/guide/concepts",
      title: "How phax works",
      sections: ["Concepts"],
      description:
        "Specs and plans and their lifecycle, runs and phases in Git worktrees, gates, handoffs, reconciliation, review, records and where phax keeps its state.",
    },
    {
      route: "/guide/set-up",
      title: "Project setup",
      sections: ["Set up a project"],
      description:
        "Set up a repository for phax: phax init writes phax.json with your project's name, its gate commands, and whether runs are reviewed and published.",
    },
    {
      route: "/guide/specs-and-plans",
      title: "Writing specs and plans",
      sections: ["Specs and plans"],
      description:
        "Write a spec and a plan with your agent or headless from a brief, lint and approve them, and follow their status from Draft to Completed.",
    },
    {
      route: "/guide/run",
      title: "Running a plan",
      sections: ["Run a plan"],
      description:
        "Run an approved plan with phax run: each phase in its own Git worktree, held by your gates, fixed by the same agent session when a gate fails.",
    },
    {
      route: "/guide/review-and-land",
      title: "Reviewing and landing",
      sections: ["Review and land"],
      description:
        "Review a finished run: its review handoff, the compliance review against the plan, phax review-code, then publish-pr opens the pull request.",
    },
    {
      route: "/guide/records",
      title: "Run records",
      sections: ["Records"],
      description:
        "Records keep a run's history: one commit per phase on phax/records/v1, with its manifest, gate results, file reconciliation, diff and handoff.",
    },
    {
      route: "/guide/providers-and-security",
      title: "Agents and security",
      sections: ["Providers and security"],
      description:
        "Run phases with Claude Code, OpenAI Codex or Mistral Vibe: how phax routes a model to a provider, and the security modes that sandbox each agent.",
    },
    {
      route: "/guide/extend",
      title: "Extending phax",
      sections: ["Extend phax"],
      description:
        "Plug your own tools into a run: gate steps that return findings, a brief provider that answers each phase, and a plan auditor.",
    },
    {
      route: "/reference/formats",
      title: "File formats",
      sections: ["Persisted formats", "Read phax files from code"],
      generated: "served-schemas",
      description:
        "The files phax writes, each named by its $schema URL on docs.phax.run, and @lbdremy/phax-schemas to read them from your own code.",
    },
    {
      route: "/reference/exit-codes",
      title: "Exit codes and environment",
      sections: ["Exit codes", "Environment"],
      description:
        "What each phax exit code means, the subset phax prune uses, and why phax reads its configuration from files rather than environment variables.",
    },
    {
      route: "/guide/troubleshooting",
      title: "When something goes wrong",
      sections: ["Troubleshooting"],
      description:
        "Fix a run that went wrong: a gate that keeps failing, a phase to start over, and phax report to open an issue with the run's telemetry.",
    },
    {
      omit: ["CLI command reference"],
      why: "generated summary; /reference/cli is the full reference",
    },
  ],
  files: [
    {
      route: "/reference/cli",
      title: "CLI reference",
      source: "docs/cli/reference.md",
      description:
        "Every phax command with its flags and arguments: artifacts, plans, runs, review and publishing, records, and the read-only commands.",
    },
    {
      route: "/reference/json-output",
      title: "Machine answers",
      source: "docs/json-output.md",
      description:
        "What --json writes on stdout, the message lines on stderr, the refused and defect exit codes and what --json-schema prints, for agents and scripts.",
    },
    {
      route: "/guide/delegating",
      title: "Delegating from an agent",
      source: "docs/delegating.md",
      description:
        "Delegate a change through phax from a coding agent: the commands to call, --json answers, --json-schema contracts, exit codes and phax --usage.",
    },
    {
      route: "/guide/phax-do",
      title: "phax do: one task, no plan",
      source: "docs/phax-do.md",
      description:
        "Run one task under an hour with phax do: a do-task document or the shorthand, the gate profile, the file bound, the dry run, and what the run records.",
    },
    {
      route: "/guide/findings",
      title: "Review findings",
      source: "docs/findings.md",
      description:
        "What a finding's F and C id is, the five fates, how older reviews get ids, and phax finding list to see every finding of a run.",
    },
    {
      route: "/guide/code-repository",
      title: "Process and code in two repositories",
      source: "docs/code-repository.md",
      description:
        "Keep specs and plans in a private process repository and the code in a public one: link them, approve against the code and run from the code repository.",
    },
    {
      route: "/guide/arbitration",
      title: "Deciding open questions",
      source: "docs/arbitration.md",
      description:
        "Decide open questions with phax artifact decide: framing first, then each question under a doctrine, and the body diff accepted before writing.",
    },
    {
      route: "/guide/revising-drafts",
      title: "Revising a Draft",
      source: "docs/revising-drafts.md",
      description:
        "Revise a Draft headless spec or plan from an amendment with phax artifact revise: one read-only writer session, a checked answer, and one commit.",
    },
    {
      route: "/guide/phax-home",
      title: "The phax home",
      source: "docs/phax-home.md",
      description:
        "Move phax's own files with PHAX_HOME for a second configuration or a CI machine: what moves, what stays, where runs go and the home a run keeps.",
    },
    {
      route: "/guide/upgrading",
      title: "Upgrading phax",
      source: "docs/upgrading.md",
      description:
        "Upgrade phax, refresh the skills it copied into your repository, stamp phax.json and its overlays, and the one-time steps each release asks for.",
    },
    {
      route: "/guide/agent-session-failures",
      title: "Troubleshooting a failed agent session",
      source: "docs/agent-session-failures.md",
      description:
        "Read a failed agent session's cause, files and retry hint, and what to do for exit 5, 8 and 14.",
    },
    {
      route: "/guide/structured-answers",
      title: "Structured answers and providers",
      source: "docs/structured-answers.md",
      description:
        "What Claude Code, Codex and Mistral Vibe each check of a structured answer, what phax checks after them, and the one corrective resume.",
    },
    {
      route: "/guide/phase-handoff",
      title: "The phase handoff",
      source: "docs/phase-handoff.md",
      description:
        "What a phase hands back: the draft, the four phax handoff commands, exact coverage of deviations, corrective resumes, gaps and handoff-refused.",
    },
    {
      route: "/guide/plan-estimate",
      title: "Estimating a plan",
      source: "docs/plan-estimate.md",
      description:
        "Estimate a plan's API-list cost from your cost ledgers with phax plans estimate, and whether it fits your Claude subscription windows now.",
    },
    {
      route: "/guide/plan-overview",
      title: "Reading a plan's overview",
      source: "docs/plan-overview.md",
      description:
        "See a plan phase by phase before you approve or run it: planned files by architecture part, acceptance pairs, test lines and its spec's criteria coverage.",
    },
    {
      route: "/guide/architecture-provider",
      title: "Architecture provider",
      source: "docs/architecture-provider.md",
      description:
        "Declare a command that answers phax architecture with your repository's architecture, and the limits it runs under when a planner calls it.",
    },
    {
      route: "/guide/interactive-phases",
      title: "Review a phase during a run",
      source: "docs/interactive-phases.md",
      description:
        "Declare an interactive phase or hold a run, review the work by hand and close the stop so the run goes on.",
    },
    {
      route: "/guide/acceptance-phases",
      title: "Acceptance phases",
      source: "docs/acceptance-phases.md",
      description:
        "Write a plan whose acceptance tests are written in one phase and passed in a later one.",
    },
    {
      route: "/guide/acceptance-provider",
      title: "Acceptance provider",
      source: "docs/acceptance-provider.md",
      description:
        "Configure an acceptance provider, and the request it reads and the answer it prints at the gate.",
    },
    {
      route: "/guide/assignment-bounds",
      title: "Assignment bounds",
      source: "docs/assignment-bounds.md",
      description:
        "Bound which model and efforts a phase takes where it touches certain files, and how phax plans lint and phax run hold plans to the bounds.",
    },
    {
      route: "/guide/gate-profiles",
      title: "Gate profiles",
      source: "docs/gate-profiles.md",
      description:
        "Define several gate profiles in phax.json and name in each plan the one that verifies its run, so a docs change runs under a lighter gate than code.",
    },
    {
      route: "/reference/model-catalog",
      title: "Model catalog",
      source: "docs/model-catalog.md",
      description:
        "The models phax routes to on Claude Code, OpenAI Codex and Mistral Vibe, their effort levels, and the default model behind each of phax's own jobs.",
    },
    {
      route: "/security",
      title: "Security",
      source: "docs/security.md",
      description:
        "How phax keeps coding agents safe by default: provider-native sandboxes, its three security modes, their configuration and how to verify them.",
    },
    {
      route: "/security/protected-paths",
      title: "Protected paths",
      source: "docs/protected-paths.md",
      description:
        "Why some files record a decision only a person makes, how phax keeps a phase from changing them, what its check guarantees and what it does not resist.",
    },
    {
      route: "/contributing",
      title: "Contributing",
      source: "CONTRIBUTING.md",
      description:
        "Work on phax itself: the checks and test tiers, the state machine, telemetry, the CLI contract, the binary and how releases are cut.",
    },
    {
      route: "/contributing/release",
      title: "Releasing",
      source: "docs/release.md",
      description:
        "Cut a phax release: SSH signing, the trusted publisher, cutting and tagging, the release workflow, staged npm packages and the docs site deploy.",
    },
    {
      route: "/contributing/release-notes",
      title: "How the release notes are written",
      source: "docs/release-notes.md",
      description:
        "Where the release notes come from, what the cut refuses and warns about, how to preview them and where they are published.",
    },
    {
      route: "/contributing/model-catalog-record",
      title: "Model catalog decision record",
      source: "docs/model-catalog-record.md",
      description:
        "Why phax's model catalog says what it says: the sources, the cross-provider anchors, the cost basis of each default and the refresh checklist.",
    },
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
    {
      route: "/blog/announcing-phax-1-0",
      title: "Announcing phax 1.0",
      source: "docs/blog/announcing-phax-1.0.md",
      holdUntil: "1.0.0",
      description:
        "phax 1.0 is out: why it was built, and what running a coding agent through isolated, reviewable phases changes for you.",
    },
  ],
});
