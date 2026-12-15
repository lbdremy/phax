# BMad Loop vs. phax

> This page compares BMad Loop and phax side by side. It was last checked on 2026-11-25 against phax 0.43.0, BMad Loop v0.13.2, dated 2026-10-10, and BMad Loop's `main` branch, last pushed on 2026-11-22. For BMad Loop, the sources are its [README](https://github.com/bmad-code-org/bmad-loop/blob/main/README.md), [feature catalog](https://github.com/bmad-code-org/bmad-loop/blob/main/docs/FEATURES.md), [CLI, configuration and run-state references](https://github.com/bmad-code-org/bmad-loop/tree/main/docs/reference) and CHANGELOG, and the [BMAD-METHOD](https://github.com/bmad-code-org/BMAD-METHOD) README at v6.12.4, dated 2026-10-14.

## The one-line difference

**BMad Loop and phax are the same kind of program: plain code that starts a
coding agent, runs your commands on what it left, and commits only then.** BMad
Loop does it for the stories of a BMAD project, one after another, across six
agent CLIs; phax is verified delegation of one approved spec and plan, with
every phase in its own worktree, the plan reconciled file by file against the
diff, and the evidence kept on a Git branch. Same refusal to take a model's
word; different unit of work, different defaults, different record.

## What BMad Loop is, concretely

