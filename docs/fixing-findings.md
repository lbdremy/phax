# Fix a run's findings with phax do --fixes

This page is for an operator, or an orchestrating agent, whose run is in `review_open` and whose code review reported findings that they have decided to fix. `phax do --fixes` fixes those findings in a run of its own, which is gated like any other run. When the gate is green, phax moves the fixes onto the reviewed run's branch, records each finding `fixed`, and updates the run's pull request. The example run is `gate-retry`, whose final branch is `phax/gate-retry--phase-03` and whose pull request is #42. Its code review reported `F2`, a `bug` at `src/app/retry.ts:77`.

A few terms come back in every section of the page:

- The **reviewed run** is the run whose findings you name, here `gate-retry`.
- A **fix run** is the `phax do` run that `--fixes` starts. It is an ordinary do run, with its own worktree, gate, fix loop, reconciliation, handoff, records and reviews, as [phax do](phax-do.md) describes.
- The **final branch** is the branch of the reviewed run's final worktree, which its pull request carries.
- The **landing** is the step in which phax moves the final branch forward to the fix run's commits.

[Review findings](findings.md) explains finding ids and fates. To fix a finding by hand instead, use `phax finding fix`, which that page also describes. `--test-first`, which writes a failing regression test in a phase of its own before the fix, is not available yet.

## See what the fix run will do

Start with a dry run. It resolves everything that the fix run would use, and it creates no run folder, registry entry, branch or worktree:

```bash
phax do --fixes gate-retry F2 --by machine:orchestrator --dry-run
```

```text
Would run: acme.fix-gate-retry-f2 (phax do, 1 phase, fixes F2 of acme.gate-retry)
starts from: phax/gate-retry--phase-03 at 3e8a1b0
lands on: phax/gate-retry--phase-03 · pull request https://github.com/acme/shop/pull/42 · opens no pull request
lands when: the gate is green and the fix's code review reports no bug
records when landed: F2 fixed (bug, src/app/retry.ts:77)
publishes when landed: pushes phax/gate-retry--phase-03 and comments on https://github.com/acme/shop/pull/42 (pull-request from phax.json publish, which pushes for a fix run)
task: Fix F2 of gate-retry
commit: fix(review): F2 of gate-retry
gate standard: pnpm typecheck (every phase) · pnpm check:full (terminal) (the reviewed run's profile)
finish: none
  compliance review: off (phax.json review.compliance.enabled) · code review: on (phax.json review.code.enabled)
  publish: pull-request (phax.json publish)
files: create none · edit src/app/retry.ts · optional none (1 of 8 allowed, the default bound, as phax.json do.maxFiles is unset)
model: claude-sonnet-5-6 (routing catalog default) · effort: medium (routing catalog default)
security: secure (from phax.json security.profile)
provider priority: claude-code → codex-cli (from model-routing.json)
requester: machine:orchestrator

  • Start the fix run.
    phax do --fixes gate-retry F2 --by machine:orchestrator
```

The fix run is named after the reviewed run and the ids, here `fix-gate-retry-f2`. It starts from the final branch's current tip, not from the branch that is checked out. When it lands, it lands on that same branch and updates the reviewed run's pull request, and it never opens a pull request of its own. Because a fix run only pushes, the publication level `pull-request` means `push` for it, and the `publishes when landed:` line says so.

The fix run takes its defaults from the reviewed run. Its gate profile is the one that the reviewed run recorded, its planned files are the files that the findings name, and its title and commit subject name the findings. The agent's prompt carries each finding as the review recorded it, with its location, severity, message, escape, criterion and suggestion. `--files`, `--gate`, `--model`, `--effort`, `--name` and `--finish` keep their meaning from [phax do](phax-do.md), and `--task <file|->` adds intent, files or commit text to what the findings give.

## Run the fix

Run the same call without `--dry-run`:

```bash
phax do --fixes gate-retry F2 --by machine:orchestrator
```

```text
Run: acme.fix-gate-retry-f2
fixes F2 of acme.gate-retry · lands on phax/gate-retry--phase-03 · updates https://github.com/acme/shop/pull/42 · opens no pull request
[phax] Code review: 0 findings
✓ landed 1 commit on phax/gate-retry--phase-03 (fast-forward)
✓ recorded F2 fixed by 7c1e0a9 on phax/records/v1
✓ pushed phax/gate-retry--phase-03 to origin
✓ commented F2 on https://github.com/acme/shop/pull/42
```

The line after `Run:` comes before the agent starts, so that the caller knows where the fix will go. The fix run then works through its one phase and its gate. Once the gate is green, its reviews run as phax.json or the finish sets them. When its code review reports no `bug`, phax lands the fix right away, without a separate command. A `concern` or an `info` in that review does not stop the landing, and when no code review runs, the fix lands right after the gate.

