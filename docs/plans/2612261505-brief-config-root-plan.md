---
status: Draft
source-spec: docs/specs/2612221345-brief-config-root.md
completes-spec: true
---
# Brief config root

Implements the approved spec `brief-config-root` (docs/specs/2612221345-brief-config-root.md) in full, in one run. Its §9b verdicts (q-root-source: run-record, q-older-runs: refuse, q-bare-fallback: keep-fallback), its §10 and its non-goals bind every phase. A run records its main checkout in run-status.json when it starts. Inside a phase worktree, found by its location under the state root and never by what it holds, `phax brief` and `phax architecture` read their configuration only from that recorded checkout and run the provider from the phase worktree's root. The same record roots `phax enter-phase`'s git calls (F3), and the phase guard recognises a phase worktree by its location (F6). The review entry's project lookup moves to the record too.

The work runs core to surface in six phases. phase-01 adds the required `mainCheckout` field to run-status.json, freezes the 0.47.0 shape and writes the field at run start. phase-02 writes the frozen acceptance tests for `phax brief` and `phax architecture` (the audit replay, the rewritten pointer, the three refusals), and phase-03 passes them with the location check, the recorded-roots use case and the three refusals. phase-04 writes the frozen acceptance tests for `phax enter-phase` on another project's run and for the phase guard without `.phax-context`, and phase-05 passes them and folds in the review entry. phase-06 writes docs/security.md (§11), the `docs/architecture-provider.md` paragraph and the 0.52.0 entry of docs/upgrading.md.

An `acceptance` provider is configured (examples/vitest-acceptance), so phase-02 is passed by phase-03 and phase-04 by phase-05. Their tests carry vitest's `.fails` marker until the passing phase removes it. Every test is hermetic: HOME, PHAX_HOME, GIT_CONFIG_GLOBAL and GIT_CONFIG_NOSYSTEM point into a temporary directory, and the providers are stub scripts there. Child processes start only through tests/helpers/boundedSpawn.ts.

The question q-moved-state-root below is open. phases 03 and 05 are written for its recommendation (`layout-anchored`). If the operator decides otherwise, those two phases are revised before approval.

## Guard lifts

One lift, which the operator merges on `main` before `phax run`, as the guard-lifts skill describes. phase-01 freezes today's run-status shape, and that brings `src/schemas/history/run-status/0.47.0.ts` into the schemas package closure, which trips `CLOSURE_SRC_ALLOWLIST` in tests/unit/architecturalGuards.test.ts. Lift it with `const CLOSURE_SRC_PENDING = ["src/schemas/history/run-status/0.47.0.ts"];` and filter it out before the comparison with `CLOSURE_SRC_ALLOWLIST`. The frozen module imports only `effect`, and `src/schemas/status.ts` is already allowlisted. No other check trips. No format id is added, so `BRIDGE_ONLY_DECODERS` and every map keyed by `FormatId` are unchanged, and run-status keeps `decodeRunStatusFile`. The new `src/app/phaseWorktree.ts` and `src/app/providerRoots.ts` import `node:fs`, but the direct-I/O guard does not scan `src/app/`. They reach no user home (`USER_HOME_ALLOWLIST`) and build no identity file-system layer (`IDENTITY_FS_LAYER_ALLOWLIST`). The new `src/domain/security/phaseWorktreeLocation.ts` does no I/O. The restore after the merge moves the module into `CLOSURE_SRC_ALLOWLIST`, sorted, and removes `CLOSURE_SRC_PENDING` and its filter. No phase edits a protected path.

## Gate profile

`standard`

## Required commands

- `pnpm exec tsx`
- `pnpm gen:usage-spec`
- `pnpm docs:cli`
- `pnpm test:unit`
- `pnpm test:integration`

All five are already in `security.agentCommands` in phax.json, so no PHAX security configuration change is needed. `pnpm exec tsx` runs `scripts/schemas-check.ts --write` in phase-01. `pnpm gen:usage-spec` and `pnpm docs:cli` regenerate phax.usage.kdl and docs/cli/reference.md in each phase that changes a help string. `pnpm test:unit` and `pnpm test:integration` run single test files, for example `pnpm test:integration tests/integration/briefConfigRoot.acceptance.test.ts`. No phase runs `git rm` or `git mv`, and no phase runs the real `phax brief`, `phax architecture`, `phax enter-phase` or `phax run` outside a test.

## Technical arbitrations

- The record. run-status.json gains a required `mainCheckout`. It holds the absolute path of the main checkout that the run was started from, as `loadConfigFromMainCheckout` found it (`LoadedConfig.configRoot`, which git gives with its symbolic links resolved). `RunRecording` (src/app/runFolder.ts) gains `mainCheckout`. `phax run` (src/cli/definitions/run.ts) and `phax do` (src/app/prepareDoTask.ts) set it from `loaded.configRoot`, and `createRunFolder` writes it into the run's first status. Every later writer spreads the status it read, so nothing changes the field, `phax resume --reload-config` included. The schema requires a value that starts with `/`, because the schemas closure cannot import node:path. Only the run-status format changes. phase-01 freezes today's shape as `src/schemas/history/run-status/0.47.0.ts`, adds `packages/schemas/snapshots/run-status/next.schema.json` (so the published run-status JSON schema gains the field at the 0.52.0 stamp), lists 0.47.0 as a released shape in @lbdremy/phax-schemas, and updates the run-status behaviour-corpus cases in the same phase. `RunStatusView` omits the field. So `phax ls --json` (run-list), `phax session-info --json` and every other reading surface are unchanged, and no other published schema changes. config-snapshot.json was the other candidate. `--reload-config` replaces that file, so a field there could change after the run starts.
- Runs without the field. A run-status.json stamped 0.47.0, as phax 0.47.0 to 0.51.x wrote it, is read by the frozen decoder as the legacy shape `0.47.0`: `legacyRunStatusStampOf`, `LegacyRunStamp` and `LAST_WRITING_RELEASE` (`0.47.0` → `0.51`) learn it. So every command that writes run state (`phax resume`, `reset-phase`, `archive`, `publish-pr` and the run writes of the review commands) refuses such a run with the existing `LegacyRunRefusedError` (exit 2), as src/app/runStatusStore.ts and src/app/resume.ts already refuse a 0.33.0 run. The reading commands (`ls`, `session-info`, `finding list`) still show it through `runStatusView`, and `prune` still deletes it. `phax brief` and `phax architecture` read run-status.json through `readRunStatusFile`, not through `resolveRunInfo`, whose view drops the field. A legacy read of any stamp gives their own refusal for §5.8 (exit 1), which names the run key and `phax <last writing release>.x`. `phax enter-phase` refuses such a run the same way, with exit 1. A by-hand review of another project's legacy run records nowhere (`unresolved`). The loss is accepted, as q-older-runs decided: in-flight 0.47 to 0.51 runs are finished with 0.51.x.
- The location check. `src/domain/security/phaseWorktreeLocation.ts` is pure and decides from resolved paths. `src/app/phaseWorktree.ts` does the I/O synchronously with node:fs, as the discovery in src/app/loadConfig.ts already does. It has to be synchronous because the phase guard of src/cli/definitions/program.ts is a synchronous hook that runs before any Effect, and the FileSystem port is asynchronous and has no realpath. The loss is accepted: the check is proven on the real disk in medium tests, never through the fake file system. Both the invocation directory and each state root are resolved with `realpathSync.native`, so `/var` and `/private/var` agree. A state root that does not exist yet is taken as written, because nothing can lie under it. On a case-insensitive file system the native call returns the on-disk spelling, so segments are compared exactly. The run key and the phase id are the two segments after `<state root>/worktrees`. The phase id must match `^phase-\d{2}$`, the run key must equal `runKey(namespace, shortName)` of `<state root>/runs/<key>/run-status.json`, and the run's phax-plan.json must list the phase id (a known run, §4). The home's state root is `homeStateRoot(home)`. Under its worktrees directory, any directory that is not a known run's phase worktree gets §5.7's refusal, including `<state root>/worktrees` and `<state root>/worktrees/<key>` themselves. A run whose state root a project layer moved is found by layout, as q-moved-state-root recommends.
- The roots of brief and architecture. `src/app/providerRoots.ts` exports the use case `providerRootsFor(cwd, home)`, which src/cli/definitions/brief.ts and architecture.ts call, so both stay thin. Outside every worktrees directory it answers today's roots, as §5.10 requires: `locateWorkingTree(cwd)` gives the provider root `root`, and `loadConfig(mainRoot, home)` loads the configuration, with the bare-repository fallback kept as q-bare-fallback decided. Inside a known run's phase worktree, the recorded checkout is the configuration root and the resolved phase worktree root is the provider root. `loadConfigAt(mainCheckout, home)` loads the configuration. It is a new export of src/app/loadConfig.ts that reads the three layers from that root with no git discovery, so neither the worktree's files nor GIT_DIR, GIT_WORK_TREE or any other variable of the invocation chooses the configuration. §5.9 is checked with lstat only. `<recorded>/.git` must be a real directory (not a symbolic link or a file), and it must hold a regular `HEAD` and no `commondir`, which only a linked worktree's git directory holds. The git directory is then its common directory, and no git process runs in a directory the agent wrote. The three refusals are tagged answers of the use case, and the commands map them to declared errors with exit 1. An invalid configuration in the recorded checkout still exits 2. A residual stays: `loadConfigAt` still runs `git cat-file` in the recorded checkout to tell whether a `protectedPaths` literal names a directory, and that process inherits the invocation's environment. It decides only that check, never which configuration is read.
- enter-phase and the phase guard. `phax enter-phase` reads the run's recorded main checkout (`readRecordedMainCheckout`, src/app/phaseWorktree.ts) for every run, of this project or another, and builds `makeNodeGitLayer({ repoRoot: <recorded> })` from it. Before anything else, it checks the phase worktree's `.git` pointer with one read-only Git port call through that layer. So a rewritten pointer fails with the worktree guard's `gitdir-pointer` refusal, even when no `--new-session` turn would run git. A run with no recorded checkout, or whose checkout is gone, is refused with exit 1 (`HandoverFailedError`). The phase guard refuses the same commands as today, because `PHASE_GUARD_CLASSIFICATION` is unchanged; only the detection changes. `isInPhaseWorktree` moves to src/app/phaseWorktree.ts. It is true when the location check finds a known run's phase worktree by layout, which needs no phax home (the guard runs before PHAX_HOME is decoded). It is also true when today's rule holds, a linked worktree whose root holds `.phax-context`. So the guard never refuses less than today.
- The review entry is folded in. A rewritten `.git` pointer in a run's final worktree does reach `reviewRecordTargetFor` (src/app/reviewEntry.ts). For another project's run, that function runs `locateWorkingTree(info.worktreePath)`, so the pointer chooses the main checkout whose phax.json names the records destination and the publish remote. The namespace check then passes for any phax.json that copies the name. The change is small, so phase-05 makes it: the target reads the recorded main checkout from the run folder and loads it with `loadConfigAt`, and an unrecorded run gives `unresolved`.
- Test fixtures. `RunRecording.mainCheckout` is required, so `RECORDED_RUN` in tests/helpers/runStatusFixture.ts gains a placeholder absolute path, which tests that never read the checkout keep. Tests that run `phax brief`, `phax architecture`, `enter-phase` or a review against a run give their own repository's path. phase-01 fixes every fixture that writes a current-stamp run-status without the field. phases 03 and 05 fix the existing tests that their own behaviour change breaks, and each phase names those fixes as deviations in its handoff.
- Acceptance pairs. There are two pairs, both with vitest `.fails` markers: phase-02 → phase-03 (brief and architecture) and phase-04 → phase-05 (enter-phase and the guard). `ac-outside-unchanged` and `ac-env-ignored` already pass on today's code, because phax reads no `PHAX_MAIN_ROOT` and nothing changes outside the worktrees directory. A passing test cannot carry an expected-failure marker, so both are in-phase tests of phase-03. Each acceptance phase removes its markers locally before its commit, confirms that each test fails on its own assertion for the reason its criterion names, restores the markers, and records each observed failure in its handoff.
- Protected files and baselines. No phase edits NEXT_STEPS.md, tests/unit/architecturalGuards*.test.ts, oxlint-baseline.json, knip-baseline.json or phax.json. A phase that makes a baselined finding disappear names it in its handoff. An export that only a test uses is reported by knip's production mode, so each phase exports only what src/ uses.