[BMAD-METHOD](https://github.com/bmad-code-org/BMAD-METHOD) is a set of skills and workflows that you install into your AI coding tool with `npx bmad-method install`, and then drive from inside that tool. Its README lists BMad Loop among its modules, as _"Builds, verifies, and retros a whole epic unattended"_. BMad Loop is a separate Python CLI and TUI, which you install with `uv tool install`. Its own README describes it as _"A deterministic ralph-loop orchestrator for the BMAD-METHOD implementation phase"_. After `bmad-loop init` and `validate`, `bmad-loop run` drives:

```
pick story → DEV → VERIFY → REVIEW → VERIFY → COMMIT → next story
```

Stories come from the BMAD sprint board, which is `sprint-status.yaml`, or from a `stories.yaml` breakdown. For each story, BMad Loop launches a fresh agent session in a terminal multiplexer, which is tmux by default. That session plans the story's spec, implements it and reviews itself. Then the program takes over:

- **What checks the work.** _"After each session the orchestrator checks the spec status, the baseline commit, that code actually changed, and that the board matches, then runs your `[verify]` commands before it commits."_ A failure _"feeds a fix session the output"_, and a session is complete _"only on a completion event from the coding agent or the death of its session, never on model prose"_.
- **Review.** The review runs in a separate session _"that never inherits the implementer's context, optionally on a different CLI or model"_. It runs at most `max_review_cycles` times, which is 3 by default.
- **When it does not converge.** A story that exhausts `max_dev_attempts` is deferred, and the run moves on. When the work happens in place and the attempt left changes, the run instead pauses for a manual rollback. A CRITICAL escalation pauses the run for `bmad-loop resolve`, and a gate pauses it for you. The gate is `per-epic` by default.
- **Deferred work.** Sessions append split-off goals and findings to `deferred-work.md`, as `DW-<n>` entries. `bmad-loop sweep` triages those entries against the code, and it builds the buildable ones through the same loop.
- **Git and isolation.** By default, the work happens in place on your branch. `[scm] isolation = "worktree"` gives each story a worktree and a branch, which are merged back locally, and _"no PRs are opened"_. Sessions launch with their CLI's permission-bypass flags by default. A `sandboxed` mode for claude and codex is on `main`, but it is not yet in a tagged release.
- **What it stores.** `.bmad-loop/runs/<run-id>/` holds `state.json`, an append-only `journal.jsonl` and session logs. `init` gitignores that folder.

BMad Loop is MIT-licensed, with the copyright held by BMad Code, LLC, and it is free. Its README opens with a warning, _"Early open beta — experimental, and moving fast"_, with _"breaking changes in any pre-1.0 release"_. The repository dates from 2026-06-19 and has 193 stars, while BMAD-METHOD has about 55,700.

## What phax is, concretely

phax is a compiled CLI, made of a Node launcher and a Deno-compiled binary, and written with Effect and TypeScript. It **drives** an AI coding agent through isolated, gated phases. That agent is Claude Code by default, and it can be Codex or Mistral Vibe once you enable them. You write a spec and a `plan.md`, either by hand with the bundled skills or headlessly with `phax artifact new spec|plan --headless --brief`, and you approve them. `phax run` refuses a plan that is not Approved or that has gone Stale. Otherwise it executes each phase in its **own git worktree**, and it runs a mechanical **gate profile** after each phase, with a same-session fix loop. It also reconciles the planned files against the actual diff. The run stops at `review_open`, with a review handoff, an optional compliance review, an optional read-only code review and an optional GitHub PR.

Every review finding gets an id and a fate, which is fixed, dismissed or deferred. A plan can put its acceptance tests first, and a provider that you configure judges them. A plan can also declare stops for a person's review. When records are turned on, every phase leaves its manifest, gate results, reconciliation, diff, handoff and transcript on a `phax/records/v1` branch. Every run keeps a cost ledger, and `phax plans estimate` prices a plan before it runs. Every command answers JSON with a schema under `--json`. phax _is_ the runtime, and it spawns the agent headlessly.

## Side-by-side

| Axis                              | BMad Loop                                                                                                                                             | phax                                                                                                                                                  |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| **What it is**                    | A Python CLI and TUI that runs the implementation phase of a BMAD project                                                                             | A compiled CLI that drives the agent through an approved plan                                                                                         |
| **Unit of work**                  | A story from the sprint board or a `stories.yaml` breakdown; the dev session plans the story's spec itself                                            | A phase of a plan approved beforehand, with the files it declares                                                                                     |
| **Runtime**                       | BMad Loop starts one fresh agent session per story, in tmux, and you can attach to it                                                                 | phax is the runtime; it spawns the agent headlessly                                                                                                   |
| **Rigor**                         | Your `[verify]` commands plus spec-status, baseline, non-empty-diff and board checks before each commit; a failure goes to a fix session              | **Mechanical** gate profiles (your typecheck/tests/lint/build) after every phase + same-session fix loop, explicit state machine                      |
| **Git**                           | In place on your branch by default; one squashed commit per story; opt-in worktree per story merged back locally; opens no pull request               | Worktree per phase, chained phase branches, planned commit messages with trailers, built-in `publish-pr`                                              |
| **Verification**                  | Checks that code changed, not which files; a separate fresh-context review session, optionally on another CLI or model                                | Deterministic plan↔diff **file reconciliation**, per-gate verified surfaces, compliance review against the plan, acceptance tests judged by a program |
| **Isolation/Safety**              | Worktree opt-in; sessions launch with permission-bypass flags by default (`sandboxed` mode on `main`, unreleased)                                     | Worktree always; secure by default: provider-native filesystem jail, command allowlist, no MCP, protected paths, per-phase `security.json`            |
| **Model choice**                  | A CLI and a model per stage (`[adapter.dev]`, `[adapter.review]`, …) in the policy file                                                               | Model + effort per phase in the plan, versioned model catalog, provider priority and fallback, owner bounds per file                                  |
| **Artifact lifecycle**            | Story status on the board, written only by BMad Loop during a run; gates per epic or per story spec, checkpoints, `resolve`, `confirm`                | Draft → Approved → Stale → Completed/Abandoned (`phax artifact`), approvals recorded against a baseline; stops declared by the plan or `--hold`       |
| **Authoring**                     | BMAD-METHOD skills inside your agent write the planning artifacts and the board; the loop's dev session writes each story's spec                      | `phax-spec`/`phax-planning` skills in your agent, or headless from a brief; `plans lint`, `plans overlap`, `plans estimate`                           |
| **Findings**                      | `deferred-work.md` ledger with `DW-<n>` ids; `sweep` sorts entries into resolved, buildable, blocked, skipped or a decision, and builds the buildable | Ids given by phax (`C1`, `F2`) and a fate for each: fixed by a commit, dismissed with a reason, deferred to a file                                    |
| **Records**                       | Run folder with `state.json`, `journal.jsonl` and logs; gitignored, per machine                                                                       | One commit per phase on `phax/records/v1`, which travels with a clone; `records explain <commit>`                                                     |
| **Cost**                          | Cost-weighted token totals per story; a per-session budget that warns or ends the session                                                             | Cost ledger per run in API-list dollars (Claude Code invocations); estimate before the run; no budget that ends a session                             |
| **Parallelism**                   | One story at a time (parallel units planned)                                                                                                          | Sequential phases; separate runs side by side once `plans overlap` says they are disjoint                                                             |
| **Detached runs**                 | Runs launched from the TUI are detached and survive its exit; `attach`, `stop --graceful`, `resume`                                                   | None: `phax run` holds the terminal; `resume` continues a stopped run                                                                                 |
| **Interface for an agent caller** | `--json` on `status`, `list`, `validate` and seven more commands, each with a `schema_version`; exit codes 0, 1, 2, 130                               | `--json` on every command with a `$schema`, `--json-schema` contracts, an exit code per outcome, approvals by a named grant                           |
| **Agents**                        | Six CLI profiles: claude, codex, gemini, copilot, antigravity (experimental), opencode; your own as a TOML profile                                    | Claude Code (default), Codex, Mistral Vibe                                                                                                            |
| **Hosted**                        | None — local                                                                                                                                          | None — local only; state under `~/.phax/`                                                                                                             |
| **Footprint**                     | Python tool installed with `uv`; needs tmux and a BMAD project; Linux, macOS, Windows via WSL; MIT; early open beta inside the BMAD-METHOD ecosystem  | npm launcher that downloads a binary; macOS and Linux; GitHub for pull requests; Apache-2.0; single-maintainer, pre-1.0 project                       |

## The key distinction

The two agree on the main point. Sequencing, retries and completion are code, and a commit waits for your own commands to exit green. The difference is **what the work is checked against**:

- **BMad Loop** checks the _outcome of a story_. Something changed, the spec and the board say done, your verify commands pass, and a second session reviewed it. What should change is decided inside the dev session, which plans the story's spec as it goes. Worktrees and sandboxing are options.
- **phax** checks a _change against a plan approved beforehand_. Each phase declares its files and its gate runs, and then the plan is reconciled file by file against the diff, with every deviation surfaced. The worktree and the provider's sandbox are the default.

So BMad Loop is closer to an **unattended sprint runner for a BMAD backlog**:
it works through stories, sets aside the one that does not converge and keeps
a ledger of what is left; phax is **verified delegation** of one approved
change, closer to a build system with CI-style gates for agent work.

## Where BMad Loop is ahead today

- It drives six agent CLIs, which are claude, codex, gemini, copilot, antigravity and opencode, and it takes a new one as a TOML profile. phax drives three.
- Runs launched from its TUI are detached processes that survive the TUI's exit, and `bmad-loop attach` joins a live session. `phax run` holds the terminal.
- It has a TUI dashboard, with runs, the board, the ledger, the journal and a policy editor. phax has no UI.
- One run works through a backlog, and it can defer a story that exhausts its attempts. A phax run executes one plan, and it stops at the phase whose gate stays red.
- It builds deferred work, because `sweep` runs the buildable ledger entries through the same loop. phax records a deferred finding and stops there.
- A token budget can end a runaway session, with `session_budget_mode = "enforce"`. phax measures and estimates cost, but it enforces no budget.
- A review session can run before every story's commit. phax's automated compliance and code reviews run once per run, at review.
- It documents Windows through WSL and an experimental native backend. phax ships macOS and Linux binaries only.
- It is an official module of BMAD-METHOD, which has about 55,700 stars. phax is a single-maintainer project.

## When each fits

- **BMad Loop** fits if you already plan with BMAD-METHOD and want its sprint board built story by story while you are away. It runs on the agent CLI of your choice, with your tests before each commit and a dashboard to watch it.
- **phax** fits if you want the change held to a plan that you approved. It gives you isolation and a sandbox by default, files reconciled against the plan, findings with a fate, a pull request and records in Git. In other words, you trade the breadth of agents and backlog automation for a tighter contract per change.

## Two things worth noting

1. **They are composable one level up, not side by side.** BMad Loop and phax
   fill the same slot — the program that starts the agent and checks its work —
   so a given change goes through one or the other. BMAD-METHOD is the part
   that composes: its README says you can _"carry its briefs, specifications,
   and architecture into your existing delivery workflow"_, and a BMAD brief
   can be the source of a phax spec and plan. phax does not read a BMAD sprint
   board or story file.
2. **Relative to Spec Kit and OpenSpec**, which [`spec-kit-vs-phax.md`](./spec-kit-vs-phax.md) and [`openspec-vs-phax.md`](./openspec-vs-phax.md) compare with phax, BMAD-METHOD sits where they do, with skills and artifacts driven from inside your agent. BMad Loop is a separate program that runs your own commands before each commit and never takes the model's word for "done". So of the tools compared here, it is the nearest to phax.
