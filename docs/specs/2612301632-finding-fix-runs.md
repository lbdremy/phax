---
status: Approved
date: 2026-12-30
audience: implementation planning with Claude Code
scope: functional behavior and consumption surface
approved:
  date: 2026-12-30
  baseline: 99f5934
---
# Finding-fix runs: phax do fixes the findings of a run in review

## 1. Context

A run in `review_open` holds a final worktree on its final branch (for example `phax/gate-retry--phase-03`) and, once published, a pull request named by its publication.json. It stays in `review_open` after that pull request is merged or closed on GitHub, until somebody archives it. Its code review lists findings `F1`, `F2`, … each with a file, a line, a message, a severity, a lens, a criterion, a suggestion and an `escape` (why the tests missed it); its compliance review lists `C1`, `C2`, … located by phase and dimension.

Today a finding is fixed by hand: the operator or an agent edits the final worktree, then `phax finding fix gate-retry F2 -- <paths>` commits the paths with the trailers `Short-Name`, `Finding-Run: <run id>` and `Finding: F2`, records the fate `fixed` on `phax/records/v1`, asks GitHub for the pull request's state, pushes the branch when `publish.auto` is on and the pull request is open, and posts a fate comment such as:

  F2 fixed — `src/app/retry.ts:77` — The backoff has no upper bound
  Fixed by 3fa91c2 on main (tests) · gate-retry-1 F2

When the push or the comment fails, the commit and the fate stay, the command exits 1 and names the `phax finding post <run> <ids>` retry. `--commit <sha>` records a commit made otherwise. phax finds a fix again after a rewrite by its fate key (run id + finding id) or its patch id; two commits carrying one key are `ambiguous`. Every fate command is refused inside phax's own phase sessions.

`phax do` runs one task as a one-phase run with the guarantees of a phase: its own worktree, a gate with the same-session fix loop, reconciliation against `plannedFilesToCreate`/`plannedFilesToEdit`/`optionalFilesToEdit`, a structured handoff, records, reviews per the project or the call's `--finish`, then review. It always branches from the checked-out branch and publishes as any run does (`--finish` can set `publish` to `none`, `push` or `pull-request`). It cannot declare an acceptance pair, which `phax run` plans can: a first phase writes tests marked as expected failures and a passing phase may only remove the marks, both judged by a configured `acceptance` provider.

Ground read:

- `docs/briefs/finding-fix-runs.md` — The brief: the operator's direction of 2026-12-28 and 2026-12-29, the ten-run evidence, and what this spec takes.
- `docs/phax-do.md` — phax do today: do-task document, shorthand, --by, gate profile, --finish, do.maxFiles, dry run, do-task.json and do-request.json, the Run-Kind: do trailer, the Tasks section of the release notes.
- `docs/findings.md` — Finding ids (F<n>, C<n>), fates, phax finding fix and its trailers (Short-Name, Finding-Run, Finding), the fate key, ambiguous after a rewrite, fate comments, which pull request, finding list next steps, fate commands refused inside phase sessions.
- `docs/finishes.md` — --finish and its publish level none, push, pull-request over the project's setting; finding fix decides from publish.auto, not from the finish.
- `docs/acceptance-phases.md` — The acceptance pair: the first phase marks tests as expected failures, the passing phase may only remove the marks, judged by a configured acceptance provider; an acceptance phase with no change makes the passing phase refused.
- `src/schemas/codeReview.ts` — What a code-review finding holds: file, line, message, severity, lens, criterion, suggestion and a closed escape id.
- `docs/briefs/do-attempts.md` — Also puts a test before the code in phax do; the two specs share one way to declare it.
- `src/domain/state.ts` — The run states that exist: running, review_open, completed, failed, stopped, archived; a failed run carries its cause.

## 2. Problem

Fixing a finding escapes the guarantees phax gives every other change, and doing it with `phax do` instead does not reach the pull request it is meant for.

- By hand, no phase records the fix, no reconciliation compares it with what was stated, and the gate runs only if someone thinks of it. On one review twelve findings were fixed in one commit, so neither the pull request nor the records said which change answered which finding; the commit was recorded with `--commit` without trailers, a rebase changed its diff, phax lost it, and it was recorded again: twenty-four comments for twelve findings.
- Nothing shows that a fix has a test that failed before it. On phax's own #373 an agent fixed five findings by hand and checked for only one that its test failed without the fix; one test computed its expected value with the code's own expression.
- With `phax do` (ten runs for seven findings on 2026-12-29), each run started from the checked-out branch and targeted the default one. The caller built a worktree at the reviewed tip, cherry-picked each commit into the reviewed run's final worktree by hand, and moved the other worktree forward before the next run. With `publish.auto` on, the first run opened a second pull request holding the reviewed run's ten commits plus one, which had to be closed; the dry run had not said it would. Every task retold by hand the message, file and suggestion phax already held in `code-review.json`, and no fate was recorded by the runs. One fix passed the gate and made the problem worse; only its own review said so, and it was thrown away before anyone put it on the pull request.

## 3. Product goal

An operator or orchestrating agent names a run in review and one or more of its code-review findings, and `phax do` does the rest: it starts from that run's final branch, tells the agent what the review said, gates the change with the run's own profile, optionally proves a regression test fails before the fix, lands the commits on that run's branch and pull request unless the fix's own code review finds a bug in it, records each finding as fixed and comments it. A failed, abandoned or held fix leaves the pull request untouched, a landing that stops can be resumed, and no fix ever opens a pull request of its own.

> Naming the findings is enough: everything else about a fix run follows from the reviewed run, and nothing reaches that run's branch until the fix has passed the same gate any phase must pass and its own review has found no bug in it, unless a person lands it anyway.

## 4. Terminology

- **reviewed run** — The run in `review_open` whose findings a fix run names. Its final branch and its pull request (when publication.json names one) receive the fix run's commits.
- **fix run** — A `phax do` run called with `--fixes`, naming a reviewed run and one or more of its code-review findings. It is an ordinary do run in every other respect: own worktree, gate, fix loop, reconciliation, handoff, records, reviews.
- **final branch** — The branch of the reviewed run's final worktree, e.g. `phax/gate-retry--phase-03`, which its pull request carries.
- **landing** — phax moving the reviewed run's final branch forward to the fix run's commits, after the fix run's gate is green and its reviews have run and its code review reports no `bug`, or on `phax resume` of the fix run. Nothing else changes that branch on the fix run's behalf.
- **held landing** — A landing that waits because the fix run's own code review reported a finding of severity `bug`. The fix run stays in `review_open` until `phax resume` lands it as it is or `phax archive` gives it up.
- **stopped landing** — A landing that could not happen: a rebase conflict, a red gate after a rebase, an uncommitted change in the final worktree, or a pull request merged or closed meanwhile. The fix run keeps its commits on its own branch and stays in `review_open`.
- **start tip** — The commit of the final branch from which the fix run branched.
- **test first** — A task run as an acceptance pair: phase-01 writes the regression test marked as an expected failure, phase-02 writes the fix and may only remove the mark. Available to any `phax do`, not only a fix run.
- **not reproduced** — The test phase's declaration that no test could be made to fail for a named finding, which suggests the finding is false. Only an operator can then dismiss it.