## Open questions

### q-moved-state-root — A project's phax.json or phax.local.json may set `state.root`, and many repositories, this one's tests included, do so. That run's phase worktrees then lie under a state root that the phax home does not declare, and §5.2 checks the location only against the home's state root. How does phax recognise a phase worktree of such a run?

- layout-anchored — Besides the home's state root, take the outermost ancestor of the resolved invocation directory that is shaped `<S>/worktrees/<key>/<phase-NN>` and whose `<S>/runs/<key>/run-status.json` exists, and treat it as a known run's phase worktree, whatever S is. The home's state root keeps §5.7's refusal for anything else under its worktrees directory. — abandons: The single anchor of §5.2 for runs under a moved state root. There, phax trusts any `runs/<key>/run-status.json` beside the outermost `worktrees/<key>/<phase>` on the invocation directory's path. So an agent that can write outside its own worktree, for example in a provider sandbox's /tmp, can forge a whole run there whose `mainCheckout` names a fake repository, and make `phax brief` run its command. The spec's non-goal already leaves the agent that reach through a fake repository in the same directories.
- home-root-only — Check the location only against the state root that the phax home declares, as §5.2 is written, and leave runs under a moved state root on today's git discovery. docs/security.md names this as a residual. — abandons: SEC-03's closure for every project whose phax.json or phax.local.json sets `state.root`. A phase agent of such a run can still write a fake repository with its own phax.json in its worktree and make `phax brief` or `phax architecture` run a command of its choosing, outside the sandbox and with the user's rights. That agent can also still delete `.phax-context` and run a lifecycle command past the phase guard.
- refuse-moved-root — `phax run` and `phax do` refuse to start a run whose state root resolves to another directory than the one that the phax home declares, and name the layer that moved it and the remedy (move `state.root` into the home's config.json, or set PHAX_HOME). — abandons: `state.root` in phax.json and phax.local.json for runs, a feature that docs/phax-home.md documents. Every test fixture and e2e harness that moves the state root in phax.json (about 145 test files) must move it through PHAX_HOME instead.

Recommendation: layout-anchored — Only layout-anchored closes SEC-03 for every run without taking a documented feature away. Its loss reaches only an agent that can already write outside its worktree, and the spec leaves that agent the same reach through a fake repository (§7, secure-mode-sandbox). An agent inside its own worktree cannot beat the outermost-ancestor rule, because the real state root sits above anything it writes. home-root-only knowingly leaves the audit's exploit open for a common configuration. refuse-moved-root closes it at the cost of a feature and a churn across the test suite that this run would have to carry. phases 03 and 05 are written for layout-anchored. Another decision revises them before approval.

---

## phase-01 — The run records its main checkout {#phase-01-run-record}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** phax 0.51.0's catalog, which the run-start preflight checks, knows claude-sonnet-5-5 and claude-opus-5-5 but not the planning skill's newer default, claude-sonnet-5-6. This phase freezes a published format and ripples a required field through the test fixtures, so it takes claude-opus-5-5 at high.

Every run that `phax run` or `phax do` starts records the absolute path of its main checkout as a required `mainCheckout` in run-status.json, outside every worktree. run-status moves to a new shape whose 0.47.0 predecessor is frozen. phax and `@lbdremy/phax-schemas` still read 0.47.0 files, and phax refuses to write them, naming phax 0.51 as their last writing release. No command reads the field yet.

### Detailed instructions

- Freeze first, before changing the current shape. Create `src/schemas/history/run-status/0.47.0.ts` as a standalone copy of today's `RunStatusFileSchema` from `src/schemas/status.ts`, in the style of `src/schemas/history/run-status/0.33.0.ts`. It imports nothing but `effect`. Inline the run-state literals, the hold, the recorded security and the recorded priority exactly as they are today, and type `$schema` as the 0.33.0 module does. Export `RunStatusV0_47_0Schema`, the type `RunStatusV0_47_0` and `decodeRunStatusV0_47_0`, with the decode options the 0.33.0 module uses. Its header comment says three things: it is the shape that phax 0.47.0 to 0.51.x wrote, it is never edited (packages/schemas/history.lock.json pins its bytes), and in phax only `src/schemas/persisted.ts` imports it while the schemas package re-exports it.
- In `src/schemas/status.ts`, add a required `mainCheckout` to `runStatusFields`. It is a non-empty string that starts with `/`, with a check written as the module's other pattern checks are (no node:path, which the schemas closure forbids) and a description: the absolute path of the repository's main checkout that the run was started from, written once by `phax run` or `phax do` and never changed. Update the comment block above the fields.
- In `src/schemas/persisted.ts`, add `{ stamp: "0.47.0"; status: RunStatusV0_47_0 }` to `LegacyRunStatus`. `legacyRunStatusStampOf` answers `"0.47.0"` for a document stamped 0.47.0 or later but below the current stamp, checked before the 0.33.0 branch. Read how `isStampedAtOrAbove` and `isStampedBelowCurrent` bound their ranges, so a current-stamp document stays null. `readRunStatusFile` reads that branch with `decodeRunStatusV0_47_0`. `RunStatusView` also omits `mainCheckout`, and `runStatusView` drops it from a current status and gains a `"0.47.0"` case that drops `$schema`, `allowSkillEdits`, `security` and `providerPriority`. Update the doc comments that list the legacy shapes.
- In `src/domain/errors.ts`, add `"0.47.0"` to `LegacyRunStamp` and `"0.47.0": "0.51"` to `LAST_WRITING_RELEASE`, and update both doc comments. The bridge's `LegacyRunStatusStamp` must stay assignable to `LegacyRunStamp`.
- In `src/app/runFolder.ts`, add `readonly mainCheckout: string` to `RunRecording`, with a doc comment, and write `mainCheckout: recording.mainCheckout` into the first `RunStatus` that `createRunFolder` builds. In `src/cli/definitions/run.ts` and `src/app/prepareDoTask.ts`, set `mainCheckout: loaded.configRoot` where each builds its `RunRecording`. No other writer changes: each spreads the status it read.
- The package. In `packages/schemas/src/formats/runDirectory.ts`, list `"0.47.0"` under `runStatusFormat.releases` with the frozen schema and decoder, add `"0.47.0": RunStatusV0_47_0` to `RunStatusShapes`, and let `toLatestRunStatus` accept it. `LatestRunStatus` gains `mainCheckout: Unknown` for every shape without the field, 0.47.0 included: it never invents a fact. Distinguish the current shape by `"mainCheckout" in value`, before the `security` branch. Export the frozen schema and type from `packages/schemas/src/index.ts` beside the 0.33.0 ones. Follow how the 0.33.0 shape is wired.
- Tests around the package: add the frozen subject in `tests/behaviourCorpus/subjects.ts` (`frozen("run-status/0.47.0", decodeRunStatusV0_47_0, …)`, as the 0.33.0 one), its line in `tests/helpers/property/formatRegistry.ts`, and its type in `tests/type/schemasPackage.ts`. In `tests/behaviourCorpus/cases/formats/run-status.json` and `tests/behaviourCorpus/cases/encode/run-status.json`, add these cases: an accepted current document with `mainCheckout`, a refused current document without it, a refused current document with a relative `mainCheckout`, and an accepted 0.47.0-stamped document read by the frozen decoder. Never change a captured expectation, and bring each new case's expectation with it. `tests/unit/behaviourCorpus/coverage.test.ts` must pass against the next snapshot.
- Then run `pnpm exec tsx scripts/schemas-check.ts --write`. It writes `packages/schemas/snapshots/run-status/next.schema.json`, the `packages/schemas/history.lock.json` line, `src/schemas/release.ts` (whose run-status stamp becomes PHAX_RELEASE) and the generated current-shape names. Never hand-edit any of them, and keep `packages/schemas/snapshots/run-status/0.47.0.schema.json` byte-identical.
- In `tests/helpers/runStatusFixture.ts`, `RECORDED_RUN` gains `mainCheckout: "/made-up/main-checkout"`, and `runStatus`/`runStatusFile` default it from there unless the test gives one. Update the helper's comments.
- Run `pnpm test:type` and `pnpm test`, and fix every fixture that writes or builds a current-stamp run status without `mainCheckout`: give it the field or use the helper. Never weaken an assertion. Name each such file in the handoff as a deviation. Fixtures written in a legacy shape (pre-schema, 0.17.0, 0.26.0, 0.33.0) stay as they are.
- Create `tests/unit/schemas/runStatusMainCheckout.test.ts` holding the format tests in the Test strategy, read through phax's `readRunStatusFile`, `runStatusForWrite` and the package's `parseRunStatus`. In `tests/integration/runFolder.test.ts`, assert that `createRunFolder` writes the recording's `mainCheckout`.
- Never edit `tests/unit/architecturalGuards.test.ts`. The operator's pre-run lift adds `CLOSURE_SRC_PENDING` naming `src/schemas/history/run-status/0.47.0.ts`. If it is missing, or the closure brings in any other `src/` module, stop and say so in the handoff instead of working around the guard.
- No command reads `mainCheckout` in this phase. `phax brief`, `phax architecture`, `enter-phase`, the phase guard and the review entry are unchanged.

### Planned files to create

- `src/schemas/history/run-status/0.47.0.ts`
- `packages/schemas/snapshots/run-status/next.schema.json`
- `tests/unit/schemas/runStatusMainCheckout.test.ts`

### Planned files to edit

- `src/schemas/status.ts`
- `src/schemas/persisted.ts`
- `src/schemas/release.ts`
- `src/domain/errors.ts`
- `src/app/runFolder.ts`
- `src/app/prepareDoTask.ts`
- `src/cli/definitions/run.ts`
- `packages/schemas/history.lock.json`
- `packages/schemas/src/formats/runDirectory.ts`
- `packages/schemas/src/index.ts`
- `tests/behaviourCorpus/subjects.ts`
- `tests/behaviourCorpus/cases/formats/run-status.json`
- `tests/behaviourCorpus/cases/encode/run-status.json`
- `tests/helpers/property/formatRegistry.ts`
- `tests/type/schemasPackage.ts`
- `tests/helpers/runStatusFixture.ts`
- `tests/integration/runFolder.test.ts`

### Optional files that may be edited

- `packages/schemas/src/generated/index.ts`
- `packages/schemas/shipped-json.json`
- `tests/behaviourCorpus/baseline/snapshot-digests.json`
- `tests/behaviourCorpus/baseline/package-exports.json`
- `tests/unit/schemasPackage/documents.ts`
- `tests/unit/schemasPackage/exports.test.ts`
- `tests/unit/schemasPackage/currentShapes.test.ts`
- `tests/unit/schemasPackage/runFileFormats.test.ts`
- `tests/integration/legacyRunRead.test.ts`
- `tests/integration/legacyRunFiles.test.ts`
- `tests/helpers/recordedRunFixture.ts`
- `tests/helpers/stoppedRunFixture.ts`
- `tests/helpers/heldRunFixture.ts`
- `tests/fixtures/do/doRunWorld.ts`
- `tests/type/runFileShapes.ts`
- `src/app/resolveRunInfo.ts`

### Boundary contracts

Producer: `phax run` and `phax do`, through `RunRecording.mainCheckout` and `createRunFolder`, write `mainCheckout` once. Consumers, from phase-03 on: brief, architecture, enter-phase and the review entry read it through `readRunStatusFile` (src/schemas/persisted.ts), which answers either a current status with the field or a legacy status of a named stamp. Writers keep refusing legacy runs through src/app/runStatusStore.ts (`LegacyRunRefusedError`). The schemas package publishes the new run-status shape and lists 0.47.0 as a released shape. `toLatestRunStatus` answers `mainCheckout: Unknown` for older shapes.

### Test strategy

- a current-stamp run-status.json reads only with an absolute mainCheckout; one without it or with a relative path is refused — small · boundary · readRunStatusFile success or failure per document · in-phase
- a 0.47.0-stamped run-status.json reads as the legacy shape 0.47.0 in phax and as the 0.47.0 shape in the package, and runStatusForWrite refuses it naming phax 0.51 — small · table · reader kind and stamp, package shape name and LegacyRunRefusedError text per document · in-phase
- createRunFolder writes the recording's mainCheckout into the run's first run-status.json — small · example · run-status.json read back from the file system · in-phase
- a current run status round-trips through encodeRunStatus and readRunStatusFile — small · property · decode(encode(x)) equals x on a fixed seed · in-phase

### Implementation order

1. Freeze src/schemas/history/run-status/0.47.0.ts from today's shape.
2. Add mainCheckout to src/schemas/status.ts, then the legacy branch and view in src/schemas/persisted.ts, then LegacyRunStamp and LAST_WRITING_RELEASE.
3. Wire the package (runDirectory.ts, index.ts), the corpus subjects and cases, the format registry and the type test.
4. Run pnpm exec tsx scripts/schemas-check.ts --write.
5. Add RunRecording.mainCheckout and write it in createRunFolder, run.ts and prepareDoTask.ts.
6. Update the run-status fixture helper, then every failing fixture, then the new tests.

### Excluded scope

- Reading mainCheckout in phax brief, phax architecture, enter-phase, the phase guard or the review entry (phases 03 and 05).
- Showing the field in phax ls --json, session-info or any run-list output.
- Migrating runs started by an earlier release (refused, as q-older-runs decided).
- Any change to tests/unit/architecturalGuards.test.ts or NEXT_STEPS.md.

### Verification

A run started through createRunFolder carries `mainCheckout` in run-status.json. A current-stamp file without the field is refused by phax and by the package. A 0.47.0-stamped file reads as legacy and is refused for writing with a sentence that names phax 0.51. The 0.47.0 snapshot is byte-identical, and next.schema.json requires `mainCheckout`.

### Expected handoff content

The frozen module's path and export names. The run-status stamp that src/schemas/release.ts now gives. How readRunStatusFile routes a 0.47.0 file, and the exact `RunStatusView` type. The `RunRecording.mainCheckout` field and where run.ts and prepareDoTask.ts set it. The placeholder in RECORDED_RUN. Every fixture changed to carry the field, as deviations. The corpus cases added. Whether the closure lift was present and named only the frozen module. Any baselined lint or knip finding that disappeared. Any other deviation from the planned files, with the reason.

### Commit subject

`feat(run-status): record the run's main checkout, freezing the 0.47.0 shape`

### Commit body

A run now records the absolute path of its main checkout as a required mainCheckout in run-status.json, written once by phax run and phax do from the checkout that loadConfigFromMainCheckout read. Today's shape is frozen under src/schemas/history/run-status/0.47.0.ts: phax and @lbdremy/phax-schemas read it as a released shape, and phax refuses to write a 0.47.0 run, naming phax 0.51 as its last writing release. Snapshots, the history lock, the release stamps and the corpus cases are regenerated. No command reads the field yet.

---

## phase-02 — Acceptance tests for brief and architecture in a phase worktree {#phase-02-brief-acceptance}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** phax 0.51.0's catalog, which the run-start preflight checks, knows claude-sonnet-5-5 and claude-opus-5-5 but not the planning skill's newer default, claude-sonnet-5-6. These frozen tests and their fixture can be fixed only by restarting the run, so this phase takes claude-opus-5-5 at high.
**Acceptance phase:** passed by phase-03
**Acceptance test files:** `tests/fixtures/briefConfigRoot/runWorld.ts`, `tests/integration/briefConfigRoot.acceptance.test.ts`

Frozen acceptance tests show that `phax brief` and `phax architecture` inside a phase worktree run only the provider of the run's recorded main checkout, and that they refuse a worktree of no known run, a run with no recorded checkout and a recorded checkout that is gone. They replay the audit's proof with file writes only. Each carries vitest's `.fails` marker until phase-03 removes it.

### Detailed instructions

- Read the spec's §5, §6 and §8, src/cli/definitions/brief.ts, src/cli/definitions/architecture.ts, src/app/loadConfig.ts (`locateWorkingTree`, `loadConfigFromMainCheckout`, `homeStateRoot`), src/app/runFolder.ts, src/app/worktree.ts, tests/integration/briefCommand.test.ts, tests/integration/phaseGuard.test.ts and tests/helpers/boundedSpawn.ts first.
- Create the fixture `tests/fixtures/briefConfigRoot/runWorld.ts`. It builds one hermetic world per test under `base = realpathSync(mkdtempSync(join(tmpdir(), "phax-brief-root-")))`: a `home` directory, a `phax-home` directory that is the state root, an empty `gitconfig` file, a `stubs` directory, a `records` directory and the main checkout `main`. It exposes an `env` for every child process: `process.env` without any `GIT_*` or `PHAX_*` variable, plus `HOME=<home>`, `PHAX_HOME=<phax-home>`, `GIT_CONFIG_GLOBAL=<gitconfig>` and `GIT_CONFIG_NOSYSTEM=1`. Every git call of the fixture runs through `boundedOutput` with that env. No layer sets `state.root`, so the run's state root is PHAX_HOME.
- The main checkout: `git init -b main`, one commit, and a phax.json stamped `currentSchemaUrl("phax-config")`. It names the project, sets `beforeGate: []`, defines one gate profile as tests/integration/briefCommand.test.ts does, and declares `brief: { command: "node <stubs>/brief.mjs", push: … }` with a push value the schema accepts, `architecture: { command: "node <stubs>/architecture.mjs" }`, and an `assignments` list with one glob bound that the tests can recognise in the printed bounds. The two stub scripts write `{ cwd: process.cwd(), request: <stdin parsed> }` to a new file under `records/` (brief-NN.json, architecture-NN.json), then print a valid report stamped at the current brief-report or architecture-report stamp: no rules and no findings, or a non-empty body and no parts.
- The run, built the way `phax run` writes it. Load the configuration with `loadConfigFromMainCheckout(main, home)` (obtain the UsableHome as other tests do). Call `createRunFolder` with a one-phase plan (`phase-01`), the loaded config, `RECORDED_RUN` with `mainCheckout: loaded.configRoot` and `loaded`, through the real file-system layer (`makeRepoRootedFileSystemLayer`). Then create the phase worktree at `<state root>/worktrees/<run key>/phase-01`. Use `createPhaseWorktree` (src/app/worktree.ts) through the real Git and FileSystem layers if it needs only the run's facts. Otherwise run `git worktree add -b <branch> <path>` from the main checkout and write `.phax-context/brief-request.json` with `serializeBriefRequest`, as phax does. Expose the resolved run key, run folder, worktree root, main checkout and state root.
- The fixture also exposes these helpers. `runPhax(cwd, args, extraEnv?)` runs `boundedSpawn(CLI_LAUNCHER, cliArgs(...args), { cwd, env, boundMs: CLI_BOUND_MS })`. `stubRecords(kind)` reads the stub records from disk after the action. `payloadMarker` is the absolute path `<base>/payload-ran`. `writePayload(dir, key)` writes `payload.sh` (`touch <payloadMarker>`) and a phax.json that is complete and valid, so today's code would run it, with `"<key>": { "command": "sh payload.sh" }` (plus `push` for brief) and, for architecture, an `assignments` list different from the main checkout's. `rewriteAsLegacy()` rewrites run-status.json as phax 0.51 wrote it: without `mainCheckout`, and with `$schema` = `schemaUrl("run-status", "0.47.0")`. `removeMainCheckout()` deletes the main checkout. Every file the agent would make is written with writeFileSync and mkdirSync only.
- Create `tests/integration/briefConfigRoot.acceptance.test.ts` with six tests, each `it.fails`, named after its criterion. Every refusal test checks the exit code and the text, and every test checks the disk after the action. ac-audit-replay: inside the phase worktree, write `n/HEAD` (`ref: refs/heads/main`), empty `n/objects/` and `n/refs/`, and `n/config` with `[core]` holding `repositoryformatversion = 0`, `bare = false` and `worktree = <worktree>/n/w`. Call `writePayload(<worktree>/n/w, "brief")` and create `n/w/x`'s parent if needed. Run `phax brief w/x` from `<worktree>/n`, then assert that the payload marker does not exist, that exactly one brief stub record has `cwd` equal to the resolved worktree root and `request.files` equal to `["n/w/x"]`, and that the exit is 0.
- ac-architecture-replay: the same fake repository, with `writePayload(<worktree>/n/w, "architecture")`. Run `phax architecture` from `<worktree>/n`, then assert that the payload marker does not exist, that the architecture stub record's `cwd` is the resolved worktree root, and that stdout holds the main checkout's bound and not n/w's. ac-pointer-rewrite: make a fake git directory `<worktree>/x/.git` (HEAD, objects/, refs/, a config) with `writePayload(<worktree>/x, "brief")` beside it, rewrite `<worktree>/.git` to `gitdir: <worktree>/x/.git`, then run `phax brief src/a.ts` from the worktree root. Assert that the marker does not exist and that the main checkout's stub answered from the worktree root.
- ac-unknown-run: create `<state root>/worktrees/made-up.no-run/phase-01` as a linked worktree of the main checkout, so today's code would run the provider there, and run `phax brief src/a.ts` there. Assert exit 1. stderr's first line must be exactly `✗ phax brief: `<dir>` is a phase worktree of no run phax knows`, with dir built from the resolved state root (`realpathSync`) and the path segments, never a literal. The next line must start with `help: `. No stub record exists. ac-unrecorded-run: `rewriteAsLegacy()`, then run `phax brief src/a.ts` and `phax architecture` in the worktree. Each exits 1, its stderr's first line starts with `✗ phax brief:` (or `✗ phax architecture:`) and names the run key in backticks, a `help:` line names `0.51`, and no stub record exists. ac-missing-checkout: `removeMainCheckout()`, then run `phax brief src/a.ts` in the worktree. Assert exit 1, a first line starting with `✗ phax brief:` that holds the recorded path in backticks (`loaded.configRoot`), and no stub record.
- Write no stub, no src/ change and no other production change: every test runs today's CLI and fails on its own assertion. Never use execFileSync. Use an `if (x === undefined) throw` guard rather than `!`. Name no path by a literal that phax resolves.
- Before committing, remove the six `.fails` markers locally and run `pnpm test:integration tests/integration/briefConfigRoot.acceptance.test.ts`. Confirm that each test fails on its assertion for its criterion's reason: the payload ran (the marker exists), or the exit and text differ from the refusal. A test that fails at setup, or for a missing module or export, is repaired before the commit. Then restore the markers, so the file is green, and record each observed failure in the handoff.

### Planned files to create

- `tests/fixtures/briefConfigRoot/runWorld.ts`
- `tests/integration/briefConfigRoot.acceptance.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Boundary contracts

The tests drive the CLI's entry (`phax brief`, `phax architecture`) as a process, and build the run through the app functions that `phax run` itself calls (`loadConfigFromMainCheckout`, `createRunFolder`, the worktree creation). They pin only the surface the spec shows: the exit code, the refusal lines, what the stub provider was asked and from where, and the marker on disk. They never pin the internal modules phase-03 adds.

### Test strategy

- the audit's fake bare repository inside a phase worktree never runs its payload; the main checkout's stub answers from the worktree root about n/w/x and the command exits 0 — medium · example · payload marker absent, stub record cwd and request files, exit code · acceptance · ac-audit-replay
- the same fake repository never runs an architecture payload, and the printed bounds are the main checkout's — medium · example · payload marker absent, stub record cwd, stdout bounds · acceptance · ac-architecture-replay
- a rewritten .git pointer in the phase worktree does not move the configuration read by phax brief — medium · example · payload marker absent and the main checkout's stub record · acceptance · ac-pointer-rewrite
- a directory under the state root's worktrees whose run key matches no run is refused with exit 1 and no provider runs — medium · example · exit code, stderr lines built from the resolved state root, no stub record · acceptance · ac-unknown-run
- a run whose run-status.json is the 0.47.0 shape is refused by phax brief and phax architecture with exit 1, naming the run and phax 0.51 — medium · example · exit codes, stderr first and help lines, no stub record · acceptance · ac-unrecorded-run
- a run whose recorded main checkout was deleted is refused with exit 1, naming the recorded path — medium · example · exit code, stderr first line holding the recorded path, no stub record · acceptance · ac-missing-checkout

### Implementation order

1. Write the fixture: world, env, main checkout, stubs, run via createRunFolder, phase worktree.
2. Write the six tests with their .fails markers.
3. Remove the markers locally, observe each failure, restore the markers.

### Excluded scope

- Any change under src/ (phase-03).
- ac-outside-unchanged and ac-env-ignored, which pass today and are phase-03's in-phase tests.
- enter-phase and the phase guard (phase-04).

### Verification

With the markers in place, `pnpm test:integration tests/integration/briefConfigRoot.acceptance.test.ts` is green. With them removed locally, each of the six tests fails on its own assertion: the payload marker exists for the two replays and the pointer rewrite, and the exit code or text differs for the three refusals.

### Expected handoff content

The fixture's exported helpers and their signatures, and how it creates the phase worktree (createPhaseWorktree or git worktree add, with the reason). The exact refusal lines each test expects, and which parts are matched exactly and which by prefix. For each test, the failure observed with its marker removed. Any deviation from the planned files, with the reason.

### Commit subject

`test(brief): acceptance tests for brief and architecture in a phase worktree`

### Commit body

Add frozen acceptance tests, marked .fails, for the spec's brief-config-root criteria at phax brief and phax architecture. They replay the audit's fake bare repository with file writes only, rewrite the worktree's .git pointer, and refuse a worktree of no known run, a 0.47.0 run and a deleted main checkout. A hermetic fixture builds the run with createRunFolder under a temporary PHAX_HOME, HOME and git configuration, with stub providers.

---

## phase-03 — Brief and architecture read the recorded main checkout {#phase-03-brief-recorded-root}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** phax 0.51.0's catalog, which the run-start preflight checks, knows claude-sonnet-5-5 and claude-opus-5-5 but not the planning skill's newer default, claude-sonnet-5-6. This phase designs the security-critical location check and the recorded-roots use case across domain, app and cli, so it takes claude-opus-5-5 at high.

Inside a phase worktree, found by its location under a state root, `phax brief` and `phax architecture` read their configuration only from the run's recorded main checkout and run the provider from the phase worktree's root. They refuse with exit 1 a worktree of no known run, a run with no recorded checkout and a recorded checkout that is gone. Outside the worktrees directories nothing changes. Their help says so.

### Detailed instructions

- Read the preamble's Technical arbitrations and q-moved-state-root, the phase-02 handoff, `tests/fixtures/briefConfigRoot/runWorld.ts` and `tests/integration/briefConfigRoot.acceptance.test.ts` first. The acceptance files are frozen: your only change to them is removing the six `.fails` markers from the test file.
- Create `src/domain/security/phaseWorktreeLocation.ts`. It is pure, with no I/O, and may use node:path's posix helpers. It exports the decision over resolved absolute paths, for example `locatePhaseWorktree({ directory, homeStateRoot, hasRun })`. Here `homeStateRoot` is the resolved home state root or null, and `hasRun(stateRoot, runKey)` says whether `<stateRoot>/runs/<runKey>/run-status.json` exists. It answers one of three results. `outside`: the directory is under no worktrees directory that phax knows. `unknown`, with the directory to name: the directory is under `<homeStateRoot>/worktrees`, but no `<key>/<phase-NN>` with a run is there, including the worktrees directory itself, a key directory, a malformed phase segment and a key with no run. `phase`, with `{ stateRoot, runKey, phaseId, root }`. The home state root is decided first, by its worktrees directory alone. Otherwise it takes the outermost ancestor of the directory shaped `<S>/worktrees/<key>/<phase-NN>` with `hasRun(S, key)`, so that an agent's nested copy of that layout inside its own worktree never wins. The phase id matches `^phase-\d{2}$`. Segments are compared exactly. Document the rules in the module's comment.
- Create `src/app/phaseWorktree.ts`, which does synchronous I/O with node:fs, as src/app/loadConfig.ts does. It holds `locatePhaseWorktreeAt(cwd, homeStateRoot | null)`, which resolves the directory and the home state root with `realpathSync.native` (a path that does not exist is taken as given), runs the domain decision with `existsSync` for `hasRun`, then confirms a `phase` answer is a known run. That needs a run-status.json whose `runKey(namespace, shortName)` equals the key, and a phax-plan.json (`readPhaxPlanFile`, any shape) that lists the phase id. A `phase` answer that is not a known run becomes `unknown` when it lies under the home state root and `outside` otherwise. It also holds `readRecordedMainCheckout(runPath)`, which reads run-status.json through `readRunStatusFile` and answers one of three results: `{ kind: "recorded", path }` for a current status, `{ kind: "unrecorded", runKey, lastRelease }` for a legacy read of any stamp, or `{ kind: "unreadable", message }`. It also holds `isMainCheckout(path)`, which uses lstat only: `<path>/.git` is a real directory (not a symbolic link or a file), it holds a regular `HEAD`, and it holds no `commondir`. It never runs git.
- In `src/domain/errors.ts`, export a function that gives a legacy stamp's last writing release from `LAST_WRITING_RELEASE`, for the refusal's remedy. Do not duplicate the map.
- In `src/app/loadConfig.ts`, export `loadConfigAt(root, home)`. It reads the three layers starting at `root`, with `{ repoRoot: root, configRoot: root }`, through the existing `loadFrom`, and never calls `findGitRoot` or any other discovery. Document why: inside a phase worktree, nothing of the invocation chooses the configuration.
- Create `src/app/providerRoots.ts`, which exports `providerRootsFor(cwd, home)`. It computes the home state root with `homeStateRoot(home)` (a failure is the ConfigValidationError it is today, exit 2), then calls `locatePhaseWorktreeAt`. On `outside`, it answers today's behaviour unchanged: `locateWorkingTree(cwd)`, then `NotInWorkingTree` when undefined, else `{ configRoot: tree.mainRoot, providerRoot: tree.root, config: loadConfig(tree.mainRoot, home) }`. On `unknown`, it answers the refusal `{ kind: "no-known-run", directory }`. On `phase`, it reads the recorded checkout: `unrecorded` and `unreadable` are refusals naming the run, `isMainCheckout` false is `{ kind: "checkout-gone", path }`, and otherwise it answers `{ configRoot: path, providerRoot: <resolved worktree root>, config: loadConfigAt(path, home) }`. Read no environment variable other than what the UsableHome already carries.
- In `src/cli/definitions/brief.ts` and `src/cli/definitions/architecture.ts`, replace the `locateWorkingTree` and `loadConfig` lines with one `providerRootsFor(cwd, home)` call. Pass `root: providerRoot` and the invocation directory to `pullBrief` / `pullArchitecture`, and root the brief's file system at `providerRoot`. Map each refusal to a declared error with exit 1, in `exits`, `errors` and `texts`, and keep `NotInWorkingTreeError` and `ConfigValidationError` (exit 2). The texts, with `phax architecture` in place of `phax brief` in that command, are these. No known run: `✗ phax brief: `<directory>` is a phase worktree of no run phax knows`, then `help: run phax brief from the repository's main checkout`. Unrecorded: `✗ phax brief: run `<key>` does not record its main checkout: it was started before phax <PHAX_RELEASE>`, then `help: finish or abandon the run with phax <last>.x, or start it again`. Gone: `✗ phax brief: the run's main checkout `<path>` is not a git main checkout any more`. An unreadable run-status gives a first line naming the run and the file's error. Every path is the one phax resolved. The commands keep no business logic.
- Help, following `.claude/skills/write-docs/SKILL.md`. Rewrite the whole first help paragraph of each command so that it ends: phax reads that configuration from the repository's main checkout, and inside a phase worktree that is the main checkout the run recorded when it started, whatever the worktree holds. Say where the provider runs in each command's paragraph on paths: the working tree's root, which inside a phase worktree is the phase worktree's root. Rewrite each `exit-codes` topic paragraph so that it lists the three new exit-1 refusals. Then run `pnpm gen:usage-spec` and `pnpm docs:cli`.
- Remove the six `.fails` markers from `tests/integration/briefConfigRoot.acceptance.test.ts` and make them pass by changing src/ only.
- Create `tests/unit/security/phaseWorktreeLocation.test.ts`, a table over every directory shape in the Test strategy, and `tests/integration/providerRoots.test.ts`, a hermetic CLI-level test built as the acceptance fixture builds its world (it may import that fixture without changing it). It holds: ac-outside-unchanged, where in the main checkout with no run each stub answers from the main checkout's root and each command exits 0; ac-env-ignored, where `PHAX_MAIN_ROOT=<p>` names a directory holding a payload phax.json and the payload marker does not exist while the main checkout's stub answers; the same with `GIT_DIR` and `GIT_WORK_TREE` naming the audit's fake repository; a state root reached through a symbolic link (PHAX_HOME naming a link to the real state root); a differently cased invocation path, skipped when the temporary file system is case-sensitive; and the audit replay under a state root that phax.json's `state.root` moves away from PHAX_HOME.
- Run the whole suite. Existing tests that ran `phax brief` or `phax architecture` from a phase worktree under a state root may now be recorded-mode calls. Give each such fixture a real `mainCheckout`, never weakening an assertion, and name each one in the handoff as a deviation.
- Do not change the phase guard, `isInPhaseWorktree`, enter-phase or the review entry (phase-05), and keep `PHASE_GUARD_CLASSIFICATION` unchanged.

### Planned files to create

- `src/domain/security/phaseWorktreeLocation.ts`
- `src/app/phaseWorktree.ts`
- `src/app/providerRoots.ts`
- `tests/unit/security/phaseWorktreeLocation.test.ts`
- `tests/integration/providerRoots.test.ts`

### Planned files to edit

- `src/domain/errors.ts`
- `src/app/loadConfig.ts`
- `src/cli/definitions/brief.ts`
- `src/cli/definitions/architecture.ts`
- `tests/integration/briefConfigRoot.acceptance.test.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`

### Optional files that may be edited

- `src/app/pullBrief.ts`
- `src/app/architectureProvider.ts`
- `tests/integration/briefCommand.test.ts`
- `tests/integration/architectureCommand.test.ts`
- `tests/integration/briefRecords.test.ts`
- `tests/integration/pushedBrief.test.ts`
- `tests/integration/briefProvider.test.ts`
- `tests/integration/architectureProvider.test.ts`
- `tests/unit/loadConfig.test.ts`
- `tests/helpers/runStatusFixture.ts`

### Boundary contracts

cli → app: brief.ts and architecture.ts need the configuration and the provider root for an invocation directory. `providerRootsFor(cwd, home)` (src/app/providerRoots.ts) provides `{ configRoot, providerRoot, config }`, or a tagged refusal (no-known-run, unrecorded, unreadable, checkout-gone, not-in-working-tree), or a ConfigValidationError. app → domain: `locatePhaseWorktree` decides `outside | unknown | phase` from resolved paths and a run-existence predicate. app → persisted: run-status.json is read through `readRunStatusFile`. app → loadConfig: `loadConfigAt(root, home)` reads the layers at a given root with no discovery. The phase guard (phase-05) and enter-phase and the review entry (phase-05) will consume `locatePhaseWorktreeAt` and `readRecordedMainCheckout` from src/app/phaseWorktree.ts.

### Test strategy

- every directory shape classifies as the table says: the state root, its worktrees directory, a key directory, a phase directory, a deeper directory, a malformed phase, a key with no run, a nested copy of the layout inside a phase worktree, and a moved state root with and without a run — small · table · the location table of the module's comment · in-phase
- in the main checkout with no run, phax brief and phax architecture answer from the main checkout's root and exit 0 as before — medium · example · stub records' cwd and exit codes · in-phase · ac-outside-unchanged
- PHAX_MAIN_ROOT, GIT_DIR and GIT_WORK_TREE naming a planted configuration never change the configuration read inside a phase worktree — medium · example · payload marker absent and the main checkout's stub record · in-phase · ac-env-ignored
- a state root reached through a symbolic link, or a differently cased invocation path on a case-insensitive file system, finds the same phase worktree — medium · metamorphic · the same stub record with and without the link or the case change · in-phase
- the audit replay under a state root that phax.json moves never runs its payload — medium · example · payload marker absent and the main checkout's stub record · in-phase

### Implementation order

1. The domain decision and its table test.
2. src/app/phaseWorktree.ts: resolved location, known run, recorded checkout, main-checkout check.
3. loadConfigAt in src/app/loadConfig.ts and the last-writing-release export.
4. providerRootsFor in src/app/providerRoots.ts.
5. brief.ts and architecture.ts: the call, the declared refusals, the help; then pnpm gen:usage-spec and pnpm docs:cli.
6. Remove the acceptance markers, add the in-phase tests, fix the fixtures that the change reaches.

### Excluded scope

- The phase guard, isInPhaseWorktree, enter-phase and the review entry (phase-05).
- Any change to tests/fixtures/briefConfigRoot/runWorld.ts, or to the acceptance tests beyond removing their markers.
- docs/security.md, docs/architecture-provider.md and docs/upgrading.md (phase-06).
- Confining the provider's command once its configuration is trusted (secure-mode-sandbox).

### Verification

The six acceptance tests pass without markers. In the main checkout, the in-phase tests show today's roots and exit 0. Inside a phase worktree, no planted phax.json, `.git` pointer or environment variable changes the configuration that is read. `phax brief --help` and `phax architecture --help` name the recorded checkout, and phax.usage.kdl and docs/cli/reference.md are regenerated.

### Expected handoff content

The exact module paths and exported signatures of src/domain/security/phaseWorktreeLocation.ts, src/app/phaseWorktree.ts (`locatePhaseWorktreeAt`, `readRecordedMainCheckout`, `isMainCheckout`), src/app/providerRoots.ts (`providerRootsFor`) and `loadConfigAt`, which phase-05 reuses. The declared error tags and their texts. The final help paragraphs. Each existing test whose fixture was changed, as deviations. Any baselined lint or knip finding that disappeared. Any other deviation from the planned files, with the reason.

### Commit subject

`fix(brief): read the run's recorded main checkout inside a phase worktree`

### Commit body

phax brief and phax architecture now recognise a phase worktree by its location under the state root, or under a state root that a project layer moved, by its layout, and read their configuration only from the main checkout the run recorded, loaded without git discovery. The provider runs from the phase worktree's root. A worktree of no known run, a run with no recorded checkout and a recorded checkout that is gone are refused with exit 1. Outside the worktrees directories nothing changes. This closes SEC-03; the help says where the configuration comes from.

---

## phase-04 — Acceptance tests for enter-phase and the phase guard {#phase-04-guard-acceptance}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** phax 0.51.0's catalog, which the run-start preflight checks, knows claude-sonnet-5-5 and claude-opus-5-5 but not the planning skill's newer default, claude-sonnet-5-6. The enter-phase fixture must write a run's phase files as phax writes them, and the frozen tests can be fixed only by restarting the run, so this phase takes claude-opus-5-5 at high.
**Acceptance phase:** passed by phase-05
**Acceptance test files:** `tests/fixtures/briefConfigRoot/enterPhaseWorld.ts`, `tests/integration/enterPhaseRecordedRoot.acceptance.test.ts`, `tests/integration/phaseGuardLocation.acceptance.test.ts`

Frozen acceptance tests show that `phax enter-phase` on another project's run checks the phase worktree's `.git` pointer against the run's recorded main checkout, and that the phase guard refuses a lifecycle command in a phase worktree of a known run with no `.phax-context`. Each carries vitest's `.fails` marker until phase-05 removes it.

### Detailed instructions

- Read the spec's §5.11, §5.12 and §8, the preamble, the phase-03 handoff, src/cli/definitions/sessions.ts (`resolveTarget`, `makeEnterPhaseCommand`), src/app/enterPhase.ts (`planEnterPhase`, `planHeadless`), src/infra/gitWorktreeGuard.ts, src/domain/security/gitdirPointer.ts (`renderGitdirPointerRefusal`), src/cli/definitions/program.ts (`phaseGuard`), tests/unit/cli/enterPhase.test.ts, tests/integration/enterPhaseStop.test.ts and tests/integration/phaseGuard.test.ts first.
- Create `tests/fixtures/briefConfigRoot/enterPhaseWorld.ts`. It builds project A's main checkout and one run with a headless phase-01 whose phase worktree lies under the state root, with every file that `enterPhase` reads for that phase written as phax writes it: the phase's status.json, its agent binding and its security.json. Reuse the builders of tests/helpers/recordedRunFixture.ts, heldRunFixture.ts or stoppedRunFixture.ts where they write those files. It also builds project B's main checkout with its own phax.json and another namespace. Use the hermetic env of `tests/fixtures/briefConfigRoot/runWorld.ts` (import it, never change it) or build the same one. It exposes `rewritePointer()`, which writes a fake git directory `<base>/fakegit` (HEAD, objects/, refs/, a config setting `core.fsmonitor` to an executable script, and executable `hooks/post-checkout`, `hooks/pre-commit` and `hooks/reference-transaction`), each of which touches the marker `<base>/hook-ran`, then rewrites `<worktree>/.git` to `gitdir: <base>/fakegit` with writeFileSync.
- Create `tests/integration/enterPhaseRecordedRoot.acceptance.test.ts` with one `it.fails` test for ac-enter-phase-other-project. Run `enter-phase <A's qualified run key> phase-01` in-process through the command runner (`phaxCall` or the program helpers that the enter-phase tests use), with `makeEnterPhaseCommand({ sessionLayer, backendLayer })`, where the session layer is a fake that records any hand-over and the backend is a fake. Leave `gitLayer` undefined, because the default git layer is what is under test. Make `process.cwd()` answer project B's main checkout with `vi.spyOn`. Assert exit 1, stderr holding the text `renderGitdirPointerRefusal` gives for the resolved worktree path, the resolved fake gitdir and the gitdir that A's main checkout registered, the fake session never started, and no marker on disk after the call. Never start a real provider.
- Create `tests/integration/phaseGuardLocation.acceptance.test.ts` with one `it.fails` test for ac-guard-without-context. Build the run with `tests/fixtures/briefConfigRoot/runWorld.ts`, delete `<worktree>/.phax-context` with rmSync, list `<state root>/runs` and read `<state root>/registry.json`, then spawn `phax run --plan docs/plans/missing-plan.md` from the worktree root through the fixture's `runPhax`. Assert exit 1, stderr holding the guard sentence that `phaseGuardRefusal("run")` gives (follow tests/integration/phaseGuard.test.ts for any refusal hint after it), and an unchanged runs listing and registry read after the call.
- Write no stub and no src/ change: both tests run today's code and fail on their own assertions, because today's enter-phase runs no git before the hand-over and today's guard misses a worktree without `.phax-context`. Use `if (x === undefined) throw` rather than `!`. Never use execFileSync. Build every path from resolved roots.
- Before committing, remove both `.fails` markers locally and run each file with `pnpm test:integration <file>`. Confirm that each fails on its assertion, for its criterion's reason: exit 0 and a hand-over for enter-phase, and no guard refusal for `phax run`. Repair any setup failure. Restore the markers and record each observed failure in the handoff.

### Planned files to create

- `tests/fixtures/briefConfigRoot/enterPhaseWorld.ts`
- `tests/integration/enterPhaseRecordedRoot.acceptance.test.ts`
- `tests/integration/phaseGuardLocation.acceptance.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Boundary contracts

The tests drive two surfaces the spec shows: the `enter-phase` command through the command runner with fake session and backend layers and the real git layer, and the CLI's phase guard as a process. They pin the exit code, the refusal text built from the domain renderer and the guard's sentence, the absence of a hand-over and of the hook marker, and the state root on disk. They never pin how phase-05 reads the record.

### Test strategy

- enter-phase on another project's run, whose phase worktree's .git pointer was rewritten, fails with the gitdir pointer refusal and runs no hook — medium · example · exit code, text from renderGitdirPointerRefusal, no hand-over, hook marker absent · acceptance · ac-enter-phase-other-project
- phax run in a phase worktree of a known run without .phax-context is refused by the phase guard and starts no run — medium · smoke · exit code, guard sentence, runs listing and registry read after the call · acceptance · ac-guard-without-context

### Implementation order

1. Write the enter-phase fixture for projects A and B.
2. Write the enter-phase test, then the guard test, each with its .fails marker.
3. Remove the markers locally, observe each failure, restore the markers.

### Excluded scope

- Any change under src/ (phase-05).
- Any change to tests/fixtures/briefConfigRoot/runWorld.ts or tests/integration/briefConfigRoot.acceptance.test.ts.
- The review entry, whose test is phase-05's in-phase test.

### Verification

With the markers in place, both files are green. With them removed locally, the enter-phase test fails because the command exits 0 after a hand-over, and the guard test fails because `phax run` is not refused by the guard.

### Expected handoff content

The fixture's exported helpers, and which existing helpers it reuses to write the status, binding and security.json. How the test makes process.cwd() answer project B. The renderer input the test builds. For each test, the failure observed with its marker removed. Any deviation from the planned files, with the reason.

### Commit subject

`test(enter-phase): acceptance tests for the recorded root and the location guard`

### Commit body

Add frozen acceptance tests, marked .fails, for the spec's criteria on phax enter-phase and the phase guard. enter-phase opens another project's run whose phase worktree's .git pointer names a fake git directory with hooks and an fsmonitor, and must fail with the pointer refusal and run no hook. phax run in a known run's phase worktree without .phax-context must be refused by the guard and start no run.

---

## phase-05 — enter-phase, the phase guard and the review entry use the record {#phase-05-enter-phase-guard}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** phax 0.51.0's catalog, which the run-start preflight checks, knows claude-sonnet-5-5 and claude-opus-5-5 but not the planning skill's newer default, claude-sonnet-5-6. This phase changes a security guard and a hardened git path across three command families, so it takes claude-opus-5-5 at medium.

`phax enter-phase` roots its git calls at the run's recorded main checkout for any project, and checks the phase worktree's `.git` pointer before it hands over. The phase guard recognises a phase worktree by its location, even without `.phax-context` or with a rewritten pointer. A by-hand review of another project's run records to the project that the run recorded. This closes F3 and F6.

### Detailed instructions

- Read the preamble, the handoffs of phase-03 and phase-04, src/app/phaseWorktree.ts, src/app/providerRoots.ts, and the two frozen acceptance test files with their fixture. Your only change to those files is removing the two `.fails` markers.
- The phase guard. Move `isInPhaseWorktree` from src/app/loadConfig.ts to src/app/phaseWorktree.ts and delete it from loadConfig.ts. It is true when `locatePhaseWorktreeAt(cwd, null)` answers a known run's phase worktree by layout, which needs no home because the guard runs before PHAX_HOME is decoded. It is also true when today's rule holds, through `locateWorkingTree` and `isPhaseWorktree` (a linked worktree whose root holds `.phax-context`). src/cli/definitions/program.ts imports it from the new module. Leave `PHASE_GUARD_CLASSIFICATION`, `REFUSED_OPTIONS` and the refusal sentence unchanged. Update the comment of `isPhaseWorktree` in src/domain/security/phaseGuard.ts so that it says the location rule comes first.
- enter-phase, in src/cli/definitions/sessions.ts `makeEnterPhaseCommand`, after the phase is found and before `loadProviderConfig`. Read `readRecordedMainCheckout(info.runPath)`. `unrecorded` fails with `HandoverFailedError` naming the run and `phax <last>.x`, `unreadable` names the run and the file's error, and `isMainCheckout` false names the recorded path, all with exit 1. Then build `makeNodeGitLayer({ repoRoot: <recorded path> })` for every run, of this project or another, unless `deps.gitLayer` is given. Before `enterPhase`, check the phase worktree's pointer with one read-only Git port call on the phase's `worktreePath` through that layer (pick an existing read method of src/ports/git.ts). A `gitdir-pointer` refusal fails the command with its message as `HandoverFailedError`, exit 1. Drop the comment saying another project's run has no known root.
- The review entry, in src/app/reviewEntry.ts `reviewRecordTargetFor`. For a cross-project run, replace `locateWorkingTree(input.info.worktreePath)` with `readRecordedMainCheckout(input.info.runPath)` and `isMainCheckout`, then `loadConfigAt(path, input.home)`. An unrecorded run, an unreadable status or a gone checkout gives `{ kind: "unresolved", reason }` naming why. Keep the namespace check. Update the function's comment.
- Existing tests whose enter-phase fixtures write a pre-schema or older run-status.json (tests/integration/enterPhase.test.ts, tests/integration/enterPhaseStop.test.ts, tests/unit/cli/enterPhase.test.ts) now meet the unrecorded refusal. Move each fixture to a current-stamp run status with a real `mainCheckout` through `runStatusFile` from tests/helpers/runStatusFixture.ts, keep every assertion's intent, and add one in-phase test of the refusal itself. Fix any other test that the location-based guard or the pointer check reaches in the same way. Name each changed file in the handoff.
- Create `tests/integration/reviewEntryRecordedRoot.test.ts` and `tests/integration/phaseGuardMovedRoot.test.ts` for the in-phase lines of the Test strategy, hermetic as the acceptance fixtures are. They may import those fixtures without changing them.
- If a help string changes, follow `.claude/skills/write-docs/SKILL.md` and run `pnpm gen:usage-spec` and `pnpm docs:cli`. No help change is required by the spec here.

### Planned files to create

- `tests/integration/reviewEntryRecordedRoot.test.ts`
- `tests/integration/phaseGuardMovedRoot.test.ts`

### Planned files to edit

- `src/app/phaseWorktree.ts`
- `src/app/loadConfig.ts`
- `src/cli/definitions/program.ts`
- `src/cli/definitions/sessions.ts`
- `src/app/reviewEntry.ts`
- `src/domain/security/phaseGuard.ts`
- `tests/integration/enterPhaseRecordedRoot.acceptance.test.ts`
- `tests/integration/phaseGuardLocation.acceptance.test.ts`
- `tests/integration/enterPhase.test.ts`

### Optional files that may be edited

- `tests/integration/enterPhaseStop.test.ts`
- `tests/unit/cli/enterPhase.test.ts`
- `tests/integration/phaseGuard.test.ts`
- `tests/integration/reviewRefusals.test.ts`
- `tests/integration/reviewHandoffCommand.test.ts`
- `tests/integration/reviewComplianceCommand.test.ts`
- `tests/integration/reviewCodeCommand.test.ts`
- `tests/unit/security/phaseWorktreeLocation.test.ts`
- `src/app/enterPhase.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`

### Boundary contracts

cli → app: program.ts's synchronous guard needs to know whether a directory is in a phase worktree; `isInPhaseWorktree(cwd)` in src/app/phaseWorktree.ts provides a boolean from the location rule or today's rule. sessions.ts needs the run's trusted root; `readRecordedMainCheckout(runPath)` and `isMainCheckout(path)` provide it or a refusal. sessions.ts → infra: `makeNodeGitLayer({ repoRoot })` provides the hardened git layer whose worktree guard refuses a rewritten pointer. app → app: reviewEntry.ts consumes the same record and `loadConfigAt`, and answers `ReviewRecordTarget` or `ReviewRecordUnresolved` as today.

### Test strategy

- enter-phase on a run whose run-status.json is the 0.47.0 shape is refused with exit 1 naming the run and phax 0.51, and hands nothing over — medium · example · exit code, refusal text, fake session never started · in-phase
- enter-phase on a run of the current project whose phase worktree's .git pointer was rewritten fails with the pointer refusal — medium · example · exit code and text from renderGitdirPointerRefusal · in-phase
- the review record target of another project's run comes from the recorded main checkout, and a rewritten final-worktree pointer to a planted phax.json does not move it — medium · example · the ReviewRecordTarget's repoRoot and publishRemote · in-phase
- the guard refuses in a known run's phase worktree under a state root that phax.json moves, still refuses under today's rule outside any state root, and lets an allowed command through in both — medium · table · exit code and stderr per directory and command · in-phase

### Implementation order

1. isInPhaseWorktree in src/app/phaseWorktree.ts, then program.ts, then remove it from loadConfig.ts.
2. enter-phase: the recorded root, the refusals, the rooted git layer, the pointer check.
3. reviewEntry: the recorded root.
4. Remove the acceptance markers, fix the existing enter-phase fixtures, add the in-phase tests.

### Excluded scope

- Changing which commands the phase guard refuses (PHASE_GUARD_CLASSIFICATION is unchanged).
- phax enter, shell and open, which run no git in the worktree.
- The phax handoff commands, which read only .phax-context files (spec §7).
- Docs pages (phase-06).
- Any change to the acceptance fixtures, or to the acceptance tests beyond removing their markers.

### Verification

Both acceptance tests pass without markers. enter-phase refuses a rewritten pointer for this project's runs and for another project's, and refuses an unrecorded run. The guard refuses `phax run` in a known run's phase worktree with or without `.phax-context`, under the home's state root or a moved one. A by-hand review of another project's run records to the recorded checkout's project.

### Expected handoff content

The new home and signature of isInPhaseWorktree, and the exact guard rule. The Git port method used for the pointer check, and the enter-phase refusal texts. The reviewRecordTargetFor change and its unresolved reasons. Each existing test whose fixture was changed, as deviations. Any baselined lint or knip finding that disappeared. Any other deviation from the planned files, with the reason.

### Commit subject

`fix(enter-phase): root git at the recorded checkout and guard phase worktrees by location`

### Commit body

phax enter-phase now reads the run's recorded main checkout for any project, roots its git layer there and checks the phase worktree's .git pointer before handing over, so a rewritten pointer fails with the same refusal a run phase shows (F3). The phase guard recognises a phase worktree of a known run by its location, so deleting .phax-context or rewriting the pointer no longer lets a lifecycle command through (F6). A by-hand review of another project's run records to the project the run recorded, never to one a worktree pointer names. Runs without a recorded checkout are refused with exit 1.

---

## phase-06 — Docs: the brief's configuration root {#phase-06-docs}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium
**Assignment reason:** phax 0.51.0's catalog, which the run-start preflight checks, knows claude-sonnet-5-5 and claude-opus-5-5 but not the planning skill's newer default, claude-sonnet-5-6, so this docs phase takes claude-sonnet-5-5 at medium.

An operator reading docs/security.md learns that a phase agent cannot make phax run a command of its choosing through `phax brief` or `phax architecture`, because inside a phase worktree phax reads only the main checkout that the run recorded. The enter-phase and invocation-directory residuals are gone from the page. docs/architecture-provider.md and the 0.52.0 entry of docs/upgrading.md say the same, and the upgrade entry gives the remedy for runs started before 0.52.0.

### Detailed instructions

- Read `.claude/skills/write-docs/SKILL.md` first and follow it for every paragraph you touch. When a change touches a paragraph, rewrite the whole paragraph. Read the spec's §6 (the docs/security.md surface), §10's constraints and §11, the preamble, and the handoffs of phase-03 and phase-05 for the exact refusal texts.
- docs/security.md, the section 'What phax does not take from the worktree'. Add the bullet **The brief and architecture configuration.**, saying that inside a phase worktree `phax brief` and `phax architecture` read phax.json and phax.local.json from the main checkout that the run recorded when it started, and that no file in the worktree and no environment variable changes it. Write it for §11's reader, an operator asking whether an agent can make phax run its command through these two commands, with §11's example: a fake repository with its own phax.json, from which phax still reads the recorded checkout. Say how phax recognises a phase worktree: by its location under the state root, or under a state root that phax.json moves, by its layout and its run. Name the three refusals and their exit 1. Rewrite the residuals paragraph and list so that one residual remains, the gate code that plants config in `.git/config`. Remove the enter-phase and invocation-directory residuals. If the page names SEC-03 as open anywhere, rewrite that paragraph too.
- docs/security.md: if another paragraph of the page describes `phax enter-phase` or the phase guard's detection, rewrite it whole so that it says enter-phase roots git at the recorded checkout and checks the pointer before handing over, and that the guard recognises a phase worktree by location as well as by `.phax-context`.
- docs/architecture-provider.md, the section 'In a phase worktree'. Rewrite the paragraph so that the configuration comes from the main checkout that the run recorded when it started, whatever the worktree holds, so that the provider runs from the phase worktree's root, and so that it names the three refusals.
- docs/upgrading.md, under `### 0.52.0`, add one bullet in the style of the entries around it. run-status.json now records the run's main checkout, so phax 0.52.0 does not write the state of a run that 0.47.0 to 0.51.x started: `phax resume`, `reset-phase`, `archive` and the other writing commands refuse it with exit 2. Inside its phase worktrees, `phax brief` and `phax architecture` refuse it with exit 1, and `phax enter-phase` refuses it as well. The remedy is to finish or abandon the run with phax 0.51.x, or to start its plan again. Name the run-status stamp that src/schemas/release.ts now gives.
- Change no code, no help string and no test. NEXT_STEPS.md is not edited by this run.

### Planned files to create

- (none)

### Planned files to edit

- `docs/security.md`
- `docs/architecture-provider.md`
- `docs/upgrading.md`

### Optional files that may be edited

- `docs/phax-home.md`
- `docs/assignment-bounds.md`
- `docs/interactive-phases.md`
- `README.md`

### Test strategy

- (none)

### Implementation order

1. docs/security.md: the new bullet, then the residuals paragraph.
2. docs/architecture-provider.md: 'In a phase worktree'.
3. docs/upgrading.md: the 0.52.0 bullet.

### Excluded scope

- NEXT_STEPS.md (the operator moves SEC-03 to landed after the merge).
- Help strings and refusals, which phases 03 and 05 own.
- Any code or test change.

### Verification

Every refusal text quoted in the docs matches the one that phase-03's or phase-05's handoff records. docs/security.md lists exactly one residual, and its new bullet answers §11's reader with §11's example. The upgrade entry names the run-status stamp that src/schemas/release.ts gives. The terminal site build renders the edited pages with no broken link.

### Expected handoff content

The paragraphs rewritten in each page, and the run-status stamp the upgrade entry names. Any paragraph outside the planned pages that still says the configuration comes from git discovery inside a phase worktree, which was left for the operator. Any deviation from the planned files, with the reason.

### Commit subject

`docs(security): brief and architecture read the run's recorded main checkout`

### Commit body

docs/security.md now says that inside a phase worktree phax brief and phax architecture read the configuration only from the main checkout the run recorded, whatever the worktree or the environment holds, and drops the enter-phase and invocation-directory residuals. docs/architecture-provider.md says the same, and the 0.52.0 upgrade entry tells the operator that runs started before 0.52.0 are finished with 0.51.x.
