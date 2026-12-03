---
status: Completed
source-spec: docs/specs/2612031050-gate-tolerances.md
completes-spec: true
approved:
  date: 2026-12-03
  baseline: 8eff46d
---
# Gate tolerances

Implement docs/specs/2612031050-gate-tolerances.md in full. A gate profile becomes an object `{ protectedPaths, beforeGate, steps }`, and phax.json gains a required top-level `beforeGate`. Before-gate steps run after each agent turn and before the gate, global steps first and then the profile's. A protected writer (a step that declares `protectedWrites` and `runsFrom`) is the only thing in a run allowed to change its files. Everything it writes lands in a step commit of its own after the phase commit, with a `Phax-Before-Gate: <id>` trailer. The effective protected list is the union of what phax.json declares, and each entry keeps its origin. `phax run` reads its configuration from the main checkout and keeps a snapshot in the run folder. `phax resume` reads that snapshot, and replaces it only with `--reload-config`.

Phases run core to surface: the config shape (phase-01), the configuration rules (an acceptance pair, phase-02 then phase-03) and the effective list, then the visible protection (security.json origins, `phax validate`, agent commands, the runsFrom preflight; phase-04), then the configuration snapshot (phase-05). Next come the before-gate runner (an acceptance pair, phase-06 then phase-07), then the step commits with the commit-only resume, the later checks and reset (phase-08). phase-09 proves that this repository's prune scripts only prune and write formatted files, and phase-10 writes the docs.

This repository's phax.json is protected during the run, and the installed phax that drives the run still reads the old array shape, so no phase edits phax.json. Tests and fixtures use made-up project configs only. `scripts/lint-baseline.ts`, `scripts/knip-baseline.ts` and their modules are not planned for edits: on 2026-12-03 the operator checked that their output is already formatted byte for byte, and phase-09 proves it with tests. They change only if those tests show the spec requires it.

Operator prerequisite on main before the run starts (q-attribution-record, as amended on 2026-12-03): one pull request adds to `tests/unit/architecturalGuards.test.ts` a `CLOSURE_SRC_PENDING` list holding `src/schemas/history/gate-attribution/0.43.0.ts`, which the closure check tolerates. Nothing else is landed by the operator before the run. Phase-07 creates the frozen module itself, with its `packages/schemas/history.lock.json` line, the package's import and export of it, and its behaviour-corpus and format-registry lines. It never edits the guard file. If the guard holds no `CLOSURE_SRC_PENDING` naming the module, or if the package's closure brings in any other `src/` module, phase-07 stops and says so in its handoff.

Operator follow-up on main after this run merges (spec §5.37, criterion ac-repo-config, which no phase of this run can land):
1. Restore the closure guard: move `src/schemas/history/gate-attribution/0.43.0.ts` into `CLOSURE_SRC_ALLOWLIST` in `tests/unit/architecturalGuards.test.ts` and remove `CLOSURE_SRC_PENDING`.
2. Install the phax this run builds.
3. Rewrite phax.json: add `"beforeGate": [{ "id": "format", "command": "pnpm format" }]` at the top level. Turn `standard` into `{ "protectedPaths": [], "beforeGate": [prune-lint, prune-knip], "steps": [...] }`. Here `prune-lint` is `{ "id": "prune-lint", "command": "tsx scripts/lint-baseline.ts --prune", "protectedWrites": ["lint-baseline.json"], "runsFrom": ["scripts/lint-baseline.ts", "scripts/lintBaseline.ts"] }`, and `prune-knip` is the same for `knip-baseline.json`, `scripts/knip-baseline.ts` and `scripts/knipBaseline.ts`. Then drop `pnpm format` from `steps`, keep `pnpm format:check`, and remove `knip-baseline.json` and `lint-baseline.json` from the global `protectedPaths`.
4. Check that `tsx` resolves on the PATH phax gives a phase worktree's commands. If it does not, the step's command is the operator's to adjust.
5. Optionally drop the array branch that phase-01 leaves in `tests/unit/site/gate.test.ts`.
6. Run `phax validate` to check that `format` is the global before-gate step and that both writers are listed with their origins.

## Gate profile

`standard`

## Required commands

- (none)

No new command. Phases regenerate the editor schemas with `pnpm dev schema upgrade` and the CLI reference with `pnpm gen:usage-spec` and `pnpm docs:cli`. Phase-07 refreshes the schemas package's derived files with `pnpm exec tsx scripts/schemas-check.ts --write`. All of these are already allowed in `security.agentCommands`, so phax.json needs no security change.

## Technical arbitrations

