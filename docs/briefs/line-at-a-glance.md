# line-at-a-glance

Let a reader place every spec, plan and run on the factory line from phax's JSON alone: Spec, Plan, Build, Gate,
Compliance, Code review, Pull request. Asked by the operator on 2026-12-31, after the phax Control Room drew that line
and showed what phax does not say.

## Why

The Control Room is a window that runs phax commands and shows their answers. Its first screen is now the line of
www.phax.run, with a count at each station. Spec, Plan and Build come straight from the commands. The four gaps below
do not. They were found on two real projects with phax 0.53.0: this repository, and a process repository whose linked
code repository has 44 runs in `review_open`.

Any other reader meets the same gaps: the Claude Code mod (`docs/briefs/claude-code-mod.md`), or an agent that asks
where the work stands.

## The four gaps

### 1. A merged pull request looks like an open one

`pullRequest` in `phax ls --json` is a URL and nothing more. A run stays in `review_open` after its pull request is
merged, until somebody archives it.

Of the 44 runs in `review_open`, 19 have a pull request. GitHub says that 18 are merged and one is closed. None is
open, and nothing phax prints tells them from work that still waits for a review.

The approved spec `docs/specs/2612221352-inbox.md` leaves this out on purpose: the inbox never uses the network
(§5.15), and its non-goals name "whether a pull request is merged". So these 18 runs would stay in the inbox as
`run-review` or `findings-open`.

phax already asks GitHub for that state in one place: `phax finding post` does it before it posts
(`src/app/findingPullRequest.ts`).

### 2. Which reviews a run had takes a command per run

- `phax ls` and `phax session-info` do not say whether the compliance review and the code review took place.
- `phax finding list` gives the findings with their source. A review that found nothing leaves no finding, so it looks
  like a review that never ran.
- `phax records list --run <id>` does list the reviews, in 0.9 s for one run. It needs records to be on, and one call
  for each run.
- `phax records list` without `--run` took 47 s here, for 1,306 records. `src/app/recordsList.ts` reads the tree and
  the manifest of every commit of the branch, one after the other.

The Control Room looks for `compliance-review.json` and `code-review.json` in the run's folder instead. A reader of
phax's JSON should not have to know that folder.

### 3. A running gate looks like a working agent

The state of a phase goes from `running` to `gates_failed`, `fixing` or `passed` once the gate has ended. While the
gate runs, `phax session-info` still says `running`.

Tests run by the gate take 25% of the time of a big run (`docs/briefs/test-suite-time.md`), so for a good part of a run
the answer names the wrong station. The Gate station can only show the phases that the gate has refused.

### 4. One picture takes 94 commands

For the project with 44 runs, the Control Room runs 94 commands: `session-info` and `finding list` for each run,
`artifact status` for each spec and plan, and the lists. Opening that project and this repository together took about
26 s.

`phax inbox` answers most of this in one call, and it is approved. It gives no answer to the first three gaps as it is
written: its items carry a kind and a reason, and no station, no reviews and no pull request state.

## Directions, to be judged by the spec

None of these is decided.

1. **The pull request.** Two ways that keep the reading commands off the network:
   - Look in Git: a run whose final branch is reachable from the base branch is merged. It misses squash and rebase
     merges, unless it uses the patch ids that `phax finding list` already compares to find a fix on the base branch.
   - Keep what a command that goes to the network has learnt, with its date, and print it as "merged, as of".
2. **The reviews.** Say in `run-list` which reviews a run had, with the verdict of the compliance review and the count
   of open findings by source. This also saves one call for each run.
3. **The gate.** Say that the gate is running, and which attempt it is: a phase state of its own, or a field beside
   `running`. A new state touches `src/domain/state.ts`, the reducer, resume and every reader of `phase-status`. A field
   costs less.
4. **One call.** Decide whether these facts go in the inbox's items, in `run-list`, or in both. The inbox lists what
   waits, and the line also shows what moves.
5. **`records list` without `--run`.** Read the manifests in one `git cat-file --batch`, or in parallel.

## Constraints

- The reading commands stay local: they answer the same with the network down.
- phax prints facts, and the reader draws the line. Whether phax itself names a station is a question for §9.
- Published documents change as `docs/json-output.md` says, and an older reader keeps working.
- Nothing is stored that can be derived, except what only the network knows.

## Settle before writing a plan

- Is a merged run still in `review_open`, or does phax move it, or suggest `phax archive`? What becomes of its findings
  that nobody settled? In that project, 38 of the 44 runs have some: 446 findings, of which 396 come from the
  compliance review.
- Does the `inbox` spec take part of this before its plan is written, or does this come after it?
- One spec or several: the gate's state and the speed of `records list` stand alone.

## Out of scope

- The Control Room itself.
- CI status and review comments on GitHub.
- Notifications, and any watching loop.
