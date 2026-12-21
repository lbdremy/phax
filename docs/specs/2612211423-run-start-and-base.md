---
status: Draft
date: 2026-12-21
audience: implementation planning with Claude Code
scope: functional behavior and consumption surface
---
# Run start and pull request base as options of phax run

## 1. Context

A phax run works on its own branch (`phax/<short-name>`). Each phase branches off the previous one and the first branches off the run branch. When the run reaches review, `phax publish-pr` pushes the final phase's branch and opens a pull request. The review commands and `phax finding fix|post` then work against that run.

A run has two bases, and the command line sets neither.

- **Start.** `phax run` creates the run branch from the branch checked out in the working tree it is invoked in. Without a linked worktree, that is the main checkout. `phax run` has no option for the start, and neither `phax run --help` nor `phax run --dry-run` prints it. Once created, the run branch's commit is the run's start: the first phase's status notes it as its `base`, and `phax review` reads the run's change from that commit.
- **Target.** The pull request targets `publish.baseBranch`, else the remote's default branch, resolved when `phax publish-pr` (or the publish step at the end of the run) runs, from the configuration of that day. The fix commands resolve it on their own terms: `publish.baseBranch`, else `main`, again from the configuration of the day. The target is written only into the publication record, after the fact.

`run-status.json` already records how a run started for the settings an operator can override, such as `security` and `providerPriority`, each with its source. Start and target are not among them.

On 2026-11-20 a change had to land in two steps: first a preparatory branch whose pull request fails its checks by design, then a run that makes the checks pass. The run had to start from the preparatory branch and its pull request had to target that branch. That took three workarounds:
- removing the preparatory branch's worktree and switching the main checkout to it for the whole run;
- reading phax's source to learn where the run would start and where its pull request would point;
- writing `publish.baseBranch` into `phax.json` (one commit to add it, one to undo it) or into `phax.local.json` (a file to write and later delete), and keeping it there until review ended, because `phax finding fix` reads it on every call.

Ground read:

