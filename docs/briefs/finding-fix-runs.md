Write the phax spec `finding-fix-runs`: a review finding is fixed by a small phax run instead of by hand. The run
first writes a regression test that fails because of the finding, then writes the fix that makes the test pass, and
puts both commits on the pull request of the reviewed run. When its gate is green, phax records the finding as fixed
and comments on the pull request.

Since 2026-12-29 this brief also holds what `phax do` needs around that change, after ten runs of it in one day on
another project. It is more than one spec: see [How to split it](#how-to-split-it). A session that drafts one of the
specs is told which one, and leaves the rest of this brief to the others.

## Why

The operator, 2026-12-28, after the review of a run whose twelve findings were all fixed in one commit.

- **One commit for twelve findings is confusing.** Every finding pointed to the same commit, so neither the pull
  request nor the records said which change answered which finding.
- **Nothing shows that a fix has a test that failed before it.** A test written after the fix, by the agent that wrote
  the fix, may pass with or without it. phax already solves this for a plan with acceptance phases, but a fix made
  after the review gets none of that.
- **The fix escapes the guarantees of a run.** It is made by hand in the final worktree. No phase records it, no
  reconciliation compares it with what was planned, and the gate runs only if somebody thinks of it.
- **The recording is easy to get wrong by hand.** On that review, the fix was committed with git and recorded
  with `phax finding fix --commit`, so the commit had no `Finding-Run` and `Finding` trailers. A rebase then changed
  its diff while resolving a conflict. phax could no longer find the commit by key or by patch id, and it had to be
  recorded a second time, which left twenty-four comments on the pull request for twelve findings.

## What phax has today, to read first

- `phax do` (`docs/phax-do.md`): one task as a one-phase run, given as a versioned do-task document or in one line.
  It creates its own run branch from the checked-out branch, and it is limited by `do.maxFiles`.
- Acceptance phases (`docs/acceptance-phases.md`): the first phase writes tests marked as expected failures, and its
  passing phase may only remove the marks. An `acceptance` provider judges both, because phax knows no test
  framework. `phax do` cannot declare such a pair.
- `phax finding fix` (`docs/findings.md`): it commits named paths in the final worktree of a run in `review_open`,
  with the trailers, records the fate, pushes the branch and comments on the pull request. `--commit` records a commit
  that exists, whether or not it has the trailers.
- What a finding says (`src/schemas/codeReview.ts`): file, line, message, severity, lens, criterion, suggestion and
  `escape`, which is the reason the tests missed it. The `phax-review` skill already asks a `wrong-oracle`, `omission`
  or `unexplored-input` finding to name the test line that the plan should have carried.
- The `phax-decide-review` skill: `R4` says that a fix never edits an acceptance test, and `R5` groups findings by
  cause. No command loads this skill today.
- `docs/briefs/run-start-and-base.md`, postponed: a run that starts from another branch than the checked-out one.
  This brief needs a narrow case of it, which is the branch of a run in review.
- `docs/briefs/do-attempts.md`: it also puts a test before the code in `phax do`. The two specs should share one way
  to declare it.

## The direction (the operator's, 2026-12-28)

1. **The fix run writes the regression test, not the review.** The review stays a judge that changes no code. If it
   wrote the tests, a finding that the operator dismisses would leave its test in the pull request. The finding
   gives the fix run its starting point, through its message, its escape and the test line that it names.
2. **Two phases at most, the test first.** The first phase writes the regression test, marked as an expected failure.
   The second writes the fix, and it may only remove the mark. The existing acceptance pair does this, so there is no
   second mechanism.
3. **The caller names the findings.** The run knows which run and which findings it answers. phax gives the agent what
   the review said of them, so the caller does not copy it.
4. **phax records the fate, not the agent.** When the gate is green, phax puts the trailers on the commits, records
   the findings as fixed and posts the comments. The agent runs no `phax finding` command.
5. **It lands on the reviewed pull request, before the merge.** The fix run starts from the reviewed run's final
   branch, and its commits end there.
6. **One run per cause.** Findings that share a cause share a run, and other findings each get their own.
7. **No test only when the caller says so, with a reason.** Some findings have nothing to test, such as a wrong
   sentence in the docs. The reason is recorded and shown with the fix.

For example (the spelling is the spec's to settle), with the finding `F2` of the run `gate-retry`:

```text
phax do --fixes gate-retry F2 --by machine:orchestrator

test(gate): keep the exit code of a retried step    phase-01, the test fails as expected
fix(gate): keep the exit code of a retried step     phase-02, the mark is removed and the gate is green
✓ recorded F2 fixed
✓ commented F2 on the pull request
```

## What ten runs of `phax do` showed (2026-12-29)

An agent, on the operator's word, fixed the seven code-review findings of a run in review with one `phax do` per fix.
The seven findings took ten runs: one fix needed a second part, which was done twice, and another needed a follow-up.
All ten ended in `review_open` with a green gate. Nine commits were kept.

**What worked, and must stay:**

- **The task document is enough.** A title, an intent, the files and the commit message describe a small task, and
  `--dry-run` checked all seven documents before anything was spent.
- **The review earns its place.** One fix passed the gate and made the problem worse, because its expected output
  depended on more of the machine than before. The run's own review said so, and the fix was thrown away. The reviews
  were also wrong once, so their claims were tested before anything was changed.
- **The handoff reports what the caller got wrong.** One agent tested a statement of its own task, found it false,
  and said so in `mustKnow`.

**What did not:**

- **A fix cannot land on a pull request that exists.** Each run starts from the checked-out branch and targets the
  default one. The caller made a worktree at the tip of the reviewed branch, cherry-picked each commit into the
  reviewed run's final worktree, and moved the other worktree forward before the next run. `phax do` is refused inside
  a phase's worktree, so it could not start there.
- **The caller cannot say "do not publish".** With `publish.auto` on, the first run opened a pull request that held
  the reviewed run's ten commits and one more, and it had to be closed. A `phax.local.json` in the worktree where
  `phax do` was called was ignored without a word, because `phax do` reads the main checkout's configuration
  (`loadConfigFromMainCheckout`). The dry run did not say that the run would push and open a pull request.
- **The caller copied the findings by hand.** Each task retold the message, the file and the suggestion that phax
  already holds in `code-review.json`.
- **The commit's text was fixed before the work.** The agent that proved its task wrong could not correct the commit
  body, which repeated the false statement. The caller amended the commit.
- **A review finding on the fix needed a new task.** The agent that wrote the fix had the context, but the caller could
  only describe the whole problem again to a new one.
- **The order was a shell script.** Some fixes could run side by side, and some needed the commit of another first.
- **Runs side by side slowed each other's gate.** Two runs that were alone on the machine spent about 7 minutes each in
  the gate. When three runs that rebuilt code ran at once, each gate took 37 to 39 minutes. Three runs that changed only
  text took 2 to 8 minutes each, side by side.
- **An agent could not reproduce the defect.** Two tasks were about what an environment variable changes, and the
  agent was not allowed to run the command with the variable set. The caller checked it by hand after the run.

## The requests (2026-12-29)

The operator asked for all six in this brief. The spellings are indicative, and each spec settles its own.

1. **A task lands on a run in review or on its pull request.** `phax do --onto <run>` starts from the tip of that
   run's final branch. When the gate is green, it adds the commit there and pushes it as `phax finding fix` does. It
   opens no pull request. A run that fails, or that the caller abandons, leaves the pull request as it was. This is
   direction 5 above, for any task and not only for a finding.
2. **A task is made from a finding.** `phax do --fixes <run> F2` fills the task from the finding, and records the fate
   when the gate is green. This is the brief's first subject. Together with the first request, it makes one command
   per finding, which is the case to serve first.
3. **The caller says whether the run publishes.** `--no-publish`, or its opposite, overrides `publish.auto` for one
   run and is recorded with it. The dry run and the run's first lines say what will be pushed and which pull request
   will be opened or updated. When a `phax.local.json` lies in the current worktree and is not the one that phax read,
   phax says so.
4. **A follow-up in the same session.** The caller sends a finding of the run's own review, or a sentence, back to the
   agent that did the task. The same gate and the same reconciliation hold for the new turn, and the caller chooses
   between one amended commit and a second one.
5. **Several tasks with an order.** One document lists tasks and which ones wait for which. Tasks with no link between
   them run side by side, and a task starts from the commits of those that it waits for. One failed task stops only
   the tasks that wait for it.
6. **The agent completes the commit's text.** The caller's text is a draft, and the agent corrects what its work
   proved wrong. The handoff or the review shows the difference.

Two observations carry no request yet, and a spec may take them up: how many gates run at once, and how a task that
needs a command outside `security.agentCommands`, such as one with an environment variable set, asks for it before the
run and not in the middle of it.

## What other briefs already cover

- `docs/briefs/run-start-and-base.md`, postponed, holds the general `--from` and `--base`. Request 1 is its narrow case
  with one more thing, the landing. The spec says whether it builds that case alone or takes the postponed brief up.
- `docs/briefs/phase-commit-body.md` is request 6 for every phase, a do run's included. The request adds one case to
  it: a caller's text that the work proved false.
- `docs/briefs/phase-graph.md` runs phases side by side in one run. The spec of request 5 says whether a list of tasks
  is a small plan with a graph, or several runs that phax puts in order.
- `docs/briefs/machine-slots.md` answers the gates that slow each other. The times above are new evidence for it, and
  request 5 makes it more pressing.
- `docs/briefs/archive/next-steps-as-data.md` gives the next command as data. A finding's next step could be the command of
  request 2.

## How to split it

A proposal, for the operator to confirm. Each line is one spec, and the order is the one in which they help.

1. **`do-lands-on-a-run`**: requests 1 and 3. Everything below needs a task to land where it belongs, and to publish
   only what the caller expects. It is useful alone.
2. **`finding-fix-runs`**: request 2, with the directions and the questions of this brief. It uses the first spec for
   the landing. Its acceptance pair may be a second plan, so that a finding with nothing to test is served first.
3. **`phase-commit-body`**: request 6, in the brief that exists.
4. **`do-follow-up`**: request 4.
5. **`do-task-list`**: request 5, after `machine-slots`, or it makes every gate slower.

## Questions for the spec's §9

These are the questions of `finding-fix-runs`. The other specs bring their own, and the first ones known are listed
after them.


- **The surface.** An option of `phax do`, a field of the do-task document, a form of `phax finding fix` that runs an
  agent, or a command of its own.
- **Whether every `phax do` can declare a test phase**, or only a run that fixes findings. `do-attempts` needs the
  general form.
- **How the commits reach the pull request.** The run may work directly on the reviewed run's branch, or on a branch
  of its own that phax brings in by fast-forward once the gate is green. Say what a failed or abandoned fix run leaves
  on the pull request, since a test still marked as an expected failure should not stay there alone.
- **What the reviewed run becomes meanwhile.** It is in `review_open` and holds the final worktree. Say what happens
  to uncommitted changes in it, and whether the operator can still run `phax finding fix`, `phax publish-pr` or an
  archive during a fix run.
- **Several fix runs on one pull request.** They share a branch, so say whether phax runs them one at a time, refuses
  the second, or lets the caller put them in order.
- **Who names the files.** `phax do` asks the caller for the planned files. A finding names one file and line, which
  may be neither the test's file nor the cause's.
- **A test that fails for the wrong reason.** The provider sees that a marked test fails, not why. Say what the
  first phase must show, for example the failure's message in its handoff, next to what the finding describes.
- **A finding that turns out to be wrong.** When no test can be made to fail, the finding may be false. Say how the
  run ends and what it reports, because only the operator can dismiss a finding.
- **A finding about an acceptance test.** `R4` sends it back to the spec. Say whether phax refuses the fix run.
- **Without an acceptance provider.** Say whether the run is refused, or runs in one phase and records that no test
  was proved to fail first.
- **Which commit is the fix.** The record names one commit today, and the pair makes two. Say which one the fate
  names, and whether both carry the `Finding` trailer, because two commits with the same key are `ambiguous` after a
  rebase.
- **Compliance findings.** Say whether a `C<n>` finding can be named as an `F<n>` can.
- **What the release notes show.** A fix run should fold into the reviewed run, not appear as a task of its own.
- **`--commit` without trailers.** Say whether `phax finding fix --commit` warns that a commit without the trailers
  can be lost by a rebase, and whether recording the same finding again should post a second comment.

For the other specs:

- **What `--onto` accepts.** A run in review, a pull request's number, or any branch. A pull request that phax did not
  open has no final worktree and no records.
- **A tip that moved.** The run started from a commit, and the branch has gained another one when the gate turns
  green. Say whether phax rebases and runs the gate again, or stops and hands the commit to the caller. The gate
  proved the first tree, not the second.
- **What the reviews of a task compare.** The task's own change, and not the whole pull request.
- **How long a session can take a follow-up.** Until the run is archived, until its commit lands, or for a set time;
  and what happens when the provider no longer has the session.
- **The name of a retried task.** The caller here gave a new name to the second attempt at one fix. Say whether the
  records tie the two together, and what the first run becomes.

## Out of scope

- A review that writes tests or changes code.
- Choosing which findings to fix. The operator, or the agent acting for them, decides before the run.
- Fixing every finding of a review with one call.
- A new review of the whole pull request after the fixes. Each fix run has its own review, as every run does.
- Several attempts at one fix (`docs/briefs/do-attempts.md`).
- The general `--from` and `--base` options (`docs/briefs/run-start-and-base.md`), unless the first spec takes them up.
- A lighter gate for changes to text alone. A project already has that with a gate profile of its own
  (`docs/gate-profiles.md`).
