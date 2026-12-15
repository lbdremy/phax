# Entire vs. phax

> This page compares Entire and phax side by side. It was last checked on 2026-11-25 against Entire CLI v0.13.4, dated 2026-11-13, and against phax 0.43.0. For Entire, the sources are its website, [entire.com](https://entire.com), where entire.io redirects, its docs at [docs.entire.com](https://docs.entire.com), and the README, CHANGELOG and `docs/` of [`entireio/cli`](https://github.com/entireio/cli).

## The one-line difference

**Entire records the session behind a commit, whichever agent wrote it; phax
runs the agent and records what its checks said.** Entire is a Git forge with a
CLI whose hooks capture agent sessions as checkpoints and link them to your
commits. phax is verified delegation: it starts the agent itself, lets a phase
commit only when your project's gates exit green, and keeps the gate results,
the file reconciliation and the handoff beside the transcript. Both keep the
history in Git; they differ in what that history can prove.

## What Entire is, concretely

You install the CLI with Homebrew, with an install script, or with PowerShell on Windows, and you run `entire enable` in a repository. The command "works in any Git repository, no account needed", and it installs agent hooks and Git hooks. You then use your agent and commit as usual. In the [README](https://github.com/entireio/cli#agent-sessions)'s words, "each commit that includes agent work gets a **checkpoint** — the prompts, transcript, and files touched — linked to the commit by an `Entire-Checkpoint` trailer. Entire never adds commits to your branch; by default, checkpoints are stored as their own Git refs (`refs/entire/checkpoints/…`) and pushed alongside your code."

```
entire checkpoint explain <id>    # the prompt, transcript, and files behind one
entire why FILE:LINE              # from a line to its commit, checkpoint, prompt
entire search "how was auth changed"
```

The [docs](https://docs.entire.com/guides/sessions/overview) list what a checkpoint stores. It holds the linked commit, the sessions behind the change, "prompts and transcript", "tool activity", "changed files", "token usage, when available", and AI attribution for the changed lines. Checkpoints can also go to a [separate repository](https://docs.entire.com/guides/checkpoints/store-checkpoints-in-another-repo) instead of the code's. The README is plain about what this exposes. It says "**Session transcripts are pushed to your Git remote**", and "Entire redacts detected secrets before writing a checkpoint, but redaction is best effort".

The CLI is now one part of a larger product, and the README opens with that product: "Entire is a Git forge built for agent–human collaboration". Entire hosts repositories, or mirrors your GitHub ones, and it searches sessions together with the code. It also adds **Trails**, which its [docs](https://docs.entire.com/guides/trails/overview) call "our replacement for the pull request for agentic coding". Review agents score every push. [Gates](https://docs.entire.com/guides/trails/gates) are "merge requirements for a Trail", and they cover branch freshness, human approvals, unresolved findings and CI checks.

The _agent that writes the change is still yours_. You start it in your tree, with its own permissions, and Entire's hooks watch it. The agents that Entire starts itself review, summarise or investigate. What checks the work is decided at merge, on a Trail. The CLI is MIT-licensed, and the [billing page](https://docs.entire.com/billing) says "Entire bills only for Agent usage, using prepaid usage credits." It is a 0.x CLI with stable and nightly channels and about 5,350 GitHub stars. It comes from a funded company, and TechCrunch [reported](https://techcrunch.com/2026/02/10/former-github-ceo-raises-record-60m-dev-tool-seed-round-at-300m-valuation/) a $60M seed round in February 2026.

## What phax is, concretely

phax is a compiled CLI, made of a Node launcher and a Deno-compiled binary, and written with Effect and TypeScript. It **drives** an AI coding agent through isolated, gated phases. That agent is Claude Code by default, and it can be Codex or Mistral Vibe once you enable them. You write a spec and a `plan.md`, either by hand with the bundled skills or headlessly with `phax artifact new spec|plan --headless --brief`, and you approve them. `phax run` refuses a plan that is not Approved or that has gone Stale. Otherwise it executes each phase in its **own git worktree**, and it runs your project's **gate profile** after each phase, with a same-session fix loop. It commits only when the gate passes, and it reconciles the planned files against the actual diff. The run stops at `review_open`, with a review handoff, an optional compliance review, an optional headless code review and an optional GitHub PR. Each finding of the code review gets a fate, which is fixed, dismissed or deferred.

When records are turned on, every phase leaves its manifest, gate results, reconciliation, diff and handoff on a `phax/records/v1` branch, together with its transcript if you keep it. Every run also keeps a cost ledger of its Claude Code invocations. phax _is_ the runtime, and it spawns the agent headlessly. It records its own runs only.

## Side-by-side

| Axis                     | Entire                                                                                                                                              | phax                                                                                                                                                 |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| **What it is**           | A Git forge, and a CLI that captures agent sessions through hooks                                                                                   | A compiled CLI that runs the agent through an approved plan                                                                                          |
| **Which sessions**       | Every session of an enabled agent in the repository, whoever started it; past sessions can be imported or attached                                  | Only phax's own: phases, headless authoring, decisions, revisions, reviews. A session outside a run leaves no record                                 |
| **What is captured**     | Prompts, transcript, tool activity, changed files, token usage "when available", commit-level AI attribution                                        | Prompt, diff, handoff, logs and the transcript if kept — plus what phax itself did: gate results, file reconciliation, security mode                 |
| **Gate results**         | None in a checkpoint: the commands the agent ran are in its transcript, but no check had to pass                                                    | Every gate attempt with each step's command, result and duration; a `Gate-Log` trailer names the attempt that let the commit through                 |
| **Reconciliation**       | Not in its docs: a Trail carries the intended outcome as prose                                                                                      | Planned versus changed files, per phase and per run, computed by phax and carried into the handoff and the review                                    |
| **Cost**                 | Token counts per session and checkpoint (`entire checkpoint tokens`)                                                                                | `cost-ledger.json` per run: API-list dollars, tokens and duration of each Claude Code invocation (not Codex or Vibe)                                 |
| **Where it is stored**   | One Git ref per checkpoint under `refs/entire/checkpoints/`, pushed with your code by a pre-push hook, or to a separate checkpoint repository       | One commit per record on a `phax/records/v1` branch, in the same repository or a separate one; never force-pushed                                    |
| **Transcript privacy**   | Detected secrets redacted, "best effort"; on a public repository the transcripts are public unless you redirect or stop the upload                  | No redaction; transcripts are optional, and refused on a public repository's own records branch                                                      |
| **Linking a commit**     | An `Entire-Checkpoint: <id>` trailer added by a Git hook                                                                                            | Trailers phax writes when it commits: `Run-Id`, `Phase-Id`, `Model`, `Effort`, `Gate-Log`                                                            |
| **Explaining a commit**  | `entire checkpoint explain <id or commit>`; `entire why` and `entire blame` (labs) go from a line to its commit and prompt; search across all of it | `phax records explain <commit>`: prompt, diff, gates, handoff, transcript, usage. No per-line lookup, no search                                      |
| **Running the work**     | Does not: you start the agent, in your tree, with its permissions                                                                                   | Starts the agent headlessly, each phase in its own worktree, inside the provider's sandbox by default                                                |
| **Gating the work**      | At merge, on a hosted Trail: review agents' findings, human approvals, CI checks. A commit is recorded, never gated                                 | At every phase: the project's gate commands must exit 0 before the commit; then compliance and code review findings, each with a fate                |
| **Recording other work** | Its purpose                                                                                                                                         | Does not: an ad-hoc session, or a commit you make by hand, has no record                                                                             |
| **Agents**               | Eight built-in integrations (Claude Code, Codex, Cursor, Copilot CLI, OpenCode, Antigravity, Factory Droid, Pi) and a protocol to add others        | Claude Code (default), Codex, Mistral Vibe                                                                                                           |
| **Hosted**               | entire.com: hosting and GitHub mirrors in several regions, Trails, search, session views in a browser                                               | None — local only; state under `~/.phax/`                                                                                                            |
| **Footprint**            | MIT CLI in Go for macOS, Linux and Windows; 0.x, stable and nightly channels; a funded company; hosted features free except Agent usage             | Apache-2.0; npm launcher that downloads a binary, macOS and Linux; single maintainer, pre-1.0; local only, three providers, GitHub for pull requests |

## The key distinction

Both answer "why does this commit exist?" from Git, with a trailer on the commit and a record beside it. The difference is **who writes the record, and so what it can contain**:

- **Entire** observes. Hooks in the agent and in Git capture a session that Entire did not start, so it works for any session of any supported agent. The record is what the agent said and did. Whether the change is good is decided later, on a Trail, by review agents, people and CI.
- **phax** drives. It starts the session and makes the commit in the same process, so the record also holds what phax did. That is the gate that had to pass, the plan reconciled with the diff, and each finding's fate. The price is scope, because a session that phax did not start leaves no record.

So Entire is closer to **a forge that keeps every agent session with its
commit**, whoever ran it; phax is **verified delegation**: it runs the work
behind your checks and hands back the evidence with the change.

## Where Entire is ahead today

- It records every session of an enabled agent in a repository, not only the sessions that one tool started. It also imports or attaches past sessions, with `entire import` and `entire session attach`.
- It has eight built-in agent integrations and a protocol to add more. phax drives three providers.
- It searches sessions, commits and checkpoints with `entire search`. phax has no search over its records.
- It goes from a line of code to its prompt with `entire why FILE:LINE`, which is a labs command. phax explains a commit, not a line.
- It redacts detected secrets before it writes a transcript. phax does not.
- It has a hosted product, with repository hosting, session views in a browser, and Trails with review agents and merge gates. phax has none, and it has no UI.
- Its merge gates read CI results. They read GitHub checks, and Depot, Buildkite, Dagger and RWX are in public preview. phax runs its gates locally and reads no CI.
- It ships a read-only MCP server, `entire mcp`. phax ships none.
- Its CLI runs on Windows. phax builds for macOS and Linux.
- It has a funded company behind it, with a $60M seed round reported in February 2026, and 69 contributors on the CLI repository. phax has one maintainer.

## When each fits

- **Entire** fits if you want the context behind every commit kept and searchable, across whatever agents your team uses, without changing how you run them. If you host or mirror on entire.com, it also gives you a review surface where agents, approvals and CI gate the merge.
- **phax** fits if you want the work itself run behind your checks. That means an approved plan, a worktree per phase, gates that must exit green before each commit, file reconciliation, findings with fates and a record of all of it. It does this on three providers, locally, and for phax's own runs only.

## Two things worth noting

1. **phax tested Entire's checkpoints before building its own records.** The [spike](../spikes/entire-checkpoint-findings.md) dates from August 2026, with Entire 0.10.0 and phax 0.8.3. It ran a five-phase phax run with Entire enabled. All five phase sessions were captured, each phase commit got its own checkpoint, and the checkpoints were readable from Git alone. The decision was still to build `phax/records/v1`. phax already receives the agent's stream and makes the commit itself, so it needs no hooks, and its record holds the gate log, the reconciliation and the handoff beside the transcript. In the spike's words, the loss it accepted is that "phax records only phax runs."
2. **They are composable.** In that spike a phax phase agent was "captured by
   entire, unmodified" once Entire's enablement was committed, and each phase
   commit carried Entire's trailer beside phax's own. That was observed with
   Claude Code at those versions and has not been run again since. Entire then
   covers what phax does not record — the sessions outside a run — which the
   spike calls "a complement to add then".