## 5. Functional requirements

### 5.1 Start from the reviewed run's tip

WHEN a fix run starts THE system SHALL create its worktree on a branch of its own from the tip of the reviewed run's final branch, whatever branch is checked out where `phax do` was called.

### 5.2 The agent reads what the review said

WHEN a fix run starts THE system SHALL give its agent, for each named finding, the id, location, severity, message, escape, criterion and suggestion that the reviewed run's code review recorded.

### 5.3 The reviewed run's gate profile by default

WHERE the caller names no gate profile THE system SHALL gate the fix run with the gate profile recorded for the reviewed run.

### 5.4 The findings' files by default

WHERE the caller names no files THE system SHALL plan each named finding's file for edit, counted against `do.maxFiles` as any task's files are.

### 5.5 A commit subject that names the findings

WHERE the caller gives no commit message THE system SHALL write the fix commit's subject as `fix(review): <ids> of <run>`, the ids in the order named.

### 5.6 Refuse what cannot be fixed

IF the named run is not in `review_open`, or a named id is unknown to its reviews or is a compliance finding, THEN the system SHALL refuse the call before any run folder, branch or worktree exists, naming the run or the id.

### 5.7 A merged or closed pull request at the start

IF the reviewed run's pull request is merged or closed when a fix run is called THEN the system SHALL refuse the call before any run folder, branch or worktree exists, naming the pull request and its state.

### 5.8 A pull request whose state cannot be read at the start

IF GitHub cannot be asked for the state of the reviewed run's pull request when a fix run is called THEN the system SHALL warn, naming the pull request, and go on with the call.

### 5.9 A finding about an acceptance test

IF a named finding's file is an acceptance test file of the reviewed run THEN the system SHALL refuse the call before anything is created, saying that such a finding goes back to the spec.

### 5.10 Land after a green gate and a review without a bug

WHEN a fix run's gate is green, the reviews that apply to it have run, and its own code review, when one applies, reports no finding of severity `bug` THE system SHALL fast-forward the reviewed run's final branch, and its final worktree, to the fix run's commits.

### 5.11 A bug in the fix holds the landing

IF a fix run's own code review reports a finding of severity `bug` THEN the system SHALL land nothing, record no fate, and leave the fix run in `review_open` naming that finding.

### 5.12 No pull request of its own

The system shall open no pull request for a fix run, whatever publication level applies to it.

### 5.13 A failed fix leaves the pull request as it was

IF a fix run pauses, stops, fails or is abandoned before landing THEN the system SHALL leave the reviewed run's final branch, its pull request and the named findings' fates unchanged.

### 5.14 A tip that moved

IF the reviewed run's final branch no longer points at the fix run's start tip when it would land THEN the system SHALL rebase the fix run's commits onto the new tip and run the gate again on the rebased tree before landing.

### 5.15 A rebase that cannot land

IF that rebase conflicts or the gate run again is red THEN the system SHALL land nothing, keep the fix run's commits on its own branch, and stop naming the reviewed run's new tip.

### 5.16 Uncommitted changes in the final worktree

IF landing would overwrite an uncommitted change in the reviewed run's final worktree THEN the system SHALL land nothing and name the paths, leaving the change as it was.

### 5.17 A pull request merged or closed before the landing

IF the reviewed run's pull request was merged or closed between the fix run's start and its landing THEN the system SHALL land nothing, record no fate, keep the fix run's commits on its own branch, and stop naming the pull request's state.

### 5.18 A stopped or held landing says how to go on

WHEN a fix run's landing stops or is held THE system SHALL offer as next steps `phax resume <fix run>` to try the landing again, preceded for a rebase conflict by rebasing onto the named tip in the fix run's own worktree, and `phax archive <fix run>` to give the fix up.

### 5.19 Resume tries the landing again

WHEN `phax resume` names a fix run whose gate is green and whose landing stopped or was held THE system SHALL try the landing again, checking the tip, rebasing, running the gate when the tree changed and landing, and run no agent phase and no review again, nor hold again on the code review's findings.

### 5.20 One landing at a time

WHILE one fix run is landing on a reviewed run THE system SHALL hold any other fix run's landing on that run until the first has ended.

### 5.21 phax records the fate

WHEN a fix run's commits have landed THE system SHALL record each named finding as fixed by the fix commit, which carries the `Short-Name`, `Finding-Run` and one `Finding` trailer per named finding.

### 5.22 Push and comment as the publication level allows

WHEN the findings of a landed fix run are recorded and the applied publication level is `push` or `pull-request` THE system SHALL push the reviewed run's final branch and post one fate comment per finding on the reviewed run's pull request.

### 5.23 A push or a comment that fails after the landing

IF the push or a comment fails after a fix run has landed and recorded its fates THEN the system SHALL keep the landing and the fates, exit 1, and name the `phax finding post <run> <ids>` retry for the ids not posted, as `phax finding fix` does.

### 5.24 Nothing leaves the machine under none

WHERE the applied publication level of a fix run is `none` THE system SHALL land the commits and record the fates, and push nothing and post nothing.

### 5.25 The comment says what was proved

The system shall state in the fate comment of a finding fixed by a fix run whether a test failed first, naming that test and quoting its failure, taken from the test phase's handoff, when one did.

### 5.26 The comment says what the fix's review left open

The system shall state in the fate comment of a finding fixed by a fix run how many findings the fix run's own code review left open, naming the fix run.

### 5.27 The test first, on request

WHERE the caller asks for the test first THE system SHALL run the task as an acceptance pair whose first phase writes the regression test marked as an expected failure and whose second phase writes the fix and may only remove the mark.

### 5.28 No test first without a provider

IF the caller asks for the test first and the project configures no `acceptance` provider THEN the system SHALL refuse the call before any run folder, branch or worktree exists, naming the missing provider.

### 5.29 The test phase shows its failure

IF the test phase's handoff of a fix run names, for some named finding, neither the failing test with its failure message nor a not-reproduced declaration THEN the system SHALL refuse the handoff as it refuses any incomplete handoff.

### 5.30 A finding that cannot be reproduced ends the whole run

IF the test phase's handoff declares any named finding not reproduced THEN the system SHALL end the fix run in `failed` before its fix phase, with the not-reproduced findings as its cause, landing nothing and recording no fate for any named finding.

### 5.31 What to do after a finding was not reproduced

WHEN a fix run ends because a named finding was not reproduced THE system SHALL offer as next steps `phax finding dismiss` for each such finding, as a step a person must agree to, and the same `phax do --fixes` call without those findings.

### 5.32 The reviews judge the fix alone

The system shall give the compliance and code reviews of a fix run the fix run's own change from its start tip, not the reviewed run's whole pull request.

