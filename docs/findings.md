# Review findings: ids and fates

A run in `review_open` can carry two reviews, which are the compliance review against the plan and the headless code review. Each review lists findings. This page is for the operator who reads those findings, wants to refer to one of them, and wants to see them all in one place. The example run is `gate-retry`.

## Finding ids

phax gives every finding an id when it persists a review:

- `F<n>` for a code-review finding: `F1`, `F2`, …
- `C<n>` for a compliance finding, numbered across the phases in document order: `C1`, `C2`, …

The review session never writes an id. Its answer is a `code-review-answer` or a `compliance-review-answer` document, which has no `id` key and refuses one. phax reads the answer and gives each finding its id. It then writes `code-review.json` or `compliance-review.json`, whose findings carry the id.

The numbering continues across the reviews of the same run. `gate-retry` is reviewed once, and its code review has three findings, `F1` to `F3`. After a re-review of two findings, they are `F4` and `F5`, and `F1` to `F3` are still listed.

A new review is numbered after the highest id of every review that phax can read for the run, so that no id is given twice. There are two exceptions:

- When records are off or unavailable, phax sees only the run folder. A review with no findings then resets the count, so the next review starts again at `F1`, or at `C1`.
- phax does not count a recorded review that it cannot read, such as one stamped by a newer phax. The next review is numbered after the readable ones, so it can give again an id that the unreadable review holds.

## Fates

A finding's fate says what became of it:

| Fate         | Meaning                                                                          |
| ------------ | -------------------------------------------------------------------------------- |
| `open`       | Nothing has been done about it yet.                                              |
| `fixed`      | A commit fixed it.                                                               |
| `dismissed`  | You decided it is not a problem.                                                 |
| `deferred`   | You decided to leave it for later.                                               |
| `unrecorded` | Its review was persisted before ids existed, so no record can name it. See below. |

