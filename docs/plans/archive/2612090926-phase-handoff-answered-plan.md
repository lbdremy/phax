---
status: Completed
source-spec: docs/specs/2612071502-phase-handoff-answered.md
completes-spec: true
approved:
  date: 2026-12-09
  baseline: 0d35cbd
---
# Phase handoff answered

This plan turns a headless phase's handoff into a structured `phase-handoff` document. Before the handoff turn, phax writes `.phax-context/handoff.json`, a draft that already lists every deviation of the phase's reconciliation. The agent fills the draft only through four `phax handoff` commands (`justify`, `add`, `check`, `deviations`). phax then judges the draft with one decoder and one exact coverage check, which `phax handoff check` shares. A refused draft is sent back to the same session at most twice. Gaps that remain are recorded in `phase-handoff-findings.json` and never stop the run. A draft that still does not decode leaves the phase in `handoff_failed` and pauses the run with reason `handoff-refused`. The reconciliation gains `renamed` and `deleted` deviation kinds, and a planned file that was moved or deleted is no longer reported missing. Every reader reads the document or its phax-rendered Markdown: the next prompt, the stop seeds, the review handoff, the compliance review, the PR body and `phax records explain`. No literal path matching survives.

The order runs from core to surface:

1. the reconciliation's deviation kinds (phase-01);
2. the two new formats (phase-02);
3. the `phax handoff` commands, as an acceptance pair (phases 03 and 04);
4. the handoff turn's grants (phase-05);
5. the handoff events (phase-06);
6. the handoff turn (phase-07);
7. the pause and the resume (phase-08);
8. the readers (phase-09);
9. the docs (phase-10).

Operator lift before the run: `tests/unit/architecturalGuards.test.ts` must carry a `CLOSURE_SRC_PENDING` list naming exactly these four modules: `src/schemas/deviation.ts`, `src/schemas/phaseHandoff.ts`, `src/schemas/handoffFindings.ts` and `src/schemas/history/phase-file-reconciliation/0.26.0.ts`. Each of them imports only `effect` and modules already in `CLOSURE_SRC_ALLOWLIST` (`src/schemas/strictString.ts`, `src/schemas/answerStamp.ts`, `src/schemas/schemaUrl.ts`), and the four import one another. No phase edits the guard. A phase stops and says so in its handoff if any other `src/` module enters the closure. Restore the guard after the merge.

knip runs at every gate in default and `--production --strict` mode, and its baseline is protected. Every new `src/` module and export must therefore be reached from the CLI or the schemas package by the end of the phase that adds it. Each phase adds only the exports it uses. Stale baseline entries are pruned by the `prune-knip` before-gate step.

Tests never read `~/.phax`, `~/.claude`, `~/.codex`, `~/.vibe` or the global git config. They use a temporary PHAX home, `tests/helpers/isolateGit.ts`, the fake backend, and fake provider binaries that record argv and environment (`tests/helpers/recordingProviders.ts`). A test that starts the phax CLI as a process gets its own temporary repository as its working directory.

## Gate profile

`standard`

## Required commands

- `pnpm exec tsx`
- `pnpm gen:usage-spec`
- `pnpm docs:cli`
- `pnpm test:property:deep`

Every command above is already in `security.agentCommands` of phax.json, so no security configuration change is needed. `pnpm exec tsx` runs `scripts/schemas-check.ts` (with and without `--write`). `pnpm gen:usage-spec` and `pnpm docs:cli` regenerate `phax.usage.kdl`, `docs/cli/reference.md` and README's generated CLI block. `pnpm test:property:deep` runs the persisted-format properties once after a format is registered. Never hand-edit a generated file.

## Technical arbitrations

- Document field names (§10 left open): the spec's indicative names are kept, `delivered`, `decisions[{decision, why}]`, `locations[{path, names}]`, `mustKnow`, `deviations` and `deviationJustifications[{paths, why}]`. The `phax handoff add` fields are `delivered`, `decision` (with `--why`), `location` (with `--names a,b`) and `must-know`. A location's `names` is a non-empty list and `--names` is required. Loss accepted: a location that exports nothing (a doc page) must still name something, its title for example.
- Draft and document: `phase-handoff` publishes one schema, the accepted document. There `delivered` has at least one entry, and every reason, decision, path and name is non-empty. The draft phax writes has the same keys and types, but `delivered` and the other section lists are empty. The commands read it through a draft schema in the same module, which differs only by allowing `delivered: []`. The draft as written is refused by the judge with a `delivered` finding (ac-unfilled). Loss accepted: an editor validating the draft against the published schema flags `delivered` until it is filled, which is exactly the refusal the spec asks for.
- One deviation derivation: `src/schemas/deviation.ts` holds the deviation kinds, the `Deviation` schema, `deviationsOf(lists)` and the 0.26.0 lift's list fix-up. The domain's `reconcile`, phax's persisted reader and the schemas package's `toLatestPhaseFileReconciliation` all derive deviations through this one module. Loss accepted: a pure rule lives under `src/schemas/` and joins the package's closure, so that a reconciliation lifted by the package can never disagree with one phax computes.
- Rename into a planned path (§10 left open): when git reports a rename whose new path is planned to create, the new path counts as created as planned. When the new path is planned to edit, it counts as `createdButPlannedEdit`. When it is optional, it counts as optional touched. In all three cases the old path becomes a `deleted` deviation, as git would report the change without rename detection. Any other rename is one `renamed` deviation named by its new path. A planned path that was renamed away or deleted leaves `missingPlannedCreate` and `missingPlannedEdit`. A unit test in phase-01 pins each case. Loss accepted: an agent asked to create a planned file that it wrote by moving an old one still justifies the old path's removal.
- Deviation order and finding order: `deviations` lists `renamed`, then `deleted`, `unplanned-created`, `unplanned-edited`, `missing-create` and `missing-edit`, each in the reconciliation's own order, one entry per path. The judge returns decoder findings alone when the draft does not decode. Otherwise it returns: first the deviations-list findings (`dropped` in reconciliation order, then `changed`, then `added` in draft order), then `uncovered` in reconciliation order, then `unknown` and `twice` in document order (justification index, then path index). A path named twice gives one finding per occurrence after the first, naming the first occurrence. `phax handoff check` and the post-turn judgment print the same lines in this order.
- Coverage is always judged against the reconciliation's deviations, never against the draft's own `deviations` list. When a draft is accepted with gaps, phax records the document with the reconciliation's `deviations` in place of an altered list. The recorded gaps are then only `uncovered`, `unknown` and `twice` (the `handoff-findings` kinds). Loss accepted: a hand-altered list survives only as a finding during the turn, never in the record.
- Where the commands read: before the handoff turn, phax copies the reconciliation (current shape, `$schema` first) to `.phax-context/file-reconciliation.json`. The commands read only that copy and the draft, never plan.md or another phase, which makes them usable for phax-do. phax's own judgment after the turn uses the run folder's reconciliation. An agent editing the worktree copy changes what its own command says, never phax's verdict.
- Draft on a resume into the handoff turn: phax keeps an existing `.phax-context/handoff.json` when it is a regular file that decodes as a draft and whose `deviations` equals the reconciliation's. Otherwise it writes a fresh draft. A `phax resume` gives two corrective resumes again. Loss accepted: a draft broken beyond decoding loses its filled sections.
- Grants: the four commands are granted narrowly (`phax handoff justify`, `phax handoff add`, `phax handoff check`, `phax handoff deviations`) and only for the handoff turn and its corrective resumes, never for the phase turn or a fix session. They are recorded in the phase's `security.json` with the source `handoff`. This is the operator's q-turn-form decision, held to its narrowest scope. The `handoff` source joins the source literals of `security.json` version 5 without a version bump, as the brief asks for no new legacy variant. Loss accepted: an older phax reading a newer run's `security.json` refuses it at that literal, and a run is finished with the release that started it.
- Corrective resume transcripts: the handoff turn streams to `handoff-generation.jsonl` as today. Corrective resume N streams to `handoff-correction-0N.jsonl`, which the phase record allowlist carries as transcript-class. Each resume is costed under the role `handoff`.
- Rendering (§10 left open): phase-handoff.md has the headings `## What was delivered`, `## Key decisions and why` (`- <decision> — <why>`), `## Exact locations (file paths and exported names)` (`- <path> — <names>`), `## What a reader needs to know` and `## Deviations and their justifications` (`- <why> — ` then the paths as code spans). An empty section renders `- (none)`. The rendering says nothing about a next phase and holds nothing the document does not hold.
- State machine: no new state and no new event. `HandoffMissing` carries `findings` (rendered decoder findings) instead of `missingSections` and fires only for a draft that is still undecodable after the second corrective resume. `HandoffValidated` gains `gaps: number`, is dispatched on every accepted handoff, and is handled without a state change when the phase is `committed`, or `handoff_failed` during a resume. The persisted phase status is unchanged.
- records explain (§5.31): the record's handoff is `structured` when it carries phase-handoff.json. It is `interactive` when it carries a declared stop's files and no phase-handoff.json, since a declared interactive phase's phase-handoff.md is the person's, which §7 leaves unchanged. Otherwise it is `legacy` when it carries phase-handoff.md, else null. Loss accepted: a third kind the spec does not show, rather than calling an interactive phase's handoff `legacy`.
- Acceptance pair: the commands' surface (§6, normative) is frozen first as acceptance tests in phase-03, through the command runner against a declared stub group, and passed by phase-04. The stub is registered in the program, so knip and the usage spec stay whole. ac-call-refused and ac-guard already pass against a declared stub, since the decode refuses the malformed call and the guard reads the classification. Both are therefore in-phase tests. ac-same-check needs phax's post-turn judgment, so it is tested in phase-07. Loss accepted: those three criteria are not frozen before their code.
- Out of scope: the phax-planning skill still tells an agent to explain deviations in phase-handoff.md. Changing it needs `--allow-skill-edits`, and the spec does not ask for it, so it is left for a skill update. `fileReconciliation.mode` keeps deciding only whether deviations are also logged. `summary.md` is unchanged.

---

## phase-01 — Reconciliation reports renames and deletions as deviations {#phase-01-reconciliation-deviations}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases. High effort because the phase freezes a persisted shape and designs one derivation that three readers share across the schemas package's closure.

`file-reconciliation.json` gains a required `deviations` list, with one entry per path, each of kind `unplanned-created`, `unplanned-edited`, `missing-create`, `missing-edit`, `renamed` (named by its new path, with `from`) or `deleted`. A planned file that was renamed away or deleted is no longer listed as missing. The 0.26.0 shape is frozen and still reads, lifted to the new rules.

### Detailed instructions

- Read the preamble's Technical arbitrations first: the one deviation derivation, the rename-into-a-planned-path rule and the deviation order. Then read `src/domain/reconciliation/reconcile.ts`, `src/domain/reconciliation/types.ts`, `src/domain/reconciliation/global.ts`, `src/schemas/reconciliation.ts`, `src/schemas/history/phase-file-reconciliation/0.17.0.ts`, `readPhaseFileReconciliationFile` in `src/schemas/persisted.ts`, `phaseFileReconciliationFormat` and `toLatestPhaseFileReconciliation` in `packages/schemas/src/formats/recordTimeline.ts`, and `docs/property-tests.md` (Registering a format). Also read `docs/plans/archive/2612041352-piped-writers-plan.md` phase-01, which froze a shape the same way.
- Create `src/schemas/deviation.ts`, importing only `effect`. Its header comment says it is in the schemas package's closure and is the one derivation of deviations. It exports:
  - `DEVIATION_KINDS`, in the order `renamed`, `deleted`, `unplanned-created`, `unplanned-edited`, `missing-create`, `missing-edit`;
  - `DeviationKindSchema`;
  - `DeviationSchema`, a union of `{ kind: "renamed", path, from }` and `{ kind: <one of the five others>, path }`, with non-empty strings;
  - the types `Deviation` and `DeviationKind`;
  - `deviationsOf(lists)`, a pure function from the reconciliation's lists (the fields of today's `ReconciliationResult` without `hasDeviations`) to the ordered deviation list;
  - `liftMovedPlannedFiles(lists)`, the fix-up that turns a 0.26.0 or older reconciliation's lists into the new rules.
  Export only what this phase uses.
- The rules `deviationsOf` and the lift implement:
  - A planned path (create or edit) that appears as a rename's `from` or in `deletions` leaves `missingPlannedCreate` and `missingPlannedEdit`.
  - A rename whose `to` is planned to create counts as `createdAsPlanned`. One whose `to` is planned to edit counts as `createdButPlannedEdit`. One whose `to` is optional counts as `optionalTouched`. In each of these cases its `from` becomes a `deleted` deviation.
  - Any other rename is one `renamed` deviation `{ path: to, from }`.
  - Every entry of `deletions` is a `deleted` deviation.
  - The unplanned and missing lists give their own kinds.
  - The order is the kind order above, each kind in list order, and a path appears once (first kind wins).
  `renames` and `deletions` stay as git's facts. `hasDeviations` is `deviations.length > 0`.
