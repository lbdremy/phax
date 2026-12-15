# phax

[![CI](https://github.com/lbdremy/phax/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/lbdremy/phax/actions/workflows/ci.yml)
[![Security](https://github.com/lbdremy/phax/actions/workflows/security.yml/badge.svg?branch=main)](https://github.com/lbdremy/phax/actions/workflows/security.yml)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/lbdremy/phax/badge)](https://scorecard.dev/viewer/?uri=github.com/lbdremy/phax)

phax is verified delegation for AI coding agents: hand work to Claude Code, OpenAI Codex or Mistral Vibe and get back facts, not claims. Every phase passed your checks, every file is accounted for, every finding has a fate, and the history stays in Git.

**Documentation:** [docs.phax.run](https://docs.phax.run) · **npm:** [`@lbdremy/phax`](https://www.npmjs.com/package/@lbdremy/phax)

You hand phax a change in two documents. The **spec** says what to build, and the **plan** says how to build it, phase by phase. phax drives the agent you pick through the plan. It gives you back a change in which a program checked every step, rather than one that a model vouches for. Sequencing, gates, retries and state are all plain code in phax, so the agent is the only part that is not deterministic.

- **Author.** Specs and plans carry a status and an approval. Your agent writes them with phax's skills, or phax drafts them in a headless session from a short brief. Their open questions are decided on the record. Before a plan runs, phax lints it, estimates it and checks it for overlap with the other plans.
- **Run.** Each phase runs in its own Git worktree. It commits only when your project's gates pass, which are checks such as its typecheck, its tests and its linter. When a gate fails, the failure goes back to the same agent session. Every phase also declares the files it means to create and edit, and phax reconciles that list with the diff, so it finds what was planned but not done and what was done but not planned. The agent justifies each of these deviations by path in its handoff, through `phax handoff`. phax then checks that every deviation is covered.
- **Review.** The run stops at review, with its last phase still open. A compliance review reads the change against the plan, and a code review raises findings. Every finding gets a fate. It is either fixed by a commit, dismissed with a reason or deferred to a file. The pull request explains itself.
- **Keep.** Every phase leaves a record on the `phax/records/v1` branch, which holds its gates, its reconciliation and its handoff. Every run also leaves a cost ledger. `phax records explain <commit>` takes the commit of a phase and gives back its prompt, its gates and its handoff.

The one who delegates can be a person or another agent. Under `--json`, every command answers in JSON that has a schema. So an agent that hands a change to phax can read the outcome, the compliance verdict and the fate of each finding, instead of trusting another agent when it says "done". See [Delegating from an agent](docs/delegating.md).

```
spec ──decide, approve──▶ plan ──lint, approve──▶ run: phase-01 ─gate─▶ … ─gate─▶ review: compliance, findings ──▶ pull request
```

**How phax compares.** Spec-driven tools such as GitHub Spec Kit and OpenSpec share the idea of going from a spec to a plan to the implementation, and they work with dozens of agents. But by default, what checks the code in those tools is a person's review or a model's judgment. phax is verified delegation instead. It starts the agent itself and runs each phase in an isolated worktree. It moves on only when your real checks exit green, and it reconciles the plan with the diff, file by file. phax gives up breadth of agents in exchange for that enforcement. [GitHub Spec Kit vs. phax](docs/comparisons/spec-kit-vs-phax.md) and [OpenSpec vs. phax](docs/comparisons/openspec-vs-phax.md) compare them axis by axis. Pages of the same kind compare phax with [Claude Code](docs/comparisons/claude-code-vs-phax.md) and [Codex](docs/comparisons/codex-vs-phax.md), which phax drives, when they are used on their own. Others compare it with neighbouring tools: [Kiro](docs/comparisons/kiro-vs-phax.md), [BMad Loop](docs/comparisons/bmad-loop-vs-phax.md), [Archon](docs/comparisons/archon-vs-phax.md), [zeroshot](docs/comparisons/zeroshot-vs-phax.md), [Fabro](docs/comparisons/fabro-vs-phax.md), [Bernstein](docs/comparisons/bernstein-vs-phax.md), [Goose](docs/comparisons/goose-vs-phax.md) and [Entire](docs/comparisons/entire-vs-phax.md).

## Quickstart

Install phax and its skills, then set up your repository:

```bash
npm install -g @lbdremy/phax
cd my-project
phax init                               # writes phax.json: project name, gate commands
phax skills install --target claude     # phax-spec, phax-planning, phax-cli, phax-review and the decide skills
```

Write a spec, then a plan, and approve each of them. `phax artifact new` creates the file with its name and its status. You then fill the file in with your agent, which follows the `phax-spec` and `phax-planning` skills:

```bash
phax artifact new spec greet            # docs/specs/2610041200-greet.md, Draft
phax artifact approve docs/specs/2610041200-greet.md

phax artifact new plan greet --spec docs/specs/2610041200-greet.md --last
phax plans lint docs/plans/2610041201-greet-plan.md
phax artifact approve docs/plans/2610041201-greet-plan.md
```

Or let phax drive each authoring session from a short brief. Each session gives you back a committed draft. The first session drafts the spec, and the second drafts the plan from that spec:

```bash
phax artifact new spec greet --headless --brief spec-brief.md
phax artifact new plan greet --headless --brief plan-brief.md --spec docs/specs/2610041200-greet.md --last
```

Run the plan. Each phase runs, passes its gates and commits, and the last one stays open for you:

```bash
phax run --plan docs/plans/2610041201-greet-plan.md
# Run: my-project.greet
# Run "my-project.greet" reached review — 3 phase(s) complete.
```

Then review the run, open the pull request, and archive the run once the pull request is merged:

```bash
phax review-compliance greet            # check the work against the plan, phase by phase
phax review-code greet                  # an agent session primed to review the change with you
phax finding list greet                 # every finding of the reviews, with its fate
phax publish-pr greet                   # push the final branch, open the pull request
phax archive greet                      # after the merge
```

## Install

**With npm** (recommended). The package is a small launcher, which needs Node 22 or later. On its first run, it downloads the binary for your platform and caches it per version under `~/.phax/bin/<version>/`:

```bash
npm install -g @lbdremy/phax
# or without installing:
npx @lbdremy/phax --help
```

**As a binary.** Download the binary with its checksum from [GitHub Releases](https://github.com/lbdremy/phax/releases). The targets are `phax-darwin-arm64`, `phax-darwin-x64`, `phax-linux-x64` and `phax-linux-arm64`.

```bash
curl -LO https://github.com/lbdremy/phax/releases/latest/download/phax-darwin-arm64
curl -LO https://github.com/lbdremy/phax/releases/latest/download/phax-darwin-arm64.sha256
sha256sum --check phax-darwin-arm64.sha256
gh attestation verify phax-darwin-arm64 --repo lbdremy/phax   # built by phax's release workflow from the tag
chmod +x phax-darwin-arm64 && sudo mv phax-darwin-arm64 /usr/local/bin/phax
xattr -dr com.apple.quarantine /usr/local/bin/phax   # macOS: the binary is not notarized yet
```

**Two repositories.** You can keep specs and plans private and the code public. To do that, check out the code repository inside the process repository and link it with `"code": { "root": "code" }`. See [Process and code in two repositories](docs/code-repository.md).

**Upgrading.** See [Upgrading phax](docs/upgrading.md) for what to run after an upgrade, release by release.

**An agent.** phax drives an agent CLI, which must be on your `$PATH`. That CLI is `claude` for Claude Code, and optionally `codex` for OpenAI Codex or `vibe` for Mistral Vibe. Keep `claude` installed even if you prefer another provider, because phax falls back to it when the preferred one is missing or cannot meet the run's security mode.

**The skills.** phax ships the skills that your agent uses to write its documents, which are `phax-spec`, `phax-planning` and `phax-cli`. It also ships `phax-review`, which `phax review-code` follows, and three doctrine skills, `phax-decide-spec`, `phax-decide-plan` and `phax-decide-review`. `phax artifact decide` follows the first two doctrine skills when it decides the open questions of a spec or a plan.

```bash
phax skills install --target claude                 # or codex, or agent
phax skills install --target claude --scope user    # for every project, not just this one
```

**Shell completions** (optional). Completions need the [`usage` CLI](https://usage.jdx.dev/cli/), both to generate the script and when you press Tab. Run names complete live from your registry.

```bash
brew install usage
source <(phax completions bash)                                   # bash
phax completions zsh > "${fpath[1]}/_phax"                        # zsh
phax completions fish > ~/.config/fish/completions/phax.fish      # fish
phax completions nu | save --force ~/.config/nushell/completions/phax.nu   # nushell
phax completions powershell >> $PROFILE                           # powershell
```

If zsh has no completions directory on its `$fpath` yet, create one once:

```zsh
mkdir -p ~/.zsh/completions
phax completions zsh > ~/.zsh/completions/_phax
cat >> ~/.zshrc <<'RC'
fpath=(~/.zsh/completions $fpath)
autoload -Uz compinit && compinit
RC
exec zsh
```

## Concepts

**Spec and plan.** A spec says what to build and why. It holds the requirements, the acceptance criteria and the questions that are still open. A plan says how to build it, as an ordered list of phases. Each phase has its instructions, the files it will create and edit, the gate it must pass and its commit message. Both are Markdown files with a status in their frontmatter, and they live under `docs/specs/` and `docs/plans/`. phax calls them **artifacts**.

**Lifecycle.** An artifact moves through statuses, from `Draft` to `Approved` to `Completed`, or to `Abandoned` if the work is dropped. A plan can also be marked `Stale` when the ground it was approved on has changed, and `phax plans status` tells you when it has. `phax artifact` makes every transition and commits it. An approval records what the artifact was approved against, so phax can tell later whether the approval still holds. A run completes its plan on the run's own branch. It completes the plan's spec there too, but only when the plan says it is the spec's last (`completes-spec: true`) and no other live plan still needs the spec. So the merge lands the code and the completion together.

**Run and phase.** `phax run` turns an approved plan into a **run**. The run is named `<namespace>.<name>` after the plan's title, where the namespace is your project's `name` in `phax.json`. Each **phase** runs in its own Git worktree, on its own branch `phax/<name>--phase-NN`. That branch starts from the previous phase's branch, so the last phase's branch carries the whole change. A phase's prompt carries the plan's preamble, the phase's own section and an outline of every phase, which gives each phase's id, title and planned files to create and edit. The full plan is at `.phax-context/plan.md` in the phase's worktree.

**Gate.** A gate is your project's checks, declared once in `phax.json` as a gate profile. Each step of the profile runs either at every phase (`every-phase`) or only at the last one (`terminal`). Each step also records what it verifies, which is `local`, `structural` or `product`. When a gate fails, the same agent session gets the failure and tries to fix it before the phase gives up.

**Handoff and reconciliation.** After its gate passes, each phase hands back a structured document for the next one. The document says what the phase delivered, what it decided and why, and where its work is. phax prepares a draft, and the agent fills it in through `phax handoff`, where it justifies each deviation by path. phax checks that this coverage is exact. When phax refuses the draft, it resumes the session twice to correct it, and then records what is left as gaps. See [The phase handoff](docs/phase-handoff.md). phax also compares the files that the phase actually changed with the files it planned. Every gap goes into the next phase's prompt and into the final review.

**Review.** The last phase does not land anything. The run stops at `review_open` with a review handoff. If `phax.json` turns them on, the run also gets a compliance review of the work against the plan, a headless code review and a pull request. Every finding of those reviews gets an id, such as `C1` or `F2`, and a fate, which `phax finding fix`, `dismiss` or `defer` records. You take it from there.

**Records.** If you turn records on with `phax records init`, every phase leaves a record on the `phax/records/v1` branch, so a run's history outlives its worktrees. A record holds the phase's manifest, gate results, reconciliation, diff and handoff, and optionally the agent's transcript.

**State.** phax keeps its own state outside your repository, under `~/.phax/`. That state is the registry of runs, each run's folder, the worktrees and the locks. Your repository only holds the artifacts, and the records branch if you use one.

## Set up a project

`phax init` writes `phax.json` at the root of your repository. The file's `$schema` names the published `phax-config` format, which your editor reads to check the file. In a terminal, `phax init` asks a few questions, with answers pre-filled from your `package.json`. It asks for the project's name and its gate commands, whether to review and publish runs automatically, and whether to keep records. Without a terminal, it takes the detected defaults.

```bash
phax init            # asks, or takes the defaults when there is no terminal
phax init --yes      # takes the defaults
phax init --force    # reconfigures an existing phax.json
```

A `phax.json` looks like this:

```json
{
  "$schema": "https://docs.phax.run/schemas/phax-config/0.48.0.json",
  "name": "my-project",
  "commands": { "setup": ["pnpm install"] },
  "beforeGate": [],
  "gateProfiles": {
    "standard": {
      "protectedPaths": [],
      "beforeGate": [],
      "steps": [
        { "command": "pnpm typecheck", "surface": "local", "firing": "every-phase" },
        { "command": "pnpm test", "surface": "local", "firing": "every-phase" },
        { "command": "pnpm lint", "surface": "structural", "firing": "every-phase" },
        { "command": "pnpm build", "surface": "product", "firing": "terminal" }
      ]
    }
  },
  "protectedPaths": [".oxlintrc.json", "tsconfig.json"],
  "review": { "compliance": { "enabled": true } },
  "publish": { "auto": true, "remote": "origin", "baseBranch": "main" }
}
```

- **`name`** is the namespace of your runs, so a run is named `<name>.<run name>`.
- **`commands.setup`** runs in each phase's fresh worktree before the agent starts. **`commands.cleanup`** runs in the worktree once the phase has committed, to free space such as `node_modules` and build output.
- **`gateProfiles`** holds your checks. Each step has a `command`, a `firing` and a `surface`. The `firing` is `every-phase`, or `terminal` for the last phase only. The `surface` says what the step verifies, which is `local`, `structural` or `product`. phax records each step's surface and result, and the run's summary lists the surfaces that the run verified. A step can also return structured findings instead of a log, as [Extend phax](#extend-phax) explains. A step can also take an optional `input` key, whose only value is `"gate-request"`. With it, phax writes the phase's facts on the step's stdin, as [Gate request](#gate-request) explains.
- **`review.compliance`** and **`publish`** run a compliance review and open a pull request when a run reaches review. See [Review and land](#review-and-land). `review.code` sets the model for `phax review-code`, and `review.code.enabled` turns the headless code review on at the end of a run. `authoring.spec` and `authoring.plan` set the model for headless authoring.
- **`security.profile`** sets the default security mode, which is `secure` unless you say otherwise. See [Providers and security](#providers-and-security).
- **`agent.maxFixAttempts`** is how many times a failing gate goes back to the agent. It is 1 by default.
- **`fileReconciliation.mode`** is `report_only`, the default, or `warn`, which also logs each deviation from the planned files. In both modes, phax checks that the handoff covers the deviations.
- **`records`** is written by `phax init` or `phax records init`. See [Records](#records).
- **`protectedPaths`** lists the files whose change is the operator's decision, so no phase may create, change, delete or rename them. The `phax.json` that phax loads is protected too. The key is accepted in `phax.json` only, and `phax validate` lists the protected paths.

**Layers.** `phax.json` is the team's baseline, and two more files can add to it. The first is `config.json` in the [phax home](docs/phax-home.md), for your machine. It is `~/.phax/config.json` unless `PHAX_HOME` is set. The second is `phax.local.json`, which is gitignored, for you in this repository. Each of the two starts with `"$schema": "https://docs.phax.run/schemas/phax-user-overlay/0.48.0.json"`.

When the layers disagree on a scalar, the most personal value wins. An allowlist is the union of all layers, so a personal layer can add to the project's security baseline but can never remove from it. The allowlists are `security.filesystem.allowRead|allowWrite`, `security.agentCommands` and `security.mcp.allow`. Gate profiles merge by name.

**Check and upgrade.**

```bash
phax validate                          # check phax.json and its layers, no side effects
phax validate --plan phax-plan.json    # and an extracted plan
phax schema upgrade                    # after upgrading phax: stamp older layers, changing only $schema and version
```

## Specs and plans

### Create them

```bash
phax artifact new spec <slug>                     # docs/specs/<YYMMDDHHMM>-<slug>.md
phax artifact new plan <slug> --spec <spec path> --last  # docs/plans/<YYMMDDHHMM>-<slug>-plan.md
```

phax names the file from the current UTC minute and the slug, and gives it a `Draft` status. It refuses any other name, with exit 12. A plan carries its spec's slug and names the spec as its `source-spec`. You can leave `--spec` out when a plan has no spec. With `--spec`, say whether the plan is the spec's last, with `--last` or `--not-last`, as described below.

Then fill the file in with your agent. The `phax-spec` and `phax-planning` skills hold the formats, and they point at the right sections. For a spec, those are its requirements and acceptance criteria. For each phase of a plan, they are its instructions, the files it creates and edits, its gate and its commit. [`examples/hello-world/plan.md`](examples/hello-world/plan.md) is a small worked plan.

**One spec, several plans.** `--last` writes `completes-spec: true`, so the plan's run completes the spec. `--not-last` writes `completes-spec: false`, so the run leaves the spec live. Every plan of a spec except the last says `--not-last`. Here is a spec split across three plans:

```bash
phax artifact new plan greet-core --spec docs/specs/2610041200-greet.md --not-last   # plan 1 of 3
phax artifact new plan greet-cli  --spec docs/specs/2610041200-greet.md --not-last   # plan 2 of 3
phax artifact new plan greet-docs --spec docs/specs/2610041200-greet.md --last       # plan 3 of 3
```

Plan 1's frontmatter reads:

```markdown
---
status: Draft
source-spec: docs/specs/2610041200-greet.md
completes-spec: false
---
```

### Let phax write them

With `--headless`, phax runs the authoring session itself from a brief. It gives the agent the skill and the document's JSON Schema, and it accepts a valid document as the session's only output. phax renders that document to Markdown, keeps the document as a `.json` sidecar beside the Markdown, and commits both. A plan written this way is already extracted, so `phax run` never extracts it again. A plan document's test strategy is a list of test lines, with one line per guarantee. Each line gives four coordinates and an optional criterion id.

```bash
phax artifact new spec greet --headless --brief brief.md
phax artifact new plan greet --headless --brief brief.md --spec docs/specs/2610041200-greet.md --last
cat brief.md | phax artifact new spec greet --headless --brief -
```

```
authoring spec greet — claude-opus-5-5 / high
created docs/specs/2610041200-greet.md (Draft, headless)
sidecar docs/specs/2610041200-greet.json
commit a1b2c3d — docs(specs): draft greet
record authoring/2610041200-greet
```

`--model` and `--effort` choose the model. They come before `authoring.spec|plan` in `phax.json`, which comes before the catalog's default. The output's last line names the session's [record](#records). The command exits 5 when the session's output is not a valid document, 8 on a provider rate or usage limit, and 12 when the slug, the brief or `--spec` is wrong.

A document is refused when it is not JSON or when the document's schema refuses it. A refused document gets one retry, in which phax resumes the same session once, says what was refused, and asks for the whole document again. A warning names the refusal before the retry runs:

```
spec document refused — acceptanceCriteria[0].refs: is missing
  resuming the session once to ask for the whole document again
```

When the document is not JSON, the refusal names the parser's error and the position where parsing failed. If the retry's document is refused too, the authoring fails with exit 5 and names both refusals, and nothing is written. Rate and usage limits, provider errors and a failed commit are never retried. The record's `retry` field says whether a retry ran, as `none` or `retried`. The record keeps the retry's prompt and transcript beside those of the first answer.

`phax artifact schema spec|plan` prints the document's JSON Schema. `phax artifact schema verdicts` prints the JSON Schema of the verdicts file for `phax artifact decide --verdicts`. Headless authoring is experimental, so the two document formats may still change.

If you edit the Markdown of a headless document, edit its sidecar too. `phax artifact status` tells you whether the body is still the sidecar's rendering, and phax refuses to approve a document whose body has diverged.

### Check a plan

```bash
phax plans lint docs/plans/2610041201-greet-plan.md
phax plans overview <plan>   # its phases, planned files by architecture part, test lines and criterion coverage
phax plans estimate <plan>   # its API-list cost, and whether it fits your subscription windows now
```

`plans lint` is a read-only check, and no model takes part in it. It checks these parts of the plan:

- The plan's structure.
- Its planned files, against the working tree and against earlier phases.
- The commands it needs, against `phax.json`.
- Each phase's model and effort, against the catalog.
- Each phase's declaration lines. An interactive phase must not be the first or the last phase, and it must not directly follow another interactive phase. It plans no file to create or edit. An acceptance phase runs with a configured `acceptance` provider, and it is refused without one. A `**Model reason:**` line is an error, because the label is `**Assignment reason:**`.
- Each phase's test lines. A line off the format is an error, and so is an acceptance-loop line off an acceptance phase, an acceptance phase with no such line, and an unknown criterion id. A criterion of the source spec that no line covers is a warning.
- The findings of your [plan auditor](#extend-phax), if you have one.

It exits 1 on any error, and the warnings never fail it.

`plans overview` lays the plan out phase by phase. It shows each phase's model, effort and mode, the acceptance pair, the planned files under the architecture's parts, and the test lines. It also shows which acceptance criteria of the source spec have a test. No model reads the plan, and nothing is written. See [Reading a plan's overview](docs/plan-overview.md).

`plans estimate` gives the cost of each phase and of the run as P10/P50/P90, calibrated from this machine's cost ledgers. It also says whether the plan fits the Claude subscription windows that are left right now. See [Estimating a plan](docs/plan-estimate.md).

The structure check also reports a phase that is missing from the phase numbering. For example, here is a plan with phase-01 and phase-03 but no `## phase-02` heading:

```text
docs/plans/2610161201-greet-plan.md: 1 error, 0 warnings
error    structure  phase-02  no section for phase-02 in plan.md (expected a "## phase-02 — …" heading)
```

`phax run` and `phax resume` refuse a plan with a phase whose section they cannot find in plan.md. They look for the phase's `## phase-NN` heading or its `{#anchor}`. `phax run` refuses before the run is named. Both commands exit 11, and their refusal names the phase and `phax plans lint`.

### Decide open questions

A spec or a plan can leave questions open. Each open question has options, the loss that each option abandons, and a recommendation. `phax artifact decide` answers them with you, in an interactive Claude Code session:

```bash
phax artifact decide <path>                                  # framing F1–F5, then each open question
phax artifact decide <path> --question Q1                    # one question alone, open or arbitrated
phax artifact decide <path> --doctrine docs/doctrine.md      # add project rules after the skill
phax artifact decide <path> --model claude-sonnet-5-5 --effort medium
```

The agent raises five framing questions first. Then it presents the open questions, and you decide. When you exit, phax asks the session for the revised document, checks it and shows the body diff. It writes only what you accept, and it commits the artifact and its sidecar together. `--question` re-arbitrates one question and keeps the question's previous verdict in its history. To re-arbitrate a question of an Approved artifact, reopen the artifact first.

The session follows `phax-decide-spec` or `phax-decide-plan`. A copy of the skill in `.claude/skills/` replaces the bundled one, and `--doctrine` appends a file after the skill. Interactive decide needs a terminal and a Draft artifact. It runs on Claude Code only, with `claude-opus-5-5` at `high` by default, and it is refused inside a phase worktree. When records are on, every session leaves a decision record. [Deciding open questions](docs/arbitration.md) covers the flow.

When you already know your verdicts, write them in a file and pass it with `--verdicts <file|->`. `--by operator` then replaces the terminal, and `--json` prints the report as one object:

```bash
phax artifact decide <path> --verdicts verdicts.json --by operator
phax artifact schema verdicts                                # the file's JSON Schema
```

A headless writer records the verdicts and revises the body where a departing verdict implies it. The writer is `claude-sonnet-5-5` at `medium` by default, routed to a provider. A verdict that returns to the recommendation after a departure restores the body. When the departure named revised sections, the verdict names the sections it restores, and when the departure named none, it names none. Like every decide session, the writer runs read-only, and it runs on any provider. phax checks the writer's answer against the file and commits. It leaves the artifact Draft, so that you can read it before approving. `other` is a reserved choice on every question. See [Deciding from a verdicts file](docs/arbitration.md#deciding-from-a-verdicts-file).

**The approval lock.** While a spec or a plan has an open question, `phax artifact approve` refuses it with exit 12 and names `phax artifact decide`. Hand-authored artifacts are locked too. An artifact with no question section is approved as before.

### Revise a Draft

`phax artifact revise <path> --amendment amendment.md` changes a Draft that phax wrote headless. It works from a change request in prose, and `-` reads that request on stdin. One writer session returns the whole document, with the amendment carried wherever it applies. phax checks that every question stays as it was, and it commits the artifact and its sidecar with a `Revision-Id` trailer. It leaves the artifact Draft, so that you can read it before approving. From a script, pass `--by operator` or `--by machine:<grant>`. See [Revising a Draft](docs/revising-drafts.md).

### Move them through their lifecycle

| Command                                         | From                                                           | To                                            |
| ----------------------------------------------- | -------------------------------------------------------------- | --------------------------------------------- |
| `phax artifact approve [--by <arbiter>] <path>` | `Draft`; `Stale` (plan); `Approved` again to record a revision | `Approved`                                    |
| `phax artifact stale <path>`                    | `Approved` (plan)                                              | `Stale`                                       |
| `phax artifact reopen [--by <arbiter>] <path>`  | `Approved`; `Stale` (plan)                                     | `Draft`                                       |
| `phax artifact complete <path>`                 | `Approved`; `Stale` (plan)                                     | `Completed`                                   |
| `phax artifact abandon <path>`                  | `Draft`, `Approved`; `Stale` (plan)                            | `Abandoned`                                   |
| `phax artifact status <path>`                   | any                                                            | — prints the status and the legal transitions |

Each transition rewrites the status in the file's frontmatter and commits it on its own. A transition refuses when the files that it writes have uncommitted changes. `Completed` and `Abandoned` move the file and its sidecar into the folder's `archive/`.

Approving writes the artifact's own approval record file, `docs/specs/approvals/<spec>.json` or `docs/plans/approvals/<plan>.json`, with the commit that the approval was made against. The record's `approvedBy` names the approver, who is given as `--by operator` or `--by machine:<grant>`. The operator is named by the committing git name, taken from the committer identity that git resolves. Without a terminal, approve and reopen refuse with exit 12 unless `--by` is given.

Completing, abandoning or reopening an artifact deletes its approval record file in the same commit. A reopen commit also carries a `Reopened-By:` trailer. When you reopen a spec, phax names the spec's bound plans and leaves them unchanged. No transition touches another artifact's record. Approving a plan is refused while its spec's approval is missing, or when the spec has changed since that approval.

A run completes its own plan on the run's branch. It completes the plan's spec there too, but only when the plan says it is the spec's last with `completes-spec: true`, and no other live plan still needs the spec.

`phax artifact migrate-documents` lifts the headless sidecars that were written in an older shape, and it re-renders their bodies. You run it once, after an upgrade, and `approve`, `reopen` and `decide` refuse until it has run. phax lifts a spec sidecar that is stamped below 0.27.0, or that was written before `$schema`, when it reads the sidecar. It puts a summary placeholder on every surface element, and `migrate-documents` restamps the sidecar. `approve` and `complete` refuse a spec that still holds a placeholder. In a plan sidecar stamped 0.26.0 or below, phax reads each phase's test strategy string as test lines. `migrate-documents` lifts such a sidecar when every line follows the line format. It refuses one that holds prose, and it names the phase and the line. See [Troubleshooting](#troubleshooting).

### Keep several plans in step

```bash
phax plans status                          # every Approved plan: fresh, or stale and why
phax plans status --apply                  # mark the stale ones Stale
phax plans overlap <plan> <plan>...        # which plans can run side by side without conflicts
phax plans overlap --landed <run> <plan>   # which plans a landed run's real diff touches
phax adjust-plan <plan> --landed <run>     # an agent session that updates a plan to what landed
```

`plans status` compares each plan with what its approval was made against, and it gives one of these reasons:

- `spec-changed` when the plan's spec changed.
- `self-changed` when the plan itself changed.
- `ground-changed` when files that the plan means to touch changed since the approval.
- `missing-record` when there is nothing to compare with.

It reports and exits 0, and `--apply` makes the change. `plans overlap` compares the files that plans declare, file by file and not line by line. With `--landed`, it uses the files that a finished run actually changed, so run it before you archive that run. `adjust-plan` asks before it edits and commits anything.

## Run a plan

```bash
phax run --plan docs/plans/2610041201-greet-plan.md
phax run greet --plan <plan>          # name the run you expect: a name other than the plan's is refused
phax run --plan <plan> --dry-run      # show what would run, change nothing
```

| Flag                        | Effect                                                       |
| --------------------------- | ------------------------------------------------------------ |
| `--allow-dirty`             | run from a working tree with uncommitted changes             |
| `--security <mode>`         | override the security mode for this run                      |
| `--provider-priority <a,b>` | override which providers to prefer, for this run             |
| `--allow-skill-edits`       | let phases edit the `.claude/skills` files the plan declares |
| `--refresh`                 | extract the plan again instead of using the cache            |

A plan under `docs/plans/` must be Approved and fresh. phax refuses a Draft, Stale, Completed or Abandoned plan with exit 12, before anything runs. It also refuses a plan whose spec, own text or planned files changed since its approval. Before it names the run, phax checks everything that it can check without the run. That covers the commands the plan needs, each phase's model, the MCP and records settings, and a clean working tree. A refused run leaves nothing behind, and when you try again, the run gets the same name.

Then phax takes each phase through these steps:

1. It creates a worktree under `~/.phax/worktrees/`, on the branch `phax/<name>--phase-NN`, branched from the previous phase.
2. `commands.setup` runs in the worktree.
3. The agent gets the phase's instructions, the previous phase's handoff and how that phase deviated from its plan.
4. The gate runs. When it fails, the same agent session gets the failure and tries again, up to `agent.maxFixAttempts` times.
5. The agent writes the phase's handoff.
6. phax commits with the planned message. Then it compares the files changed with the files planned, and writes the result to `file-reconciliation.json` in the phase's folder.

A phase that changes nothing stops the run, with exit 9. The last phase also runs the gate's `terminal` steps, and then the run stops at `review_open`. The run's plan is completed on the run's branch. Its spec is completed there too when the plan says it is the spec's last with `completes-spec: true`, and no other live plan still needs the spec. The run's folder is `~/.phax/runs/<namespace>.<name>/`. When the run ends, phax prints what happened and the next command to run. On a Mac, keep the machine awake for long runs with `caffeinate -ims phax run --plan <plan>`.

### The phase commit

A phase commit holds the planned subject and body, then a `---` line, then these trailers in this order:

- `Run-Id` and `Short-Name` name the run and its short name.
- `Phase-Id` and `Phase-Title` name the phase. `phax records explain` and the release notes find a phase's commits by them.
- `Model` and `Effort` say what the phase ran on.
- `Gate-Log` gives the log of the gate attempt that let the commit through, as a path relative to the run's folder, such as `phase-02/checks-attempt-01.log`. It is `none` when no attempt is recorded.

A commit made when a stop is closed carries fewer trailers. A declared interactive phase's commit carries `Run-Id`, `Short-Name`, `Phase-Id`, `Phase-Title`, `Interactive-Phase` and `Gate-Log`. It has no `Model` or `Effort`, since no agent session wrote the correction. A held stop's review commit carries `Run-Id`, `Short-Name`, `Phase-Title`, `Held-Phase` and `Gate-Log`, such as `phase-03/review-gate/checks-attempt-01.log`. It has no `Phase-Id`, `Model` or `Effort`, since the phase commit that it sits on keeps its own. The review commit is found by `Run-Id` and `Held-Phase`.

No trailer names a path outside the run's folder, and none carries a provider session.

Commits written by earlier versions may also carry `Worktree:`, a `Gate-Log:` that holds an absolute path, and `Session-Id:`. Closing a stop still reads such a `Gate-Log`. phax never rewrites history, so cleaning older commits is your choice, on your own branches. `git filter-repo --message-callback` and `git filter-branch --msg-filter` can drop those lines from commit messages. Read their documentation first, and do not rewrite a branch that others have pulled.

### When a run stops

```bash
phax resume <run> --yes               # continue from the next phase, or finish a committed phase's cut-short handoff (--dry-run: a preview)
phax resume <run> --yes --provider-priority codex-cli,claude-code
phax reset-phase <run> [phase-id] --yes  # throw a stuck phase's worktree away so resume starts it over
phax enter-phase <run> <phase-id>     # open that phase's agent session
phax session-info <run>               # state, phase, worktree, agent session id
phax unlock <run>                     # remove a stale lock left by a process that died
```

`resume` never re-runs a committed phase's work. It only runs that phase's handoff turn again, when the turn was cut short. A run is meant to be resumed when it stopped on a provider rate or usage limit (exit 8), on a phase with no changes (exit 9), or at an interactive phase (exit 13). [Interactive phases](docs/interactive-phases.md) describes the last of these. A run that is already at review is not resumed, so use `phax enter` instead.

A rate or usage limit can cut short the handoff turn of a phase that has already committed. `phax resume` then writes that phase's handoff first. It runs the handoff turn again in the phase's session and worktree, and then goes on. When that worktree is gone, resume refuses with exit 1 and names the commands that restore it, `git worktree prune` then `git worktree add <worktree> <phase branch>`. git keeps a deleted worktree registered until it is pruned. When the session id is gone, resume names the `phase-handoff.md` file to write by hand.

After you write a handoff by hand, the next `phax resume` finishes that phase without an agent turn. It collects the phase's pulled briefs, writes the phase's record and runs its cleanup, then goes on to the next phase. When that phase's worktree is gone as well, its cleanup commands do not run, but the phase is still cleaned up. phax warns and names those commands, so run them yourself if they free resources outside the worktree. The final message counts every phase of the run that committed, across resumes.

With `--dry-run`, `phax reset-phase` previews the reset. It applies the same refusals of the run's state as `--yes`, with the same message and exit 1. Only `--yes` takes the run lock, so a held lock is refused under `--yes` alone, with its own exit code. With neither flag, `resume` and `reset-phase` refuse a call that would act, with exit 15, and change nothing.

### See what it is doing

```bash
phax run --plan <plan> --verbose      # print phax's events as they happen
phax run --plan <plan> --trace        # and write them to semantic.jsonl in the run folder
phax report <run>                     # open a GitHub issue from the run's telemetry (a secret gist holds the log)
```

phax records its events for every run, such as state changes, agent calls and gate results. To turn that off, set `"enabled": false` in `~/.phax/telemetry.json`. [`docs/observability.md`](docs/observability.md) has the details.

## Review and land

A run at `review_open` has done its work on the last phase's branch, and nothing has landed yet. You find a `review-handoff.md` there, and the reconciliation of the whole run against its plan.

```bash
phax review-code <run>          # an agent session in the final worktree, primed to review the change
phax review-code <run> --headless  # the same review without a person: findings in code-review.json
phax finding list <run>          # every finding of the run's reviews with its id and fate (see docs/findings.md)
phax finding fix <run> <id>… -- <path>…  # commit the named paths and record the findings fixed (see docs/findings.md)
phax finding dismiss <run> <id>… --why …  # record the findings dismissed (see docs/findings.md)
phax finding defer <run> <id>… --to <path> --why …  # record the findings deferred (see docs/findings.md)
phax finding post <run> <id>…  # post the comments of settled findings on the run's pull request (see docs/findings.md)
phax enter <run>                # back into the last phase's agent session
phax shell <run>                # a shell in the final worktree
phax open <run>                 # the final worktree, in the system's default opener
phax path <run>                 # the final worktree's path
phax review-handoff <run>       # write review-handoff.md and the reconciliation again
```

`review-code` starts from the reconciliation and the compliance findings rather than from a blank prompt. It follows the `phax-review` skill, so it uses the change before it reads the code, and it works from the user inward. It looks for what the run's tests cannot catch, and each finding names why the tests missed it. A copy of the skill at `.claude/skills/phax-review/SKILL.md` on the run's branch replaces the bundled skill. Running `review-code` again resumes the session, and `--new-session` starts over. Its model is `review.code` in `phax.json`, which is `claude-opus-5-5` at `high` effort by default. `--model` and `--effort` choose another.

`phax review-code <run> --headless` runs that review without a person. It follows the same skill in a read-only session, with its reading tools and a read-only `git`, and it answers with its final message. phax writes the findings to `code-review.json`. Each finding has a severity, a file and line, a lens, an escape, a criterion and a suggestion.

The headless review records its session, so `phax review-code <run>` resumes that session on the provider that ran it, to ask for the fixes. `--new-session` starts a new session, which becomes the recorded one, and detaches it from `code-review.json`, which is left as it is. The review can end with a refused answer, a failed session, or a session that changed the worktree, whose changes are then put back. In each of these cases, `code-review.json` and the recorded session stay as they were, and the command exits 1 with the retry command. The session's cost entry and transcript are still kept.

To get the headless review with every run, set `"review": { "code": { "enabled": true } }`. Then read the `## Review findings` section in the pull request, and fix each finding with `phax finding fix <run> <id> -- <path>…`, or settle it with `dismiss` or `defer`. A fate is written on `phax/records/v1`, so it needs records on. From a script, every fate names its arbiter with `--by`, and only the operator dismisses or defers. `fix --commit <sha>` records a commit that you already made.

When a run reaches review, three steps run on their own if `phax.json` turns them on. You can also run them by hand. None of them can fail the run.

```bash
phax review-compliance <run>    # an agent checks the work against the plan, phase by phase, and phax writes its verdict
phax review-code <run> --headless  # the code review (review.code.enabled): findings in code-review.json
phax publish-pr <run>           # push the final branch and open a pull request, or reuse the open one
```

The compliance review changes nothing. `phax publish-pr <run>` writes a short description, which holds these parts:

- A run summary with the compliance verdict.
- One line per phase.
- What needs your review, which is the unexplained deviations and the compliance attention points.
- A Review findings section, which lists every finding by fate. Open and deferred findings are named, and fixed and dismissed findings are counted.
- The review notes.
- Where to read the full review handoff, `~/.phax/runs/<namespace>.<name>/review-handoff.md`, on the machine that ran the run.

When the description is too long, `publish-pr` cuts the unexplained deviations first, then the attention points, the deferred findings, the open findings, and last the review notes. With `publish.auto` on, `phax finding fix`, `dismiss` and `defer` then comment on the pull request, as docs/findings.md describes. A review run by hand never updates an open pull request. The compliance review's model is `review.compliance`, which is `claude-sonnet-5-5` at `medium` by default. `publish-pr` needs a GitHub remote and an authenticated `gh`. The remote, the base branch and the title are set under `publish`.

The description ends with a phax footer, for example:

```markdown
---

🛤️ Generated with [phax](https://docs.phax.run) 0.27.0 — the golden path, just facts\
**Plan** [`docs/plans/archive/2610101200-greet-cli-plan.md`](https://github.com/acme/greet/blob/3f2a…/docs/plans/archive/2610101200-greet-cli-plan.md) · **Spec** [`docs/specs/archive/2610091100-greet-cli.md`](https://github.com/acme/greet/blob/3f2a…/docs/specs/archive/2610091100-greet-cli.md)\
**Agents** claude-code `claude-sonnet-5-5` at medium: 2 phases; codex-cli `gpt-5.5` at high: 1 phase\
**Run** `acme.greet-cli`
```

The footer links the plan and the spec. The spec is the `source-spec` of the run's plan. Both links are permalinks at the head commit of the published branch. Each names its file where the file lives in that commit's tree, which is the file's recorded path, or else its `archive/` counterpart. The summary's `**Plan**` names the plan the same way.

In some cases the footer gives a code span instead of a link:

- The plan is loose, which means it is outside `docs/plans/`.
- `publish-pr` did not push the branch, because `publish.pushBranch` is `false`, so the host may not hold that commit.
- `gh repo view` cannot give a web URL.
- phax cannot read the head commit.

With no readable head, the plan is named at its `archive/` counterpart and the spec is left out. A run that recorded no plan path names its plan as plain `loose plan` text. A plan with no spec has no `**Spec**` part.

The agents are the provider, model and effort that each committed phase ran with. They are read from each phase's `agent-binding.json` and counted per assignment. An interactive phase has no binding and a skipped phase did not commit, so neither is counted. When the description is shortened to fit GitHub's limit, the footer is never cut. A pull request that already exists keeps its description, because `publish-pr` reuses it as it is. There is no setting to turn the footer off.

`review-handoff.md` gains a `## Reviewed phases` table, with the columns `Phase | Stop | Outcome | Closed by | Corrections | Guards`. Each corrected stop also gets a `### <phase> (<held|interactive>)` section, which says what was corrected and gives its guards. The compliance reviewer reads the same section. In the PR body, the line for a stopped phase ends with ` · held, corrected by Ada Example (2 guards)`, ` · interactive, corrected by Ada Example (1 guard)` or ` · held, reviewed without change by Ada Example`. A run with no stop reads exactly as before.

### After the merge

```bash
phax ls                         # your runs; --active, --failed, --review-open, --archived, --json
phax archive <run>              # put a finished run away, keeping everything
phax prune --all --dry-run      # see what deleting your archived runs would free
phax prune <run> --yes          # delete an archived run for good
phax cost backfill              # give every kept run without a cost ledger one, from its streams
```

Every run keeps a `cost-ledger.json`. It holds each Claude invocation's own API-list cost, tokens, duration and subscription-window samples. `archive` moves the ledger with the run, and `prune` keeps a copy of it in `~/.phax/cost-ledgers/`.

`archive` moves the run's folder and its worktrees under `~/.phax/archive/<namespace>.<name>/`, and the run's name stays taken. It accepts a finished run, at `review_open` or `completed`, whose final worktree is clean. An unfinished run or a dirty worktree needs `--force`, and a running or locked run is refused.

`prune` deletes archived runs for real. It deletes the archive folder, the worktrees' records in Git, the run's local branches and the run's entry, which frees its name and its disk space. It shows what it will do first. In a terminal it asks you, and otherwise it needs `--yes`, while `--dry-run` only looks. It works on this repository's runs only, and it never touches the records branch, remote branches or pull requests.

Before `prune` deletes the archive folder, it copies the run's cost ledger to `~/.phax/cost-ledgers/<namespace>.<name>.<run-id>.json`. If the copy fails, the run is kept. A run whose branches hold commits that are found nowhere else is also kept, unless you pass `--force`. Even then, a branch that is checked out somewhere keeps its run.

## Records

A record is what a phase leaves behind for later. Records live on a `phax/records/v1` branch, with one commit for each phase. That commit holds the phase's manifest, its gate results and the surfaces they verified, its file reconciliation, its diff, its handoff and its logs. It also holds the agent's transcript if you keep it. A headless authoring session leaves a record too, and so do every `phax artifact decide` session, every `phax artifact revise` session and every finding's fate.

With records on, each compliance review that a run generates is kept as well. It is a review entry, `<runId>/compliance-review/`, beside the run's phase records, and it holds the review's `compliance-review.json` and a `record.json`. An accepted `code-review.json` is kept in the same way, as a `<runId>/code-review/` entry. A later review of the run replaces the file, and the earlier one stays in the branch's history. `phax records list` shows the entry, and `phax records status` lists it while it is not pushed. Worktrees come and go, but the records stay, and they travel with a clone.

```bash
phax records init               # choose: keep transcripts, where the branch lives, push automatically
phax records status             # records not pushed yet, by run and phase
phax records sync               # bring the local records clone in line with its remote
phax records list [--run <id>]  # the records present, by run and phase
phax records explain <commit>   # a commit's record: prompt, diff, gates, handoff, transcript, usage
```

The branch can live in the same repository or in a separate one. Transcripts can hold anything that the agent read, so phax refuses to keep them on the records branch of a public repository. It also refuses a repository that it cannot tell is private. That refusal quotes the first line of `gh`'s answer. Retry after a network or authentication failure, or confirm that the repository is private with `records.destination.acknowledgedUnknownVisibility`.

`records explain` takes `--prompt`, `--diff`, `--transcript` or `--gates` to print that part in full. A phase that stopped for a person's review, whether declared or held, records its stop too. That record holds the stop's mode, cause, outcome, closer and sessions, and never a transcript's content. See [The record of a stop](#the-record-of-a-stop). To read records from another tool, see [Read phax files from code](#read-phax-files-from-code).

The default view of `records explain` lists each gate attempt under the `gates` line, with its duration. Under each attempt come the before-gate steps that ran, each as `before-gate` with its id, outcome and command. Then come each step's command, surface, result and duration, and last the protected-paths check. So the view shows where the gate time went, and what each fix attempt cost. The times come from each attempt's gate attribution, `checks-attempt-NN.attribution.json`. The `profile` line above the gates names the gate profile that gated the run. It reads `(not recorded)` for a record written before phax recorded the profile.

```
profile  standard
gates    committed after 2 attempt(s)   surfaces  local, structural
  attempt 01   192.6 s
    pnpm typecheck     local        pass     712 ms
    pnpm test          local        fail    191.3 s
    protected paths                 pass      84 ms
  attempt 02   195.0 s
    pnpm typecheck     local        pass     705 ms
    pnpm test          local        pass    190.4 s
    pnpm lint          structural   pass      2.4 s
    protected paths                 pass      81 ms
```

A duration under a second shows in milliseconds. A record written before times were recorded shows `time unknown`. A skipped acceptance step shows `not run`. An attempt with no readable step record shows `steps unknown`.

With `--json`, the answer's `gateAttempts` holds the same attempts, steps and times. A [pipe](docs/gate-profiles.md#pipes) step's command appears there as its `{ "pipe": [...], "exit": ... }` object. Each attempt's `beforeGate` holds the ids, commands and outcomes of its before-gate steps. The answer's `gateProfile` holds the profile's id, or `null` when the record did not record it.

### The record of a stop

A stop writes its phase's record once, when it closes, whether the stop was declared or held. The record names:

- The mode, `headless` or `interactive`, and the stop's cause, `declared` or `held`.
- The outcome, corrected or unchanged, and who closed the stop.
- The review commit, for a held stop that you corrected.
- Each recorded session, with its provider, model, effort and origin, and its transcript's sha256. The origin is `first-turn`, `new-session` or `builder`. A transcript that phax could not take is recorded as `missing`, with its reason.

A declared phase's record names the phase's routed provider, model and effort, and the declared commit as its source. It records no token usage, because no agent session built the phase. A held phase's usage is the builder's, read when the run stopped. If the records destination refuses the write, the run pauses with exit 1, and `phax resume` writes the record again once the destination accepts it.

`phax records explain <commit>` takes a phase commit, a declared commit or a held phase's review commit. It shows the stop's lines beside the usual ones. A review commit finds its record through its `Run-Id` and `Held-Phase` trailers.

An interactive transcript's content never reaches the records branch, whatever `records.transcript` says. A session that you continued ran outside phax's enforcement and may hold secrets you typed, and a dedicated records repository faces no visibility check. So the record carries the digest, and the copy stays in the run folder. Only the run folder can then replay what you and the agent said at a stop. `output.jsonl` is the stream of a headless phase that phax ran, and it still follows `records.transcript`.

Before it commits, the close copies the transcript of each session that it recorded into the phase folder, as `<run>/<phase>/interactive-transcripts/<session id>.jsonl`. The recorded sessions are the builder at a hold, each first turn that answered, and every `--new-session` session. A closing turn that started its own session is not one of them, and its stream stays in the phase folder as `closing-turn-NN.jsonl`. A copy is written with mode 0600, in a folder with mode 0700, because a continued session may hold secrets you typed. A transcript that phax cannot find or read is not an error. The close records it as `missing`, with the reason `not-found` or `unreadable`. A copy that cannot be written refuses the close, and the next close copies again.

### When the records branch and its remote disagree

A record lands on top of the tip of the records remote, as phax last fetched it. So a branch that lags its remote catches up in the same step that writes the record. `phax records status` compares the local `phax/records/v1` with the remote's, and reports one of seven states:

- **in sync**: both tips are the same commit.
- **ahead**: the local branch holds records the remote does not. They are pending, so push them.
- **behind**: the remote holds records the local branch does not.
- **diverged**: each side holds records the other lacks.
- **unrelated**: the two branches share no commit.
- **missing locally**: the remote has a records branch and this clone has none.
- **not on the remote yet**: the local branch exists and the remote has none.

`phax records sync` fetches the remote, then acts on the state:

- missing locally: it creates the local branch at the remote's tip.
- behind: it fast-forwards the local branch to the remote's tip.
- ahead, in sync, not on the remote yet: it moves nothing and says where the branch stands.
- diverged or unrelated: it refuses and names `phax records sync --replay`.

`--replay` commits each local-only record again, oldest first, onto the remote's tip. A replayed record keeps its tree, its message, and its author name, email and date. Only its parent, committer and sha change. A local-only record that the remote already holds, file for file, is left out and counted. A record's key may also be held on the remote with other content, for example when a decision was taken under the same number on two machines. Such a record is replayed all the same, and its key is named. Both records then stay on the branch, and readers take the newest. The previous tip is printed, and Git's reflog keeps it. In any other state, `--replay` does what plain `sync` does, and says there is nothing to replay. It works for a dedicated records repository, and for the in-repo destination, where the records branch is fetched from `publish.remote`.

phax never forces the records branch, so no push uses `--force` or a `+` refspec. When the remote refuses a push, the records stay pending, and phax names the state and the sync command to run.

For example, a clone whose records branch was started again, so that it shares no commit with `origin`'s:

```console
$ phax records status
Records destination: repo "git@example.com:team/records.git" (local clone: /home/me/.phax/records/team-records)
Records branch: unrelated to origin's (local a41c0de, origin 3f2a9c1) — run `phax records sync --replay`
Pending: 3 record(s) across 1 run(s)
  add-export (phase-01, phase-02, phase-03)

$ phax records sync --replay
Fetched records into /home/me/.phax/records/team-records
Replayed 3 record(s) onto origin's tip 3f2a9c1 → new tip 8be40d2 (previous tip a41c0de)
Push them with the next record, or `git -C /home/me/.phax/records/team-records push origin phax/records/v1`
```

The next push, whether the next record's or the `git push` printed above, fast-forwards the remote.

## Providers and security

### Models and providers

phax can run a phase with Claude Code, OpenAI Codex or Mistral Vibe. A plan asks for a model and an effort, and the routing layer maps them to a provider that has them. It follows `providerPriority` in `~/.phax/model-routing.json`, which is `mistral-vibe`, `codex-cli`, then `claude-code` by default. Vibe and Codex are disabled until you enable them, so a fresh install runs everything with Claude Code.

```bash
phax agent models                                    # the routing table and the provider priority
phax agent resolve --model claude-sonnet-5 --effort medium   # where a request would go
phax agent probe                                     # which provider CLIs are installed
phax agent setup providers --yes                     # write providers.json; a first write enables the installed providers
```

[`docs/model-routing.md`](docs/model-routing.md) explains how a request is resolved, and the [model catalog](docs/model-catalog.md) lists the models phax knows.

**Vibe.** Mistral Large 4 (`mistral-large-4-0`) is reached by name only. It runs only when a plan or a configured job names it by that id, so no Claude request is ever substituted onto it. `mistral-medium-3.5` is deprecated, and new plans should name `mistral-large-4-0` instead.

**Codex.** Codex runs at exactly the effort that routing chose, or it refuses before any turn starts. phax no longer clamps an effort that Codex doesn't serve, and no longer guesses one. When your Codex account does not serve the requested model, phax reads the models that the account serves from `~/.codex/models_cache.json`. It then refuses with `codex refused <model>: your Codex account does not serve it`. The refusal names the models that the account does serve, or says that the cache could not be read. A free ChatGPT account typically serves a narrower slice of the catalog than a paid one. When Codex rejects a model in a session, the served models appear in that refusal.

### Security modes

Every run has a security mode, which comes from `security.profile` in `phax.json` or from `--security`:

| Mode       | What the agent can do                                                                                                                                  |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `secure`   | **Default.** The provider's own sandbox: files limited to the worktree, network as `network.profile` allows where the provider can enforce it, no MCP. |
| `unsafe`   | Anything on your machine. phax warns you. For plans you trust.                                                                                         |
| `isolated` | An external sandbox. Planned, refused today.                                                                                                           |

The providers confine the agent in different ways. Claude Code and Codex jail the filesystem. Vibe is confined per invocation instead, at the level of its tools, with a prefix allowlist for the phase's agent commands. So a `secure` run keeps all three providers. Vibe 3.1.3 or later is required (`uv tool upgrade mistral-vibe`). phax picks Vibe's model and thinking level with Vibe's `--model` and `--thinking` flags, and installs nothing in `~/.vibe/config.toml`.

phax refuses a secure or read-only Vibe session in two cases. The first is while `~/.vibe/agents/accept-edits.toml` exists, because that file would replace the agent that phax runs, and the fix is to rename it. The second is while an extra writable root holds Vibe config in a `.vibe/` or `.agents/` folder, because Vibe loads its config from such a root. phax also refuses a turn's result when the config that the turn ran with is not the one phax set.

No provider filters the network by domain, and only Codex can cut a phase's network off. The mode that a phase actually ran with is in its `security.json`, and `phax security status` shows what each installed provider can enforce.

The agent can run your gate commands and the commands in `security.agentCommands`. Where the provider supports an allowlist, the agent can run nothing else. The phax binary has no network permission of its own. What reaches the network is a program that phax starts, such as an agent, `git push` or `gh`. phax also never builds a shell command from your data, and every command it runs gets its arguments one by one. [`docs/security.md`](docs/security.md) has the details.

## Extend phax

Five hooks let your own tools inform a run:

- A gate step that prints a gate report.
- A brief provider that answers with a brief report.
- An architecture provider that answers with the repository's architecture, for planners.
- An acceptance provider that judges an acceptance pair.
- A plan auditor.

A provider is a command in `phax.json`, which phax splits on spaces and runs without a shell. It reads a JSON request on stdin and answers JSON on stdout. A gate step reads a request only when it declares `"input": "gate-request"` (see [Gate request](#gate-request)). Otherwise its stdin is not connected.

The two reports share one form for a location, a guide and a finding. phax routes each fact to whoever acts on it, so findings and their guides go to the agent, review notes go to the reviewer, and a refusal goes to you.

### Gate report steps

A gate step with `"output": "gate-report"` prints a gate report on stdout. phax judges the step from that report, and not from its exit code:

```json
{
  "$schema": "https://docs.phax.run/schemas/gate-report/0.21.0.json",
  "outcome": "checked",
  "findings": [
    {
      "id": "no-node-import src/greet.ts node:fs",
      "rule": "a module under src/ imports no node: module",
      "location": { "file": "src/greet.ts", "lines": [1, 1] },
      "message": "imports node:fs",
      "related": [
        { "file": "src/cli.ts", "lines": [3, 5], "why": "the caller, where the read belongs" }
      ],
      "guide": { "summary": "keep I/O in the module's caller", "read": "guides/no-node-import.md" }
    },
    {
      "id": "exports-function src/farewell.ts",
      "rule": "a module under src/ exports its function",
      "location": { "file": "src/farewell.ts", "lines": null },
      "message": "no exported function",
      "related": [],
      "guide": null
    }
  ],
  "review": [
    {
      "owner": "hw-maintainers",
      "note": "whether 'Hello, <name>!' is the greeting the product wants"
    }
  ]
}
```

Every key shown is required, and a key that is not shown is refused at any level. `lines` is `[start, end]`, 1-based and inclusive, or `null` for the whole file. `guide` may be `null`, and `findings`, `related` and `review` may be empty. `id` belongs to the step, so keep it stable across runs of the same check. phax compares ids only for equality, and never shows them. `read` names a file that the agent reads, relative to the working tree, and phax never opens it.

The verdict:

- Any finding fails the step, whatever the exit code. The fix prompt lists each finding with its rule, location, message, related locations and guide. It also tells the agent to read the file of each guide before changing code.
- An empty `findings` list passes the step on exit 0, as in `{ "$schema": …, "outcome": "checked", "findings": [], "review": [] }`.
- A refused report stops the phase without a fix attempt, as described below.
- Anything else is a broken step, which fails with the raw log. That covers output that is empty or not JSON, a document without `$schema` or in another format, a duplicate `id`, a `lines` pair out of order, a key that the format does not name, and an empty list on a non-zero exit. The failure names the gate-report URL that phax reads.

`$schema` names the `gate-report` shape that the report is written in, which is the release that last changed the format. A report stamped newer than the running phax, or in an older shape, fails the step too, and phax names the URL that it reads. The step must print a report every time it runs. phax never decides when a finding is due, so report only what is there. The [gate request](#gate-request) is how a step learns what the phase changed and what later phases will bring.

A step that cannot run its checks says so with a refused report, which carries exactly these keys:

```json
{
  "$schema": "https://docs.phax.run/schemas/gate-report/0.21.0.json",
  "outcome": "refused",
  "reason": "the checks need hw-rules 2, and 1 is installed",
  "remedy": "pnpm add -D hw-rules@2"
}
```

A refusal goes to you, and not to the agent, whatever the exit code. No later step runs and no fix attempt is made. The run exits 4, and names the step, the reason and the remedy. The phase pauses in the state that it takes when its fix attempts run out, `gates_exhausted`. However, the run's stop reason is `gate_refused`, and that field tells a refusal from exhaustion. It appears as `stoppedReason` in run-status and in `phax session-info`. `phax resume` runs the gate again before any agent turn, with the full budget of `agent.maxFixAttempts`. `gate-attribution.json` records the step as `refused`.

Review notes are for the person who reviews the run. They never fail a step, and they never reach the agent. phax gathers the notes of each phase's last gate attempt into a `## Review notes` section of the review handoff and of the PR body. The notes are grouped by `owner`. A note that several phases left is listed once, and names those phases. When the PR body must be shortened to fit GitHub's limit, review notes are the last thing it cuts.

When a step fails again on the next attempt, the fix prompt marks some findings as `still failing`, wherever they now sit. Those are the findings whose `id` the step with the same command listed in the previous attempt. The previous attempt is the highest-numbered attempt before this one, even across a `phax resume`. Two commands are the same when they split into the same words, so `pnpm  test` is `pnpm test`. A gate profile therefore may not list the same command twice, and config loading refuses it with exit 2, naming the profile and the command. Nothing else from earlier attempts reaches the agent.

Nothing in a report grants a command. When a guide asks the agent to run a tool, grant it yourself through `security.agentCommands`.

phax saves every readable report exactly as printed, beside the attempt's log, as `checks-attempt-NN.report-SS.json`. `SS` is the step's position among the steps that the attempt runs. The log names that file, as `report: checks-attempt-NN.report-SS.json`, and does not hold the report's text. So when a later step fails and its fix prompt carries the log, that prompt never shows the agent a review note. Each attempt also writes `checks-attempt-NN.attribution.json`, which is the attempt's step record in the gate-attribution format. It lists the commands that the attempt ran, in order, with their results, and so ties `report-SS` to the step that printed it. `phax records explain --gates` prints each report after its attempt's log and request.

### Gate request

A gate step that declares `"input": "gate-request"` gets a JSON request on stdin, whatever its `output`. A report step reads the request when it declares `input`, but it does not have to declare it:

```json
{
  "command": "node ./audit.mjs",
  "surface": "structural",
  "firing": "every-phase",
  "output": "gate-report",
  "input": "gate-request"
}
```

```json
{
  "$schema": "https://docs.phax.run/schemas/gate-request/0.20.0.json",
  "phase": "phase-02",
  "base": "3f9c2a7d1e8b4c6a0f5d9e2b7a1c4d8e6f0b3a5c",
  "terminal": false,
  "phases": [
    { "id": "phase-01", "files": ["src/greet.ts"] },
    { "id": "phase-02", "files": ["src/cli.ts", "tests/cli.test.ts"] },
    { "id": "phase-03", "files": ["README.md"] }
  ]
}
```

- **`phase`** is the phase being gated.
- **`base`** is the full object name of the commit that the phase's branch was created from. phax notes it when it creates the branch, and never derives it again.
- **`terminal`** is `true` exactly when the gated phase is the run's terminal phase, which is the phase that `terminal` steps fire on.
- **`phases`** is every phase of the run, in execution order. Each entry holds the phase's planned files to create and to edit, and leaves out its optional files.

phax sends facts and decides nothing, so the step decides what is due. Read stdin to its end, then parse it. The past is `git diff --name-only <base>`, plus the untracked files that `git ls-files --others --exclude-standard` lists. The future is the `phases` entries after `phase`, so a finding that a later phase is planned to fix need not fail this one. When `terminal` is `true`, audit everything. A report step still prints `{"$schema": "https://docs.phax.run/schemas/gate-report/0.21.0.json", "outcome": "checked", ...}`, and never a document without `$schema`.

phax writes the same bytes to every declaring step of every attempt, then closes stdin. Before an attempt's first declaring step, it saves those bytes beside the attempt's log as `checks-attempt-NN.request.json`. The log shows `stdin: checks-attempt-NN.request.json` right after the step's `$` line. `phax records explain --gates` prints the request after its attempt's log. To replay a verdict, run the step on the saved copy, in the phase's worktree:

```bash
node ./audit.mjs < checks-attempt-01.request.json
```

### Partial commands

A gate step can carry a `partial` object, which names cheaper commands that cover part of what the step checks. The `files` variant holds a `<name>` placeholder, and the `diff` variant holds none:

```json
{
  "command": "pnpm test",
  "surface": "local",
  "firing": "every-phase",
  "partial": {
    "files": "pnpm exec vitest run <files>",
    "diff": "pnpm exec vitest run --changed"
  }
}
```

- Each phase prompt shows both commands under the step, as "on some files" and "on your changes". It tells the agent to replace the placeholder with the files that it chooses.
- In secure mode, the agent may run them without you listing them in `security.agentCommands`. phax allows the start of every pipe segment of a partial command, which is its words before a placeholder. It does so for every step of the profile, whatever the step's `firing`.
- phax never runs a partial command. The gate still runs `pnpm test`, in full.
- The grammar is small. `files` needs a `<name>` placeholder, made of lowercase letters, digits and `-`. `diff` takes no placeholder. The parts of a command are joined with `|` only. Anything else is refused when the config loads, and `phax validate` names the step, the variant and the construct. That covers `&&`, `||`, `;`, `&`, `>`, `>>`, `$(…)`, a backtick, a line break, a stray `<`, a quote, a backslash, a `*`, an empty segment, and a segment whose first word holds a placeholder. phax parses no quotes, escapes or globs, so wrap a command that needs them in a committed script.
- `phax validate` and `phax run --dry-run` list the prefixes that each profile's partial commands allow. A prefix that ends at a launcher lets the agent start any command through it, as with `sh -c <cmd>`, `xargs <files>`, `env FOO=1 <files>` or `node <files>`. So read the list before you commit a partial command.

A piped `diff` command has two traps. When the diff is empty, `xargs` may run the tool on the whole repository, unless it skips empty input with `xargs -r`. Also, `git diff` does not list new untracked files, and a phase worktree holds those until phax commits. This form avoids only the first trap:

```json
"partial": {
  "diff": "git diff --name-only --diff-filter=d | xargs -r pnpm exec oxlint"
}
```

It still skips the files that the phase created. A partial command cannot join two listings. So to cover new files too, point `diff` at a committed script that lists both and runs the tool on them. The two listings are `git diff --name-only --diff-filter=d` and `git ls-files --others --exclude-standard`.

### Brief provider

```json
{
  "$schema": "https://docs.phax.run/schemas/phax-config/0.48.0.json",
  "brief": { "command": "node ./brief.mjs", "push": "findings" }
}
```

A brief tells the agent which rules cover some paths, what fails there and how to fix it. Declare `brief` in `phax.json`, `phax.local.json` or `~/.phax/config.json`. The nearest layer that declares it wins whole, with `command` and `push` together. Both keys are required, so a `brief` without `push`, or with any other value, fails config loading with exit 2. phax ties the brief to no gate step, because a brief informs and never blocks, and the gate still decides. phax judges nothing in the report, and only reads it by its `$schema`.

phax asks for a brief at two moments:

- **Pushed.** phax asks once when a phase starts fresh, before the agent's first turn. The brief goes into the first prompt under `## Brief for this phase`, with one line for each item, as `push` chooses:
  - `"findings"` lists the findings due in this phase, in your order, each with its location, rule, message and guide.
  - `"findings-and-rules"` lists those findings, then each rule over the phase's planned files, with its files and guide.

  A finding due `later`, or with a `null` due, is never pushed. At most 50 items are listed, findings first, and then one line says how many more `phax brief` prints. When there is nothing to list, the section says so in one line. phax asks once per phase, so a re-entry after a rate limit shows the recorded brief again, and a resumed phase gets no new section.

- **Pulled.** The agent or you can run `phax brief [path…]` at any time. It prints the whole report, which is each rule with its files and guide, then each finding with its location, due, rule, message, related locations and guide. It exits 0 on any readable report, including an empty one, and 1 otherwise.

The request on stdin has two variants. Inside a phase, it carries the phase facts and `files`:

```json
{
  "$schema": "https://docs.phax.run/schemas/brief-request/0.20.0.json",
  "phase": "phase-02",
  "base": "3f9c2a7d1e8b4c6a0f5d9e2b7a1c4d8e6f0b3a5c",
  "terminal": false,
  "phases": [
    { "id": "phase-01", "files": ["src/greet.ts"] },
    { "id": "phase-02", "files": ["src/cli.ts", "tests/cli.test.ts"] },
    { "id": "phase-03", "files": ["README.md"] }
  ],
  "files": null
}
```

Outside a phase, as with `phax brief src/greet.ts` in your own checkout, it carries `files` alone:

```json
{ "$schema": "https://docs.phax.run/schemas/brief-request/0.20.0.json", "files": ["src/greet.ts"] }
```

- **`phase`**, **`base`**, **`terminal`** and **`phases`** hold the same values as the phase's [gate request](#gate-request).
- **`files`** is `null` for the phase's brief, which is the pushed one and the one that `phax brief` asks for with no path. In that case, brief the files of the `phases` entry whose `id` is `phase`. Otherwise `files` lists paths relative to the working tree's root, without duplicates, in the order given. phax never checks that they exist, so a path may name a file that the phase has yet to create.

The provider runs from the working tree's root, which inside a phase is the phase worktree. It answers with a brief report:

```json
{
  "$schema": "https://docs.phax.run/schemas/brief-report/0.21.0.json",
  "rules": [
    {
      "rule": "a module under src/ exports its function",
      "files": ["src/greet.ts", "src/farewell.ts"],
      "guide": null
    },
    {
      "rule": "a module under src/ imports no node: module",
      "files": ["src/greet.ts", "src/farewell.ts"],
      "guide": { "summary": "keep I/O in the module's caller", "read": "guides/no-node-import.md" }
    }
  ],
  "findings": [
    {
      "id": "no-node-import src/greet.ts node:fs",
      "rule": "a module under src/ imports no node: module",
      "location": { "file": "src/greet.ts", "lines": [1, 1] },
      "message": "imports node:fs",
      "related": [],
      "guide": { "summary": "keep I/O in the module's caller", "read": "guides/no-node-import.md" },
      "due": "this-phase"
    },
    {
      "id": "exports-function src/farewell.ts",
      "rule": "a module under src/ exports its function",
      "location": { "file": "src/farewell.ts", "lines": null },
      "message": "no exported function",
      "related": [],
      "guide": null,
      "due": "later"
    }
  ]
}
```

- **`rules`** says what a file at the requested paths must or must not do, even a file that is not written yet. Each `rule` comes with the requested `files` that it covers, at least one, and with its `guide`, or `null`.
- **`findings`** says what fails at those paths. A finding has the keys of a finding in a [gate report](#gate-report-steps), which are `id`, `rule`, `location`, `message`, `related` and `guide`, plus `due`.
- **`due`** is `"this-phase"` or `"later"`, from what the later `phases` entries still plan. It is `null` when the request carried no phase facts. `due` is your word, and phax never computes or checks it.
- **`guide`** is a `summary` and a file to `read`, relative to the working tree, which the agent reads and follows. phax never opens that file.
- The order of each list is your rank, most important first, and phax never sorts it again. Every key shown is required, and a key that is not shown is refused at any level, so there is no outcome and no review note. `{ "$schema": …, "rules": [], "findings": [] }` means that there is nothing to report, and `phax brief` then prints `No brief for …`.
- `$schema` names the `brief-report` shape that the report is written in, which is the release that last changed the format. A report is refused by name when it has no `$schema`, names another format, is stamped newer than the running phax, or is in an older shape. A finding `id` used twice and a `lines` pair out of order are refused too. The refusal names the URL that phax reads.

A provider that declines to run exits non-zero, with its reason on stderr. A brief that fails never fails the phase. A brief fails on a non-zero exit, on output that is not JSON, on a refused report, or when it takes more than 60 seconds, a limit that is fixed. A pushed brief that fails becomes a warning in the run output. It also becomes a line in the prompt that says the brief is unavailable and why, with the provider's stderr. A pulled brief that fails prints the reason and exits 1.

Inside a phase, phax writes the phase's request to `.phax-context/brief-request.json` when the phase starts or resumes. `phax brief` reads its phase from there, from any directory of the worktree. To replay the phase's brief, run this in the worktree:

```bash
node ./brief.mjs < .phax-context/brief-request.json
```

Every brief of a phase is recorded in its phase folder. The pushed brief is `brief-00.json`, and each pull is `brief-01.json` onwards, in the order of the calls. Each file holds the request as sent and the outcome, which is the report as printed, with every key in its printed order. The phase record carries the files, and `phax records explain <commit> --briefs` prints them. A pull made after the phase's record is written is answered, but not recorded. To replay a recorded brief:

```bash
jq -c .request brief-01.json | node ./brief.mjs
```

In `secure` mode, the agent inside a phase is granted `phax brief` whenever a brief provider is configured, and `security.json` records the grant with source `brief`. A pull runs inside the agent's sandbox. Inside a phase worktree, phax refuses every command except `phax brief` and the read-only ones, as a guard against mistakes. The boundary is the sandbox's write scope. The authoring `--brief` flag and `docs/briefs/` are something else, which is a brief that a person writes for an authoring session.

### Architecture provider

An architecture provider tells a planner how the repository is built:

```json
{
  "$schema": "https://docs.phax.run/schemas/phax-config/0.48.0.json",
  "architecture": { "command": "acme-guard architecture" }
}
```

`phax architecture [path]…` prints the report that the provider answers, for the whole repository or for the parts that hold the paths. The report is the Markdown body, then each part with its id, name, description and globs. When `phax.json` declares `assignments`, the command then lists the bounds. When no provider is configured, it prints one line that tells the agent to read the code and its documentation, followed by the bounds when they are declared, and exits 1. It writes nothing in either case. A headless plan authoring session is told whether a provider is configured or bounds are declared, and it is granted this command when either is. See [Architecture provider](docs/architecture-provider.md) for the request, the report and the limits that a provider runs under.

### Acceptance provider

An acceptance provider judges the two phases of an acceptance pair: the phase that writes the acceptance tests and the phase that passes them.

```json
{
  "$schema": "https://docs.phax.run/schemas/phax-config/0.48.0.json",
  "acceptance": { "command": "node scripts/acceptance-verdicts.mjs" }
}
```

At the gate of each of the two phases, once every configured step has passed, phax runs the command and sends it an `acceptance-request` on stdin. The command is split on spaces and runs without a shell, in the phase worktree, with a 120-second limit. The verdict is `authored` at the acceptance phase, where every test must carry the runner's expected-failure marker. It is `passed` at the passing phase, which may only remove those markers, and the request then also names the acceptance phase's commit. The provider answers a `gate-report` on stdout, which is judged like the report of any report step. Findings go to the fix loop, and a refusal pauses the phase with exit 4. A fix loop that runs out on a failing acceptance test exits 4 too. The request is saved as `checks-attempt-NN.acceptance-request.json`.

When no provider is configured, `phax plans lint` reports an `acceptance` error on every acceptance phase and exits 1. `phax run` and `phax resume` then refuse the plan with exit 11, and none of these commands spawns the provider.

A committed acceptance phase is not reset. So when the passing phase shows that the acceptance test itself is wrong, correct the test in the stopped phase with `phax enter-phase <run> <phase>`, and run `phax resume <run> --yes --skip-acceptance`. That phase's configured gate still runs, with the usual fix loop, and its acceptance step is recorded as `skipped`. `acceptance` is then not among the phase's verified surfaces, nor among the run's. To review the acceptance tests before they are passed, hold the acceptance phases with `phax run --hold acceptance`. A correction to an acceptance test file is then judged again with the `authored` verdict at the close (see [Reviews inside an acceptance pair](docs/interactive-phases.md#reviews-inside-an-acceptance-pair)).

phax knows no test framework, but the provider does. See [Acceptance provider](docs/acceptance-provider.md) for the configuration, the request, the answer and a worked example. See [Acceptance phases](docs/acceptance-phases.md) for how to write the plan. The phax repository carries a Vitest acceptance provider in [`examples/vitest-acceptance/`](examples/vitest-acceptance/), which compares syntax trees. It is declared in the repository's own `phax.json` as `node examples/vitest-acceptance/main.mjs`, and no package ships it, so copy it and adapt it to your runner.

### Assignment bounds

The repository's owner can bound which model a phase takes, and at which efforts, where the phase touches certain files:

```json
{
  "$schema": "https://docs.phax.run/schemas/phax-config/0.48.0.json",
  "assignments": [
    {
      "kind": "part",
      "part": "core-decide",
      "model": "claude-opus-5-5",
      "effort": { "min": "medium", "max": "high" }
    },
    {
      "kind": "globs",
      "globs": ["src/*/schemas/**"],
      "model": "claude-sonnet-5-5",
      "effort": { "min": "medium", "max": "high" }
    }
  ]
}
```

A `part` bound names a part of the architecture report by its id, and a `globs` bound lists globs. The list is ordered, and the first bound that matches any file that a phase plans to touch governs the phase. When no bound matches, the policy default stands in. A phase that departs from its governing bound needs an `**Assignment reason:**` line. Without one, `phax plans lint` reports an error, and `phax run` and `phax resume` refuse with exit 11 before the run is named. `assignments` is accepted only in `phax.json`, and `phax validate` checks each bound against the routing catalog. See [Assignment bounds](docs/assignment-bounds.md).

### Plan auditor

```json
{
  "$schema": "https://docs.phax.run/schemas/phax-config/0.48.0.json",
  "planAuditor": { "command": "node ./audit-plan.mjs" }
}
```

A plan auditor reviews a plan's shape for `phax plans lint`, and never during a run. It receives the planned files of every phase as `{"phases": [{"id", "files"}]}`, and nothing else leaves phax. It answers `{"findings": [{"message", "phases": [...]}]}`. Its findings are warnings. When the auditor fails or takes more than 30 seconds, that becomes one warning, which says why.

[`examples/hello-world/`](examples/hello-world/) has a gate report step, a brief provider and a plan auditor. The acceptance provider's example is [`examples/vitest-acceptance/`](examples/vitest-acceptance/). The architecture provider has no example yet.

## Persisted formats

Every file of a format below that phax saves as JSON starts with `$schema`. That key names the file's format and the format's shape, for example `https://docs.phax.run/schemas/run-status/0.17.0.json`. The shape is the release that last changed the format, not the release that wrote the file. Each URL serves that format's JSON Schema, and stays up for good. In a run folder, every JSON file phax writes starts with `$schema`. Each format's JSON Schema refuses what the package refuses, with two exceptions. First, some rules cannot be expressed in JSON Schema. These are a stamp newer than the package or older than its first supported release, and a planned path whose `..` segments leave the repository or leave nothing. Second, a published JSON Schema never changes, so a few rules that are missing from one stay missing. `phax-plan-extraction` 0.38.0 accepts a planned path that is empty, starts or ends with `/`, or holds a backslash. `finding-fate-record-manifest` 0.40.0 accepts `pathClasses` out of order. The package refuses all of them.

Files written before 0.17.0 have no `$schema`. Some files written before 0.47.0 have none either, which are `security.json`, `config-snapshot.json`, `publication.json`, `code-review-session.json`, `agent-binding.json`, `global-file-reconciliation.json`, `model-resolution.json` and `adjust-plan-sessions/<plan>/session.json`. Each such file reads as its format's `pre-schema` shape. A `security.json` or `config-snapshot.json` without `$schema` is read only as a record, so the package parses it, but phax refuses it in a run that it would continue.

| Format                                       | Format id                      | Where it lives                                                                                                                               | Read it with                     | JSON Schema                                     |
| -------------------------------------------- | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- | ----------------------------------------------- |
| Run registry                                 | `registry`                     | `~/.phax/registry.json`                                                                                                                      | `parseRegistry`                  | `json/registry.schema.json`                     |
| Run status                                   | `run-status`                   | `<run folder>/run-status.json`                                                                                                               | `parseRunStatus`                 | `json/run-status.schema.json`                   |
| Phase status                                 | `phase-status`                 | `<run folder>/<phase-id>/status.json`                                                                                                        | `parsePhaseStatus`               | `json/phase-status.schema.json`                 |
| phax-plan                                    | `phax-plan`                    | `<run folder>/phax-plan.json`                                                                                                                | `parsePhaxPlan`                  | `json/phax-plan.schema.json`                    |
| Compliance review                            | `compliance-review`            | `<run folder>/compliance-review.json`, `<runId>/compliance-review/compliance-review.json` on `phax/records/v1`                               | `parseComplianceReview`          | `json/compliance-review.schema.json`            |
| Code review                                  | `code-review`                  | `<run folder>/code-review.json`, `<runId>/code-review/code-review.json` on `phax/records/v1`                                                 | `parseCodeReview`                | `json/code-review.schema.json`                  |
| Cost ledger                                  | `cost-ledger`                  | `<run folder>/cost-ledger.json`; `~/.phax/cost-ledgers/<namespace>.<short-name>.<run-id>.json` after prune                                   | `parseCostLedger`                | `json/cost-ledger.schema.json`                  |
| Plan approval record                         | `plan-approval-record`         | `docs/plans/approvals/<plan>.json`                                                                                                           | `parsePlanApprovalRecord`        | `json/plan-approval-record.schema.json`         |
| Spec approval record                         | `spec-approval-record`         | `docs/specs/approvals/<spec>.json`                                                                                                           | `parseSpecApprovalRecord`        | `json/spec-approval-record.schema.json`         |
| Plan approvals (old ledger, read to migrate) | `plan-approvals`               | `docs/plans/approvals.json`                                                                                                                  | `parsePlanApprovals`             | `json/plan-approvals.schema.json`               |
| Spec approvals (old ledger, read to migrate) | `spec-approvals`               | `docs/specs/approvals.json`                                                                                                                  | `parseSpecApprovals`             | `json/spec-approvals.schema.json`               |
| Phase record manifest                        | `phase-record-manifest`        | `<runId>/<phaseId>/record.json` on `phax/records/v1`                                                                                         | `parsePhaseRecordManifest`       | `json/phase-record-manifest.schema.json`        |
| Authoring record manifest                    | `authoring-record-manifest`    | `authoring/<authoringId>/record.json` on `phax/records/v1`                                                                                   | `parseAuthoringRecordManifest`   | `json/authoring-record-manifest.schema.json`    |
| Decision record manifest                     | `decision-record-manifest`     | `decision/<stamp>-<slug>/<NN>/record.json` on `phax/records/v1`                                                                              | `parseDecisionRecordManifest`    | `json/decision-record-manifest.schema.json`     |
| Review record manifest                       | `review-record-manifest`       | `<runId>/<review>/record.json` on `phax/records/v1`                                                                                          | `parseReviewRecordManifest`      | `json/review-record-manifest.schema.json`       |
| Revision record manifest                     | `revision-record-manifest`     | `revision/<authoringId>/<NN>/record.json` on `phax/records/v1`                                                                               | `parseRevisionRecordManifest`    | `json/revision-record-manifest.schema.json`     |
| Gate attribution                             | `gate-attribution`             | `<record>/gate-attribution.json`, `<record>/checks-attempt-NN.attribution.json`                                                              | `parseGateAttribution`           | `json/gate-attribution.schema.json`             |
| File reconciliation                          | `phase-file-reconciliation`    | `<record>/file-reconciliation.json`                                                                                                          | `parsePhaseFileReconciliation`   | `json/phase-file-reconciliation.schema.json`    |
| Phase handoff                                | `phase-handoff`                | `<record>/phase-handoff.json` (and a phase worktree's `.phax-context/handoff.json` draft)                                                    | `parsePhaseHandoff`              | `json/phase-handoff.schema.json`                |
| Handoff findings                             | `handoff-findings`             | `<record>/phase-handoff-findings.json`                                                                                                       | `parseHandoffFindings`           | `json/handoff-findings.schema.json`             |
| Code review session                          | `code-review-session`          | `<run folder>/code-review-session.json`                                                                                                      | `parseCodeReviewSession`         | `json/code-review-session.schema.json`          |
| Publication record                           | `publication`                  | `<run folder>/publication.json`                                                                                                              | `parsePublication`               | `json/publication.schema.json`                  |
| Agent binding                                | `agent-binding`                | `<run folder>/<phase-id>/agent-binding.json`                                                                                                 | `parseAgentBinding`              | `json/agent-binding.schema.json`                |
| Model resolution                             | `model-resolution`             | `<run folder>/<phase-id>/model-resolution.json`                                                                                              | `parseModelResolution`           | `json/model-resolution.schema.json`             |
| Global file reconciliation                   | `global-file-reconciliation`   | `<run folder>/global-file-reconciliation.json`                                                                                               | `parseGlobalFileReconciliation`  | `json/global-file-reconciliation.schema.json`   |
| Config snapshot                              | `config-snapshot`              | `<run folder>/config-snapshot.json`                                                                                                          | `parseConfigSnapshot`            | `json/config-snapshot.schema.json`              |
| Security posture                             | `security-posture`             | `<run folder>/<phase-id>/security.json`                                                                                                      | `parseSecurityPosture`           | `json/security-posture.schema.json`             |
| Adjust-plan session                          | `adjust-plan-session`          | `<run folder>/adjust-plan-sessions/<plan>/session.json`                                                                                      | `parseAdjustPlanSession`         | `json/adjust-plan-session.schema.json`          |
| phax.json                                    | `phax-config`                  | `phax.json`                                                                                                                                  | `parsePhaxConfig`                | `json/phax-config.schema.json`                  |
| Configuration overlay                        | `phax-user-overlay`            | `phax.local.json`, `<phax home>/config.json`                                                                                                 | `parsePhaxUserOverlay`           | `json/phax-user-overlay.schema.json`            |
| Gate request                                 | `gate-request`                 | `<record>/checks-attempt-NN.request.json`                                                                                                    | `parseGateRequest`               | `json/gate-request.schema.json`                 |
| Brief request                                | `brief-request`                | `<worktree>/.phax-context/brief-request.json`, `request` in a brief record                                                                   | `parseBriefRequest`              | `json/brief-request.schema.json`                |
| Brief record                                 | `brief-record`                 | `<record>/brief-NN.json`                                                                                                                     | `parseBriefRecord`               | `json/brief-record.schema.json`                 |
| Gate report                                  | `gate-report`                  | a report step's stdout, `<record>/checks-attempt-NN.report-SS.json`                                                                          | `parseGateReport`                | `json/gate-report.schema.json`                  |
| Brief report                                 | `brief-report`                 | the brief provider's stdout, `outcome.answer` in a brief record                                                                              | `parseBriefReport`               | `json/brief-report.schema.json`                 |
| Architecture request                         | `architecture-request`         | the architecture provider's stdin, never saved                                                                                               | `parseArchitectureRequest`       | `json/architecture-request.schema.json`         |
| Architecture report                          | `architecture-report`          | the architecture provider's stdout, never saved                                                                                              | `parseArchitectureReport`        | `json/architecture-report.schema.json`          |
| Acceptance request                           | `acceptance-request`           | the provider's stdin, `<run folder>/<phase-id>/checks-attempt-NN.acceptance-request.json`                                                    | `parseAcceptanceRequest`         | `json/acceptance-request.schema.json`           |
| Oracle request                               | `oracle-request`               | read only, at its 0.26.0 shape, through `parseAcceptanceRequest`: phax 0.32.0 and before saved it as `checks-attempt-NN.oracle-request.json` | `parseAcceptanceRequest`         | `json/oracle-request.schema.json`               |
| First reading                                | `first-reading`                | the final message of a declared interactive phase's first turn, `<run folder>/<phase-id>/first-reading.md`                                   | `parseFirstReading`              | `json/first-reading.schema.json`                |
| Interactive handoff                          | `interactive-handoff`          | the final message of a declared interactive phase's closing turn                                                                             | `parseInteractiveHandoff`        | `json/interactive-handoff.schema.json`          |
| Interactive session                          | `interactive-session`          | `<run folder>/<phase-id>/interactive-session.json`                                                                                           | `parseInteractiveSession`        | `json/interactive-session.schema.json`          |
| Review stop                                  | `review-stop`                  | `<run folder>/review-stop.json`, while the run is `awaiting_review`                                                                          | `parseReviewStop`                | `json/review-stop.schema.json`                  |
| Run list                                     | `run-list`                     | the output of `phax ls --json`, never saved                                                                                                  | `parseRunList`                   | `json/run-list.schema.json`                     |
| Artifact status                              | `artifact-status`              | the output of `phax artifact status --json`, never saved                                                                                     | `parseArtifactStatus`            | `json/artifact-status.schema.json`              |
| Plan overview                                | `plan-overview`                | the output of `phax plans overview --json`, never saved                                                                                      | `parsePlanOverview`              | `json/plan-overview.schema.json`                |
| Plan lint                                    | `plan-lint`                    | the output of `phax plans lint --json`, never saved                                                                                          | `parsePlanLint`                  | `json/plan-lint.schema.json`                    |
| Finding list                                 | `finding-list`                 | the output of `phax finding list --json`, never saved                                                                                        | `parseFindingList`               | `json/finding-list.schema.json`                 |
| Finding fate record manifest                 | `finding-fate-record-manifest` | the `record.json` of a finding's fate record on `phax/records/v1`, keyed `<runId>/finding/<id>/<NN>`                                         | `parseFindingFateRecordManifest` | `json/finding-fate-record-manifest.schema.json` |
| Spec document                                | `spec-document`                | `.json` sidecar beside a headless-authored spec                                                                                              | `parseSpecDocument`              | `json/spec-document.schema.json`                |
| Plan document                                | `plan-document`                | `.json` sidecar beside a headless-authored plan                                                                                              | `parsePlanDocument`              | `json/plan-document.schema.json`                |
| Hand decision answer                         | `hand-decision-answer`         | kept at its 0.25.0 shape and retired at 0.32.0: still read, never written; replaced by the two formats below                                 | `parseHandDecisionAnswer`        | `json/hand-decision-answer.schema.json`         |
| Spec hand decision answer                    | `spec-hand-decision-answer`    | a decide session's final message over a hand-authored spec                                                                                   | `parseSpecHandDecisionAnswer`    | `json/spec-hand-decision-answer.schema.json`    |
| Plan hand decision answer                    | `plan-hand-decision-answer`    | a decide session's final message over a hand-authored plan                                                                                   | `parsePlanHandDecisionAnswer`    | `json/plan-hand-decision-answer.schema.json`    |
| Decide verdicts                              | `decide-verdicts`              | the file a person writes for `phax artifact decide --verdicts`                                                                               | `parseDecideVerdicts`            | `json/decide-verdicts.schema.json`              |
| Plan extraction                              | `phax-plan-extraction`         | the fallback extraction model's final message over a plan.md the deterministic parser could not read                                         | `parsePhaxPlanExtraction`        | `json/phax-plan-extraction.schema.json`         |
| Code review answer                           | `code-review-answer`           | the final message of a headless code review session                                                                                          | `parseCodeReviewAnswer`          | `json/code-review-answer.schema.json`           |
| Compliance review answer                     | `compliance-review-answer`     | the final message of a compliance review session                                                                                             | `parseComplianceReviewAnswer`    | `json/compliance-review-answer.schema.json`     |
| Record manifest (union)                      | `record-manifest`              | every `record.json` on `phax/records/v1` except a finding's fate record (`<runId>/finding/<id>/<NN>`, see `parseFindingFateRecordManifest`)  | `parseRecordManifest`            | `json/record-manifest.schema.json`              |

Spec and plan documents carry open and arbitrated questions, and every surface element of a spec carries a one-line `summary`. A spec sidecar stamped below 0.27.0, or written before `$schema`, is lifted with a summary placeholder on every surface element. `approve` and `complete` refuse a spec that still holds a placeholder.

phax lifts some sidecars when it reads them, and `phax artifact migrate-documents` stamps them again at the current shape. Those are a spec sidecar written in an older shape, and a plan sidecar stamped 0.28.0, 0.26.0, 0.25.0 or 0.20.0. They are also a plan sidecar written before `$schema` without a source spec. An older plan sidecar stays refused.

A plan document holds each phase's test strategy as test lines. In an older plan sidecar, the test strategy is a string, which phax reads through the line format. So a string whose every line follows that format lifts to those lines. A string that holds prose still reads, but `migrate-documents` refuses it, and names the phase and its first line that departs from the format.

A `phax-plan.json` in the 0.26.0 shape or older is written without `testLines`. `phax ls` and `phax session-info` still show it, but `phax resume` and `phax validate --plan` refuse it.

## Read phax files from code

A command's answer reads the same way. With `--json`, every command writes its answer on stdout, stamped with its `$schema`, and writes its messages as JSON lines on stderr. `phax --json-schema` prints the program's contracts as JSON Schema, and `phax --usage` prints the whole command tree. See [Machine answers](docs/json-output.md). For an agent that hands its work to phax, see [Delegating from an agent](docs/delegating.md).

`@lbdremy/phax-schemas` reads all of these files, with phax's own types and verdicts, and without phax installed. `parseDocument` reads any file that carries `$schema`. The JSON Schema of each format is in the package, as `json/<format id>.schema.json`.

```bash
npm install @lbdremy/phax-schemas
```

```js
// read-record.mjs: Node 22+, phax not installed, only @lbdremy/phax-schemas
import { execFileSync } from "node:child_process";
import { parsePhaseRecordManifest } from "@lbdremy/phax-schemas";

const [runId, phaseId] = process.argv[2].split("/"); // "<runId>/phase-01"
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();

// Each commit on the records branch holds only its own record: find the
// record's commit by its trailers, then read the file at that commit.
const sha = git(
  "log",
  "phax/records/v1",
  "--format=%H",
  "--fixed-strings",
  "--all-match",
  `--grep=Run-Id: ${runId}`,
  `--grep=Phase-Id: ${phaseId}`,
  "-1",
);
if (!sha) {
  console.error(`no record for ${runId}/${phaseId} on phax/records/v1`);
  process.exit(1);
}
const raw = git("show", `${sha}:${runId}/${phaseId}/record.json`);

const parsed = parsePhaseRecordManifest(JSON.parse(raw));
if (!parsed.ok) {
  console.error(`record.json: ${parsed.error.path}: ${parsed.error.message}`);
  process.exit(1);
}
const { outcome, usage } = parsed.value; // typed PhaseRecord
console.log(runId, phaseId, outcome, usage.available ? usage.usage.provider : "no usage");
```

```bash
node read-record.mjs <runId>/phase-01
```

A failed parse is a value, and never an exception. `parsed.ok` is then `false`, with a `path` and a `message`. A file stays readable as phax evolves. An older shape still parses, because the format's `toLatest*` function upgrades it in memory, and a fact that phax did not track yet becomes `{ kind: "unknown" }`. A file written by a newer phax asks you to upgrade the package.

Each commit on `phax/records/v1` holds only its own record, so `git show phax/records/v1:<path>` sees only the newest one. Find a record by its commit trailers instead, as the script above does. The trailers are `Run-Id` and `Phase-Id`, or `Authoring-Id`, `Decision-Id` or `Revision-Id`. A review entry's commit carries `Run-Id` and `Review`, and `parseReviewRecordManifest` or `parseRecordManifest` reads its manifest.

To read all the records, list the branch's commits with `git log phax/records/v1 --format=%H`. Read the `record.json` that each commit holds, with `git ls-tree -r --name-only <sha>` and then `git show <sha>:<path>`. Give each one to `parseRecordManifest`, or to `parseFindingFateRecordManifest` for a finding's fate under `<runId>/finding/`.

## Exit codes

| Code | Meaning                                                                           |
| ---- | --------------------------------------------------------------------------------- |
| 0    | Success                                                                           |
| 1    | Generic failure (refusal, no project config)                                      |
| 2    | Plan or config validation                                                         |
| 3    | Unsafe git state                                                                  |
| 4    | Gate failure (fix attempts exhausted, or a step refused)                          |
| 5    | Agent invocation error (Claude, Vibe, or Codex)                                   |
| 6    | Archive blocked by a dirty worktree                                               |
| 7    | Lock conflict                                                                     |
| 8    | Rate or usage limit hit (resumable)                                               |
| 9    | Phase produced no changes (resumable)                                             |
| 10   | Registry corruption                                                               |
| 11   | Security or preflight refusal                                                     |
| 12   | Artifact lifecycle refusal                                                        |
| 13   | Awaiting review at an interactive or held phase (resumable)                       |
| 14   | Provider unreachable: network failure (resumable)                                 |
| 15   | Confirmation required: the command would act; pass --yes, or --dry-run to preview |
| 64   | Refused call: unknown command or option, or an argument that does not decode      |
| 70   | Defect: an unexpected failure, a bug in phax                                      |
| 130  | Interrupted (SIGINT or SIGTERM): `phax run` or `phax resume` saved the run        |

`phax prune` uses a subset of these codes:

- 0 when every selected run was pruned, for a `--dry-run` preview, or when there is nothing to prune.
- 1 when nothing was deleted, because the selection was bad or there is no project config.
- 3 when at least one selected run was kept.
- 7 when a selected run is locked.
- 15 when it would delete a run and was given neither `--yes` nor `--dry-run`.

## Environment

phax reads no environment variable for its configuration values, because they are all in `phax.json`, its layers and the [phax home](docs/phax-home.md). The variables that phax does read are declared input. They are decoded before the command runs, and they are listed in each command's `--help`, in its `--json-schema` under `env`, and in the usage spec. They are:

- `PHAX_HOME`, the phax home, which is `~/.phax/` when the variable is unset. Every command reads it except the completions.
- `CLAUDE_CONFIG_DIR`, `CODEX_HOME` and `VIBE_HOME`, which say where the providers keep their sessions, and where Vibe keeps its agent profiles. The commands that start a provider session read them.
- `SHELL`, which is the default of `phax shell --shell`.

phax asks git for the author and committer identity, which git resolves in its own order, from `GIT_COMMITTER_NAME` and the rest. `NO_COLOR` turns colour off. phax's own end-to-end tests run only with `PHAX_E2E_RUN=1`.

## Troubleshooting

- **`claude` not found.** Install Claude Code and make sure that `claude` is on your `$PATH`. `phax agent probe` lists what phax finds.
- **A gate keeps failing.** The run pauses once the fix attempts are spent. Read the attempt logs, `~/.phax/runs/<namespace>.<name>/phase-NN/checks-attempt-NN.log`. Attempts are numbered once per phase. A resumed phase continues at the next number and never overwrites an earlier attempt's files, so the last attempt is the highest-numbered `checks-attempt-NN.log`. Fix the cause, or raise `agent.maxFixAttempts`, then run `phax resume <run> --yes`, which runs the gate again first. To start the phase over instead, run `phax reset-phase <run> --yes` before you resume.
- **Lock conflict.** Another phax is working on that run, or one died. `phax unlock <run>` clears a stale lock.
- **The handoff is missing.** The phase ended in `handoff_failed`, and the run paused with `handoff-refused` and exit 1, because the phase's handoff draft did not decode after two corrective resumes. `phax resume <run> --yes` runs the handoff turn again. You can also go back into the phase's session with `phax enter-phase <run> <phase-id>`, because `phax enter` opens only the final phase's session. See [When a run stops](#when-a-run-stops).
- **A rate or usage limit.** The run stopped at exit 8 and keeps its place. Run `phax resume <run> --yes` when the limit resets.
- **A failed agent session.** A command printed `✗ <provider> session failed (<kind>): …`, with the files to read, which give the cause, `agent-error.log` and the transcript. Read [Troubleshooting a failed agent session](docs/agent-session-failures.md) to tell whether to retry, resume or fix something.
- **Exit 14: the provider could not be reached.** The network was down. Retry the printed command once the network is back. A paused run lists as `rate_limited`, and `phax resume <run> --yes` continues it straight away, in a new provider session in the same worktree. A Codex session keeps waiting for the network instead of ending, so interrupt it, then resume. When a record is refused right after the failure, with `following the failed session`, the refusal was a consequence of the outage, and the retry writes the record. See [Troubleshooting a failed agent session](docs/agent-session-failures.md).
- **Records refused: the visibility could not be determined.** The refusal quotes the first line of `gh`'s own message. For a network failure, retry once the network is back. For an authentication failure, run `gh auth login`, then retry. Only when `gh` failed for another reason, such as a missing GitHub remote, set `records.destination.acknowledgedUnknownVisibility`, and only once you have confirmed that the repository is private.
- **A plan with a source spec is refused for lacking `completes-spec`.** A plan whose `source-spec` names a spec must carry `completes-spec: true` or `false`. `true` means that its run completes the spec, and `false` means that more plans follow. Without the key, `plans lint`, `artifact approve` and `run` refuse the plan with exit 12. Add the key by hand. If the plan is Approved, re-approve it, because changing the value makes it stale. A headless plan's older `.json` sidecar lacks `completesSpec` too, so re-author the sidecar or delete it.
- **Approval records are per-artifact files.** Approval records used to be one shared ledger per kind. Each record is now a file of its own under `docs/plans/approvals/` and `docs/specs/approvals/`. After upgrading, `phax artifact approve` and `phax run` refuse with exit 12 while `docs/plans/approvals.json` or `docs/specs/approvals.json` exists. Run the one-time migration, which splits both ledgers into record files in one commit:

  ```console
  $ phax artifact approve docs/plans/2610051200-foo-plan.md
  ✗ docs/plans/approvals.json is an approval ledger from an older phax — run `phax artifact migrate-approvals` first
  $ phax artifact migrate-approvals
  docs/plans/approvals.json → 1 record file
    docs/plans/approvals/2606291247-smolvm-isolation-spike-plan.json
  committed a1b2c3d chore(approvals): migrate approval ledgers to record files
  $ phax artifact approve docs/plans/2610051200-foo-plan.md   # now writes docs/plans/approvals/2610051200-foo-plan.json
  ```

- **Approvals name their approver.** `phax artifact approve` and `phax artifact reopen` now take `--by operator` or `--by machine:<grant>`, where the grant is a kebab-case slug. Without a terminal, they refuse with exit 12 unless they are given `--by`, so add it to scripts and loops. From a terminal, the default is the operator, named as git names the committer, from `GIT_COMMITTER_NAME` or else `user.name`. An operator approval refuses when neither is set. New approval records carry `approvedBy`. Records written earlier read as `unattributed`, and a read never rewrites them.

- **Spec and plan documents carry questions.** A spec or a plan can hold open and arbitrated questions, each named by an id, and `phax artifact status` prints a `Questions:` line that counts them. After upgrading, run `phax artifact migrate-documents` once in the main checkout, because `phax artifact approve` and `phax artifact reopen` refuse with exit 12 until every live headless sidecar is at its current shape.

  The command rewrites each older sidecar and re-renders its body, keeping the frontmatter. It commits exactly what it wrote, in one commit. It refuses and writes nothing when a sidecar is invalid, when a body is not its sidecar's own rendering, or when a path it would write has an uncommitted change. A body that is not its sidecar's rendering holds a hand edit, which the command would overwrite. The command names the Approved artifacts that it leaves edited since approval, with their open question ids, and the plans that it leaves stale.

  A spec question whose rationale opens with `Decided by the author on <date>` becomes arbitrated, lifted and unattributed, and every other question stays open. `abandon` is not refused. `complete`, with exit 12, and run completion refuse only a spec of the current shape that still holds a summary placeholder. Each surface element of a spec now carries a `summary`. A sidecar stamped below 0.27.0, or written before `$schema`, is lifted with a placeholder on every element. `migrate-documents` restamps such a sidecar and counts the summaries to write for each spec. `approve` and `complete` refuse a spec until every placeholder is replaced.

- **`migrate-documents` refuses a plan whose test strategy is prose.** A plan document now holds each phase's test strategy as test lines. A plan sidecar stamped 0.26.0 or below is lifted to those lines when every line of its test strategy follows the line format. A sidecar that holds prose is refused with exit 12, and nothing is written. The refusal names the phase and its first line that departs from the format:

  ```console
  $ phax artifact migrate-documents
  ✗ migrate refused: docs/plans/2610230951-interactive-phases-plan.md phase-01 testStrategy line 1 departs from the test line format: "Write `tests/unit/hold.test.ts` first."
    Rewrite each phase's test strategy in the line format, in the sidecar and plan.md alike, or re-author the plan, then rerun.
  ```

  Each line reads `- <guarantee> — <size> · <technique> · <oracle> · <loop>[ · <criterion>]`. The lines go one per line under the phase's `### Test strategy` heading, or the heading holds a lone `- (none)`.

For anything else, `phax report <run>` opens a GitHub issue with the run's telemetry.

## CLI command reference

<!-- BEGIN GENERATED CLI REFERENCE -->

Full CLI reference: [`docs/cli/reference.md`](docs/cli/reference.md).

- `phax validate [--plan <path>] [--json]` — Checks that the configuration decodes and, with --plan, that the given phax-plan.json decodes. The config layers (phax.json, phax.local.json and the phax home's config.json, which is ~/.phax/config.json unless PHAX_HOME is set) are merged and decoded; a user overlay that carries assignments is refused, because assignments is accepted only in phax.json.
- `phax unlock [--force] [--json] <short-name>` — Remove a stale run lock; use --force to remove any lock
- `phax enter [--json] <short-name>` — Attaches to the kept-open agent session in the final worktree, so you can review the agent's work, ask follow-up questions, or apply manual fixes interactively.
- `phax enter-phase [--new-session] [--json] <short-name> <phase-id>` — Continues a phase's agent session interactively in the phase's worktree: claude-code with `claude --resume` and codex with `codex resume`; mistral-vibe has no verified interactive resume. The session carries the phase's own filesystem, network and MCP posture, rebuilt from its security.json; a phase whose security.json cannot be read is refused rather than opened unconfined. Useful for inspecting intermediate state or debugging a phase that has not yet been committed to main.
- `phax session-info [--debug] [--json] <short-name>` — Prints diagnostic information about a run: its current state, active phase, worktree path, and agent session id. For a run in awaiting_review it prints the stop's cause, the stopped phase, its worktree, the seed and the current session with the phax enter-phase command that continues it. A held stop reads `headless, committed <short sha>`, and its session is the builder's. Read-only — no side effects.
- `phax shell [--shell <path>] [--json] <short-name>` — Opens an interactive shell in the final worktree. Useful for manually inspecting files, running tests, or executing commands outside the agent session. For a run in awaiting_review it opens the stopped phase's worktree.
- `phax path [--json] <short-name>` — Prints the absolute path to the final worktree on a single line. Useful in scripts: cd $(phax path my-run) or for piping to other tools. For a run in awaiting_review it prints the stopped phase's worktree.
- `phax open [--json] <short-name>` — Opens the final worktree with the system's default opener (`open` on macOS, `xdg-open` elsewhere), as if you ran that opener on the worktree path. For a run in awaiting_review it opens the stopped phase's worktree. To open the worktree in an editor of your choice, run that editor on the path that `phax path <run>` prints.
- `phax ls [FLAGS]` — Lists runs from the local registry (~/.phax/runs/). In a project, lists that project's runs: those of the namespace its phax.json names, from its state root, a phase worktree's project included. --all lists every run of that registry, every project. --linked adds the runs of the code repository phax.json links (code.root), each read from its own project's state root; only --linked reads the linked phax.json, and it refuses (exit 1) when phax.json links none or the link does not resolve. --linked and --all are exclusive. Outside a project (no git repository, or no phax.json in it), lists every run of the phax home's registry, under the state.root the home's config.json sets, if any.
- `phax archive [--force] [--json] <short-name>` — Archives a run by moving its worktrees under ~/.phax/archive/<namespace>.<short-name>/ and marking it archived in the registry. Nothing is destructively deleted — every phase's working state is preserved.
- `phax prune [FLAGS] [short-name]…` — Deletes each selected archived run of the current namespace for real: its archive folder under ~/.phax/archive/<namespace>.<short-name>/, its worktree metadata in the current repository, its local branches (<branch> and <branch>--phase-NN) and, last, its registry entry — so its name and disk space come back. Before deleting the archive folder, it keeps the run's cost ledger: runs/cost-ledger.json is copied byte for byte to ~/.phax/cost-ledgers/<namespace>.<short-name>.<run-id>.json, and a failed copy keeps the run. Select runs by name (short or <namespace>.<short-name>) or with --all; only archived runs of the current namespace can be pruned, and an unknown, non-archived or other-namespace name refuses the whole command. Never touches records on phax/records/v1, remote branches, remote-tracking refs or pull requests, and never contacts a remote.
- `phax cost [SUBCOMMAND]` — Parent command for the runs' cost ledgers. Every run keeps cost-ledger.json in its run folder: one entry per Claude invocation (phase turn, fix attempt, handoff generation, compliance review, code review) with its own API-list cost, tokens per model, agent duration, end time and subscription-window samples. phax archive moves it with the run, and phax prune keeps a copy under ~/.phax/cost-ledgers/.
- `phax cost backfill [--json]` — Writes cost-ledger.json for every run in the registry, across namespaces, that has none, derived from the Claude streams its run folder kept: each phase's output.jsonl, fix-attempt-NN.jsonl and handoff-generation.jsonl (reset phase folders first), then compliance-review.session.jsonl, compliance-review-retry.session.jsonl, code-review.session.jsonl and code-review-retry.session.jsonl. It reads the active run folder (~/.phax/runs/<namespace>.<short-name>/) or the archived one (~/.phax/archive/<namespace>.<short-name>/runs/). Each entry is the invocation's own cost, corrected when Claude Code reports a resumed session cumulatively; its end time is the stream's modification time, and an interrupted invocation carries no duration. A run with no Claude stream gets an empty ledger.
- `phax run <FLAGS> [short-name]` — phax run extracts the plan from the plan.md that --plan names and registers the run. It runs each phase in turn in its own Git worktree, with the configured AI agent.
- `phax review-handoff [--allow-partial] [--json] <short-name>` — Regenerate review-handoff.md and global file reconciliation for a review_open run
- `phax publish-pr [--json] <short-name>` — Pushes the final worktree branch to the GitHub remote and creates a pull request, or reuses an existing PR for the same branch. Requires a GitHub remote and gh CLI authentication.
- `phax review-compliance [--json] <short-name>` — Runs a plan-compliance review by invoking the AI agent with the run's handoff artifacts and the original plan. The agent session is read-only and writes no file. On Claude Code its shell is limited to the read-only git prefixes (log, diff, show, status, ls-files, blame), which run with your user's rights, without an OS sandbox; on Mistral Vibe, bash is prefix-allowlisted to the same commands, without an OS sandbox; on Codex, the read-only OS sandbox blocks writes and the network but lets any reading command run. It answers a structured verdict with its final message, per phase, with two ledgers (unplanned changes and unmet promises). phax writes compliance-review.json (the answer as given) and compliance-review.md (rendered from it) in the run folder; when records are enabled, it also commits the review entry to the records of the run's own project, even when the run belongs to another project.
- `phax review-code [FLAGS] <short-name>` — Opens an interactive, pre-prompted code-review session for a review_open run by launching the AI agent in the run's worktree with the code-review prompt. The prompt carries the phax-review skill: the project's copy at .claude/skills/phax-review/SKILL.md in the run's worktree when it has one, else the bundled skill. The session is resumable: re-running resumes the existing session, while --new-session starts fresh. The developer takes over the session to investigate, discuss, and apply fixes.
- `phax finding [SUBCOMMAND]` — Read the findings of a run's reviews and their fates
- `phax finding list [--json] <short-name>` — Lists every finding of a run's code and compliance reviews: its id (F<n> for a code-review finding, C<n> for a compliance finding, numbered across the run's reviews), severity, location, message and fate. A fate is open (no fate record), fixed, dismissed, deferred, or unrecorded (the review was persisted before finding ids existed, so its ids were given by position). Nothing is written or fetched. Reads local files and git only; it never calls GitHub. Exits 1 for a run that cannot be resolved, a review document or fate record that cannot be read, a file failure, or a git failure while looking for a fix, and 2 for an invalid configuration.
- `phax finding fix [FLAGS] <short-name> [operand]…` — Commits exactly the paths named after -- in the run's final worktree, while the run is open for review (review_open), and records each named finding as fixed on the phax/records/v1 branch. Other staged or unstaged changes stay where they are.
- `phax finding dismiss <FLAGS> <short-name> [id]…` — Records each named finding as dismissed on the phax/records/v1 branch, with --why as the reason: a decided verdict that chooses dismiss and abandons fix and defer, whose case for fixing is the finding's suggestion (a code-review finding) or its message (a compliance finding). One record per id, in the order named.
- `phax finding defer <FLAGS> <short-name> [id]…` — Records each named finding as deferred on the phax/records/v1 branch, to the tracked file --to names (a brief, a spec, NEXT_STEPS.md), with --why as the reason. The path is read relative to the current directory within its checkout, must be a file tracked at HEAD, and is recorded relative to the repository root. One record per id, in the order named.
- `phax finding post [--json] <short-name> [id]…` — Posts, on the run's pull request, one comment per named finding of an already settled fate, in the order named: the finding's id, fate, location and message, then the commit that fixed it (with the branch it was found on, when found) and its fate key (the run id and the finding id), the reason it was dismissed, or the file that takes it over. A call naming a fixed finding first asks GitHub the pull request's state. Closed, the call is refused, pushing and posting nothing. A run whose publication.json names none has nothing to post.
- `phax adjust-plan <FLAGS> <plan>` — Opens an interactive, pre-prompted session to help you adjust a plan.md after a landed run has introduced drift. The session establishes which of the plan's declared files, line references, and decisions are invalidated by the landed run's actual changes, asks clarifying questions where needed, proposes concrete edits and waits for your explicit approval, and only then edits and commits the plan — all interactively within the session. The command itself mutates nothing.
- `phax brief [--json] [path]…` — Asks the brief provider configured as "brief": { "command": …, "push": … } in phax.json, phax.local.json or ~/.phax/config.json which rules cover the given paths, what fails there and how to fix it. Paths resolve against the current directory, may not exist yet, and must lie inside the working tree; they are sent relative to its root, deduplicated, in the order given. Config is read from the repository's main checkout; the provider runs from the working tree's root, with no shell, one brief request on stdin, and a fixed 60-second limit.
- `phax architecture [--json] [path]…` — Asks the architecture provider configured as "architecture": { "command": … } in phax.json, phax.local.json or ~/.phax/config.json for the repository's architecture, and prints its report: the Markdown body, then the report's parts rendered to Markdown, then the owner's assignment bounds (phax.json "assignments") as a "## Bounds" list, each as assignments[N] with its model and effort range; a part bound shows its part's name and globs, and a path-scoped report that does not carry the part says to run the command with no path for its globs. With no path, it asks about the whole repository; with paths, about the parts that hold them. Paths resolve against the current directory, may not exist yet, and must lie inside the working tree. Config is read from the repository's main checkout; the provider runs from the working tree's root, with no shell, one architecture request on stdin, and a fixed 60-second limit.
- `phax handoff [SUBCOMMAND]` — Before a phase's handoff turn, phax writes .phax-context/handoff.json, a draft listing every deviation of the phase's file reconciliation, and a copy of that reconciliation as .phax-context/file-reconciliation.json. These commands fill and check the draft, reading only those two files of the phase worktree they run in; outside one, or with no reconciliation in it, each exits 1 saying it works on a phase worktree's handoff draft and reconciliation.
- `phax handoff justify <FLAGS> <path>…` — Adds to .phax-context/handoff.json one justification naming exactly the given deviation paths, with --why as its reason. One reason may cover several paths, and each path is covered once: a path that is not a deviation of the phase (a rename's old path included: name its new path) or that another justification already covers is refused with exit 1, and the draft is left unchanged. --replace first takes the named paths out of the justifications that cover them, dropping one left empty, then adds the new one.
- `phax handoff add [FLAGS] <field> <value>` — Appends the value to the named section of .phax-context/handoff.json: delivered (what exists now that did not before), decision (with --why, its reason), location (a file path, with --names, the comma-separated names a reader uses there) or must-know (a fact a reader needs that the code does not show). An unknown field, an empty value, a decision without --why or a location without --names is a refused call, exit 64, and the draft is left unchanged.
- `phax handoff check [--json] [file]` — Judges a phase-handoff document against the phase's reconciliation with the decoder and the coverage check phax applies after the handoff turn, and prints every finding: each decoder issue by its field, each deviation no justification covers by its path and kind, each justification path that is not a deviation (a rename's old path names the new one) and each path named twice. A path written only in a text field covers nothing. With no argument it checks .phax-context/handoff.json; with a file, that file, relative to the current directory; with -, the document piped on stdin (a terminal on stdin is a refused call, exit 64). Exits 0 when the document is accepted, 1 when there is a finding.
- `phax handoff deviations [--json]` — Prints each deviation of the phase's reconciliation on its own line, its kind then its path (a rename by its new path, with the old one it came from), in the reconciliation's order, then a blank line and the deviation paths as one JSON array.
- `phax init [FLAGS]` — Creates phax.json in the current directory, its $schema naming the published phax-config format. Use --force to overwrite an existing phax.json. Does not connect to any network or external service.
- `phax report [--no-gist] [--json] [short-name]` — Creates a GitHub issue from local run telemetry. By default, uploads the full log as a secret GitHub gist and links it in the issue body. Use --no-gist to inline the log directly.
- `phax completions [--json] <shell>` — Generate a shell completion script (zsh, bash, fish, nu, powershell). Requires the usage CLI.
- `phax resume [FLAGS] <short-name>` — Picks up a run from its next pending phase, re-entering the same execution loop as phax run. --dry-run prints where it would resume and exits 0, changing nothing; --yes proceeds. Without either, a call that would resume exits 15 with a sentence naming both, asking nothing, on a terminal or not.
- `phax reset-phase [FLAGS] <short-name> [phase-id]` — Resets a stuck or failed phase: its folder is archived, its worktree and branch are removed, and the run becomes resumable so phax resume starts the phase over. --dry-run previews what the reset would discard and exits 0, changing nothing; --yes resets. Without either, a call that would reset exits 15 with a sentence naming both, asking nothing, on a terminal or not.
- `phax agent [SUBCOMMAND]` — Inspect and manage model routing and provider configuration
- `phax agent models [--json]` — Print the routing table and provider priority
- `phax agent resolve <FLAGS>` — Show how a model+effort request resolves to a provider and concrete model
- `phax agent probe [--json]` — Check which provider executables are available on PATH; never throws on an unavailable provider
- `phax agent setup [SUBCOMMAND]` — Set up provider integrations
- `phax agent setup providers [FLAGS]` — Write providers.json in the phax home from live executable probes; a first write enables the installed providers, an existing file keeps its flags (preview with --dry-run, write with --yes)
- `phax security [SUBCOMMAND]` — Security-related commands
- `phax security status [--json]` — Show provider security capabilities and availability
- `phax skills [SUBCOMMAND]` — Manage PHAX skills
- `phax skills install <FLAGS> [skill]` — Install bundled PHAX skills into an agent's native skill directory
- `phax schema [SUBCOMMAND]` — Upgrade the configuration layers to the running phax
- `phax schema upgrade [--json]` — Stamp phax.json and its overlays with their published format when a release asks; changes only $schema and version
- `phax artifact [SUBCOMMAND]` — Parent command for inspecting and transitioning the lifecycle status of a spec (docs/specs/) or plan (docs/plans/). Specs carry Draft, Approved, Abandoned, or Completed; plans additionally carry Stale. Transitioning to a terminal status (Abandoned, Completed) moves the file into the artifact's archive/ subdirectory as part of the transition. A headless-authored artifact's JSON document sidecar (<name>.json beside the .md) travels with it: every transition's write-set includes it, and a terminal transition moves it into archive/ alongside the .md. Illegal transitions and validation failures (missing frontmatter block, unknown status, status/location disagreement) refuse with exit code 12.
- `phax artifact status [--json] <path>` — Reports an artifact's kind (spec or plan), current status, and the legal transitions from that status (an Approved spec or plan lists Draft, reached with phax artifact reopen).
- `phax artifact approve [--by <arbiter>] [--json] <path>` — Transitions an artifact to Approved. Legal from Draft (both kinds) and from Stale (plans only); re-approving an already-Approved artifact re-records the approval, refreshing its timestamp and baseline — this is the correct way to record an in-place revision of a spec, not editing the date by hand. Rewrites the frontmatter status key in place. An Approved artifact goes back to Draft only through `phax artifact reopen`, which voids the approval.
- `phax artifact stale [--json] <path>` — Manually marks a plan Stale. Legal from Approved only — Stale has no automatic trigger (that belongs to a future lineage spec). Rewrites the frontmatter status key in place.
- `phax artifact abandon [--json] <path>` — Abandons an artifact — a terminal status distinct from Completed, for work dropped without execution. Legal from Draft or Approved (specs) or Draft, Approved, or Stale (plans).
- `phax artifact complete [--json] <path>` — Completes an artifact — a terminal status for work that ran to completion. Legal from Approved (specs) or Approved or Stale (plans).
- `phax artifact reopen [--by <arbiter>] [--json] <path>` — Reopens an artifact back to Draft, voiding its approval, for when it must be revised before re-approval. Legal from Approved (specs and plans) and from Stale (plans only); a Draft, Completed or Abandoned artifact is refused with exit 12 and nothing is written. Rewrites the frontmatter status key in place and clears the `approved` stamp.
- `phax artifact decide [FLAGS] <path>` — Decides a Draft spec's or plan's open questions in one of two modes: with the operator in an interactive Claude Code session (the default), or from a verdicts file with --verdicts (below).
- `phax artifact revise [FLAGS] <path>` — Revises a Draft spec or plan that was authored headlessly (its JSON sidecar beside the .md, in sync with it) from an amendment: a change request in prose, read from a file or from stdin (-; a terminal on stdin is refused with exit 64, and so is an empty amendment). A hand-authored artifact has no sidecar and is refused: edit it directly.
- `phax artifact new [SUBCOMMAND]` — Parent command for creating a Draft spec or plan named from the current UTC minute: <YYMMDDHHMM>-<slug>.md for a spec, <YYMMDDHHMM>-<slug>-plan.md for a plan. The instant is captured when the command runs, never chosen or backdated. A bad slug, an existing target name, or (for a plan) a --spec that is missing or not a spec, a --spec without exactly one of --last/--not-last, or either flag without --spec all refuse with exit code 12 before anything is written.
- `phax artifact new spec [FLAGS] <slug>` — Creates a Draft spec at docs/specs/<YYMMDDHHMM>-<slug>.md, with a frontmatter-only skeleton (status, date, audience, scope). The slug must match `[a-z0-9]+(-[a-z0-9]+)*`.
- `phax artifact new plan [FLAGS] <slug>` — Creates a Draft plan at docs/plans/<YYMMDDHHMM>-<slug>-plan.md, with a frontmatter-only skeleton (status, source-spec, and completes-spec when a spec is bound). The slug must match `[a-z0-9]+(-[a-z0-9]+)*`.
- `phax artifact schema [--json] <kind>` — Prints the JSON Schema of the experimental spec document (kind spec) or plan document (kind plan), or of a decide verdicts file (kind verdicts, the input of `phax artifact decide --verdicts`), pretty-printed to stdout, so a consumer can read the contract a headless authoring session must satisfy, or the file to write, without a model call.
- `phax artifact migrate-approvals [--json]` — Reads docs/plans/approvals.json and docs/specs/approvals.json in any released shape, writes one record file per entry under docs/plans/approvals/ and docs/specs/approvals/, deletes the ledgers, and commits exactly those paths in one commit. Exits 0 when migrated or when there is nothing to migrate; exits 12, writing nothing, on an unreadable ledger, an entry that is not a live artifact path, an uncommitted change to any path it would write, or an existing record file holding a different record.
- `phax artifact migrate-documents [--gate-profile <id>] [--json]` — Rewrites every live spec and plan sidecar (a <name>.json directly under docs/specs/ or docs/plans/ beside its <name>.md) stamped below its document format's current shape, or written before $schema, at that shape, and re-renders its body in the current layout, keeping its frontmatter byte for byte. Archived artifacts, hand-authored artifacts and approval record files are never touched.
- `phax plans [SUBCOMMAND]` — Parent command for reporting on plans: the mechanical defects of a single plan (lint), a plan laid out phase by phase with its planned files by architecture part, its test lines and the coverage of its source spec's criteria (overview), a plan's API-list cost and its fit in the subscription windows (estimate), staleness of Approved plans against their recorded approval, and cross-plan file overlap.
- `phax plans status [--apply] [--json]` — Reports every live, Approved plan's staleness against the ground it was approved against: the declared source spec's content, the plan's own content, and the files changed since the recorded baseline intersected with the plan's footprint. Each stale entry names its reasons (spec-changed, ground-changed, self-changed) with evidence; a plan with no approval record — or one whose baseline commit no longer exists — reports missing-record, which renders as stale. In a project that declares a code link, ground-changed is judged in the code repository from the approval's code baseline. This is a report, not a gate: it exits 0 whether or not stale plans exist. Use --apply to flip stale-computed plans Approved -> Stale as an explicit gesture (the flip is never automatic). Use --json for machine-readable output.
- `phax plans overlap [FLAGS] <plan>…` — Reports which of two or more plans can run in parallel without a merge conflict — predicted from each plan's declared file-sets, or confirmed against a landed run's actual diff.
- `phax plans lint [--json] <plan>` — Reports every mechanical defect of a plan.md that phax can establish before a run, as findings with a severity (error or warning), a check, and the phase they concern.
- `phax plans overview [--json] <plan>` — Lays a plan out before it runs. For each phase in plan order it shows the model, effort and mode, the acceptance role (an acceptance phase and the phase that passes it, or none), the planned files to create and edit grouped by architecture part, and the test lines. It ends with the coverage of the source spec's acceptance criteria: each criterion with the phases and loops whose test lines name it (`phase-02 in-phase ×2` when two lines of a phase and loop name it), then the criteria no line names. Cost is not shown; `phax plans estimate` keeps that.
- `phax plans estimate [--no-probe] [--json] <plan>` — Estimate a plan's API-list cost and whether it fits the subscription windows now. Reports P10/P50/P90 in API-list dollars for each phase and for the run, then a verdict on the Claude subscription windows left right now.
- `phax records [SUBCOMMAND]` — Manage phax run records
- `phax records init [--force] [--json]` — Configure records for this project (transcript, destination, auto-push)
- `phax records sync [--replay] [--json]` — Fetch the records remote and bring the local records branch level with it
- `phax records status [--json]` — Show pending (unpushed) records, by run and phase
- `phax records list [--run <id>] [--json]` — List records present: phase records by run, phase, and verified surfaces; review entries by run and review; authoring and decision records by id and artifact
- `phax records explain [FLAGS] <sha>` — Explains a commit from its record. A run-level review entry's own commit on phax/records/v1 (Run-Id and Review trailers) is a record, not a source commit: explain names the run and the review and prints the git show that reads the review's file, and exits 0.
- `phax help [SUBCOMMAND]` — Print the help of a command, or one of its topics
- `phax help validate [topic]` — Print the help of phax validate, or one of its topics
- `phax help enter-phase [topic]` — Print the help of phax enter-phase, or one of its topics
- `phax help ls [topic]` — Print the help of phax ls, or one of its topics
- `phax help prune [topic]` — Print the help of phax prune, or one of its topics
- `phax help run [topic]` — Print the help of phax run, or one of its topics
- `phax help review-compliance [topic]` — Print the help of phax review-compliance, or one of its topics
- `phax help review-code [topic]` — Print the help of phax review-code, or one of its topics
- `phax help finding [SUBCOMMAND]` — The commands of phax finding that have topics
- `phax help finding list [topic]` — Print the help of phax finding list, or one of its topics
- `phax help finding fix [topic]` — Print the help of phax finding fix, or one of its topics
- `phax help finding dismiss [topic]` — Print the help of phax finding dismiss, or one of its topics
- `phax help finding defer [topic]` — Print the help of phax finding defer, or one of its topics
- `phax help finding post [topic]` — Print the help of phax finding post, or one of its topics
- `phax help brief [topic]` — Print the help of phax brief, or one of its topics
- `phax help architecture [topic]` — Print the help of phax architecture, or one of its topics
- `phax help resume [topic]` — Print the help of phax resume, or one of its topics
- `phax help reset-phase [topic]` — Print the help of phax reset-phase, or one of its topics
- `phax help artifact [SUBCOMMAND]` — The commands of phax artifact that have topics
- `phax help artifact status [topic]` — Print the help of phax artifact status, or one of its topics
- `phax help artifact approve [topic]` — Print the help of phax artifact approve, or one of its topics
- `phax help artifact reopen [topic]` — Print the help of phax artifact reopen, or one of its topics
- `phax help artifact decide [topic]` — Print the help of phax artifact decide, or one of its topics
- `phax help artifact revise [topic]` — Print the help of phax artifact revise, or one of its topics
- `phax help artifact new [SUBCOMMAND]` — The commands of phax artifact new that have topics
- `phax help artifact new spec [topic]` — Print the help of phax artifact new spec, or one of its topics
- `phax help artifact new plan [topic]` — Print the help of phax artifact new plan, or one of its topics
- `phax help artifact migrate-documents [topic]` — Print the help of phax artifact migrate-documents, or one of its topics
- `phax help plans [SUBCOMMAND]` — The commands of phax plans that have topics
- `phax help plans overlap [topic]` — Print the help of phax plans overlap, or one of its topics
- `phax help plans lint [topic]` — Print the help of phax plans lint, or one of its topics
- `phax help plans overview [topic]` — Print the help of phax plans overview, or one of its topics
- `phax help plans estimate [topic]` — Print the help of phax plans estimate, or one of its topics
- `phax help records [SUBCOMMAND]` — The commands of phax records that have topics
- `phax help records explain [topic]` — Print the help of phax records explain, or one of its topics

<!-- END GENERATED CLI REFERENCE -->
