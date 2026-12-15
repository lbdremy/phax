# Acceptance phases

An acceptance phase writes the tests that a later phase has to pass. phax judges the two phases apart, through a provider that you configure. When the acceptance phase finishes, the provider checks that the tests are marked as expected failures. When its passing phase finishes, the provider checks that the only change to those tests is the removal of the marks. phax does not rewrite a test that the code cannot pass unchanged. Instead, the run pauses and the disagreement goes back to the spec. This page is for the repository owner who configures an `acceptance` provider, and for the planner who writes an acceptance-first plan.

phax itself knows no test framework, no marker and no convention for test files, because the provider knows them. How to configure a provider, which request it reads and which answer it prints are on [Acceptance provider](acceptance-provider.md).

## Write an acceptance-first plan

Declare an acceptance phase only when a provider is configured. In `plan.md`, phase-03 of a `publish` plan carries two header lines after the model, effort and Assignment reason lines:

```markdown
## phase-03 — Acceptance tests for publish {#phase-03-publish-tests}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium
**Acceptance phase:** passed by phase-04
**Acceptance test files:** `tests/e2e/publish.test.ts`
```

`**Acceptance phase:** yes` means that the next phase in plan order passes the tests, and `passed by phase-04` names the passing phase. The plan must also follow these rules, and `phax plans lint` checks all of them:

- The acceptance test files are a subset of the phase's planned files. The phase may therefore also plan a file that is not an acceptance test file, such as a stub in `src/publish/index.ts`.
- No phase between the two plans an acceptance test file.
- An interactive phase may sit between the two, and it takes no role.
- One phase passes one acceptance phase.
- Each acceptance test file is listed once. A repeated path is an error on the `acceptance` check of `phax plans lint`, and `phax run` and `phax resume` refuse the plan with exit 11.

A test that an acceptance phase writes carries the loop `acceptance` on its line in the phase's `### Test strategy`, along with a criterion of the source spec:

```markdown
- publishing refuses a red gate — medium · example · the refusal naming the gate · acceptance · AC-1
```

phase-03 adds its tests with the framework's marker for an expected failure, so the test command stays green:

```ts
test.fails("publishing refuses a red gate", () => {
  expect(publish(redRun)).toEqual({ refused: "gate" });
});
```

Each phase's prompt tells the agent its role, in a fixed wording that names no framework. The acceptance phase marks every test that it adds or modifies, and it may delete tests. The passing phase may only remove the markers, and it makes the code satisfy the tests as they are written.

phase-04 removes `.fails` and writes the refusal. Its gate sends `passed`, with phase-03's commit as `acceptanceCommit`. If phase-04 had changed the expected value in a test, the provider's finding would have driven the fix loop. The passing phase may leave an acceptance test file untouched, for example when phase-03 only deleted tests. For that reason, reconciliation counts the acceptance test files as optional edits of the passing phase.

## When an acceptance test cannot pass

When the code cannot satisfy an acceptance test unchanged, that is a question for the spec, not a bug to work around. The fix loop runs out on the failing acceptance step. The run then pauses at the passing phase with exit 4, and it can be resumed at that phase. The agent has been told to say so in its handoff. Send the disagreement back to the spec.

A committed acceptance phase is not reset. `phax reset-phase` refuses an acceptance phase while its passing phase is in any state other than `pending`, and the state machine never resets a committed phase. When the acceptance test itself is wrong, correct it in the stopped phase and close the step with `phax resume <run> --yes --skip-acceptance`. That resume runs the phase's configured gate with the usual fix loop. It runs no acceptance step, and it records the step as `skipped`. If you want to review the acceptance tests before they are passed instead, see [Reviewing acceptance tests before they are passed](#reviewing-acceptance-tests-before-they-are-passed).

For example, phase-04 of the `publish` run exhausts its fix loop on the acceptance step, and the run pauses with exit 4. The person decides that the acceptance test is wrong. They edit it in the stopped phase's worktree and resume:

```bash
phax enter-phase publish phase-04
phax resume publish --yes --skip-acceptance
```