The landing has four steps, and phax does them in this order:

1. It fast-forwards the final branch to the fix run's commits. The reviewed run's final worktree moves with the branch, and every uncommitted change and untracked file in it stays where it was.
2. It records each named finding `fixed` on `phax/records/v1`, by the commit that landed.
3. It pushes the final branch to the remote, plainly and never forced.
4. It posts one comment for each finding on the pull request.

The fix commit carries the same trailers as any do run's commit, but its `Short-Name` is the reviewed run's. It also carries the finding's fate key, which is the `Finding-Run` line that names the reviewed run's id and one `Finding` line for each finding:

```text
Run-Id: fix-gate-retry-f2-1767000000000
Short-Name: gate-retry
Phase-Id: phase-01
Run-Kind: do
Finding-Run: gate-retry-1
Finding: F2
```

So phax can still find the fix after a rewrite, as [When the fix commit is rewritten](findings.md#when-the-fix-commit-is-rewritten) explains. The release notes list the fix under the reviewed run, never as a task of its own.

### The comment

The comment on the pull request starts with the two lines of every [fate comment](findings.md#fate-comments), and a fix made by a fix run adds two more:

```text
F2 fixed — `src/app/retry.ts:77` — The backoff has no upper bound
Fixed by 7c1e0a9 on phax/gate-retry--phase-03 (code) · gate-retry-1 F2
No test failed first: fixed in one phase by fix-gate-retry-f2
Its own review left no finding open
```

The fourth line says what the fix run's own code review left open. When that review left open findings, the line reads ``Its own review left 1 finding open: see `phax finding list fix-gate-retry-f2` ``, and when no code review ran on the fix, it reads `No code review ran on the fix`. phax counts the open findings when it posts the comment, so a comment posted later with `phax finding post` gives the count at that time.

### When a push or a comment fails

The landing and the fates stay when a push or a comment fails after them. The command exits 1, and the last lines name what was not posted and how to post it:

```text
✓ landed 1 commit on phax/gate-retry--phase-03 (fast-forward)
✓ recorded F2 fixed by 7c1e0a9 on phax/records/v1
✗ pull request not updated: https://github.com/acme/shop/pull/42: could not push phax/gate-retry--phase-03 to origin (! [rejected]        phax/gate-retry--phase-03 -> phax/gate-retry--phase-03 (non-fast-forward)); the fates of F2 are recorded; if origin has moved on, run `git pull --no-rebase origin phax/gate-retry--phase-03` in ~/.phax/worktrees/acme.gate-retry/phase-03 to bring its commits in without rewriting the fix
help: phax finding post gate-retry F2
      Post what is missing on the pull request, once the cause is fixed.
```

Once the cause is fixed, run `phax finding post gate-retry F2`, which pushes and posts without recording again. phax posts each comment at most once. So if phax stops between a comment reaching GitHub and its record, that finding is left to your own `phax finding post`.

When the reviewed run has no pull request, `phax finding post` has nothing to post on. So when the push of such a run fails, phax names the `git push` to run from the reviewed run's final worktree instead.

## When phax refuses the call

phax refuses a call before any run folder, registry entry, branch or worktree exists.

- It exits 64 when it cannot read the call. That is the case for `--fixes` without an id, `--fixes` with an intent operand, and an id that is not spelled `F<n>` or `C<n>`.
- It exits 11 when the run or a finding cannot be fixed. The run must be in `review_open`, or be a completed fix run. Every id must be a code-review finding of that run, so a `C<n>` compliance finding is refused and is fixed with `phax finding fix` instead. A finding at an acceptance test file of the reviewed run's plan is refused too, because such a finding goes back to the spec, not to a fix run.

The project must also keep records, because the landing writes a [fate record](findings.md#fate-records) for each finding. When phax.json has no `records` key, or when the dedicated records clone is missing, the call exits 11 too:

```text
phax do refused: records are off for this project
  a fate is a record on `phax/records/v1`
help: add a `records` key to `phax.json` to set fates
```

phax reads the pull request's state from GitHub before it starts. When the pull request is merged or closed, the call exits 11, because a merged branch cannot take more commits:

```text
phax do refused: the pull request https://github.com/acme/shop/pull/42 of acme.gate-retry is merged: a fix run lands only on a run whose pull request is open
```

When the state cannot be read, phax warns with `could not read the state of pull request …; going on` and starts the run, and it reads the state again at the landing.

## When the landing cannot happen

A landing that cannot happen leaves the final branch, the remote, the pull request and the findings as they were. The fix run keeps its commits on its own branch and stays in `review_open`, and the command exits 13. phax then says why, and lists the next steps. Every case below goes on with `phax resume <fix run> --yes`, which lands the fix again without running the agent or the reviews again. You can also give the fix up with `phax archive <fix run>`, and its findings then stay open.

### The final branch moved

Another fix, a `phax finding fix` or a commit of your own may have moved the final branch since the fix run started. phax then rebases the fix run's branch onto the new tip, in the fix run's own worktree. A rebased tree has not passed the gate yet, so phax runs the gate profile's every-phase and terminal steps on it before it lands. Here `fix-gate-retry-f5` paused on a rate limit while `fix-gate-retry-f2` landed. Its resume finishes the phase, then rebases, gates and lands, and its output ends with these lines:

```bash
phax resume fix-gate-retry-f5 --yes
```

```text
✓ landed 1 commit on phax/gate-retry--phase-03 (fast-forward)
✓ recorded F5 fixed by 2a7f4c8 on phax/records/v1
✓ pushed phax/gate-retry--phase-03 to origin
✓ commented F5 on https://github.com/acme/shop/pull/42
```

The fate names the commit that landed, which is the rebased one. The phase record still names the commit from before the rebase, and `phax records explain` finds the record through the `Run-Id` trailer. The second gate's log is in the fix run's folder, under `landing/`.

When that gate is red, the landing stops with `✗ landing stopped: the gate is red on <tip>; its log is <path>`. Correct the fix in the fix run's worktree and commit the correction, because phax lands commits only. Then `phax resume <fix run> --yes` gates the corrected tree and lands it. If the worktree still holds a change that no commit holds, the landing stops before the gate and names its path:

```text
✗ landing stopped: the fix run's worktree holds changes that no commit holds: src/app/retry.ts
```

### The rebase conflicts

When the rebase conflicts, phax aborts it and lands nothing:

```text
✗ landing stopped: rebasing onto 9d0c3e7 conflicts in src/app/retry.ts
  nothing landed; the fix stays on phax/fix-gate-retry-f5--phase-01

  • Rebase the fix onto 9d0c3e7 in the fix run's worktree, resolving the conflicts.
  • Land the fix again, once the cause is gone.
    phax resume fix-gate-retry-f5 --yes
  • Give the fix up; its findings stay open. A person must agree first.
    phax archive fix-gate-retry-f5
```

Open a shell in the fix run's worktree with `phax shell fix-gate-retry-f5`. Then run `git rebase 9d0c3e7` there, resolve the conflicts, and finish with `git rebase --continue`. Back in the repository, land the fix:

```bash
phax resume fix-gate-retry-f5 --yes
```

The tree you resolved has not passed the gate, so phax gates it before it lands.

### The fix's own review reports a bug

When the fix run's own code review reports a finding of severity `bug`, phax holds the landing. It also holds the landing when that review fails, is refused or answers nothing, and the line then reads `✗ landing held: the fix's code review failed or wrote no answer, so nothing cleared the fix`.

```text
[phax] Code review: 1 finding (1 bug)
✗ landing held: the fix's code review reports F1 bug — `src/app/retry.ts:77` — The cap now overflows on the tenth retry.

  • Land the fix all the same, once a person has read its review. A person must agree first.
    phax resume fix-gate-retry-f2 --yes
  • Give the fix up; its findings stay open. A person must agree first.
    phax archive fix-gate-retry-f2
```

Read the review with `phax finding list fix-gate-retry-f2`. When a person decides that the fix can land as it is, `phax resume fix-gate-retry-f2 --yes` lands it without running the review again. Otherwise, archive the fix run and start another one.

### The pull request was merged or closed meanwhile

phax reads the pull request's state again just before it lands. When the pull request was merged or closed in the meantime, phax lands nothing, because a push would bring back a branch that is already merged or closed:

```text
✗ landing stopped: pull request https://github.com/acme/shop/pull/42 is merged
  nothing landed; the fix stays on phax/fix-gate-retry-f2--phase-01

  • Give the fix up; its findings stay open. A person must agree first.
    phax archive fix-gate-retry-f2
```

A resume would stop again, so the only step is to give the fix up.

### An uncommitted change is in the way

The fast-forward does not overwrite your work. A path blocks it when it has an uncommitted change, staged or not, or is an untracked file that git does not ignore, and the fix changes that path. In that case, phax moves nothing:

```text
✗ landing stopped: an uncommitted change in gate-retry's final worktree would be overwritten: src/app/retry.ts
  nothing landed; the fix stays on phax/fix-gate-retry-f2--phase-01

  • Land the fix again, once the cause is gone.
    phax resume fix-gate-retry-f2 --yes
  • Give the fix up; its findings stay open. A person must agree first.
    phax archive fix-gate-retry-f2
```

Commit or move the change, then run `phax resume fix-gate-retry-f2 --yes`. An ignored file at a path that the fix adds is overwritten, as git overwrites ignored files.

### The final worktree is on another branch

phax moves the final branch in the reviewed run's final worktree, so that worktree must have the final branch checked out. It does not while you rebase there, or when you checked out another branch or a commit. In that case, phax moves nothing:

```text
✗ landing stopped: gate-retry's final worktree is on no branch, not on phax/gate-retry--phase-03
  nothing landed; the fix stays on phax/fix-gate-retry-f2--phase-01

  • Check out phax/gate-retry--phase-03 again in the reviewed run's final worktree, once any rebase there is over.
  • Land the fix again, once the cause is gone.
    phax resume fix-gate-retry-f2 --yes
  • Give the fix up; its findings stay open. A person must agree first.
    phax archive fix-gate-retry-f2
```

## One landing at a time

Two fix runs of the same reviewed run never land at the same time. A landing takes the reviewed run's lock from the pull request check until it has commented, and a second landing waits for that lock. It checks again every 5 seconds, and it prints once:

```text
[phax] waiting for the landing on acme.gate-retry: its lock is held by pid 48213
```

The wait can last as long as the first landing's second gate. While the lock is held, `phax archive gate-retry` is refused.

## Publish nothing with `--finish light`

A finish that sets `publish` to `none` lands and records the fix, and nothing leaves the machine. With the `light` finish of [Finishes](finishes.md), the dry run says so:

```text
publishes when landed: pushes and comments nothing (none from the finish)
```

The run then lands and records, and it neither pushes nor comments. Its first line says that it updates no pull request:

```text
fixes F2 of acme.gate-retry · lands on phax/gate-retry--phase-03 · updates no pull request (publishes nothing) · opens no pull request
[phax] finish: light — publishing nothing
[phax] Code review: 0 findings
✓ landed 1 commit on phax/gate-retry--phase-03 (fast-forward)
✓ recorded F2 fixed by 926b4b5 on phax/records/v1
```

The finish that applies is the fix run's own, not the reviewed run's. When the reviewed run has no pull request, the fix run still pushes under `push` or `pull-request`, but it has nothing to comment on, and the dry run says `pushes phax/gate-retry--phase-03, with no pull request to comment on`.

## After the landing

A fix run that has landed is `completed`, and `phax ls` shows it so. `phax finding list gate-retry` shows F2 `fixed` by the landed commit, on the final branch. Each open code-review finding there now offers `phax do --fixes` first, and `phax finding fix` for a fix made by hand.

The fix run's own reviews can report findings too. `phax finding list fix-gate-retry-f2` lists them under the fix run's name, and each open code-review finding offers `phax do --fixes fix-gate-retry-f2 <id> --by <who>`. That call fixes a finding of the fix run, but it lands on the reviewed run's final branch and pull request, because the fix run has neither of its own. `phax finding fix` is not offered there, because it takes only a run in review.

### Archive together

The fix runs leave with the reviewed run. A fix run's worktree and branches stay until then. `phax archive gate-retry` archives every completed fix run of `gate-retry` with it:

```text
✓ archived acme.gate-retry with its fix runs acme.fix-gate-retry-f2
  • See what deleting the run would free.
    phax prune gate-retry --dry-run
```

`phax prune gate-retry --yes` then deletes the archived fix runs together with the run.

phax refuses to archive the reviewed run while one of its fix runs is neither `completed` nor archived, and `--force` does not lift that refusal:

```text
archive refused: fix run `acme.fix-gate-retry-f5` targets `acme.gate-retry` and has not landed
help: phax archive fix-gate-retry-f5
      Give the fix run up first, unless it can still land; its findings stay open. A person must agree first.
```

Land that fix run first, or give it up with `phax archive fix-gate-retry-f5`, then archive `gate-retry`. A fix run that has not reached review needs `phax archive fix-gate-retry-f5 --force`, as any unfinished run does.

## Exit codes

| Code | Meaning                                                                                                   |
| ---- | --------------------------------------------------------------------------------------------------------- |
| 0    | The fix landed and was recorded, and the pull request was updated when the finish allows it.              |
| 1    | The fix landed and was recorded, but a push or a comment failed. The last lines name the retry.           |
| 11   | The run or a finding cannot be fixed, records are off, or the pull request is merged or closed. Nothing was created. |
| 13   | The landing was held or stopped. Nothing landed, and `phax resume <fix run> --yes` lands it again.        |
| 64   | phax cannot read the call: `--fixes` without an id, with an intent, or with an id that is not an id.      |

A pause or a stop before the landing, such as a rate limit or a gate that stays red, answers and exits as any `phax do` does. It leaves the final branch, the remote, the pull request and the findings as they were.
