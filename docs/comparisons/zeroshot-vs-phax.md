# zeroshot vs. phax

> This page compares zeroshot and phax side by side. It was last checked on 2026-11-25 against zeroshot v17.1.1, dated 2026-11-22, and phax 0.43.0. For zeroshot, the sources are its website ([zeroshot.sh](https://zeroshot.sh)), its [review-loop benchmark post](https://zeroshot.sh/blog/review-loop/), and the [README](https://github.com/the-open-engine/zeroshot/blob/v17.1.1/README.md) and [`docs/`](https://github.com/the-open-engine/zeroshot/tree/v17.1.1/docs) of `the-open-engine/zeroshot` at that tag.

## The one-line difference

**zeroshot sends one task through a graph of agents that you design, where
separate agent sessions review the work and the graph, not the agent, decides
what happens after each verdict.** phax is verified delegation: it runs an
approved plan phase by phase, each phase in its own Git worktree, and a phase
commits only when your project's own commands exit green and its files are
reconciled with the plan. Both start the agent themselves, and neither lets the
agent that wrote the code be the one that says it works; they differ in who
judges by default: a second agent, or your project's checks.

## What zeroshot is, concretely

You install zeroshot with `npm install -g @the-open-engine-company/zeroshot`. The npm package wraps a Rust executable, which runs on Linux and macOS on x64 and arm64, and on Windows on x64. The package also adds four skills, for Claude Code, Codex, GitHub Copilot and Pi. Its README opens with _"A multi-agent orchestration engine that keeps coding agents from grading their own work"_, because _"The agent that wrote the code shouldn't be the one that says it works"_. You drive zeroshot from your agent, as in _"use zeroshot to let users export their data as CSV"_, or with `zeroshot run`.

A run takes a title, a graph, an input and a runtime plan. A **graph** is a JSON file whose `step` and `verifier` nodes are grouped by `seq`, `choice`, `par`, `loop` and `map`. The runtime plan gives each node its agent CLI, provider, model and effort, and zeroshot _"keeps no model catalog"_. The built-in `software-change` graph has one worker, and an acceptance review and a code review that run side by side. After them come a bounded repair loop and then Git delivery. Delivery is `--delivery none`, `--push`, `--pr`, or `--ship` to merge, on GitHub, GitHub Enterprise or GitLab. Its docs say which checks belong to a program ([How execution works](https://github.com/the-open-engine/zeroshot/blob/v17.1.1/docs/concepts/execution.md)):

- _"The engine enforces the order, routes and retry limits."_ A graph is checked before it runs, and _"Agents cannot add steps or increase retry limits."_
- _"Agent steps and verifiers are model judgement."_ Each reviewer returns a verdict from an enum, and the graph routes on that verdict.
- A step can instead run a script that you own. This works in local runs only, and a non-zero exit counts as an error. Also, _"delivery waits on your CI and required checks and cannot override them"_.

For larger work, the `zeroshot-plan` skill writes a [plan](https://github.com/the-open-engine/zeroshot/blob/v17.1.1/docs/guides/planning.md) to `.zeroshot/plans/<id>.md`, which Git ignores unless you choose otherwise. A plan has a status, which is `new`, `needs-input` or `ready`. It also has a `base_commit`, and `AC-n` acceptance criteria that each name a `Check:`. The plan's sections become the task of a run, and that run's _"verifiers judge the result against the criteria"_.

A local run works in your folder, since _"Local agents edit this workspace as your user"_ ([Targets](https://github.com/the-open-engine/zeroshot/blob/v17.1.1/docs/concepts/targets.md)). The `--worktree` option moves the run to a separate worktree, which zeroshot keeps afterwards. Reviewers share the workspace, and _"their instruction not to edit reviewed files is not filesystem isolation"_. When no permission policy is configured, _"zeroshot may add permission-bypass flags"_. A Docker target that you host, or the hosted zeroshot Platform, runs an exact committed revision instead.

Each run has a SQLite ledger. The `status` and `list` commands answer JSON, and `run --detach` returns once the run is submitted. The `watch` and `logs` commands stream events that you can resume, and `zeroshot ui` replays the input, output and logs of each node on a timeline. zeroshot is MIT-licensed and sends no telemetry, and it is free to run locally on your agent subscriptions. The Open Engine Company publishes it and runs the Platform. The repository dates from 2025-12-25, and it has 2,227 stars and 215 forks. zeroshot's own benchmark post reports that a smaller model in a build-and-check loop passed 69.5% of hidden tests, while a larger model's single shot passed 65.6%. The comparison covered 20 tasks with one model family, and those figures are zeroshot's own.

## What phax is, concretely

phax is a compiled CLI, made of a Node launcher and a Deno-compiled binary, and written with Effect and TypeScript. It **drives** an AI coding agent through isolated, gated phases. That agent is Claude Code by default, and it can be Codex or Mistral Vibe once you enable them. You write a spec and a `plan.md`, either with the bundled skills or headlessly with `phax artifact new spec|plan --headless --brief`. You then decide their open questions on the record and approve them. `phax run` refuses a plan that is not Approved or that has gone Stale. Otherwise it executes each phase in its **own git worktree**, and after each phase it runs your **gate profile**, which holds your typecheck, tests and lint, with a same-session fix loop. It also reconciles the planned files against the actual diff. A plan can put [acceptance tests](../acceptance-phases.md) first, so that one phase writes them and a later phase must pass them unchanged.

The run stops at `review_open`, with a review handoff and an optional GitHub PR. It can also include an optional compliance review and code review, and each of their [findings](../findings.md) gets an id and a fate. When records are turned on, every phase leaves its gate results, reconciliation, diff and handoff on a `phax/records/v1` branch. Every run keeps a cost ledger, and [`phax plans estimate`](../plan-estimate.md) prices a plan before it runs. Every command answers JSON with a schema under `--json`. phax _is_ the runtime, and it spawns the agent headlessly, in the foreground, one phase after another.

## Side-by-side

| Axis | zeroshot | phax |
| --- | --- | --- |
| **What it is** | A graph engine for agent work: a Rust CLI, skills for four agents, a browser UI, a JSON-RPC API | A compiled CLI that drives the agent through an approved plan |
| **Unit of work** | One task (a sentence, or a plan's sections) sent through a graph | One approved plan, run phase by phase |
| **Runtime** | zeroshot is the runtime; it starts the agent CLI bound to each node | phax is the runtime; it spawns the agent headlessly |
| **Rigor** | The engine enforces order, routes and retry limits; what a node decides is "model judgement" unless you bind a script step | **Mechanical** gate profile (your real `pnpm test`/lint/build) after every phase + same-session fix loop, explicit state machine |
| **Verification** | Independent reviewer agents (acceptance review, code review) return verdicts; CI and required checks at delivery; script steps and a delivery check command if you add them | Deterministic plan↔diff **file reconciliation**, per-gate verified surfaces, acceptance tests written first and judged twice, compliance review, protected paths |
| **Findings** | Reviewer feedback goes back to the worker inside the loop; the `code-review` template posts its findings in one PR comment | Every review finding gets an id (`C1`, `F2`) and a recorded fate: fixed, dismissed or deferred |
| **Git** | Works in your checkout by default, `--worktree` on request; delivery pushes, opens a PR or MR, or merges (`--ship`) | Worktree per phase, chained phase branches, planned commit messages with trailers, built-in `publish-pr`; merging stays yours |
| **Isolation/Safety** | Local agents "edit this workspace as your user"; reviewers share it; may add permission-bypass flags when no policy is set; Docker or Platform targets for contained runs | Secure-by-default: provider-native filesystem jail, command allowlist, no MCP, routing that skips providers unable to enforce the mode. No container or VM mode |
| **Model choice** | Agent CLI, provider, model and effort per node; "keeps no model catalog" | Model + effort per phase from a versioned catalog, provider priority and fallback, owner-set assignment bounds |
| **Parallelism** | `par` and `map` groups run nodes concurrently in one shared workspace | Phases run in sequence; separate runs can run side by side once `plans overlap` clears them |
| **Detached runs** | `run --detach`; `watch` and `logs` resume the event stream; `steer`, `suspend`, `resume` | `phax run` stays in the foreground (`--verbose` prints its events); `resume` continues a stopped run |
| **Records** | One SQLite ledger per local run, replayed in `zeroshot ui` | Per-phase records on a Git branch (`phax/records/v1`); `records explain <commit>` gives a commit back its prompt, gates and handoff |
| **Cost** | Token totals per run (`metadata.tokenUsage`) | Cost ledger per run in API-list dollars (Claude Code invocations); `plans estimate` before the run |
| **Multi-plan work** | Plans linked by `depends_on`; stacks of dependent runs on hosted targets only | `plans overlap` / `plans status` / `plans lint` / `adjust-plan`: parallel-safety, staleness, drift after a landed run |
| **Artifact lifecycle** | Plan `status` `new` / `needs-input` / `ready`, a `base_commit` to tell when it is stale; starting the run is the decision to build it | Draft → Approved → Stale → Completed/Abandoned (`phax artifact`), auto-committed, approvals recorded against a baseline; an unapproved plan is refused |
| **Authoring** | Inside your agent: `zeroshot-plan` for the plan, `zeroshot-graph-design` for the graph | Inside your agent with the `phax-spec`/`phax-planning` skills, or headlessly (`artifact new --headless`, experimental) |
| **Agents** | Claude Code, Codex, Copilot CLI, Pi; contributed adapters for OpenCode and Hermes | Claude Code (default), Codex, Mistral Vibe |
| **Interface for an agent caller** | Skills, JSON from `status` and `list`, NDJSON event streams, JSON-RPC + OpenRPC, Python SDK, a plugin with an MCP connection to Platform | `--json` on every command with a published schema, documented exit codes, `phax --usage`, installable skills ([Delegating from an agent](../delegating.md)) |
| **Hosted** | zeroshot Platform; a Docker target you host yourself | None — local only; state under `~/.phax/` |
| **Footprint** | MIT; npm package around a Rust binary; Linux, macOS and Windows; no telemetry; published by a company; first releases December 2025, now v17 | Apache-2.0; npm launcher that downloads a binary; macOS and Linux; GitHub only for pull requests; single-maintainer, pre-1.0 project (0.43.0) |

## The key distinction

The two tools start from the same observation, in nearly the same words, which is that the agent that did the work should not be the one that calls it done. Both take the sequencing away from the agent. The difference is **who judges, and what the judgment leaves behind**:

- In **zeroshot**, the judge is another agent session, which you can bind to another vendor's model, and the graph routes on its verdict. Deterministic checks sit where you add them, as a script step in a local run or as your CI and required checks at delivery. The process is yours to design, node by node.
- In **phax**, the judge is your project's commands, which phax runs after every phase. A red gate goes back to the same session, and a phase cannot change the files that you list as protected. Every file is also accounted for against the plan. Model judgment, in the form of the compliance review and the code review, comes after that, at review, and each finding keeps an id and a fate. The process is fixed, and what varies is the plan.

So zeroshot is closer to a **programmable review loop for coding agents**, a
graph you shape around any task; phax is **verified delegation**, closer to a
build system with CI-style gates for an approved plan.

## Where zeroshot is ahead today

- **Detached runs.** `zeroshot run --detach` returns once the run is submitted, and `watch` and `logs` resume the event stream. `phax run` stays in the foreground.
- **Parallel work inside a run.** The `par` and `map` groups run nodes at the same time. phax runs its phases one after another.
- **Steering.** `zeroshot steer RUN_ID` sends a message to a running agent, and `suspend` stops a run at its next checkpoint. phax cannot send a message to a running phase. Its stops are either declared by the plan or chosen when the run starts, with `--hold`.
- **A UI.** `zeroshot ui` shows a run live in the browser, and it replays a finished one. phax has no UI.
- **Review inside the loop.** When a reviewer rejects the work, zeroshot sends it back to the worker. phax runs its compliance and code reviews once the run reaches review, and fixing a finding is a command that someone runs.
- **One task, no plan.** A single sentence starts a run. phax runs only an approved plan.
- **A process you edit.** A JSON graph sets who writes, who reviews and where failures loop back. phax's sequence is not configurable.
- **More agent CLIs and providers.** zeroshot drives Copilot CLI and Pi, and contributed adapters drive OpenCode and Hermes. They run over OpenAI, Anthropic, OpenRouter, Bedrock, Foundry or your own endpoint. phax drives three agent CLIs.
- **Delivery through merge.** `--pr` waits for CI and addresses the feedback on the pull request, and `--ship` then merges it. GitLab and GitHub Enterprise are supported. phax opens a GitHub pull request and stops there.
- **Windows.** zeroshot ships a build for Windows on x64. phax runs on macOS and Linux.
- **Hosted and self-hosted targets.** zeroshot has a Docker target and zeroshot Platform, and the Platform supports stacked pull requests. phax is local only.
- **An API and an SDK.** zeroshot has a JSON-RPC API with an OpenRPC spec, and a Python SDK. phax's interface is its CLI and the JSON that it answers.
- **Memory across runs.** Active Memory is on by default, and it gives agents lessons from earlier runs. phax keeps records, but it does not feed them back.
- **Adoption and backing.** zeroshot has 2,227 stars and 215 forks, and a company behind it. phax has a single maintainer.

## When each fits

- **zeroshot** fits if you want to hand single tasks or small plans to a review loop that you can reshape. Agents from several vendors check each other, you can detach, watch and steer a run, and delivery can go through to a merge behind your CI.
- **phax** fits if you want each step of a larger, approved change to pass your own commands before the next step starts. Each step runs in an isolated worktree, and you get a file-by-file account of the plan against the diff and a history in Git. In other words, you trade agent breadth, parallelism and a UI for enforcement and records.

## Two things worth noting

1. **They are composable only at the edges.** Both start the agent themselves,
   so neither runs inside the other as it stands. Two seams exist: a zeroshot
   plan's `AC-n` criteria and their `Check:` commands map onto a phax spec's
   acceptance criteria and a gate profile, and a zeroshot script step runs any
   program you own that answers JSON. Neither tool documents the pairing.
2. **Relative to Spec Kit and OpenSpec**, which [`spec-kit-vs-phax.md`](./spec-kit-vs-phax.md) and [`openspec-vs-phax.md`](./openspec-vs-phax.md) compare with phax, those two structure the conversation inside your agent, and by default a person or a model checks the code. zeroshot and phax both sit one level down, which means that they start the agent, fix the order of the steps and decide what counts as done.
