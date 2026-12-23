---
status: Completed
source-spec: docs/specs/2612221336-run-robustness.md
completes-spec: true
approved:
  date: 2026-12-23
  baseline: 0c7b508
---
# Run robustness

Implement docs/specs/2612221336-run-robustness.md in full: every requirement of §5, every surface of §6, every criterion of §8 and the §11 entry in docs/upgrading.md. Fix 5 (phax's ignore line) is already done through info/exclude and gets no phase. The operator's verdicts of §9b are settled: approval refuses only the plan-intrinsic lint errors of §4 (q-approve-scope `intrinsic`), cleanup stops on a dirty worktree, naming each path and the restore-then-resume recovery (q-dirty-after-commit `name-and-stop`), and the sed backups are kept out by one execution rule in the phase prompt (q-sed-backups `prompt-rule`).

The plan has five acceptance pairs, cut by the surface each one ships. In each pair, an acceptance phase writes the frozen acceptance tests of §8 with vitest's expected-failure marker, and the next phase removes the markers and writes the code. The order runs from the state machine out to the surfaces that depend on it. phase-01 and phase-02 make a phase that planned file changes and made none fail the run, with the reset-then-resume recovery. phase-03 and phase-04 let `phax reset-phase` take a skipped phase. phase-05 and phase-06 name each dirty path at cleanup with its recovery, and add the file-tools rule to the phase prompt. phase-07 and phase-08 add the two new `phax plans lint` warnings. phase-09 and phase-10 make `phax artifact approve` refuse the plan-intrinsic lint errors, and phase-10 also writes the 0.52.0 entry in docs/upgrading.md, because approval is the last of the three changes that entry names to ship.

Acceptance tests drive stable entries that already exist: `executePlan`, `resetPhase`, `cleanupPhase`, `buildPhasePrompt`, and the CLI through `phaxCall`. They assert on status files, messages, resume-instructions.md and exit codes, never on a class or event that does not exist yet, so they compile against today's code and fail on their assertions. A criterion that already holds today cannot carry an expected-failure marker, so it is an in-phase test of the passing phase (see Technical arbitrations).

No phase edits a protected path: `tests/unit/architecturalGuards*.test.ts`, `phax.json`, `knip.json`, the tsconfig and vitest configs, and `.github/**`. No test reads a real `~/.phax`, `~/.claude`, `~/.codex` or `~/.vibe`, or the global git config. The cleanup and no-change tests build their repositories and run folders in temporary directories, with the isolation helpers under tests/helpers/.

## Guard lifts

None. No phase adds a format id to `src/schemas/schemaUrl.ts`, freezes a shape under `src/schemas/history/`, or brings a new `src/` module into the schemas package closure. The two new modules, `src/domain/plan/instructionCommands.ts` and `src/app/planIntrinsicLint.ts`, are imported by no `src/schemas/` module. No phase adds a status writer, a cli/ module doing direct I/O, or an app/ module writing to process streams. The new failure reaches the status files only through the dispatcher's `PersistState`. The run-status and phase-status formats do not change: the phase-status `failed` state already exists, and `stoppedReason` is a free non-empty string. So no format's `next` snapshot moves, and the operator merges nothing on main before `phax run`, and restores nothing after the merge.

## Gate profile

`standard`

## Required commands

- (none)

No new command. Phases run single test files with the gate's partial form `pnpm test <path>` and with `pnpm test:unit` and `pnpm test:integration`. Phases that change a help string regenerate the usage spec and the CLI reference with `pnpm gen:usage-spec` and `pnpm docs:cli`. All of these are already allowed by `security.agentCommands` or by the `standard` gate profile. No phase runs git rm, git mv, sed or a phax lifecycle command. The acceptance tests that run git do so from the test process on temporary repositories, never as an agent command. `phax.json` needs no security change.

## Technical arbitrations

- How the new failure enters the state machine: a new event, `PhaseMadeNoPlannedChanges` in `src/domain/events.ts`, with its own reducer case. From `running` with the phase `passed`, it moves the run to `failed` (cause: the event's reason), and its `PersistState` patch sets the phase to `failed` and `stoppedReason` to `planned_no_changes`. It writes resume instructions of a new kind, `planned_no_changes`, which list the planned files. In every other run state it takes PhaseHadNoChanges's disposition, mirrored in `src/domain/matrix.ts`. `failNoChanges` in `src/app/commit.ts` chooses between the two events. Both commit paths (`commitPhase` and `commitPhaseSequence`) call it, so the rule holds on both. Why not RunFailed with a new reason: RunFailed moves no phase and writes no resume instructions, and §10 asks for a new reducer case. No format changes: the phase-status `failed` state already exists, `stoppedReason` is a free string, and events are not persisted in a versioned format, so no `next` snapshot moves. Loss accepted: two no-change events sit side by side, and the rule that picks one of them lives in the commit step, not in the reducer.
- Exit code of the new failure: 1, the existing RunFailedError ("a refusal, or a failure no other code names"). 9 stays the resumable no-change pause (§5.3), and a new code would be a new contract for every script that reads phax's exit codes. Loss accepted: a script tells this failure apart from other exit-1 failures only by the text, or by `stoppedReason: planned_no_changes` in run-status.json.
- Where the plan-intrinsic subset is computed: in a new `planIntrinsicLint` in `src/app/planIntrinsicLint.ts`, which `lintPlan` calls first and approval calls too. It holds every finding of the structure (slug lineage included), tests, interactive and acceptance checks that the lint reads from the plan and its source spec. The no-acceptance-provider error moves out of `acceptanceFindings` into a separate `acceptanceProviderFindings` in `src/domain/plan/acceptanceCheck.ts`, which only `lintPlan` calls. A finding's row is rendered by a new `renderLintFindingRow` in `src/domain/plan/lintRender.ts`, which both `renderLintReport` and approval's refusal use. The two cannot word an error differently. `planIntrinsicLint` reads the plan text it is given and the source spec's criteria (`readSourceSpecCriteria`). It never reads phax.json, the phax home or the working tree, and it never spawns the plan auditor. Loss accepted: `lintPlan` is reorganised around the shared function, and an existing test that pins the order of findings across checks may need its expected order updated.
- How the commands warning finds a command span: a new pure reader, `readInstructionCommandSpans` in `src/domain/plan/instructionCommands.ts`. It walks the plan's mdast (`readPlanTree`) and takes the inline code nodes under each phase's `### Detailed instructions` (fenced code is not read). It keeps a span with at least two whitespace-separated words whose first word matches ^[a-z0-9._-]+$, so the first word holds no `/`, `:`, `(`, `=` or `$`. How it reuses the coverage rule: the exact-or-broad-prefix predicate is factored out of `checkRequiredCommands` in `src/domain/security/agentCommands.ts`. A new `uncoveredInvocations` uses that predicate, and also accepts a span that a narrow entry is a token prefix of. The narrow leg is needed because §8 (ac-lint-instruction-command-allowed) requires `pnpm exec tsx scripts/a.ts` to be covered by the Required command `pnpm exec tsx`, which the preflight's rule alone does not accept, and the providers grant a narrow entry as a prefix at run time. Every span the preflight accepts is still accepted, so §10's constraint holds. Loss accepted: §4's literal wording. A span covered only by a narrow prefix is not warned about.
- How cleanup reads the dirty paths: the Git port gains no operation. When `worktreeIsClean` says dirty, cleanup calls the existing `workingTreeStatus` (`git status --porcelain -z --untracked-files=all`) on the worktree. A new pure `dirtyPathKind` in `src/domain/workingTree.ts` maps each porcelain XY code to modified, deleted, staged or untracked: `??` is untracked, Y `D` is deleted, Y `M` or `T` is modified, and any other index-only change is staged. Cleanup fails with a new `CleanupDirtyWorktreeError` that carries the paths. `CleanupFailed` gains a required `dirtyPaths` field (empty for the other cleanup failures), so the resume instructions list the paths too. Loss accepted: the fake Git answers `workingTreeStatus` for the whole repository, so a fake-driven test sees one status list for every worktree.
- The restore commands the cleanup help names (decided by the operator on 2026-12-23): `git -C <worktree> reset --hard HEAD` when any path is not untracked (modified, deleted or staged), then `git -C <worktree> clean -fd` only when a path is untracked, then `phax resume <run> --yes`. This is `reset --hard HEAD`, not a checkout of HEAD, because a new file staged after the phase commit survives a checkout, so the next cleanup would stop on it again. HEAD is the phase commit, so the help puts the worktree back to it in every case, staged new files included. Loss accepted: the §6 sample's `checkout` form, which is indicative, and a command that reads harsher.
- The protected-path warning uses exactly the run's rule: `effectiveProtectedList(config.protection, plan.run.gateProfile)` and `matchProtected`, over each phase's files to create, edit and optionally edit. So a phax.json that declares no protection at all protects nothing, the loaded phax.json included, and draws no warning, as at run time. The fixture of ac-lint-protected-phax-json therefore keeps the top-level `protectedPaths` empty but declares one entry in its gate profile's `protectedPaths`, which is what makes the run protect the loaded phax.json. Loss accepted: a project that declares no protection gets no warning for a planned edit of phax.json. Its run would not stop that edit either.
- Criteria that already hold on main cannot be frozen behind an expected-failure marker, because a marked test that passes fails the gate. These are ac-unplanned-no-change-pauses, ac-reset-skipped-later-committed, ac-lint-instruction-command-allowed and ac-approve-ignores-warnings-and-environment. Each one is an in-phase regression test of its pair's passing phase. ac-message's CLI rendering, which the acceptance phase cannot reach without a new class, and ac-upgrading-note are also in-phase. Loss accepted: the passing phase may still adjust these tests.
- Phase models: the run-start preflight checks phases against the installed phax 0.51.0, whose catalog lacks `claude-sonnet-5-6`, the planning skill's default. So the phases run on `claude-sonnet-5-5`, or on `claude-opus-5-5` for the two phases that cross several parts. Each phase states this in its assignment reason.
- A frozen acceptance test drives phax as phax drives itself, because the passing phase cannot repair its fixture: a test that resumes a run passes `executePlan` the start index `phax resume` would choose (the resume decision's `nextPhaseIndex`), and seeds every earlier phase in the state a real run leaves it in. Each acceptance phase proves, before its commit, that every test fails without its marker for the reason its criterion names, not because of the fixture. Loss accepted: the acceptance phases carry more fixture work, and one more check before their commit.

---

## phase-01 — Acceptance tests: a phase that planned changes and made none fails {#phase-01-planned-no-change-acceptance}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium
**Assignment reason:** The run-start preflight checks phases against the installed phax 0.51.0, whose catalog lacks claude-sonnet-5-6, the planning skill's default, so this phase runs on claude-sonnet-5-5 at medium, the closest assignment that catalog knows.
**Acceptance phase:** passed by phase-02
**Acceptance test files:** `tests/integration/plannedNoChange.test.ts`

Freeze the acceptance tests of §5.1, §5.2 and §5.4: a phase that lists planned file changes and leaves its worktree clean fails the run and the phase, on both the plain commit path and the commit-only resume path. The failure lists the planned files and the reset-then-resume recovery. Resume refuses the failed run, and reset then resume restarts the phase.

### Detailed instructions

- Create `tests/integration/plannedNoChange.test.ts`, modelled on `tests/integration/resumeFromCommit.test.ts` and `tests/integration/resumeFromCleanup.test.ts`. Drive `executePlan` (src/app/executePlan.ts) with `makeFakeBackend`, `makeFakeGit`, `makeFakeShell`, `makeFakeGitHub`, `NodeFileSystemLayer` and `NoopSystemTelemetryLayer`. Build the run folder with `createRunFolder` under a `mkdtemp` directory, the phax home with `testHome`, and the plan with `planMdFor` and `liftFixturePhaxPlanToCurrent`, as those tests do. Never read a real home or the global git config.
- The fixture plan has three phases. phase-02 lists `src/a.ts` under Planned files to edit. The fake Git reports phase-02's worktree clean once the agent's turn ends, the way the existing no-change tests reach the clean-worktree branch of the commit step.
- Every test that resumes a run through `executePlan` passes `clearedPlan` the `startIndex` that phax resume would choose: read the resume decision with `inspectResumeOnDisk` (tests/helpers/inspectResume.ts) and pass its `nextPhaseIndex`, as `tests/integration/resume.test.ts` and `tests/integration/resumeHandoff.test.ts` pass a start index. A resume never restarts at phase-01. Every phase the seed places before the resumed phase is in the state a real run leaves it in, `cleaned_up`, with the files a resume reads (such as its handoff and file reconciliation).
- ac-planned-no-change-fails: running the plan up to phase-02 fails. run-status.json holds the state "failed", and phase-02's status.json holds "failed", not "skipped". `exitCodeForError` (src/cli/commands/runLayers.ts) of the failure is neither 0 nor 9.
- ac-planned-no-change-commit-only: start from the commit-only resume fixture of `tests/integration/resumeFromCommit.test.ts`: the run is interrupted, phase-01 is `cleaned_up`, phase-02 is `passed`, its worktree is clean, and the fake's head commit equals the recorded phase base, so there is no phase commit. A resume at phase-02's start index fails, run and phase-02 are "failed", and phase-02 is not "skipped".
- ac-planned-no-change-message: the failure's message contains "planned file changes and made none", names phase-02, names `src/a.ts`, and then holds "phax reset-phase <run> phase-02 --yes" before "phax resume <run> --yes", with the run's short name in place of <run>. Read resume-instructions.md in the run folder and assert the same four things. Neither the message nor the file contains "Continue with the next phase". A second fixture phase with two planned files, one to create and one to edit, checks that both are listed in resume-instructions.md.
- ac-resume-refuses-failed: after the failure, a second resume through `executePlan` fails with a message that names "phax reset-phase". phase-02's status.json still holds "failed" and not "skipped", and the fake backend received no turn for phase-03.
- ac-reset-failed-then-resume: after the failure, `resetPhase` (src/app/resetPhase.ts, driven as `tests/integration/resetPhase.test.ts` drives it) on phase-02 succeeds. A resume at the start index the resume decision then gives, whose fake backend now writes `src/a.ts`, starts a fresh phase-02 turn: assert that the backend was invoked for phase-02 after the reset.
- Mark every test with vitest's expected-failure marker (`it.fails`). A test must never fail because of a missing module or export. Import only names that exist on main, and assert on status files, messages, resume-instructions.md and exit codes, never on a new class or event.
- Before the commit, remove the markers locally, apply no implementation, run the file, and confirm that each test fails on the assertion its criterion names, for the reason its criterion names (today the run pauses with exit 9, the phase is skipped, and the message says "produced no changes"), and not because of the fixture: never on a missing file, a phase-01 handoff or cleanup, or a resume that restarted at phase-01. Then restore the markers.
- Change nothing under `src/`. Run the file with `pnpm test tests/integration/plannedNoChange.test.ts`.

### Planned files to create

- `tests/integration/plannedNoChange.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- `tests/helpers/planMarkdown.ts`

### Boundary contracts

Consumer: the operator reading `phax run` and `phax resume` output and the run's resume-instructions.md. Producer: `executePlan` and the commit step. The stable shape is the run and phase `state` in run-status.json and status.json, the failure's message text (the phase, its planned files, the reset-phase command, then the resume command), and the exit code that `exitCodeForError` gives.

### Test strategy

- a phase that lists a planned file and leaves its worktree clean fails the run and the phase, never skipped, with an exit code other than 0 and 9 — medium · example · run-status.json and status.json states and exitCodeForError · acceptance · ac-planned-no-change-fails
- the commit-only resume path fails the same way when no phase commit exists since the phase base — medium · example · run-status.json and status.json states · acceptance · ac-planned-no-change-commit-only
- the failure message and resume-instructions.md name the phase, list its planned files, and give reset-phase then resume, never continuing with the next phase — medium · example · expected substrings and their order · acceptance · ac-planned-no-change-message
- a resume of the failed run refuses, naming phax reset-phase, and leaves the phase failed with no later turn — medium · example · refusal message, status.json state and the fake backend's calls · acceptance · ac-resume-refuses-failed
- reset-phase then resume starts a fresh turn of the failed phase — medium · example · resetPhase success and the fake backend's calls · acceptance · ac-reset-failed-then-resume

### Implementation order

1. Copy the fixture scaffolding from the resume-from-commit and resume-from-cleanup tests.
2. Write the plain-run failure case, then the commit-only case.
3. Write the message and resume-instructions case.
4. Write the resume refusal and the reset-then-resume cases.
5. Add the expected-failure markers, then remove them locally, confirm each test fails on its assertion for the reason its criterion names, and restore them.

### Excluded scope

- Any change under src/.
- The no-change phase without planned files: its regression test is phase-02's.
- The CLI rendering of the failure: an in-phase test of phase-02.

### Verification

Each test in tests/integration/plannedNoChange.test.ts is marked as expected to fail and fails on an assertion, never on an import or a type: the file compiles under the gate's typecheck of the tests. With the markers removed locally and no implementation applied, each test fails on the assertion its criterion names, for the reason that criterion names (the phase skipped, the run paused with exit 9), never because of the fixture; the markers are then restored before the commit.

### Expected handoff content

The path `tests/integration/plannedNoChange.test.ts`, the name of each test with its criterion id, the fixture helpers it relies on, the start index each resuming test passes and how it is read from the resume decision, and for each test the assertion that fails today and the value it sees today (such as `skipped`, or exit 9), as observed in the check run with the markers removed. Any deviation from the planned file lists, with the reason.

### Commit subject

`test(run): freeze the acceptance tests of a phase that planned changes and made none`

### Commit body

Add the frozen acceptance tests for spec run-robustness §5.1, §5.2 and §5.4: a phase that lists planned file changes and leaves its worktree clean fails the run and the phase on both commit paths, the failure and the resume instructions list the planned files and the reset-then-resume recovery, resume refuses the failed run, and reset then resume restarts the phase. Each test is marked as expected to fail until phase-02 passes it.

---

## phase-02 — A phase that planned changes and made none fails the run {#phase-02-planned-no-change-fails}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** This phase adds a reducer case and carries it through the commit step, executePlan, the resume instructions and the CLI, a change that crosses several parts of the architecture. That calls for the stronger model, and phax 0.51.0's catalog, which the run-start preflight checks, offers claude-opus-5-5 at high for it, not the 5.6 models.

Make a phase that lists planned file changes and leaves its worktree clean fail the phase and the run, through a new reducer case. Its output and resume instructions list the planned files and the reset-then-resume recovery, and exit 1. A phase without planned file changes keeps today's resumable pause.

### Detailed instructions

- Add a `PhaseMadeNoPlannedChanges` event to `src/domain/events.ts`, beside `PhaseHadNoChanges`, with `phaseId`, `worktreePath`, `sessionId`, `plannedFiles` (readonly string[]) and `reason`, and add it to the `PhaxEvent` union.
- In `src/domain/reducer.ts`, add its case. From `running` with the phase `passed`: handled to the run state failed (cause: the event's reason), with a `PersistState` patch whose run part sets `stoppedReason` to "planned_no_changes" and `lastError` to the reason, and whose phase part sets the state to "failed". Add a `WriteResumeInstructions` with the reason "Planned changes not made", the kind "planned_no_changes", the phase, worktree, session and planned files, and an `EmitTrace` named "phase.planned_no_changes.detected" with the status failed and the boundary commit. Emit no resume.available trace. In every other run state, return what the `PhaseHadNoChanges` case returns, with its own wording. Add the event's column to every row of `src/domain/matrix.ts`, mirroring `PhaseHadNoChanges`.
- In `src/domain/effects.ts`, add the reason and the kind to `ResumeContext`, and an optional `plannedFiles` field. In `src/domain/errors.ts`, add `PhaseMadeNoPlannedChangesError` with `message`, `phaseId`, `plannedFiles`, `worktreePath` and `runPath`.
- In `src/app/commit.ts`, `failNoChanges` computes the phase's planned file changes: `plannedFilesToCreate` then `plannedFilesToEdit`, deduplicated in plan order, never the optional files. When that list is not empty, it dispatches `PhaseMadeNoPlannedChanges` and fails with `PhaseMadeNoPlannedChangesError`. Its message is: phase `<id>` planned file changes and made none, because the worktree is clean after the agent finished. Otherwise it keeps today's `PhaseHadNoChanges` path. Both `commitPhase` and `commitPhaseSequence` already call it: widen their error unions.
- In `src/app/executePlan.ts` and `src/app/eventAdapter.ts`, treat the new error as a terminal failure, never as a resumable pause: it must not match `isNoChangesError` or any pause guard. The top-level guard's RunFailed then meets an already failed run, which the reducer ignores. Check that the agent binding is marked failed, as for any failure.
- In `src/domain/whatsNext.ts`, add a scenario `phase_planned_no_changes` with `shortName`, `phaseId` and `plannedFiles`. Its headline is "The agent may have stopped on a command it was not granted; its transcript is in the phase folder.". Its steps are "Inspect the phase" (the enter-phase command), "Restart the phase" (the reset-phase command for the run and phase, with --yes), and "Then resume" (the resume command for the run, with --yes).
- In `src/app/resumeInstructions.ts`, add a builder for the kind "planned_no_changes" and route to it from `buildResumeInstructions`. It says that the phase planned file changes and made none, lists every planned file, and renders the scenario's steps. It never offers to continue with the next phase. Pass `plannedFiles` from the effect's context to the builder's input, through the effect runner if it maps the fields one by one.
- In `src/cli/definitions/runOutcome.ts`, render the new error, for both run and resume, as §6 shows. The first line is: run `<qualified name>` failed, because phase `<id>` planned file changes and made none. Then a line holding "  planned: " followed by the first two planned files joined by ", ", and " (N more)" when more remain. Then the scenario's headline and steps. The exit code is 1 (RunFailedError). Make `exitCodeForError` in `src/cli/commands/runLayers.ts` map the new error to 1 explicitly.
- In `src/app/resume.ts`, the refusal of a failed run names the failed phase when one phase's status is failed: "help: run `phax reset-phase <run> <phase> --yes`, then `phax resume <run> --yes`". Keep the generic help otherwise.
- Update the existing tests that expected the old pause for a phase with planned files: `tests/integration/resumeFromCommit.test.ts`, and any case in `tests/unit/reducer.test.ts`, `tests/integration/eventAdapter.test.ts` or `tests/integration/acceptancePhases.test.ts` the gate shows. Prefer giving a fixture no planned file changes when the test is about the pause itself, so the pause stays covered.
- Remove the expected-failure markers from `tests/integration/plannedNoChange.test.ts`. That is the only change to that file.
- Add the in-phase tests of the test strategy: the reducer table for the new event in `tests/unit/reducer.test.ts`, the scenario in `tests/unit/whatsNext.test.ts`, the builder in `tests/unit/resumeInstructions.test.ts`, the CLI lines and exit in `tests/unit/plannedNoChangeOutcome.test.ts`, and the unplanned no-change regression in `tests/integration/unplannedNoChange.test.ts`, built like the acceptance file. Add the event to `tests/helpers/property/reducerInputs.ts` if its generators enumerate events.
- Run single files with `pnpm test <path>` while working.

### Planned files to create

- `tests/unit/plannedNoChangeOutcome.test.ts`
- `tests/integration/unplannedNoChange.test.ts`

### Planned files to edit

- `src/domain/events.ts`
- `src/domain/reducer.ts`
- `src/domain/matrix.ts`
- `src/domain/effects.ts`
- `src/domain/errors.ts`
- `src/domain/whatsNext.ts`
- `src/app/commit.ts`
- `src/app/executePlan.ts`
- `src/app/eventAdapter.ts`
- `src/app/resumeInstructions.ts`
- `src/app/resume.ts`
- `src/cli/definitions/runOutcome.ts`
- `src/cli/commands/runLayers.ts`
- `tests/integration/plannedNoChange.test.ts`
- `tests/integration/resumeFromCommit.test.ts`
- `tests/unit/reducer.test.ts`
- `tests/unit/whatsNext.test.ts`
- `tests/unit/resumeInstructions.test.ts`

### Optional files that may be edited

- `src/app/effectRunner.ts`
- `src/app/closeStop.ts`
- `tests/helpers/property/reducerInputs.ts`
- `tests/unit/events.test.ts`
- `tests/unit/resume.test.ts`
- `tests/integration/eventAdapter.test.ts`
- `tests/integration/acceptancePhases.test.ts`
- `tests/integration/resume.test.ts`

### Boundary contracts

Domain → app: the reducer owns the transition. The commit step only dispatches `PhaseMadeNoPlannedChanges` with the planned files, and never writes a status. App → CLI: `PhaseMadeNoPlannedChangesError` carries the phase, its planned files and the message, and `runOutcome` renders it, exit 1. Persisted shape: run-status.json `state: failed` with `stoppedReason: planned_no_changes`, and the phase's status.json `state: failed`. Both use values the current formats already accept.

### Test strategy

- the new event moves a running run with a passed phase to a failed run with a failed phase and writes planned_no_changes resume instructions, and every other run state gets PhaseHadNoChanges's disposition — small · table · the disposition matrix and the expected commands · in-phase
- a no-change phase with only optional files pauses with exit 9 and the next resume announces it skips the phase and starts phase-03 — medium · example · run-status.json, exit 9 and the resume's skip line · in-phase · ac-unplanned-no-change-pauses
- run and resume print the failed headline, the planned list with its count of more, the three recovery steps, and exit 1 — small · example · expected lines and exit code · in-phase · ac-planned-no-change-message
- the planned_no_changes resume instructions list every planned file and never offer the next phase — small · example · expected Markdown · in-phase

### Implementation order

1. Event, effects context and error types.
2. Reducer case and matrix column, with the reducer table test.
3. The commit step's choice between the two events.
4. executePlan and the event adapter's failure handling.
5. whatsNext scenario and resume-instructions builder.
6. runOutcome rendering, exit mapping and resume refusal.
7. Remove the markers, update the old tests, add the regression tests.

### Excluded scope

- reset-phase of a skipped phase (phase-04).
- Any change to a no-change phase without planned file changes: same exit 9, next steps and skip.
- Detecting why the agent made no changes.

### Verification

tests/integration/plannedNoChange.test.ts passes with its markers removed. tests/integration/unplannedNoChange.test.ts shows the pause and the skip unchanged for a phase with only optional files.

### Expected handoff content

The event `PhaseMadeNoPlannedChanges` (src/domain/events.ts), the error `PhaseMadeNoPlannedChangesError` (src/domain/errors.ts), the `stoppedReason` value `planned_no_changes`, the resume-instructions kind, the whatsNext scenario `phase_planned_no_changes`, and the exact first line and planned-list format runOutcome prints. Which existing tests changed their fixture, and why. Any deviation from the planned file lists, with the reason.

### Commit subject

`feat(run): fail a phase that planned file changes and made none`

### Commit body

A phase whose plan lists files to create or edit, and whose worktree is clean after its turn, now fails the phase and the run through a new PhaseMadeNoPlannedChanges reducer case, on both the plain commit and the commit-only resume path. The output and resume-instructions.md list the planned files and give phax reset-phase then phax resume, and the run exits 1. A phase without planned file changes still pauses with exit 9 and is skipped on resume. Passes the acceptance tests frozen in phase-01 (spec run-robustness §5.1 to §5.4).

---

## phase-03 — Acceptance tests: reset-phase takes a skipped phase {#phase-03-reset-skipped-acceptance}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium
**Assignment reason:** The run-start preflight checks phases against the installed phax 0.51.0, whose catalog lacks claude-sonnet-5-6, the planning skill's default, so this phase runs on claude-sonnet-5-5 at medium, the closest assignment that catalog knows.
**Acceptance phase:** passed by phase-04
**Acceptance test files:** `tests/integration/resetSkippedPhase.test.ts`

Freeze the acceptance tests of §5.5 and §5.6: `phax reset-phase` returns a skipped phase to pending when no later phase has started, so that the next resume restarts there. It refuses, naming the later phase, its state and its own reset as the first step, when a later phase has started and is not committed.

### Detailed instructions

- Create `tests/integration/resetSkippedPhase.test.ts`, modelled on `tests/integration/resetPhase.test.ts`. Use `resetPhase` from src/app/resetPhase.ts over a run folder written with `runStatusFile` and `phaseStatusFile`, with `makeFakeGit`, `makeFakeLock`, `makeFakeShell`, `NodeFileSystemLayer` and `NoopSystemTelemetryLayer`, in a `mkdtemp` directory.
- If a test resumes a run through `executePlan`, it passes `clearedPlan` the `startIndex` that phax resume would choose: read the resume decision with `inspectResumeOnDisk` (tests/helpers/inspectResume.ts) and pass its `nextPhaseIndex`, as `tests/integration/resume.test.ts` and `tests/integration/resumeHandoff.test.ts` pass a start index. Every phase the seed places before the resumed phase is in the state a real run leaves it in, `cleaned_up`, with the files a resume reads.
- ac-reset-skipped: the run is interrupted with the stoppedReason no_changes, phase-01 is cleaned_up, phase-02 is skipped and phase-03 is pending. `resetPhase` on phase-02 succeeds, and phase-02's status.json then holds "pending". Then take the decision `phax resume` makes, `inspectResumeFromInfo` in src/app/resume.ts, fed as `tests/unit/resume.test.ts` feeds it from the run's statuses. Assert that its next phase is phase-02 and that its `skippedPhaseIds` is empty, so the resume prints no skip.
- ac-reset-skipped-later-started: phase-02 is skipped, phase-03 is gates_exhausted and the run is interrupted. `resetPhase` on phase-02 fails. Its message names "`phase-03`" and "gates_exhausted", and holds "phax reset-phase <run> phase-03 --yes", with the run's short name in place of <run>. phase-02's status.json still holds "skipped".
- Mark every test with vitest's expected-failure marker (`it.fails`).
- Before the commit, remove the markers locally, apply no implementation, run the file, and confirm that each test fails on the assertion its criterion names, for the reason its criterion names (today the reset is refused with "cannot reset phase while it is skipped"), and not because of the fixture. Then restore the markers.
- Do not write the committed-later-phase case here. The reset already refuses it today, so it is phase-04's in-phase regression test.
- Change nothing under `src/`. Run the file with `pnpm test tests/integration/resetSkippedPhase.test.ts`.

### Planned files to create

- `tests/integration/resetSkippedPhase.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Boundary contracts

Consumer: the operator running `phax reset-phase` and then `phax resume`. Producer: the `resetPhase` use case and the resume decision. The stable shape is the target phase's status after the reset, the refusal message (the later phase, its state, and its own reset command), and the resume's next phase and skipped list.

### Test strategy

- a skipped phase with every later phase pending is reset to pending and the next resume restarts at it without skipping it — medium · example · status.json state and the resume decision's next phase and skipped list · acceptance · ac-reset-skipped
- a skipped phase under a later gates_exhausted phase is refused, naming that phase, its state and its reset as the first step, and stays skipped — medium · example · refusal message substrings and status.json state · acceptance · ac-reset-skipped-later-started

### Implementation order

1. Copy the fixture scaffolding from the reset-phase integration test.
2. Write the reset-and-resume case.
3. Write the later-started refusal case.
4. Add the markers, then remove them locally, confirm each test fails on its assertion for the reason its criterion names, and restore them.

### Excluded scope

- Any change under src/.
- The committed-later-phase case (phase-04's in-phase test).

### Verification

Both tests in tests/integration/resetSkippedPhase.test.ts are marked as expected to fail and fail on their assertions, and the file compiles under the gate's typecheck of the tests. With the markers removed locally and no implementation applied, each test fails on the assertion its criterion names, for the reason that criterion names (the skipped phase refused for reset), never because of the fixture; the markers are then restored before the commit.

### Expected handoff content

The path `tests/integration/resetSkippedPhase.test.ts`, each test with its criterion id and the refusal it sees today, as observed in the check run with the markers removed, and how the resume decision is fed. Any deviation from the planned file lists, with the reason.

### Commit subject

`test(reset-phase): freeze the acceptance tests of resetting a skipped phase`

### Commit body

Add the frozen acceptance tests for spec run-robustness §5.5 and §5.6: reset-phase returns a skipped phase to pending so the next resume restarts there, and refuses while a later phase has started, naming it, its state and its own reset as the first step. Each test is marked as expected to fail until phase-04 passes it.

---

## phase-04 — reset-phase takes a skipped phase {#phase-04-reset-skipped-phase}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium
**Assignment reason:** The run-start preflight checks phases against the installed phax 0.51.0, whose catalog lacks claude-sonnet-5-6, the planning skill's default, so this phase runs on claude-sonnet-5-5 at medium, the closest assignment that catalog knows.

Let `phax reset-phase` return a skipped phase to pending through the reducer, and refuse it while a later phase has left pending, naming that phase, its state and, when it is not committed, its own reset as the first step.

### Detailed instructions

- In `src/domain/reducer.ts`, the `PhaseResetRequested` case accepts an interrupted run whose phase is skipped, with the same reset result as for gates_exhausted. Change no other state's disposition.
- In `src/domain/resetPhaseRefusal.ts`, add the reason "phase_blocked_by_later_started" to `ResetRefusalReason`. When the target is skipped, after the existing later-committed check, find the first later phase whose state is neither pending nor committed or cleaned_up. Refuse with three lines, as §6 shows: "`<target>` of run `<run>` cannot be reset", "  the later phase `<later>` is <state>", and "help: reset `<later>` first with `phax reset-phase <run> <later> --yes`". Keep the later-committed refusal's wording.
- In `src/app/resetPhase.ts`, widen the reason union. Check that the reset of a skipped phase also clears what a reset clears for the other states, such as the worktree and branch the no-change pause left. Keep the command's success output, and make it end with the next resume command ("  next: phax resume <run> --yes") if it does not already.
- In `src/cli/definitions/resetPhase.ts`, rewrite the help paragraph about which phases can be reset, following the write-docs skill. Say that it takes a skipped phase, and that it refuses one while a later phase has started, naming that phase. Then regenerate with `pnpm gen:usage-spec` and `pnpm docs:cli`.
- Remove the expected-failure markers from `tests/integration/resetSkippedPhase.test.ts`. That is the only change to that file.
- Add the in-phase tests: the `PhaseResetRequested` rows for an interrupted run over every phase state in `tests/unit/reducer.test.ts`; the later-started and later-committed refusals in `tests/unit/resetPhaseRefusal.test.ts`, the second one being ac-reset-skipped-later-committed (phase-02 skipped, phase-03 committed: refused as already committed, phase-02 stays skipped); and the command's exit 0 with phase-02 pending in `tests/integration/resetPhase.test.ts`.
- Run single files with `pnpm test <path>` while working.

### Planned files to create

- (none)

### Planned files to edit

- `src/domain/reducer.ts`
- `src/domain/resetPhaseRefusal.ts`
- `src/app/resetPhase.ts`
- `src/cli/definitions/resetPhase.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`
- `tests/integration/resetSkippedPhase.test.ts`
- `tests/unit/reducer.test.ts`
- `tests/unit/resetPhaseRefusal.test.ts`
- `tests/integration/resetPhase.test.ts`

### Optional files that may be edited

- `src/domain/matrix.ts`
- `README.md`
- `tests/fixtures/helpTopics/run-family.json`

### Boundary contracts

Domain → app: `resetPhaseRefusal` decides, the reducer transitions, and `resetPhase` only applies the transition. CLI: the help and the refusal text are the operator's contract, and the refusal's `reason` widens by one member.

### Test strategy

- PhaseResetRequested on an interrupted run is handled for gates_exhausted and skipped phases and rejected for every other phase state — small · table · expected disposition per phase state · in-phase
- a skipped phase under a committed later phase is refused as already committed and stays skipped — small · example · refusal reason and message · in-phase · ac-reset-skipped-later-committed
- the reset-phase command resets a skipped phase with exit 0 and names the next resume — medium · example · exit code, output and status.json · in-phase · ac-reset-skipped

### Implementation order

1. Reducer case and its table test.
2. The refusal rule and its unit tests.
3. The reset use case and its output.
4. The help text and its regeneration.
5. Remove the markers.

### Excluded scope

- Resetting a phase in any other state than today, except skipped.
- Any change to resume's skip logic.

### Verification

tests/integration/resetSkippedPhase.test.ts passes with its markers removed. The regenerated phax.usage.kdl and docs/cli/reference.md show the new reset-phase help.

### Expected handoff content

The new refusal reason and its message lines, the reducer row added, and what the reset clears for a skipped phase. The help paragraph as rewritten. Any deviation from the planned file lists, with the reason.

### Commit subject

`feat(reset-phase): reset a skipped phase`

### Commit body

phax reset-phase now returns a skipped phase to pending through the reducer, so the next phax resume restarts at it. It refuses while a later phase has left pending, naming that phase and its state, and names the later phase's own reset as the first step when it is not committed. The reset-phase help says so. Passes the acceptance tests frozen in phase-03 (spec run-robustness §5.5, §5.6).

---

## phase-05 — Acceptance tests: dirty cleanup names each path, and the file-tools rule {#phase-05-cleanup-and-prompt-acceptance}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium
**Assignment reason:** The run-start preflight checks phases against the installed phax 0.51.0, whose catalog lacks claude-sonnet-5-6, the planning skill's default, so this phase runs on claude-sonnet-5-5 at medium, the closest assignment that catalog knows.
**Acceptance phase:** passed by phase-06
**Acceptance test files:** `tests/integration/cleanupDirtyWorktree.test.ts`, `tests/unit/promptFileToolsRule.test.ts`

Freeze the acceptance tests of §5.12 to §5.14. Cleanup of a worktree left dirty after the phase commit names each dirty path with its kind, and gives git commands that put the worktree back to the phase commit, then the resume command, with no commit or stash. After those, cleanup completes and the next phase starts. The phase prompt tells the agent to edit with its file tools, naming sed -i and the <file>-E backup.

### Detailed instructions

- Create `tests/integration/cleanupDirtyWorktree.test.ts`. Its first test uses real git in a temporary repository, built with the helpers in `tests/helpers/tempGit.ts`, `tests/helpers/testRepo.ts` and `tests/helpers/isolateGit.ts`, so that no global git config is read. Add a linked worktree on a phase branch and commit `src/app/codeReview.ts-E` and `keep.txt` there as the phase commit. Then delete `src/app/codeReview.ts-E` without committing, and create an untracked `notes.txt`.
- Call `cleanupPhase` (src/app/cleanup.ts) on that worktree with `isFinalPhase` false and no cleanup commands, over `makeNodeGitLayer`, `makeFakeShell`, `NodeFileSystemLayer` and `NoopSystemTelemetryLayer`, and with run and phase status fixtures (`runStatusFile`, `phaseStatusFile`) showing a running run whose phase is committed. Assert that it fails with a message that names the worktree path, has a line holding "deleted:" and `src/app/codeReview.ts-E`, and a line holding "untracked:" and `notes.txt`. The help must name lines that start with "git -C" followed by the worktree path, and the line "phax resume <run> --yes" with the run's short name. The message never contains "stash" or "commit or". (ac-cleanup-dirty-paths)
- In the same test, run each help line that starts with "git -C" from the test process (node's child_process, with the isolated git environment), then call `cleanupPhase` again. It now succeeds. (ac-cleanup-recovery)
- The second test reaches resume-instructions.md through `executePlan`. Start from the cleanup-pause fixture of `tests/integration/resumeFromCleanup.test.ts`, whose phase-01 is committed and waits for cleanup, with a phase-02 after it. Queue the fake Git's `worktreeIsClean` for phase-01's worktree as dirty, and set the fake's `repoStatus` to a " D" entry for `src/app/codeReview.ts-E` and a "??" entry for `notes.txt`. Resume: it pauses, and the run folder's resume-instructions.md names the worktree, `src/app/codeReview.ts-E` marked deleted, `notes.txt` marked untracked, a "git -C" restore line and the resume command, and never contains "stash". Then make the worktree clean, resume again, and assert that cleanup completes and the fake backend receives a phase-02 turn.
- Each resume through `executePlan` passes `clearedPlan` the `startIndex` that phax resume would choose: read the resume decision with `inspectResumeOnDisk` (tests/helpers/inspectResume.ts) and pass its `nextPhaseIndex`, as `tests/integration/resume.test.ts` and `tests/integration/resumeHandoff.test.ts` pass a start index. Every phase the seed places before the resumed phase is in the state a real run leaves it in, `cleaned_up`, with the files a resume reads.
- Create `tests/unit/promptFileToolsRule.test.ts`. Build a phase prompt with `buildPhasePrompt` (src/app/promptGeneration.ts), from the smallest options `tests/unit/promptGeneration.test.ts` uses. Take the section under "## Execution rules" and assert that one of its lines holds "sed -i", "<file>-E" and "file tools". (ac-prompt-file-tools)
- Mark every test with vitest's expected-failure marker (`it.fails`).
- Before the commit, remove the markers locally, apply no implementation, run both files, and confirm that each test fails on the assertion its criterion names, for the reason its criterion names (today the message says "commit or stash" and names no path, and the prompt has no such rule), and not because of the fixture: never on a resume that restarted at the wrong phase or a missing file. Then restore the markers.
- Change nothing under `src/`. Run the files with `pnpm test <path>`.

### Planned files to create

- `tests/integration/cleanupDirtyWorktree.test.ts`
- `tests/unit/promptFileToolsRule.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Boundary contracts

Consumer: the operator reading a paused run's output and resume-instructions.md, who runs the named commands. Producer: `cleanupPhase` and the cleanup-failed resume instructions. The stable shape is one line per dirty path with its kind, git restore lines that start with "git -C <worktree>", and the resume command. Consumer: the phase agent. Producer: `buildPhasePrompt`'s execution rules.

### Test strategy

- cleanup of a dirty worktree fails naming the worktree and each dirty path with its kind, in the message and in resume-instructions.md — medium · example · expected lines in the cleanup message and resume-instructions.md · acceptance · ac-cleanup-dirty-paths
- running the git commands the help names, then resuming, completes cleanup and starts the next phase, and the help never mentions commit or stash — medium · example · a second cleanupPhase success on real git and the fake backend's phase-02 turn · acceptance · ac-cleanup-recovery
- every phase prompt's execution rules tell the agent to edit with its file tools, naming sed -i and the <file>-E backup — small · example · expected substrings in the Execution rules section · acceptance · ac-prompt-file-tools

### Implementation order

1. The real-git cleanup test, failure then recovery.
2. The executePlan resume-instructions test.
3. The prompt rule test.
4. Markers, then remove them locally, confirm each test fails on its assertion for the reason its criterion names, and restore them.

### Excluded scope

- Any change under src/.
- Refusing a <file>-E at commit, which q-sed-backups rejected.

### Verification

Each test in the two files is marked as expected to fail and fails on its assertion. The real-git test touches only its temporary repository. With the markers removed locally and no implementation applied, each test fails on the assertion its criterion names, for the reason that criterion names (no path named, commit-or-stash help, no prompt rule), never because of the fixture; the markers are then restored before the commit.

### Expected handoff content

Both paths, each test with its criterion id, how the real-git worktree is built and which environment isolates git, the fake Git settings the second test uses, the start index each resume passes, and what each test sees today, as observed in the check run with the markers removed. Any deviation from the planned file lists, with the reason.

### Commit subject

`test(cleanup): freeze the acceptance tests of a dirty worktree at cleanup and the file-tools rule`

### Commit body

Add the frozen acceptance tests for spec run-robustness §5.12 to §5.14: cleanup of a worktree left dirty after the phase commit names each path and its kind, in its output and in the resume instructions, and gives git restore commands then the resume, with no commit or stash. The phase prompt tells agents to edit with their file tools. Each test is marked as expected to fail until phase-06 passes it.

---

## phase-06 — Cleanup names each dirty path, and the file-tools rule {#phase-06-cleanup-dirty-paths}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** high
**Assignment reason:** The run-start preflight checks phases against the installed phax 0.51.0, whose catalog lacks claude-sonnet-5-6, the planning skill's default, so this phase runs on claude-sonnet-5-5, at high because it threads a new event field from cleanup through executePlan, the reducer and the resume instructions.

When cleanup finds the phase worktree dirty after the phase commit, it names each dirty path with its kind, in its output and in the resume instructions, and gives the restore-then-resume recovery. Every phase prompt tells the agent to edit with its file tools.

### Detailed instructions

- In `src/domain/workingTree.ts`, add `DirtyPathKind` (modified, deleted, staged, untracked), `DirtyPath` ({ kind, path }), and `dirtyPathKind(status)` over a porcelain XY code: "??" is untracked, Y "D" is deleted, Y "M" or "T" is modified, and any other change in X alone is staged. Add `dirtyWorktreeLines({ worktreePath, shortName, dirtyPaths })`, which returns the lines §6 shows. First "  at: <worktree>". Then one line per path, its kind and a colon padded to the widest label, as in "  deleted:    src/app/codeReview.ts-E". Then "help: put the worktree back to the phase commit, then resume:". Then "  git -C <worktree> reset --hard HEAD" when any path is not untracked (modified, deleted or staged), "  git -C <worktree> clean -fd" when any path is untracked, and "  phax resume <run> --yes". Use reset --hard HEAD, never a checkout: a new file staged after the phase commit survives a checkout, and the operator decided the help must put the worktree back to the phase commit in every case (see Technical arbitrations). Quote the worktree with `shellQuote` from src/domain/interactive/commandLine.ts.
- In `src/domain/errors.ts`, add `CleanupDirtyWorktreeError` with `message`, `worktreePath` and `dirtyPaths`. In `src/app/cleanup.ts`, when `worktreeIsClean` says dirty, read `git.workingTreeStatus(worktreePath)`, map each entry with `dirtyPathKind`, and fail with that error. Its message is "the worktree has changes after the phase commit, so cleanup cannot run" followed by the lines from `dirtyWorktreeLines`. It never says commit or stash.
- In `src/domain/events.ts`, give `CleanupFailed` a required `dirtyPaths` field. In `src/app/executePlan.ts`, `cleanupCommittedPhase` sets it from a `CleanupDirtyWorktreeError`, and to [] for any other failure. Every other place that dispatches CleanupFailed passes [].
- In `src/domain/reducer.ts`, the `CleanupFailed` case passes `dirtyPaths` into its `WriteResumeInstructions` context. Add an optional `dirtyPaths` to `ResumeContext` in `src/domain/effects.ts` and to `ResumeInstructionsInput` in `src/app/resumeInstructions.ts`, and carry it through the effect runner if that maps fields one by one.
- In `buildCleanupFailedInstructions`, when dirty paths are given, list them under "## Dirty paths" ("- deleted: <path>") and render the recovery as a bash block of the restore lines and the resume command, from the same `dirtyWorktreeLines`. Do not render the gate-exhaustion steps. Keep today's text when no dirty path is given. Never write commit or stash advice.
- In `src/app/promptGeneration.ts`, add to the Execution rules, just before the line about deviations from the planned file lists: "- Edit files with your file tools, never with an in-place stream editor such as `sed -i`: on macOS, `sed -i -E` writes a `<file>-E` backup beside each file it edits." Update prompt golden files or snapshots the gate shows.
- Remove the expected-failure markers from `tests/integration/cleanupDirtyWorktree.test.ts` and `tests/unit/promptFileToolsRule.test.ts`. That is the only change to those files.
- Add the in-phase tests: the porcelain-code table for `dirtyPathKind` and the line rules of `dirtyWorktreeLines` in `tests/unit/workingTree.test.ts`, over four sets of dirty paths (only tracked, only untracked, mixed, and a staged new file); the cleanup-failed builder with and without dirty paths in `tests/unit/resumeInstructions.test.ts`; and the reducer's pass-through in `tests/unit/reducerCleanupPause.test.ts`.
- Run single files with `pnpm test <path>` while working.

### Planned files to create

- (none)

### Planned files to edit

- `src/domain/workingTree.ts`
- `src/domain/errors.ts`
- `src/domain/events.ts`
- `src/domain/effects.ts`
- `src/domain/reducer.ts`
- `src/app/cleanup.ts`
- `src/app/executePlan.ts`
- `src/app/resumeInstructions.ts`
- `src/app/promptGeneration.ts`
- `tests/integration/cleanupDirtyWorktree.test.ts`
- `tests/unit/promptFileToolsRule.test.ts`
- `tests/unit/workingTree.test.ts`
- `tests/unit/resumeInstructions.test.ts`
- `tests/unit/reducerCleanupPause.test.ts`

### Optional files that may be edited

- `src/app/effectRunner.ts`
- `src/app/eventAdapter.ts`
- `tests/unit/promptGeneration.test.ts`
- `tests/unit/events.test.ts`
- `tests/helpers/property/reducerInputs.ts`
- `tests/integration/resumeFromCleanup.test.ts`
- `tests/integration/eventAdapter.test.ts`

### Boundary contracts

Port → app: the existing `Git.workingTreeStatus` (porcelain entries) is read. No operation is added to the port, its adapter or its fake. Domain: `dirtyPathKind` and `dirtyWorktreeLines` are pure, so the cleanup message and the resume instructions cannot word the recovery differently. Event: `CleanupFailed.dirtyPaths` is required, and [] for every failure other than a dirty worktree.

### Test strategy

- every porcelain XY code maps to modified, deleted, staged or untracked as the table says — small · table · porcelain code to kind table · in-phase
- the restore lines hold the reset --hard HEAD line only when a modified, deleted or staged path is dirty, the clean line only when a path is untracked, and always end with the resume command, for only-tracked, only-untracked, mixed and staged-new-file sets — small · boundary · expected lines for each of the four sets · in-phase · ac-cleanup-recovery
- cleanup-failed resume instructions list each dirty path and its recovery, and keep today's text with no dirty path — small · example · expected Markdown · in-phase · ac-cleanup-dirty-paths

### Implementation order

1. Pure kind mapping and lines in the domain, with their tests.
2. The error and cleanup's use of workingTreeStatus.
3. The CleanupFailed field, the reducer and the effect context.
4. The resume-instructions builder.
5. The prompt rule.
6. Remove the markers.

### Excluded scope

- Restoring the worktree automatically, which q-dirty-after-commit rejected.
- Refusing <file>-E files at commit, which q-sed-backups rejected.
- Any change to archive's dirty-worktree refusal.

### Verification

Both acceptance files pass with their markers removed. On real git, with a worktree holding a deleted tracked file, an untracked file and a new file staged after the phase commit, the restore commands the help prints leave the worktree clean, and the next cleanup completes.

### Expected handoff content

`DirtyPath`, `dirtyPathKind` and `dirtyWorktreeLines` in src/domain/workingTree.ts, `CleanupDirtyWorktreeError`, the new `CleanupFailed.dirtyPaths` field, and the exact prompt rule line. Any deviation from the planned file lists, with the reason.

### Commit subject

`feat(cleanup): name each dirty path and the restore-then-resume recovery`

### Commit body

When cleanup finds the phase worktree dirty after the phase commit, it now names the worktree and each dirty path with its kind (modified, deleted, staged or untracked), in the output and in resume-instructions.md, and gives the git commands that put the worktree back to the phase commit (reset --hard HEAD, then clean -fd for untracked paths), then phax resume. It no longer suggests a commit or a stash. The phase prompt's execution rules now tell agents to edit with their file tools, never with sed -i, whose -E writes a <file>-E backup on macOS. Passes the acceptance tests frozen in phase-05 (spec run-robustness §5.12 to §5.14).

---

## phase-07 — Acceptance tests: lint warns about unallowed commands and protected planned paths {#phase-07-lint-warnings-acceptance}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium
**Assignment reason:** The run-start preflight checks phases against the installed phax 0.51.0, whose catalog lacks claude-sonnet-5-6, the planning skill's default, so this phase runs on claude-sonnet-5-5 at medium, the closest assignment that catalog knows.
**Acceptance phase:** passed by phase-08
**Acceptance test files:** `tests/integration/lintInstructionCommands.test.ts`, `tests/integration/lintProtectedPlanned.test.ts`

Freeze the acceptance tests of §5.8 and §5.9. `phax plans lint` warns about a command span in a phase's Detailed instructions that no Required command, agent command or gate step allows. It warns about a planned path that the run's protected-path rule protects, the loaded phax.json included. Both are warnings, in text and JSON, with exit 0.

### Detailed instructions

- Create `tests/integration/lintInstructionCommands.test.ts`. Run the CLI in-process with `phaxCall` (tests/helpers/runnerCall.ts), in a temporary repository with a phax.json and a phax home, as `tests/integration/lintPlan.test.ts` does, and use `testHome` so that no real home is read. phax.json has no `security.agentCommands` and one gate profile whose only step is a pnpm test command. The plan's Required commands list only the pnpm exec tsx command. phase-02's Detailed instructions name the inline code span git rm -r, and phase-03's name git mv. Every model, file and profile in the plan is otherwise valid, so that the lint reports no error.
- ac-lint-instruction-command: "plans lint <plan>" exits 0, and its output has a line matching the regex /warning\s+commands\s+phase-02\s+the instructions name `git rm -r`, which neither Required commands, `security.agentCommands` nor the gate profile allows/.
- ac-lint-instruction-command-json: the same call with --json gives a document that decodes with the plan-lint decoder `tests/integration/lintPlan.test.ts` uses, and whose findings hold one with severity "warning", check "commands", phase "phase-02" and a message that names `git rm -r`.
- Create `tests/integration/lintProtectedPlanned.test.ts`. ac-lint-protected-planned: phax.json's top-level `protectedPaths` holds knip.json, the repository holds `knip.json`, and phase-01 lists `knip.json` under Planned files to edit. The lint exits 0 and prints a line matching /warning\s+files\s+phase-01\s+`knip.json` is planned but protected by `knip.json` in protectedPaths/.
- ac-lint-protected-phax-json: phax.json's top-level `protectedPaths` is empty, and its gate profile declares one `protectedPaths` entry for another file, so that the run's protected list exists and holds the loaded phax.json (see Technical arbitrations). phase-01 lists `phax.json` under Optional files that may be edited. The lint reports a warning with check "files" for phase-01 whose message names `phax.json` and says "loaded phax.json".
- Mark every test with vitest's expected-failure marker (`it.fails`).
- Before the commit, remove the markers locally, apply no implementation, run both files, and confirm that each test fails on the assertion its criterion names, for the reason its criterion names (today the lint reports no such warning), and not because of the fixture: never on a lint error from the fixture plan or phax.json, or on a decode failure. Then restore the markers.
- Do not write the no-finding case for allowed commands and non-command spans here. It already holds today, so it is phase-08's in-phase test.
- Change nothing under `src/`. Run the files with `pnpm test <path>`.

### Planned files to create

- `tests/integration/lintInstructionCommands.test.ts`
- `tests/integration/lintProtectedPlanned.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Boundary contracts

Consumer: a person or a script reading `phax plans lint` in text or JSON. Producer: `lintPlan`. The stable shape is the existing plan-lint document, where the new findings are warnings under the existing `commands` and `files` checks with the messages of §6. The document's shape and `$schema` do not change.

### Test strategy

- a command span no Required command, agent command or gate step allows is one commands warning naming the phase and command, and the lint exits 0 — medium · example · the text report line and exit code · acceptance · ac-lint-instruction-command
- the JSON report carries the commands warning and still decodes as the current plan-lint document — medium · example · the plan-lint decoder and the expected finding · acceptance · ac-lint-instruction-command-json
- a planned edit of a path in protectedPaths is one files warning naming the phase, the path and the glob, and the lint exits 0 — medium · example · the text report line and exit code · acceptance · ac-lint-protected-planned
- a planned optional edit of the loaded phax.json is a files warning naming it as the loaded phax.json — medium · example · the expected finding · acceptance · ac-lint-protected-phax-json

### Implementation order

1. Fixture repository and phax home, copied from the lintPlan integration test.
2. The commands text and JSON cases.
3. The two protected-path cases.
4. Markers, then remove them locally, confirm each test fails on its assertion for the reason its criterion names, and restore them.

### Excluded scope

- Any change under src/.
- The no-finding case for allowed commands and non-command spans (phase-08's in-phase test).

### Verification

Each test in the two files is marked as expected to fail and fails on its assertion. Each fixture plan otherwise lints with no error. With the markers removed locally and no implementation applied, each test fails on the assertion its criterion names, for the reason that criterion names (the warning is missing), never because of the fixture; the markers are then restored before the commit.

### Expected handoff content

Both paths, each test with its criterion id, the fixture phax.json of each case, how the JSON report is decoded, and what each test sees today, as observed in the check run with the markers removed. Any deviation from the planned file lists, with the reason.

### Commit subject

`test(lint): freeze the acceptance tests of the instruction-command and protected-path warnings`

### Commit body

Add the frozen acceptance tests for spec run-robustness §5.8 and §5.9: phax plans lint warns about a command span in a phase's Detailed instructions that nothing allows, and about a planned path the run protects, the loaded phax.json included, in text and JSON, exiting 0. Each test is marked as expected to fail until phase-08 passes it.

---

## phase-08 — Lint warns about unallowed commands and protected planned paths {#phase-08-lint-warnings}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** high
**Assignment reason:** The run-start preflight checks phases against the installed phax 0.51.0, whose catalog lacks claude-sonnet-5-6, the planning skill's default, so this phase runs on claude-sonnet-5-5, at high because it adds an mdast reader and refactors the shared command-coverage predicate that the run preflight relies on.

Add the two new `phax plans lint` warnings. A commands warning is reported for each command span in a phase's Detailed instructions that no allowance covers, by the run's coverage rule. A files warning is reported for each planned path that the run's protected-path rule protects.

### Detailed instructions

- In `src/domain/security/agentCommands.ts`, factor the exact-or-broad-prefix predicate out of `checkRequiredCommands`, without changing its behaviour. Add `uncoveredInvocations({ invocations, allowances })`. It returns each normalised invocation that is covered neither by that predicate nor by an allowance with several words that is a token prefix of it (the allowance followed by a space). So everything `checkRequiredCommands` accepts is accepted here too.
- Create `src/domain/plan/instructionCommands.ts` with `isCommandSpan(text)`: at least two whitespace-separated words, the first one matching ^[a-z0-9._-]+$. Also add `readInstructionCommandSpans(planMd)`, which returns, for each phase, the deduplicated command spans of the inline code nodes under its "### Detailed instructions" heading, in order. Use `readPlanTree` and the phase-section helpers that `src/domain/plan/parsePlanMarkdown.ts` and `src/domain/plan/sections.ts` already use. Read only inline code, never fenced code, and never another section.
- In `src/domain/plan/lint.ts`, add `instructionCommandFindings({ spans, requiredCommands, configCommands, gateCommands })`. It reports one warning per phase and span, with the check commands. The message is: the instructions name `<span>`, which neither Required commands, `security.agentCommands` nor the gate profile allows. The allowances are the Required commands, then the config commands, then the gate commands.
- In the same file, add `protectedPlannedFindings(phases, list)`. For each phase, and for each path among its files to create, edit and optionally edit (deduplicated in that order), take `matchProtected(list, path)` and report one warning with the check files. Every message ends with ", so the phase will fail its gate unless the change is made on the base branch first", and starts by origin. For global: `<path>` is planned but protected by `<glob>` in protectedPaths. For a profile: `<path>` is planned but protected by `<glob>` in gateProfiles.<id>.protectedPaths. For a before-gate step: `<path>` is planned but protected by `<glob>`, which the before-gate step `<id>` writes or runs from. For config: `<path>` is planned but protected as the loaded phax.json. A null list gives no finding.
- In `src/app/lintPlan.ts`, push `protectedPlannedFindings(plan.phases, effectiveProtectedList(config.protection, plan.run.gateProfile))` after the file-plan findings. Inside the branch where the gate profile resolves, push `instructionCommandFindings` with `readInstructionCommandSpans(planMd)` and the same gate commands the required-commands check uses. Skip it when the profile is undefined, as that check is skipped.
- In `src/cli/definitions/plansLint.ts`, rewrite the help paragraphs that describe the commands and files checks, following the write-docs skill. Say what each new warning names, that both are warnings that never change the exit code, and that the lint grants nothing. Then regenerate with `pnpm gen:usage-spec` and `pnpm docs:cli`.
- Remove the expected-failure markers from `tests/integration/lintInstructionCommands.test.ts` and `tests/integration/lintProtectedPlanned.test.ts`. That is the only change to those files.
- Add the in-phase tests. `tests/unit/plan/instructionCommands.test.ts` holds a table for `isCommandSpan` with the spec's examples and non-examples, and a reader case proving that fenced code and other sections are ignored. `tests/unit/security/agentCommands.test.ts` gets a property, on a fixed seed: whatever `checkRequiredCommands` covers, `uncoveredInvocations` covers. `tests/unit/planLint.test.ts` gets the message per protected origin. Add an integration case to `tests/integration/lintPlan.test.ts` for ac-lint-instruction-command-allowed: the span pnpm exec tsx scripts/a.ts, covered by the Required command pnpm exec tsx, a span covered by the gate profile, and the spans `src/a.ts`, `phax.json` and Effect.gen(function* () {}) give no commands finding.
- Run single files with `pnpm test <path>` while working.

### Planned files to create

- `src/domain/plan/instructionCommands.ts`
- `tests/unit/plan/instructionCommands.test.ts`

### Planned files to edit

- `src/domain/security/agentCommands.ts`
- `src/domain/plan/lint.ts`
- `src/app/lintPlan.ts`
- `src/cli/definitions/plansLint.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`
- `tests/integration/lintInstructionCommands.test.ts`
- `tests/integration/lintProtectedPlanned.test.ts`
- `tests/unit/security/agentCommands.test.ts`
- `tests/unit/planLint.test.ts`
- `tests/integration/lintPlan.test.ts`

### Optional files that may be edited

- `src/domain/plan/sections.ts`
- `src/domain/plan/parsePlanMarkdown.ts`
- `README.md`
- `tests/fixtures/helpTopics/run-family.json`

### Boundary contracts

Domain → app: `readInstructionCommandSpans`, `instructionCommandFindings` and `protectedPlannedFindings` are pure. `lintPlan` feeds them the plan text, the resolved config's commands and protection, and the declared profile's commands, the same inputs the run preflight and the gate use. Output: two new warning messages under the existing `commands` and `files` checks, with no change to the plan-lint document.

### Test strategy

- isCommandSpan accepts and rejects the spec's examples and non-examples — small · table · §4's examples table · in-phase
- every command the run preflight's coverage rule accepts is accepted by the instruction rule — small · property · checkRequiredCommands' verdict on the same allowances · in-phase
- a covered span, a gate-covered span and non-command spans draw no commands finding — medium · example · the lint report has no commands finding for the phase · in-phase · ac-lint-instruction-command-allowed
- each protected origin words its files warning as specified, and a null list gives none — small · example · expected messages · in-phase

### Implementation order

1. The coverage predicate and uncoveredInvocations, with the property test.
2. The span reader, with its table.
3. The two finding builders.
4. Wiring in lintPlan.
5. Help text and regeneration.
6. Remove the markers.

### Excluded scope

- Commands in fenced code or in sections other than Detailed instructions.
- Granting any command or changing the gate's protected-path checks.
- Approval's use of the lint (phase-10).

### Verification

Both acceptance files pass with their markers removed, and `phax plans lint` on this plan reports no new error.

### Expected handoff content

The signatures of `uncoveredInvocations`, `isCommandSpan`, `readInstructionCommandSpans`, `instructionCommandFindings` and `protectedPlannedFindings`, and where lintPlan calls them, which phase-10 keeps outside the intrinsic subset. The help paragraphs as rewritten. Any deviation from the planned file lists, with the reason.

### Commit subject

`feat(lint): warn about unallowed instruction commands and protected planned paths`

### Commit body

phax plans lint now reports a commands warning for each command span in a phase's Detailed instructions that neither Required commands, security.agentCommands nor the gate profile allows, by the run preflight's coverage rule extended to narrow prefixes. It reports a files warning for each planned or optional path that the run's protected-path rule protects, the loaded phax.json included, naming the glob. Both are warnings, so the exit code does not change, and the plan-lint document keeps its shape. Passes the acceptance tests frozen in phase-07 (spec run-robustness §5.8, §5.9).

---

## phase-09 — Acceptance tests: approval refuses plan-intrinsic lint errors {#phase-09-approve-lint-acceptance}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium
**Assignment reason:** The run-start preflight checks phases against the installed phax 0.51.0, whose catalog lacks claude-sonnet-5-6, the planning skill's default, so this phase runs on claude-sonnet-5-5 at medium, the closest assignment that catalog knows.
**Acceptance phase:** passed by phase-10
**Acceptance test files:** `tests/integration/approveLintRefusal.test.ts`

Freeze the acceptance tests of §5.10. `phax artifact approve` refuses a plan with a plan-intrinsic lint error with exit 12, before writing anything. It lists each error as `phax plans lint` words it and names the lint as the check to rerun.

### Detailed instructions

- Create `tests/integration/approveLintRefusal.test.ts`. Build a temporary repository with the helpers of `tests/integration/approvalLock.test.ts` and `tests/integration/approvalRecordGround.test.ts` (`initTestRepo`, `isolateGit`, `phaxHomeEnv` or what they use), so that no global git config or real home is read. It holds an Approved spec `docs/specs/<stamp>-tally-counter.md` with its recorded approval, made by approving it through the CLI first, and a hand-authored Draft plan whose source-spec is that spec. Run the CLI in-process with `phaxCall`.
- ac-approve-refuses-slug: the plan is named `docs/plans/<stamp>-tally-plan.md`. "artifact approve <plan> --by operator" exits 12. Its error text holds "is not approved, because `phax plans lint` reports 1 error in it", a line matching /error\s+structure\s+-\s+the slug `tally` differs from the source spec's slug `tally-counter`/, and "phax plans lint <plan>" with the plan's path. The plan file's bytes are unchanged, no file exists at docs/plans/approvals/<plan file name>.json, and HEAD has not moved.
- ac-approve-refuses-test-line: the plan's slug matches its spec's, and one test line uses "--" in place of the em dash separator, which the lint reports as a tests error. Approve exits 12, its error text holds a line matching /error\s+tests\s+phase-01/, and nothing is written.
- Mark every test with vitest's expected-failure marker (`it.fails`).
- Before the commit, remove the markers locally, apply no implementation, run the file, and confirm that each test fails on the assertion its criterion names, for the reason its criterion names (today approve exits 0 and writes the approval), and not because of the fixture: never on a spec approval that did not record, a refused approve for another reason, or a missing file. Then restore the markers.
- Do not write the warnings-and-environment case here. Approval already ignores the lint today, so it is phase-10's in-phase test.
- Change nothing under `src/`. Run the file with `pnpm test tests/integration/approveLintRefusal.test.ts`.

### Planned files to create

- `tests/integration/approveLintRefusal.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Boundary contracts

Consumer: the operator or a loop running `phax artifact approve`. Producer: the approve transition. The stable shape is exit 12, a headline with the error count, one row per error in `phax plans lint`'s column format, a help line naming `phax plans lint <plan>`, and no write.

### Test strategy

- approval of a plan whose slug differs from its spec's exits 12, lists the structure error in the lint's wording, names the lint, and writes nothing — medium · example · exit code, error text, file bytes, absent approval record and unmoved HEAD · acceptance · ac-approve-refuses-slug
- approval of a plan with a malformed test line exits 12, lists the tests error, and writes nothing — medium · example · exit code, error text and file bytes · acceptance · ac-approve-refuses-test-line

### Implementation order

1. Repository fixture with an approved, recorded spec.
2. The slug case.
3. The test-line case.
4. Markers, then remove them locally, confirm each test fails on its assertion for the reason its criterion names, and restore them.

### Excluded scope

- Any change under src/.
- The warnings-and-environment case (phase-10's in-phase test).

### Verification

Both tests in tests/integration/approveLintRefusal.test.ts are marked as expected to fail and fail on their assertions. With the markers removed locally and no implementation applied, each test fails on the assertion its criterion names, for the reason that criterion names (approve exits 0 and writes the approval), never because of the fixture; the markers are then restored before the commit.

### Expected handoff content

The path, each test with its criterion id, how the recorded spec approval is made, and what each test sees today, as observed in the check run with the markers removed. Any deviation from the planned file lists, with the reason.

### Commit subject

`test(artifact): freeze the acceptance tests of approval refusing plan-intrinsic lint errors`

### Commit body

Add the frozen acceptance tests for spec run-robustness §5.10: phax artifact approve refuses, with exit 12 and before writing anything, a plan whose slug differs from its spec's or whose test line is malformed, listing each error as phax plans lint words it and naming the lint. Each test is marked as expected to fail until phase-10 passes it.

---

## phase-10 — Approval refuses plan-intrinsic lint errors, and the 0.52.0 upgrading entry {#phase-10-approve-refuses-lint-errors}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** This phase refactors the plan lint around a new shared use case and wires it into the approve transition, a change that crosses the domain, app and CLI parts. That calls for the stronger model, and phax 0.51.0's catalog, which the run-start preflight checks, offers claude-opus-5-5 at high for it, not the 5.6 models.

Compute the plan-intrinsic lint findings in one function that `phax plans lint` and `phax artifact approve` share. Make approval refuse a plan with any such error, with exit 12, before writing anything. Write the 0.52.0 upgrading entry for the three behaviour changes of this run.

### Detailed instructions

- In `src/domain/plan/acceptanceCheck.ts`, move the no-acceptance-provider error out of `acceptanceFindings` into a new exported `acceptanceProviderFindings({ headers, providerConfigured })`. `acceptanceFindings` no longer reads `providerConfigured`.
- Create `src/app/planIntrinsicLint.ts` with `planIntrinsicLint({ planMd, repoRelPath, repoRoot })`, an Effect that needs only FileSystem. It takes from today's `lintPlan` every step that reads only the plan and its source spec: the nesting refusal, structure and sequence gaps, artifact validation and slug lineage for a repo-tracked plan, interactive, acceptance, test-line departures, the parsed plan's test-line findings (with `readSourceSpecCriteria`), the extraction warnings and the unlocatable sections. It returns those findings and, when the plan parsed, what `lintPlan` needs to go on (the parsed plan and its headers). It never reads phax.json, the phax home or the working tree, and never spawns the plan auditor. Every finding it returns has the check structure, tests, interactive or acceptance.
- Refactor `src/app/lintPlan.ts` to call `planIntrinsicLint` first, then add `acceptanceProviderFindings` right after, and then the files, protected-path, gate-profile, commands, instruction-command, models, bounds and advisory findings as today. Keep the report's order of findings where existing tests pin it.
- In `src/domain/plan/lintRender.ts`, export `renderLintFindingRow(finding)` and use it in `renderLintReport`.
- In `src/domain/errors.ts`, add `PlanLintRefusedError` with `path`, `findings` and `message`. Its message has three parts. First "<path> is not approved, because `phax plans lint` reports N error(s) in it", with "1 error" or "N errors". Then each error's row from `renderLintFindingRow`, indented by two spaces. Then "help: fix the plan, check it with `phax plans lint <path>`, then approve it again".
- In `src/app/artifactStatus.ts`, when the target is Approved and the artifact is a plan, after the open-questions lock and before the write set is checked or written, run `planIntrinsicLint` on the plan text already read. Keep only the errors, and fail with `PlanLintRefusedError` when any remain. Warnings never refuse. Approval reads nothing new beyond the plan's source spec.
- In `src/cli/definitions/artifactTransitions.ts`, add `PlanLintRefusedError` to the approve command's exits (12), errors and texts. Following the write-docs skill, rewrite the paragraph of `APPROVE_HELP` and the writes topic that list approve's plan refusals. Say that approval refuses, with exit 12 and before anything is written, a plan in which `phax plans lint` reports a structure, tests, interactive or acceptance error, listing each one. Say that it never reads the phax home or spawns a plan auditor, and that warnings and the other checks never block it. Then regenerate with `pnpm gen:usage-spec` and `pnpm docs:cli`.
- In `docs/upgrading.md`, under "### 0.52.0", add three bullets after the existing ones, in that section's bold-lead style and following the write-docs skill. The first says that a phase whose plan lists files to create or edit and changes none of them now fails the run instead of pausing it, that phax resume refuses the failed run, and gives the recovery: phax reset-phase <run> <phase> --yes, then phax resume <run> --yes. It also says that a phase planning no file change still pauses and is skipped as before. The second says that phax reset-phase now takes a skipped phase. The third says that phax artifact approve now refuses a plan in which phax plans lint reports a structure, tests, interactive or acceptance error, so the lint should run before approval.
- Remove the expected-failure markers from `tests/integration/approveLintRefusal.test.ts`. That is the only change to that file.
- Add the in-phase tests. `tests/integration/approveIgnoresEnvironment.test.ts` covers ac-approve-ignores-warnings-and-environment: a Draft plan with no plan-intrinsic error, but with an instruction-command warning, a protected-path warning, a Required command that nothing covers, and a model the phax home does not route. The fixture phax.json registers a plan auditor that writes a marker file when spawned. Approve exits 0, the plan is Approved, and the marker is absent. `tests/unit/planIntrinsicLint.test.ts` checks that every finding the function returns has one of the four checks, and, as a metamorphic test over fixture plans, that approval's rows equal the lint report's rows filtered to intrinsic errors. `tests/unit/upgradingRunRobustness.test.ts` checks that the 0.52.0 section of docs/upgrading.md names the planned-no-change failure with the reset-phase then resume recovery, reset-phase taking a skipped phase, and approve refusing plan-intrinsic errors.
- Run single files with `pnpm test <path>` while working.

### Planned files to create

- `src/app/planIntrinsicLint.ts`
- `tests/integration/approveIgnoresEnvironment.test.ts`
- `tests/unit/planIntrinsicLint.test.ts`
- `tests/unit/upgradingRunRobustness.test.ts`

### Planned files to edit

- `src/domain/plan/acceptanceCheck.ts`
- `src/domain/plan/lintRender.ts`
- `src/domain/errors.ts`
- `src/app/lintPlan.ts`
- `src/app/artifactStatus.ts`
- `src/cli/definitions/artifactTransitions.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`
- `docs/upgrading.md`
- `tests/integration/approveLintRefusal.test.ts`

### Optional files that may be edited

- `README.md`
- `tests/unit/planLintRender.test.ts`
- `tests/unit/planLint.test.ts`
- `tests/integration/lintPlan.test.ts`
- `tests/unit/cli/artifact.test.ts`
- `tests/fixtures/helpTopics/run-family.json`

### Boundary contracts

App: `planIntrinsicLint` is the single producer of plan-intrinsic findings. `lintPlan` and the approve transition both consume it, and `renderLintFindingRow` is the single row format, so the two never word an error differently. Approval's inputs stay the plan, its source spec and phax.json's `code` key. CLI: `PlanLintRefusedError` exits 12, like approve's other refusals.

### Test strategy

- a plan with only warnings, environment errors and a registered auditor is approved, and the auditor is not spawned — medium · example · exit 0, Approved status and the absent marker file · in-phase · ac-approve-ignores-warnings-and-environment
- approval's listed rows equal the lint report's rows filtered to errors of structure, tests, interactive and acceptance — small · metamorphic · the lint report of the same plan · in-phase
- planIntrinsicLint returns only findings of the four intrinsic checks and never the acceptance-provider error — small · example · the set of checks in its findings · in-phase
- the 0.52.0 upgrading entry names the planned-no-change failure and its recovery, reset-phase taking a skipped phase, and approve refusing plan-intrinsic errors — small · example · expected phrases in docs/upgrading.md's 0.52.0 section · in-phase · ac-upgrading-note

### Implementation order

1. Split the acceptance-provider error out.
2. Extract planIntrinsicLint and refactor lintPlan onto it, keeping lint tests green.
3. Export the row renderer.
4. The refusal error, approve's check, and the CLI mapping.
5. Help text and regeneration.
6. The upgrading entry.
7. Remove the markers and add the in-phase tests.

### Excluded scope

- Running the lint on specs.
- Approval reading phax.json beyond its `code` key, or the phax home.
- Refusing approval on files, commands, gate-profile or models errors.

### Verification

tests/integration/approveLintRefusal.test.ts passes with its markers removed. `phax plans lint` gives the same report for this plan as before the refactor.

### Expected handoff content

The `planIntrinsicLint` signature and what it returns, `acceptanceProviderFindings`, `renderLintFindingRow`, `PlanLintRefusedError` and its exit, the help paragraphs as rewritten, and the three upgrading bullets. Any change in the order of the lint's findings, with the test that pinned it. Any deviation from the planned file lists, with the reason.

### Commit subject

`feat(artifact): refuse approval of a plan with plan-intrinsic lint errors`

### Commit body

phax artifact approve now refuses, with exit 12 and before writing anything, a plan in which phax plans lint reports a structure, tests, interactive or acceptance error, listing each one in the lint's own row format and naming phax plans lint. Both commands compute these findings with one function, planIntrinsicLint, which reads only the plan and its source spec, so approval never reads the phax home or spawns a plan auditor, and warnings never block it. docs/upgrading.md gains the 0.52.0 entries for the planned-no-change failure, reset-phase taking a skipped phase and this refusal. Passes the acceptance tests frozen in phase-09 (spec run-robustness §5.7, §5.10, §5.11).