### 5.33 The dry run says what will happen outside

WHEN a fix run is called with `--dry-run` THE system SHALL print the reviewed run, the branch and the pull request that would receive the commits, that no pull request would be opened, the publication level with its source, the phases, and the findings that would be recorded, and create nothing.

### 5.34 The run's first lines say the same

WHEN a fix run starts THE system SHALL print, before its first phase, the branch it lands on, the pull request it would update or that it updates none, and the findings it answers.

### 5.35 The run keeps what it answers

The system shall record in every do run's do-request.json the reviewed run and the named findings, or `null` for a task that names none, and whether the test was asked for first.

### 5.36 Folded into the reviewed run

The system shall list a fix run's commits in the release notes under the reviewed run and never under the `### Tasks` section.

### 5.37 The review suggests the fix run

WHEN `phax finding list` shows an open code-review finding of a run in `review_open` THE system SHALL offer `phax do --fixes <run> <id> --by <who>` among its next steps, next to the existing `phax finding fix` step.

### 5.38 No archive under a live fix run

IF `phax archive` names a reviewed run while a fix run that targets it has neither landed nor been archived THEN the system SHALL refuse the archive, naming that fix run.

### 5.39 A landed fix run completes

WHEN a fix run's commits have landed THE system SHALL complete the fix run, keeping its reviews' findings listed under its own name.

### 5.40 Findings of a fix run land on the reviewed run

WHEN `phax do --fixes` names a completed fix run THE system SHALL treat that fix run's reviewed run as the run whose final branch the new fix run starts from and lands on.

### 5.41 Archived together

WHEN a reviewed run is archived or pruned THE system SHALL archive or prune its completed fix runs with it.

## 6. Surface

### cli: phax do --fixes <run> <id>… — indicative

Summary: You can name a run in review and its findings, and phax do fixes them on that run's branch and pull request without a task document.

before:

    phax do --task task.json --by machine:orchestrator
    # starts from the checked-out branch, targets the default branch,
    # may open a pull request of its own; the caller copies each finding into task.json

after:

    phax do --fixes gate-retry F2 F5 --by machine:orchestrator
    phax do --fixes gate-retry F2 --files src/app/retry.ts,tests/retry.test.ts --gate standard --by operator
    phax do --fixes gate-retry F2 --task extra.json --by machine:orchestrator   # the document adds intent, files or commit text

    [phax] fixes F2, F5 of acme.gate-retry · lands on phax/gate-retry--phase-03 · updates https://github.com/acme/shop/pull/42 · opens no pull request
    fix(review): F2, F5 of gate-retry     phase-01, gate green · code review: 0 bug, 1 concern
    ✓ landed 2 commits on phax/gate-retry--phase-03 (fast-forward)
    ✓ recorded F2, F5 fixed by 7c1e0a9 on phax/records/v1
    ✓ pushed phax/gate-retry--phase-03 to origin
    ✓ commented F2, F5 on https://github.com/acme/shop/pull/42

    $ phax do --fixes gate-retry F2 --by operator    # #42 was merged
    phax do refused: pull request https://github.com/acme/shop/pull/42 of gate-retry is merged
      no worktree was created

    ✗ pull request not updated: git push refused (the remote branch has moved); F2 not posted
      Retry with: phax finding post gate-retry F2

### cli: phax resume <fix run> — indicative

Summary: When a fix's landing stops or is held, you are told why and can land it with one resume, without the agent or the review running again.

    ✗ landing stopped: rebasing onto 9d0c3e7 conflicts in src/app/retry.ts
      nothing landed; the fix stays on phax/fix-gate-retry-f5--phase-01
    help: rebase onto 9d0c3e7 in the fix run's worktree, then `phax resume fix-gate-retry-f5 --yes`
    help: or give the fix up with `phax archive fix-gate-retry-f5`

    ✗ landing stopped: an uncommitted change in gate-retry's final worktree would be overwritten: src/app/retry.ts
    ✗ landing stopped: pull request https://github.com/acme/shop/pull/42 is merged
    ✗ landing held: the fix's code review reports F1 bug — `src/app/retry.ts:80` — The backoff now overflows

    $ phax resume fix-gate-retry-f5 --yes
    ✓ tip 9d0c3e7 · tree changed: gate standard green
    ✓ landed 1 commit on phax/gate-retry--phase-03 (fast-forward)
    ✓ recorded F5 fixed by 2a7f4c8
    ✓ commented F5 on https://github.com/acme/shop/pull/42

### cli: phax do --test-first <paths> — indicative

Summary: Any phax do can ask for a regression test that fails first, written before the fix in a phase of its own.

    phax do --fixes gate-retry F2 --test-first tests/gate.test.ts --by machine:orchestrator

    test(review): F2 of gate-retry    phase-01, the test fails as expected
      F2: tests/gate.test.ts › keeps the exit code of a retried step
          expected 3, received 0
    fix(review): F2 of gate-retry     phase-02, the mark is removed and the gate is green
    ✓ landed 2 commits on phax/gate-retry--phase-03 (fast-forward)
    ✓ recorded F2 fixed by 4b9d2f1
    ✓ commented F2 on https://github.com/acme/shop/pull/42

    $ phax do "Keep retried exit codes" --files src/gate.ts --test-first tests/gate.test.ts --gate standard   # no acceptance provider
    phax do refused: --test-first needs an `acceptance` provider in phax.json
      no worktree was created

### cli: phax do --fixes … --dry-run — indicative

Summary: The dry run of a fix tells you which branch and pull request will receive the commits and which findings will be recorded, before anything is spent.

before:

    Would run: acme.export-invoices-as-csv (phax do, 1 phase, from the arguments)
    gate standard: typecheck, test, lint (every phase) · check:full (terminal)
    finish: none
      compliance review: on (phax.json review.compliance.enabled) · code review: on (phax.json review.code.enabled)
      publish: pull-request (phax.json publish)

