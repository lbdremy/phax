# Bernstein vs. phax

> This page compares Bernstein and phax side by side. It was last checked on 2026-11-25 against Bernstein v4.0.1, dated 2026-11-25, and phax 0.43.0. For Bernstein, the sources are the README, the release notes and the `docs/` of [`sipyourdrink-ltd/bernstein`](https://github.com/sipyourdrink-ltd/bernstein). The pages of the docs that were read are first run, quality pipeline, plans, sandbox backends, capabilities, known limitations, use cases and scope.

## The one-line difference

**Bernstein schedules many agents in parallel under declared policy and lets
anyone verify afterwards that the record of the run was not altered; phax runs
one approved plan phase by phase and commits a phase only when your checks
pass.** Both keep models out of the sequencing and give each unit of work its
own Git worktree. Bernstein calls itself "an open-source governance layer for
AI agents"; phax is verified delegation: a spec and a plan a person approved,
gates that must exit green before each commit, the diff reconciled with the
plan, and findings that each get a fate.

## What Bernstein is, concretely

You install Bernstein with `uv tool install bernstein`, and you can also install it with pipx, pip, Homebrew, npm or Docker. It needs Python 3.12 or later. When you run `bernstein init` in a repository, it creates a `.sdd/` state directory, a `bernstein.yaml` file and role templates. Then you work from a working branch:

```
bernstein -g "Add rate limiting"  # agents spawn, work in parallel, verify, exit
bernstein run plan.yaml           # a plan file: no LLM planning, run it directly
bernstein live                    # watch progress in the TUI dashboard
```

The [README](https://github.com/sipyourdrink-ltd/bernstein#how-it-works) describes four stages. The first is **Decompose**, where _"The manager breaks your goal into tasks with roles, owned files, and completion signals. One LLM call, then plain Python from there."_ The second is **Spawn**, where _"Agents start in isolated git worktrees, one per coding task"_. The third is **Verify**, where _"The janitor checks concrete signals: tests pass, files exist, lint clean, types correct."_ The last is **Merge**, where Bernstein _"merges verified changes into the working branch and refuses merge-capable runs from the default branch"_.

The [quality pipeline](https://github.com/sipyourdrink-ltd/bernstein/blob/main/docs/architecture/quality-pipeline.md) page describes what checks the work:

- **Completion signals** are declared on each task. One example is `test_passes`, which means _"The named shell command exits 0"_. Another is `llm_review`, which a model judges.
- **A gate pipeline** runs on the diff. The page says _"A failing **required** gate hard-blocks merge. A failing **optional** gate is reported but does not block."_ In the configuration that the page documents, `lint`, `pii_scan` and `dlp_scan` are `true`. `type_check` and `tests` are `false` until you turn them on.
- **On failure**, Bernstein creates one bounded repair task on the same branch. A retry follows that task, and the retry can escalate to a more capable model.
- **Model judgment** checks the work too. There is an intent check, which is off by default, and a review gate with a fresh context. There is also a cross-model verifier, which is _"shipped but disabled by default"_.

The _runtime is Bernstein_. A scheduler written in _"plain Python"_ spawns short-lived CLI agents. By default, each agent works in a worktree that _"shares the host filesystem and network"_. Docker, microVM and hosted [sandbox backends](https://github.com/sipyourdrink-ltd/bernstein/blob/main/docs/architecture/sandbox.md) are opt-in. Bernstein keeps its state in plain files under `.sdd/`. For each run, those files hold a hash-chained replay journal and a lineage spine. They can also hold an HMAC audit log, which you turn on with `BERNSTEIN_AUDIT=1`. Each run also gets a signed receipt, which `bernstein verify receipt` checks offline.

Bernstein is published under Apache-2.0, and it is _"on-prem only by design"_. Its README says _"**Status: beta.** Solo-maintained, under active development. The version number counts releases, not maturity"_. The repository dates from March 2026, and it has about 1,200 stars.

## What phax is, concretely

phax is a compiled CLI, made of a Node launcher and a Deno-compiled binary, and written with Effect and TypeScript. It **drives** an AI coding agent through isolated, gated phases. That agent is Claude Code by default, and it can be Codex or Mistral Vibe once you enable them. You write a spec and a `plan.md`, either by hand with the bundled skills or headlessly with `phax artifact new spec|plan --headless --brief`, and you approve them.

`phax run` refuses a plan that is not Approved or that has gone Stale. Otherwise it executes each phase in its **own git worktree**, one after another. After each phase, it runs your project's **gate profile**, with a same-session fix loop, and it commits the phase only when the gates pass. It also reconciles the planned files against the actual diff. The run stops at `review_open`, with a review handoff, an optional compliance review and an optional headless code review. Each finding of that code review gets a fate, which is fixed, dismissed or deferred. The run can also open an optional GitHub PR, but nothing is merged for you.

When records are turned on, every phase leaves its manifest, gate results, reconciliation, diff and handoff on a `phax/records/v1` branch. It also leaves its transcript there if you keep it. Every run keeps a cost ledger. phax _is_ the runtime, and it spawns the agent headlessly.

## Side-by-side

| Axis                              | Bernstein                                                                                                                                                           | phax                                                                                                                                                          |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **What it is**                    | A Python CLI and task server: a deterministic scheduler for many agents, policy as code, verifiable run records                                                     | A compiled CLI that drives one agent through an approved plan                                                                                                 |
| **Runtime**                       | Bernstein spawns short-lived CLI agents; one model call decomposes a goal (none when you pass a plan), then "plain Python"                                          | phax spawns the agent headlessly; sequencing, gates, retries and state are plain code                                                                         |
| **Rigor**                         | Completion signals and a gate pipeline after each task; a failing required gate "hard-blocks merge"; tests and type-check are gates you turn on                     | Your gate profile (typecheck, tests, lint…) after every phase; a commit only on exit 0; protected paths keep a phase from editing its own checks              |
| **Git**                           | Worktree per coding task; verified work merged into the working branch; `bernstein pr` opens a GitHub PR                                                            | Worktree per phase on chained branches, planned commit messages with trailers; nothing merges, the run stops at review; `publish-pr`                          |
| **Verification**                  | Declared signals and gates per task, opt-in model judges; owned files as a write allowlist on Claude Code; a record you can verify was not altered                  | Deterministic plan↔diff **file reconciliation**, acceptance tests written first and judged apart, compliance review, findings with ids and fates              |
| **Isolation/Safety**              | Worktree by default, sharing the host filesystem and network; opt-in Docker, microVM and hosted sandboxes; four permission modes; PII and DLP gates                 | Secure by default: provider-native filesystem jail, command allowlist, no MCP, routing that skips providers unable to enforce the mode. No sandbox of its own |
| **Model choice**                  | Model, effort and agent per step; escalation to a more capable model on failure; fallback across agents on rate limits; USD budget caps                             | Model + effort per phase from a versioned catalog, provider priority and fallback, owner's bounds per file; a cost estimate before the run, no cap            |
| **Parallelism**                   | Steps of a stage in parallel worktrees; several attempts at one task with a scripted winner; cluster workers                                                        | None inside a run: phases run one after another. `plans overlap` says which plans can run side by side as separate runs                                       |
| **Artifact lifecycle**            | Plan YAML and workflow manifests; tasks from a plan file start `PLANNED` ("Awaiting human approval before execution"); a workflow resume refuses a changed manifest | Draft → Approved → Stale → Completed/Abandoned for specs and plans, approvals recorded against a baseline, open questions decided on the record               |
| **Records**                       | Files under `.sdd/`: hash-chained journal, lineage spine, opt-in HMAC audit log, Ed25519-signed run receipt verified offline                                        | Commits on a `phax/records/v1` branch: gates, reconciliation, diff, handoff, transcript; `records explain <commit>`; a cost ledger. Not signed                |
| **Agents**                        | 55 adapter names; its limitations page says to prefer "proven adapters (claude, codex, gemini) in production workflows"                                             | Claude Code (default), Codex, Mistral Vibe                                                                                                                    |
| **Interface for an agent caller** | An MCP server (`bernstein mcp`: `bernstein_run`, `bernstein_status`…), a `bernstein-run` skill for five hosts, a REST task API, A2A endpoints                       | The CLI: `--json` on every command with published schemas, documented exit codes, seven skills, a delegating guide. No MCP server                             |
| **Hosted**                        | None for runs; a hosted read-only MCP endpoint verifies receipts                                                                                                    | None — local only; state under `~/.phax/`                                                                                                                     |
| **Footprint**                     | Python 3.12+, macOS, Linux and Windows; Apache-2.0; beta and solo-maintained, in its README's words; TUI and web dashboard; telemetry off by default                | npm launcher that downloads a binary, macOS and Linux; Apache-2.0; single maintainer, pre-1.0; local only, three providers, GitHub for pull requests          |

## The key distinction

The two tools are close in shape. In both, no model decides what runs next, each unit of work gets a worktree, and a declared check can block the work. The difference is **what is being made trustworthy**:

- **Bernstein** makes the _run_ trustworthy, at scale. It runs many agents in parallel, it applies policy about who may do what, and it keeps a record whose integrity anyone can verify offline. You declare which checks a task must pass, and a model's judgment can be one of them.
- **phax** makes the _change_ trustworthy for whoever delegated it. The spec and the plan are approved, and every phase must pass the project's gates before it commits. The diff is reconciled with the plan file by file, and each finding gets a fate. Its record is made of plain Git commits, which are not signed, and its phases run one at a time.

So Bernstein is closer to **a scheduler and audit layer for fleets of agents**,
where the proof is that the record is intact; phax is **verified delegation**:
one approved change, checked phase by phase and handed back with its evidence.

## Where Bernstein is ahead today

- It runs tasks in parallel, each in its own worktree. phax runs phases one after another.
- It runs from a one-line goal, with `bernstein -g "…"`. phax needs an approved plan.
- It takes a dependency graph, made of stages with `depends_on` and of workflow DAGs with conditions and retries. A phax plan is an ordered list of phases.
- It can run several attempts at one task, with `attempts: N`, and pick a winner with scripted evaluators. phax runs a phase once.
- It ships an MCP server and a `.mcp.json`, a REST task API and A2A endpoints. phax is called through its CLI only.
- It lists 55 agent adapter names. phax drives three providers.
- It has a terminal dashboard, `bernstein live`, and a web dashboard. phax has no UI.
- It offers Docker, microVM and hosted sandbox backends. phax relies on each provider's own sandbox.
- Its records are tamper-evident, because its journal is hash-chained and its receipt is signed and verified offline. phax's records are ordinary Git commits.
- It enforces USD budgets before dispatch. phax estimates a plan's cost and records a run's cost, but it sets no cap.
- It retries a failed task on a more capable model. phax's fix loop stays in the same session and on the same model.
- It has detached runs, with `bernstein run-service`, although its limitations page says that the local path does not execute tasks yet without an SSH sidecar. phax runs in the foreground.
- It measures reliability over k trials, with `bench run --reliability k`. phax does not.
- It runs on Windows. phax builds for macOS and Linux.

## When each fits

- **Bernstein** fits if you run several agents at once and need them scheduled, isolated and merged across many agent CLIs. It also gives you budgets, dashboards, an MCP entry point and a record that an auditor can verify offline.
- **phax** fits if you delegate one change at a time and want it held to an approved plan. Gates must exit green before every commit, files are reconciled against the plan, findings get a fate, and the history stays in Git. It works on three providers, locally.

## Two things worth noting

1. **This comparison is read, not run.** It is written from Bernstein's README and docs at v4.0.1, and nobody ran Bernstein for it. Those docs mark some capabilities as not wired in yet. One example is a cross-task gate whose _"production consumer today is the eval bundle receipt path"_, according to the [merge-gate stack](https://github.com/sipyourdrink-ltd/bernstein/blob/main/docs/operations/merge-gate.md) page. So check Bernstein's docs for the capability that you depend on.
2. **Both tools check only what your project gives them.** Bernstein's [limitations page](https://github.com/sipyourdrink-ltd/bernstein/blob/main/docs/reference/KNOWN_LIMITATIONS.md) says _"Bernstein's gates and janitor checks can only validate what your project exposes (tests, linters, static checks, completion signals)."_ The same holds for a phax gate profile, so look at which commands actually run before you trust a green result.