- `src/cli/definitions/run.ts` — The flags of phax run today (no start, no base). The `configuration` help topic says the run reads phax.json from the main checkout and acts on the working tree it is invoked in, whose HEAD is the run's base. The dry run goes straight to buildDryRunReport and prints no base.
- `src/app/worktree.ts` — prepareRunBranch creates the run branch from git.currentBranch(repoRoot) when it does not exist. phase-01 branches off the run branch, and each phase's status notes the full sha it was created from (`base`).
- `src/app/publishRun.ts` — The pull request base is publish.baseBranch, else github.defaultBaseBranch, resolved when the run is published. It is written to the publication record only.
- `src/cli/definitions/publishPr.ts` — publish-pr loads the configuration of the day (reviewConfigured) and passes config.publish to publishRun, not the run's config snapshot.
- `src/app/findingLanded.ts` — baseBranchOf: the fix commands take the base as publish.baseBranch, else `main` (not the remote's default), from the configuration of the day, then try the local branch and then <remote>/<base>.
- `src/app/findingFix.ts` — finding fix reads the base branch through baseBranchOf and the configuration of the day.
- `src/app/findingPost.ts` — finding post reads the base from the finding listing's run.baseBranch, which comes from the same resolution.
- `src/app/reviewCode.ts` — The review reads the run's change from the first phase's recorded `base` sha (the commit the run branch started at) to the final phase's branch.
- `src/app/planStaleness.ts` — Plan freshness takes git.changedFilesSince(record.baseline, repoRoot), measured against the invoked checkout, never against the commit the run will start from.
- `src/schemas/status.ts` — run-status.json records security and providerPriority as required fields, each with its source (flag or config/model-routing). It records no start and no target.
- `tests/integration/gitProcessBudget.test.ts` — Holds one phase start, phase commit and record write to a fixed list of git processes (18).
- `tests/integration/phaseGitReads.test.ts` — Pins the reads of the phase branch at phase start.

## 2. Problem

Where a run starts and what its pull request targets are both decided implicitly, by two unrelated mechanisms, and phax says neither.

- The start follows the checked-out branch. To start a run from any other branch, the operator has to move a checkout, and a branch already checked out in a worktree cannot be checked out a second time.
- The target follows the configuration as it stands when each command is called. Changing it for one run is a file edit that every other run in the repository inherits while it lasts. It also has to outlive that run's review, since `phax finding fix` re-reads it on every call. Two open runs cannot have different targets.
- The two are unrelated. A run started from a branch other than the default one still opens its pull request against the default branch, so the pull request also carries that branch's commits, and nothing warns about it.
- Plan freshness is measured against the checkout, not against the commit the run starts from, so a plan approved on the starting branch can be judged against the wrong code.
- The fix commands fall back to `main`, while publishing falls back to the remote's default branch. Even without stacking, the two can disagree about the same run's base.

## 3. Product goal

The operator names a run's start and its pull request target on the `phax run` command line. phax records both with the run when it starts, prints them before any work, and every later command that needs them reads them from the run. Starting a run on top of another branch then needs no configuration edit and no switch of the main checkout. Two runs with different bases can be open at the same time, and each keeps its bases when the configuration changes.

> A run's start and target are decided once, when the run starts, and every later command reads them from the run.

## 4. Terminology

- **start** — The commit the run branch is created at, together with the ref the operator named for it (a branch, a tag, a commit, or the checked-out branch by default). phax records the commit as a full sha, and the commit never changes for the life of the run.
- **target** — The branch the run's pull request is opened against. It is resolved to a branch name when the run starts and recorded with the run.
- **source** — Where a recorded start or target came from: `flag` (the `phax run` option), `checkout` (the start only: the branch checked out where phax run was invoked), `config` (the target only: `publish.baseBranch`) or `remote-default` (the target only: the remote's default branch).
- **stacked run** — A run whose start is not contained in its target's tip when it starts, typically because it starts from a branch whose own pull request has not merged yet.
- **foreign commits** — The commits reachable from the start but not from the target's tip: the commits the run's pull request would carry that the run did not make.

## 5. Functional requirements

### 5.1 Start named on the command line

WHERE `phax run` is given `--from <ref>` THE system SHALL create the run branch at the commit that ref resolves to, without switching the main checkout or any other worktree.

### 5.2 Start by default

WHEN `phax run` is given no `--from` THE system SHALL create the run branch at the tip of the branch checked out in the working tree it is invoked in, as today.

### 5.3 Unresolvable start

IF the `--from` ref does not resolve to a commit in the repository THEN `phax run` and `phax run --dry-run` SHALL refuse before the run is named, name the ref, and leave no run folder, registry entry or branch.

### 5.4 Target named on the command line

WHERE `phax run` is given `--base <branch>` THE system SHALL record that branch as the run's target, whatever `publish.baseBranch` says.

### 5.5 Target by default

WHEN `phax run` is given no `--base` THE system SHALL resolve the target when the run starts, from `publish.baseBranch`, else from the remote's default branch, and record the resolved branch name.

### 5.6 Start and target recorded

The system shall record in the run's status, when the run starts, the start (the ref as named, its full commit sha and its source) and the target (the branch name and its source), as required fields.

### 5.7 Later commands read the record

The system shall take a run's target from the run's record, never from the configuration of the day, in `phax resume`, `phax publish-pr`, the publish step that ends a run, the review commands and `phax finding fix|post`.

### 5.8 Resume keeps the start

WHILE a run is being resumed THE system SHALL continue from the run's recorded start commit and shall not re-resolve the `--from` ref or the checked-out branch.

### 5.9 Start and target printed

WHEN `phax run` names a run, or `phax run --dry-run` prints its report, THE system SHALL print the start (the ref, its abbreviated commit and its source) and the target (the branch and its source) before any phase starts.

### 5.10 Foreign commits announced

IF the start is not contained in the target's tip THEN `phax run --dry-run` and the first lines of `phax run` SHALL say how many foreign commits the run's pull request will carry.

### 5.11 Plan freshness judged at the start

WHEN `phax run` checks a plan's freshness THE system SHALL judge it against the start commit, and a refusal for staleness SHALL name the start's ref and abbreviated commit.

### 5.12 Review reads the run's change only

The system shall take the change that the review commands read from the run's recorded start commit to the final phase's branch, so a stacked run's review never includes foreign commits.

### 5.13 Nothing owed after a stacked merge

WHEN a stacked run's pull request has merged into its target THE system SHALL treat the run like any other merged run and shall open, update or merge no pull request for the target branch.

## 6. Surface

### cli: phax run --from <ref> --base <branch> — indicative

Summary: You can start a run from any branch or commit and point its pull request at any branch, without editing the configuration or switching the main checkout.

before:

    phax run [short-name] --plan <path> [--allow-dirty] [--provider-priority <list>] [--dry-run]
              [--security <mode>] [--refresh] [--allow-skill-edits] [--hold [selection]]

after:

    phax run [short-name] --plan <path> [--from <ref>] [--base <branch>] [--allow-dirty]
              [--provider-priority <list>] [--dry-run] [--security <mode>] [--refresh]
              [--allow-skill-edits] [--hold [selection]]

      --from <ref>       Start the run's branch at this branch or commit (default: the checked-out branch)
      --base <branch>    Open the run's pull request against this branch (default: publish.baseBranch, else the remote's default branch)

    $ phax run --plan docs/plans/2611201200-checks-pass-plan.md --from prep-checks --base prep-checks

### cli: phax run --dry-run (start and target lines) — normative

Summary: The dry run shows where the run will start, what its pull request will target, and how many commits that are not the run's the pull request would carry.

before:

    $ phax run --plan docs/plans/2611201200-checks-pass-plan.md --dry-run
    Run: main/checks-pass
    Gate profile: default
    ...

after:

    $ phax run --plan docs/plans/2611201200-checks-pass-plan.md --from prep-checks --dry-run
    Run: main/checks-pass
    Start: prep-checks at 1a2b3c4 (--from)
    Target: main (publish.baseBranch)
      the pull request will carry 3 commits that are not the run's: the start is not on main
    Gate profile: default
    ...

    $ phax run --plan docs/plans/2611201200-checks-pass-plan.md --dry-run
    Run: main/checks-pass
    Start: main at 9f8e7d6 (checked out)
    Target: main (remote default)
    ...

### cli: phax run (first lines) — normative

Summary: A run's first lines name its start and its target before any phase starts.

before:

    Run: main/checks-pass


after:

    Run: main/checks-pass
    Start: prep-checks at 1a2b3c4 (--from)
    Target: prep-checks (--base)


### cli: phax run refusals for --from and freshness — indicative

Summary: A start that does not resolve, or a plan that is stale against the start, is refused before the run is named, with the ref and commit the run would have started from.

before:

    phax run refused: plan docs/plans/2611201200-checks-pass-plan.md is stale: src/gate.ts changed since its baseline 5c6d7e8

after:

    $ phax run --plan docs/plans/2611201200-checks-pass-plan.md --from prep-chekcs
    phax run refused: --from `prep-chekcs` does not resolve to a commit
    $? = 2

    $ phax run --plan docs/plans/2611201200-checks-pass-plan.md --from prep-checks
    phax run refused: plan docs/plans/2611201200-checks-pass-plan.md is stale against the start prep-checks at 1a2b3c4: src/gate.ts changed since its baseline 5c6d7e8

### file: ~/.phax/runs/<namespace>/<short-name>/run-status.json — indicative

Summary: A run's status file says where the run started and which branch its pull request targets, each with where that came from.

before:

    {
      "$schema": "https://docs.phax.run/schemas/run-status/0.50.0.json",
      "namespace": "main",
      "shortName": "checks-pass",
      "security": { "mode": "secure", "source": "config" },
      "providerPriority": { "providers": ["claude-code"], "source": "model-routing" }
    }

after:

    {
      "$schema": "https://docs.phax.run/schemas/run-status/0.51.0.json",
      "namespace": "main",
      "shortName": "checks-pass",
      "security": { "mode": "secure", "source": "config" },
      "providerPriority": { "providers": ["claude-code"], "source": "model-routing" },
      "start": { "ref": "prep-checks", "commit": "1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b", "source": "flag" },
      "target": { "branch": "prep-checks", "source": "flag" }
    }

### cli: phax publish-pr and phax finding fix|post (target read from the run) — normative

Summary: Publishing and fixing findings use the target the run recorded, so you no longer need `publish.baseBranch` set for the whole review.

before:

    # phax.local.json kept for the whole review
    { "publish": { "baseBranch": "prep-checks" } }
    $ phax publish-pr checks-pass
    Run "main/checks-pass" published: https://github.com/o/r/pull/412 (base prep-checks)

after:

    # no configuration edit
    $ phax publish-pr checks-pass
    Run "main/checks-pass" published: https://github.com/o/r/pull/412 (base prep-checks)
    $ phax finding fix checks-pass F3
    ... searches prep-checks, then phax/checks-pass

## 7. Non-goals

- Rebasing or merging a run onto a start or target that has moved.
- Opening, updating or merging the target branch's own pull request, before or after the run's pull request merges.
- Runs whose pull request targets more than one branch.
- Changing the start or target of a run that has already started: a run started without `--from` or `--base` keeps the start and target it resolved.
- Changing how the dirty-tree check works: `--from` does not lift or extend it.
- Back-compat for runs written before this change: a run-status.json without `start` and `target` is read by its own frozen shape, and phax does not write it back with the new fields filled in.

## 8. Acceptance criteria

### Run starts from a named branch without a checkout switch

Given a repository whose main checkout has `main` checked out and a branch `prep-checks`, one commit ahead, that is checked out in a linked worktree, when `phax run --plan <plan> --from prep-checks` runs, then the run branch is created at `prep-checks`'s tip, and the main checkout still has `main` checked out, as does the linked worktree still have `prep-checks`. (refs §5.1)

### Run starts from a commit

Given a repository with a commit `1a2b3c4` that no branch tip points at, when `phax run --plan <plan> --from 1a2b3c4` runs, then the run branch is created at that commit, and run-status.json records the start as the ref `1a2b3c4` with its full sha and the source `flag`. (refs §5.1, §5.6)

### No --from keeps today's start

Given a main checkout with `feature-x` checked out, when `phax run --plan <plan>` runs, then the run branch is created at `feature-x`'s tip, and run-status.json records the start with the source `checkout`. (refs §5.2, §5.6)

### Unresolvable --from is refused before the run is named

Given no ref named `prep-chekcs` in the repository, when `phax run --plan <plan> --from prep-chekcs` runs, with and without `--dry-run`, then it exits non-zero with a message naming `prep-chekcs`, and no run folder, registry entry or `phax/` branch exists afterwards. (refs §5.3)

### --base overrides the configuration

Given `publish.baseBranch` set to `main` in phax.json, when `phax run --plan <plan> --from prep-checks --base prep-checks` runs to review and `phax publish-pr <run>` runs, then the pull request is opened against `prep-checks`, and run-status.json records the target `prep-checks` with the source `flag`. (refs §5.4, §5.6, §5.7)

### No --base resolves the target at start

Given no `publish.baseBranch`, and a remote whose default branch is `main`, when `phax run --plan <plan>` starts, then run-status.json records the target `main` with the source `remote-default` before the first phase starts. (refs §5.5, §5.6)

### A configuration change after the start does not move the target

Given a run in review whose recorded target is `prep-checks`, when `publish.baseBranch` is set to `main` in phax.local.json and then `phax publish-pr <run>`, `phax finding fix <run> <id>` and `phax finding post <run>` run, then the pull request targets `prep-checks`, and the fix commands search `prep-checks` as the base branch. (refs §5.7)

### Two open runs with different targets

Given one run started with `--base prep-checks` and another with no `--base`, in a repository whose default branch is `main`, when both reach review and `phax publish-pr` runs for each, then the first pull request targets `prep-checks` and the second targets `main`, with no configuration edit in between. (refs §5.7, §5.4, §5.5)

### Resume keeps the recorded start

Given a run started with `--from prep-checks` and paused after phase-01, after which `prep-checks` gains a commit, when `phax resume <run>` runs, then later phases build on the run's own commits from the recorded start commit, and none of the commits `prep-checks` gained after the start is in the run's branches. (refs §5.8)

### Dry run prints start and target

Given a plan and a branch `prep-checks`, when `phax run --plan <plan> --from prep-checks --base prep-checks --dry-run` runs, then its output holds the lines `Start: prep-checks at <abbreviated sha> (--from)` and `Target: prep-checks (--base)`. (refs §5.9)

### Run prints start and target before any phase

Given a plan and no `--from` or `--base`, with `main` checked out and `publish.baseBranch` unset, when `phax run --plan <plan>` runs, then its output, after the `Run:` line and before the first phase's output, holds `Start: main at <abbreviated sha> (checked out)` and `Target: main (remote default)`. (refs §5.9)

### Foreign commits are counted

Given `prep-checks` three commits ahead of `main`, and `publish.baseBranch` set to `main`, when `phax run --plan <plan> --from prep-checks --dry-run` runs, then its output says the pull request will carry 3 commits that are not the run's; and with `--base prep-checks` added, no such line is printed. (refs §5.10)

### Freshness is judged against the start

Given a plan approved against a baseline on `prep-checks`, a footprint file changed on `main` since that baseline but not on `prep-checks`, and `main` checked out, when `phax run --plan <plan> --from prep-checks` runs, then the plan is judged fresh and the run starts; and when the footprint file changes on `prep-checks` instead, the run is refused with a message naming `prep-checks` and its abbreviated commit. (refs §5.11)

### Review of a stacked run reads only the run's change

Given a run started with `--from prep-checks`, where `prep-checks` is three commits ahead of `main`, and the run made one commit, when the review commands read the run's change, then the change holds only the run's commit's files, never the files of `prep-checks`'s three commits. (refs §5.12)

### Nothing more after a stacked merge

Given a stacked run whose pull request has merged into `prep-checks`, when the run is completed as any merged run is, then phax makes no call that opens, updates or merges a pull request for `prep-checks`. (refs §5.13)

## 9. Open questions

### q-config — When `--from` names a start other than the checked-out branch, whose `phax.json`, gate profile and protected paths govern the run: the main checkout's, or the ones at the start commit?

- main-checkout — The main checkout's, as today; the dry run and the first lines say when `phax.json` at the start differs from the main checkout's — abandons: a starting branch that changes its own gate profile or protected paths runs under the main checkout's, so the preparatory change to the gates is not in force for the run built on it
- start-commit — The start commit's tracked `phax.json`, with the main checkout's untracked `phax.local.json` and the global overlay applied over it — abandons: one place to read the configuration from: the snapshot mixes a committed file from one commit with untracked overlays from the checkout, and a protected-paths entry can be lifted by a branch the operator did not review

Recommendation: main-checkout — Protected paths are the operator's guard. Reading them from a commit lets whatever branch the run starts from rewrite the guard, which is the exact thing the guard prevents. Losing the starting branch's gate changes is the smaller loss, and printing the difference makes it visible. An operator who wants those gates can lift them through the existing guard-lift path.

### q-unpushed — At publish time, what does phax do when the remote does not have the target branch, typically a stacked run's local-only starting branch?

- refuse — Refuse to publish, naming the branch and the `git push` to run, and leave the run in review — abandons: one-command publishing of a stacked run: the operator has to push the base branch by hand before `phax publish-pr` succeeds
- push-base — Push the target branch along with the run's branch, then open the pull request — abandons: phax's rule of pushing only branches it created: it would publish the operator's own branch, possibly unfinished work, as a side effect

Recommendation: refuse — The target branch belongs to the operator, and pushing it publishes their work without being asked. A clear refusal costs one manual push, and the run stays in review, ready to retry.

### q-moved — When the start's ref or the target gained or lost commits after the run began, what does the publish step do?

- note — Publish, and print the current count of foreign commits whenever it is not zero — abandons: protection against a target that was rewritten under the run: a pull request carrying foreign commits still opens, though it is announced
- refuse-foreign — Refuse to publish while the start is not contained in the target's current tip, unless the run was stacked from the start (`--from` equal to `--base`) — abandons: publishing a run whose target was force-pushed or rebased: the operator must rebase the run by hand, which is out of scope for phax

Recommendation: note — A target that only gained commits is harmless, since the pull request diff is still the run's own change. Refusing would block the common case to catch the rare rewrite. Printing the foreign-commit count catches the rewrite at the moment it matters, without stranding the run.

### q-default-target — Without `--base` or `publish.baseBranch`, how does `phax run` resolve the remote's default branch at the start, given that publish asks GitHub today and the fix commands fall back to `main`?

- local-then-github — From the remote's HEAD as the repository knows it locally; failing that, ask GitHub; refuse the run start when neither answers and the publish step would open a pull request — abandons: starting a run offline in a repository whose remote HEAD was never fetched: it is refused rather than started with a guessed target
- fallback-main — From the remote's HEAD as known locally, else `main`, never asking GitHub — abandons: a correct target in repositories whose default branch is not `main` and whose remote HEAD is not known locally: their pull requests target `main` silently

Recommendation: local-then-github — The record exists so the target is right and is decided once. A silently guessed `main` brings back the very mismatch this spec removes. Refusing only when a pull request would be opened keeps runs in repositories without a remote working.

## 9b. Arbitrated questions

None.

## 10. Implementation-planning note

Settled:

- Two separate options, `--from` and `--base`. A single option meaning both would put the stacked shape back into the configuration, and the stacked shape is the case that prompted this spec.
- Start and target are required fields of a new run-status.json shape. Runs written before it are read by their frozen shape and are never written back with the fields filled in.
- Plan freshness is judged against the start commit.
- The review reads the run's change from the recorded start commit, as it already does through the first phase's `base`. For a stacked run (`--from` equal to `--base`) that commit is the merge base with the target until the target moves, so reading from the start commit and reading from the target give the same change.
- After a stacked pull request merges, phax owes nothing more for the target branch.

Left open:

- q-config, q-unpushed, q-moved and q-default-target (§9).
- The exact flag spellings and the run-status.json field names (§6, indicative).
- Which exit code refuses an unresolvable `--from`, chosen from the existing refusal codes.

Constraints:

- tests/integration/gitProcessBudget.test.ts (18 git processes for one phase start, phase commit and record write) and tests/integration/phaseGitReads.test.ts must pass unchanged. Resolving the start happens once per run, at run-branch creation; if it adds any git process at phase start or phase commit, the plan must name that process and say why.
- Every reader of the target (`publishRun`, `baseBranchOf` in the fix commands, the finding listing behind `phax finding post`, `phax resume`) must stop reading `publish.baseBranch` from the configuration of the day for a run that has a recorded target. `phax publish-pr` today passes the configuration of the day's `config.publish` to the publish step.
- The start must be resolved and checked before the run is named, along with the other preflights, so that a refusal leaves no run folder, registry entry or branch behind.
- The run's configuration snapshot and `phax resume --reload-config` keep their current meaning. Reloading the configuration never changes a run's recorded start or target.
- The phase-handoff changes (`phase-handoff-answered`) altered what a phase commits after its gate. The first phase's `base` must stay the run's start commit so that the review diff keeps excluding those commits correctly.

## 11. Docs page

Page: docs/stacked-runs.md

Reader: An operator who has to land a change in two steps, as a preparatory branch and then a run built on top of it, and wants to know where the run starts, what its pull request targets, and what phax does and does not do once that pull request merges.

Example: $ phax run --plan docs/plans/2611201200-checks-pass-plan.md --from prep-checks --base prep-checks --dry-run
Run: main/checks-pass
Start: prep-checks at 1a2b3c4 (--from)
Target: prep-checks (--base)
...