- Phase-01 changes the config shape and migrates every test fixture that writes a gate profile in the same commit, because a refused array profile turns every unmigrated fixture red. Loss accepted: one wide, mechanical diff. The phase's optional list names the fixtures, since the exact set is found by search.
- Two tests read this repository's own phax.json, and it stays an array until the operator's follow-up. `tests/integration/vitestAcceptanceExample.test.ts` reads only `acceptance.command` from the parsed JSON. `tests/unit/site/gate.test.ts` reads the `standard` steps from either shape. Loss accepted: a test-only tolerance of the old shape until the operator migrates phax.json, so main stays green on both sides of that edit.
- The effective protected list is null, and nothing is checked, when phax.json declares no glob at all: no global `protectedPaths`, no profile `protectedPaths`, and no writer. That is today's rule. Once any glob is declared, the loaded phax.json joins the list. Loss accepted: a project that declares nothing does not protect its phax.json, as today.
- One writer per file is judged per run order (the global steps plus one profile's). Two profiles may each name a writer for the same file. A doubled id is refused within one list, or between the global list and a profile's. The same id may appear in two different profiles. Loss accepted: a path written by two profiles' writers is owned once per run, not once per file.
- The steps a run executes are phax.json's global `beforeGate` plus the `beforeGate` of the run's profile as resolved with overlays and workspace entries. An overlay may only bring plain steps. The protection always comes from phax.json's own declarations (§5.14), whichever profile an overlay put in place. A glob declared at two origins appears once in the effective list, at its first origin, in this order: global, profile, the before-gate steps in run order, config.
- The step commit's subject is `chore(phax): <step id> after <phase id>`. Its body is `Files written by the before-gate step <id>: <paths>`. Its trailers are `Run-Id`, `Short-Name`, `Phase-Title`, `Phax-Before-Gate` and `Gate-Log`, and never `Phase-Id`, so no reader takes it for the phase's own commit. phax finds a phase's step commits in git (after the phase commit on the run branch, by their `Run-Id` and `Phax-Before-Gate` trailers), not in status.json. Loss accepted: status.json does not name the step commits, and readers ask git.
- The configuration snapshot is `config-snapshot.json` in the run folder, inline-versioned (`version: 1`) like security.json, and not a published format of the schemas package. It holds the repo-relative paths of the layers it read, the three layers' decoded JSON as read, `takenAt`, and `reloads: [{ at, changed }]`, which is carried across every replacement. That list is the reload record. A resume re-validates the layers through the same rules as loadConfig, without reading any config file. Loss accepted: the snapshot stores the inputs rather than a resolved object, so a phax upgraded mid-run re-judges them and may refuse them; and no published schema describes the file.
- A run started before this release has no snapshot. Its resume takes one from the main checkout, saves it and says so. A resume or `--reload-config` whose configuration does not load, or no longer defines the run's gate profile, is refused as resume refuses today, and the snapshot stays.
- Before-gate records follow the spec's indicative surface. Each attempt record lists one entry per step that ran, in order: `id`, `command` (as written: a string or a list), `exitCode`, `changed`, `time`, and `outcome` (`pass`, `fail` or `protected` for a plain step; `accepted`, `refused` or `fail` for a writer). A writer's entry also carries `treeBefore` and `written: [{ path, blob }]`. A required `gateWrites` field records the gate-only-reads check: null when the run order holds no writer, else a pass or a fail naming the gate step's command and the paths it changed. The record lives in gate-attribution.json under a new stamp, and phase-07 freezes today's shape as `src/schemas/history/gate-attribution/0.43.0.ts` (q-attribution-record).
- security.json becomes version 4: `protectedPaths.globs` is a list of `{ glob, origin }`, with origin `global`, `profile`, `beforeGate:<id>` or `config`. A version 3 file is lifted with origin `unrecorded` on each glob, a value phax never writes. The agent-command `source` gains `before-gate`.
- The phase prompt's gate section lists the before-gate steps in run order: plain steps as commands phax runs before the gate and the agent may run, and writers by id as run by phax alone, with the files they write. The fix prompt names a failed before-gate step and its log, a plain step's protected change, a writing gate step, and the paths involved.
- Each before-gate step's output goes to its own log beside the attempt log, named after the attempt log with `.before-gate.<id>.log` in place of `.log`. The failure message names that log.

## Arbitrated questions

### q-writer-command-grant — §5.35 says the agent is never allowed a protected writer's command. A broad allowance in `security.agentCommands` (such as `node`) can cover the writer's command by token prefix. How does phax keep the writer's command out of the agent's reach?

- refuse-covered — `phax run` and `phax resume` refuse to start, with exit 2, when a configured allowance covers a protected writer's command (an exact match or a token prefix), naming the allowance and the step; phax never adds a writer's command itself — abandons: a broad allowance such as `node` or `pnpm` beside a writer whose command starts with that token: the operator narrows the allowance or rewrites the writer's command before any run can start
- deny-where-native — phax never adds a writer's command to the agent's set, adds a native deny rule for it on Claude Code, and on other providers leaves a covering allowance in place — abandons: the 'never' on Codex and Vibe: with a broad allowance covering it, the session can run the operator's writer command whenever it likes. What that writes is still judged against the phase base as the agent's own change, so it lands nothing protected, but the agent can run the tightening code outside the step's contract

Recommendation: refuse-covered — Only refusing holds the spec's 'never' on every provider. Its cost falls once, at configuration time, and the fix is a one-line edit. In this repository, `tsx …` is covered neither by `node` nor by `pnpm exec tsx`, so nothing changes here. Phase-04 is written to this recommendation.

Decision: other — by operator (Rémy Loubradou), 2026-12-03
Why: Decided by the operator on 2026-12-03: no check. phax never adds a protected writer's command to the agent's allowed set itself (that is what §5.35's 'never allow it' means here), and it neither refuses nor narrows a configured allowance that happens to cover the command, nor adds a native deny rule for it. Nothing needs it: if the agent runs the writer's command, or reaches a protected file any other way, that is the agent's change to a protected path, caught by the check that runs on the agent's changes before any before-gate step (§5.17) and visible in the reconciliation diff; the attempt fails. A command that wants to be authoritative can start from `git show HEAD:<file>` itself (HEAD is the phase base during beforeGate); the docs phase says so as advice for writer commands, not as phax logic. Rewrite phase-04 accordingly: drop the covered-allowance refusal and its tests; keep that the agent's set never gains a writer's command and that plain steps are allowed as gate steps are. Advocate: Refusing a covering allowance holds the spec's 'never' on every provider, at the cost of a one-line configuration edit made once, and the agent can then never run the tightening code outside the step's contract. Principles: C1, C4. Reversibility: cheap. Revised: phase-04, phase-10. Phase: phase-04.

### q-attribution-record — Growing gate-attribution.json with the before-gate records means freezing today's shape as `src/schemas/history/gate-attribution/0.43.0.ts`. That module joins the published schemas package, whose source list is pinned by equality in the protected `tests/unit/architecturalGuards.test.ts` (`CLOSURE_SRC_ALLOWLIST`), which no phase may edit. Where do the before-gate records go?

- pre-run-freeze — Before the run starts, the operator lands on main the frozen `gate-attribution/0.43.0.ts` (a copy of today's shape under the history convention), its `packages/schemas/history.lock.json` line, the package's listing of it, and its guard entry. Phase-07 then gives gate-attribution.json the required `beforeGate` and `gateWrites` fields under a new stamp — abandons: a run that starts on its own: it waits on an operator commit made outside any gated phase, and if that commit is missing, phase-07's gate fails on a protected guard the agent may not fix
- separate-record — Record each attempt's before-gate entries and gate-write check in their own file beside the attempt's step record, versioned inline as security.json is, and leave gate-attribution.json and the schemas package unchanged — abandons: the before-gate steps inside the gate attribution and the published schemas package, as the spec's surface sketches them: a reader of a phase's records reads two files per attempt, and no published schema describes the new one

Recommendation: pre-run-freeze — The spec (§10) and the operator's brief both ask for the gate attribution as a stamped shape with its history module. The operator's step is a byte copy plus three list entries, made once before the run. Phase-07 and phase-06 are written to this recommendation, and each says what changes under separate-record.

Decision: pre-run-freeze — by operator (Rémy Loubradou), 2026-12-03
Why: Decided by the operator on 2026-12-03. The operator lands the frozen gate-attribution history module, its history.lock.json line, the package listing and its CLOSURE_SRC_ALLOWLIST entry on main through one additive pull request before the run starts; nothing is restored after. The plan's preamble names that prerequisite and what the run checks of it. Advocate: A separate record lets the run start on its own, with no operator commit outside a gated phase and no risk of phase-07 failing on a protected guard. Principles: E0, C1. Reversibility: costly. Revised: none. Phase: phase-07.

## Decision log

- 2026-12-03 q-writer-command-grant decided other — operator (Rémy Loubradou) — revised 2 sections
- 2026-12-03 q-attribution-record decided pre-run-freeze — operator (Rémy Loubradou)

---

## phase-01 — Gate profiles become objects {#phase-01-profile-object}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases. The phase is wide: one schema change carried through every fixture in a single green commit.

phax.json, its workspace entries and the user overlays declare each gate profile as `{ protectedPaths, beforeGate, steps }`, and phax.json carries a required top-level `beforeGate`. An array profile, or a profile missing one of its keys, is refused with exit 2, naming the profile and docs/upgrading.md. A run is gated by `steps` exactly as it was by the array. Before-gate steps are decoded here but not run yet.

### Detailed instructions

- In `src/schemas/phaxConfig.ts`, add `BeforeGateStepSchema` = Struct `{ id: NonEmptyString, command: Union(NonEmptyString, NonEmptyArray(NonEmptyString)), protectedWrites: optionalKey(NonEmptyArray(NonEmptyString)), runsFrom: optionalKey(NonEmptyArray(ArchitectureGlobSchema)) }` and export the type `BeforeGateStep`. Add `GateProfileSchema` = Struct `{ protectedPaths: Array(ArchitectureGlobSchema), beforeGate: Array(BeforeGateStepSchema), steps: NonEmptyArray(GateStepSchema) }`, all three keys required. `GateProfilesSchema` becomes `Record(NonEmptyString, GateProfileSchema)`. Give each new key a description for the editor schema.
- Add a required top-level `beforeGate: Array(BeforeGateStepSchema)` to `PhaxConfigSchema` only. The user overlay schema and workspace entries get the object profile but no top-level `beforeGate` key. This phase declares structure only. The cross-field rules (writer keys both present or both absent, a named refusal of an empty command list, doubled ids, literal paths, order, an overlay declaring protection) belong to phase-03.
- In `src/app/loadConfig.ts`, before the decode of phax.json and of each overlay, refuse a profile that is an array. The message is `gateProfiles.<id> is a list of steps; a profile is now { "protectedPaths", "beforeGate", "steps" } (see docs/upgrading.md)`, or `workspaces[<ws>].gateProfiles.<id> …` in a workspace entry. In an overlay, prefix the message with the overlay's path. Also refuse a profile object missing any of the three keys, and a phax.json without top-level `beforeGate`, naming the missing key and docs/upgrading.md. These are ConfigValidationErrors, which already map to exit 2.
- Make `partialCommandsError` and `validateUniqueGateCommands` walk `profile.steps`, with paths such as `gateProfiles.<p>.steps[<i>].partial`. In `src/schemas/formatError.ts`, update the step-command lookup to the `gateProfiles.<p>.steps.<i>.output` path.
- In `src/domain/gate/gateProfile.ts`, read the profile's `steps`. Keep `DefinedGateProfile { id, steps }` and both functions' signatures, so their callers (gates, the run and resume preflights, lint, the authoring and revise prompts) stay unchanged. A workspace entry still replaces the top-level profile under the same id. In `src/domain/config/mergeLayers.ts`, an overlay still replaces a whole profile per id.
- `phax init` (`src/domain/init/buildConfig.ts`, `src/app/initProject.ts`, and `src/app/initWizard.ts` if it writes profiles) emits `"beforeGate": []` and every profile as `{ "protectedPaths": [], "beforeGate": [], "steps": [...] }`.
- Regenerate `phax.schema.json` and `phax.user.schema.json` with `pnpm dev schema upgrade`, or however `tests/unit/phaxConfigJsonSchema.test.ts` expects them generated. Never edit `tests/fixtures/editorSchemas/0.35.0/*`: if the released-contract comparison in that test must change, change the test's expectation code, not the fixture.
- Behaviour corpus: migrate the inputs of `tests/behaviourCorpus/cases/config/phax-config.json` and `phax-user-overlay.json` to the object shape. Add constraint cases for an array profile, a missing profile key and an empty `command` list (refused by the decode here), and update the baseline digests if the corpus requires it.
- Migrate every test, helper and fixture that writes a phax.json or an overlay with array profiles, or builds a `ResolvedConfig.raw` with one. Wrap each array as `{ "protectedPaths": [], "beforeGate": [], "steps": [...] }` and add top-level `"beforeGate": []` to each phax.json. Find them by searching `tests/` for `gateProfiles`. The optional list names the files found when this plan was written. Edit mechanically, and add no new helper unless the file already uses one.
- Do not edit this repository's phax.json (protected; the installed phax reads the old shape). In `tests/integration/vitestAcceptanceExample.test.ts`, read `acceptance.command` from the parsed JSON without `decodePhaxConfig`. In `tests/unit/site/gate.test.ts`, read the `standard` profile's steps from either shape (the array, or the object's `steps`). Add a comment saying the array branch goes when the operator migrates phax.json. Search the tests for any other reader of the repository's own phax.json and make it shape-agnostic the same way.
- Add `tests/integration/gateProfileObject.test.ts`. One run through `executePlan`, with an object profile and `"beforeGate": []`, is gated by the profile's `steps` as an array was. Also add the refusal cases for an array profile (phax.json, a workspace entry, an overlay) and for each missing key, through `loadConfig` on temporary repositories.

### Planned files to create

- `tests/integration/gateProfileObject.test.ts`

### Planned files to edit

- `src/schemas/phaxConfig.ts`
- `src/domain/gate/gateProfile.ts`
- `src/domain/config/mergeLayers.ts`
- `src/app/loadConfig.ts`
- `src/schemas/formatError.ts`
- `src/domain/init/buildConfig.ts`
- `src/app/initProject.ts`
- `phax.schema.json`
- `phax.user.schema.json`
- `tests/behaviourCorpus/cases/config/phax-config.json`
- `tests/behaviourCorpus/cases/config/phax-user-overlay.json`
- `tests/unit/gateProfile.test.ts`
- `tests/unit/loadConfig.test.ts`
- `tests/unit/mergeLayers.test.ts`
- `tests/unit/phaxConfigJsonSchema.test.ts`
- `tests/unit/phaxUserOverlaySchema.test.ts`
- `tests/unit/buildConfig.test.ts`
- `tests/integration/loadConfigLayers.test.ts`
- `tests/integration/initCommand.test.ts`
- `tests/integration/partialCommandsConfig.test.ts`
- `tests/integration/vitestAcceptanceExample.test.ts`
- `tests/unit/site/gate.test.ts`
- `tests/e2e/fixtures/minimal-repo/phax.json`

### Optional files that may be edited

- `src/app/initWizard.ts`
- `src/app/gates.ts`
- `src/app/runPreflight.ts`
- `src/app/resumePreflight.ts`
- `src/app/lintPlan.ts`
- `src/cli/definitions/validate.ts`
- `src/domain/gate/partialCommand.ts`
- `src/domain/authoring/prompt.ts`
- `src/domain/revise/prompt.ts`
- `tests/behaviourCorpus/baseline/snapshot-digests.json`
- `tests/behaviourCorpus/subjects.ts`
- `tests/e2e/gateExhaustionResume.test.ts`
- `tests/e2e/resetPhase.test.ts`
- `tests/e2e/semanticTrace.declaredStop.test.ts`
- `tests/e2e/semanticTrace.heldStop.test.ts`
- `tests/e2e/semanticTrace.providers.test.ts`
- `tests/e2e/semanticTrace.test.ts`
- `tests/fixtures/artifact/stdinDocumentsRepo.ts`
- `tests/fixtures/codeLink/linkedProject.ts`
- `tests/fixtures/codeLink/linkedRun.ts`
- `tests/fixtures/findings/findingRunRepo.ts`
- `tests/fixtures/records/branchTipRepos.ts`
- `tests/fixtures/records/jsonContractsRepo.ts`
- `tests/fixtures/run/runCommandsRepo.ts`
- `tests/helpers/heldRunFixture.ts`
- `tests/helpers/projectOnlyHarness.ts`
- `tests/helpers/reviseHarness.ts`
- `tests/integration/acceptanceLint.test.ts`
- `tests/integration/acceptancePairReview.test.ts`
- `tests/integration/acceptancePhases.test.ts`
- `tests/integration/acceptancePreflight.test.ts`
- `tests/integration/adjustPlanCommand.test.ts`
- `tests/integration/agentCommandGrants.test.ts`
- `tests/integration/architectureCommand.test.ts`
- `tests/integration/artifactDecideVerdictsCommand.test.ts`
- `tests/integration/artifactNewHeadlessCommand.test.ts`
- `tests/integration/artifactReviseCommand.test.ts`
- `tests/integration/artifactStatusJson.test.ts`
- `tests/integration/artifactTransitionsJson.test.ts`
- `tests/integration/authorArtifact.test.ts`
- `tests/integration/authorArtifactRetry.test.ts`
- `tests/integration/briefCommand.test.ts`
- `tests/integration/briefRecords.test.ts`
- `tests/integration/canonicalPlansUnchanged.test.ts`
- `tests/integration/cliErrors.test.ts`
- `tests/integration/cliRefusedCodes.test.ts`
- `tests/integration/codeLinkApproval.test.ts`
- `tests/integration/codeLinkConfig.test.ts`
- `tests/integration/complianceReviewRecord.test.ts`
- `tests/integration/costLedger.test.ts`
- `tests/integration/decideFailureOrder.test.ts`
- `tests/integration/declaredGateProfileLint.test.ts`
- `tests/integration/declaredGateProfileRun.test.ts`
- `tests/integration/declaredStopRun.test.ts`
- `tests/integration/disabledProviderJobs.test.ts`
- `tests/integration/enter.test.ts`
- `tests/integration/enterPhase.test.ts`
- `tests/integration/estimatePlan.test.ts`
- `tests/integration/exampleProviders.test.ts`
- `tests/integration/executePlan.test.ts`
- `tests/integration/freshRunClearsOnce.test.ts`
- `tests/integration/gateLogTrailer.test.ts`
- `tests/integration/gateProfileExtraction.test.ts`
- `tests/integration/gateRefusal.test.ts`
- `tests/integration/gateRequest.test.ts`
- `tests/integration/groupCommandsJson.test.ts`
- `tests/integration/headlessCodeReviewRunEnd.test.ts`
- `tests/integration/helpers/preflightRepo.ts`
- `tests/integration/helpers/pruneRepo.ts`
- `tests/integration/holdConfigRefused.test.ts`
- `tests/integration/holdPreflight.test.ts`
- `tests/integration/homeCheckedOnce.test.ts`
- `tests/integration/initWizard.test.ts`
- `tests/integration/injectedEnvironment.test.ts`
- `tests/integration/inspectionCommandsJson.test.ts`
- `tests/integration/linkedRunInPhase.test.ts`
- `tests/integration/lintPlan.test.ts`
- `tests/integration/lintTestLines.test.ts`
- `tests/integration/lsJsonContracts.test.ts`
- `tests/integration/migrateDocuments.test.ts`
- `tests/integration/migrateDocumentsGateProfile.test.ts`
- `tests/integration/modelPreflight.test.ts`
- `tests/integration/networkPause.test.ts`
- `tests/integration/partialCommandsNeverRun.test.ts`
- `tests/integration/partialCommandsRun.test.ts`
- `tests/integration/perPhaseBranch.test.ts`
- `tests/integration/persistedProducer.test.ts`
- `tests/integration/phaseGuard.test.ts`
- `tests/integration/phasePromptGate.test.ts`
- `tests/integration/phaxContextSymlink.test.ts`
- `tests/integration/planLink.test.ts`
- `tests/integration/planNestingCommands.test.ts`
- `tests/integration/planOverview.test.ts`
- `tests/integration/planPathCanonical.test.ts`
- `tests/integration/planPathPersisted.test.ts`
- `tests/integration/plansAnswersJson.test.ts`
- `tests/integration/plansEstimateCommand.test.ts`
- `tests/integration/plansInspectionJson.test.ts`
- `tests/integration/plansOverlapCommand.test.ts`
- `tests/integration/plansOverlapLanded.test.ts`
- `tests/integration/plansOverviewCommand.test.ts`
- `tests/integration/projectOnlyLaunch.test.ts`
- `tests/integration/protectedPathsAdditive.test.ts`
- `tests/integration/protectedPathsConfig.test.ts`
- `tests/integration/protectedPathsGate.test.ts`
- `tests/integration/protectedPathsNativeRules.test.ts`
- `tests/integration/pushedBrief.test.ts`
- `tests/integration/rateLimit.test.ts`
- `tests/integration/reconciliation.test.ts`
- `tests/integration/recordGateProfile.test.ts`
- `tests/integration/recordsExplain.test.ts`
- `tests/integration/recordsInit.test.ts`
- `tests/integration/repoRootedCli.test.ts`
- `tests/integration/resume.test.ts`
- `tests/integration/resumeFromCleanup.test.ts`
- `tests/integration/resumeFromCommit.test.ts`
- `tests/integration/resumeFromCompletion.test.ts`
- `tests/integration/resumeGateProfile.test.ts`
- `tests/integration/resumeHandoff.test.ts`
- `tests/integration/reviewCodeCommand.test.ts`
- `tests/integration/reviewCommandsJson.test.ts`
- `tests/integration/reviewHandoffCommand.test.ts`
- `tests/integration/reviewRefusals.test.ts`
- `tests/integration/routing.test.ts`
- `tests/integration/runBranchDirtyTree.test.ts`
- `tests/integration/runCarriesCompletion.test.ts`
- `tests/integration/runFailureOrder.test.ts`
- `tests/integration/runFolder.test.ts`
- `tests/integration/runList.test.ts`
- `tests/integration/runPreflightBeforeNaming.test.ts`
- `tests/integration/sessionFailureReport.test.ts`
- `tests/integration/sessionHandoversJson.test.ts`
- `tests/integration/sessionInfo.test.ts`
- `tests/integration/setupFailure.test.ts`
- `tests/integration/skillEditConsent.test.ts`
- `tests/integration/skillEditGrants.test.ts`
- `tests/integration/stateMachineContract.test.ts`
- `tests/integration/structuredAnswerFlags.test.ts`
- `tests/integration/structuredOutputRead.test.ts`
- `tests/integration/structuredRetriesExhausted.test.ts`
- `tests/integration/telemetry/end-to-end.test.ts`
- `tests/integration/validateHome.test.ts`
- `tests/integration/worktreePointerRun.test.ts`
- `tests/unit/authoringPrompt.test.ts`
- `tests/unit/cli/artifact.test.ts`
- `tests/unit/cli/recordsInitWritten.test.ts`
- `tests/unit/cli/reportConfigError.test.ts`
- `tests/unit/cli/resume.test.ts`
- `tests/unit/cli/run.test.ts`
- `tests/unit/cli/validate.test.ts`
- `tests/unit/dryRun.test.ts`
- `tests/unit/freshRunPreflight.test.ts`
- `tests/unit/partialCommand.test.ts`
- `tests/unit/recordsConfig.test.ts`
- `tests/unit/resolveRunRef.test.ts`
- `tests/unit/resumePreflight.test.ts`
- `tests/unit/revise/prompt.test.ts`
- `tests/unit/runPreflight.test.ts`
- `tests/unit/schemas.test.ts`
- `tests/unit/schemas/assignments.test.ts`
- `tests/unit/schemas/briefConfig.test.ts`
- `tests/unit/schemas/codeReviewConfig.test.ts`
- `tests/unit/schemas/complianceReviewConfig.test.ts`
- `tests/unit/schemas/planAuditorConfig.test.ts`
- `tests/unit/schemas/publishConfig.test.ts`
- `tests/unit/schemas/refusal/adapterOrder.test.ts`
- `tests/unit/upgradeConfigSchema.test.ts`

### Boundary contracts

Config file (producer: the operator) → `src/schemas/phaxConfig.ts` decode (consumer: loadConfig). The stable shape is a profile object with three required keys and a required top-level `beforeGate` in phax.json. Domain consumers (`definedGateProfiles`, `resolveGateProfileById`) keep returning `{ id, steps }`, so app and CLI callers see no change.

### Test strategy

- a run whose profile is an object with empty protectedPaths and beforeGate is gated by its steps exactly as the array gated it — medium · example · the attempt's step records list the profile's steps in order with their results · in-phase · ac-profile-object-runs
- an array profile in phax.json, a workspace entry or an overlay is refused with exit 2 naming the profile path and docs/upgrading.md — small · table · the ConfigValidationError message per layer · in-phase · ac-array-profile-refused
- a profile object missing protectedPaths, beforeGate or steps, and a phax.json without top-level beforeGate, is refused naming the missing key — small · table · the refusal message per missing key · in-phase · ac-missing-key-refused
- the committed editor schemas equal the generated ones — small · example · getPhaxConfigJsonSchema and getPhaxUserOverlayJsonSchema output · in-phase
- phax init writes a config that loadConfig reads back — medium · example · loadConfig succeeds on the written file · in-phase

### Implementation order

1. Schema: BeforeGateStepSchema, GateProfileSchema, top-level beforeGate
2. loadConfig pre-decode refusals of the old shape and missing keys; partial and duplicate-command walks over steps
3. gateProfile.ts, mergeLayers.ts, formatError.ts
4. phax init output
5. Editor schemas and behaviour-corpus config cases
6. Fixture migration across tests, then the two readers of the repository's own phax.json
7. New gateProfileObject integration test

### Excluded scope

- Running before-gate steps (phase-07).
- Cross-field before-gate rules and overlay protection refusals (phase-03).
- The effective protected list and origins (phase-03, phase-04).
- This repository's phax.json (the operator's, after the merge).
- tests/fixtures/editorSchemas/0.35.0 and any protected file.

### Verification

Run `pnpm dev validate` in a temporary repository whose phax.json holds an array profile. It exits 2 and names `gateProfiles.<id>` and docs/upgrading.md. With the object shape it passes. A search of `tests/` finds no array-shaped `gateProfiles` left outside `tests/fixtures/editorSchemas/0.35.0` and the array branch of `tests/unit/site/gate.test.ts`.

### Expected handoff content

Record the exported names `BeforeGateStep` and `GateProfile` in `src/schemas/phaxConfig.ts`, the exact refusal messages for an array profile and a missing key, and that `DefinedGateProfile` still yields `{ id, steps }`. List the fixtures migrated, any that needed more than wrapping, and the shape-agnostic readers of the repository's phax.json. Explain any deviation from the planned files.

### Commit subject

`feat(config)!: make gate profiles objects with protectedPaths, beforeGate and steps`

### Commit body

A gate profile is now { protectedPaths, beforeGate, steps } in phax.json, workspace entries and user overlays, and phax.json carries a required top-level beforeGate. An array profile or a missing key is refused with exit 2, naming the profile and docs/upgrading.md. Runs are gated by steps as before; before-gate steps are decoded but not yet run. phax init emits the new shape, the editor schemas are regenerated, and every test fixture is migrated.

---

## phase-02 — Acceptance tests for the before-gate configuration rules {#phase-02-config-acceptance}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases. Acceptance tests are frozen once committed, so each must test the spec's surface and fail for the stated reason: work that needs high effort.
**Acceptance phase:** passed by phase-03
**Acceptance test files:** `tests/integration/beforeGateConfig.test.ts`

Freeze the spec's configuration refusals as acceptance tests at loadConfig's entry: writer keys both present or both absent, an empty command list, doubled ids, writer paths, the writer-last order and overlays that declare protection. Each test carries vitest's expected-failure marker until phase-03 passes it.

### Detailed instructions

- Create one file, `tests/integration/beforeGateConfig.test.ts`. Each case creates a temporary git repository (see existing helpers such as `tests/helpers/tempGit.js` and `tests/helpers/testHome.js`). It writes a phax.json in the object shape from phase-01 (`name`, top-level `beforeGate`, `gateProfiles.standard` with `protectedPaths`, `beforeGate`, `steps`), plus the files named by `runsFrom` so no glob names nothing. Where needed it adds a `phax.local.json` beside phax.json or a `config.json` in the test home. It then calls `loadConfig(repo, home)` and asserts a failure that is a `ConfigValidationError` (the error exit 2 maps from) whose message contains the named parts.
- Cases. (1) A step with `protectedWrites` and no `runsFrom`: the message names `protectedWrites` and `runsFrom`. Also the reverse case. (2) A step `prune-other` whose `command` is `[]`: the message names `prune-other`. (3) `fmt` in the global `beforeGate` and again in `gateProfiles.standard.beforeGate`: the message names `fmt`, `beforeGate[0]` and `gateProfiles.standard.beforeGate[0]`. Also the same id twice in one list. (4) Writer paths, one case each. A `protectedWrites` entry `baselines/*.json` names the entry. `debt-baseline.json` in two writers' `protectedWrites` (one global, one in `standard`) names `debt-baseline.json`. A `protectedWrites` path matched by a `runsFrom` glob names the entry. `phax.json` in `protectedWrites` names `phax.json`. (5) A profile whose `beforeGate` lists the writer `prune-debt` and then the plain step `fmt-again`: the message names both. Also a global writer followed by a plain step in a profile. (6) Overlays. A `phax.local.json` whose `standard` profile has a step with `protectedWrites`, then one with a non-empty profile `protectedPaths`, then one with a top-level `beforeGate`: each names `phax.local.json` and the key. Add one case with the same refusal from the global overlay.
- Assert substrings: the entry paths, ids and keys the spec names. Do not assert full messages, whose wording is phase-03's. Every test in the file carries vitest's expected-failure marker (`it.fails`), so the suite stays green.
- Each test must fail on its assertion against phase-01's code, never because a module, export or type is missing. Use only exports that already exist (`loadConfig`, `ConfigValidationError`). Check this locally: remove the markers temporarily and confirm every test fails on an `expect`, then restore them. Write no positive-control case (a valid config that loads): it would pass today and break its marker. Phase-03 writes that case in its own tests.
- Do not touch any source file. This phase plans no stubs because the entry already exists.

### Planned files to create

- `tests/integration/beforeGateConfig.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Boundary contracts

Test (consumer) → `loadConfig(cwd, home)` (producer, `src/app/loadConfig.ts`): given a temporary repository's files, it returns a `ConfigValidationError` whose message names the entry at fault. This is the same entry `phax validate`, `phax run` and `phax resume` use.

### Test strategy

- a step with protectedWrites but no runsFrom, or runsFrom but no protectedWrites, is refused naming the missing key — medium · example · ConfigValidationError message names protectedWrites and runsFrom · acceptance · ac-missing-key-refused
- a before-gate step whose command is an empty list is refused naming the step — medium · example · ConfigValidationError message names prune-other · acceptance · ac-command-list-empty
- an id declared twice, across the global and a profile list or within one list, is refused naming the id and both places — medium · example · message names fmt, beforeGate[0] and gateProfiles.standard.beforeGate[0] · acceptance · ac-duplicate-id
- a glob in protectedWrites, a path two writers own, a path a runsFrom glob matches, and phax.json in protectedWrites are each refused naming the entry — medium · table · ConfigValidationError message per case names the entry · acceptance · ac-writer-shape
- a plain step after a protected writer in the run order is refused naming both steps — medium · example · message names fmt-again and prune-debt · acceptance · ac-writer-last
- an overlay carrying protectedWrites, a non-empty profile protectedPaths or a top-level beforeGate is refused naming the overlay and the key — medium · table · ConfigValidationError message names phax.local.json or the global overlay and the key · acceptance · ac-overlay-refused

### Implementation order

1. A local helper in the test file that writes a temporary repository with phax.json, the runsFrom files and optional overlays
2. One describe block per rule, every test marked it.fails
3. Local check that each test fails on its assertion with the marker removed

### Excluded scope

- Any source change or stub.
- The effective protected list and its origins (phase-03 in-phase).
- Run-time behaviour of before-gate steps (phase-06, phase-07).

### Verification

With the markers in place, `tests/integration/beforeGateConfig.test.ts` passes. With them removed locally, every test fails on an `expect` against a successful load or a message missing the named parts, and none fails on an import or a type error.

### Expected handoff content

Give the file path, the list of cases with the substrings each asserts, and confirm that each fails for its stated reason without the marker. Say which helpers it imports from `tests/helpers`. Explain any deviation from the planned files.

### Commit subject

`test(config): add acceptance tests for the before-gate configuration rules`

### Commit body

Freeze the spec's configuration refusals as acceptance tests at loadConfig's entry: writer keys in pairs, an empty command list, doubled ids, literal and single-owned writer paths apart from their code, plain steps before writers, and overlays that may not declare protection. Every test carries the expected-failure marker until the rules land.

---

## phase-03 — Before-gate configuration rules and the effective protected list {#phase-03-config-rules}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases. The effective list crosses config, domain and run, and a mistake in it weakens a security boundary.

phax refuses every before-gate configuration the spec forbids, naming the entry at fault. A run protects the union of phax.json's global `protectedPaths`, its profile's `protectedPaths`, every `runsFrom` and `protectedWrites` of its global and profile steps, and the loaded phax.json, each entry with its origin, whether or not an overlay replaced the profile.

### Detailed instructions

- Remove the expected-failure markers (`it.fails` → `it`) from `tests/integration/beforeGateConfig.test.ts`. This is the only change to that file.
- Create `src/domain/gate/beforeGate.ts`, holding pure rules over the raw before-gate declarations. These are: the run order (global steps, then a profile's); a writer's keys both present or both absent; an empty `command` list (named by the step's id and path); a doubled id within one list or between the global list and a profile's (naming the id and both paths); a `protectedWrites` entry that is not literal (any of `*?[]`); one owner per path within a run order; a `protectedWrites` path matched by any `runsFrom` glob of the run order or equal to the loaded phax.json's path; and a plain step after a writer in a run order (naming both). Check every run order, one per profile (top-level and workspace entries), and return every refusal found. `loadConfig` prints them one per line, as the spec's §6 surface shows (for example `gateProfiles.standard.beforeGate[1] "fmt-again" runs after the protected writer "prune-debt"; move it before every protected writer`).
- In `src/app/loadConfig.ts`, apply these rules to the raw phax.json before the decode, so messages name the entries. Also refuse a literal `protectedWrites` entry that names a directory (reuse `literalDirectory`), and check `runsFrom` and `protectedWrites` globs with `architectureGlobProblem` and against submodules, as `protectedPaths` is checked.
- Overlays (both layers): before their decode, refuse a top-level `beforeGate`, a profile `protectedPaths` that is not empty, and any step carrying `protectedWrites` or `runsFrom`, as `<overlay path>: gateProfiles.<id>.beforeGate[<i>].protectedWrites is accepted only in phax.json` (and similar for the other keys). After the merge, run the order and doubled-id rules on each run order the merged config yields (phax.json's global steps plus the merged profile's), naming the overlay when its step is at fault.
- In `ResolvedConfig` (`src/schemas/phaxConfig.ts`), replace `protectedPaths?: ProtectedList` with `protection`, read from phax.json alone. It holds `configPath` (repo-relative POSIX), `global` (the global `protectedPaths` or none), `beforeGate` (phax.json's global steps) and `profiles` (per id, phax.json's own `protectedPaths` and `beforeGate`, after phax.json's own workspace replacement for the run's workspace). Add `beforeGate`, the global steps, for the run order.
- In `src/domain/security/protectedPaths.ts`, give `ProtectedEntry` an `origin` field: `global`, `profile`, `beforeGate:<id>` or `config`. Add `effectiveProtectedList(protection, profileId)`. It returns the global globs (entry `protectedPaths[N]`), then the profile's (entry `gateProfiles.<id>.protectedPaths[N]`), then each global step's `runsFrom` then `protectedWrites` (entry `beforeGate[i].runsFrom[j]` …), then each profile step's (entry `gateProfiles.<id>.beforeGate[i]…`), then the config path (origin `config`). It dedupes by exact glob, keeping the first, and returns null when nothing at all is declared. Remove `protectedList` if nothing uses it any more (knip). `describeProtectedChange` also names the origin, so a fix prompt and the console show it.
- In `src/app/executePlan.ts`, compute the effective list once per run from `config.protection` and the run's gate profile id. Use it everywhere `config.protectedPaths` was used: the security posture globs, the agent session's native rules, the fix loop, the commit-only resume check and the handoff check. In `src/app/runPreflight.ts`, the skill-edit refusal uses the effective list for the declared profile. In `src/cli/definitions/validate.ts`, keep printing one flat list (the global globs and the config path) until phase-04 adds origins.
- Migrate the tests that build `ResolvedConfig.protectedPaths` or call `protectedList` (optional list) to `protection` and `effectiveProtectedList`.
- Add `tests/unit/beforeGateRules.test.ts` with valid run orders, including a positive control that loads. Add `tests/unit/security/effectiveProtectedList.test.ts`: an order and origin table, dedupe, null when nothing is declared, and the union kept when an overlay replaced the profile. Add `tests/integration/effectiveProtectedList.test.ts`: phax.json's `standard` holds the writer `prune-debt` with `runsFrom: ["tools/prune-debt.mjs"]`, a `phax.local.json` replaces `standard` without that step, and the fake agent edits `tools/prune-debt.mjs`. The attempt fails as a protected-paths failure naming the path with origin `beforeGate:prune-debt`. Run it end to end through `executePlan` with fake CLIs, as `tests/integration/protectedPathsGate.test.ts` does, with the config loaded by `loadConfig` from the temporary repository.

### Planned files to create

- `src/domain/gate/beforeGate.ts`
- `tests/unit/beforeGateRules.test.ts`
- `tests/unit/security/effectiveProtectedList.test.ts`
- `tests/integration/effectiveProtectedList.test.ts`

### Planned files to edit

- `tests/integration/beforeGateConfig.test.ts`
- `src/app/loadConfig.ts`
- `src/schemas/phaxConfig.ts`
- `src/domain/security/protectedPaths.ts`
- `src/app/executePlan.ts`
- `src/app/runPreflight.ts`
- `src/cli/definitions/validate.ts`
- `tests/unit/security/protectedPaths.test.ts`
- `tests/unit/loadConfig.test.ts`

### Optional files that may be edited

- `src/app/fixLoop.ts`
- `src/app/handoffGeneration.ts`
- `src/app/protectedPathsCheck.ts`
- `src/app/closeStop.ts`
- `src/app/skillEditConsent.ts`
- `src/domain/security/skillEditGrants.ts`
- `src/domain/gate/fixPrompt.ts`
- `src/domain/session/vibeFlags.ts`
- `src/infra/providers/claudeCode.ts`
- `src/infra/providers/mistralVibe.ts`
- `tests/unit/security/protectedPathsHelpers.test.ts`
- `tests/unit/security/skillEditGrants.test.ts`
- `tests/unit/session/vibeFlags.test.ts`
- `tests/unit/promptGeneration.test.ts`
- `tests/unit/cli/validate.test.ts`
- `tests/unit/continueCommands.test.ts`
- `tests/helpers/stoppedRunFixture.ts`
- `tests/integration/helpers/preflightRepo.ts`
- `tests/integration/protectedPathsNativeRules.test.ts`
- `tests/integration/protectedPathsAdditive.test.ts`
- `tests/integration/protectedPathsHandoff.test.ts`
- `tests/integration/protectedPathsGate.test.ts`
- `tests/integration/protectedPathsConfig.test.ts`
- `tests/integration/protectedPathsCheck.test.ts`
- `tests/integration/stopSecurityRecord.test.ts`
- `tests/integration/skillEditConsent.test.ts`
- `tests/integration/runPreflightBeforeNaming.test.ts`
- `tests/integration/heldStopClose.test.ts`
- `tests/integration/reviewHandoff.test.ts`
- `tests/integration/writeRecord.test.ts`
- `tests/integration/fixLoop.test.ts`
- `tests/integration/finalReport.test.ts`
- `tests/integration/gateStepTimes.test.ts`
- `tests/integration/recordsExplain.test.ts`
- `tests/integration/telemetry/adapterFailures.test.ts`
- `tests/e2e/claudeProtectedPaths.test.ts`

### Boundary contracts

loadConfig (producer) → every run consumer: `ResolvedConfig.protection` carries phax.json's own declarations and never an overlay's. Domain `effectiveProtectedList(protection, profileId)` (producer) → executePlan, the run preflight, the providers' native rules and the protected-paths check (consumers): an ordered `ProtectedList` whose entries each carry `glob`, `entry` and `origin`, or null when nothing is declared.

### Test strategy

- every acceptance test of beforeGateConfig.test.ts passes with its marker removed — medium · example · the frozen acceptance tests · in-phase
- a valid configuration with plain steps then writers, in the global and a profile list, loads — small · example · loadConfig success and the decoded run order · in-phase
- the effective list holds the global, profile, runsFrom, protectedWrites and config entries in order, each with its origin, deduped and null when nothing is declared — small · table · expected ProtectedList per declaration set · in-phase · ac-effective-list
- a runsFrom file is protected even when an overlay replaced the profile that declared its step — medium · example · protected-paths failure naming tools/prune-debt.mjs with origin beforeGate:prune-debt · in-phase · ac-effective-list
- adding an overlay never shrinks the effective list — small · property · the list computed with and without a generated overlay profile is equal (fixed seed) · in-phase · ac-overlay-refused

### Implementation order

1. Pure rules in src/domain/gate/beforeGate.ts and their unit tests
2. ProtectedEntry origin and effectiveProtectedList with its table test
3. loadConfig pre-decode rules for phax.json and overlays; ResolvedConfig.protection
4. executePlan and runPreflight on the effective list; validate kept flat
5. Test migrations, then the acceptance markers removed, then the integration test

### Excluded scope

- security.json origins, validate's origin output, agent commands, the runsFrom preflight and prompts (phase-04).
- Running before-gate steps (phase-07).
- Where config is read from (phase-05).

### Verification

In a temporary repository with the spec's §6 phax.json example, `pnpm dev validate` loads. Adding each refused variant gives exit 2, naming the entry at fault. An agent edit of a `runsFrom` file fails its attempt, naming the origin.

### Expected handoff content

Record the exact signatures: `effectiveProtectedList` (path and parameters), the `ProtectedEntry.origin` type, the shape of `ResolvedConfig.protection` and `ResolvedConfig.beforeGate`, and the module and functions of `src/domain/gate/beforeGate.ts` (in particular the run-order function phase-04 and phase-07 reuse). Note how refusals are joined into one message. Explain any deviation from the planned files.

### Commit subject

`feat(config): enforce the before-gate rules and protect the declared union with origins`

### Commit body

loadConfig refuses writer keys out of pairs, empty command lists, doubled ids, non-literal or doubly owned writer paths, writer paths inside their own code or naming phax.json, plain steps after writers, and overlays that declare protection, naming each entry. A run protects the union of phax.json's global and profile protectedPaths, every runsFrom and protectedWrites of its global and profile steps, and the loaded phax.json, each entry with its origin, whatever an overlay replaced.

---

## phase-04 — Protection made visible: origins, agent commands and the runsFrom preflight {#phase-04-protection-surfaces}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases. The phase extends existing patterns (the posture version, agent commands, preflight), so medium effort is enough.

A phase's security.json records each protected glob with its origin, and `phax validate` prints the global list and each profile's additions with their origins. In secure mode the agent may run the plain before-gate steps, phax never adds a protected writer's command to the agent's allowed set, and the provider's native deny rules cover writer paths. A `runsFrom` glob that names no tracked file at the run's base stops `phax run` and `phax resume` with exit 2 before any agent turn.

### Detailed instructions

- In `src/schemas/securityPosture.ts`, add version 4: `protectedPaths.globs` becomes `NonEmptyArray(Struct { glob, origin })`. phax writes `origin` as `global`, `profile`, `config`, or `beforeGate:<id>` (a template literal). `readSecurityPosture` lifts version 3 by giving every glob the origin `unrecorded`, a value phax never writes, and keeps lifting versions 1 and 2 as today. The agent-command `source` literal gains `before-gate`. `src/app/executePlan.ts` writes version 4 from the effective list.
- In `src/domain/security/agentCommands.ts`, add every command of every plain before-gate step in the run order (each element of a command list) as an allowance, as gate step commands are added, with source `before-gate`. Never add a protected writer's command: that is all §5.35 asks of phax here. Add no check on configured allowances. A `security.agentCommands` entry that happens to cover a writer's command is neither refused nor narrowed, and no native deny rule is added for the command. A protected file the agent changes, by running that command or any other way, is caught by the check on the agent's changes before any before-gate step.
- The providers' native deny rules already derive from the effective list (phase-03). Add a test that the Claude session's deny rules include a writer's `protectedWrites` and `runsFrom` paths, and that no rule is lifted for a writer.
- Add the runsFrom preflight (§5.17) to `src/app/runPreflight.ts` and `src/app/resumePreflight.ts`. For every `runsFrom` glob of a step in the run order (global steps plus the run's profile's, as resolved), list the tracked files at the run's base commit through the Git port (add a port method if none lists a tree's paths) and match them in phax's glob dialect, case-folded. A glob that matches none refuses with exit 2, as `gateProfiles.standard.beforeGate[0].runsFrom[1]: "tools/debt/**" matches no file at the run's base`, before any agent turn. On `phax run`, also before the run is named, as the other config refusals do.
- In `src/cli/definitions/validate.ts`, the text output prints `protected paths: <glob> (<origin>), …` for phax.json's global list (global globs, global steps' runsFrom and protectedWrites, config). For each defined profile with additions, it prints `protected paths, profile <id>: <glob>, … (<origin>)`, grouping consecutive globs of one origin under a single parenthesised origin, as the spec's §6 surface shows. Validate's JSON answer carries `{ glob, origin }` entries and the per-profile additions. If that answer is a published contract with its own schema, follow its versioning convention.
- In the phase prompt's gate section (`src/domain/gate/gateSection.ts` or `src/app/promptGeneration.ts`, wherever the gate's steps are rendered), list the before-gate steps in run order. Plain steps show as commands phax runs before the gate, which the agent may also run. Writers show by id as run by phax alone, naming the files they write.
- Update `tests/unit/security/posture.test.ts` and `tests/unit/cli/validate.test.ts`. Add `tests/integration/beforeGateProtectionSurfaces.test.ts`, using the spec's §6 phax.json example in a temporary repository, for origins, agent commands, native rules and the runsFrom preflight.

### Planned files to create

- `tests/integration/beforeGateProtectionSurfaces.test.ts`

### Planned files to edit

- `src/schemas/securityPosture.ts`
- `src/app/executePlan.ts`
- `src/domain/security/agentCommands.ts`
- `src/app/runPreflight.ts`
- `src/app/resumePreflight.ts`
- `src/cli/definitions/validate.ts`
- `tests/unit/security/posture.test.ts`
- `tests/unit/cli/validate.test.ts`

### Optional files that may be edited

- `src/ports/git.ts`
- `src/infra/git.ts`
- `src/infra/fakes/git.ts`
- `src/domain/gate/gateSection.ts`
- `src/app/promptGeneration.ts`
- `src/app/securityStatus.ts`
- `src/domain/security/postureToPolicy.ts`
- `src/domain/security/stopPosture.ts`
- `tests/unit/promptGeneration.test.ts`
- `tests/unit/runPreflight.test.ts`
- `tests/unit/resumePreflight.test.ts`
- `tests/integration/agentCommandGrants.test.ts`
- `tests/integration/protectedPathsNativeRules.test.ts`
- `tests/integration/stopSecurityRecord.test.ts`
- `tests/integration/phasePromptGate.test.ts`

### Boundary contracts

executePlan (producer) → security.json readers (consumers: `phax security status`, records): version 4, with each glob's origin. The effective list and run order (producer, domain) → agent-command resolution and providers' native rules (consumers): plain before-gate commands are granted, phax grants no writer command, and every protected glob with a native form gets a deny rule. Git port (producer) → preflight (consumer): the tracked paths at a commit.

### Test strategy

- a phase's security.json lists each glob with its origin and phax validate prints the global list and the standard profile's additions with origins — medium · example · the spec's §6 security.json and validate surfaces for its phax.json example · in-phase · ac-origin-recorded
- a version 3 security.json still reads, every glob with origin unrecorded — small · example · readSecurityPosture result · in-phase
- a runsFrom glob naming no tracked file at the base stops phax run with exit 2 naming runsFrom[1] before any agent turn — medium · example · exit code, message and the fake agent never invoked · in-phase · ac-runs-from-missing
- in secure mode the agent is allowed npm run fmt as gate steps are, and phax adds no allowance for node tools/prune-debt.mjs — medium · example · security.json agentCommands · in-phase · ac-agent-commands
- a Claude Code session's deny rules include debt-baseline.json and tools/prune-debt.mjs — medium · example · the deny rules passed to the fake Claude CLI · in-phase · ac-native-rules

### Implementation order

1. security.json version 4 with the version 3 lift
2. Agent commands: plain steps granted, no writer command added
3. runsFrom preflight in run and resume
4. validate output
5. Phase prompt's gate section
6. Integration test on the spec's example config

### Excluded scope

- Running before-gate steps (phase-07).
- The configuration snapshot (phase-05).
- Step commits (phase-08).
- Refusing, narrowing or denying a configured allowance that covers a protected writer's command (q-writer-command-grant).

### Verification

In a temporary repository with the spec's phax.json example, `pnpm dev validate` prints both protected-path lines with origins. Deleting `tools/prune-debt.mjs` from the base makes `pnpm dev run` exit 2, naming the runsFrom entry, with no agent spawned.

### Expected handoff content

Record the security.json version 4 shape and the `unrecorded` lift, the new agent-command source, where plain before-gate commands are granted and writer commands left out, the Git port method used to list tracked paths at a commit, and the validate output format. Explain any deviation from the planned files.

### Commit subject

`feat(security): record protected-path origins, grant plain before-gate steps, check runsFrom at start`

### Commit body

security.json version 4 records each protected glob with its origin, and phax validate prints the global list and each profile's additions with theirs. In secure mode the agent may run plain before-gate steps as it may gate steps, phax never adds a protected writer's command to its allowed set, and native deny rules cover writer paths. phax run and phax resume refuse with exit 2 a runsFrom glob that names no tracked file at the run's base. The phase prompt lists the before-gate steps.

---

## phase-05 — Configuration snapshot: run from the main checkout, resume from the snapshot {#phase-05-config-snapshot}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases. Where a run reads its configuration is a security boundary, and this phase designs a new persisted file and the resume path around it.

`phax run` reads phax.json and phax.local.json from the repository's main checkout, wherever it is invoked from, and saves the configuration in the run folder. Every `phax resume` reads that snapshot and never a phax.json. `phax resume --reload-config` reads the main checkout again, replaces the snapshot, and records when the reload happened and whether the configuration changed.

### Detailed instructions

- Create `src/schemas/configSnapshot.ts`: a strict, inline-versioned shape `{ version: 1, takenAt: <ISO instant>, sources: { project: <repo-relative path>, localOverlay: <path> | null, globalOverlay: <path> | null }, layers: { project: <JSON>, localOverlay: <JSON> | null, globalOverlay: <JSON> | null }, reloads: [{ at, changed: boolean }] }`, with a decoder and an encoder. The layers are the JSON as read. They are re-validated on use, so decode them here only as JSON values. It is not a published format: do not add it to `FORMAT_IDS`.
- Split `src/app/loadConfig.ts` into reading and resolving. Add a function that takes the three raw layers, the config path, the git root and the home, and runs every refusal and resolution loadConfig runs today, unchanged. `loadConfig(cwd, home)` reads the files and calls it. Add `loadConfigFromMainCheckout(cwd, home)`: it uses `locateWorkingTree(cwd).mainRoot`, maps `cwd`'s path relative to its own working-tree root onto the main checkout (so nested phax.json discovery behaves as from the same directory), and loads there, returning the resolved config and the raw layers read.
- Create `src/app/configSnapshot.ts` (FileSystem port only): write a snapshot to `<run folder>/config-snapshot.json`, read it back, and resolve a `ResolvedConfig` from a snapshot through the resolving function, without reading any config file. A reload compares the canonical JSON of the new layers with the snapshot's to decide `changed`, then replaces the snapshot, keeping and extending `reloads`.
- `src/cli/definitions/run.ts`: load through `loadConfigFromMainCheckout`. The use case that creates the run folder writes the snapshot right after the folder exists and before the first phase starts (pass the raw layers to it).
- `src/cli/definitions/resume.ts` and `src/app/resume.ts`: load the main checkout's configuration only to locate the state root, the namespace and the run, refusing as today if it does not load. Then read the run's snapshot, resolve the run's configuration from it, and print `configuration: the run's snapshot of <takenAt>`. The resume then uses that configuration: protection, before-gate steps, gate profile and everything else. With no snapshot (a run started before this release), take one from the main checkout, save it, and print that it was taken now.
- Add the `--reload-config` flag to `ResumeFlags`. It loads from the main checkout. If the configuration does not load, or no longer defines the run's gate profile, refuse as resume refuses today and keep the snapshot. Otherwise replace the snapshot, append `{ at, changed }` to its `reloads`, and print `configuration reloaded from <phax.json path> and <phax.local.json path> (changed|unchanged)`. Name the local overlay only when one was read.
- Regenerate `phax.usage.kdl` with `pnpm gen:usage-spec` and the CLI reference with `pnpm docs:cli`. Update any help or usage fixture the new flag changes. Leave the phase guard's classification unchanged.
- Tests: `tests/unit/configSnapshot.test.ts` (decode round trip, refusal of a malformed file, reload bookkeeping). `tests/integration/configSnapshotRun.test.ts`: a repository whose main checkout's phax.json differs from the one in another linked worktree, where a run started from that worktree snapshots and is gated by the main checkout's config. Then a paused run whose main-checkout phax.json drops one `runsFrom` entry and whose phase worktree phax.json drops another: a resume with cwd inside the phase worktree still protects both paths. Call the resume's config resolution and executePlan directly, since the phase guard is not under test. Then `--reload-config` after adding a global protected path: the snapshot holds the edit, the resumed phase's security.json lists the path, and `reloads` holds the time with `changed: true`. Last, a reload of a broken phax.json is refused and the snapshot is unchanged.

### Planned files to create

- `src/schemas/configSnapshot.ts`
- `src/app/configSnapshot.ts`
- `tests/unit/configSnapshot.test.ts`
- `tests/integration/configSnapshotRun.test.ts`

### Planned files to edit

- `src/app/loadConfig.ts`
- `src/cli/definitions/run.ts`
- `src/cli/definitions/resume.ts`
- `src/app/resume.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`

### Optional files that may be edited

- `src/app/executePlan.ts`
- `src/app/runFolder.ts`
- `src/app/resumePreflight.ts`
- `src/app/resolveRunInfo.ts`
- `src/app/resumeInstructions.ts`
- `README.md`
- `tests/unit/cli/resume.test.ts`
- `tests/unit/cli/run.test.ts`
- `tests/unit/loadConfig.test.ts`
- `tests/integration/resume.test.ts`
- `tests/integration/resumeGateProfile.test.ts`
- `tests/integration/runFolder.test.ts`
- `tests/fixtures/usage/phax.usage.before-command-contracts.kdl`
- `tests/fixtures/help/phax-root-help.txt`

### Boundary contracts

The run CLI (consumer) → `loadConfigFromMainCheckout` (producer): the resolved config and the raw layers read from the main checkout. The run-folder use case (producer) → resume (consumer): `config-snapshot.json`, from which resume resolves the same `ResolvedConfig` without reading any phax.json. Resume's `--reload-config` (producer) → records readers (consumers): the snapshot's `reloads` list.

### Test strategy

- phax run invoked from another worktree snapshots the main checkout's configuration and is gated by it — medium · example · config-snapshot.json layers and the gate's step records · in-phase · ac-run-snapshot
- a resume reads the snapshot, so paths dropped from the main checkout's and the phase worktree's phax.json stay protected — medium · example · the resumed phase's effective list and security.json · in-phase · ac-config-main-checkout
- resume --reload-config takes the edit, lists the new path in security.json and records the reload with its time and changed — medium · example · the snapshot's layers and reloads and the phase's security.json · in-phase · ac-reload-config
- a reload whose configuration does not load or drops the run's profile is refused and the snapshot is unchanged — medium · example · the refusal and byte-identical config-snapshot.json · in-phase · ac-reload-config
- a snapshot decodes to what was encoded and a malformed one is refused with a typed error — small · property · decode of encode equals the input (fixed seed); typed refusal · in-phase

### Implementation order

1. Snapshot schema
2. Split loadConfig into read and resolve; loadConfigFromMainCheckout
3. Snapshot app module
4. phax run writes the snapshot
5. phax resume reads it; --reload-config
6. Usage spec and CLI reference regenerated
7. Tests

### Excluded scope

- Other commands' config source (validate, brief, plans …) stays as it is.
- Before-gate step execution (phase-07).
- Publishing the snapshot as a schemas-package format.

### Verification

From a linked worktree whose phax.json differs, `pnpm dev run` writes `config-snapshot.json` with the main checkout's layers. `pnpm dev resume <run> --yes` prints the snapshot line, and `--reload-config` prints the reload line and appends to `reloads`.

### Expected handoff content

Record the paths and exported names (`loadConfigFromMainCheckout`, the resolve function, the snapshot read and write functions), the snapshot file name and shape, where the run writes it, the exact resume output lines, and how a run without a snapshot is handled. Explain any deviation from the planned files.

### Commit subject

`feat(run): snapshot the main checkout's config at run start; resume reads it, --reload-config replaces it`

### Commit body

phax run reads phax.json and phax.local.json from the main checkout wherever it is invoked, and saves the configuration layers in the run folder as config-snapshot.json. phax resume resolves the run's configuration from that snapshot and never reads a phax.json. phax resume --reload-config reads the main checkout again, replaces the snapshot and records the reload with its time and whether the configuration changed. A reload that does not load is refused and the snapshot stays.

---

## phase-06 — Acceptance tests for the before-gate runner {#phase-06-runner-acceptance}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases. These frozen end-to-end tests must hold the spec's behaviour at a stable entry and fail for the stated reason.
**Acceptance phase:** passed by phase-07
**Acceptance test files:** `tests/helpers/beforeGateRun.ts`, `tests/integration/beforeGateRunner.test.ts`, `tests/integration/beforeGateWriters.test.ts`

Freeze, as acceptance tests at executePlan's entry, how an attempt runs its before-gate steps. The tests cover the order, command lists and their first failure, a failing step, a plain step's protected write, a writer's write outside its files, a writing gate step beside a writer, a failed attempt's discarded tightening, and the per-attempt record. Each test carries the expected-failure marker until phase-07 passes it.

### Detailed instructions

- Create the harness `tests/helpers/beforeGateRun.ts`. It builds a temporary git repository with a phax.json written in the object shape, tracked `runsFrom` files, and node scripts used as step commands. Each script appends its name to a log file outside the worktree (in the test's temporary directory) and writes the files the case needs. The harness loads the config with `loadConfig` from that repository and runs one phase end to end through `executePlan` with the real git and shell adapters and the fake provider CLIs, as `tests/integration/protectedPathsGate.test.ts` does, with a scripted agent turn per attempt. It exposes the outcome: the error or result, `exitCodeForError` of an error, the run and phase status JSON read raw, the phase folder's attempt records read raw, the prompts the fake agent received, the run branch's `git log`, and the worktree's files. Use only exports that exist after phase-05.
- `tests/integration/beforeGateRunner.test.ts`. (a) Order: the global step `fmt` and the profile step `prune-debt` each append their id, and the first gate step appends `gate`; the log reads `fmt`, `prune-debt`, `gate`. (b) Command list: the writer `prune-other` with `command: ["node a.mjs", "node b.mjs"]`, standing for the spec's `other-tool prune` then `oxfmt other-baseline.json`. Both change `other-baseline.json` and append their names. The log holds both in order, and the attempt is not failed for either write. (c) A list whose first command exits 1: the second never appends, no later before-gate or gate step appends, and the fix prompt names the step and its log. (d) `fmt` exits 1: no later step appends, and the fix prompt names `fmt` and its log. (e) `fmt` rewrites `.ruleset.json` (in the global `protectedPaths`): the attempt fails as a protected-paths failure naming `fmt` and `.ruleset.json`. (f) The step record of a phase passing on attempt 2 lists `fmt` and `prune-debt` per attempt with exit code, time and changed paths, and `prune-debt` with `treeBefore` and a blob per written path. Read it, raw, from the `beforeGate` array of each attempt's gate-attribution record (q-attribution-record).
- `tests/integration/beforeGateWriters.test.ts`. (g) The gate step `node gen-check.mjs` rewrites `src/generated.ts` in a profile whose `beforeGate` holds `prune-debt`: the attempt fails, naming the command, `src/generated.ts` and `beforeGate`. (h) `prune-debt` also changes `.ruleset.json`: the step is refused, the worktree is as before the step, the phase pauses with no fix attempt counted (the same run state and exit code a refused gate step gives today; read them from `tests/integration/gateRefusal.test.ts`), and the output or failure names `prune-debt` and `.ruleset.json`. (i) Attempt 1: `prune-debt` drops an entry from `debt-baseline.json` and rewrites `src/totals.ts`, then a gate step fails. When the fix turn starts (the scripted agent records the files it sees), `debt-baseline.json` holds its phase-base content, `src/totals.ts` is as it was just before `prune-debt` ran, and attempt 2's log reads `fmt`, `prune-debt`, `gate`.
- Every test carries `it.fails`. Each must fail on an assertion against phase-05's code, where no before-gate step runs: the log is empty, nothing is refused, the record has no before-gate entries. Check locally with the markers removed that every test fails on an `expect`, never on an import, a type or a crash of the harness. Do not write the without-writer cases (a writing gate step that passes, the agent check before any step). They pass today, so they belong to phase-07's in-phase tests.
- The harness and its scripts are frozen with the tests, so list them on the acceptance line. Do not touch any source file.

### Planned files to create

- `tests/helpers/beforeGateRun.ts`
- `tests/integration/beforeGateRunner.test.ts`
- `tests/integration/beforeGateWriters.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Boundary contracts

Tests (consumer) → `loadConfig` and `executePlan` (producers) with real git and shell adapters and fake provider CLIs. The observable contract is the step scripts' log, the worktree's files, the run branch, the phase folder's records read raw (the gate attribution's `beforeGate` entries among them), the run and phase status, the fake agent's prompts, and `exitCodeForError`.

### Test strategy

- global before-gate steps run before the profile's, and both end before the first gate step starts — medium · example · the log reads fmt, prune-debt, gate · acceptance · ac-order
- a command list runs in order with the step's rights, and the protected check runs once after its last command — medium · example · the log order and the attempt not failed for writes to other-baseline.json · acceptance · ac-command-list
- a command list stops at its first failing command and the attempt fails naming the step and its log — medium · example · the log and the fix prompt · acceptance · ac-command-list-stops
- a failing before-gate step fails the attempt into the fix loop with no later step run — medium · example · the log and the fix prompt naming fmt and its log · acceptance · ac-step-exit
- a plain step that writes a protected file fails the attempt naming the step and the path — medium · example · the protected-paths failure naming fmt and .ruleset.json · acceptance · ac-plain-step-protected
- each attempt records every before-gate step with exit code, time and changed paths, and a writer with its tree and blobs — medium · example · the gate-attribution records' beforeGate entries read raw · acceptance · ac-step-record
- a gate step that writes, in a profile with a protected writer, fails the attempt naming the step and the paths — medium · example · the attempt failure naming the command, src/generated.ts and beforeGate · acceptance · ac-gate-write-with-writer
- a writer that changes a protected path outside its protectedWrites is refused, its writes undone, and the phase paused with no fix attempt counted — medium · example · worktree files, run and phase status, and exit code as for a refused gate step · acceptance · ac-writer-outside
- a failed attempt's tightening is discarded before the fix turn and the next attempt re-runs the checks in order — medium · example · the files the fix turn sees and attempt 2's log · acceptance · ac-fix-loop

### Implementation order

1. Harness and its step scripts
2. Runner tests (a) to (f)
3. Writer tests (g) to (i)
4. Local check that each test fails on its assertion without the marker

### Excluded scope

- Any source change or stub.
- Commit shape after a passing gate (phase-08).
- Cases that pass today: a writing gate step without a writer, the agent check before any step (phase-07 in-phase).

### Verification

With markers, both files pass. With markers removed locally, every test fails on an `expect`, because no before-gate step runs yet, and none fails on an import, a type or a harness crash.

### Expected handoff content

Record the harness's exported API, the step scripts and what each writes and logs, each test's assertions, the gate-attribution fields the record test reads, and confirmation that each test fails for its stated reason without the marker. Explain any deviation from the planned files.

### Commit subject

`test(gate): add acceptance tests for the before-gate runner`

### Commit body

Freeze, at executePlan's entry, how an attempt runs its before-gate steps: global then profile then gate, command lists and their first failure, a failing step, a plain step's protected write, a writer refused for writing outside its files, a writing gate step beside a writer, a failed attempt's tightening discarded, and the per-attempt record. Every test carries the expected-failure marker until the runner lands.

---

## phase-07 — Before-gate runner in the fix loop {#phase-07-before-gate-runner}

**Recommended model:** claude-opus-5-5
**Recommended effort:** xhigh
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases. This phase designs a new stage of the fix loop and new git plumbing, on a security boundary.

Each gate attempt checks the agent's changes first. It then runs the global and the profile's before-gate steps in order, judging each step's changes, and only then the gate. A plain step that writes a protected path fails the attempt. A writer that writes another protected path is refused and pauses the phase. A failing step fails into the fix loop. A writing gate step fails beside a writer. A failed attempt's tightening is put back. Every step run is recorded in the gate attribution, whose 0.43.0 shape this phase freezes as a history module.

### Detailed instructions

- Remove the expected-failure markers from `tests/integration/beforeGateRunner.test.ts` and `tests/integration/beforeGateWriters.test.ts`. That is the only change to them and to `tests/helpers/beforeGateRun.ts`.
- Git port (`src/ports/git.ts`, `src/infra/git.ts`, `src/infra/fakes/git.ts`). Add `worktreeTree(cwd)`: the tree id of the worktree's whole state, untracked non-ignored files included, built with a temporary index file seeded from the real one (`GIT_INDEX_FILE`, `git add -A`, `git write-tree`), never touching the real index. Add `changedPathsBetweenTrees(cwd, a, b)`. Add `restoreWorktreeToTree(cwd, from, to)`: every path that differs between `from` and `to` is written back to `to`'s content or deleted when `to` lacks it, leaving ignored files alone. Add `blobIds(cwd, tree, paths)`. Add `tests/integration/gitWorktreeTreeContract.test.ts`, one suite run against the fake and the real adapter.
- Extend `src/domain/gate/beforeGate.ts` with the pure judgement of one step's changes, given the effective list: a plain step with a protected path changed gives `protected`; a writer with a protected path changed outside its `protectedWrites` gives `refused`; otherwise `pass` or `accepted`.
- Create `src/app/beforeGate.ts`, which runs the run order's steps for one attempt. For each step: take `treeBefore = worktreeTree`. Run each command of the step in the phase worktree through the Shell port, as phax.json writes it, with stdin not connected and no argument or variable added, its output going to `<attempt log stem>.before-gate.<id>.log`. Stop at the first non-zero exit. After the last command, take the tree after, diff the two, and judge. A writer that is refused has the worktree restored to `treeBefore`. Return each step's entry, including `treeBefore`, `changed` and, for writers, `written` blobs.
- Attempt order in `src/app/fixLoop.ts`. (1) Agent check: today's `checkProtectedPaths` against the phase base, before any step. A protected change fails the attempt as today, and no before-gate or gate step runs. (2) Before-gate steps. A failing step fails the attempt into the fix loop, naming the step and its log, and no later step runs. A plain step's protected change is a protected-paths failure naming the step. A refused writer records the gate as rejected and pauses the phase, with no fix prompt and no fix attempt counted, through the same path a refused gate step takes today (`GateStepRefusedError` or a sibling the pause handling also accepts), so `phax resume <run> --yes` re-enters at the agent check, the before-gate steps and the gate with a fresh budget. (3) Gate steps. When the run order holds a writer, take the worktree tree before each gate step and fail the attempt as soon as one changes it, naming the command and the paths and saying `a gate only reads in a profile with a protected writer; move this step to beforeGate`. Without a writer, gate steps run exactly as today. (4) The after-gate protected check stays as today in runs without a writer. In runs with one, the per-step and gate-write checks replace it.
- A failed attempt in which a writer ran (gate failure, gate-write failure, or a later step's failure) puts the worktree back to the tree taken just before the first writer, before the next agent turn or pause (§5.27).
- `GateOutcome` gains `beforeGate: { phaseTree: string | null, writers: [{ id, treeBefore, treeAfter, changed }] }` for phase-08. In this phase the phase commit still takes the whole worktree. Phase-08 splits it.
- Freeze today's gate-attribution shape first, before changing it (q-attribution-record). Create `src/schemas/history/gate-attribution/0.43.0.ts`, a standalone module in the style of `0.33.0.ts`: a header comment naming the releases that wrote it and the rule that it is never edited and only `src/schemas/persisted.ts` may import it in phax, a copy of the current shape from `src/schemas/gateAttribution.ts` that imports nothing but `effect`, and the exports `GateAttributionV0_43_0Schema`, the type `GateAttributionV0_43_0` and `decodeGateAttributionV0_43_0`. Import it in `packages/schemas/src/formats/recordTimeline.ts` as the `0.43.0` release (the shape map, the decoder list and the union types beside `0.33.0`), and export its schema and type from `packages/schemas/src/index.ts` beside the 0.33.0 ones and the new current shape. Add its `packages/schemas/history.lock.json` line, its behaviour-corpus and format-registry lines (`tests/behaviourCorpus/cases/formats/gate-attribution.json`, `tests/helpers/property/formatRegistry.ts`, and `tests/behaviourCorpus/subjects.ts` or the digests if they need it), and the schemas package's export and type tests, as the gate-step-times run did for 0.33.0. Refresh the package's derived files with `pnpm exec tsx scripts/schemas-check.ts --write`. It writes the lock line, the format's `next` snapshot and the generated current-shape names.
- Never edit `tests/unit/architecturalGuards.test.ts`. The operator's pre-run lift adds a `CLOSURE_SRC_PENDING` list holding `src/schemas/history/gate-attribution/0.43.0.ts`, which the closure check tolerates, and the restore after the merge is the operator's too. If that list is missing, or if the package's closure brings in any `src/` module other than the frozen one, stop and say so in the handoff rather than working around the guard.
- Then grow the current shape. In `src/schemas/gateAttribution.ts`, the attribution gains the required `beforeGate` array (`id`, `command` as written, `exitCode`, `changed`, `time`, `outcome`; writers also `treeBefore` and `written: [{ path, blob }]`) and the required `gateWrites` field (null, or a pass, or a fail with the command and the paths), under the format's new current stamp. In `src/schemas/persisted.ts`, read a 0.43.0-stamped file through the frozen module, lifted with `beforeGate: []` and `gateWrites: null`. Update the behaviour corpus's gate-attribution cases for the current shape, adding constraint cases for the new fields.
- `src/domain/gate/fixPrompt.ts`: name a failed before-gate step and its log, a plain step's protected change, and a writing gate step with its paths. `src/app/resumeInstructions.ts`: after a refused step, say `phax resume <run> --yes runs the agent check, the before-gate steps and the gate again`. Print the spec's §6 lines for a refused step.
- In-phase tests: `tests/unit/beforeGateJudge.test.ts` (judgement table) and `tests/integration/beforeGateInPhase.test.ts`. Cover a profile with no writer whose gate step rewrites a non-protected file (the attempt passes and the file is in the phase commit), the same gate step beside no writer in the spec's paired case, an agent edit of `debt-baseline.json` that fails before any step runs (the fix prompt names the path as today), and a phase paused on a refused writer that `phax resume <run> --yes` runs again with a fresh fix budget. Use `tests/helpers/beforeGateRun.ts` without changing it.

### Planned files to create

- `src/app/beforeGate.ts`
- `src/schemas/history/gate-attribution/0.43.0.ts`
- `packages/schemas/snapshots/gate-attribution/next.schema.json`
- `tests/integration/gitWorktreeTreeContract.test.ts`
- `tests/unit/beforeGateJudge.test.ts`
- `tests/integration/beforeGateInPhase.test.ts`

### Planned files to edit

- `tests/integration/beforeGateRunner.test.ts`
- `tests/integration/beforeGateWriters.test.ts`
- `src/ports/git.ts`
- `src/infra/git.ts`
- `src/infra/fakes/git.ts`
- `src/domain/gate/beforeGate.ts`
- `src/app/fixLoop.ts`
- `src/app/executePlan.ts`
- `src/domain/gate/fixPrompt.ts`
- `src/schemas/gateAttribution.ts`
- `src/schemas/persisted.ts`
- `packages/schemas/history.lock.json`
- `packages/schemas/src/formats/recordTimeline.ts`
- `packages/schemas/src/index.ts`
- `tests/helpers/property/formatRegistry.ts`
- `tests/behaviourCorpus/cases/formats/gate-attribution.json`
- `tests/behaviourCorpus/cases/encode/gate-attribution.json`

### Optional files that may be edited

- `src/app/gates.ts`
- `src/app/gateAttribution.ts`
- `src/app/protectedPathsCheck.ts`
- `src/app/resumeInstructions.ts`
- `src/app/resume.ts`
- `src/domain/errors.ts`
- `src/domain/events.ts`
- `src/domain/reducer.ts`
- `src/domain/gate/attemptFiles.ts`
- `src/schemas/gateTimeLift.ts`
- `src/schemas/schemaUrl.ts`
- `src/schemas/release.ts`
- `src/cli/definitions/runOutcome.ts`
- `src/cli/definitions/recordsExplain.ts`
- `src/app/recordsExplain.ts`
- `packages/schemas/src/generated/index.ts`
- `packages/schemas/shipped-json.json`
- `tests/type/schemasPackage.ts`
- `tests/behaviourCorpus/subjects.ts`
- `tests/behaviourCorpus/baseline/snapshot-digests.json`
- `tests/unit/gateAttribution.test.ts`
- `tests/unit/gateAttribution.reader.test.ts`
- `tests/unit/persisted.test.ts`
- `tests/unit/schemasPackage/exports.test.ts`
- `tests/unit/schemasPackage/currentShapes.test.ts`
- `tests/unit/schemasPackage/documents.ts`
- `tests/unit/schemasPackage/recordTimeline.test.ts`
- `tests/unit/schemas/acceptanceRecordLiftCases.ts`
- `tests/integration/fixLoop.test.ts`
- `tests/integration/gateStepTimes.test.ts`
- `tests/integration/gateRefusal.test.ts`
- `tests/integration/protectedPathsGate.test.ts`

### Boundary contracts

Fix loop (consumer) → `src/app/beforeGate.ts` (producer): one result per step with `treeBefore`, `changed`, the judgement and, for writers, the written blobs. Git port (producer) → before-gate runner (consumer): worktree trees without touching the real index, tree diffs, restores and blob ids, held to one contract suite for the fake and the real adapter. Fix loop (producer) → commit step (consumer, phase-08): `GateOutcome.beforeGate` with the phase tree and each writer's trees. gate-attribution.json (producer) → `phax records explain`, `src/schemas/persisted.ts` and the schemas package (consumers): the current shape carries the before-gate entries and the gate-write check per attempt, and a 0.43.0-stamped file decodes through the frozen module and lifts with none.

### Test strategy

- every acceptance test of beforeGateRunner and beforeGateWriters passes with its marker removed — medium · example · the frozen acceptance tests · in-phase
- without a protected writer a gate step that rewrites a non-protected file passes and its write is in the phase commit — medium · example · attempt result and the phase commit's tree · in-phase · ac-writing-gate-step-runs
- the same writing gate step passes in a profile with no writer while failing beside one — medium · example · the two attempts' results · in-phase · ac-gate-write-with-writer
- an agent's protected change fails the attempt before any before-gate or gate step runs — medium · example · empty step log and the fix prompt naming debt-baseline.json · in-phase · ac-agent-check-first
- resume after a refused step re-runs the agent check, the before-gate steps and the gate with a fresh fix budget — medium · example · the step log after resume and the attempt counter · in-phase · ac-resume-after-refusal
- a step's changes are judged pass, protected, accepted or refused exactly by the table — small · table · judgement per (step kind, changed set, protectedWrites) · in-phase · ac-writer-outside
- the fake and the real git adapter agree on worktree trees, diffs, restores and blob ids — medium · contract · shared suite · in-phase
- a gate attribution of the previous stamp still reads, lifted with no before-gate entries — small · example · readGateAttributionFile result · in-phase · ac-step-record

### Implementation order

1. Git port methods and their contract suite
2. Pure step judgement
3. Before-gate runner app module
4. Fix loop order: agent check, steps, gate with gate-write check, restore on failure, refusal pause
5. Freeze the 0.43.0 gate-attribution module with its lock line, package import and export, corpus and registry lines
6. Grow the current shape and the persisted reader's lift; schemas-check --write
7. Fix prompt and resume wording
8. Acceptance markers removed; in-phase tests

### Excluded scope

- Splitting the phase commit and step commits, the commit-only resume, later checks against the last commit, reset (phase-08).
- Any change to the acceptance test files beyond removing markers.
- Enforcing read-only gates in runs without a writer (spec non-goal).
- Editing tests/unit/architecturalGuards.test.ts: the CLOSURE_SRC_PENDING lift and its restore are the operator's.

### Verification

On a temporary repository with the spec's example config and scripted steps, a run's attempt logs show the agent check, `fmt`, `prune-debt` and then the gate. A refused writer leaves the worktree as before the step, with the phase paused. `pnpm dev records explain` on the phase still reads its attribution. `pnpm exec tsx scripts/schemas-check.ts` passes, and the closure guard passes with the operator's `CLOSURE_SRC_PENDING` entry.

### Expected handoff content

Record the Git port method names and signatures, the path and exports of `src/app/beforeGate.ts`, the exact `GateOutcome.beforeGate` shape phase-08 consumes, the gate-attribution current shape and its new stamp, the frozen module's path and exports and every package, lock, corpus and registry line added for it, the before-gate log naming, how a refusal reaches the pause, and that the phase commit still holds the whole worktree. Say whether the package's closure brings in any `src/` module other than the frozen one (expected: none) and whether `CLOSURE_SRC_PENDING` was present. Remind the operator of the restore after the merge. Explain any deviation from the planned files.

### Commit subject

`feat(gate): run before-gate steps between the agent check and the gate`

### Commit body

Each attempt checks the agent's changes against the phase base first, then runs the global and the profile's before-gate steps in order, judging each step's changes against the tree taken before it, then the gate. A failing step or a plain step's protected write fails the attempt into the fix loop. A writer that writes another protected path is refused, undone and paused for the operator. In a profile with a writer, a gate step that writes fails the attempt. A failed attempt's tightening is put back before the next turn. Every step run is recorded in the gate attribution, whose 0.43.0 shape is frozen as a history module.

---

## phase-08 — Step commits, commit-only resume, later checks and reset {#phase-08-step-commits}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases. This phase reshapes the commit sequence that resume, records and reset rely on.

When the gate passes, the phase commit holds the tree taken before the first protected writer, followed by one step commit per writer that changed anything, each ending with `Phax-Before-Gate: <id>`. A commit-only resume admits only the recorded writes and makes only the missing commits. The handoff check and a held phase's re-entry judge against the last commit. `phax reset-phase` discards the step commits with the phase commit and names them.

### Detailed instructions

- In `src/app/commit.ts`, add `stepCommitMessage`. The subject is `chore(phax): <id> after <phase id>`, the body is `Files written by the before-gate step <id>: <paths>`, and the trailers are `Run-Id`, `Short-Name`, `Phase-Title`, `Phax-Before-Gate` and `Gate-Log` (relative, as for the phase commit), never `Phase-Id`.
- Git port: add `commitTree({ cwd, tree, message })`. It sets the index to the given tree and commits on the current branch, leaving the worktree untouched. Extend `tests/integration/gitWorktreeTreeContract.test.ts`, or the existing commit contract suite, so both adapters run it.
- `src/app/executePlan.ts`, on gate success. When `GateOutcome.beforeGate.phaseTree` is null, commit as today. Otherwise the phase commit holds `phaseTree`, then for each writer whose `changed` is not empty, in run order, a step commit holds its `treeAfter`. After the last commit the index equals the worktree. `CommitCreated` and the phase status's `commitHash` stay the phase commit's, so `diff.patch` and the phase record stay the phase commit's.
- Commit-only resume (today's check at `isResumeFromCommit`). Compute the worktree's protected changes against the phase base. Admit a change only where the path is in a writer's `written` list in the passing attempt's record and the worktree file's blob id equals the recorded one. Anything else pauses as a failed commit, naming the path. Then make only the missing commits. The phase commit exists when the status has `commitHash` on the branch. Step commits are found by `git log <phase commit>..HEAD` with `Run-Id: <run>` and `Phax-Before-Gate: <id>`. Make the missing ones in order from the recorded trees (writer i's `treeAfter`; the last is the worktree tree). A recorded tree absent from the object database pauses as a failed commit, naming it.
- The handoff check (`src/app/handoffGeneration.ts`) and a held phase's re-entry and close base (`src/app/closeStop.ts`, `src/app/interactiveStop.ts` as needed) judge against the phase's last commit: the last step commit when any exists, else the phase commit. Derive it from git as above, through one helper used by both.
- `phax reset-phase` (`src/app/resetPhase.ts`, `src/cli/definitions/resetPhase.ts`): the preview names the phase commit and each step commit (short hash and subject). Running with `--yes` leaves neither on the run's branch.
- Records: `phax records explain` on a step commit says it is the before-gate step `<id>`'s commit after phase `<phase>` of run `<run>`, and points to that phase's record. It never treats the step commit as the phase's own commit. Check that `src/app/recordsList.ts`, `src/app/resolveLandedRun.ts`, `src/app/findingLanded.ts` and `src/app/completeRunArtifacts.ts` never take a step commit for a phase commit where they grep `Run-Id`, and fix any that would.
- Tests in `tests/integration/stepCommits.test.ts`, built on `tests/helpers/beforeGateRun.ts` without changing it. (1) The agent changes `src/totals.ts`, `fmt` reformats it, and `prune-debt` drops a `debt-baseline.json` entry and rewrites `src/totals.ts`. The phase commit holds `src/totals.ts` as before `prune-debt` and no `debt-baseline.json` change. The next commit holds only `prune-debt`'s changes and ends with `Phax-Before-Gate: prune-debt`. (2) `prune-debt` changes nothing: there is a phase commit only. (3) Pause as a failed commit after the gate passed (inject a commit failure as existing commit-failure tests do), then edit `debt-baseline.json` by hand: resume pauses as a failed commit naming the path. Restore it: resume makes both commits. (4) The phase commit exists and the step commit failed: a commit-only resume makes only the step commit. (5) The handoff check does not report `debt-baseline.json`. (6) A held phase with both commits: the reset preview names both, and `--yes` removes both. Add `tests/unit/stepCommitMessage.test.ts`.

### Planned files to create

- `tests/integration/stepCommits.test.ts`
- `tests/unit/stepCommitMessage.test.ts`

### Planned files to edit

- `src/app/commit.ts`
- `src/app/executePlan.ts`
- `src/ports/git.ts`
- `src/infra/git.ts`
- `src/infra/fakes/git.ts`
- `src/app/handoffGeneration.ts`
- `src/app/closeStop.ts`
- `src/app/resetPhase.ts`
- `src/cli/definitions/resetPhase.ts`
- `src/app/recordsExplain.ts`
- `src/cli/definitions/recordsExplain.ts`
- `tests/integration/gitWorktreeTreeContract.test.ts`

### Optional files that may be edited

- `src/app/interactiveStop.ts`
- `src/app/stopInfo.ts`
- `src/app/resume.ts`
- `src/app/recordsList.ts`
- `src/app/resolveLandedRun.ts`
- `src/app/findingLanded.ts`
- `src/app/completeRunArtifacts.ts`
- `src/app/writeRecord.ts`
- `src/domain/resetPhaseRefusal.ts`
- `tests/integration/gitCommitChangedPathsContract.test.ts`
- `tests/integration/resumeFromCommit.test.ts`
- `tests/integration/protectedPathsHandoff.test.ts`
- `tests/integration/heldStopClose.test.ts`
- `tests/integration/recordsExplain.test.ts`
- `tests/integration/writeRecord.test.ts`
- `tests/e2e/resetPhase.test.ts`

### Boundary contracts

Fix loop (producer, phase-07) → commit step (consumer): `GateOutcome.beforeGate` with `phaseTree` and each writer's `treeBefore`, `treeAfter` and `changed`. Commit step (producer) → handoff check, held re-entry, reset and records (consumers): a phase commit carrying `Phase-Id`, followed by step commits carrying `Phax-Before-Gate` and no `Phase-Id`, found in git after the phase commit. Passing attempt record (producer) → commit-only resume (consumer): each writer's written paths and blob ids.

### Test strategy

- the phase commit holds the tree before the first writer and the next commit holds only the writer's changes, ending with its trailer — medium · example · git show of both commits and their trailers · in-phase · ac-commits
- a writer that changes nothing leaves the phase commit only — medium · example · git log of the run branch · in-phase · ac-no-write-no-commit
- a commit-only resume admits only the recorded write and pauses otherwise — medium · example · the pause naming debt-baseline.json, then both commits after the restore · in-phase · ac-commit-resume
- a commit-only resume makes only the missing step commit — medium · example · git log shows one phase commit and one step commit · in-phase · ac-commit-resume-missing
- the handoff check judges against the last commit and does not report the writer's file — medium · example · handoff check result · in-phase · ac-after-commit
- reset-phase previews both commits and removes both — medium · example · preview text and git log after --yes · in-phase · ac-reset
- the step commit message carries the subject, body and trailers in order and no Phase-Id — small · example · expected message text · in-phase · ac-commits
- the fake and the real git adapter agree on committing a given tree — medium · contract · shared suite · in-phase

### Implementation order

1. Step commit message
2. Git port commitTree with its contract case
3. Commit split in executePlan
4. Commit-only resume: admission check, then missing commits
5. Last-commit helper for the handoff check and held re-entry
6. Reset preview and removal
7. Records explain and Run-Id readers
8. Tests

### Excluded scope

- Changing the phase status shape (step commits are found in git).
- Rendering before-gate entries in records explain beyond recognising a step commit.
- Docs (phase-10).

### Verification

On a temporary repository with the spec's example config, a passing phase whose writer prunes gives two commits matching the spec's §6 step-commit surface. `pnpm dev reset-phase` previews both, and `pnpm dev records explain <step commit>` names the step and its phase.

### Expected handoff content

Record the step commit message format, the `commitTree` port method, the last-commit helper's path and name, how step commits are found in git, the commit-only resume's admission rule, and which Run-Id readers needed a change. Explain any deviation from the planned files.

### Commit subject

`feat(commit): commit each protected writer's changes after the phase commit`

### Commit body

When the gate passes, the phase commit holds the tree taken before the first protected writer ran, and each writer that changed anything gets a step commit with its changes, ending with Phax-Before-Gate: <id>. A commit-only resume admits only the writes the passing attempt recorded and makes only the missing commits. The handoff check and a held phase's re-entry judge against the last commit, phax reset-phase discards and names the step commits, and records explain never takes a step commit for the phase's own.

---

## phase-09 — Prove the prune scripts only prune, formatted {#phase-09-prune-scripts}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium

Tests show that this repository's lint and knip baseline prunes drop or lower entries and add none, and that the files they write are what `pnpm format` leaves. The prune steps can then run as protected writers without a formatter after them.

### Detailed instructions

- In `tests/unit/lintBaseline.test.ts`, start from a baseline with one entry no diagnostic matches and one count above the code's, plus a report holding a diagnostic absent from the baseline. Assert that `prune` drops the stale entry, lowers the count, and adds no entry for the new diagnostic. Add a fast-check property on a fixed seed: for generated baselines and reports, every pruned entry exists in the baseline and no count rises.
- In `tests/unit/knipBaseline.test.ts`, the same for `prune`: an entry no finding matches is dropped, and no entry is added for a new finding. Add the same fixed-seed property.
- Formatting: assert that `renderBaseline(parseBaseline(text))` equals `text` byte for byte for the committed `lint-baseline.json` and `knip-baseline.json` (read, never written). The committed files pass `pnpm format:check`, so this proves the scripts write what `pnpm format` leaves. Also assert that rendering a pruned baseline equals what the renderer gives for the same entries written by hand in the committed file's style.
- Do not edit `scripts/lint-baseline.ts`, `scripts/knip-baseline.ts`, `scripts/lintBaseline.ts` or `scripts/knipBaseline.ts` unless a test shows their output is not stable or a prune adds an entry. If one does, make the smallest change and record why. Never edit the baselines themselves (protected).

### Planned files to create

- (none)

### Planned files to edit

- `tests/unit/lintBaseline.test.ts`
- `tests/unit/knipBaseline.test.ts`

### Optional files that may be edited

- `scripts/lintBaseline.ts`
- `scripts/knipBaseline.ts`
- `scripts/lint-baseline.ts`
- `scripts/knip-baseline.ts`

### Test strategy

- the lint and knip prunes drop stale entries and lower counts and add no entry for a new finding — small · example · expected pruned baselines · in-phase · ac-tighten-command
- a prune never adds an entry nor raises a count — small · property · pruned entries are a subset with counts not above the baseline's (fixed seed) · in-phase · ac-tighten-command
- rendering the committed baselines reproduces them byte for byte, so the prune writes formatted files — small · metamorphic · renderBaseline of parseBaseline equals the committed file · in-phase · ac-tighten-command

### Implementation order

1. Lint prune examples and property
2. Knip prune examples and property
3. Render round trip on the committed files

### Excluded scope

- This repository's phax.json and the baselines themselves.
- Any script change the tests do not require.

### Verification

Both test files pass, and the scripts are unchanged unless a failing test required a change, which the handoff explains.

### Expected handoff content

List the cases and properties added, the fixed seeds, and whether any script needed a change (expected: none) and why. Explain any deviation from the planned files.

### Commit subject

`test(scripts): prove the baseline prunes only prune and write formatted files`

### Commit body

The lint and knip baseline prunes drop stale entries and lower counts, never add an entry, and render the committed baselines byte for byte, so their output is what pnpm format leaves. This is what lets them run as protected before-gate writers with no formatter after them.

---

## phase-10 — Document before-gate steps, the snapshot and the migration {#phase-10-docs}

**Recommended model:** claude-sonnet-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief names claude-sonnet-5 for the docs phase.

An operator whose gate reads a baseline or a ratchet learns from docs/gate-profiles.md how to declare a before-gate step and a protected writer, and how a run prunes without lifting the protection. docs/security.md describes protected paths with origins and writers, and docs/upgrading.md gives the migration to the object profile.

### Detailed instructions

- `docs/gate-profiles.md` (the spec's §11 page; reader: an operator whose gate reads a baseline or a ratchet the phases may pay down). Describe the profile object, the global and per-profile `beforeGate`, the run order (global, then profile, then gate), command lists, protected writers (`protectedWrites`, `runsFrom`), the writer-last rule, step commits and their trailer, a failed attempt's tightening discarded, the refusal pause, and that a gate only reads beside a writer. Use the spec's §11 example. Give as advice for writer commands, not as something phax does, that a command which wants to be authoritative can start from `git show HEAD:<file>`, HEAD being the phase base while the before-gate steps run. Replace 'a run takes the steps phax.json holds when it runs' with 'when it starts, or at the last `--reload-config`', and rewrite the 'Resume keeps the profile' section for the snapshot. That section covers `config-snapshot.json`, `phax resume --reload-config`, a refused reload keeping the snapshot, and config read from the main checkout.
- `docs/security.md`, 'Protected paths': the effective list and its origins, security.json version 4, that phax.json alone declares protection, native rules covering writer paths, the agent's commands (plain steps allowed as gate steps are; phax never adds a writer's command, and does not refuse, narrow or deny a configured allowance that happens to cover it), the agent check before any step, which catches a protected file the agent changed by running a writer's command or any other way, the per-step checks, the commit-only resume's admission of recorded writes, and the stated limit that a phase can change what a command reaches outside its `runsFrom` (node_modules, the lockfile, package.json, the interpreter).
- `docs/upgrading.md`: the required migration for this release. Each profile becomes `{ protectedPaths, beforeGate, steps }`, a top-level `beforeGate` is added, writing steps move out of the gate into `beforeGate`, and tolerance files move from the global list into a writer's `protectedWrites`, with its `runsFrom`. Show before and after, and say that `phax init` emits the new shape and that `phax schema upgrade` does not rewrite profiles.
- Keep every example a made-up project, as the spec's are. Do not describe this repository's phax.json as already migrated. Check that links and anchors resolve under `pnpm site:build`.

### Planned files to create

- (none)

### Planned files to edit

- `docs/gate-profiles.md`
- `docs/security.md`
- `docs/upgrading.md`

### Optional files that may be edited

- `README.md`
- `docs/cli/reference.md`

### Test strategy

- (none)

### Implementation order

1. docs/upgrading.md migration
2. docs/gate-profiles.md
3. docs/security.md

### Excluded scope

- Release notes (written at release).
- This repository's phax.json.

### Verification

The site build renders the three pages with no broken link. Every config example in them loads with `pnpm dev validate` in a temporary repository.

### Expected handoff content

List the sections added or rewritten per page and the examples used. Restate the operator's follow-up on main after the merge: restore the closure guard by moving `src/schemas/history/gate-attribution/0.43.0.ts` into `CLOSURE_SRC_ALLOWLIST` and removing `CLOSURE_SRC_PENDING`; install this build; rewrite phax.json with `format` as the global before-gate step, `prune-lint` and `prune-knip` as writers in `standard`, `pnpm format` out of `steps` with `pnpm format:check` kept, and both baselines out of the global `protectedPaths`; check that `tsx` resolves on a phase worktree's PATH; optionally drop the array branch of `tests/unit/site/gate.test.ts`; and run `phax validate`. Explain any deviation from the planned files.

### Commit subject

`docs: document before-gate steps, protected writers, the config snapshot and the migration`

### Commit body

docs/gate-profiles.md shows how a run prunes a protected baseline through a before-gate writer, with the snapshot and --reload-config. docs/security.md describes the effective protected list with origins and the writer's contract, and docs/upgrading.md gives the migration to object profiles and a top-level beforeGate.