- Freeze today's shape before changing it. Create `src/schemas/history/phase-file-reconciliation/0.26.0.ts` in the style of the 0.17.0 module. It has a header comment naming the releases that wrote it (0.26.0 up to this release), saying it is never edited and that in phax only `src/schemas/persisted.ts` imports it, then a copy of the current shape that imports only `effect` and `src/schemas/strictString.ts`. It exports `PhaseFileReconciliationV0_26_0Schema`, the type `PhaseFileReconciliationV0_26_0` and `decodePhaseFileReconciliationV0_26_0`.
- Grow the current shape in `src/schemas/reconciliation.ts`: add the required `deviations: Schema.Array(DeviationSchema)` after `renames`. No optional field and no shim. Add `deviations` to `ReconciliationResult` in `src/domain/reconciliation/types.ts`.
- In `src/domain/reconciliation/reconcile.ts`, compute the lists with the new rules and take `deviations` and `hasDeviations` from `deviationsOf`. `reconcileReview` returns `deviations: []`. In `src/app/executePlan.ts`, the fallback literal used when the persisted reconciliation cannot be read gains `deviations: []`. Change nothing else there.
- In `src/schemas/persisted.ts`, `readPhaseFileReconciliationFile` reads a file stamped below the current stamp through the frozen decoder of its stamp (0.26.0, 0.17.0, pre-schema) and lifts it with `liftMovedPlannedFiles`, so every older file comes back with `deviations` under the new rules. In the schemas package, register the 0.26.0 release in `packages/schemas/src/formats/recordTimeline.ts` (the shape map, the decoder list, the union type). Make `toLatestPhaseFileReconciliation` lift older shapes through `liftMovedPlannedFiles`. Export the frozen schema and type from `packages/schemas/src/index.ts`, and add the module's `packages/schemas/history.lock.json` line.
- Run `pnpm exec tsx scripts/schemas-check.ts --write`. It writes the lock line and `packages/schemas/snapshots/phase-file-reconciliation/next.schema.json`, moves the format's current stamp to the running release in `src/schemas/release.ts`, and refreshes `packages/schemas/src/generated/index.ts` and `packages/schemas/shipped-json.json`. Then run it without `--write` and make it pass. Never hand-edit a generated file.
- Behaviour corpus. Do this as the release rehearsal checks it: `tests/unit/behaviourCorpus/coverage.test.ts` runs against the next snapshot, and the last run's CI failed on exactly this.
  - In `tests/behaviourCorpus/cases/formats/phase-file-reconciliation.json`, add accepted current cases that together set every property path. Between them, one reconciliation holds each of the six kinds and a `renamed` with `from`.
  - Add one refused current case per constraint, each named `constraint <path> <keyword>` as the coverage test expects: a missing `deviations`, an unknown kind, a `renamed` without `from`, an extra key on a deviation, and an empty `path`.
  - Add a 0.26.0 accepted case.
  - Update `tests/behaviourCorpus/cases/encode/phase-file-reconciliation.json`.
  - Add the frozen entry in `tests/helpers/property/formatRegistry.ts`, plus `tests/behaviourCorpus/subjects.ts` or the digests only if their checks ask for it.
  Run the coverage test before committing, and run `pnpm test:property:deep` once on the persisted-format properties. Record the seed and the result in the handoff.
- Update the test builders of reconciliations, starting with `tests/helpers/reconciliationFixture.ts`. A test fixture written as a file with the current stamp gains `deviations`. One written with a literal 0.26.0 stamp stays as it is and is lifted. Never name the opened version in a test: use `CURRENT_STAMPS` or `currentSchemaUrl`.
- Leave `src/domain/reconciliation/global.ts` alone unless a test shows that a planned path moved in its phase still reads `missing` run-wide (it should not, since it leaves the missing lists). Leave `render.ts` and the handoff turn alone: phase-07 changes them.

### Planned files to create

- `src/schemas/deviation.ts`
- `src/schemas/history/phase-file-reconciliation/0.26.0.ts`
- `packages/schemas/snapshots/phase-file-reconciliation/next.schema.json`

### Planned files to edit

- `src/schemas/reconciliation.ts`
- `src/domain/reconciliation/types.ts`
- `src/domain/reconciliation/reconcile.ts`
- `src/schemas/persisted.ts`
- `src/schemas/release.ts`
- `src/app/executePlan.ts`
- `packages/schemas/src/formats/recordTimeline.ts`
- `packages/schemas/src/index.ts`
- `packages/schemas/src/generated/index.ts`
- `packages/schemas/shipped-json.json`
- `packages/schemas/history.lock.json`
- `tests/behaviourCorpus/cases/formats/phase-file-reconciliation.json`
- `tests/behaviourCorpus/cases/encode/phase-file-reconciliation.json`
- `tests/helpers/property/formatRegistry.ts`
- `tests/helpers/reconciliationFixture.ts`
- `tests/unit/reconciliation/reconcile.test.ts`
- `tests/unit/schemas/reconciliation.test.ts`

### Optional files that may be edited

- `src/domain/reconciliation/global.ts`
- `src/app/reconcilePhaseFiles.ts`
- `src/app/handoffGeneration.ts`
- `tests/behaviourCorpus/subjects.ts`
- `tests/behaviourCorpus/baseline/snapshot-digests.json`
- `tests/type/schemasPackage.ts`
- `tests/unit/persisted.test.ts`
- `tests/unit/planPathReaders.test.ts`
- `tests/unit/schemasPackage/documents.ts`
- `tests/unit/schemasPackage/parity.test.ts`
- `tests/unit/schemasPackage/currentShapes.test.ts`
- `tests/unit/schemasPackage/exports.test.ts`
- `tests/unit/schemasPackage/recordTimeline.test.ts`
- `tests/unit/schemasPackage/preSchemaModules.test.ts`
- `tests/unit/reconciliation/render.test.ts`
- `tests/unit/reconciliation/explained.test.ts`
- `tests/integration/reconciliation.test.ts`
- `tests/integration/generateGlobalReconciliation.test.ts`
- `tests/integration/loadReviewHandoffInputs.test.ts`
- `tests/integration/resumeHandoff.test.ts`
- `tests/integration/resumeFromCompletion.test.ts`
- `tests/integration/resumeFromCleanup.test.ts`
- `tests/integration/resume.test.ts`
- `tests/integration/rateLimit.test.ts`
- `tests/integration/perPhaseBranch.test.ts`
- `tests/integration/heldStopClose.test.ts`
- `tests/integration/declaredStopClose.test.ts`
- `tests/integration/reviewHandoff.test.ts`
- `tests/integration/protectedPathsHandoff.test.ts`
- `tests/integration/publishRun.test.ts`
- `tests/integration/persistedProducer.test.ts`

### Boundary contracts

Producer: `reconcile` in `src/domain/reconciliation/reconcile.ts`, through `deviationsOf` in `src/schemas/deviation.ts`. Consumers: file-reconciliation.json (written by `reconcilePhaseFiles`), and later phases' draft, judge and readers. Each deviation is `{ kind, path }`, or `{ kind: "renamed", path, from }`, in the stated order with one entry per path, and `hasDeviations` is true exactly when the list is non-empty. A 0.26.0 or older file reaches every consumer lifted to the same rules, through `readPhaseFileReconciliationFile` in phax and through `toLatestPhaseFileReconciliation` in the package.

### Test strategy

- a planned edit renamed by git becomes one renamed deviation by its new path with its old path, a planned file removed with git rm one deleted deviation, and neither old path is in missingPlannedEdit or a missing-edit deviation — small · table · expected reconciliation per name-status case · in-phase · ac-rename-delete-kinds
- a deletion of a file no list of the phase names is a deleted deviation — small · example · expected deviations list · in-phase · ac-unplanned-delete
- a rename into a path planned to create, planned to edit or optional counts that path as delivered and its old path as deleted; a rename into an unplanned path is one renamed deviation — small · table · expected lists and deviations per case · in-phase
- for any planned files and name-status entries, deviations name each path once, follow the kind order, and hasDeviations holds exactly when deviations is non-empty — small · property · the three invariants, on a fixed seed · in-phase
- the spec's 0.26.0 example reconciliation reads lifted to the spec's after shape, in phax and through the schemas package alike — small · example · the spec's after document and toLatestPhaseFileReconciliation of the parsed 0.26.0 file · in-phase · ac-rename-delete-kinds
- the current phase-file-reconciliation shape accepts every kind and refuses each malformed deviation — small · table · behaviour corpus accepted and refused cases against the next snapshot · in-phase

### Implementation order

1. `src/schemas/deviation.ts` with `deviationsOf` and `liftMovedPlannedFiles`, and their unit tests
2. Freeze 0.26.0 with its lock line, package registration and frozen registry entry
3. Grow the current shape, the domain type and `reconcile`, and the executePlan fallback literal
4. The persisted reader and the package lift; `pnpm exec tsx scripts/schemas-check.ts --write`
5. Behaviour corpus cases and the coverage test; the deep property run
6. Test builders and existing tests

### Excluded scope

- The phase-handoff and handoff-findings formats (phase-02).
- file-reconciliation.md wording and the handoff turn's deviation prompt (phase-07).
- Editing `tests/unit/architecturalGuards.test.ts`: the `CLOSURE_SRC_PENDING` lift is the operator's.
- Any change to run-status or phase-status.

### Verification

`pnpm exec tsx scripts/schemas-check.ts` passes and the behaviour-corpus coverage test passes against `packages/schemas/snapshots/phase-file-reconciliation/next.schema.json`. A reconciliation of the spec's example commit (rename of a planned edit, a `git rm` of another, two unplanned fixtures, one untouched planned doc) lists the spec's five deviations in order, and the spec's 0.26.0 document reads lifted to the same. The closure guard passes with only `src/schemas/deviation.ts` and the frozen module beyond the allowlist.

### Expected handoff content

Give the exports of `src/schemas/deviation.ts` with their signatures, the frozen module's path and exports, and every lock, package, corpus and registry line added. Give the current phase-file-reconciliation stamp source (`CURRENT_STAMPS`), the deep property run's seed and result, and the exact rule for a rename into a planned path as implemented. Say whether `CLOSURE_SRC_PENDING` was present and whether any `src/` module other than `src/schemas/deviation.ts` and the frozen one entered the closure (expected: none). Explain any deviation from the planned file lists.

### Commit subject

`feat(reconciliation): report renames and deletions as deviation kinds`

### Commit body

file-reconciliation.json gains a required deviations list, one entry per path, each of kind unplanned-created, unplanned-edited, missing-create, missing-edit, renamed (by its new path, with from) or deleted. A planned file renamed away or deleted is no longer missing. A rename into a planned path delivers that path and reports its old path as deleted. One pure module, src/schemas/deviation.ts, derives the list for reconcile, phax's reader and the schemas package. The 0.26.0 shape is frozen and lifted to the same rules.

---

## phase-02 — The phase-handoff and handoff-findings formats {#phase-02-handoff-formats}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases. Medium effort because the phase follows the repository's existing pattern for a schema-born format.

Two new strict, `$schema`-stamped formats join the schemas package: `phase-handoff`, the document a headless phase hands back (sections, deviations and justifications), and `handoff-findings`, the gaps an accepted handoff leaves. Each has its published schema, corpus cases and registry entries.

### Detailed instructions

- Read the preamble's arbitrations on field names and on the draft versus the document. Read `src/schemas/interactiveHandoff.ts` (the strict-answer pattern: `answerSchemaUrlField`, `NonEmptyString` from `strictString.ts`, `onExcessProperty: "error"`), `src/schemas/answerStamp.ts`, `src/schemas/schemaUrl.ts`, `src/schemas/deviation.ts` (from phase-01), `packages/schemas/src/formats/interactive.ts`, `packages/schemas/build/jsonSchemas.ts`, `tests/behaviourCorpus/cases/formats/interactive-handoff.json`, `docs/property-tests.md` and `src/app/handoffGuidance.ts`. Also read `docs/plans/archive/2611171555-finding-ids-and-fates-plan.md` phase-01, which added two schema-born formats the same way.
- Create `src/schemas/phaseHandoff.ts`, which imports only `effect`, `./answerStamp.js`, `./strictString.js` and `./deviation.js`. It exports `PhaseHandoffFileSchema` with, in this key order:
  - `$schema: answerSchemaUrlField("phase-handoff")`;
  - `delivered: Schema.NonEmptyArray(NonEmptyString)`;
  - `decisions: Schema.Array({ decision: NonEmptyString, why: NonEmptyString })`;
  - `locations: Schema.Array({ path: NonEmptyString, names: Schema.NonEmptyArray(NonEmptyString) })`;
  - `mustKnow: Schema.Array(NonEmptyString)`;
  - `deviations: Schema.Array(DeviationSchema)`;
  - `deviationJustifications: Schema.Array({ paths: Schema.NonEmptyArray(NonEmptyString), why: NonEmptyString })`.
  Also export the type `PhaseHandoffFile` and `decodePhaseHandoffFile` with `errors: "all"`, `onExcessProperty: "error"` and `reportInput: true`. Move today's section guidance (`HANDOFF_GUIDANCE_LINES`) into the field descriptions, reworded so that none says "next phase" (a reader may be a single phase with no next one). Leave `src/app/handoffGuidance.ts` as it is: phase-07 removes what becomes unused. Export only what the package and this phase's tests use; the draft schema, the encoder and the readers come in the phases that use them.
