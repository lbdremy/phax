Write the phax spec `finding-fix-runs`: a review finding is fixed by a small phax run instead of by hand. The run
first writes a regression test that fails because of the finding, then writes the fix that makes the test pass, and
puts both commits on the pull request of the reviewed run. When its gate is green, phax records the finding as fixed
and comments on the pull request.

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

## Questions for the spec's §9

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

## Out of scope

- A review that writes tests or changes code.
- Choosing which findings to fix. The operator, or the agent acting for them, decides before the run.
- Fixing every finding of a review with one call.
- A new review after the fixes.
- Several attempts at one fix (`docs/briefs/do-attempts.md`).
- The general `--from` and `--base` options (`docs/briefs/run-start-and-base.md`).