after:

    Would run: acme.fix-gate-retry-f2 (phax do, 2 phases, test first, fixes F2 of acme.gate-retry)
    starts from: phax/gate-retry--phase-03 at 3e8a1b0
    lands on: phax/gate-retry--phase-03 · pull request https://github.com/acme/shop/pull/42 · opens no pull request
    lands when: the gate is green and the fix's code review reports no bug
    gate standard: typecheck, test, lint (every phase) · check:full (terminal) (the reviewed run's profile)
    finish: none
      compliance review: on (phax.json review.compliance.enabled) · code review: on (phax.json review.code.enabled)
      publish: pull-request (phax.json publish) → pushes phax/gate-retry--phase-03 and comments
    records when landed: F2 fixed (bug, src/app/retry.ts:77)
    files: edit src/app/retry.ts · acceptance tests/gate.test.ts (2 of 8 allowed, the default bound, as phax.json do.maxFiles is unset)

### file: fate comment on the reviewed run's pull request — indicative

Summary: A reviewer reading a fixed finding's comment sees whether a test failed before the fix, and what the fix's own review left open.

before:

    F2 fixed — `src/app/retry.ts:77` — The backoff has no upper bound
    Fixed by 3fa91c2 on main (tests) · gate-retry-1 F2

after:

    F2 fixed — `src/app/retry.ts:77` — The backoff has no upper bound
    Fixed by 4b9d2f1 on phax/gate-retry--phase-03 (code) · gate-retry-1 F2
    Test first: tests/gate.test.ts › keeps the exit code of a retried step failed before the fix (expected 3, received 0), by fix-gate-retry-f2
    Its own review left 1 finding open: see `phax finding list fix-gate-retry-f2`

    # a one-phase fix run whose review found nothing:
    No test failed first: fixed in one phase by fix-gate-retry-f5
    Its own review left no finding open

### file: commit trailers of a fix run — indicative

Summary: The fix commit carries its findings' fate key, so phax finds it after a rebase, and the test commit shares the fix's run id.

before:

    Run-Id: export-invoices-as-csv-1765100000000
    Short-Name: export-invoices-as-csv
    Phase-Id: phase-01
    Run-Kind: do

after:

    # phase-02, the fix
    Run-Id: fix-gate-retry-f2-1767000000000
    Short-Name: gate-retry
    Phase-Id: phase-02
    Run-Kind: do
    Finding-Run: gate-retry-1
    Finding: F2

    # phase-01, the test
    Run-Id: fix-gate-retry-f2-1767000000000
    Short-Name: gate-retry
    Phase-Id: phase-01
    Run-Kind: do

### file: do-request.json — indicative

Summary: A reader of a do run's records sees which run and findings it fixed, and whether the test came first.

before:

    {
      "$schema": "https://docs.phax.run/schemas/do-request/0.51.0.json",
      "input": "task-file",
      "requester": { "kind": "machine", "grant": "orchestrator" },
      "model": "claude-sonnet-5-6", "effort": "medium",
      "modelSource": "catalog", "effortSource": "catalog"
    }

after:

    {
      "$schema": "https://docs.phax.run/schemas/do-request/<release>.json",
      "input": "fixes",
      "requester": { "kind": "machine", "grant": "orchestrator" },
      "model": "claude-sonnet-5-6", "effort": "medium",
      "modelSource": "catalog", "effortSource": "catalog",
      "fixes": { "run": "acme.gate-retry", "runId": "gate-retry-1", "findings": ["F2"], "startTip": "3e8a1b0…" },
      "testFirst": ["tests/gate.test.ts"]
    }
    # a task that names no finding: "fixes": null, and "testFirst": null without --test-first

### cli: phax finding list — indicative

Summary: Each open code-review finding of a run in review now offers the one command that fixes it under a gate.

before:

      • Fix F2, then commit and record it with `phax finding fix gate-retry F2 --by <who> -- <paths>`: who fixes it and the paths.

after:

      • Fix F2 under a gate with `phax do --fixes gate-retry F2 --by <who>`: who fixes it.
      • Or fix it by hand, then commit and record it with `phax finding fix gate-retry F2 --by <who> -- <paths>`: who fixes it and the paths.

### cli: phax archive — indicative

Summary: Archiving a run that a fix is still working on is refused, and archiving a run takes its landed fixes with it.

    $ phax archive gate-retry
    phax archive refused: fix run acme.fix-gate-retry-f5 targets gate-retry and has not landed
    help: wait for it, or archive it first with `phax archive fix-gate-retry-f5`

    $ phax archive gate-retry
    ✓ archived acme.gate-retry with its fix runs fix-gate-retry-f2, fix-gate-retry-f5

### file: release notes — indicative

Summary: A fix run's commit appears under the run it fixed, not as a task of its own.

before:

    ### Tasks
    - fix-gate-retry-f2 — fix(review): F2 of gate-retry

after:

    - gate-retry — feat(gate): retry a failed step once
      - fix(review): F2 of gate-retry

## 7. Non-goals

- A review that writes tests or changes code: the review stays a judge, and the fix run writes the regression test.
- Choosing which findings to fix, or fixing every finding of a review in one call; the caller groups findings that share a cause and starts another task for the others.
- Landing on a run, or on a pull request phax did not open, a task that names no finding; such a task starts and lands where it does today.
- Compliance findings (`C<n>`): they locate a phase and a dimension, not a file, and stay fixable with `phax finding fix`.
- The general `--from` and `--base` options (`run-start-and-base`).
- Several attempts at one fix, and tying a retried task to its first attempt (`do-attempts`).
- A follow-up turn in the same session (`do-follow-up`), a list of ordered tasks (`do-task-list`), the agent correcting the commit text (`phase-commit-body`), and how many gates run at once (`machine-slots`).
- A new review of the whole pull request after the fixes; each fix run has its own reviews of its own change.
- A warning when the current worktree's `phax.local.json` is not the one phax read.
- A lighter gate for text-only changes; a project already has gate profiles for that.
- Changing `phax finding fix`, which stays for a fix made by hand.

## 8. Acceptance criteria

### A fix run starts from the reviewed tip, not the checkout

Given `gate-retry` is in `review_open` with final branch `phax/gate-retry--phase-03` at commit T, and the main checkout is on `main`, when `phax do --fixes gate-retry F2 --by operator` runs, then the fix run's worktree is on a new branch whose first parent chain starts at T, and do-request.json records `startTip` T. (refs §5.1, §5.35)

### The agent's prompt carries the finding

Given F2 of `gate-retry` has file `src/app/retry.ts`, line 77, message, escape `omission`, criterion and suggestion in code-review.json, when `phax do --fixes gate-retry F2 --by operator` starts its phase, then the phase prompt contains F2's id, `src/app/retry.ts:77`, severity, message, escape, criterion and suggestion verbatim. (refs §5.2)

### Defaults follow from the reviewed run

Given `gate-retry` was run under gate profile `standard`, and the call names no `--gate`, no `--files` and no commit text, when `phax do --fixes gate-retry F2 F5 --by operator --dry-run` runs, then the report names gate `standard` as the reviewed run's profile, plans F2's and F5's files for edit counted against `do.maxFiles`, and the would-be commit subject is `fix(review): F2, F5 of gate-retry`. (refs §5.3, §5.4, §5.5)

### What cannot be fixed is refused before anything exists

Given `archived-run` is archived, and `gate-retry` is in review with findings F1–F3 and C1, when `phax do --fixes archived-run F1`, `phax do --fixes gate-retry F9` and `phax do --fixes gate-retry C1` run in turn, then each exits non-zero naming the run or the id, and no run folder, registry entry, branch or worktree appears. (refs §5.6)

### A merged pull request is refused at the start

Given `gate-retry` is in `review_open` and GitHub reports its pull request #42 as merged, when `phax do --fixes gate-retry F2 --by operator` runs, then the call exits non-zero naming #42 and `merged`, and no run folder, registry entry, branch or worktree appears. (refs §5.7)

### An unreadable pull request state warns and goes on

Given `gate-retry` has pull request #42 and GitHub cannot be asked for its state, when `phax do --fixes gate-retry F2 --by operator` runs, then a warning naming #42 is printed and the fix run starts. (refs §5.8)

### A finding about an acceptance test is sent back to the spec

Given F3 of `gate-retry` points at `tests/e2e/gate.test.ts`, an acceptance test file of `gate-retry`'s plan, when `phax do --fixes gate-retry F3 --by operator` runs, then the call is refused before anything is created, and the refusal says the finding goes back to the spec. (refs §5.9)

### A green fix lands, is recorded and commented

Given `gate-retry` has pull request #42 open, the project's publication level is `pull-request`, and its tip has not moved, when `phax do --fixes gate-retry F2 --by operator` reaches a green gate and its code review reports no `bug`, then `phax/gate-retry--phase-03` and its final worktree fast-forward to the fix commit, which carries `Short-Name: gate-retry`, `Finding-Run: gate-retry-1` and `Finding: F2`; `phax finding list gate-retry` shows F2 `fixed` by that commit; the branch is pushed; exactly one F2 comment is posted on #42; and no other pull request is opened. (refs §5.10, §5.21, §5.22, §5.12)

### A concern in the fix's review does not hold the landing

Given a fix run of F2 whose own code review reports one `concern` and no `bug`, with #42 open, when its reviews have run, then the fix lands, F2 is recorded fixed, and F2's comment says its own review left 1 finding open and names `fix-gate-retry-f2`. (refs §5.10, §5.26)

### Without a code review the fix lands after the gate

Given phax.json defines finish `no-review` with `codeReview: false`, when `phax do --fixes gate-retry F2 --finish no-review --by operator` reaches a green gate, then the fix lands without any code review having run. (refs §5.10)

### A bug in the fix holds the landing until a person resumes

Given a fix run of F2 whose own code review reports F1 of severity `bug`, when its reviews have run, and later `phax resume fix-gate-retry-f2 --yes` runs, then after the reviews nothing has landed, F2 is `open`, the fix run is in `review_open` naming F1, and the next steps offer `phax resume fix-gate-retry-f2` and `phax archive fix-gate-retry-f2`; after the resume the fix lands as it is and F2 is recorded fixed, with no agent phase and no review having run again. (refs §5.11, §5.18, §5.19)

### No pull request even without one to update

Given `gate-retry` has no pull request and the applied publication level is `pull-request`, when a fix run of F2 lands, then F2 is recorded fixed, nothing is commented, and no pull request exists for the fix run or the reviewed run afterwards. (refs §5.12, §5.21)

### Under publish none nothing leaves the machine

Given phax.json defines finish `light` with `publish: "none"`, and `gate-retry` has pull request #42, when `phax do --fixes gate-retry F2 --finish light --by operator` lands, then the final branch holds the fix commit and F2 is recorded fixed, but the remote branch is unchanged and #42 has no new comment. (refs §5.24)

### A failed push keeps the landing and names the retry

Given a fix run of F2 with #42 open, and the remote refuses the push, when the fix lands and records F2, then the final branch holds the fix commit, F2 is recorded fixed, the command exits 1, and its message names `phax finding post gate-retry F2`. (refs §5.23)

### A failed or abandoned fix changes nothing

Given a fix run of F2 on `gate-retry`, with pull request #42, when its gate exhausts the fix loop and the run pauses, and separately another fix run is archived before landing, then `phax/gate-retry--phase-03`, its remote copy and #42 are as they were, and F2 stays `open`. (refs §5.13)

### A marked test never lands alone

Given a fix run of F2 with `--test-first tests/gate.test.ts` whose phase-01 committed and whose phase-02 pauses, when the run is inspected, then the reviewed run's final branch does not contain phase-01's commit. (refs §5.13, §5.27)

### A moved tip is rebased and gated again

Given two fix runs, of F2 and of F5, both started from tip T of `gate-retry`, touching different lines, and the F2 run has landed, when the F5 run's gate is green, then its commits are rebased onto the F2 fix, the gate runs again and is recorded as a second gate run on the rebased tree, and the final branch ends with the F2 fix followed by the F5 fix. (refs §5.14, §5.20)

### A conflicting rebase lands nothing and says how to go on

Given two fix runs from tip T that edit the same line of `src/app/retry.ts`, and the first has landed, when the second reaches a green gate, then the final branch keeps only the first fix, the second fix run's commits remain on its own branch, its finding stays `open`, the stop names the new tip, and the next steps offer rebasing onto that tip in the fix run's worktree followed by `phax resume <fix run>`, or `phax archive <fix run>`. (refs §5.15, §5.18)

### Uncommitted work in the final worktree is never overwritten

Given the final worktree of `gate-retry` has an uncommitted change to `src/app/retry.ts`, which the fix run also changes, when the fix run would land, then nothing lands, the uncommitted change is byte-identical, and the message names `src/app/retry.ts`. (refs §5.16)

### Resume lands once the uncommitted change is out of the way

Given a fix run of F2 whose landing stopped on an uncommitted change to `src/app/retry.ts` in `gate-retry`'s final worktree, when the change is moved away (or committed) and `phax resume fix-gate-retry-f2 --yes` runs, then no agent phase and no review runs, the gate runs again only when the tip moved, the fix lands on `phax/gate-retry--phase-03`, and F2 is recorded fixed. (refs §5.19, §5.18)

### A pull request merged meanwhile stops the landing

Given a fix run of F2 started while #42 was open, and #42 is merged before its gate turns green, when the fix run would land, then nothing lands, F2 stays `open`, the fix commits remain on the fix run's own branch, and the stop names #42 and `merged`. (refs §5.17)

### Two landings do not interleave

Given two fix runs of `gate-retry` reach landing at the same moment, when both land, then the final branch ends with one fix run's commits followed by the other's, each finding is recorded exactly once, and each pull-request comment is posted exactly once. (refs §5.20)

### The test is written first and only its mark is removed

Given an `acceptance` provider is configured, when `phax do --fixes gate-retry F2 --test-first tests/gate.test.ts --by operator` runs to green, then the run has two phases; the acceptance provider judged phase-01's test as marked and phase-02's change to `tests/gate.test.ts` as only removing the mark; phase-01's commit carries neither `Finding-Run` nor `Finding` and has the same `Run-Id` as phase-02's; and F2's fate names phase-02's commit. (refs §5.27, §5.21)

### Any task can ask for the test first

Given an `acceptance` provider is configured, when `phax do "Keep retried exit codes" --files src/gate.ts --test-first tests/gate.test.ts --gate standard --by operator` runs, then the run has two phases as an acceptance pair and lands where an ordinary do run does. (refs §5.27)

### No provider, no test first

Given phax.json configures no `acceptance` provider, when any `phax do` call with `--test-first` runs, with or without `--dry-run`, then it is refused naming the missing provider, and no run folder, branch or worktree exists. (refs §5.28)

### The test phase must show why it fails

Given a test-first fix run of F2 and F5 whose phase-01 handoff names a failing test and its message for F2 but nothing for F5, when phase-01 ends, then the handoff is refused as an incomplete handoff, and phase-02 does not start. (refs §5.29)

### The comment says what was proved

Given one fix run of F2 with `--test-first` and one of F5 without, when both land with pull request #42 open, then F2's comment names `tests/gate.test.ts`, the test and the failure message from phase-01's handoff, and F5's comment says no test failed first. (refs §5.25)

### A finding that cannot be reproduced ends the whole run

Given a test-first fix run of F2 and F5 whose phase-01 handoff shows a failing test for F5 and declares F2 not reproduced, when phase-01 ends, then phase-02 never starts, the fix run is `failed` with F2 named as the cause, nothing lands, F2 and F5 both stay `open`, and the next steps offer `phax finding dismiss gate-retry F2 --by operator --why <reason>` marked as needing a person's agreement and `phax do --fixes gate-retry F5 --test-first tests/gate.test.ts --by <who>`. (refs §5.30, §5.31)

### The fix run's reviews see only the fix

Given `gate-retry` changed 20 files and a fix run of F2 changes 2, when the fix run's code review runs, then the review request's diff covers exactly the 2 files changed since the fix run's start tip. (refs §5.32)

### The dry run names everything that leaves the machine

Given `gate-retry` has pull request #42 and the project publishes to `pull-request`, when `phax do --fixes gate-retry F2 --by operator --dry-run` runs, then it prints the start tip, `lands on: phax/gate-retry--phase-03`, the pull request #42 URL, `opens no pull request`, the publication level with its source, the phase count and `F2 fixed`, exits 0 and creates nothing. (refs §5.33)

### The run says where it lands before it works

Given a fix run of F2 on `gate-retry` with pull request #42, when it starts, then before phase-01's first output it prints the landing branch, #42 as the pull request it would update, that it opens none, and F2. (refs §5.34)

### An ordinary task records no fixes

Given an ordinary `phax do --task task.json` run, when its do-request.json is read, then it holds `"fixes": null` and `"testFirst": null`, and a do-request.json without the `fixes` key is refused at decode. (refs §5.35)

### Release notes fold the fix into its run

Given `gate-retry` and a landed fix run of F2, when the release notes are generated, then the fix commit appears under `gate-retry` and the `### Tasks` section does not list the fix run. (refs §5.36)

### The finding list suggests the fix run

Given `gate-retry` in `review_open` with F2 open, when `phax finding list gate-retry` runs, then its next steps include `phax do --fixes gate-retry F2 --by <who>` and still include `phax finding fix gate-retry F2 --by <who> -- <paths>`. (refs §5.37)

### Archive waits for a live fix run

Given a fix run of F5 on `gate-retry` is running, when `phax archive gate-retry` runs, then it is refused naming the fix run, and `gate-retry` stays in `review_open`. (refs §5.38)

### A landed fix run completes and its findings chain back

Given a fix run `fix-gate-retry-f2` has landed and its own code review reported F1 of severity `concern`, when `phax finding list fix-gate-retry-f2` and then `phax do --fixes fix-gate-retry-f2 F1 --by operator` run, then the fix run is completed and lists F1 under its own name, and the new fix run starts from and lands on `phax/gate-retry--phase-03`. (refs §5.39, §5.40)

### Fix runs leave with their reviewed run

Given `gate-retry` has two completed fix runs, when `phax archive gate-retry` runs, then `gate-retry` and both fix runs are archived. (refs §5.41)

## 9. Open questions

None.

## 9b. Arbitrated questions

### q-naming — How does the caller name the findings: an option of the call, a field of the do-task document, or both?

- call-option — Only `--fixes <run> <id>…` on the call; it works alone, with the shorthand, or with `--task` whose document adds intent, files and commit text — abandons: A do-task document cannot be self-contained for a fix: an orchestrator keeps the findings outside the file it pipes.
- document-field — A required `fixes` key in the do-task document (`null` when none), at a new stamp — abandons: The one-line call the direction asks for: every fix needs a document, and every existing document must be restamped with `fixes: null`.
- both — Both, with the call refused when they disagree — abandons: A single source of truth: two spellings to document, decode and reconcile for the same fact.

Recommendation: call-option — "Naming the findings is enough" is a call-time fact, like `--finish`, and keeps the do-task document stable; do-request.json records it, so nothing is lost for the records. The document still carries what a caller wants to add.

Decision: call-option — by operator (Rémy Loubradou), 2026-12-30
Why: "Naming the findings is enough" is a call-time fact, like `--finish`, and keeps the do-task document stable; do-request.json records it, so nothing is lost for the records. The document still carries what a caller wants to add. Advocate: A required `fixes` key would make the piped document a self-contained, replayable statement of the whole fix, with nothing left on the command line. Principles: S1, S4. Reversibility: cheap. Revised: none.

### q-files — Who names the planned files of a fix run, when a finding names one file and line that may be neither the cause's file nor the test's?

- finding-files-default — phax plans each finding's file for edit; the caller may add files with `--files` or a document; any other file is a deviation the handoff justifies — abandons: A tight contract: reconciliation will often report the real cause's file as a justified deviation rather than as planned.
- caller-required — The caller must name the files, as `phax do` asks today — abandons: "Naming the findings is enough": the caller must study the cause before the agent does.

Recommendation: finding-files-default — The handoff already carries justified deviations, which the ten-run evidence shows works; requiring files makes the caller do the agent's diagnosis.

Decision: finding-files-default — by operator (Rémy Loubradou), 2026-12-30
Why: The handoff already carries justified deviations, which the ten-run evidence shows works; requiring files makes the caller do the agent's diagnosis. Advocate: Requiring files keeps the reconciliation a real contract, so a fix that wanders into unrelated code shows as a deviation rather than as normal. Principles: S1, C5. Reversibility: cheap. Revised: none.

### q-land-when — When do the commits land: as soon as the gate is green, after the fix run's own reviews have run, or on a separate confirmation?

- after-gate — Land when the gate is green, then review — abandons: The review's chance to be read before the change is on the pull request; on 2026-12-29 a green fix made the problem worse and only its review said so.
- after-review — Land automatically after the reviews that apply have run; their findings never block — abandons: A person's veto: a fix the review condemns still lands and must be reverted on the pull request.
- on-confirm — Stay in review; a separate command lands it — abandons: "Naming the findings is enough": every fix needs a second call, and orchestrated parallel fixes need a step each.

Recommendation: after-review — It keeps one call per fix while making the review's verdict available in the run's answer before landing, so an orchestrator can see it; findings never block anything in phax, and a finish without the code review lands right after the gate.

Decision: after-review — by operator (Rémy Loubradou), 2026-12-30
Why: After the reviews that apply have run. What a bug in the fix's own review does is q-land-hold: it holds the landing. Advocate: A separate confirmation gives a person a veto over every change before it reaches a pull request that others are reading. Principles: S1. Reversibility: cheap. Revised: none.

### q-moved-tip — The final branch gained a commit after the fix run started. Does phax rebase and gate again, or stop and hand the commits to the caller?

- rebase-regate — Rebase onto the new tip and run the gate again; a conflict or red gate lands nothing — abandons: Gate time: every fix after the first on a busy pull request pays a second gate.
- stop-handover — Stop and hand the commits to the caller — abandons: Parallel fix runs: every one but the first lands by hand, which is the cherry-pick dance the evidence shows.
- rebase-no-gate — Rebase and land without a second gate — abandons: The guarantee that the landed tree passed the gate: the gate proved a tree that never reaches the branch.

Recommendation: rebase-regate — The guiding rule forbids landing an ungated tree, and stopping defeats parallel fixes; a second gate is the cheaper loss, and `machine-slots` addresses gate contention.

Decision: rebase-regate — by operator (Rémy Loubradou), 2026-12-30
Why: The guiding rule forbids landing an ungated tree, and stopping defeats parallel fixes; a second gate is the cheaper loss, and `machine-slots` addresses gate contention. Advocate: Rebasing without a second gate lands parallel fixes in minutes, where each second gate can take more than half an hour on a loaded machine. Principles: S1, C2, C4. Reversibility: cheap. Revised: none.

### q-acceptance-test — A finding is about an acceptance test of the reviewed run, and R4 sends it back to the spec. Does phax refuse the fix run?

- refuse — Refuse the call before anything is created; the operator fixes by hand with `phax finding fix` or returns to the spec — abandons: A gated fix for a trivially wrong acceptance test (a typo) that the operator would accept.
- allow — Allow it, and let the agent edit the acceptance test — abandons: R4: a fix run could weaken the contract the reviewed run's code was judged against, with no acceptance provider watching.

Recommendation: refuse — An acceptance test is a contract a person approved; changing it is a spec decision, and phax already sends that disagreement back rather than rewriting the test.

Decision: refuse — by operator (Rémy Loubradou), 2026-12-30
Why: An acceptance test is a contract a person approved; changing it is a spec decision, and phax already sends that disagreement back rather than rewriting the test. Advocate: A typo in an acceptance test is a real finding, and allowing the fix run would gate and record its correction like any other. Principles: S1, S3, C2. Reversibility: cheap. Revised: none.

### q-fix-commit — With the test first, the pair makes two commits. Which one does the fate name, and which carry the `Finding` trailer?

- fix-carries-key — The fate names phase-02's fix commit, which alone carries `Finding-Run`/`Finding`; phase-01's test commit carries `Finding-Test-Run`/`Finding-Test` — abandons: One uniform trailer: a second trailer pair that readers of the comment and the records must know.
- both-carry-key — Both commits carry `Finding-Run`/`Finding`; the fate names the fix commit — abandons: Finding the fix after a rebase: two commits with one key are `ambiguous` by the existing rule.
- squash-on-land — Squash the pair into one commit at landing — abandons: The visible proof on the pull request that the test existed and failed before the fix.

Recommendation: fix-carries-key — It keeps the fate key unique, so rewrite-following stays `found`, and keeps the test commit tied to its finding for the comment.

Decision: fix-carries-key — by operator (Rémy Loubradou), 2026-12-30
Why: The fate names the fix commit, which alone carries Finding-Run and Finding. The test commit carries no finding trailer, as q-test-trailer decides. Advocate: Squashing the pair leaves exactly one commit per fix with one key, so there is nothing to disambiguate and no marked test in the history. Principles: S1, S4. Reversibility: costly. Revised: none.

### q-publish — What does a finish's `publish` (`none`, `push`, `pull-request`) do to a fix run, which opens no pull request of its own?

- level-governs-push — The commits always land on the reviewed branch and fates are recorded; `none` pushes and comments nothing, `push` and `pull-request` push the reviewed branch and comment on its pull request — abandons: Exact meaning of the value: `pull-request` behaves like `push`, though its name promises a pull request.
- follow-publish-auto — Ignore the finish and push and comment as `phax finding fix` does, from `publish.auto` — abandons: Saying "do not publish" for one call, which is the exact failure the 2026-12-29 runs hit.

Recommendation: level-governs-push — The caller keeps the one-call override that `--finish` exists for; `phax finding post` posts the comments later when nothing was pushed, and the dry run states what `pull-request` means here.

Decision: level-governs-push — by operator (Rémy Loubradou), 2026-12-30
Why: The caller keeps the one-call override that `--finish` exists for; `phax finding post` posts the comments later when nothing was pushed, and the dry run states what `pull-request` means here. Advocate: Following `publish.auto` makes a fix run and `phax finding fix` publish by one identical rule, so a reader learns it once. Principles: S1, C2. Reversibility: cheap. Revised: none.

### q-after-land — What does a fix run become once its commits have landed, and where are its own review findings fixed?

- complete-and-chain — It completes; its findings stay listed under its name, a `--fixes` on it lands on the reviewed run, and it is archived and pruned with the reviewed run — abandons: A final worktree of its own in review: its findings cannot be fixed by hand with `phax finding fix` on the fix run, only through another fix run or `--commit`.
- stay-review — It stays in `review_open` with its own final worktree until the reviewed run is archived — abandons: One branch per pull request: the fix run's worktree drifts from the landed branch, and a hand fix there reaches no pull request.

Recommendation: complete-and-chain — The landed branch is the only place a further fix belongs; chaining keeps that true, and archiving together keeps `phax ls` from filling with landed fixes.

Decision: complete-and-chain — by operator (Rémy Loubradou), 2026-12-30
Why: The landed branch is the only place a further fix belongs; chaining keeps that true, and archiving together keeps `phax ls` from filling with landed fixes. Advocate: Staying in review keeps every run with findings handled the same way, including a hand fix with `phax finding fix` on the fix run itself. Principles: S1, S4. Reversibility: costly. Revised: none.

### q-land-hold — q-land-when recommends `after-review`, but under it nobody reads the fix's own review before the landing. Does a `bug` in the fix run's own code review hold the landing?

- hold-on-bug — Land automatically after the reviews, except when the fix run's own code review reports a `bug`: then land nothing, stay in review naming that finding, and offer `phax resume <fix run>` to land it as it is or `phax archive <fix run>` to give it up — abandons: One call per fix when the review reports a bug, a false one included.
- never-hold — Never hold: land after the reviews whatever they report, as `after-review` says — abandons: A truthful record: the fix of 2026-12-29 that passed the gate and made the problem worse would be on the pull request with its finding recorded as fixed.

Recommendation: hold-on-bug — The reviewed run's record should not say that a finding is fixed when the review of the fix says that it is not, and a false alarm costs one command. A `concern` or an `info` does not hold the landing, and the fate comment says how many findings the fix's own review left open; with no code review applying, the fix lands right after the gate. Choosing it means deciding q-land-when as `other` (or revisiting it) with `phax artifact decide`; the requirements are written to this recommendation.

Decision: hold-on-bug — by operator (Rémy Loubradou), 2026-12-30
Why: The reviewed run's record should not say that a finding is fixed when the review of the fix says that it is not, and a false alarm costs one command. A `concern` or an `info` does not hold the landing, and the fate comment says how many findings the fix's own review left open; with no code review applying, the fix lands right after the gate. Choosing it means deciding q-land-when as `other` (or revisiting it) with `phax artifact decide`; the requirements are written to this recommendation. Advocate: Never holding keeps one call per fix and the rule that review findings block nothing in phax, even when the review is wrong, as it once was in the ten runs. Principles: S1, C2, C4. Reversibility: cheap. Revised: none.

### q-test-trailer — q-fix-commit's recommended option gives the test commit `Finding-Test-Run`/`Finding-Test` trailers. Does the test commit carry any finding trailer at all?

- no-test-trailer — The fix commit alone carries `Finding-Run` and `Finding`; the test commit carries neither and is tied to the fix by their shared `Run-Id`, phax taking the test's name and failure from the handoff for the comment — abandons: Reading on the test commit itself which finding it proves.
- test-trailer — The test commit carries `Finding-Test-Run`/`Finding-Test`, as q-fix-commit's option says — abandons: One trailer vocabulary: a second trailer pair that readers of the comment and the records must know, for a tie the shared `Run-Id` already gives.

Recommendation: no-test-trailer — The shared `Run-Id` already ties the two commits and the handoff already holds the test and its failure, so a new trailer adds vocabulary without adding a fact; the fate key stays unique either way. The body is written to this recommendation, which keeps `fix-carries-key` for which commit the fate names.

Decision: no-test-trailer — by operator (Rémy Loubradou), 2026-12-30
Why: The shared `Run-Id` already ties the two commits and the handoff already holds the test and its failure, so a new trailer adds vocabulary without adding a fact; the fate key stays unique either way. The body is written to this recommendation, which keeps `fix-carries-key` for which commit the fate names. Advocate: A trailer on the test commit lets anyone reading the history alone see which finding the test proves, without the run folder or the records. Principles: S1, S4, S5. Reversibility: costly. Revised: none.

## 10. Implementation-planning note

Settled:

- The fix run works in its own worktree on a branch of its own and reaches the reviewed run's final branch only by fast-forward at landing; a failed, paused or abandoned fix run leaves branch, pull request and fates untouched, so a marked test never lands alone.
- phax, not the agent, writes the trailers, records the fates and posts the comments; fate commands stay refused inside phase sessions.
- The test first reuses the acceptance pair and its provider; there is no second mechanism, and it is available to every `phax do`. It is refused without an `acceptance` provider before anything is created.
- Only code-review findings (`F<n>`) can be named; compliance findings stay fixable with `phax finding fix`.
- Uncommitted changes in the reviewed run's final worktree are never overwritten; `phax finding fix` and `phax publish-pr` remain usable on the reviewed run during a fix run, and a commit they add counts as a moved tip.
- A reviewed run whose pull request is merged or closed takes no fix run: refused at the call, and a landing stops when it happened meanwhile; an unreadable state at the call only warns.
- A landing that stops or is held leaves the fix run in `review_open` with its commits; `phax resume <fix run>` retries only the landing (tip check, rebase, gate when the tree changed), never an agent phase or a review.
- A push or comment failure after the landing behaves as in `phax finding fix`: landing and fates stay, exit 1, `phax finding post` retry.
- A not-reproduced finding ends the whole fix run in `failed`, whatever the other named findings showed.
- The fix run's reviews compare its own change from its start tip.
- do-request.json gains required `fixes` and `testFirst` fields (`null` when absent) at a new stamp; no optional back-compat field.
- The work may be two plans: first the fix run that lands and records (one phase), which is useful alone; then `--test-first` with the comment's proof line and the not-reproduced ending.

Left open:

- q-naming, q-files, q-land-when, q-moved-tip, q-acceptance-test, q-fix-commit, q-publish, q-after-land, q-land-hold and q-test-trailer, each with a recommendation in §9. The requirements are written to the recommendations, with q-land-hold's `hold-on-bug` over q-land-when's `after-review` and q-test-trailer's `no-test-trailer` over the trailer half of q-fix-commit's `fix-carries-key`; deciding those questions with `phax artifact decide` reconciles them.
- The exact spellings of `--fixes`, `--test-first`, the dry-run lines, the stop and hold messages, the trailers and the do-request fields are indicative.
- How the test phase's handoff carries the per-finding failing test and message (a new handoff field for fix runs, or an existing one) is the plan's choice, as long as an incomplete one is refused.

Constraints:

- Landing on one reviewed run is serialized, across processes, so concurrent fix runs never interleave or record a fate twice.
- The landing re-reads the reviewed run's pull request state as `phax finding fix` does, and pushes plainly, never forced.
- Respect the layer boundaries: git, GitHub and records access go through ports; the do-request and finding inputs are decoded by schemas.
- Share the test-first declaration with the `do-attempts` spec: one flag, one meaning.
- `do.maxFiles`, protected paths and the security mode apply to a fix run exactly as to any task.

## 11. Docs page

Page: docs/fixing-findings.md (new), linked from docs/phax-do.md and from the Fixing a finding section of docs/findings.md

Reader: An operator or orchestrating agent with a run in review whose code-review findings they have decided to fix, who wants each fix gated, landed on the run's pull request and recorded.

Example: phax do --fixes gate-retry F2 --test-first tests/gate.test.ts --by machine:orchestrator --dry-run, then the same call without --dry-run: the two phases, the landing on phax/gate-retry--phase-03, `recorded F2 fixed`, and the fate comment naming the test that failed first and what the fix's own review left open; then what a moved tip, a conflicting rebase resolved and resumed with `phax resume`, a landing held by a `bug` in the fix's review, a merged pull request, a not-reproduced finding and `--finish light` each do.

## 12. Decision log

- 2026-12-30 q-naming decided call-option — operator (Rémy Loubradou)
- 2026-12-30 q-files decided finding-files-default — operator (Rémy Loubradou)
- 2026-12-30 q-land-when decided after-review — operator (Rémy Loubradou)
- 2026-12-30 q-moved-tip decided rebase-regate — operator (Rémy Loubradou)
- 2026-12-30 q-acceptance-test decided refuse — operator (Rémy Loubradou)
- 2026-12-30 q-fix-commit decided fix-carries-key — operator (Rémy Loubradou)
- 2026-12-30 q-publish decided level-governs-push — operator (Rémy Loubradou)
- 2026-12-30 q-after-land decided complete-and-chain — operator (Rémy Loubradou)
- 2026-12-30 q-land-hold decided hold-on-bug — operator (Rémy Loubradou)
- 2026-12-30 q-test-trailer decided no-test-trailer — operator (Rémy Loubradou)