- Create `src/schemas/handoffFindings.ts`, which imports only `effect`, `./schemaUrl.js`, `./strictString.js` and `./deviation.js`. It exports `HandoffFindingsFileSchema`: `{ $schema: schemaUrlField("handoff-findings"), phaseId: NonEmptyString, findings: Schema.NonEmptyArray(<finding>) }`. A finding is one of `{ kind: "uncovered", path, deviation: DeviationKind, message }`, `{ kind: "twice", path, deviation: DeviationKind, message }` and `{ kind: "unknown", path, deviation: null, message }`, with non-empty strings. Also export its type and a strict decoder.
- Register both ids. Append `phase-handoff` then `handoff-findings` at the end of `FORMAT_IDS` and of `SCHEMA_BORN_FORMAT_IDS` in `src/schemas/schemaUrl.ts`, and extend both doc comments (of spec phase-handoff-answered, born at this release).
- In the schemas package, create `packages/schemas/src/formats/phaseHandoff.ts` with `phaseHandoffFormat` and `handoffFindingsFormat`, modelled on `interactiveHandoffFormat`: no pre-schema shape, `releases: []`, current shape from `CURRENT_SHAPES`. Add the parsers `parsePhaseHandoff` and `parseHandoffFindings`, the `toLatest…` functions that drop `$schema`, and the `Latest…`, `…Shapes` and `…Shape` types. Export them and both schemas from `packages/schemas/src/index.ts` and add both to its format map. Add both to `packages/schemas/build/jsonSchemas.ts` (`FORMAT_DEFINITIONS`, and the excess map with `error`).
- Run `pnpm exec tsx scripts/schemas-check.ts --write`. It creates both `next.schema.json` snapshots, sets both stamps in `src/schemas/release.ts` to the opened version, and refreshes `packages/schemas/src/generated/index.ts` and `packages/schemas/shipped-json.json`. Then run it without the flag and make it pass.
- Behaviour corpus, as the release rehearsal checks it against each next snapshot (`tests/unit/behaviourCorpus/coverage.test.ts`):
  - `tests/behaviourCorpus/cases/formats/phase-handoff.json` holds accepted cases that together set every property path, including the spec's example document with a `renamed` deviation, and one refused current case per constraint, each named `constraint <path> <keyword>`. The refusals include: an empty `delivered`, an empty justification `why`, an empty `paths`, a missing `mustKnow`, an unknown root key `notes`, a missing `$schema`, an unknown deviation kind, an extra key in a decision, and a location with empty `names`.
  - Do the same for `handoff-findings.json`: an `unknown` finding with a non-null `deviation`, an `uncovered` finding with a null `deviation`, an empty `findings`, and an unknown key.
  - Add `tests/behaviourCorpus/cases/encode/phase-handoff.json` and `encode/handoff-findings.json`, since phax writes both formats.
  - Register both subjects in `tests/behaviourCorpus/subjects.ts` and in the coverage list of `tests/unit/behaviourCorpus/coverage.test.ts`.
- Register a generator for both ids in `tests/helpers/property/formatRegistry.ts`, as for `interactive-handoff` (`valid` derived from the schema, `$schema` first, `writeOnly` with a one-line reason where phax has no reader yet). Then run `pnpm test:property:deep` once on the persisted-format properties and record the seed and result.
- Update the per-format tables the compiler or a test names: `tests/unit/schemaUrl.test.ts`, `tests/type/schemasPackage.ts` and `tests/unit/schemasPackage/documents.ts` (a valid document of each format). Never name the opened version in a test.
- Add two rows to README.md's `## Persisted formats` table, after the file reconciliation row: `Phase handoff` | `phase-handoff` | `<record>/phase-handoff.json` (and a phase worktree's `.phax-context/handoff.json` draft) | `parsePhaseHandoff` | `json/phase-handoff.schema.json`; and `Handoff findings` | `handoff-findings` | `<record>/phase-handoff-findings.json` | `parseHandoffFindings` | `json/handoff-findings.schema.json`.
- Add `tests/unit/schemas/phaseHandoff.test.ts`. A document lacking `mustKnow` and carrying `notes` is refused with two issues, one at `mustKnow` (missing) and one at `notes` (unexpected). The spec's after-example decodes and round-trips through encode and decode. A document whose `delivered` is empty is refused at `delivered`.

### Planned files to create

- `src/schemas/phaseHandoff.ts`
- `src/schemas/handoffFindings.ts`
- `packages/schemas/src/formats/phaseHandoff.ts`
- `packages/schemas/snapshots/phase-handoff/next.schema.json`
- `packages/schemas/snapshots/handoff-findings/next.schema.json`
- `tests/behaviourCorpus/cases/formats/phase-handoff.json`
- `tests/behaviourCorpus/cases/formats/handoff-findings.json`
- `tests/behaviourCorpus/cases/encode/phase-handoff.json`
- `tests/behaviourCorpus/cases/encode/handoff-findings.json`
- `tests/unit/schemas/phaseHandoff.test.ts`

### Planned files to edit

- `src/schemas/schemaUrl.ts`
- `src/schemas/release.ts`
- `packages/schemas/src/index.ts`
- `packages/schemas/build/jsonSchemas.ts`
- `packages/schemas/src/generated/index.ts`
- `packages/schemas/shipped-json.json`
- `tests/behaviourCorpus/subjects.ts`
- `tests/unit/behaviourCorpus/coverage.test.ts`
- `tests/helpers/property/formatRegistry.ts`
- `tests/unit/schemaUrl.test.ts`
- `tests/type/schemasPackage.ts`
- `tests/unit/schemasPackage/documents.ts`
- `README.md`

### Optional files that may be edited

- `src/schemas/deviation.ts`
- `packages/schemas/history.lock.json`
- `tests/behaviourCorpus/baseline/snapshot-digests.json`
- `tests/unit/schemasPackage/documents.test.ts`
- `tests/unit/schemasPackage/parity.test.ts`
- `tests/unit/schemasPackage/currentShapes.test.ts`
- `tests/unit/schemasPackage/jsonSchemas.test.ts`
- `tests/unit/schemasPackage/exports.test.ts`
- `tests/unit/schemasPackage/shippedJson.test.ts`
- `tests/unit/schemas/strictAnswers.test.ts`
- `tests/unit/schemas/answerRulesKept.test.ts`

### Boundary contracts

Producer: `src/schemas/phaseHandoff.ts` and `src/schemas/handoffFindings.ts`, published through `@lbdremy/phax-schemas`. Consumers: phase-04's draft schema and judge, phase-07's writer of phase-handoff.json, phase-handoff.md and phase-handoff-findings.json, and phase-08 and phase-09's readers. phase-handoff holds exactly the seven keys, `$schema` first, and refuses any other key. A handoff-findings finding is uncovered or twice with a deviation kind, or unknown with `deviation: null`.

### Test strategy

- a phase-handoff document lacking mustKnow and carrying notes is refused with one issue naming mustKnow as missing and one naming notes as unexpected — small · example · the decoder's issues and their paths · in-phase · ac-strict
- the spec's after-example phase-handoff document decodes and round-trips through encode and decode unchanged — small · example · the spec's document · in-phase
- both formats accept every property path and refuse each constraint — small · table · behaviour corpus accepted and refused cases against each next snapshot · in-phase
- generated documents of both formats are read by the package parser at their current shape — small · property · the format registry's parse, on a fixed seed · in-phase

### Implementation order

1. `src/schemas/phaseHandoff.ts` and `src/schemas/handoffFindings.ts` with the unit test
2. Register both ids in `src/schemas/schemaUrl.ts`
3. Package formats, index exports and JSON-schema definitions; `pnpm exec tsx scripts/schemas-check.ts --write`
4. Behaviour corpus, subjects and coverage list
5. Format registry generators and the deep property run
6. Per-format tables and README rows

### Excluded scope

- The draft schema, the judge and the commands (phases 03 and 04).
- Writing or reading either file in a run (phases 07 to 09).
- Editing `tests/unit/architecturalGuards.test.ts`.

### Verification

`pnpm exec tsx scripts/schemas-check.ts` passes and the behaviour-corpus coverage test passes against both new next snapshots. `parsePhaseHandoff` reads the spec's example document as its current shape. The closure guard passes with only the two new schema modules added beyond phase-01's.

### Expected handoff content

Give both modules' exports, the exact field order and descriptions of `PhaseHandoffFileSchema`, the package exports added, the corpus case names, and the deep property run's seed and result. Say whether any `src/` module beyond the two new schema modules entered the closure (expected: none). Explain any deviation from the planned file lists.

### Commit subject

`feat(schemas): add the phase-handoff and handoff-findings formats`

### Commit body

Two strict, $schema-stamped formats join the schemas package. phase-handoff is what a headless phase hands back: what was delivered, its decisions with reasons, the exact locations, what a reader must know, the phase's deviations by kind and path, and the justifications that name them. handoff-findings is the uncovered, unknown or twice-named paths an accepted handoff leaves. Both have their snapshots, corpus cases, registry generators and README rows.

---

## phase-03 — Acceptance tests of the phax handoff commands {#phase-03-handoff-commands-acceptance}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases. High effort because the phase fixes a public command surface and acceptance tests that later phases cannot change.
**Acceptance phase:** passed by phase-04
**Acceptance test files:** `tests/integration/handoffCommands.acceptance.test.ts`, `tests/fixtures/handoff/phaseWorktree.ts`

The `phax handoff` command group is declared (its four commands, arguments, flags, help and exit codes) with run bodies that do nothing yet. Frozen acceptance tests state what each command must do in a phase worktree, and each test fails today on its own assertion.

### Detailed instructions

- Read the preamble, in particular the arbitrations on field names, the draft versus the document, the finding order and where the commands read. Read `src/cli/definitions/brief.ts` (a command run from a phase worktree, with `cwdOf`), `src/cli/definitions/program.ts`, `src/cli/definitions/shared.ts`, `src/domain/security/phaseGuard.ts`, `src/app/loadConfig.ts` (`locateWorkingTree`, `isInPhaseWorktree`), `tests/integration/briefCommand.test.ts` (a linked worktree with `.phax-context/`, and `process.chdir` around the call), `tests/helpers/runnerCall.ts`, `tests/helpers/isolateGit.ts` and the cli-view-layer skill.
- Create `src/cli/definitions/handoff.ts` exporting `handoffGroup`, a `defineGroup` named `handoff`. Its summary: `Fill and check a phase's handoff draft (.phax-context/handoff.json), inside a phase worktree`. Its help states the spec's `phax help handoff` content and the exit codes. It holds four commands with their final declared surface:
  - `justify <path>...`: a non-empty list of non-empty paths, `--why <text>` (required, non-empty) and `--replace` (boolean: take the named paths out of their current justifications, dropping one left empty, before adding the new one).
  - `add <field> <value>`: field one of `delivered`, `decision`, `location`, `must-know`; value non-empty; `--why <text>` and `--names <a,b>` optional at the decode. A missing `--why` for `decision` or `--names` for `location` is a refused call with exit 64 from the run.
  - `check [file]`: an optional path, `-` reading the document on stdin, refused with 64 when stdin is a terminal.
  - `deviations`: no input.
  Declare the errors and exits: not a phase worktree or no reconciliation in it, exit 1; a justify path that is not a deviation or already covered, exit 1; check findings, exit 1; a refused call, exit 64. Declare each command's `--json` output as a contract object with no `$schema`:
  - `justify`: `{ justifications, covered, remaining }`;
  - `add`: `{ field, draft }`;
  - `check`: `{ accepted, deviations, justifications, findings: [{ kind, field, path, message }] }`;
  - `deviations`: `{ deviations: [{ kind, path, from }], paths }`.
  Every run body dies with `not implemented: phax handoff <command> (phase-04)`.
- Register `handoffGroup` in `phaxProgram` (`src/cli/definitions/program.ts`) right after `architectureCommand`. In `src/domain/security/phaseGuard.ts`, classify `handoff justify`, `handoff add`, `handoff check` and `handoff deviations` as `allowed`. Name `phax handoff` in the module comment (the four write nothing but the draft under `.phax-context/`, as `schema upgrade` writes only the working tree's local schemas) and in the refusal sentence: `(inside, only phax brief, phax architecture, phax handoff and read-only commands run)`. Update `tests/unit/security/phaseGuard.test.ts` and `tests/integration/phaseGuard.test.ts`: none of the four is refused by the guard inside a phase worktree (ac-guard, in-phase, since it already holds against the stub). Fix any other test that pins the refusal sentence.
- Regenerate with the repository's scripts only: `pnpm gen:usage-spec` (phax.usage.kdl) and `pnpm docs:cli` (docs/cli/reference.md and README's generated block). Update `tests/fixtures/help/phax-root-help.txt` and any help-topic fixture as their tests require.
- Create `tests/fixtures/handoff/phaseWorktree.ts`. It builds, in temporary directories only:
  - a git repository isolated with `isolateGit` (its own user.name and user.email), one commit, and a linked worktree made with `git worktree add`, whose root holds `.phax-context/`;
  - a temporary PHAX home.
  It writes `.phax-context/file-reconciliation.json` in the current shape (`currentSchemaUrl("phase-file-reconciliation")`) for a reconciliation it is given. Its default is the spec's example:
  - a rename `src/legacy/csv.ts` → `src/app/csv.ts`;
  - a deletion `src/legacy/format.ts`;
  - unplanned created `tests/fixtures/invoices/a.csv` and `tests/fixtures/invoices/b.csv`;
  - missing edit `docs/export.md`;
  - created as planned `src/app/exportInvoices.ts` and `src/app/extra.ts`;
  - its five deviations in order.
  It also writes the draft as phax writes it: `$schema` set to `currentSchemaUrl("phase-handoff")`, the reconciliation's `deviations`, and every other list empty. It writes no plan.md and no other phase. It exports helpers:
  - `writeDraft(document)`;
  - `draftBytes()`;
  - `handoff(cwd, ...argv)` and `handoffWithStdin(cwd, stdin, ...argv)`, each running `phaxProgram` through `runnerCall` with `process.chdir(cwd)` restored afterwards, returning the code, stdout and stderr;
  - `mainCheckout`.
  It reads nothing outside its temporary directories and never names the opened version.