phase-04's configured steps run, and they must pass. Its acceptance step is recorded in `gate-attribution.json` as

```json
{ "command": "node scripts/acceptance-verdicts.mjs", "surface": "acceptance", "result": "skipped" }
```

`acceptance` is then not among phase-04's verified surfaces, nor among the run's, so the PR body does not claim an acceptance test that was not passed. The handoff's `## Acceptance pairs` table shows `skipped` in that side's cell.

- `--skip-acceptance` applies only to the phase that the resume restarts at, and only in this invocation. It never reaches a later phase, and it is not persisted.
- At a phase that is neither an acceptance phase nor a passing phase, the resume is refused with exit 1 and nothing changes. That holds with or without `--yes`.
- Skipping is the operator's choice. No agent prompt names the flag.

An acceptance phase that produced no changes is skipped and notes no commit, so its passing phase has nothing to pass. phax refuses that passing phase with exit 11 before the agent runs, and the run fails. The message names a different recovery, which is to archive the run and run a corrected plan. `--skip-acceptance` does not apply, because there is no commit to judge.

## Reviewing acceptance tests before they are passed

A person can read the acceptance tests before the code is written against them. Two things stop the run between the acceptance phase and its passing phase. One is `phax run --hold acceptance`, which holds the plan's acceptance phases after they commit. The other is a phase between the two that the plan declares `**Mode:** interactive`. [Interactive phases](interactive-phases.md) describes the stop itself, and this section covers what changes inside a pair.

- **The `authored` re-run.** At a stop, the person's corrections may change an acceptance test file of the pair that the stop sits in. When they do, `phax resume` runs the acceptance provider's `authored` verdict again, as the last step of the closing gate and after every configured step has passed. The request is the usual `acceptance-request`. In it, `phase` names the stopped phase, `acceptancePhase` names the acceptance phase, and `files` lists the pair's acceptance test files. A finding goes to the person like any red gate, with exit 4. phax refuses corrections that touch the acceptance test files of two pairs, because one gate attempt carries one request. It also refuses a gate step that writes an acceptance test file that the corrections did not change.
- **`acceptanceCommit`.** The passing phase judges the latest commit of the pair that passed `authored`. That commit is the review commit of the last stop in the pair whose close ran the step, or the acceptance phase's own commit when no close ran it. The request's `acceptanceCommit` names it.
- **A held passing phase.** When you hold the passing phase, it stops after it has passed its own `passed` verdict. Its close runs the configured steps only, with no acceptance step. For each acceptance test file that its corrections changed, it warns that its acceptance step ran before the stop and that the acceptance provider does not see the change. It also records those files in the close's trace. It refuses nothing.
- **Reset.** A stop's close may have run the `authored` step. Once the pair's passing phase has started, `phax reset-phase` refuses that stop's phase, as it refuses the acceptance phase itself, because the passing phase judges that commit.
- **`--skip-acceptance`.** On a run awaiting review at a stop in a pair, `phax resume --skip-acceptance` exits 1, because a close's `authored` step is never skipped. At a stop in no pair, it exits 1 too, because that phase has no acceptance step. When the acceptance provider is broken, undo the correction to the acceptance test file, or `phax reset-phase` the stop.

For example, `phax run --hold acceptance` on the `publish` run stops after phase-03. The person tightens `tests/e2e/publish.test.ts`, and then runs `phax resume publish --yes`. The resume gates the worktree and runs `authored` on the change. It leaves one review commit with a `Held-Phase: phase-03` trailer, and then it starts phase-04. phase-04's `passed` request names that review commit as `acceptanceCommit`.

## What you see afterwards

- The review handoff lists every pair under `## Acceptance pairs`, with the last result of the acceptance step on each side.
- `phax records explain <sha>` prints the phase's acceptance role, its counterpart and that result. With `--gates`, it lists the saved acceptance request after the attempt's request. Records written by 0.32.0 and earlier list a `.oracle-request.json` there.
- `phax --usage` and the [CLI reference](cli/reference.md) describe the contract of the step.