A finding is `open` until something sets its fate. That is either a command, `phax finding fix`, `dismiss` or `defer`, or the landing of a fix run that `phax do --fixes` started. Each of them writes a [fate record](#fate-records). The latest record decides the fate, and every record stays in the finding's `history`. So when you change your mind about a dismissal, a later fix supersedes it. A finding is `unrecorded` when its review was persisted before ids existed, and a fate command can still settle it.

## Older reviews

A review persisted before ids existed has no `id` in its file. When phax reads such a review, it gives the findings ids by their position, starting with the oldest review, and marks them `unrecorded`. The numbers continue after the highest id that the run's earlier reviews gave. For example, two older code reviews of three and two findings get `F1` to `F3` and `F4` to `F5`, and a new review continues at `F6`.

phax never rewrites a stored file. A lifted id depends on the set and the order of the run's reviews, so do not delete a review record by hand, because that would shift the ids.

## Listing a run's findings

```bash
phax finding list gate-retry
```

```text
gate-retry (review_open) — 5 findings: 2 open, 1 fixed, 1 dismissed, 1 deferred

F1  bug        fixed      src/app/retry.ts:41  The retry count is never reset after a pass
               8c1d2e4 (code, tests)
F2  concern    open       src/app/retry.ts:77  The backoff has no upper bound
F3  info       dismissed  docs/retry.md:9      The page still names the old flag
               Ada Lovelace: the page names it on purpose
F4  concern    deferred   src/gate.ts:12       The gate reads the config twice
               → NEXT_STEPS.md
C1  deviation  open       phase-02 files       src/gate.ts was edited and not planned

  • Fix F2 under a gate with `phax do --fixes gate-retry F2 --by <who>`: who fixes it.
  • Or fix it by hand, then commit and record it with `phax finding fix gate-retry F2 --by <who> -- <paths>`: who fixes it and the paths.
  • Dismiss the compliance findings that need nothing with `phax finding dismiss gate-retry <findings> --by operator --why <reason>`: the ids of the findings and the reason. A person must agree first.
  • Or defer the ones to take up later with `phax finding defer gate-retry <findings> --by operator --to <file> --why <reason>`: the ids of the findings, the file that takes them over and the reason. A person must agree first.
```

The list has one row per finding, with its id, severity, fate, location and message. A fixed finding adds a line for each fix, with the commit and the path classes. A dismissed finding adds its operator and reason, and a deferred one adds its pointer. The location of a code-review finding is `<file>:<line>`, and the location of a compliance finding is its phase and dimension. The `F` findings come before the `C` findings, and each kind is ordered by number. The command takes a short name in the current project, or `<namespace>.<short-name>`.

The next steps come after the rows, and phax writes `<…>` for each value that it cannot know. Each open code-review finding has two steps of its own. The first fixes it under a gate with `phax do --fixes`, and the second fixes it by hand with `phax finding fix`. On a fix run that has landed, only the `phax do --fixes` step is offered, as [After the landing](fixing-findings.md#after-the-landing) explains. When the run is no longer in review, phax cannot commit a fix there, so the step records the commit that fixes the finding instead. The open compliance findings share two steps, because you decide which ones to dismiss and which ones to defer. A fix that phax finds on no branch, or finds twice, has a step that names its commit (see [When the fix commit is rewritten](#when-the-fix-commit-is-rewritten)). When none of these cases applies, no step follows the list.

With `--json`, the command prints a `finding-list` document. Here it is shortened to one finding:

```json
{
  "$schema": "https://docs.phax.run/schemas/finding-list/0.53.0.json",
  "run": { "namespace": "acme", "shortName": "gate-retry", "runId": "…", "state": "review_open", "baseBranch": "main" },
  "records": "read",
  "findings": [
    {
      "id": "F1",
      "source": "code-review",
      "severity": "bug",
      "file": "src/app/retry.ts",
      "line": 41,
      "message": "The retry count is never reset after a pass",
      "lens": "core",
      "escape": "omission",
      "criterion": "…",
      "suggestion": "…",
      "fate": "fixed",
      "history": [
        {
          "fate": "fixed",
          "commit": "8c1d2e4…",
          "pathClasses": ["code", "tests"],
          "by": { "kind": "operator", "name": "Ada Lovelace" },
          "at": "2026-11-18T10:00:00.000Z"
        }
      ],
      "landed": { "status": "found", "by": "recorded", "commit": "8c1d2e4…", "branch": "main", "recorded": "8c1d2e4…" }
    }
  ],
  "next": []
}
```

- `records` is `read`, `off` or `unavailable`, so that a reader knows whether the earlier reviews could be read.
- `history` holds the finding's fate records, oldest first. It is empty for an open finding.
- `landed` says where the latest fix of a fixed finding is now, as resolved when the list is read. It is `null` for every other fate.
- `run.baseBranch` is the base branch that phax searches first (see [When the fix commit is rewritten](#when-the-fix-commit-is-rewritten)).
- `next` holds the steps that the text prints after the rows. It is empty here, because the one finding shown is fixed.

See [Machine answers](json-output.md) for `--json` in general.

The command reads only local files and git.

## Fixing a finding

There are two ways to fix a code-review finding, and `phax finding list` offers both for each open one. The first step is `phax do --fixes <run> <id> --by <who>`, which fixes the finding in a gated run of its own. phax lands that run's commits on the run's final branch, records the finding `fixed`, and comments on the pull request. [Fix a run's findings with phax do --fixes](fixing-findings.md) describes it. The second step is `phax finding fix`, for a fix that you make by hand, and the rest of this section describes it. phax cannot know who fixes a finding or which paths they change, so the steps write those values as `<who>` and `<paths>`. After `phax review-code --headless`, or when a run reaches review with a code review at its end, the steps offer one more way, which is to fix the findings in the review session. See [Next steps](json-output.md#next-steps).

To fix a finding by hand, change the files, then name the finding and the paths:

```bash
phax finding fix gate-retry F2 -- tests/gate.test.ts
```

```text
✓ committed 3fa91c2 fix(review): F2 of gate-retry
  paths: tests/gate.test.ts (tests)
✓ recorded F2 fixed on phax/records/v1
```

- The command works only while the run is `review_open`, and it commits in the run's final worktree.
- It commits exactly the named paths, so other staged or unstaged changes stay where they are. A named directory commits every change under it. A path with no change is refused.
- Paths resolve as git resolves them, which is from the current directory when it is inside the worktree, and otherwise from the worktree's root. A path that leaves the worktree is refused.
- The ids come first (`F2 F5`), and every operand from the first one that is not spelled like an id is a path. The documented spelling puts `--` before the paths, with the flags before it. A path spelled like an id must follow another path, or be written `./F2`.
- The subject is `fix(review): F2, F5 of gate-retry`. `-m, --message <subject>` replaces it, and `--body <text>` adds a paragraph.
- The last paragraph holds phax's trailers. They are `Short-Name: gate-retry`, then `Finding-Run: <run id>`, then one `Finding: <id>` per id, in the order named. There is no `Run-Id`, so release notes fold the commit into its run by `Short-Name`. `Finding-Run` names the run, so that phax can find the commit again [after a rewrite](#when-the-fix-commit-is-rewritten).
- `--by operator`, or no `--by` from a terminal, names the operator as git commits. `--by machine:<grant>` records a machine. Without a terminal and without `--by`, the call is refused.

The record keeps the set of path classes of the commit. phax takes them from the paths that git reports the commit changed against its first parent, and a rename counts as both of its paths. The first rule that matches a path decides its class:

| Class         | A path is in it when                                                                                                                                  |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `gate-config` | it is under `.github/workflows/`, or its name is a gate tool's config: `phax.json`, `knip.json`, `tsconfig.json`, `vitest.config.*`, `.oxlintrc.json`, `eslint.config.*`, `biome.json`, … |
| `tests`       | a directory is `test`, `tests`, `__tests__`, `__snapshots__` or `e2e`, or its name matches `*.test.*`, `*.spec.*`, `*_test.*` or `test_*.py`          |
| `docs`        | it starts with `docs/`, or ends in `.md`, `.mdx`, `.markdown`, `.rst`, `.adoc` or `.txt`                                                              |
| `code`        | anything else, `package.json` and lockfiles included                                                                                                  |

`tests/gate.test.ts` is `tests`, `docs/retry.md` is `docs`, and `src/app/retry.ts` is `code`. `tests/phax.json` is `gate-config`, because the first rule wins. The list of gate configs is fixed, and phax does not read it from your project. So a gate tool that is missing from the list has its config classed as `code`.

## Recording an earlier commit

```bash
phax finding fix gate-retry F3 --commit 9f8e7d6 --by operator
```

`--commit <sha>` records a commit that exists and makes no commit, so it takes no path, no `-m` and no `--body`. Use it for a finding that was fixed before ids existed, which is an `unrecorded` finding. Use it also as the retry that a failed record prints.

phax records the commit as named when it is on one of two branches, or is an ancestor of one. The first is the run's final-phase branch, while the run is live. The second is the base branch, which is `publish.baseBranch`, or else `main`, whether local or remote-tracking. When the commit is on neither branch, or the repository no longer holds it, phax follows it to its rewrite on the base branch (see [When the fix commit is rewritten](#when-the-fix-commit-is-rewritten)). A commit that changes no path is refused. A backfilled commit has no `Finding:` trailer and may hold several fixes, so its classes are coarser.

`--commit` writes only a record, so it runs on any run whose records exist, an archived or merged run included. On a merged or closed pull request, it then pushes and posts nothing (see [Which pull request](#which-pull-request)).

`--commit` also warns when phax could lose the commit later. That is the case when the commit is not on the base branch and lacks the `Finding-Run` and `Finding` trailers of a named finding. A rebase that changes the commit's diff would then give it a new sha and a new patch id, and phax would have nothing to find it by. The warning does not refuse anything, so the finding is recorded as fixed and the command exits 0. The next step says what to do if such a rebase happens:

```text
! commit 9f8e7d6 lacks the Finding-Run and Finding trailers of F3, so phax will lose it when a rebase changes its diff
✓ recorded F3 fixed by 9f8e7d6 (code) on phax/records/v1
help: After a rebase that changes this commit's diff, record the new commit with `phax finding fix gate-retry F3 --commit <sha> --by <who>`: the sha and who fixes it.
help: phax finding list gate-retry
      See the findings that are still open.
```

The first line goes to stderr. After such a rebase, find the new commit in the branch's history and record it with the command of the first `help:` line.

## When the fix commit is rewritten

A fate record holds the fix commit by its sha, and a sha does not survive a rewrite. Several things give the fix a new sha:

- rebasing the run branch during review;
- amending after a review note;
- GitHub's Rebase and merge, which recreates every commit, even when a fast-forward was possible;
- a squash.

The recorded sha may then be on no branch of the project. phax can still find a commit that `phax finding fix` made, as long as its message keeps the trailers that name its findings. A commit that you made yourself and recorded with `--commit` usually has no such trailers. phax then finds it only while its patch id is unchanged, so after a rebase that changes its diff, record the new commit with `phax finding fix <run> <id> --commit <sha>`.

### The key a fix commit carries

A commit made by `phax finding fix` names its run and its findings in its trailers:

```text
Short-Name: gate-retry
Finding-Run: gate-retry-1
Finding: F2
```

The pair of the run id and the finding id, such as `gate-retry-1 F2`, is the finding's fate key. A commit carries the key when one paragraph of its message holds both the `Finding-Run: gate-retry-1` line and the `Finding: F2` line. Any paragraph counts, not only the last one, so a squash that keeps the commit messages keeps every key. phax matches both lines as it writes them.

### How phax looks for the fix

Every reader of a fixed fate resolves the latest fix when it reads the fate. It searches the base branch first, which is `publish.baseBranch`, or else `main`, taking the local branch, or else the remote-tracking one. It then searches the run's branch, when the run is live and the branch resolves. On each branch, it looks in this order:

1. the recorded commit, when the branch reaches it;
2. the commits carrying the fate key;
3. the commits with the same patch id (`git patch-id --stable`) as the recorded commit, when the repository still holds it.

phax looks for the key and the patch id only among the commits made since the run started, so an older identical diff never matches. The first step that matches decides. When the start of the run cannot be read, phax looks only for the recorded commit, and `phax finding list` says so on stderr.

Reading writes nothing, whether a fate record, a file or a ref. It does not fetch and it does not call GitHub, so a base branch that you have not updated is searched as it stands.

### What it answers

| Answer      | Meaning                                  | What you do                                                              |
| ----------- | ---------------------------------------- | ------------------------------------------------------------------------ |
| `found`     | One commit of a branch carries the fix.  | Nothing.                                                                 |
| `ambiguous` | Several commits of one branch match.     | Name the right one with `phax finding fix <run> <id> --commit <sha>`.    |
| `not-found` | No branch searched holds the fix.        | Name the commit that carries it with the same `--commit` call.           |

phax never picks one of several matches. A finding fixed twice in one run leaves two commits with its key, so after a rewrite it is `ambiguous`. A squash that keeps only the pull request's description drops every trailer. Unless a patch id still matches, the fix is then `not-found`, and `--commit <squash sha>` records the squashed commit. In every case, the finding stays `fixed`.

### In the list

`phax finding list` shows where the fix landed, after the commit of the latest fix, unless that commit is itself on the base branch. Here the commit of F2 was recreated on `main`. F4 was fixed after its deferral, and its fix was squashed away:

```bash
phax finding list gate-retry
```

```text
gate-retry (review_open) — 5 findings: 1 open, 3 fixed, 1 dismissed

F1  bug        fixed      src/app/retry.ts:41  The retry count is never reset after a pass
               8c1d2e4 (code, tests)
F2  concern    fixed      src/app/retry.ts:77  The backoff has no upper bound
               3fa91c2 (tests) → 8b04d6e on main, by key
F3  info       dismissed  docs/retry.md:9      The page still names the old flag
               Ada Lovelace: the page names it on purpose
F4  concern    fixed      src/gate.ts:12       The gate reads the config twice
               5e17c0d (code) → not found on main or phax/gate-retry--phase-03
C1  deviation  open       phase-02 files       src/gate.ts was edited and not planned

  • Dismiss the compliance findings that need nothing with `phax finding dismiss gate-retry <findings> --by operator --why <reason>`: the ids of the findings and the reason. A person must agree first.
  • Or defer the ones to take up later with `phax finding defer gate-retry <findings> --by operator --to <file> --why <reason>`: the ids of the findings, the file that takes them over and the reason. A person must agree first.
  • Name the commit that carries the fix of F4 with `phax finding fix gate-retry F4 --commit <sha> --by <who>`: the sha and who fixes it.
```

The arrow ends with `by key`, `by patch id` or `by recorded sha`. Otherwise it reads `→ ambiguous on <branch>: <sha>, <sha>` or `→ not found on <branches>`. Before the run branch is merged, a fix line points at the run branch, by recorded sha.

### In `--json`

Each finding's `landed` has one of these shapes, or is `null` for a finding that is not fixed. `recorded` is always the sha that the latest fate record names. The shas are shortened here, and the real answer gives them in full:

```json
[
  { "status": "found", "by": "recorded", "commit": "8c1d2e4…", "branch": "main", "recorded": "8c1d2e4…" },
  { "status": "found", "by": "key", "commit": "8b04d6e…", "branch": "main", "recorded": "3fa91c2…" },
  { "status": "found", "by": "patch-id", "commit": "8b04d6e…", "branch": "main", "recorded": "3fa91c2…" },
  { "status": "ambiguous", "commits": ["8b04d6e…", "c11a0f3…"], "branch": "main", "recorded": "3fa91c2…" },
  { "status": "not-found", "branches": ["main", "phax/gate-retry--phase-03"], "recorded": "5e17c0d…" },
  null
]
```

`history` is unchanged, because it keeps the recorded shas.

### In the comment

The [fate comment](#fate-comments) of a found fix names the commit that carries the fix, the branch that the commit is on, and the fate key. The key stays true after a rewrite:

```text
F2 fixed — `src/app/retry.ts:77` — The backoff has no upper bound
Fixed by 8b04d6e on main (tests) · gate-retry-1 F2
```

The comment of an ambiguous or not-found fix names the recorded commit and no branch:

```text
F4 fixed — `src/gate.ts:12` — The gate reads the config twice
Fixed by 5e17c0d (code) · gate-retry-1 F4
```

phax does not edit a comment that is already posted.

### Posting on a merged pull request

On a merged pull request, `phax finding post` pushes nothing. It posts when every fixed finding that you name is found on the base branch:

```bash
phax finding post gate-retry F2
```

```text
✓ F2: 8b04d6e on main (by key)
✓ commented F2 on https://github.com/acme/shop/pull/42 (nothing pushed: the pull request is merged)
```

Otherwise it refuses before any comment, and names each finding that is not found and the retry:

```text
✗ post refused: F4 of gate-retry is fixed by 5e17c0d, found on neither main nor phax/gate-retry--phase-03: nothing was commented. Record the commit that carries the fix with: phax finding fix gate-retry F4 --commit <sha>
```

### Recording the rewrite with `--commit`

To record the new sha, give `--commit` the old one:

```bash
phax finding fix gate-retry F2 --commit 3fa91c2 --by operator
```

```text
✓ 3fa91c2 is on neither phax/gate-retry--phase-03 nor main; its rewrite 8b04d6e on main carries gate-retry-1 F2 (by key)
✓ recorded F2 fixed by 8b04d6e (tests) on phax/records/v1
○ the pull request is merged: nothing pushed or commented
```

phax follows a named commit when it is on neither the run branch nor the base branch, or when the repository no longer holds it. Such a commit is named by 4 to 40 hex characters. phax then looks on the base branch only, among the commits made since the run started. It looks first for the fate key of each named finding, and then for the patch id of the named commit. A commit followed by its patch id is reported as `has its patch id (by patch id)`. phax does not follow a rewrite that is only on the run branch, so name the new commit itself. Under `--json`, `commit.followed` is `{ "named", "notOn", "by", "branch" }`, and it is `null` when the commit was recorded as named.

phax records only when every named finding leads to the same single commit. When it finds no commit, several commits, or a different commit for each finding, it refuses before anything is written, and names the candidates it found:

```text
✗ fix refused: 3fa91c2 is on neither phax/gate-retry--phase-03 nor main
  2 commits of main carry gate-retry-1 F2: 8b04d6e, c11a0f3
help: name one with `--commit`
```

### Older fix commits

Fix commits made before phax 0.44.0 carry no `Finding-Run` trailer, and phax does not rewrite them. So they are found only by their recorded commit or by their patch id. In any other case, name the commit that carries the fix with `--commit <sha>`.

## Dismissing and deferring

```bash
phax finding dismiss gate-retry F3 --why "the helper is internal, no caller can reach it"
phax finding defer gate-retry F4 --to NEXT_STEPS.md --why "needs its own plan"
```

```text
✓ recorded F3 dismissed on phax/records/v1 (by Ada Lovelace)
✓ recorded F4 deferred → NEXT_STEPS.md on phax/records/v1
```

- Only an operator dismisses or defers, so `--by machine:<grant>` is refused with `only an operator dismisses a finding`. `--by operator` is the default from a terminal, and it is required without one.
- `--by operator` is a declaration that the caller makes, and phax does not check it. So a program without a terminal that passes it dismisses or defers as the committer that git config names. phax refuses it only inside its own phase sessions, where every fate command is refused.
- `--why` is required and must not be empty. `--to` names a file tracked at HEAD, and otherwise the call fails with ``` `<to>` is not a tracked file ```. phax reads the path from the current directory and records it relative to the repository root.
- Several ids in one call write one record each, in the order named.
- Both commands run on any run whose records exist, archived runs and `unrecorded` findings included.
- A dismissal is a decided verdict. It chooses `dismiss` and abandons `fix` and `defer`. It gives the finding's suggestion as the case for fixing, or the message for a compliance finding.

## Fate records

A fate is one record per finding on the `phax/records/v1` branch, at the key `<runId>/finding/<id>/<NN>/record.json`. `NN` is one more than the highest number that the branch holds for that finding. Each record is one commit, so a call that names several ids writes several commits. The record's format is `finding-fate-record-manifest`, with a fixed, a dismissed or a deferred entry. `phax records list` does not show it, because `phax finding list` is its reader.

Records must be on. A fate command refuses, before any commit or record, when:

- there is no `records` key in `phax.json`;
- the run's project cannot be read, as with a run of another project;
- a dedicated records clone is missing, in which case run `phax records sync`.

A fate command never pushes `phax/records/v1`, whatever `records.autoPush` says. A fate's record reaches the remote with `phax records sync` or with the run's next publish, so a comment on the pull request can name a fate that the remote does not hold yet. [On the pull request](#on-the-pull-request) describes what a fate command does push and post on the pull request.

If a record fails after a fix commit landed, the commit stays. The command exits 1, and it names the ids that were not recorded and the `--commit` retry. To record a failed dismissal or deferral, run the same command again. A call whose records failed pushes and posts nothing.

`phax finding post <run> <id>…` posts the comments of findings that are already settled. It writes no record, so it never records a fate twice:

```bash
phax finding post gate-retry F2 F3
```

```text
✓ pushed phax/gate-retry--phase-03 to origin
✓ commented F2 on https://github.com/acme/shop/pull/42
✓ commented F3 on https://github.com/acme/shop/pull/42
```

It refuses in these cases:

- an unknown id;
- a finding that is `open` or `unrecorded`;
- a run with no pull request in `publication.json`;
- a `fixed` finding when the pull request is closed;
- on a merged pull request, a `fixed` finding whose fix is not found on the base branch (see [Posting on a merged pull request](#posting-on-a-merged-pull-request)).

A refused call pushes and posts nothing, not even for the other findings named. To post the comments of the dismissed and deferred findings, name only those. The command ignores `publish.auto`, because it is an explicit request to post.

## On the pull request

### The description

When phax creates the run's pull request, the description gains a `## Review findings` section, right after `## Needs your review`. The section reads the findings as `phax finding list` reads them at that moment. It names every open and deferred finding, and counts the fixed and dismissed ones.

```text
## Review findings

Open (2)
- F2 concern — `src/app/retry.ts:77` — The backoff has no upper bound
- C1 deviation — phase-02 files — src/gate.ts was edited and not planned

Deferred (1)
- F4 concern — `src/gate.ts:12` — The gate reads the config twice → `NEXT_STEPS.md`

Fixed: 1 · Dismissed: 1
```

- ` · Unrecorded: n` ends the count line when n is above 0. A block with no finding is left out, and a run with no finding reads `No findings.`.
- When the records branch cannot be read, one line says so, and every finding shows as open. When the findings cannot be read at all, one line says why and points to `phax finding list <run>`. Reading the findings never fails a publish.
- When the description is too long for GitHub, phax cuts the unexplained deviations first. It then cuts the attention points, the deferred findings and the open findings, and the review notes last. A cut list keeps its header with the full total and its first entries, followed by `- …and <k> more open findings`. The count line is never cut.
- The description is written once. A pull request that already exists keeps its body, and later fates never rewrite it.

### Fate comments

When `publish.auto` is on and the run's `publication.json` names a pull request, `phax finding fix` pushes the run branch to `publish.remote`, plainly and never forced. Then `fix`, `dismiss` and `defer` post one comment for each finding that they settle:

```bash
phax finding fix gate-retry F2 -- tests/gate.test.ts
```

```text
✓ committed 3fa91c2 fix(review): F2 of gate-retry
  paths: tests/gate.test.ts (tests)
✓ recorded F2 fixed on phax/records/v1
✓ pushed phax/gate-retry--phase-03 to origin
✓ commented F2 on https://github.com/acme/shop/pull/42
```

The first line of each comment is `<id> <fate> — <location> — <message>`, and the second line depends on the fate:

```text
F2 fixed — `src/app/retry.ts:77` — The backoff has no upper bound
Fixed by 3fa91c2 on main (tests) · gate-retry-1 F2
```

```text
F3 dismissed — `docs/retry.md:9` — The page still names the old flag
Reason: the page names it on purpose
```

```text
F4 deferred — `src/gate.ts:12` — The gate reads the config twice
Taken over by `NEXT_STEPS.md`
```

A fixed comment names the commit that carries the fix, its branch, and the finding's run id and id (see [When the fix commit is rewritten](#when-the-fix-commit-is-rewritten)). An `@` mention in a message or a reason is rendered as code. A call that names several ids posts several comments.

### Which pull request

The pull request is the one that `publication.json` in the run's folder names, or its archive copy for an archived run. It is either the one that `phax publish-pr` opened, or the one that it found already open on the run branch and recorded. phax asks GitHub nothing to find it. You may open a pull request by hand with `gh pr create`. It gets fate comments once `phax publish-pr` has found and recorded it, but its description never gets the Review findings section. Apart from a fix on a merged or closed pull request, described below, a pull request is skipped only when `publication.json` does not name it.

A run stays `review_open` until it is archived, even after its pull request was merged on GitHub. So before a fixed finding reaches the pull request, `fix` and `phax finding post` ask GitHub for its state with `gh pr view <url> --json state`:

- When it is open, `fix` pushes and comments as above.
- When it is merged or closed, `fix` pushes nothing and posts nothing, because its commit is not in the base branch and the push would bring a deleted branch back. The commit and the fates stay, and the command exits 0 and says so, as shown below. `phax finding post` refuses a fixed finding on a closed pull request. On a merged one, it pushes nothing, and posts only when every named fix is found on the base branch. Otherwise it refuses, and names the `phax finding fix <run> <id> --commit <sha>` retry.
- When the state cannot be read, the call fails as a push or a comment fails (see below), and nothing is pushed or posted.

```text
✓ committed 3fa91c2 fix(review): F2 of gate-retry
  paths: tests/gate.test.ts (tests)
✓ recorded F2 fixed on phax/records/v1
○ the pull request is merged: nothing pushed or commented
```

`dismiss` and `defer` never ask, because their comments claim nothing about the code. So a merged or closed pull request still gets them.

### When nothing leaves the machine

- With `publish.auto` off, the fate commands push and post nothing, and they work offline.
- When there is no pull request yet, nothing is pushed or posted. The description carries the fates when the pull request is created.
- With `publish.pushBranch` false, `fix` neither pushes nor posts, because its commit could not be seen. `dismiss` and `defer` still comment.
- On a merged or closed pull request, `fix` neither pushes nor posts.
- `dismiss` and `defer` never push. On an archived run, `fix --commit` pushes nothing.

The `--json` answers of `fix`, `dismiss` and `defer` carry a `pullRequest` field. It is either `{ "kind": "not-posted", "reason": "publish-auto-off" | "no-pull-request" | "push-branch-off" | "pull-request-merged" | "pull-request-closed" }` or `{ "kind": "posted", "url", "pushed", "comments" }`. Only `fix` answers `pull-request-merged` or `pull-request-closed`.

The same answers carry `next`, which is the list of steps that the text prints as `help:` lines. It starts with the step for a rebase when `--commit` warned. Then it offers `phax finding list` while a code-review finding is still open. When none is open, it offers `phax publish-pr` instead, but only while the run is in review and has no pull request.

### When a push or a comment fails

This section also covers a pull request whose state cannot be read. The fates stay recorded, and a fix's commit stays. The command exits 1 with `✗ pull request not updated: …`. The message names the pull request, the first line of git's or gh's error and the ids that were not posted, and it ends with `Retry with: phax finding post <run> <ids>`. Run that command, which posts what is left without recording again. If the recorded commit lacks its trailers, phax still warns you, and `next` ends with the step for a rebase. When the remote branch has moved, git refuses the push. In that case, run `git pull --no-rebase <remote> <branch>` in the run's final worktree first, then retry.

Exit 1 now covers both a fate that was not recorded and a pull request that was not updated. Under `--json`, only the error tag tells them apart. Do not run the fate command again when the pull request failed, because it would record a second, identical fate.

`phax finding list` never calls GitHub, and findings never block completion, publication or merge.

## Exit codes

| Code | Meaning                                                                                                     |
| ---- | ----------------------------------------------------------------------------------------------------------- |
| 0    | The fates are recorded, and the pull request updated when that applies.                                     |
| 1    | A refusal, a git or file failure, a fate not recorded, or a pull request not updated.                       |
| 2    | A configuration that does not decode.                                                                       |
| 64   | A refused call: no `--why` or `--to`, an empty value, an undeclared option, or no `--by` without a terminal. |

## Where findings come from

phax reads a run's reviews of one kind from two places, which are the records and the run folder, in this order:

- First come the run's records on the `phax/records/v1` branch, oldest first. They hold every earlier review, so a re-review drops no finding.
- Then come the unrecorded reviews kept in the run folder, `code-review.unrecorded-<NN>.json` and `compliance-review.unrecorded-<NN>.json`, oldest first. When the record write of a review failed, the next review keeps that review's file under this name before it replaces it, so its findings stay listed.
- Last comes the review file in the run folder, as the newest review, when it differs from the newest record. That is the case when its record write failed, or when records were off.

With records off, phax reads only the run folder and keeps nothing. So the findings of a replaced review are no longer listed, and `phax finding list` says so on stderr. The records branch may also be unreadable, because of a missing records clone, a git failure, or a run of another project whose records cannot be located. phax then reads the run folder alone and says why on stderr, and the document says `"records": "unavailable"`. A review that is being persisted is never refused because of it.

An archived run is read from its archive folder, together with the records of its project when they can be read. When the archive folder is gone, only the records are listed, and a note on stderr says so. A run that the registry no longer knows cannot be listed.

`phax finding list` refuses a review document that it cannot read with exit 1, and names it. Such a document is a damaged file, or one stamped by a newer phax. When phax persists a new review, it continues the numbering after the readable reviews, with a warning.

A fate record that phax cannot read refuses the whole run in the same way. `phax finding list`, `fix`, `dismiss` and `defer` all exit 1, for every finding of the run. The refusal names the record's path on `phax/records/v1` and its records commit. When a later phax wrote the record, upgrade phax.