- Create `tests/integration/handoffCommands.acceptance.test.ts`. Every test is its own `it.fails(...)` and asserts the exit code first, then stdout lines matched by the path and kind they must name (the wording is indicative; the path and the kind are not), then the draft's bytes:
  - ac-edit: `justify tests/fixtures/invoices/a.csv tests/fixtures/invoices/b.csv --why "fixtures the plan named by folder"` exits 0. The draft holds exactly one justification naming both paths with that reason, and `git status --porcelain` of the worktree shows nothing outside `.phax-context/`.
  - ac-justify-refused: with a.csv already covered, `justify tests/fixtures/invoices/a.csv docs/export.md --why kept` exits 1 naming a.csv, and `justify src/legacy/csv.ts --why moved` exits 1 naming `src/app/csv.ts`. The draft is byte-identical after each call.
  - ac-add: `add delivered "the CSV export use case"`, `add decision "Amounts in minor units" --why "the ledger stores cents"` and `add location src/app/exportInvoices.ts --names exportInvoices,ExportError` each exit 0, and the draft's `delivered`, `decisions` and `locations` hold exactly those items.
  - ac-unfilled: `check` on the draft as written exits 1, with a line naming `delivered` and one line per deviation naming its path and kind.
  - ac-strict: `check -` on a document lacking `mustKnow` and carrying `notes` exits 1, with exactly two finding lines, one naming `mustKnow` and one naming `notes`.
  - ac-folder-justification: with a reconciliation whose only deviations are unplanned-created `app/src/a.rs` and `app/src/b.rs`, a draft whose `mustKnow` says `the case sources under app/src/ were named by folder` fails `check` with a line for each path and `unplanned-created`. A draft listing both in one justification, with `delivered` filled, passes with exit 0.
  - ac-path-in-text-only: a filled draft covering every deviation but `docs/export.md`, which it writes only in a decision's `why`, fails `check` with a line naming `docs/export.md` and `missing-edit`.
  - ac-twice: a hand-edited draft whose first and third justifications both name a.csv fails `check` with a line naming a.csv, `deviationJustifications[0]` and `deviationJustifications[2]`.
  - ac-unknown: a justification naming `src/legacy/csv.ts` and `src/app/extra.ts` fails `check` with a line naming `src/legacy/csv.ts` and `src/app/csv.ts`, a line naming `src/app/extra.ts` as not a deviation, and a line naming `src/app/csv.ts` and `renamed` as uncovered.
  - ac-unplanned-delete: with a reconciliation whose deletion `src/unused.ts` is no planned path, `check` on a draft without a justification for it names `src/unused.ts` and `deleted`.
  - ac-check-refuses: a draft leaving `docs/export.md` uncovered fails both `check` and `check -` (the same draft on stdin), each exit 1 naming the path and `missing-edit`.
  - ac-check-accepts: a draft covering every deviation once with every section filled passes `check` with exit 0, and stdout names `5 deviations` and the justification count.
  - ac-deviations: `deviations` exits 0, prints one line per deviation with its kind (the rename with `src/legacy/csv.ts`), and its last non-empty line parses as JSON equal to the five paths in order.
  - ac-outside: in `mainCheckout`, `check`, `justify src/a.ts --why x` and `deviations` each exit 1 with a line saying the command works on a phase worktree's handoff draft and reconciliation, and nothing under `mainCheckout` changes.
  - ac-single-phase: the checks above run with no plan.md and no other phase's files in `.phax-context/`.
- Change no other source file. The tests reach the commands only through the runner and the fixture. Run the gate and confirm that each marked test fails on its own assertion (an exit code of 70 where 0 or 1 is expected), never on a missing module or export.

### Planned files to create

- `src/cli/definitions/handoff.ts`
- `tests/fixtures/handoff/phaseWorktree.ts`
- `tests/integration/handoffCommands.acceptance.test.ts`

### Planned files to edit

- `src/cli/definitions/program.ts`
- `src/domain/security/phaseGuard.ts`
- `tests/unit/security/phaseGuard.test.ts`
- `tests/integration/phaseGuard.test.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`
- `README.md`
- `tests/fixtures/help/phax-root-help.txt`

### Optional files that may be edited

- `tests/fixtures/helpTopics/remaining.json`
- `docs/cli/inventory.md`
- `tests/integration/stoppedRunCommands.test.ts`
- `tests/integration/heldStopCommands.test.ts`
- `tests/unit/commandLibrary/commander/programGains.test.ts`
- `tests/unit/cli/phaxProgram.test.ts`
- `tests/integration/everyCommandJson.test.ts`
- `tests/integration/helpTopics.test.ts`
- `tests/integration/cliRefusedCodes.test.ts`

### Boundary contracts

Producer: phase-04's `handoffGroup` in `src/cli/definitions/handoff.ts`, registered in `phaxProgram`. Consumer: these acceptance tests, through `runnerCall` with the working directory at the fixture's worktree or main checkout. The contract:
- the commands read only `.phax-context/file-reconciliation.json` and `.phax-context/handoff.json` of the worktree root;
- `justify` and `add` write only the draft, and only when they exit 0;
- `check` prints one line per finding, naming its path and deviation kind (or its field), and exits 1 when there is one, 0 otherwise;
- `deviations` ends with the JSON array of paths;
- outside a phase worktree each exits 1 with the sentence.

### Test strategy

- justify adds one justification naming exactly the given paths with the reason, leaves the other deviations uncovered and changes nothing outside .phax-context — medium · example · the draft's justifications and git status of the worktree · acceptance · ac-edit
- justify refuses an already covered path and an old rename path with exit 1, naming the path and the new path to use, and leaves the draft byte-identical — medium · example · exit code, stdout path names and the draft's bytes before and after · acceptance · ac-justify-refused
- add appends to delivered, decisions and locations exactly the given items — medium · example · the draft's section fields · acceptance · ac-add
- check refuses the draft as phax writes it with a delivered finding and one uncovered finding per deviation — medium · example · exit 1 and one line per deviation path and kind · acceptance · ac-unfilled
- check on stdin refuses a document lacking mustKnow and carrying notes with exactly two decoder findings naming them — medium · example · exit 1 and the two finding lines · acceptance · ac-strict
- a folder named in mustKnow covers nothing, and the same paths in one justification are accepted — medium · example · uncovered lines for each path, then exit 0 · acceptance · ac-folder-justification
- a deviation path written only in a decision's reason is still uncovered — medium · example · a line naming docs/export.md and missing-edit · acceptance · ac-path-in-text-only
- a path named by two justifications is flagged naming both — medium · example · a line naming the path, deviationJustifications[0] and deviationJustifications[2] · acceptance · ac-twice
- an old rename path and a planned path are flagged as not deviations, the first naming the new path, and the rename stays uncovered — medium · example · the three finding lines · acceptance · ac-unknown
- an unplanned deletion without a justification is flagged with its kind — medium · example · a line naming src/unused.ts and deleted · acceptance · ac-unplanned-delete
- check of the draft and check - of the same document both name the uncovered path and exit 1 — medium · example · exit codes and matching lines · acceptance · ac-check-refuses
- check accepts a covering, filled draft with its deviation and justification counts — medium · example · exit 0 and the counts in stdout · acceptance · ac-check-accepts
- deviations lists each kind and path, the rename with its old path, then a paste-ready JSON array — medium · example · the lines and JSON.parse of the last line against the five paths · acceptance · ac-deviations
- outside a phase worktree check, justify and deviations exit 1 with the phase-worktree sentence and change nothing — medium · example · exit codes, stdout sentence and the main checkout's status · acceptance · ac-outside
- the commands work from a worktree holding only the reconciliation and the draft, with no plan.md — medium · example · the fixture's .phax-context listing and the check results · acceptance · ac-single-phase
- inside a phase worktree the guard lets handoff justify, add, check and deviations through and classifies them allowed — small · table · PHASE_GUARD_CLASSIFICATION and phaseGuardRefusal · in-phase · ac-guard

### Implementation order

1. The `handoffGroup` stub with its full declared surface
2. Registration in `phaxProgram` and the phase-guard classification with its tests
3. `pnpm gen:usage-spec`, `pnpm docs:cli` and the help fixtures
4. `tests/fixtures/handoff/phaseWorktree.ts`
5. The acceptance tests, each with its own `.fails` marker
6. Run the gate to see each marked test fail on its assertion

### Excluded scope

- Implementing any command's behaviour, the draft schema or the judge (phase-04).
- Writing the draft or the reconciliation copy from a run (phase-07).
- Granting the commands to a provider session (phase-05).

### Verification

Each acceptance test fails on its own assertion (exit 70 where 0 or 1 is expected) against the stub, and the acceptance provider judges them authored with every test marked. `pnpm dev help handoff` prints the four commands with their flags and exit codes. Inside a fixture phase worktree the guard lets the four through, and `phax.usage.kdl` and `docs/cli/reference.md` match the program.

### Expected handoff content

Give the declared surface of each command: arguments, flags, the error tags with their exits, and the `--json` output shapes. Give what `phaseWorktree.ts` builds and exports, with the helpers' signatures and the default reconciliation. For each acceptance test, give the assertion it fails on today. Confirm that every test carries its own `.fails` marker and that the tests never name the opened version. Explain any deviation from the planned file lists.

### Commit subject

`test(handoff): acceptance tests for the phax handoff commands`

### Commit body

Declare the phax handoff group, with justify, add, check and deviations and their arguments, flags, help and exit codes, as a stub registered in the program and allowed by the phase guard. Freeze what the commands must do in a phase worktree as acceptance tests: justify adds or refuses by path, add fills the sections, check names every uncovered, unknown or twice-named path and every decoder finding, deviations prints a paste-ready array, and outside a phase worktree each refuses. Each fails today against the stub.

---

## phase-04 — The phax handoff commands fill and check the draft {#phase-04-handoff-commands}

**Recommended model:** claude-opus-5-5
**Recommended effort:** xhigh
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases. Extra-high effort because the phase designs the judge that every later reader and the handoff turn depend on, and must pass frozen acceptance tests through a new command surface.

Inside a phase worktree, `phax handoff justify`, `add`, `check` and `deviations` work on `.phax-context/handoff.json` against `.phax-context/file-reconciliation.json`. A domain judge decodes the document, then checks coverage exactly by path. phase-07 reuses this judge for the handoff turn.

### Detailed instructions

