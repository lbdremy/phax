# Goose vs. phax

> This page compares Goose and phax side by side. It was last checked on 2026-11-25 against phax 0.43.0 and Goose v1.61.0, dated 2026-11-25. For Goose, the sources are its README and the docs sources under `documentation/docs/` in [`aaif-goose/goose`](https://github.com/aaif-goose/goose), which was formerly `block/goose`. Those docs are published at [goose-docs.ai](https://goose-docs.ai), and the pages read most closely are the [recipe reference](https://goose-docs.ai/docs/guides/recipes/recipe-reference) and the [subrecipes](https://goose-docs.ai/docs/guides/recipes/subrecipes) guide.

## The one-line difference

**Goose is a general-purpose agent: it is the program that reads your code and
changes it, and one of its recipes can carry shell checks that must exit 0,
with a bounded number of retries. phax is verified delegation: it is not an
agent, and it drives other vendors' agents (Claude Code, Codex, Mistral Vibe)
through a fixed sequence of gated phases.** The two are not the same kind of
tool, and phax does not drive Goose. The comparison that holds is narrower: a
recipe whose author declared checks, against a plan whose every phase must
pass the project's gate before it commits.

## What Goose is, concretely

You install the desktop app, which runs on macOS, Linux and Windows, or you install the CLI with `brew install block-goose-cli` or an install script. Then you configure a model provider and start a session. Its README says that _"goose is a general-purpose agent for coding, research, writing, automation, and data analysis."_ It connects tools through MCP extensions. It can load local models in-process, or it can connect to _"over 85 providers"_. It can also be the agent behind another application, over the Agent Client Protocol with `goose acp`. Goose is _"part of the Agentic AI Foundation (AAIF) at the Linux Foundation"_.

A [recipe](https://goose-docs.ai/docs/guides/recipes/recipe-reference) is a YAML or JSON file. The docs describe recipes as _"reusable goose configurations that package up instructions and settings so the setup can be easily shared and launched by others"_. You write a recipe by hand, or you fill it in from the desktop app. The first command below runs a recipe, and the second validates one:

```bash
goose run --recipe recipe.yaml --params environment=production --params region=us-west-2
goose recipe validate my-recipe.yaml
```

A recipe has the fields `instructions`, `prompt`, `parameters`, `extensions` and `settings`, and `settings` holds the provider and model for the recipe. Three more fields matter for this comparison:

- **`retry`** _"enables recipes to automatically retry execution if success criteria are not met."_ Its `checks` are shell commands that _"must exit with code 0 for success"_, and they run after the agent finishes. Only shell checks exist, since the docs say _"currently only "shell" is supported"_. If a check fails and attempts remain, goose runs the optional `on_failure` command and clears the conversation, which the docs describe as _"Reset the agent's message history to initial state"_. Then it starts again, up to `max_retries`.
- **`response`** holds a `json_schema`, with which a recipe can _"enforce a final structured JSON output"_.
- **`sub_recipes`** become tools, because _"goose generates a tool for each subrecipe"_, and the agent calls them. Each sub-recipe runs _"in a separate session with its own context"_, and sub-recipes cannot be nested. Several of them can run in parallel, across up to 10 workers. _"Subrecipes are an experimental feature in active development."_

`goose run` exits when the task is complete, and it can answer as `json` or `stream-json`. A recipe can also run on a cron schedule, with `goose schedule add`. What the agent may do is set by a [permission mode](https://goose-docs.ai/docs/guides/managing-tools/goose-permissions), and the docs say that _"`Autonomous Mode` is applied by default."_ Sessions are kept in a local SQLite database. The recipe pages that were read describe no Git worktree, branch, commit or pull request that goose makes around a recipe run.

Goose is Apache-2.0 and free. You pay your model provider, or you use a Claude Code or Codex subscription through its [ACP providers](https://goose-docs.ai/docs/guides/acp-providers). The repository dates from 2024-08-23, and it has 56,970 stars and 6,666 forks. It published four releases between 2026-11-17 and 2026-11-25.

## What phax is, concretely

phax is a compiled CLI, made of a Node launcher and a Deno-compiled binary, and written with Effect and TypeScript. It **drives** an AI coding agent through isolated, gated phases. That agent is Claude Code by default, and it can be Codex or Mistral Vibe once you enable them. You write a spec and a `plan.md`, either with the bundled skills or headlessly with `phax artifact new spec|plan --headless --brief`. Then you decide their open questions on the record, and you approve them. `phax run` refuses a plan that is not Approved or that has gone Stale. Otherwise it executes each phase in its **own Git worktree**, and it runs your project's **gate profile** after each phase, with a same-session fix loop. A phase commits only when its gate is green, and phax reconciles the planned files against the actual diff.

A plan can declare an [acceptance phase](../acceptance-phases.md), whose tests a later phase must pass without rewriting them. A plan can also declare a stop for a person, either as an interactive phase or with `--hold` at run time. The run ends at review, with its last phase open. At that point phax can run a compliance review against the plan and a code review, which are both optional, and each of their [findings](../findings.md) gets an id and a fate. It can also open a GitHub pull request, which is optional too. Every run keeps a cost ledger. When records are turned on, every phase leaves its gates, reconciliation, diff and handoff on a `phax/records/v1` branch. Every command answers JSON with a schema under `--json`. phax _is_ the runtime, and it spawns the agent headlessly.

## Side-by-side

| Axis                              | Goose                                                                                                                                                                 | phax                                                                                                                                                                                                               |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **What it is**                    | An AI agent (desktop app and CLI) with recipes: reusable, parameterised session set-ups                                                                               | A compiled CLI that drives another vendor's agent through a plan's phases                                                                                                                                          |
| **Runtime**                       | goose is the agent: its own model loop and tools; it can also front Claude Code, Codex or Amp as ACP providers                                                        | phax is the runtime around a vendor's agent CLI, which it spawns headlessly; it has no model loop of its own                                                                                                       |
| **Unit of work**                  | A recipe run: one session, which may call sub-recipes as tools                                                                                                        | A run of an approved plan: phases in order, each its own session, worktree and commit                                                                                                                              |
| **Sequencing**                    | The agent, following the recipe's instructions; it decides when to call a sub-recipe                                                                                  | Plain code: the plan's order, an explicit state machine                                                                                                                                                            |
| **Rigor**                         | Opt-in per recipe: `retry.checks` shell commands that _"must exit with code 0"_, `max_retries`; a failed attempt starts again with the message history reset          | **Mechanical** gate profile (your `pnpm test`/lint/build) after every phase of every plan; a red gate goes back to the same session                                                                                |
| **Git**                           | None described around a recipe run in the pages read; the agent can run Git like any other command                                                                    | Worktree per phase, chained phase branches, planned commit messages with run trailers, built-in `publish-pr`                                                                                                       |
| **Verification**                  | The declared shell checks, once the agent has finished; `response.json_schema` validates the shape of the final answer                                                | Plan↔diff **file reconciliation**, per-gate verified surfaces, acceptance tests judged by a provider you configure, compliance review, code review                                                                 |
| **Isolation/Safety**              | Permission modes (autonomous by default), per-tool permissions, prompt-injection detection, an adversary reviewer mode; sub-recipe isolation is of conversation state | The provider's own sandbox limits files to the worktree (an OS sandbox only with Codex), command allowlist, no MCP, protected paths; `isolated` mode is refused today                                              |
| **Model choice**                  | Per recipe (`settings.goose_provider`, `goose_model`); _"over 85 providers"_, local models in-process                                                                 | A versioned model catalog, model + effort per phase, provider priority and fallback, owner-set assignment bounds; three providers                                                                                  |
| **Parallelism**                   | Sub-recipes in parallel across up to 10 workers (experimental); subagents                                                                                             | None inside a run: phases run one after another. Separate runs can go side by side when `phax plans overlap` reports disjoint files                                                                                |
| **Scheduled and detached runs**   | Recipes on a cron schedule (`goose schedule add`)                                                                                                                     | Neither: `phax run` holds the calling shell until the run stops, and nothing starts a run on a schedule; `phax resume` continues a stopped run                                                                     |
| **Multi-plan work**               | Nothing in the pages read relates one recipe's files to another's                                                                                                     | `plans overlap` / `plans status` / `plans lint` / `adjust-plan`: parallel-safety, staleness, drift after a landed run                                                                                              |
| **Artifact lifecycle**            | Recipes are files you share (deeplinks, a GitHub recipe repository); `goose recipe validate`; no approval status                                                      | Draft → Approved → Stale → Completed/Abandoned (`phax artifact`), auto-committed, approvals recorded against a baseline and a named approver                                                                       |
| **Authoring**                     | Write the YAML or JSON file, or fill in the recipe form of the desktop app                                                                                            | Spec and plan written inside your agent with the `phax-spec`/`phax-planning` skills, or headlessly (experimental); `plans lint` with no model                                                                      |
| **Agents**                        | Itself; or ACP agents (Claude Code, Codex, Amp) used as providers                                                                                                     | Claude Code (default), Codex, Mistral Vibe                                                                                                                                                                         |
| **Records**                       | Sessions in a local SQLite database, exportable as JSON or Markdown                                                                                                   | Per-phase commits, plus a `phax/records/v1` Git branch (opt-in): manifest, gate results, reconciliation, diff, handoff, optional transcript                                                                        |
| **Findings**                      | No finding ids or fates in the pages read                                                                                                                             | phax numbers each review finding; each ends fixed by a commit, dismissed with a reason or deferred, on the record                                                                                                  |
| **Cost**                          | Desktop cost tracking: an estimated session cost from public prices, by model                                                                                         | A cost ledger per run (Claude Code invocations only); `phax plans estimate` before a run, from this machine's past runs                                                                                            |
| **Interface for an agent caller** | `goose run --output-format json` or `stream-json`; the recipe's own `response.json_schema`; an ACP server (`goose acp`)                                               | `--json` on every command with a published schema, `--json-schema` contracts, documented exit codes; no server, no event stream                                                                                    |
| **Hosted**                        | None in the pages read — a local app and CLI                                                                                                                          | None — local only; state under `~/.phax/`                                                                                                                                                                          |
| **Footprint**                     | Desktop app and CLI on macOS, Linux and Windows; Apache-2.0; a Linux Foundation (AAIF) project; anonymous usage data only if you opt in                               | npm launcher that downloads a binary; local only; three providers (Claude Code by default; Codex and Mistral Vibe once enabled); macOS and Linux; GitHub for pull requests; Apache-2.0; single maintainer, pre-1.0 |

## The key distinction

Both can let a shell command's exit code decide whether work is done, instead of the model's word. The difference is **what the check is attached to, and who sequences the work**:

- **Goose** attaches the check to a recipe, when the recipe's author writes a `retry` block, so a recipe without one has no check. The checks run once the agent has finished. When one fails, the recipe starts again from a clean history, up to `max_retries`. Inside the run, the agent sequences its own work, which includes deciding which sub-recipe to call and when.
- **phax** attaches the check to the project. The gate profile in `phax.json` runs after every phase of every plan, and when it fails, the failure goes back to the same session, which fixes its own work. The order of the work is the plan's, and code holds it. Each phase has its own worktree, and phax reconciles the files that the phase changed with the files that it planned.

So Goose is closer to a **general agent with reusable task definitions that
can carry their own pass conditions**; phax is not an agent but **verified
delegation**: the fixed, gated sequence that other vendors' agents are driven
through.

## Where Goose is ahead today

- It is the agent, so one install brings the model loop, the tools and the recipes. phax needs a vendor's agent CLI on your `$PATH`.
- It reaches more models, with _"over 85 providers"_ and local models loaded in-process. phax drives three vendor CLIs.
- It brings tools through MCP extensions. A phax run in its default mode has no MCP.
- It has a desktop app, and it supports Windows. phax is a CLI for macOS and Linux.
- One file is enough, because a recipe runs with one command, on any task, such as research, writing or data analysis. phax runs changes to a Git repository, from an approved plan.
- It runs sub-recipes in parallel, across up to 10 workers, as an experimental feature, and it has subagents. phax runs phases one after another.
- It runs recipes on a cron schedule, with `goose schedule add`. Nothing starts a phax run on a schedule.
- It has an ACP server, `goose acp`, so another application can use goose as its agent. phax has no server.
- It has wider adoption and a governance body. On 2026-11-25 it had 56,970 GitHub stars and 6,666 forks, and it sits under the Linux Foundation's AAIF. phax is a single-maintainer project.

## When each fits

- **Goose** fits if you want one agent for many kinds of work, on the model of your choice, with MCP tools and a desktop app. It also gives you reusable recipes, and you can close some of them with shell checks and a retry bound.
- **phax** fits if the work is a code change that you want to hand to Claude Code, Codex or Mistral Vibe and get back checked. Every phase sits behind your project's gate in its own worktree, the files are reconciled against the plan, the findings get a fate, and the history stays in Git. You trade the agent's breadth, its tools and its parallelism for that.

## Two things worth noting

1. **They are composable, in one direction.** phax is built to be called by an
   agent as well as by a person: every command answers JSON, and
   [Delegating from an agent](../delegating.md) lists the sequence. Goose runs
   shell commands, so a Goose session can hand a code change to phax and read
   the outcome, the compliance verdict and each finding's fate. The reverse
   does not exist: phax cannot run Goose as the agent of a phase. This pairing
   has not been tried for this page.
2. **Relative to Spec Kit and OpenSpec**, which [`spec-kit-vs-phax.md`](./spec-kit-vs-phax.md) and [`openspec-vs-phax.md`](./openspec-vs-phax.md) compare with phax, the two of them are spec layers that run inside an agent, and Goose is that kind of program. A recipe is not a spec, because it packages a session's instructions, tools and settings, while a spec states what to build. A recipe's `retry` checks are nearest to the `shell` steps of a Spec Kit workflow, since each is a command that the author adds.