- Read the preamble's arbitrations (field names, draft versus document, finding order, where the commands read), phase-03's handoff, `src/cli/definitions/handoff.ts`, `tests/fixtures/handoff/phaseWorktree.ts`, `tests/integration/handoffCommands.acceptance.test.ts`, `src/schemas/phaseHandoff.ts`, `src/schemas/deviation.ts`, `src/app/phaxContext.ts` (`readPhaxContextFile`, `writePhaxContextFile`) and `src/app/pullBrief.ts` (an app use case run from a phase worktree through a rooted FileSystem layer).
- In `src/schemas/phaseHandoff.ts`, add `PhaseHandoffDraftSchema`: the same struct with `delivered: Schema.Array(NonEmptyString)`. Add its strict decoder (`errors: "all"`, `onExcessProperty: "error"`) and the encoders the commands need. The published schema and snapshot do not move. Rerun `pnpm exec tsx scripts/schemas-check.ts` to confirm.
- Create `src/domain/handoff/judge.ts`, which is pure. It exports:
  - `DraftRead = { kind: "absent" } | { kind: "linked"; target } | { kind: "not-a-file" } | { kind: "text"; text }`;
  - `HandoffFinding`, a union of `file` (missing, linked, not a file, not JSON), `field` (a decoder issue with its path, such as `mustKnow`, `notes`, `deviationJustifications[1].why`), `dropped`, `changed`, `added` (the draft's `deviations` against the reconciliation's), `uncovered` (path, kind, from), `unknown` (field, path, `renamedTo` when it is a rename's old path) and `twice` (field, path, first field);
  - `judgeHandoff(read, deviations)`, which returns `{ kind: "undecodable", findings }` or `{ kind: "decoded", document, findings }`, where `document` carries the reconciliation's `deviations`;
  - `renderFindingLine(finding)`;
  - `gapsOf(findings)` only if this phase uses it (otherwise phase-07 adds it).
  Decoder findings list every issue (`errors: "all"`), never the first only. Coverage is computed against `deviations`, in the preamble's finding order. Nothing in any text field ever covers a path.
- Create `src/domain/handoff/draft.ts`, which is pure. It exports:
  - `justify(draft, deviations, { paths, why, replace })`, returning the new draft or a refusal: `call` (a path named twice in one call, exit 64), `unknown` (with `renamedTo`) or `covered` (with the justification index). With `replace`, it first removes the named paths from their justifications, dropping any left empty. It refuses an unknown path even with `replace`, and appends the new justification last.
  - `addToDraft(draft, { field, value, why, names })`, returning the new draft or a `call` refusal (decision without `why`, location without `names`, an empty name). It appends to `delivered`, `decisions`, `locations` (names split on commas) or `mustKnow`.
  - `renderDeviationLines(deviations)`: one aligned `<kind>  <path>` line each, a rename with `(from <old>)`, then a blank line and the JSON array of paths.
- Create `src/app/handoffCommands.ts`, holding the use cases through the FileSystem port:
  - locate the working tree from the cwd, and refuse unless it is a phase worktree with a readable `.phax-context/file-reconciliation.json`. Read that file through `readPhaxContextFile` and `readPhaseFileReconciliationFile`. The refusal sentence: `phax handoff <command> works on a phase worktree's handoff draft and reconciliation; run it inside the phase worktree`.
  - read the draft through `readPhaxContextFile` (a linked or non-file draft is refused, exit 1), apply the domain operation, and write through `writePhaxContextFile` only on success, so a refused call leaves the draft byte-identical;
  - `check` judges the draft, the named file or stdin with `judgeHandoff`. A file argument is read as given relative to the cwd: it is the agent's own document, not a `.phax-context` file.
  Read nothing else: no plan.md, no other phase, no run folder.
- Implement the run bodies in `src/cli/definitions/handoff.ts` with today's `✓`/`✗` line style, following the spec's examples:
  - `✓ 1 justification covers 2 deviations (3 deviations still need a reason)`;
  - `✓ added to .phax-context/handoff.json`;
  - `✗ handoff refused: N findings` followed by indented finding lines, or `✓ handoff accepted: 5 deviations, 2 justifications`;
  - the deviation lines and the array.
  Keep the declared surface. Regenerate `phax.usage.kdl` and `docs/cli/reference.md` only if help text changed.
- Remove the `.fails` markers in `tests/integration/handoffCommands.acceptance.test.ts`, and change nothing else in it or in the fixture.
- In-phase tests:
  - `tests/unit/handoff/judge.test.ts`: the finding order, a table of drafts; every decoder issue is listed; the rename hint; twice-naming; and a metamorphic property: adding any text to `delivered`, `decisions`, `locations` or `mustKnow` of a decodable draft never changes its coverage findings (fixed seed).
  - `tests/unit/handoff/draft.test.ts`: `--replace` moves a path and drops an emptied justification; a path given twice in one call; unknown with `replace`.
  - `tests/integration/handoffCommands.test.ts`, with its own temporary repositories (it may import the fixture): ac-call-refused (`justify docs/export.md --why ""`, `justify --why x`, `add colour x`, `add decision x` without `--why`, each exit 64 with the draft byte-identical); each command's `--json` answer; a linked draft refused; and, after each of the four commands, `git status` showing only `.phax-context/handoff.json` changed (ac-guard).

### Planned files to create

- `src/domain/handoff/judge.ts`
- `src/domain/handoff/draft.ts`
- `src/app/handoffCommands.ts`
- `tests/unit/handoff/judge.test.ts`
- `tests/unit/handoff/draft.test.ts`
- `tests/integration/handoffCommands.test.ts`

### Planned files to edit

- `src/schemas/phaseHandoff.ts`
- `src/cli/definitions/handoff.ts`
- `tests/integration/handoffCommands.acceptance.test.ts`

### Optional files that may be edited

- `src/schemas/persisted.ts`
- `src/app/phaxContext.ts`
- `src/app/loadConfig.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`
- `README.md`
- `tests/fixtures/helpTopics/remaining.json`
- `tests/unit/schemas/phaseHandoff.test.ts`

### Boundary contracts

Producer: `judgeHandoff` and `renderFindingLine` in `src/domain/handoff/judge.ts`, and `justify` and `addToDraft` in `src/domain/handoff/draft.ts`. Consumers: the four commands now, and phase-07's handoff turn, which must call the same `judgeHandoff` so that command and turn give the same findings in the same order. `judgeHandoff(read, deviations)` takes the draft as read and the reconciliation's deviations. It returns undecodable findings, or a document carrying the reconciliation's deviations plus every coverage and list finding.

### Test strategy

- malformed justify and add calls exit 64 and leave the draft byte-identical — medium · table · exit codes and the draft's bytes before and after · in-phase · ac-call-refused
- each handoff command changes no file but .phax-context/handoff.json — medium · example · git status of the worktree after each command · in-phase · ac-guard
- findings come decoder first, then list, uncovered, unknown and twice in the stated order — small · table · expected finding sequences per draft · in-phase
- adding any text to a decodable draft's section fields never changes its coverage findings — small · metamorphic · judgeHandoff before and after, on a fixed seed · in-phase · ac-path-in-text-only
- justify --replace moves named paths to the new justification and drops one left empty; a path given twice in one call is a refused call — small · example · expected drafts and refusals · in-phase
- each command's --json answer has the declared shape — medium · contract · the declared output schemas · in-phase

### Implementation order

1. The draft schema in `src/schemas/phaseHandoff.ts`
2. `src/domain/handoff/judge.ts` and its unit tests
3. `src/domain/handoff/draft.ts` and its unit tests
4. `src/app/handoffCommands.ts`
5. The run bodies in `src/cli/definitions/handoff.ts`
6. Remove the acceptance markers; the in-phase integration tests

### Excluded scope

- Writing the draft or the worktree reconciliation copy from a run, and the handoff turn (phase-07).
- Grants on providers (phase-05).
- Rendering the document as Markdown (phase-07).

### Verification

With the markers removed, every acceptance test of `tests/integration/handoffCommands.acceptance.test.ts` passes unchanged, and the acceptance provider judges the file passed. In a hand-made phase worktree holding the spec's example reconciliation, the spec's command examples print their spec lines with the spec's exit codes.

### Expected handoff content

Give the exports and signatures of `src/domain/handoff/judge.ts`, `src/domain/handoff/draft.ts` and `src/app/handoffCommands.ts`. Give the exact `HandoffFinding` union and the rendered line for each finding kind. Say how `check` reads a file argument versus stdin, and give the draft schema's exports. State plainly that phase-07 must call `judgeHandoff` and `renderFindingLine` for the post-turn judgment. Explain any deviation from the planned file lists.

### Commit subject

`feat(handoff): fill and check a phase's handoff draft with phax handoff`

### Commit body

Inside a phase worktree, phax handoff justify adds one justification naming explicit deviation paths (--replace moves them from an earlier one). add fills delivered, decision, location and must-know. check prints every decoder and coverage finding against the worktree's reconciliation copy, and deviations lists each kind and path, then a paste-ready array. A domain judge decides coverage only by comparing paths, never by searching text. The commands read nothing but the draft and the reconciliation, and a refused call leaves the draft unchanged.

---

## phase-05 — The handoff turn is granted the phax handoff commands {#phase-05-handoff-grants}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases. High effort because the phase widens a provider session's grants and must hold them to the handoff turn on three providers.

On Claude Code, Codex and Mistral Vibe, the handoff turn's agent (and its corrective resumes) is granted `phax handoff justify`, `add`, `check` and `deviations`, as the in-phase agent is granted `phax brief`. The phase's security.json records them with the source `handoff`. The phase turn and fix sessions are not granted them.

### Detailed instructions

- Read the preamble's grants arbitration. Read `src/domain/security/agentCommands.ts` (`computeFrozenAgentCommands`, the `brief` source), `src/schemas/securityPosture.ts`, `src/app/phasePosture.ts`, and in `src/app/executePlan.ts` `briefCommands`, `frozenCommandsFor`, `phaseAgentOptions`, `applySecurityPosture`, `readKeptPosture` and the call to `generatePhaseHandoff`. Also read `src/domain/security/capabilities.ts` and `tests/integration/agentCommandGrants.test.ts`.
- In `src/domain/security/agentCommands.ts`, export `HANDOFF_AGENT_COMMANDS = ["phax handoff justify", "phax handoff add", "phax handoff check", "phax handoff deviations"]`. Add a `handoffCommands` input to `computeFrozenAgentCommands` with the source `handoff`, ordered after `brief` and deduplicated like the others. Add `"handoff"` to the agent-command source literals of `src/schemas/securityPosture.ts`, keeping version 5 (no version bump, no new variant).
- In `src/app/executePlan.ts`, the handoff turn runs with its own options: the phase's frozen commands computed with `handoffCommands: HANDOFF_AGENT_COMMANDS`. Before the turn, the phase's security.json is rewritten through `applySecurityPosture` with that posture, so it lists the four commands with source `handoff`. This holds both for a fresh handoff turn and for a resume into it. The phase turn and fix sessions keep today's grants. Codex enforces no command list, so its records stay `enforcement: none`, and the narrow entries are `degraded` as for any narrow entry.
- Check each provider adapter. A resumed session must take the command list it is given on the resume (Claude Code's allowed tools, Vibe's per-invocation config). If a provider cannot widen its grants on a resume, do not grant the commands from the phase's start instead: stop, and say so in the handoff.
- Add `tests/integration/handoffGrants.test.ts`. It runs one phase in secure mode, once with each of Claude Code, Codex and Mistral Vibe as fake provider binaries recording argv and environment (`tests/helpers/recordingProviders.ts`). For each provider, it asserts that the handoff turn's invocation carries the four commands as that provider receives grants, that the phase turn's invocation does not, and that the phase's security.json lists the four with source `handoff`. Extend `tests/unit/security/agentCommands.test.ts` for the new input's order and deduplication.

### Planned files to create

- `tests/integration/handoffGrants.test.ts`

### Planned files to edit

- `src/domain/security/agentCommands.ts`
- `src/schemas/securityPosture.ts`
- `src/app/executePlan.ts`
- `tests/unit/security/agentCommands.test.ts`

### Optional files that may be edited

- `src/app/phasePosture.ts`
- `src/app/handoffGeneration.ts`
- `src/app/finalReport.ts`
- `src/cli/definitions/security.ts`
- `tests/helpers/recordingProviders.ts`
- `tests/integration/agentCommandGrants.test.ts`
- `tests/integration/resumedSecurityJson.test.ts`
- `tests/unit/security/posture.test.ts`

### Boundary contracts

Producer: `computeFrozenAgentCommands` with `handoffCommands`, and executePlan's handoff-turn options. Consumers: each provider adapter, which turns `agentCommands` into its native grant, and security.json readers (`phax security status`, the final report, records). The handoff turn's `agentCommands` holds the phase's commands plus the four, and each of the four is recorded `{ source: "handoff", explicit: false }`.

### Test strategy

- on Claude Code, Codex and Mistral Vibe the handoff turn is granted the four phax handoff commands, the phase turn is not, and security.json lists them with source handoff — medium · example · recorded argv and environment of each provider binary and the phase's security.json · in-phase · ac-granted
- handoff commands come after brief commands and are deduplicated against earlier sources — small · example · expected agent command records · in-phase
- a version 5 security.json with a handoff source decodes and one without it still decodes — small · example · readSecurityPosture results · in-phase

### Implementation order

1. `HANDOFF_AGENT_COMMANDS` and the `handoff` source in the domain and the schema
2. The handoff turn's options and security.json rewrite in executePlan
3. Provider checks; the integration and unit tests

### Excluded scope

- The handoff turn's prompt, judgment and corrective resumes (phase-07).
- Granting the commands to the phase turn or a fix session.
- docs/security.md (phase-10).

### Verification

A secure-mode run with each fake provider shows the four commands in the handoff turn's recorded grant and not in the phase turn's. The phase's security.json lists them with source `handoff`, and `phax security status` on that run reads it.

### Expected handoff content

Give `HANDOFF_AGENT_COMMANDS`, the new `computeFrozenAgentCommands` input, where executePlan computes the handoff turn's options, and how each provider receives the grant on a resume. Say whether any provider could not widen its grant on a resume (expected: none), and what was done. Explain any deviation from the planned file lists.

### Commit subject

`feat(security): grant the handoff turn the phax handoff commands`

### Commit body

The handoff turn, and only it, is granted phax handoff justify, add, check and deviations on Claude Code, Codex and Mistral Vibe, as the in-phase agent is granted phax brief. The phase's security.json is rewritten before the turn and records the four commands with the new source handoff, within version 5.

---

## phase-06 — Handoff events carry decoder findings and the gap count {#phase-06-handoff-events}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases. Medium effort because the change is narrow, within transitions that already exist.

`HandoffMissing` carries the decoder findings that leave a phase with no handoff at all. `HandoffValidated` carries the gap count of an accepted handoff and is handled while the phase is committed, or while it is resumed out of `handoff_failed`. No state is added and the persisted phase status does not change.

### Detailed instructions

- Read the state-machines skill, `src/domain/events.ts`, `src/domain/reducer.ts` (`HandoffRequested`, `HandoffValidated`, `HandoffMissing`), `src/domain/state.ts`, `src/domain/matrix.ts`, `docs/state-machine.md`, and the two `HandoffMissing` dispatch sites in `src/app/handoffGeneration.ts` and `src/app/executePlan.ts`.
- In `src/domain/events.ts`, `HandoffMissing.missingSections` becomes `findings: readonly string[]` (rendered decoder findings), and `HandoffValidated` gains `gaps: number`. In `src/domain/reducer.ts`, `HandoffMissing` keeps its transitions and puts `event.findings` in the substate's `missing`. `HandoffValidated` is handled without a state change while the run is `running` and the phase is `passed`, `committed` or `handoff_failed`, and every other case stays as it is. Keep `src/domain/matrix.ts` consistent if its audit needs it.
- At both dispatch sites, rename the field and pass today's missing section names as the findings for now: phase-07 replaces the old turn. Do not dispatch `HandoffValidated` yet; phase-07 does.
- Reword `docs/state-machine.md`'s `HandoffRequested`, `HandoffValidated` and `HandoffMissing` rows and the `handoff_failed { missing }` line: `HandoffMissing` is a draft still undecodable after the second corrective resume, carrying its findings, and `HandoffValidated` is an accepted handoff carrying its gap count, gaps never being a stop.
- Update `tests/unit/reducer.test.ts`, `tests/unit/events.test.ts`, `tests/unit/reducerHandoffPause.test.ts` and the property generators in `tests/helpers/property/reducerInputs.ts`. Add a table over (phase state, event) for the two events, and a stateful property on a fixed seed: a sequence of handoff events never leaves a phase in `handoff_failed` after a `HandoffValidated`, unless a later `HandoffMissing` put it there.

### Planned files to create

- (none)

### Planned files to edit

- `src/domain/events.ts`
- `src/domain/reducer.ts`
- `src/app/handoffGeneration.ts`
- `src/app/executePlan.ts`
- `docs/state-machine.md`
- `tests/unit/reducer.test.ts`
- `tests/unit/events.test.ts`
- `tests/unit/reducerHandoffPause.test.ts`
- `tests/helpers/property/reducerInputs.ts`

### Optional files that may be edited

- `src/domain/matrix.ts`
- `src/domain/state.ts`
- `src/app/phaxState.ts`
- `tests/integration/stateMachineContract.test.ts`

### Boundary contracts

Producer: `src/domain/events.ts` and the reducer. Consumer: phase-07's handoff turn, which dispatches `HandoffValidated { gaps }` on every accepted handoff and `HandoffMissing { findings }` only for a draft still undecodable after its second corrective resume.

### Test strategy

- HandoffMissing moves a passed, committed or handoff_failed phase to handoff_failed carrying its findings, and HandoffValidated with any gap count leaves a passed, committed or handoff_failed phase's state unchanged — small · table · transition table over (phase state, event) · in-phase · ac-exhausted
- only HandoffMissing ever puts a phase in handoff_failed among handoff events — small · stateful · a model of the handoff events, on a fixed seed · in-phase · ac-undecodable

### Implementation order

1. Events
2. Reducer transitions
3. Dispatch sites
4. Tests and generators
5. docs/state-machine.md

### Excluded scope

- The new handoff turn and its dispatch of HandoffValidated (phase-07).
- Any new state, and any change to run-status or phase-status.

### Verification

The reducer table shows `HandoffValidated` with gaps handled on a committed phase without change, and `HandoffMissing` putting its findings in `handoff_failed`. `docs/state-machine.md` names both payloads.

### Expected handoff content

Give the new event payloads, every reducer case changed, and the docs rows reworded. Explain any deviation from the planned file lists.

### Commit subject

`feat(state): handoff events carry decoder findings and the gap count`

### Commit body

HandoffMissing now carries the decoder findings that leave a phase with no handoff at all, and HandoffValidated carries an accepted handoff's gap count. HandoffValidated is handled without a state change while the phase is committed or resumed out of handoff_failed. No state is added and the persisted status is unchanged.

---

## phase-07 — The handoff turn prepares, judges and records the document {#phase-07-handoff-turn}

**Recommended model:** claude-opus-5-5
**Recommended effort:** xhigh
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases. Extra-high effort because the phase rewrites the handoff turn's lifecycle (corrective loop, records, refusal) across executePlan and moves a large part of the integration suite.

After a headless phase commits, phax writes the reconciliation copy and the draft into `.phax-context/` and resumes the session with a prompt naming the draft, the deviations, the schema and the commands. It judges the draft with `judgeHandoff`, resumes the session with every finding at most twice, then records phase-handoff.json and its rendering phase-handoff.md, plus phase-handoff-findings.json when gaps remain. Only a draft that is still undecodable leaves the phase in `handoff_failed`.

### Detailed instructions

- Read the preamble's arbitrations (draft on a resume, transcripts, rendering, coverage against the reconciliation, state machine). Read phase-04's handoff, `src/app/handoffGeneration.ts`, `src/app/handoffGuidance.ts`, `src/app/promptGeneration.ts`, the handoff block of `src/app/executePlan.ts` (`isResumeFromHandoff`, the `catchTags` around `generatePhaseHandoff`), `src/domain/handoff/judge.ts`, `src/domain/handoff/draft.ts`, `src/app/phaxContext.ts`, `src/domain/records/phaseRecordFiles.ts`, `src/domain/reconciliation/render.ts`, `src/infra/fakes/backend.ts` (`setAutoHandoffContent`) and `docs/structured-answers.md` (the one corrective resume, for contrast).
- Pure modules:
  - Add `prepareDraft(deviations)` to `src/domain/handoff/draft.ts`, the draft with those deviations and every other list empty.
  - Create `src/domain/handoff/render.ts` with `renderHandoffMarkdown(document)`, following the preamble's headings. It says nothing about a next phase and holds nothing the document lacks.
  - Create `src/domain/handoff/prompt.ts` with `buildHandoffPrompt({ deviations, schema })` and `buildCorrectionPrompt({ findings, attempt })`. The handoff prompt names `.phax-context/handoff.json` and that it is filled only through `phax handoff` commands, gives the deviation count and each deviation with its kind (`phax handoff deviations` shows them), explains `justify` (one reason may cover several paths, each path is covered once, a rename is named by its new path, `--replace` corrects an earlier reason), explains `add`, asks the agent to run `phax handoff check` before ending its turn, and ends with the `phase-handoff` JSON Schema, rendered the way answer schemas are rendered for prompts without adding a structured call. It names no provider. A phase with no deviations says so, and still asks for the sections.
  - Add `gapsOf(findings)` to the judge if phase-04 did not.
- Rewrite `generatePhaseHandoff` in `src/app/handoffGeneration.ts`:
  1. Through `writePhaxContextFile`, write `.phax-context/file-reconciliation.json` (the current shape, `$schema` first). Keep an existing draft that is a regular file, decodes as a draft and whose `deviations` equals the reconciliation's; otherwise write `prepareDraft(reconciliation.deviations)`.
  2. Resume the session with the handoff prompt (stream `handoff-generation.jsonl`, role `handoff`). Run the protected-paths check after every turn, as today.
  3. Read the draft through `readPhaxContextFile` (a linked draft reads as `linked`, never followed) and judge it with `judgeHandoff` against the run folder's reconciliation, never the worktree copy.
  4. While there are findings and fewer than two corrective resumes were made, resume the same session id with `buildCorrectionPrompt` listing every finding line (stream `handoff-correction-0N.jsonl`, role `handoff`), then judge again.
  5. A decoded draft is accepted: write `phase-handoff.json` (encoded, `$schema` first) and `phase-handoff.md` (`renderHandoffMarkdown`) atomically in the phase folder. When gaps remain, also write `phase-handoff-findings.json` (`handoff-findings`, its gaps with exact paths and kinds) and log one warning naming them. Dispatch `HandoffValidated { gaps }`.
  6. An undecodable draft after the second corrective resume: dispatch `HandoffMissing { findings }` once (remove the duplicate dispatch in executePlan's catch), write no handoff file, and fail with a `HandoffRefusedError` carrying the finding lines, which executePlan wraps in `HandoffPausedError` as today.
  Remove `validateHandoffSections`, `HandoffValidationError`, `buildDeviationBlock` and every call of `findUnexplainedDeviations` from this path. Add the encoders the writes need to `src/schemas/phaseHandoff.ts` and `src/schemas/handoffFindings.ts`.
- The phase turn no longer writes the handoff. In `src/app/promptGeneration.ts`, the phase prompt still asks for `.phax-context/summary.md`, and says that the handoff is produced in a separate turn after the gates, through `phax handoff`. Drop the four-section block and the request to explain deviations in phase-handoff.md. In `src/app/handoffGuidance.ts`, keep only `REQUIRED_HANDOFF_SECTIONS`, which the legacy check of phase-08 and the resume remedy still read, and remove the rest. In `src/domain/reconciliation/render.ts`, file-reconciliation.md lists the deviations by kind (renamed with its old path, deleted) and says each one is justified in the phase handoff with `phax handoff justify`.
- In `src/domain/records/phaseRecordFiles.ts`, allow `phase-handoff.json` and `phase-handoff-findings.json` (not transcript-class) and `handoff-correction-NN.jsonl` (transcript-class), so the phase record carries them.
- Fake backend (`src/infra/fakes/backend.ts`): `setAutoHandoffContent(text)` stays the knob most tests use. On a resume whose cwd holds `.phax-context/handoff.json`, it fills that draft as an agent would: `delivered: [text]` and one justification naming every listed deviation, with the reason `fake handoff`. Add `setAutoHandoffDrafts(drafts)`, a queue of raw draft contents written on successive resumes, with `null` deleting the draft, for the refusal tests. Update the integration tests that read phase-handoff.md text so that they assert the rendering.
- Tests:
  - `tests/unit/handoff/render.test.ts`: the spec's example renders every section, including the justifications, and contains no `next phase`.
  - `tests/unit/handoff/prompt.test.ts`: the prompt names the draft path, each deviation with its kind, the schema and the four commands, and no provider name.
  - `tests/integration/handoffTurn.test.ts`, with the fake backend over a real git repository:
    - ac-accepted: a draft covering five deviations in two justifications is accepted with no corrective resume, the phase folder and the phase record hold both files, and no findings file.
    - ac-skeleton: at the turn's start, the draft lists a rename (with `from`), a deletion and two unplanned files, with empty justifications and sections, and decodes as a draft.
    - ac-judged-file: a deleted draft gives a file finding, and a draft dropping `docs/export.md` and adding `src/extra.ts` gives dropped and added findings, each taking a corrective resume.
    - ac-resume: the correction prompt of the same session id contains the `docs/export.md` `missing-edit` finding, and the fixed draft is the one judged next.
    - ac-exhausted: three drafts leave `docs/export.md` uncovered, so exactly two corrective resumes run, the phase is not `handoff_failed`, the run goes on, and the three files name the gap.
    - ac-undecodable (state part): an empty `delivered` after both resumes leaves the phase in `handoff_failed` with no phase-handoff.json or phase-handoff.md.
    - ac-same-check: a table of drafts (accepted, uncovered, twice-named, unknown, old rename path, altered deviations, missing key) judged by the turn and by `phax handoff check` in the same worktree gives the same lines in the same order.
    - ac-single-phase: from a worktree holding only the reconciliation, the draft is written, checked and rendered completely.
  - `tests/integration/handoffTurnProviders.test.ts`, with fake provider binaries for Claude Code, Codex and Mistral Vibe that write the same covering draft: no handoff-turn invocation carries `--json-schema` or `--output-schema`, each recorded prompt names the draft, the deviations, the schema and the four commands and no provider, and the three phase-handoff.json files are byte-identical (ac-prompt, ac-provider).
- Keep `pnpm test` green. Expect many integration tests to change through the fake backend, and fix them without weakening what they assert. Do not touch tests/e2e unless the type check requires it.

### Planned files to create

- `src/domain/handoff/render.ts`
- `src/domain/handoff/prompt.ts`
- `tests/unit/handoff/render.test.ts`
- `tests/unit/handoff/prompt.test.ts`
- `tests/integration/handoffTurn.test.ts`
- `tests/integration/handoffTurnProviders.test.ts`

### Planned files to edit

- `src/app/handoffGeneration.ts`
- `src/app/handoffGuidance.ts`
- `src/app/promptGeneration.ts`
- `src/app/executePlan.ts`
- `src/domain/handoff/draft.ts`
- `src/schemas/phaseHandoff.ts`
- `src/schemas/handoffFindings.ts`
- `src/domain/reconciliation/render.ts`
- `src/domain/records/phaseRecordFiles.ts`
- `src/infra/fakes/backend.ts`
- `tests/unit/promptGeneration.test.ts`
- `tests/unit/__snapshots__/promptGeneration.test.ts.snap`
- `tests/unit/reconciliation/render.test.ts`
- `tests/unit/records/phaseRecordFiles.test.ts`
- `tests/integration/resumeHandoff.test.ts`
- `tests/integration/protectedPathsHandoff.test.ts`

### Optional files that may be edited

- `src/domain/handoff/judge.ts`
- `src/domain/errors.ts`
- `src/app/phaxContext.ts`
- `src/app/costLedger.ts`
- `src/schemas/answerSchemas.ts`
- `src/schemas/persisted.ts`
- `tests/helpers/recordingProviders.ts`
- `tests/helpers/recordedRunFixture.ts`
- `tests/helpers/stoppedRunFixture.ts`
- `tests/helpers/heldRunFixture.ts`
- `tests/helpers/projectOnlyHarness.ts`
- `tests/integration/executePlan.test.ts`
- `tests/integration/__snapshots__/executePlan.test.ts.snap`
- `tests/integration/reconciliation.test.ts`
- `tests/integration/networkPause.test.ts`
- `tests/integration/rateLimit.test.ts`
- `tests/integration/phaseRecordAllowlist.test.ts`
- `tests/integration/writeRecord.test.ts`
- `tests/integration/costLedger.test.ts`
- `tests/integration/heldStop.test.ts`
- `tests/integration/heldStopClose.test.ts`
- `tests/integration/acceptancePhases.test.ts`
- `tests/integration/stateMachineContract.test.ts`
- `tests/integration/telemetry/end-to-end.test.ts`
- `tests/integration/persistedProducer.test.ts`
- `tests/integration/phaxContextIgnore.test.ts`
- `tests/integration/reviewCorrectionsPrompt.test.ts`
- `tests/unit/previousHandoff.test.ts`
- `tests/unit/recordsAssemble.test.ts`

### Boundary contracts

Producer: the handoff turn in `src/app/handoffGeneration.ts`. Consumers: phase-08's pause, resume and owed-handoff predicate, and phase-09's readers. In the worktree, `.phax-context/file-reconciliation.json` and `.phax-context/handoff.json` are what the commands read. In the phase folder and its record:
- `phase-handoff.json`, the accepted `phase-handoff` document, whose `deviations` are the reconciliation's;
- `phase-handoff.md`, `renderHandoffMarkdown` of it;
- `phase-handoff-findings.json`, a `handoff-findings` document, only when gaps remain.
An undecodable draft writes none of them and fails with `HandoffPausedError` caused by `HandoffRefusedError(findings)`.

### Test strategy

- a covering draft is accepted with no corrective resume, and the phase folder and record hold phase-handoff.json and the rendered phase-handoff.md with no findings file — medium · example · the phase folder, the record's files and the backend's resume count · in-phase · ac-accepted
- the draft written at the turn's start lists every deviation by kind and path with empty justifications and sections — medium · example · the draft decoded as a draft against the reconciliation · in-phase · ac-skeleton
- a deleted draft and a draft with an altered deviations list are refused with their findings and each takes a corrective resume — medium · example · the correction prompts and resume count · in-phase · ac-judged-file
- a refused draft resumes the same session with every finding, and the fixed draft is judged next — medium · example · the resumed session id and the correction prompt · in-phase · ac-resume
- after two corrective resumes with a gap left, the run goes on and the three files name the gap — medium · example · phase state, resume count and phase-handoff-findings.json · in-phase · ac-exhausted
- a draft still undecodable after two corrective resumes leaves the phase in handoff_failed with no handoff file — medium · example · phase status and the phase folder · in-phase · ac-undecodable
- phax handoff check and the turn's judgment give the same findings in the same order for every draft of the table — medium · table · both outputs line by line · in-phase · ac-same-check
- on each provider the handoff prompt names the draft, the deviations, the schema and the four commands and no provider — medium · example · recorded prompts of the fake provider binaries · in-phase · ac-prompt
- no handoff turn carries --json-schema or --output-schema, and the same draft gives byte-identical phase-handoff.json on all three providers — medium · example · recorded argv and the three files' bytes · in-phase · ac-provider
- a draft is prepared, checked and rendered from a worktree holding only the reconciliation — medium · example · the draft, the check output and the rendering · in-phase · ac-single-phase
- the rendering holds every section and justification of the document and never says next phase — small · example · expected Markdown of the spec's example · in-phase

### Implementation order

1. `prepareDraft`, `renderHandoffMarkdown` and the prompt builders, with unit tests
2. Encoders; the rewritten `generatePhaseHandoff` with its corrective loop and writes
3. executePlan wiring: one HandoffMissing dispatch, HandoffValidated, HandoffRefusedError
4. Phase prompt, handoff guidance, file-reconciliation.md and the record allowlist
5. The fake backend and the existing tests it moves
6. handoffTurn and handoffTurnProviders integration tests

### Excluded scope

- The `handoff-refused` paused outcome and its CLI rendering, the owed-handoff predicate and legacy resumes (phase-08).
- PR body, review handoff, compliance review and records explain (phase-09).
- Interactive declared stops and held stops' correction handoffs, which are unchanged.

### Verification

A fake-backend run of a two-phase plan whose first phase renamed and deleted planned files ends with phase-01's folder and record holding phase-handoff.json, the rendered phase-handoff.md and, when one deviation is left uncovered, phase-handoff-findings.json. phase-02's prompt carries the rendering. The handoff turn's recorded prompt names the draft and the four commands.

### Expected handoff content

Give the new pure modules and their signatures, the flow of `generatePhaseHandoff` with its file names and the corrective-resume transcripts, `HandoffRefusedError` and where it is wrapped, the fake backend's knobs, and the record allowlist entries. Give the phase prompt's new wording about the handoff, and which existing tests changed and why. State that phase-08 must map `HandoffPausedError` caused by `HandoffRefusedError` to the paused reason `handoff-refused`. Explain any deviation from the planned file lists.

### Commit subject

`feat(handoff): the handoff turn prepares, judges and records the document`

### Commit body

After a phase commits, phax writes .phax-context/handoff.json with every deviation listed, plus a reconciliation copy the commands read, and resumes the session with a prompt naming the draft, the deviations, the schema and the phax handoff commands. The draft is judged by the same code as phax handoff check. A refused draft goes back to the same session with every finding, twice at most. An accepted handoff is recorded as phase-handoff.json and its rendering phase-handoff.md, plus phase-handoff-findings.json for any gap left. Only a draft still undecodable leaves the phase in handoff_failed. The phase turn no longer writes the handoff.

---

## phase-08 — An undecodable handoff pauses the run; earlier handoffs resume {#phase-08-handoff-pause-resume}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases. High effort because the phase crosses the CLI outcome contract and the resume decision for runs written by an older release.

A phase left with no readable handoff ends `phax run` or `phax resume` with exit 1 and a `paused` outcome whose reason is `handoff-refused`, naming the phase and printing its findings. `phax resume` runs the handoff turn again. A run started before this release resumes: its Markdown handoffs read as written and count as valid, and a committed phase that still owes its handoff gets a draft from its lifted 0.26.0 reconciliation.

### Detailed instructions

- Read phase-07's handoff, `src/cli/definitions/runOutcome.ts` (`PauseReason`, `paused`, the `handoff-turn` branch), `src/cli/commands/sessionFailureOutput.ts`, `src/app/handoffInjection.ts` (`committedHandoffIsValid`), `src/app/resume.ts` (`readOwedHandoffs`, `handoffUnrecoverable`), `src/app/handoffGuidance.ts`, the resume `handoff` help topic in `src/cli/definitions/resume.ts`, and `tests/helpers/legacyRunFixture.ts`.
- Add `handoff-refused` to `PauseReason`. When the error is a `HandoffPausedError` caused by a `HandoffRefusedError`, the outcome is `paused` with reason `handoff-refused`, the phase id, `resumeCommand` = `phax resume <run> --yes`, exit 1, and lines: `⏸ <phase>: handoff refused after 2 corrective resumes`, each finding indented, then `Resume: phax resume <run> --yes   (runs the handoff turn again)`. The `handoff-turn` reason (a failed session) is unchanged.
- `committedHandoffIsValid` accepts a phase folder holding a `phase-handoff.json` that decodes (through a `readPhaseHandoffFile` reader in `src/schemas/persisted.ts`). When no phase-handoff.json exists, it also accepts a legacy `phase-handoff.md` holding the four `REQUIRED_HANDOFF_SECTIONS`. A phase-handoff.json that exists and does not decode is not valid. Move `REQUIRED_HANDOFF_SECTIONS` beside the legacy check, as `LEGACY_HANDOFF_SECTIONS` in `src/app/handoffInjection.ts`, and delete `src/app/handoffGuidance.ts` if nothing else uses it. In `src/app/resume.ts`, `handoffUnrecoverable`'s hand-written remedy names `phase-handoff.json` as a `phase-handoff` document, no longer the four sections.
- Reword the resume `handoff` help topic where it describes a handoff written by hand or a refused handoff. Regenerate `phax.usage.kdl` and `docs/cli/reference.md` if help text changed.
- Tests:
  - `tests/integration/handoffRefusedPause.test.ts`: a run whose drafts stay undecodable exits 1. Under `--json`, stdout holds a `paused` outcome with reason `handoff-refused` and the phase id. A later `phax resume --yes` runs the handoff turn again (one more handoff resume is recorded) and, with a covering draft, the run goes on.
  - `tests/integration/legacyHandoffResume.test.ts`: a run whose phase-01 committed with a 0.26.0-stamped file-reconciliation.json and a four-section phase-handoff.md and no phase-handoff.json, and whose phase-02 has not started. `phax resume --yes` does not ask phase-01 for a handoff again. phase-02's prompt carries phase-01's Markdown byte for byte, and phase-02 gets a draft and records a structured handoff. A second case: a phase committed under the old release that still owes its handoff gets a draft listing the deviations lifted from its 0.26.0 reconciliation.
  - Extend `tests/unit/resume.test.ts` for the predicate.

### Planned files to create

- `tests/integration/handoffRefusedPause.test.ts`
- `tests/integration/legacyHandoffResume.test.ts`

### Planned files to edit

- `src/cli/definitions/runOutcome.ts`
- `src/cli/commands/sessionFailureOutput.ts`
- `src/app/handoffInjection.ts`
- `src/app/resume.ts`
- `src/app/handoffGuidance.ts`
- `src/schemas/persisted.ts`
- `tests/unit/resume.test.ts`

### Optional files that may be edited

- `src/cli/definitions/resume.ts`
- `src/cli/definitions/run.ts`
- `src/app/executePlan.ts`
- `src/app/handoffGeneration.ts`
- `src/domain/errors.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`
- `docs/json-output.md`
- `tests/helpers/legacyRunFixture.ts`
- `tests/unit/previousHandoff.test.ts`
- `tests/unit/resumePreflight.test.ts`
- `tests/unit/cli/run.test.ts`
- `tests/integration/resumeHandoff.test.ts`
- `tests/integration/resumeRefusedUnchanged.test.ts`

### Boundary contracts

Producer: phase-07's `HandoffPausedError` caused by `HandoffRefusedError(findings)`. Consumer: `runOutcome.ts`, which renders the `paused` outcome `{ reason: "handoff-refused", phase, resumeCommand, resumeInstructions: null, resetAt: null, exit: 1, lines }`. Producer: `committedHandoffIsValid`. Consumers: resume's `readOwedHandoffs` and executePlan's re-entry. A phase owes its handoff unless its folder holds a decodable phase-handoff.json, or, with no phase-handoff.json, a four-section phase-handoff.md.

### Test strategy

- a phase with no readable handoff ends the run with exit 1 and a paused handoff-refused outcome naming the phase, and phax resume runs the handoff turn again — medium · example · exit code, the --json outcome and the resumed handoff turn · in-phase · ac-undecodable
- a run started under the old release resumes without asking phase-01 again, phase-02 carries phase-01's Markdown as written, and phase-02 records a structured handoff — medium · example · the owed-handoff set, phase-02's prompt and its phase folder · in-phase · ac-legacy-resume
- a committed phase owes its handoff unless it holds a decodable phase-handoff.json or, without one, a four-section Markdown handoff — small · table · expected predicate per phase-folder case · in-phase

### Implementation order

1. The `handoff-refused` reason and its lines
2. `readPhaseHandoffFile` and the owed-handoff predicate
3. The resume remedy and help topic
4. Integration tests

### Excluded scope

- PR body, review handoff, compliance review and records explain (phase-09).
- docs/json-output.md and docs/upgrading.md prose (phase-10), unless a docs test requires the new reason now.
- Re-running or rewriting finished runs' handoffs.

### Verification

A fake-backend run whose drafts never decode prints the spec's paused lines and exits 1. Its `--json` stdout is the spec's `paused` object with reason `handoff-refused`, and `phax resume --yes` reruns only the handoff turn. A run folder copied from the legacy fixture resumes into its next phase.

### Expected handoff content

Give the paused outcome's exact fields and lines, the owed-handoff predicate as implemented, where `LEGACY_HANDOFF_SECTIONS` now lives, and what the legacy fixture holds. Explain any deviation from the planned file lists.

### Commit subject

`feat(resume): pause on an undecodable handoff and resume legacy handoffs`

### Commit body

A phase left with no readable handoff after its corrective resumes ends phax run or phax resume with exit 1 and a paused outcome of reason handoff-refused, which prints its findings, and phax resume runs the handoff turn again. A committed phase's handoff is valid when its phase-handoff.json decodes, or, in a run started before this release, when its Markdown handoff holds the four sections. Such a run resumes with its earlier handoffs read as written.

---

## phase-09 — Readers read the handoff document; literal matching goes {#phase-09-handoff-readers}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases. High effort because the phase changes four readers and a JSON answer contract at once, and removes the old matching everywhere.

The PR body counts each phase's deviations, justifications and gaps from its handoff document. It lists the justifications with their reasons, lists each recorded gap under Needs your review by exact path, kind and phase, and marks a legacy phase's deviations as not checked. The review handoff lists the gaps, the compliance review asks about the justifications, and `phax records explain` reports the handoff as structured, interactive or legacy with its counts. `findUnexplainedDeviations` and `findUnexplainedGlobalDeviations` are deleted.

### Detailed instructions

- Read the preamble's records-explain arbitration and phase-07's handoff. Read `src/domain/publish/prBody.ts`, `src/app/publishRun.ts`, `src/app/reviewHandoff.ts`, `src/app/loadReviewHandoffInputs.ts`, `src/app/reviewCompliance.ts`, `src/domain/review/compliancePrompt.ts`, `src/app/recordsExplain.ts`, `src/cli/definitions/recordsExplain.ts`, `src/domain/records/stopArtifacts.ts` and `src/domain/reconciliation/explained.ts`.
- Add the readers phax needs to `src/schemas/persisted.ts` (`readHandoffFindingsFile` and anything missing beside phase-08's `readPhaseHandoffFile`). Each phase's handoff facts are one of:
  - `{ kind: "structured", document, gaps }`, where gaps is empty when there is no findings file;
  - `{ kind: "legacy", deviations }`, from the lifted reconciliation;
  - `{ kind: "none" }`.
- PR body (`ShortPrBodyInput` replaces `phaseHandoffs` with the per-phase facts):
  - Each phase line reads `N deviations, J justifications, G gaps` (singular and plural as today, `no deviation` when N is 0), from the document's `deviations` and `deviationJustifications` and its gaps. A legacy phase reads `N deviations, not checked`.
  - Needs your review: `### Handoff gaps`, one line per gap, `` `<path>` — <kind> in <phase>: <message> ``.
  - `### Justified deviations`: one line per justification, `<phase> · <n> path(s) — <why>`, plus one line per legacy phase, `<phase> · <n> paths — not checked: handoff written before phax <release>`.
  - The cut order stays deviations first: gaps, then justified, then the existing lists.
  No deviation is ever listed as unexplained or unchecked from a text match. `publishRun.ts` loads the facts.
- Review handoff: replace the unexplained-deviations section with `## Handoff gaps` (exact paths, kinds and phases, `_None._` when empty). `loadReviewHandoffInputs.ts` loads the findings files. The review handoff keeps inlining phase-handoff.md (the rendering).
- Compliance prompt: the `files` question asks whether each phase's deviations are justified in its handoff's `Deviations and their justifications` section, shown above, and the `handoff` question names the rendered sections. `reviewCompliance.ts` keeps inlining phase-handoff.md.
- records explain: replace `handoffPresent` with `handoff` in the app facts and the `--json` answer: `{ kind: "structured", deviations, justifications, gaps }`, `{ kind: "interactive" }`, `{ kind: "legacy" }` or `null`. Following the preamble rule, it reads phase-handoff.json and phase-handoff-findings.json from the record. The text line reads `handoff  structured · 5 deviations, 3 justifications, 1 gap`, `handoff  interactive`, `handoff  legacy` or `handoff  absent`.
- Delete `src/domain/reconciliation/explained.ts` and `tests/unit/reconciliation/explained.test.ts`. Confirm with a search that no `includes(path)`-style match of a deviation path against handoff text remains anywhere in `src/`.
- Tests:
  - `tests/unit/publish/prBody.test.ts`: a phase-02 document justifying five deviations in three entries, one of whose reasons names no path, plus a findings file naming `docs/export.md` uncovered, gives `5 deviations, 3 justifications, 1 gap`, three justified lines, and `docs/export.md` under Handoff gaps with its kind and phase, and nothing else for phase-02. A legacy phase-01 is listed as not checked.
  - Extend the property test if its generators build the input.
  - `tests/integration/handoffReaders.test.ts`: in a two-phase fake run whose phase-01 is accepted with one gap, phase-02's prompt, the review handoff and the compliance prompt each contain phase-01's rendered phase-handoff.md, justifications included, and nothing the document does not hold. The review handoff also lists the gap's path.
  - `tests/integration/recordsExplain.test.ts`: a structured record with 5, 3 and 1 and a legacy record, in text and `--json`.
  - Extend `tests/integration/legacyHandoffResume.test.ts`: the PR body lists phase-01's deviations as not checked.

### Planned files to create

- `tests/integration/handoffReaders.test.ts`

### Planned files to edit

- `src/domain/publish/prBody.ts`
- `src/app/publishRun.ts`
- `src/app/reviewHandoff.ts`
- `src/app/loadReviewHandoffInputs.ts`
- `src/domain/review/compliancePrompt.ts`
- `src/app/recordsExplain.ts`
- `src/cli/definitions/recordsExplain.ts`
- `src/schemas/persisted.ts`
- `src/domain/reconciliation/explained.ts`
- `tests/unit/reconciliation/explained.test.ts`
- `tests/unit/publish/prBody.test.ts`
- `tests/unit/reviewHandoffContent.test.ts`
- `tests/unit/review/compliancePrompt.test.ts`
- `tests/integration/recordsExplain.test.ts`
- `tests/integration/publishRun.test.ts`
- `tests/integration/legacyHandoffResume.test.ts`

### Optional files that may be edited

- `src/app/reviewCompliance.ts`
- `src/domain/records/stopArtifacts.ts`
- `src/domain/reconciliation/global.ts`
- `tests/unit/publish/prBody.property.test.ts`
- `tests/integration/reviewHandoff.test.ts`
- `tests/integration/reviewHandoffCommand.test.ts`
- `tests/integration/loadReviewHandoffInputs.test.ts`
- `tests/integration/reviewCompliance.test.ts`
- `tests/integration/recordsExplainStop.test.ts`
- `tests/integration/reviewCommandsJson.test.ts`
- `tests/fixtures/findings/prRunRepo.ts`
- `tests/fixtures/codeLink/linkedRun.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`

### Boundary contracts

Producer: the phase folders and records written by phase-07 (phase-handoff.json, phase-handoff.md, phase-handoff-findings.json) and the lifted reconciliations. Consumers: the PR body, the review handoff, the compliance prompt and records explain, each through the per-phase handoff facts (structured with document and gaps, legacy with deviation count, or none). The records explain `--json` field `handoff` replaces `handoffPresent`.

### Test strategy

- the PR body counts deviations, justifications and gaps from the documents, lists each justification and each exact gap, and lists nothing as unexplained from text — small · example · expected PR body sections · in-phase · ac-pr-body
- phase-02's prompt, the review handoff and the compliance prompt carry phase-01's rendering with its justifications, and the review handoff lists the gap — medium · example · the rendered phase-handoff.md and the gap's path · in-phase · ac-readers
- records explain shows structured counts, interactive or legacy in text and --json — medium · example · expected explain lines and --json handoff values · in-phase · ac-explain
- a resumed pre-upgrade run's PR body lists phase-01's deviations as not checked — medium · example · the PR body's justified deviations section · in-phase · ac-legacy-resume
- a reason that names no deviation path still counts as a justification of its paths — small · example · the phase line's justification count · in-phase · ac-path-in-text-only

### Implementation order

1. Readers in persisted.ts and the per-phase handoff facts
2. PR body and publishRun
3. Review handoff and its inputs
4. Compliance prompt
5. records explain app and CLI
6. Delete explained.ts; tests

### Excluded scope

- Documentation pages (phase-10).
- The interactive handoff and correction handoffs, whose readers are unchanged.
- Re-measuring or rewriting finished runs.

### Verification

On a fake run whose phase-02 justified five deviations in three entries and left `docs/export.md` uncovered, `phax publish-pr` builds the spec's after body. `phax records explain` on its phase-02 commit prints `structured · 5 deviations, 3 justifications, 1 gap`. A search of `src/` finds no deviation-path text match.

### Expected handoff content

Give the per-phase handoff facts type, the PR body's new sections and cut order, the review handoff's gap section, the compliance prompt's reworded questions, and the records explain `handoff` field with its text forms. List every deleted symbol. Explain any deviation from the planned file lists, including the deletion of explained.ts and its test.

### Commit subject

`feat(publish): read handoff documents in the PR body, reviews and records explain`

### Commit body

The PR body counts each phase's deviations, justifications and gaps from its handoff document. It lists every justification with its reason, every recorded gap by exact path, kind and phase, and a pre-upgrade phase's deviations as not checked. The review handoff lists the gaps, the compliance review asks about the rendered justifications, and records explain reports the handoff as structured, interactive or legacy with its counts. The literal path matching is deleted.

---

## phase-10 — Document the structured phase handoff {#phase-10-handoff-docs}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium

The docs say what a phase hands back and how it is judged. A new page, docs/phase-handoff.md, serves both the operator who reads a PR's justified deviations and gaps or a run paused on `handoff-refused`, and the agent author. The structured-answers, upgrading, JSON-output and security pages, the README and NEXT_STEPS.md follow.

### Detailed instructions

- Read the spec's §6 and §11, the preamble, and the handoffs of phases 03 to 09. Read `docs/structured-answers.md`, `docs/upgrading.md`, `docs/json-output.md`, `docs/security.md`, `site/pages.ts`, `site/build/sources.ts` and `NEXT_STEPS.md`.
- Create `docs/phase-handoff.md`. It is for an operator reading a PR's justified deviations and handoff gaps, or a run paused on `handoff-refused`, and for an agent author who wants to know what a phase must hand back. Cover:
  - the draft phax prepares;
  - the four commands, with the exit codes 0, 1 and 64;
  - exact coverage by path;
  - the two corrective resumes, then gaps recorded, never a stop;
  - `handoff-refused` and `phax resume`;
  - the files in the phase folder and record;
  - renamed and deleted deviations.
  Work through §11's example: the csv rename and two fixtures, two justifications, `check` exits 0, then the PR's lists. Register the page in `site/build/sources.ts` (`SOURCE_FILES`) and `site/pages.ts` (a guide route, title and description).
- `docs/structured-answers.md`: keep the per-provider table unchanged (the handoff is not a structured call). Add a section saying that the handoff follows the file-and-commands route: phax prepares the draft, the agent fills it through `phax handoff`, phax judges the file with the same decoder plus a coverage check, two corrective resumes, then a recorded warning when gaps remain.
- `docs/upgrading.md`: add this release's entry with every item of the spec's §10 constraint:
  - the structured document and its commands;
  - phase-handoff.json beside phase-handoff.md, and phase-handoff-findings.json when gaps remain;
  - file-reconciliation.json's new stamp, its `deviations`, and moved planned files leaving the missing lists;
  - an older `@lbdremy/phax-schemas` cannot read the new shapes;
  - `handoffPresent` replaced by `handoff`;
  - gaps listed in the PR body and the review handoff;
  - the `handoff-refused` pause (exit 1, as before);
  - earlier runs resuming with Markdown handoffs read as written and shown as not checked, and an owed handoff prepared from the lifted 0.26.0 reconciliation;
  - security.json's new agent-command source `handoff`.
- `docs/json-output.md`:
  - the run and resume `paused` reasons gain `handoff-refused` (exit 1) in the paragraph and the exit-code list;
  - `phax records explain --json`'s `handoff` field;
  - the `phax handoff` commands' `--json` answers.
  `docs/security.md`: the handoff turn's grant of the four commands with source `handoff`, and the phase guard allowing them.
- README.md:
  - the overview line and the Handoff and reconciliation paragraph say that the agent justifies each deviation by path through `phax handoff`, and that phax checks coverage;
  - the `fileReconciliation.mode` text says coverage applies in both modes;
  - the `handoff_failed` troubleshooting bullet names `handoff-refused` and `phax resume`;
  - a link to the new page.
  The exit-code table does not change. Regenerate the CLI reference block with `pnpm docs:cli` only if help text changed.
- NEXT_STEPS.md: tick `phase-handoff-answered` in wave A.

### Planned files to create

- `docs/phase-handoff.md`

### Planned files to edit

- `docs/structured-answers.md`
- `docs/upgrading.md`
- `docs/json-output.md`
- `docs/security.md`
- `README.md`
- `site/pages.ts`
- `site/build/sources.ts`
- `NEXT_STEPS.md`

### Optional files that may be edited

- `docs/state-machine.md`
- `docs/cli/reference.md`
- `phax.usage.kdl`
- `src/cli/definitions/handoff.ts`
- `tests/unit/site/pageMap.test.ts`
- `tests/unit/site/links.test.ts`
- `tests/unit/acceptanceWords.test.ts`
- `tests/unit/structuredAnswersDocs.test.ts`
- `tests/unit/docsConfirmingCommands.test.ts`

### Test strategy

- the structured-answers table still lists exactly the structured calls, with no handoff row — small · table · STRUCTURED_CALLS · in-phase
- the new page is part of the site's page map and its links resolve — small · example · the site's page map and link checks · in-phase

### Implementation order

1. docs/phase-handoff.md and its site registration
2. structured-answers, upgrading, json-output and security pages
3. README and NEXT_STEPS.md

### Excluded scope

- The phax-planning skill's wording (needs `--allow-skill-edits`; a later skill update).
- Release notes under docs/releases/ (the release process writes them).
- Any code change beyond help text.

### Verification

The site builds with the new page reachable from the guide. Each command, flag, exit code, file name and JSON field the pages name exists in the code as phases 01 to 09 left it, and `NEXT_STEPS.md` shows `phase-handoff-answered` ticked.

### Expected handoff content

List every page changed with the sections added, the new page's route and title, and any help text or generated file refreshed. Explain any deviation from the planned file lists.

### Commit subject

`docs(handoff): document the structured phase handoff`

### Commit body

A new page, docs/phase-handoff.md, explains what a phase hands back: the draft phax prepares, the four phax handoff commands, exact coverage by path, the two corrective resumes, the gaps a PR lists, and the handoff-refused pause. The structured-answers, upgrading, JSON output and security pages and the README follow, and NEXT_STEPS.md ticks phase-handoff-answered.
