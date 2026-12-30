---
status: Completed
source-spec: docs/specs/2612291612-run-profiles.md
completes-spec: true
approved:
  date: 2026-12-30
  baseline: 7284b42
---
# Finishes

A project can name finishes in phax.json: each turns the compliance review, the code review or the publication on or off for one call, over the project settings. `phax run --finish <id>` and `phax do --finish <id>` apply it; without `--finish`, both behave as today. The word is finish everywhere in code, help, docs and messages (`finishes`, `--finish`); "run profile" survives only in the spec's slug.

The run goes inside-out. First phax.json accepts `finishes` under a new phax-config stamp, with its 0.51.0 shape frozen (phase-01). Then come the acceptance tests of the dry run and the refusal, written through the `phax do` command rather than against the pure resolution (phase-02). phase-03 passes them: it writes the pure resolution test-first, resolves the finish, refuses an undefined one before anything exists, prints the dry-run lines and applies the result at the end of the run. Next the run records its finish in run-status.json and in each phase record, and `phax records explain` prints it (phase-04). Then every surface names what the finish left out (phase-05). Resume follows: acceptance tests (phase-06), which phase-07 passes. The docs come last (phase-08).

Cross-phase contract, by exact module path:

- The `standard` gate runs knip at every phase, in its default and `--production --strict` modes, against a protected baseline: it refuses a `src/` file, export or exported type that no production module uses yet, even when a test uses it, and a test-support export that no other test file uses. So a phase exports from `src/` only what another `src/` module uses at the end of that phase, never something for a test or for a later phase alone.
- `src/domain/finish/resolveFinish.ts` (created by phase-03) holds the types `PublicationLevel` ("none" | "push" | "pull-request"), `FinishOverrides` ({ complianceReview?: boolean; codeReview?: boolean; publish?: PublicationLevel }), `SettingSource` ("project" | "finish"), `AppliedSetting<A>` ({ value: A; source: SettingSource }), `LeftOutStep` ("compliance-review" | "code-review" | "push" | "pull-request") and `AppliedFinish` ({ id: string | null; complianceReview: AppliedSetting<boolean>; codeReview: AppliedSetting<boolean>; publish: AppliedSetting<PublicationLevel>; leftOut: readonly LeftOutStep[] }). They keep these names, but a type is exported only from the phase in which another `src/` module imports it. Its exported functions are `resolveFinish({ project, finish })` and `publishConfigUnder(applied, projectPublish)` only. `projectPublicationLevel(publish)` is private to the module for good, because only `resolveFinish` calls it; it is tested through `resolveFinish`'s publish value.
- Every surface reads an `AppliedFinish`: the one in memory (the `ClearedPlan`'s `finish`, read by `executePlan` as `opts.cleared.finish`), or the one recorded in run-status.json. No surface compares the configuration with the finish on its own.
- The JSON field is `finish`, holding the `AppliedFinish`, in the dry-run reports of run and do, in the `review_open` answer and in run-status.json.
- `tests/fixtures/finish/finishRepo.ts` (frozen by phase-02) exports only `finishKeys(change?)`, the top-level phax.json keys of the finish tests, laid over a do world's phax.json with `setConfig` of `tests/fixtures/do/doRunWorld.ts`. Later phases pass `change` (`review`, `publish` or `finishes`, each replacing the default key whole) to turn a project step off or to change or remove a finish, and never edit the file.

## Gate profile

`standard`

## Required commands

- `pnpm exec tsx`
- `pnpm gen:usage-spec`
- `pnpm docs:cli`

Every command is already in `security.agentCommands` of phax.json: `pnpm exec tsx` regenerates the schemas package (`pnpm exec tsx scripts/schemas-check.ts --write`), `pnpm gen:usage-spec` regenerates phax.usage.kdl, and `pnpm docs:cli` regenerates docs/cli/reference.md. No phax.json change is needed before the run.

## Technical arbitrations

- The applied settings live in run-status.json, as a new required `finish` field holding the whole `AppliedFinish` (id, the three settings with their sources, and the steps left out). Every reader of a run already decodes this file, and it needs no new format id. run-status takes a 0.54.0 stamp, with its 0.47.0 shape frozen at `src/schemas/history/run-status/0.47.0.ts`. Loss accepted: a run started by phax 0.53 and still paused reads as legacy under 0.54 and cannot be resumed, as with every earlier run-status stamp. Finish it with 0.53, or start it again.
- One pure function, `resolveFinish` in `src/domain/finish/resolveFinish.ts`, answers the applied settings and the steps left out. The record keeps its whole answer, `leftOut` included, so the final report, the next steps, the pull request description, `phax publish-pr` and resume read the record and never recompute. Loss accepted: `leftOut` is stored beside the values it derives from, so the record holds a fact twice.
- The project's publication level is derived as follows. `publish.auto` off, or `pushBranch` and `createPullRequest` both off, gives none. `pushBranch` on with `createPullRequest` off gives push. `auto` with `createPullRequest` on gives pull-request. When the finish does not set publish, the run publishes with the project's publish configuration unchanged; only a finish's level rewrites `auto`, `pushBranch` and `createPullRequest`, keeping remote, provider, base branch and title. Loss accepted: the odd project combination of `pushBranch` off with `createPullRequest` on is recorded as pull-request, although that run pushes nothing itself.
- `phax run` and `phax do` already reach the post-gate steps through the same `executePlan` (`src/cli/definitions/run.ts`, `src/app/doRun.ts` and `src/cli/definitions/resume.ts` all call it). The applied finish travels in the `ClearedPlan`: `ClearedPlanFields` and `RunPreflightInput` in `src/app/runPreflight.ts` gain a required `finish: AppliedFinish` beside `gateProfileId`, and `runPreflights` carries it through unchanged. `executePlan` reads `opts.cleared.finish` in place of every read of `config.complianceReview.enabled`, `config.codeReview.enabled` and `config.publish` at the end of the run. The callers resolve the finish first: run and do from the call's id, resume with no finish until phase-07 and then from the record in `src/app/resumePreflight.ts`. About fifty test files call `executePlan` directly, and all of them obtain their cleared plan from `tests/helpers/clearPlan.ts`, which gains an optional `finish` input defaulting to `resolveFinish` of the given configuration without a finish; so only that helper changes, and the finish sits beside the gate profile it completes. One read outside `executePlan` converges with them: `readReviewInstructionsForRun` in `src/cli/commands/bundledInstructions.ts`, which run, do and resume call before `executePlan`, takes the applied code review value in place of `config.codeReview.enabled`. Otherwise a finish that turns the code review on over a project that has it off would skip it without any message. Loss accepted: the preflight's proof carries a value it does not check itself.
- `finishes` is read from `config.raw.finishes`, carried from phax.json alone through `mergeConfigLayers` as `do` is. It is not a new `ResolvedConfig` field, and an overlay that declares it is refused before its decode. Loss accepted: a reader goes through `config.raw` for finishes, unlike the resolved review and publish settings.
- phax-config takes a 0.54.0 stamp, with its 0.51.0 shape frozen at `src/schemas/history/phax-config/0.51.0.ts`. A stamp from 0.48.0 up to (not including) 0.51.0 is read by the 0.48.0 module, and one from 0.51.0 up to (not including) the current stamp by the 0.51.0 module. A phax.json with an older stamp that carries `finishes` is refused with exit 2, naming `phax schema upgrade`. This repository's phax.json stays stamped 0.48.0 and keeps loading. Loss accepted: one more frozen config shape to maintain.
- The phase record manifest gains `finish: { id: string | null } | null`, where null means not recorded. Its 0.43.0 shape is frozen at `src/schemas/history/phase-record-manifest/0.43.0.ts`, and frozen manifests lift to `finish: null`, the way `gateProfile` lifts. With this, `phax records explain` prints the finish beside the gate profile from the record alone. Loss accepted: a second record format changes stamp in this release.
- Guard lifts the operator merges before the run (tests/unit/architecturalGuards.test.ts, `CLOSURE_SRC_PENDING`): `src/schemas/history/phax-config/0.51.0.ts`, `src/schemas/history/run-status/0.47.0.ts` and `src/schemas/history/phase-record-manifest/0.43.0.ts`. The finish schemas go into modules already in the closure (`src/schemas/phaxConfigFormat.ts`, `src/schemas/status.ts`, `src/schemas/runRecord.ts`), so no other `src/` module enters it. No new format id is registered, so `BRIDGE_ONLY_DECODERS` needs no lift, and no other protected file changes. Loss accepted: the closure guard is inexact until the restore after merge.
- do-request.json is unchanged, because the finish is the call's alone and run-status.json records it for run and do alike. Loss accepted: do-request.json no longer records every value of a do call.
- A publication left out by the finish adds no new next step: a run with no pull request already offers `phax publish-pr <run>` (`review_open/no-pull-request`). A new state, `review_open/left-out`, offers only the reviews the finish left out, through the existing `reviewWords` of `src/domain/nextSteps/findingSteps.ts`. Loss accepted: the publish-pr step's text does not say that the finish left the publication out.
- `phax finding fix`, `dismiss` and `defer` keep reading the project's `publish.auto` (`src/app/findingPullRequest.ts`), never the run's finish. On a project with `publish.auto` off, a pull request that a finish opened is treated like one opened by hand with `phax publish-pr`. Loss accepted: settling a finding on such a run does not update its pull request; the operator runs `phax finding post`.

---

## phase-01 — phax.json accepts finishes under a new phax-config stamp {#phase-01-config-finishes}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief assigns claude-opus-5-5 at medium to this run's format, domain, use case and CLI phases.

phax.json can declare a `finishes` map from an id to { complianceReview?, codeReview?, publish? }. phax refuses, with exit 2, a finish that holds any other key or none, an overlay that declares `finishes`, and an older-stamped phax.json that carries it. The configuration a command loads keeps the project's finishes in `config.raw.finishes`.

### Detailed instructions

- Read the preamble's cross-phase contract (the knip rule in particular) and its arbitrations on the phax-config stamp and on where `finishes` is read. Then read `src/schemas/phaxConfigFormat.ts`, `src/schemas/history/phax-config/0.48.0.ts`, the phax-config part of `src/schemas/persisted.ts` (`readPhaxConfigFile`, `isOlderPhaxConfigStamp`, `olderStampKeyRefusal`, `classifyConfigLayerStamp`, `FIRST_STAMPED_CONFIG_RELEASE`), `src/app/loadConfig.ts`, `src/domain/config/mergeLayers.ts`, `packages/schemas/src/formats/configLayers.ts`, and phase-01 of `docs/plans/archive/2612211455-phax-do-plan.md`. That phase froze phax-config 0.48.0 and added `do` in exactly the way this phase freezes 0.51.0 and adds `finishes`. Read `.claude/skills/validation-boundaries/SKILL.md` too.
- Freeze before changing. Create `src/schemas/history/phax-config/0.51.0.ts` as a byte-faithful copy of today's `PhaxConfigFileSchema`, every sub-schema inlined, in the style and header of `0.48.0.ts`. The header says that phax 0.51.0 up to the release before the one that admits `finishes` wrote the shape, and that in phax only `src/schemas/persisted.ts` imports the module. It imports only `effect` and exports `PhaxConfigV0_51_0Schema`, the type `PhaxConfigV0_51_0` and `decodePhaxConfigV0_51_0` (`errors: "all"`, `onExcessProperty: "error"`, `reportInput: true`).
- Grow the current shape in `src/schemas/phaxConfigFormat.ts`. Add `PublicationLevelSchema = Schema.Literals(["none", "push", "pull-request"])` and `FinishSchema`, a strict struct with `complianceReview: optionalKey(Boolean)`, `codeReview: optionalKey(Boolean)` and `publish: optionalKey(PublicationLevelSchema)`, plus an at-least-one check annotated like `PartialSchema` (an `anyOf` of required keys, so the editor schema states it). Keep `PublicationLevelSchema` and `FinishSchema` private to the module, and export no `PublicationLevel` type: nothing outside the module uses them yet, and knip refuses an unused export. Export the type `Finish` only, and re-export it from `src/schemas/phaxConfig.ts`. Add `finishes: Schema.optional(Schema.Record(Schema.NonEmptyString, FinishSchema))` to `PhaxConfigFileSchema` after `do`. Its description says what a finish is (the post-gate steps one call turns on or off), names the three keys and the levels, and says it is accepted in phax.json only. Do not add it to `PhaxUserOverlayFileSchema`.
- In `src/app/loadConfig.ts`, add `finishes` to `PROJECT_ONLY_KEYS`. The overlay refusal must name the overlay's file in its message, for example `<file>: "finishes" is accepted only in phax.json`. Keep the existing keys' messages unchanged, unless naming the file for every project-only key is the simpler code; in that case update their tests in this phase.
- Also in `src/app/loadConfig.ts`, add a pre-decode check of phax.json's raw `finishes`, run with the other pre-decode checks before `readPhaxConfigFile`. It refuses a value that is not an object of objects, a finish holding a key other than `complianceReview`, `codeReview` and `publish`, and a finish holding none of them. Each refusal is a `ConfigValidationError` at the config path, naming the finish and the key, for example `finishes.light: "gate" is not a finish setting; a finish sets only complianceReview, codeReview and publish`, and `finishes.empty sets nothing; a finish sets complianceReview, codeReview or publish`. A wrong value type is left to the decode.
- In `src/domain/config/mergeLayers.ts`, carry `project.finishes` unchanged (project-only, like `do`), so `config.raw.finishes` holds what phax.json declares. Check that `resolveConfigLayers` keeps it in `raw`.
- In `src/schemas/persisted.ts`, split the older-stamp range. A stamp from 0.48.0 up to (not including) 0.51.0 decodes with `decodePhaxConfigV0_48_0`, and one from 0.51.0 up to (not including) the current stamp with `decodePhaxConfigV0_51_0`; both are answered as `current`, the value unchanged. `olderStampKeyRefusal` refuses `finishes` under any older stamp, and `do` under a stamp below 0.51.0 as today, naming the key, the file's stamp, the current URL and `phax schema upgrade`. `isOlderStampRefusal` keeps answering true for such a refusal, so it stays an `OlderStampConfigError` (exit 2). Make `src/app/upgradeConfigLayers.ts` restamp a 0.51.0 phax.json as it restamps a 0.48.0 one.
- In the schemas package, register the 0.51.0 release of phax-config in `packages/schemas/src/formats/configLayers.ts` (shape map, decoder list, union type, a lift to the latest that changes nothing), export it from `packages/schemas/src/index.ts`, and add its `packages/schemas/history.lock.json` line. Update `tests/type/schemasPackage.ts` and `tests/unit/schemasPackage/exports.test.ts` for the new export. Then run `pnpm exec tsx scripts/schemas-check.ts --write`, then run it without `--write` and make it pass. Never hand-edit a generated file.
- Moving the phax-config stamp changes two `$schema` lines that tests check: update the phax-config `$schema` in `README.md` and in `examples/hello-world/phax.json` to the new current URL.
- Behaviour corpus: in `tests/behaviourCorpus/cases/formats/phax-config.json`, add an accepted current case with two finishes, refused cases for a bad `publish` value and for an unknown key under a finish, and a 0.51.0 accepted case. Update `tests/behaviourCorpus/cases/encode/phax-config.json` and `tests/behaviourCorpus/subjects.ts`, and add the frozen entry in `tests/helpers/property/formatRegistry.ts`. The at-least-one rule of a finish reports at the finish, not at a key, as a partial's does: in `tests/unit/behaviourCorpus/coverage.test.ts`, give it the same exemption `refusedAtItsPath` gives a partial's at-least-one rule.
- Tests. In `tests/unit/loadConfig.test.ts`, cover `config.raw.finishes` as declared and absent, and table the pre-decode refusals for a finish holding `gate`, `protectedPaths`, `security` and `agentCommands`, and for an empty finish; each message names the finish and the key. In `tests/unit/schemas/stampedConfigLayers.test.ts`, a 0.51.0-stamped phax.json reads as the current value, and an older-stamped one carrying `finishes` is refused naming `phax schema upgrade`. Create `tests/integration/finishConfig.test.ts`: in its own temporary repository, a phax.local.json that declares `finishes` makes `phax run --plan <plan> --dry-run` exit 2 with a message naming phax.local.json, and a phax.json whose finish holds `security` makes the same call exit 2 naming the finish and the key. Never name the opened version in a test: use `CURRENT_STAMPS` or `currentSchemaUrl`. Do not edit this repository's phax.json.

### Planned files to create

- `src/schemas/history/phax-config/0.51.0.ts`
- `packages/schemas/snapshots/phax-config/next.schema.json`
- `tests/integration/finishConfig.test.ts`

### Planned files to edit

- `src/schemas/phaxConfigFormat.ts`
- `src/schemas/phaxConfig.ts`
- `src/schemas/persisted.ts`
- `src/schemas/release.ts`
- `src/app/loadConfig.ts`
- `src/app/upgradeConfigLayers.ts`
- `src/domain/config/mergeLayers.ts`
- `packages/schemas/src/formats/configLayers.ts`
- `packages/schemas/src/index.ts`
- `packages/schemas/src/generated/index.ts`
- `packages/schemas/shipped-json.json`
- `packages/schemas/history.lock.json`
- `README.md`
- `examples/hello-world/phax.json`
- `tests/behaviourCorpus/cases/formats/phax-config.json`
- `tests/behaviourCorpus/cases/encode/phax-config.json`
- `tests/behaviourCorpus/subjects.ts`
- `tests/helpers/property/formatRegistry.ts`
- `tests/type/schemasPackage.ts`
- `tests/unit/schemasPackage/exports.test.ts`
- `tests/unit/behaviourCorpus/coverage.test.ts`
- `tests/unit/schemas/stampedConfigLayers.test.ts`
- `tests/unit/loadConfig.test.ts`

### Optional files that may be edited

- `packages/schemas/json/phax-config.schema.json`
- `tests/behaviourCorpus/baseline/snapshot-digests.json`
- `tests/behaviourCorpus/baseline/package-exports.json`
- `tests/unit/schemasPackage/configLayerFormats.test.ts`
- `tests/unit/schemasPackage/frozenHistory.test.ts`
- `tests/unit/schemasPackage/documents.ts`
- `tests/unit/mergeLayers.test.ts`
- `tests/integration/schemaUpgradeLayers.test.ts`
- `tests/integration/stampedConfigLayers.test.ts`

### Boundary contracts

Producer: `PhaxConfigFileSchema` (with the exported type `Finish`; `FinishSchema` and `PublicationLevelSchema` stay private) and `readPhaxConfigFile`. Consumers: `loadConfig`, which exposes `config.raw.finishes` (a record from id to Finish, or undefined), and phase-03's resolution, which reads it. A phax.json at the current stamp, at 0.51.0 or at 0.48.0 reaches every consumer as the current value. An overlay never carries `finishes`.

### Test strategy

- a finish holding gate, protectedPaths, security or agentCommands, or holding no key, is refused naming the finish and the key — medium · table · the ConfigValidationError message per case · in-phase · profile-foreign-key
- a phax.local.json declaring finishes makes phax run --plan --dry-run exit 2 naming phax.local.json — medium · example · exit code 2 and the refusal text · in-phase · profile-in-overlay
- a finish holding security makes a phax command exit 2 naming the finish and the key — medium · example · exit code 2 and the refusal text · in-phase · profile-foreign-key
- the current phax-config shape accepts finishes and refuses a bad publish level or an unknown finish key — small · table · behaviour corpus accepted and refused cases against the next snapshot · in-phase
- a phax.json stamped 0.51.0 or 0.48.0 loads as the current value, and one of them carrying finishes is refused naming phax schema upgrade — small · example · the decoded value and the refusal text · in-phase
- generated phax.json documents read at their current shape, and 0.51.0 ones lift unchanged — small · property · the format registry's parse and lift, on a fixed seed · in-phase

### Implementation order

1. Freeze `src/schemas/history/phax-config/0.51.0.ts` with its lock line and package registration
2. Add the private `FinishSchema`, the exported `Finish` type and `finishes` to `PhaxConfigFileSchema`
3. Split the older-stamp range and the `finishes` refusal in `src/schemas/persisted.ts`, and the restamp in `src/app/upgradeConfigLayers.ts`
4. The overlay refusal and the pre-decode finish refusals in `src/app/loadConfig.ts`, and `finishes` through `mergeConfigLayers`
5. `pnpm exec tsx scripts/schemas-check.ts --write`, then the check without `--write`
6. The `$schema` lines of `README.md` and `examples/hello-world/phax.json`
7. Behaviour corpus, coverage exemption, format registry, unit and integration tests

### Excluded scope

- Resolving or applying a finish, and the `--finish` flag (phase-03).
- Exporting `PublicationLevelSchema`, `FinishSchema` or a `PublicationLevel` type.
- Any change to `phax-user-overlay`'s shape.
- Editing this repository's phax.json or `tests/unit/architecturalGuards.test.ts`.
- Docs pages (phase-08).

### Verification

`pnpm exec tsx scripts/schemas-check.ts` passes, and the behaviour-corpus coverage test passes against the new phax-config next snapshot. This repository's phax.json, stamped 0.48.0, loads unchanged. With `CLOSURE_SRC_PENDING` lifted by the operator, the closure guard passes with `src/schemas/history/phax-config/0.51.0.ts` as the only new `src/` module.

### Expected handoff content

Record the following: the frozen module's path and exports; the private `FinishSchema` and `PublicationLevelSchema`, the exported `Finish` type (and its re-export from `src/schemas/phaxConfig.ts`) and the `finishes` key (description, check), with where `config.raw.finishes` is carried; the exact refusal messages (unknown key, empty finish, overlay, older stamp); the new stamp ranges in `src/schemas/persisted.ts`; the `$schema` lines updated; the coverage exemption; and every lock, package, corpus and registry line added. Say whether any `src/` module other than the frozen one entered the schemas closure (expected: none). Explain any deviation from the planned file lists.

### Commit subject

`feat(config): accept finishes in phax.json and freeze its 0.51.0 shape`

### Commit body

phax.json accepts a finishes map from an id to complianceReview, codeReview and publish (none, push or pull-request), read from phax.json alone. A finish holding any other key or none, an overlay declaring finishes, and an older-stamped phax.json carrying it are refused with exit 2, each naming what is at fault. The 0.51.0 phax-config shape is frozen and still loads; phax schema upgrade restamps it.

---

## phase-02 — Acceptance tests of the finish in the dry run and the refusal {#phase-02-finish-dry-run-acceptance-tests}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief assigns claude-opus-5-5 at medium to this run's format, domain, use case and CLI phases.
**Acceptance phase:** passed by phase-03
**Acceptance test files:** `tests/integration/finishPreview.acceptance.test.ts`, `tests/fixtures/finish/finishRepo.ts`

Frozen acceptance tests state, through `phax do`, what a finish does: the dry run answers each applied setting with its source and the steps left out, for a hand-written table of projects and finishes, and prints a finish line; `phax do --finish tiny` is refused before anything exists. Nothing under `src/` changes.

### Detailed instructions

- This is an acceptance phase: every test added carries vitest's expected-failure marker (`it.fails` / `test.fails`), so `pnpm test` stays green. phase-03 removes the markers and writes the code. Touch nothing under `src/`: knip refuses a `src/` file or export no production module uses yet, so there is no stub. Read the preamble's cross-phase contract, `docs/acceptance-provider.md`, `tests/integration/doRun.acceptance.test.ts`, `tests/fixtures/do/doRunWorld.ts` (`makeDoRunWorld`, `setConfig`) and `tests/fixtures/do/doRepo.ts`.
- Create `tests/fixtures/finish/finishRepo.ts`, an acceptance test file frozen with the tests. It exports exactly one thing, `finishKeys(change?)`: the top-level phax.json keys of the finish tests, as a plain record that a test lays over a do world's phax.json with the existing `setConfig` of `tests/fixtures/do/doRunWorld.ts` (which rewrites and commits phax.json at the current stamp and keeps the world's other keys, records included). The default keys are `review` with the compliance and code reviews both enabled, `publish: { auto: true, pushBranch: true, createPullRequest: true }`, and `finishes` with `light` ({ complianceReview: false, publish: "none" }) and `push-only` ({ codeReview: false, publish: "push" }). `change` is an optional record holding any of `review`, `publish` and `finishes`, each replacing the default key whole, so that a later phase can turn a project step off, or change or remove a finish, without editing this frozen file. Nothing else is exported from it.
- Create `tests/integration/finishPreview.acceptance.test.ts`. Each test builds `makeDoRunWorld`, lays `finishKeys(change)` over it with `setConfig`, and calls through the world, each in its own temporary repository. Read every answer as plain JSON, with no typed access to fields the answer schema does not have yet, so `pnpm test:type` passes before phase-03.
- The dry-run table is written by hand, one test per row. Each row runs `phax do --task task.json [--finish <id>] --by operator --dry-run --json`, expects exit 0, and expects the whole `outcome.report.finish` value, spelled out in the row: (1) `light` over the default keys: id light; complianceReview false from finish; codeReview true from project; publish none from finish; leftOut [compliance-review, pull-request]. (2) `push-only`: complianceReview true from project; codeReview false from finish; publish push from finish; leftOut [code-review, pull-request]. (3) no `--finish`: id null, complianceReview true, codeReview true, publish pull-request, every source project, leftOut empty. (4) a finish restating the project's values (both reviews true, publish pull-request): the same values as (3), every source finish, leftOut empty. (5) a project with the code review off, and a finish setting both reviews to false: complianceReview false and codeReview false from finish, publish pull-request from project; leftOut [compliance-review] only. (6) a project with the code review off, and a finish setting codeReview true: codeReview true from finish; complianceReview true and publish pull-request from project; leftOut empty. (7) a project that pushes without a pull request (`publish: { auto: true, pushBranch: true, createPullRequest: false }`), and `light`: publish none from finish; leftOut [compliance-review, push]. (8) a project with `publish.auto` off, and `light`: publish none from finish; leftOut [compliance-review] only. The order in `leftOut` is compliance-review, code-review, then the publication.
- Then: the text of the `light` dry run (the same call without `--json`) holds a line `finish: light`, leading spaces and anything after the id allowed. And `phax do --task task.json --finish tiny --by operator` exits 2; its message names `tiny`, `light` and `push-only`; and afterwards no run folder exists under the state root, no `phax/` branch exists and no worktree was added.
- Each test must fail on its assertion, not on a missing module or export. Before phase-03, the runner answers exit 64 for the unknown `--finish` option, so every test calling with `--finish` fails on its exit-code assertion, and row (3) fails on the missing `finish` value. Run `pnpm test` and confirm each marked test fails for the reason it states.

### Planned files to create

- `tests/integration/finishPreview.acceptance.test.ts`
- `tests/fixtures/finish/finishRepo.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Boundary contracts

Consumer: the acceptance tests. Producer: the `phax do` command through the do world: its exit code, its dry-run answer, whose report carries `finish` as an `AppliedFinish`, its text, the state root, the git branches and the worktrees. The tests judge only those, never how the code computes them. `tests/fixtures/finish/finishRepo.ts` exports only `finishKeys(change?)` for this and later phases' tests.

### Test strategy

- phax do --finish light --dry-run answers compliance off and publish none from the finish, code review on from the project, leaving out compliance-review and pull-request — medium · example · the whole report.finish value spelled out in the row · acceptance · profile-skips-and-keeps
- phax do --finish push-only --dry-run answers code review off and publish push from the finish, leaving out code-review and pull-request — medium · example · the whole report.finish value spelled out in the row · acceptance · push-only
- phax do --dry-run without --finish answers id null, every source project and nothing left out — medium · example · the whole report.finish value spelled out in the row · acceptance · no-profile-is-base
- a finish restating the project's values answers the values of the call without a finish, every source finish and nothing left out — medium · metamorphic · row (3)'s values, compared value by value · acceptance
- a review the project turns off is never left out, whether the finish turns it off or on — medium · table · rows (5) and (6) of the hand-written table · acceptance · project-off-unchanged
- under light, a project that pushes without a pull request leaves out the push, and one with publish.auto off leaves out no publication — medium · table · rows (7) and (8) of the hand-written table · acceptance · push-only
- the text of phax do --finish light --dry-run shows a finish: light line — medium · smoke · the dry-run text · acceptance · profile-accepted
- phax do --finish tiny exits 2 naming tiny and the defined finishes, and creates no run folder, branch or worktree — medium · smoke · exit code, message, state root, git branches and worktrees · acceptance · undefined-profile

### Implementation order

1. `tests/fixtures/finish/finishRepo.ts` with `finishKeys(change?)`
2. The dry-run table in `tests/integration/finishPreview.acceptance.test.ts`, one test per row
3. The text test and the refusal test
4. Run the tests and confirm each fails on its assertion

### Excluded scope

- Any file under `src/`, stub included.
- Any test of the pure resolution (phase-03 writes it in-phase).
- Implementing the resolution, the flag, the refusal or the dry run (phase-03).
- Any test of the run's record, the final report, the next steps, the pull request or resume.
- Any edit to an existing test fixture.

### Verification

Every new test carries the expected-failure marker, and `pnpm test` is green. Run without the marker, each test calling with `--finish` fails on its exit-code assertion (64), and row (3) fails on the missing `finish` value, never on an import or a type. `pnpm test:type` passes, and knip reports nothing new.

### Expected handoff content

Record the following: `finishKeys`'s exact signature, default keys and `change` semantics; each row of the dry-run table with its expected `finish` value; the text and refusal assertions; and, for each test, the failure observed without its marker. Explain any deviation from the planned file lists.

### Commit subject

`test(finish): acceptance tests of the finish in the dry run and the refusal`

### Commit body

Frozen acceptance tests state, through phax do --dry-run, how a finish resolves over the project settings into each applied value, its source and the steps it leaves out, for a hand-written table of projects and finishes, that the text shows the finish, and that an undefined finish is refused with exit 2 before anything exists. tests/fixtures/finish/finishRepo.ts gives the finish tests their phax.json keys through finishKeys.

---

## phase-03 — --finish on run and do: resolved, refused, previewed and applied {#phase-03-finish-flag-applied}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief assigns claude-opus-5-5 at medium to this run's phases; this one is raised to high because it crosses the CLI, use-case and domain layers and the end of executePlan at once.

`phax run --finish <id>` and `phax do --finish <id>` resolve the finish over the project settings. An undefined finish is refused with exit 2 before any run folder, branch or worktree. The dry runs show the finish and each applied setting with its source. At the end of the run, the reviews and the publication follow the applied settings while the gate and security stay where they were.

### Detailed instructions

- This phase passes phase-02's acceptance tests. Remove the expected-failure markers from `tests/integration/finishPreview.acceptance.test.ts`; that is the only change allowed to it. Never edit `tests/fixtures/finish/finishRepo.ts`: tests that need a project with a step off use `finishKeys(change)`. Read the preamble's contract (the knip rule in particular) and arbitrations, and `.claude/skills/boundaries/SKILL.md` and `.claude/skills/cli-view-layer/SKILL.md`.
- Write `tests/unit/finish/resolveFinish.test.ts` before the function, as in-phase tests with hand-written tables and no generator derived from a schema. It states these rules: (a) Every combination of project compliance on/off, project code review on/off and finish compliance unset/false/true answers the compliance value and its source. The value comes from the finish where it sets it, else from the project; the source is `finish` exactly when the finish sets the key, even to the project's own value. The same holds for the code review. (b) Without a finish, the publish value is the project's level: auto off → none; auto with pushBranch and createPullRequest both off → none; pushBranch on and createPullRequest off → push; auto with createPullRequest on → pull-request. (c) The publish value and source follow the same rule as the reviews, the project's value being its level. (d) `leftOut` holds `compliance-review` exactly when the project turns it on and the applied value is off, and `code-review` the same way. It holds `pull-request` when the project's level is pull-request and the applied level is push or none, and `push` when the project's level is push and the applied level is none, in the order compliance-review, code-review, then the publication. (e) With `finish: null`, `id` is null, every source is `project` and `leftOut` is empty. (f) A metamorphic case: a finish that sets each key to the project's own value answers the same values as no finish, with every source `finish` and nothing left out. (g) A step the project turns off is never in `leftOut`, whatever the finish says: a hand-written table over every finish shape. (h) `publishConfigUnder` with a publish source of `project` answers the project's config unchanged. A finish level of none answers auto false; push answers auto true, pushBranch true and createPullRequest false; pull-request answers all three true. remote, provider, baseBranch and title always stay the project's. The test reaches types the module does not export through `Parameters<typeof resolveFinish>` and `ReturnType<typeof resolveFinish>`.
- Create `src/domain/finish/resolveFinish.ts`, pure with no I/O, with the names and shapes of the preamble's contract, and implement it to those tables. Its input is `{ project: { complianceReview: boolean; codeReview: boolean; publish: { auto: boolean; pushBranch: boolean; createPullRequest: boolean } }; finish: { id: string; overrides: FinishOverrides } | null }`, `FinishOverrides` being phax-config's `Finish` type. It exports the functions `resolveFinish` and `publishConfigUnder` (applied, project `ResolvedPublishConfig` → `ResolvedPublishConfig`) and the type `AppliedFinish`. `projectPublicationLevel` stays private. Export another of the contract's types only if another `src/` module imports it at the end of this phase; knip refuses any other export.
- Add `FinishUndefinedError` to `src/domain/errors.ts` ({ id, defined, message }, beside `GateProfileUndefinedError`). Its message is `finish "<id>" is not defined in phax.json (defined: <ids, comma-separated>)`, or `(no finish is defined)` when there is none, followed by an indented line saying no worktree was created. Map it to exit 2 wherever `GateProfileUndefinedError` is mapped (`src/cli/definitions/run.ts`, `src/cli/definitions/do.ts`, `src/cli/commands/runLayers.ts` or `src/cli/definitions/runOutcome.ts`, whichever maps it today).
- Add the use-case function that resolves a call's finish, in `src/app/runPreflight.ts` beside the gate-profile resolution. It reads `config.raw.finishes`, refuses an id they do not define with `FinishUndefinedError`, and answers `resolveFinish({ project, finish })`. `project` is built from `config.complianceReview.enabled`, `config.codeReview.enabled` and `config.publish`. `phax run` calls it before its preflight, and `phax do` in `src/app/prepareDoTask.ts`; both call it before any run folder, branch or worktree is created, and the dry runs call it too. Without `--finish`, both answer the resolution with `finish: null`.
- Add `--finish <id>` to `phax run` (`src/cli/definitions/run.ts`) and `phax do` (`src/cli/definitions/do.ts`). Its help, following `.claude/skills/write-docs/SKILL.md`, says that the flag names a finish of phax.json, which turns the reviews or the publication on or off for this call over the project's settings, and that without it the call follows the project's settings. `phax resume` takes no `--finish`. Regenerate with `pnpm gen:usage-spec` and `pnpm docs:cli`.
- Converge run and do on the applied settings through the `ClearedPlan`. In `src/app/runPreflight.ts`, `ClearedPlanFields` and `RunPreflightInput` gain a required `finish: AppliedFinish` beside `gateProfileId`, and `runPreflights` carries it through unchanged (as does whichever input feeds it, such as `FreshRunPreflightInput`). `src/cli/definitions/run.ts` and `src/app/doRun.ts` (through `PreparedTask`) put the resolved one in the preflight input. Until phase-07, resume puts `resolveFinish` of the resumed configuration with `finish: null` in its preflight input (`src/cli/definitions/resume.ts`, or `src/app/resumePreflight.ts` where it builds the input). `tests/helpers/clearPlan.ts` gains an optional `finish` input defaulting to `resolveFinish` of the given configuration without a finish, so the tests that call `executePlan` directly change no further. In `src/app/executePlan.ts`, replace `config.complianceReview?.enabled` with `opts.cleared.finish.complianceReview.value`, `config.codeReview.enabled` with `opts.cleared.finish.codeReview.value`, and the `config.publish?.auto` check and the publish config handed to `publishRun` with `publishConfigUnder(opts.cleared.finish, config.publish)`. Review models and efforts, remotes, titles, the gate, the protected paths, the security mode and the agent commands stay read exactly as today. When the finish turns on a step the project has no settings for, the existing defaults apply and a failure stays non-fatal, as today.
- Converge the review instructions too. Today `readReviewInstructionsForRun(config, out)` in `src/cli/commands/bundledInstructions.ts` answers `undefined` when `config.codeReview.enabled` is false, and `executePlan` then skips the code review without any message, because the `reviewInstructions` key is present. Make the function take the applied code review value in place of the configuration: off, it reads nothing, prints nothing and answers `undefined`; on, it reads the bundled instructions, and still warns when they cannot be read. Update its doc comment. The finish must be resolved before the instructions are read. `src/cli/definitions/run.ts` passes the value of the finish it resolved. `src/cli/definitions/do.ts` reads the instructions between `prepareDoTask` and `doRun`, so `PreparedTask` carries the resolved `AppliedFinish`: `do.ts` passes its code review value to `readReviewInstructionsForRun`, and `src/app/doRun.ts` puts the same `AppliedFinish` in the cleared plan. `src/cli/definitions/resume.ts` passes its placeholder's value.
- Dry runs. In `src/app/dryRun.ts`, `DryRunReport` gains `finish: AppliedFinish`, and `formatDryRunReport` prints it after the security line: `  Finish:       <id or none>`, then one line holding `compliance review: <on|off> (<source>) · code review: <on|off> (<source>)`, then `publish: <level> (<source>)`. A `finish` source reads `finish <id>`. A project source names its key: `phax.json review.compliance.enabled`, `phax.json review.code.enabled` or `phax.json publish`. In `src/cli/definitions/runOutcome.ts`, add `finish` to `DryRunReportSchema` and `DoDryRunReportSchema` as a schema of the `AppliedFinish` shape (phase-04 replaces it with the run-status one). Make `doDryRunLines` print, after the gate line, `finish: <id or none>`, then the same two indented lines. The do dry run's report is built in `src/app/prepareDoTask.ts`.
- Next-steps oracle: add `FinishUndefinedError` for run and do to `tests/fixtures/nextSteps/refusals.json` and `tests/fixtures/nextSteps/refusalCases.ts`, modelled on the `GateProfileUndefinedError` entries, in this phase.
- Tests (in-phase). In `tests/unit/dryRun.test.ts`, the finish lines with and without a finish. In `tests/integration/finishRun.test.ts` (create), each over a do world with `finishKeys(change)` laid by `setConfig`: (1) for one plan, the dry-run answers with and without `--finish light` have identical gate profile, gate steps, protected paths, security mode and agent commands; (2) `phax run --plan <plan> --finish tiny` exits 2 and creates no run folder; (3) a `phax do` run under `light`, with a bare repository as the remote (as `tests/integration/publishRun.test.ts` sets one up), reaches review with the code review run and the compliance review not run, as the fake backend's sessions show. Nothing was pushed to the bare remote, and the run folder holds the file reconciliation, the handoff and the phase record as a run without a finish does; (4) over a project with the code review off (`finishKeys({ review: … })`) and a finish that sets `codeReview: true` (`finishKeys({ finishes: … })`), a `phax do` run under that finish reaches review and its code review session did run, as the fake backend's sessions show; (5) the contrary case, a project with the code review on and a finish that sets `codeReview: false`: a `phax do` run under it starts no code review session and prints no `code review not run` warning, and `readReviewInstructionsForRun` called with the value off, over a file system that records its reads, reads nothing. Give each test its own temporary repository and isolated phax home; call no real provider or GitHub.

### Planned files to create

- `src/domain/finish/resolveFinish.ts`
- `tests/unit/finish/resolveFinish.test.ts`
- `tests/integration/finishRun.test.ts`

### Planned files to edit

- `tests/integration/finishPreview.acceptance.test.ts`
- `src/domain/errors.ts`
- `src/app/runPreflight.ts`
- `src/app/prepareDoTask.ts`
- `src/app/doRun.ts`
- `src/app/executePlan.ts`
- `src/app/dryRun.ts`
- `src/cli/commands/bundledInstructions.ts`
- `src/cli/definitions/run.ts`
- `src/cli/definitions/do.ts`
- `src/cli/definitions/resume.ts`
- `src/cli/definitions/runOutcome.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`
- `tests/helpers/clearPlan.ts`
- `tests/fixtures/nextSteps/refusals.json`
- `tests/fixtures/nextSteps/refusalCases.ts`
- `tests/unit/dryRun.test.ts`

### Optional files that may be edited

- `src/cli/commands/runLayers.ts`
- `src/app/resumeCheck.ts`
- `src/app/resumePreflight.ts`
- `docs/cli/inventory.md`
- `tests/fixtures/do/doRunWorld.ts`
- `tests/fixtures/run/runCommandsRepo.ts`
- `tests/integration/doRun.test.ts`
- `tests/integration/doPreflight.test.ts`
- `tests/integration/doCommandSurface.test.ts`
- `tests/unit/nextSteps/refusalsFile.test.ts`
- `tests/unit/runPreflight.test.ts`
- `tests/unit/freshRunPreflight.test.ts`
- `tests/unit/resumePreflight.test.ts`
- `tests/unit/cli/run.test.ts`
- `tests/integration/docsCliDrift.test.ts`

### Boundary contracts

cli → app: run.ts and do.ts pass the call's `--finish` id to the resolution (runPreflight, prepareDoTask), which answers an `AppliedFinish` or fails with `FinishUndefinedError` (exit 2) before anything is created. app → domain: the resolution calls `resolveFinish` with the project's three settings and the finish's overrides. app: `RunPreflightInput.finish` enters `runPreflights` and leaves it unchanged in the `ClearedPlan`; `executePlan` consumes `opts.cleared.finish` for the reviews and the publication only, through `publishConfigUnder`. cli: `readReviewInstructionsForRun` consumes the same `AppliedFinish`'s code review value, so `executePlan` receives the review instructions exactly when it is to run the code review. The dry-run reports carry `finish` as the `AppliedFinish`. `src/domain/finish/resolveFinish.ts` exports only what another `src/` module imports.

### Test strategy

- each review's applied value and source follow the finish where it sets the key and the project otherwise, for every combination — small · table · a hand-written table in the test file · in-phase · profile-skips-and-keeps
- without a finish every source is project, the id is null, nothing is left out and the publish value is the project's level — small · table · a hand-written table of publish switches and expected AppliedFinish · in-phase · no-profile-is-base
- the publication left out and the publish config under each level follow the stated rules — small · table · a hand-written table of levels and publish configs · in-phase · push-only
- a step the project turns off is never left out by any finish — small · table · a hand-written table over every finish shape · in-phase · project-off-unchanged
- a finish restating the project's values changes no value and leaves nothing out — small · metamorphic · the answer without a finish, compared value by value · in-phase
- the dry-run answers with and without --finish light show the same gate, protected paths, security mode and agent commands — medium · metamorphic · the two dry-run answers compared field by field · in-phase · protection-unchanged
- phax run --plan --finish tiny exits 2 and creates no run folder — medium · example · exit code and the state root · in-phase · undefined-profile
- a do run under light runs the code review, skips the compliance review, pushes nothing, and writes the reconciliation, handoff and record as without a finish — medium · example · the fake backend's sessions, the bare remote's refs and the run folder's files · in-phase · profile-skips-and-keeps
- a do run under a finish that turns the code review on, over a project that has it off, runs the code review — medium · example · the fake backend's sessions · in-phase
- a finish that turns the code review off, over a project that has it on, reads no review instructions, starts no code review session and prints no warning — medium · example · the recorded file reads, the fake backend's sessions and stderr · in-phase
- the run dry run prints the finish line and each setting with its source, with and without a finish — small · example · the expected formatDryRunReport lines · in-phase · profile-accepted
- the undefined-finish refusal of run and do has its entry in the next-steps refusals oracle — small · table · tests/fixtures/nextSteps/refusals.json · in-phase

### Implementation order

1. `tests/unit/finish/resolveFinish.test.ts`, written before the function
2. `src/domain/finish/resolveFinish.ts` with `resolveFinish`, the private `projectPublicationLevel` and `publishConfigUnder`, until those tests pass
3. `FinishUndefinedError` and its exit-2 mapping
4. The resolution for run and do
5. `--finish` on run and do; regenerate the usage spec and the CLI reference
6. `finish` in `RunPreflightInput` and the `ClearedPlan`, its use in `executePlan`, and the `finish` input of `tests/helpers/clearPlan.ts`
7. `readReviewInstructionsForRun` on the applied code review value, and its three callers
8. The dry-run lines and answers, then pass the acceptance tests
9. Refusals oracle entries and the in-phase integration tests

### Excluded scope

- Recording the finish in run-status.json or the phase record, and `phax records explain` (phase-04).
- The first lines, the final report, the review answer, the next steps and the pull request description (phase-05).
- Resume reading the recorded finish, and the reload refusal (phase-07).
- Exporting from `src/domain/finish/resolveFinish.ts` anything no other `src/` module imports.
- Editing `tests/fixtures/finish/finishRepo.ts`.
- A finish key in the do-task document or the plan, or per-step flags (the spec's decisions).

### Verification

phase-02's acceptance tests pass with their markers removed and their content otherwise unchanged. `pnpm gen:usage-spec` and `pnpm docs:cli` leave no diff after the commit. knip reports no new unused export. A run without `--finish` prints the same dry run as before, except for the new finish lines.

### Expected handoff content

Record the following: the resolution's final signatures and the exact exports of `src/domain/finish/resolveFinish.ts`; where the finish is resolved for run and for do, and the exact refusal message; the `finish` field of `RunPreflightInput` and the `ClearedPlan`, the `clearPlan` helper's new input, and each line of `executePlan` that `opts.cleared.finish` replaced; the new signature of `readReviewInstructionsForRun` and the value each of run, do and resume passes to it; what resume passes until phase-07; the dry-run line formats; and the refusals oracle entries. Give each acceptance test's result once its marker is removed. Explain any deviation from the planned file lists.

### Commit subject

`feat(finish): resolve --finish on run and do, refuse an undefined one, apply it after the gate`

### Commit body

phax run and phax do take --finish <id>. The call's finish resolves over the project settings into the applied compliance review, code review and publication level, each with its source, and travels in the cleared plan beside the gate profile. An undefined finish is refused with exit 2 before any run folder, branch or worktree exists. The dry runs show the finish and each applied setting. At the end of the run the reviews and the publication follow the applied settings, while the gate, the protected paths, the security mode and the agent commands keep their sources. The bundled review instructions are read on the applied code review value, so a finish can turn the code review on over a project that has it off.

---

## phase-04 — The run records its finish; records explain prints it {#phase-04-finish-record}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief assigns claude-opus-5-5 at medium to this run's format, domain, use case and CLI phases.

When a run starts, run-status.json records its finish: the id or null, each applied setting with its source, and the steps left out. Each phase record names the finish, and `phax records explain` prints it beside the gate profile. run-status and the phase record manifest take new stamps, with their previous shapes frozen.

### Detailed instructions

- Read the preamble's contract (the knip rule in particular) and its arbitrations on the record and on guard lifts. Read `src/schemas/status.ts`, `src/schemas/runRecord.ts` (`withUnrecordedGateProfile`), the run-status and phase-record-manifest parts of `src/schemas/persisted.ts` (`readRunStatusFile`, `legacyRunStatusStampOf`, `runStatusView`, `readPhaseRecordManifestAs`), `src/app/runFolder.ts` (`RunRecording`, `createRunFolder`), `packages/schemas/src/formats/runDirectory.ts`, `packages/schemas/src/formats/recordManifests.ts`, `docs/property-tests.md` (Registering a format), and how a frozen shape was added for run-status 0.33.0 and for phase-record-manifest 0.34.0.
- Freeze before changing. Create `src/schemas/history/run-status/0.47.0.ts` from today's run-status shape and `src/schemas/history/phase-record-manifest/0.43.0.ts` from today's phase-record-manifest shape. Inline every sub-schema, add the never-edit header, import only `effect`, and export `decodeRunStatusV0_47_0` / `RunStatusV0_47_0` and `decodePhaseRecordManifestV0_43_0` / `PhaseRecordManifestV0_43_0`. Add their lock lines and package registrations.
- run-status. In `src/schemas/status.ts`, add `AppliedFinishSchema`, a closed struct holding `id: NullOr(NonEmptyString)`, `complianceReview` and `codeReview` as { value: Boolean, source: Literals(["project", "finish"]) }, `publish` as { value: Literals(["none", "push", "pull-request"]), source }, and `leftOut: Array(Literals(["compliance-review", "code-review", "push", "pull-request"]))`. Add it to `runStatusFields` as the required `finish`. In `src/domain/finish/resolveFinish.ts`, make `AppliedFinish` and its parts the schema's types (`Schema.Schema.Type<typeof AppliedFinishSchema>`), keeping every exported name and shape so the modules importing them compile unchanged.
- `src/cli/definitions/runOutcome.ts` drops the schema of the `AppliedFinish` shape that phase-03 gave its dry-run reports, and uses `AppliedFinishSchema` from `src/schemas/status.ts` in its place.
- In `src/schemas/persisted.ts`, a run-status stamped from 0.47.0 up to (not including) the current stamp is legacy `0.47.0`, read by the frozen decoder and never written, as the 0.33.0 stamp is today. `runStatusView` handles it, so `phax ls` and the other read-only commands still show such runs.
- Write the record at run start. `RunRecording` in `src/app/runFolder.ts`, which run and do already fill with the security mode and the provider priority, gains a required `finish: AppliedFinish`, and `createRunFolder` writes it into the initial run-status. `src/cli/definitions/run.ts` and `src/app/doRun.ts` fill it with the finish they resolved in phase-03. Every later rewrite of run-status keeps `finish` as it was. `src/app/resolveRunInfo.ts` and `src/domain/runReviewInfo.ts` expose `finish` to the readers of a run in review. Read the field only through these: no other module decodes it.
- Phase record manifest. In `src/schemas/runRecord.ts`, add `finish: NullOr(Struct({ id: NullOr(NonEmptyString) }))` right after `gateProfile`, where null means not recorded. Every frozen manifest lifts to `finish: null`, beside `withUnrecordedGateProfile`. `src/app/writeRecord.ts` takes `finish: { id }` from `executePlan`, which passes `{ id: opts.cleared.finish.id }`; `src/domain/records/assemble.ts` carries it.
- `phax records explain` (`src/cli/definitions/recordsExplain.ts`): the facts gain `finish` (`{ id } | null`), and the text prints a `finish   <id | none | (not recorded)>` line right after the `profile` line.
- Run `pnpm exec tsx scripts/schemas-check.ts --write`, then run it without `--write` and make it pass. Update the behaviour corpus for both formats (formats and encode cases: a current case with a finish, a refused case for an unknown leftOut value, a 0.47.0 run-status case and a 0.43.0 manifest case) and the frozen entries in `tests/helpers/property/formatRegistry.ts`. In `tests/helpers/runStatusFixture.ts`, change only `RECORDED_RUN` and `RunStatusFields`, giving them a finish whose id is null and every source `project`; the callers of `createRunFolder` take it from there and need no edit.
- Tests (in-phase). A `phax do` run without `--finish`, over a do world with `finishKeys()` laid by `setConfig` (imported from `tests/fixtures/finish/finishRepo.ts`, never edited), records `finish.id` null and every source `project`. A run under `light` records `finish` sources and leftOut `["compliance-review", "pull-request"]`. A 0.47.0-stamped run-status reads as legacy. A frozen manifest lifts with `finish: null`. `phax records explain` prints the finish line and carries `finish` in its JSON answer. Put the run tests in `tests/integration/finishRun.test.ts` and the explain test in `tests/integration/recordsExplain.test.ts`. Never name the opened version in a test.

### Planned files to create

- `src/schemas/history/run-status/0.47.0.ts`
- `src/schemas/history/phase-record-manifest/0.43.0.ts`
- `packages/schemas/snapshots/run-status/next.schema.json`
- `packages/schemas/snapshots/phase-record-manifest/next.schema.json`

### Planned files to edit

- `src/schemas/status.ts`
- `src/schemas/runRecord.ts`
- `src/schemas/persisted.ts`
- `src/schemas/release.ts`
- `src/domain/finish/resolveFinish.ts`
- `src/app/runFolder.ts`
- `src/app/executePlan.ts`
- `src/app/writeRecord.ts`
- `src/app/resolveRunInfo.ts`
- `src/domain/runReviewInfo.ts`
- `src/domain/records/assemble.ts`
- `src/cli/definitions/recordsExplain.ts`
- `src/cli/definitions/runOutcome.ts`
- `src/cli/definitions/run.ts`
- `src/app/doRun.ts`
- `packages/schemas/src/formats/runDirectory.ts`
- `packages/schemas/src/formats/recordManifests.ts`
- `packages/schemas/src/index.ts`
- `packages/schemas/src/generated/index.ts`
- `packages/schemas/shipped-json.json`
- `packages/schemas/history.lock.json`
- `tests/behaviourCorpus/cases/formats/run-status.json`
- `tests/behaviourCorpus/cases/encode/run-status.json`
- `tests/behaviourCorpus/cases/formats/phase-record-manifest.json`
- `tests/behaviourCorpus/cases/encode/phase-record-manifest.json`
- `tests/helpers/property/formatRegistry.ts`
- `tests/helpers/runStatusFixture.ts`
- `tests/integration/finishRun.test.ts`
- `tests/integration/recordsExplain.test.ts`

### Optional files that may be edited

- `src/domain/reducer.ts`
- `src/domain/resumeRecorded.ts`
- `src/app/runStatusStore.ts`
- `src/cli/definitions/resume.ts`
- `src/cli/definitions/ls.ts`
- `packages/schemas/json/run-status.schema.json`
- `packages/schemas/json/phase-record-manifest.schema.json`
- `tests/behaviourCorpus/subjects.ts`
- `tests/behaviourCorpus/baseline/snapshot-digests.json`
- `tests/behaviourCorpus/baseline/package-exports.json`
- `tests/type/schemasPackage.ts`
- `tests/unit/schemasPackage/frozenHistory.test.ts`
- `tests/unit/schemasPackage/exports.test.ts`
- `tests/unit/schemasPackage/documents.ts`
- `tests/fixtures/do/doRunWorld.ts`
- `tests/fixtures/run/runCommandsRepo.ts`
- `tests/integration/resumePreflightRechecks.test.ts`
- `tests/integration/resumePreviewRecorded.test.ts`
- `tests/integration/legacyRunResumeRefused.test.ts`
- `tests/unit/property/persistedFormats.property.test.ts`
- `tests/unit/reducer.test.ts`
- `tests/unit/resumeArgv.test.ts`
- `tests/unit/resumeRecorded.test.ts`
- `tests/unit/schemas.test.ts`

### Boundary contracts

Producer: run-status.json's `finish` (`AppliedFinishSchema` in `src/schemas/status.ts`), written once at run start by `createRunFolder` from `RunRecording.finish`, which run and do fill with the `AppliedFinish` they resolved. Consumers: `resolveRunInfo` / `RunReviewInfo.finish` (phase-05's final report and `phax publish-pr`), resume (phase-07), and the dry-run answer schemas in `runOutcome.ts`. Producer: the phase record manifest's `finish` ({ id } | null). Consumer: `phax records explain`. `src/domain/finish/resolveFinish.ts` keeps its exported names and shapes, so the modules importing them compile unchanged.

### Test strategy

- a do run without --finish records a null finish id and every source project — medium · example · run-status.json's finish as read back · in-phase · no-profile-is-base
- a run under light records the finish's sources and the steps it leaves out — medium · example · run-status.json's finish as read back · in-phase
- a run-status stamped 0.47.0 reads as legacy, and a frozen phase manifest lifts with finish null — small · table · the bridge's read result per stamp · in-phase
- records explain prints and answers the finish beside the gate profile — medium · example · the explain text line and JSON field · in-phase
- generated run-status and phase manifests round-trip at the current shape, and frozen ones read — small · property · the format registry's parse and encode, on a fixed seed · in-phase

### Implementation order

1. Freeze run-status 0.47.0 and phase-record-manifest 0.43.0 with their lock lines and package registrations
2. `AppliedFinishSchema` and `finish` in run-status; `AppliedFinish` typed from it; `runOutcome.ts` on `AppliedFinishSchema`
3. The legacy 0.47.0 read and `runStatusView`
4. `RunRecording.finish` and its write at run start; expose it through `resolveRunInfo`
5. `finish` in the phase record manifest, `writeRecord` and `records explain`
6. `pnpm exec tsx scripts/schemas-check.ts --write`, then the check
7. Corpus, registry, `RECORDED_RUN` and `RunStatusFields`, and tests

### Excluded scope

- Printing what the finish left out at start, in the final report, the next steps or the pull request (phase-05).
- Resume reading the record (phase-07).
- Any change to do-request.json, config-snapshot.json or the registry.
- Editing each caller of `createRunFolder` in the tests.
- Editing `tests/unit/architecturalGuards.test.ts`, an acceptance test file or `tests/fixtures/finish/finishRepo.ts`.

### Verification

`pnpm exec tsx scripts/schemas-check.ts` passes, and the behaviour-corpus coverage test passes against both next snapshots. With the operator's `CLOSURE_SRC_PENDING` lift, the closure guard passes, and the only new `src/` modules are the two frozen ones. phase-02's acceptance tests still pass unchanged, and knip reports no new unused export.

### Expected handoff content

Record the following: both frozen modules' paths and exports; `AppliedFinishSchema` field by field; `RunRecording.finish`, where the record is written at start and how `RunReviewInfo` exposes it; the schema `runOutcome.ts` now uses; the manifest's `finish` and its lift; the records explain line and JSON field; and every lock, package, corpus and registry line. Say whether any other `src/` module entered the closure (expected: none). Explain any deviation from the planned file lists.

### Commit subject

`feat(records): record the run's finish in run-status and each phase record`

### Commit body

A run records its finish at start in run-status.json: the id or null, the compliance review, the code review and the publication level each with its source (project or finish), and the steps the finish left out. Each phase record names the finish, and phax records explain prints it beside the gate profile. run-status freezes its 0.47.0 shape (read as legacy) and the phase record manifest its 0.43.0 shape (lifted with the finish not recorded).

---

## phase-05 — Name what the finish left out: start, final report, next steps, pull request {#phase-05-finish-left-out-surfaces}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief assigns claude-opus-5-5 at medium to this run's format, domain, use case and CLI phases.

A run under a finish names the finish and each step it left out in its first lines and in its final report. It offers the command for each left-out review among its next steps, and it states a left-out review in the pull request description. A run without a finish, and a step the project itself turns off, print, suggest and write exactly what they do today.

### Detailed instructions

- Read the preamble's contract (the knip rule in particular) and the next-steps arbitration, `src/domain/whatsNext.ts` (`RunStates`, `reviewStatesOf`, `noPullRequestSteps`), `src/domain/nextSteps/findingSteps.ts` (`reviewWords`), `src/cli/definitions/runOutcome.ts` (`reviewStates`, `inReview`, `reviewOutcome`, the `review_open` render), `src/cli/definitions/resume.ts` (the already-in-review states), `src/app/finalReport.ts`, `src/domain/publish/prBody.ts` and `src/app/publishRun.ts`. Every surface reads the `AppliedFinish`: `opts.cleared.finish` inside `executePlan`, or `RunReviewInfo.finish` from the record. None compares the configuration with the finish. Export a type of `src/domain/finish/resolveFinish.ts` (such as `LeftOutStep`) only when a `src/` module now imports it.
- First lines. Right where `executePlan` starts a fresh run (beside `recordGateProfileInRunStatus`), and only when `opts.cleared.finish.id` is not null, print one stderr line: `[phax] finish: <id>`. When something is left out, append ` — ` and the phrases joined with `, `: `skipping the compliance review`, `skipping the code review`, then `publishing nothing` (applied level none) or `pushing without a pull request` (applied level push). A run without a finish prints nothing new.
- Final report. In `src/app/finalReport.ts`, under a finish only, add `- **Finish**: <id>` and, when anything is left out, `- **Left out by the finish**: <labels joined by " · ">`. The labels are `compliance review`, `code review`, `push` and `pull request`. A run without a finish writes today's report.
- Review answer and text. The `review_open` outcome in `src/cli/definitions/runOutcome.ts` gains a required `finish` field holding the `AppliedFinish`, always present. Its text, under a finish only, gives the in-review line as `In review: <run> (finish <id>)`, followed by `  left out by the finish: <labels>` when anything is left out. Without a finish the text is today's.
- Next steps. Add the state `review_open/left-out` to `RunStates` in `src/domain/whatsNext.ts`, with input `{ run, reviews }`, where `reviews` holds the left-out reviews (`compliance-review` and/or `code-review`, never a publication). Its builder answers one step per review, built from `reviewWords(review, run)` with a `why` saying the finish left this review out, approval `none`. `reviewStatesOf` adds it beside the other state when the scenario's `leftOutReviews` is non-empty, so a run with no pull request still gets `phax publish-pr <run>` from `review_open/no-pull-request`. Carry the left-out reviews from the outcome into the scenario (`inReview`). Declare the state in run's, do's and resume's `answers` (`reviewStates` in `runOutcome.ts`, and `already-in-review/left-out` in `resume.ts`). Then add its entries to `tests/fixtures/nextSteps/coverage.json` and its cases to `tests/fixtures/nextSteps/coverageCases.ts`, in this phase.
- Pull request description. `src/domain/publish/prBody.ts` takes the run's finish (id and left-out reviews) and, for each left-out review whose result the body does not already show, adds the quoted note `> Not reviewed: <code review | compliance review> (finish \`<id>\` turned it off). Run \`<the review's command>\` to review it.`. Build the command from `reviewWords`. `src/app/publishRun.ts` passes `info.finish` from `RunReviewInfo`, so `phax publish-pr` run by hand after the run writes the same note. A run without a finish, or one whose finish left out no review, gets today's body.
- Tests (in-phase). Unit tests: the `review_open/left-out` builder in `tests/unit/whatsNext.test.ts`, the note in `tests/unit/publish/prBody.test.ts`, and the finish lines in `tests/integration/finalReport.test.ts`. In `tests/integration/finishRun.test.ts`, each over a world with `finishKeys(change)` (imported from `tests/fixtures/finish/finishRepo.ts`, never edited) laid by `setConfig`, a bare remote and the fake GitHub. The `phax run --plan …` test needs a world that holds `phax run`: extend `tests/fixtures/do/doRunWorld.ts` or `tests/fixtures/run/runCommandsRepo.ts` if neither gives one with `setConfig`.
- (1) A `phax do` run without `--finish` runs both reviews, pushes the branch and opens a pull request.
- (2) A run under `light` prints the finish line naming the skipped compliance review and `publishing nothing`. Its final report names the finish, `compliance review` and `pull request`. Its answer's `next` and its text both include `phax review-compliance <run>` and `phax publish-pr <run>`.
- (3) A `phax run --plan <plan> --finish push-only` run leaves the final branch on the bare remote and no pull request in the fake GitHub. publication.json shows the pull request not attempted, and `next` includes `phax publish-pr <run>`.
- (4) A finish that sets `codeReview: false` and keeps the publication at pull-request (`finishKeys({ finishes: … })`) opens a pull request whose body names the code review as not run and names the finish.
- (5) Over a project with the code review off and pull requests on (`finishKeys({ review: … })`), a run without `--finish` prints no finish line, offers no `review-code` step, and its pull request body holds no `Not reviewed` note.

### Planned files to create

- (none)

### Planned files to edit

- `src/app/executePlan.ts`
- `src/app/finalReport.ts`
- `src/app/publishRun.ts`
- `src/domain/publish/prBody.ts`
- `src/domain/whatsNext.ts`
- `src/cli/definitions/runOutcome.ts`
- `src/cli/definitions/run.ts`
- `src/cli/definitions/do.ts`
- `src/cli/definitions/resume.ts`
- `tests/fixtures/nextSteps/coverage.json`
- `tests/fixtures/nextSteps/coverageCases.ts`
- `tests/unit/whatsNext.test.ts`
- `tests/unit/publish/prBody.test.ts`
- `tests/integration/finalReport.test.ts`
- `tests/integration/finishRun.test.ts`

### Optional files that may be edited

- `src/domain/finish/resolveFinish.ts`
- `src/domain/nextSteps/findingSteps.ts`
- `src/app/reviewHandoff.ts`
- `src/app/resolveRunInfo.ts`
- `src/domain/runReviewInfo.ts`
- `src/app/doRun.ts`
- `tests/fixtures/do/doRunWorld.ts`
- `tests/fixtures/run/runCommandsRepo.ts`
- `tests/unit/publish/prBody.property.test.ts`
- `tests/unit/nextSteps/coverageFile.test.ts`
- `tests/unit/nextSteps/coverageStates.test.ts`
- `tests/integration/resumeInReviewSteps.test.ts`
- `tests/integration/publishRun.test.ts`
- `tests/integration/doRun.test.ts`

### Boundary contracts

domain → cli: `RunStates["review_open/left-out"]` ({ run, reviews }) and its builder, declared in run's, do's and resume's `answers` and held to `tests/fixtures/nextSteps/coverage.json`. app → domain: `prBody` takes the run's finish (id and left-out reviews) from `RunReviewInfo.finish`. `executePlan` reads `opts.cleared.finish` for the first line. The `review_open` answer carries `finish` (the `AppliedFinish`) for every run.

### Test strategy

- a run under light names the finish and the steps it left out in its first lines and its final report — medium · example · the stderr finish line and final-report.md · in-phase · visible-everywhere
- a run under light offers phax review-compliance and phax publish-pr in its answer and its text — medium · example · the review_open answer's next and the text's next lines · in-phase · skipped-offered
- a push-only run leaves the branch on the remote, opens no pull request, records it not attempted and offers publish-pr — medium · example · the bare remote's refs, the fake GitHub, publication.json and next · in-phase · push-only
- a pull request opened under a finish that left out the code review names it and the finish — medium · example · the pull request body in the fake GitHub · in-phase · unreviewed-pr-body
- without --finish, a code review the project turns off is announced nowhere — medium · example · stderr, next and the pull request body, each without finish line, review-code step or note · in-phase · project-off-unchanged
- a do run without --finish runs both reviews, pushes and opens a pull request — medium · example · the fake backend's sessions, the bare remote and the fake GitHub · in-phase · no-profile-is-base
- the left-out state's steps for run, do and resume match the coverage oracle — small · table · tests/fixtures/nextSteps/coverage.json · in-phase
- the pull request note appears exactly for a review the finish left out and the body does not show — small · table · prBody output per finish and review result · in-phase · unreviewed-pr-body

### Implementation order

1. The `review_open/left-out` state and builder in `src/domain/whatsNext.ts`
2. `finish` in the `review_open` answer, its text, and the states declared by run, do and resume
3. Coverage oracle entries and cases
4. The first line in `executePlan` and the final report lines
5. The pull request note in `prBody` through `publishRun`
6. Unit and integration tests

### Excluded scope

- Resume's use of the recorded finish and the reload refusal (phase-07).
- Any new next step for a left-out publication beyond today's `phax publish-pr`.
- Any change to what a run without a finish prints, suggests or writes.
- Editing an acceptance test file or `tests/fixtures/finish/finishRepo.ts`.

### Verification

The next-steps coverage tests pass with the new state's entries. `phax run` and `phax do` without `--finish` produce byte-identical stderr, next steps and pull request bodies to before this phase in the existing integration tests. knip reports no new unused export.

### Expected handoff content

Record the following: the exact first line, final-report lines and review text; the `review_open/left-out` state, its builder and where each command declares it; the coverage entries; the pull request note and the condition under which it is written; how `publish-pr` by hand reads the finish; and any type `src/domain/finish/resolveFinish.ts` now exports. Explain any deviation from the planned file lists.

### Commit subject

`feat(finish): name what a finish left out at start, in review and on the pull request`

### Commit body

A run under a finish names the finish and each step it left out in its first line and its final report. Its review answer carries the applied finish, and its next steps offer phax review-compliance or phax review-code --headless for each review it left out, beside the existing phax publish-pr. A pull request it opens notes each review the finish turned off. A run without a finish, and a step the project turns off, are unchanged.

---

## phase-06 — Acceptance tests of resume under a finish {#phase-06-resume-acceptance-tests}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief assigns claude-opus-5-5 at medium to this run's format, domain, use case and CLI phases.
**Acceptance phase:** passed by phase-07
**Acceptance test files:** `tests/integration/finishResume.acceptance.test.ts`

Frozen acceptance tests state that a resumed run keeps the finish it recorded at its start. They also state that a `--reload-config` reading a phax.json that no longer defines the run's finish is refused with exit 2, leaving the run's configuration snapshot as it was.

### Detailed instructions

- This is an acceptance phase: every test added carries vitest's expected-failure marker (`it.fails`), so `pnpm test` stays green, and phase-07 removes the markers. Read `tests/integration/resumeGateProfile.test.ts`, `tests/integration/resumePreviewRecorded.test.ts`, `tests/integration/resumeRefusedUnchanged.test.ts`, `tests/fixtures/finish/finishRepo.ts` (read only, never edit it) and `tests/fixtures/do/doRunWorld.ts`.
- Create `tests/integration/finishResume.acceptance.test.ts`. Each test uses its own temporary repository, a do world with `finishKeys()` laid by `setConfig`, a bare repository as the remote, the fake backend and the fake GitHub, and an isolated phax home. It starts a run with `--finish light` and makes it pause in its phase the way the existing resume tests do (for example a usage limit from the fake backend).
- (1) Resume keeps the recorded finish. Lay `finishKeys({ finishes: … })` with `setConfig`, in which `light` now sets `complianceReview: true` and `publish: "pull-request"`. `phax resume <run> --yes` then reaches review; the compliance review session did not run, nothing was pushed to the bare remote, and no pull request exists.
- (2) A reload without the finish is refused. Lay `finishKeys({ finishes: … })` with `setConfig`, from which `light` is removed. Read the bytes of the run's `config-snapshot.json`, then run `phax resume <run> --yes --reload-config`. It exits 2, its message names `light`, and the snapshot's bytes are unchanged.
- Read every answer as plain JSON, without typed access to fields the answer schemas lack. Each test must fail on its assertion before phase-07: today resume applies the project settings, so the compliance review runs, and the reload succeeds. Run `pnpm test` and confirm each fails for the reason it states.

### Planned files to create

- `tests/integration/finishResume.acceptance.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Boundary contracts

Consumer: the acceptance tests. Producer: `phax resume` through the runner's memory Io: its exit code, the fake backend's sessions, the bare remote, the fake GitHub and the run's `config-snapshot.json`. The tests judge only those, never resume's internals.

### Test strategy

- a run started with --finish light and resumed to review skips the compliance review and publishes nothing, whatever phax.json now says about light — medium · smoke · the fake backend's sessions, the bare remote's refs and the fake GitHub · acceptance · resume-keeps-profile
- phax resume --reload-config with light removed from phax.json exits 2 and leaves the config snapshot unchanged — medium · smoke · exit code, message and config-snapshot.json bytes before and after · acceptance · resume-reload-dropped

### Implementation order

1. Start and pause a run under light in a test world
2. The keeps-the-recorded-finish test
3. The reload-refused test
4. Run the tests and confirm each fails on its assertion

### Excluded scope

- Any change to resume (phase-07).
- Any edit to `tests/fixtures/finish/finishRepo.ts` or another existing fixture.

### Verification

Both tests carry the expected-failure marker, and `pnpm test` and `pnpm test:type` are green. Run without the marker, each fails on an assertion: the compliance review session ran in the first, and the exit code was 0 in the second.

### Expected handoff content

Record how the run is paused, the `finishKeys` change each test lays, each assertion, and the failure observed without the marker. Explain any deviation from the planned file lists.

### Commit subject

`test(finish): acceptance tests of resume under a finish`

### Commit body

Frozen acceptance tests state that phax resume applies the finish a run recorded at its start, whatever phax.json now says, and that phax resume --reload-config refuses with exit 2 a phax.json that no longer defines the run's finish, leaving the configuration snapshot unchanged.

---

## phase-07 — Resume keeps the recorded finish; a reload that drops it is refused {#phase-07-resume-recorded-finish}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief assigns claude-opus-5-5 at medium to this run's format, domain, use case and CLI phases.

`phax resume` applies the finish the run recorded at its start. With `--reload-config`, it re-applies that finish over the reloaded project settings and rewrites the record. When the reloaded phax.json no longer defines the finish, resume refuses with exit 2 and leaves the snapshot unchanged.

### Detailed instructions

- This phase passes phase-06's acceptance tests: remove the expected-failure markers from `tests/integration/finishResume.acceptance.test.ts`, and change nothing else in it. Read `src/app/resume.ts` (`resumeConfiguration`, which answers the snapshot to save without writing it), `src/app/resumePreflight.ts` (`recordedGateProfile`), `src/cli/definitions/resume.ts`, and the preamble's contract.
- Add `FinishDroppedOnReloadError` to `src/domain/errors.ts` ({ id, defined, message }). Its message says the run was started under finish `<id>`, which the reloaded phax.json no longer defines (defined: …), and that the run's configuration snapshot is unchanged. Its remedy steps are restoring the finish in phax.json, or resuming without `--reload-config`. Map it to exit 2.
- In `src/app/resumePreflight.ts`, read the recorded `finish` from the current run-status and put the applied finish in the preflight input, so the `ClearedPlan` carries it in place of phase-03's placeholder. Without `--reload-config`, the applied finish is the recorded one, unchanged. With `--reload-config` and a recorded id, look the id up in the reloaded `config.raw.finishes`. When it is missing, fail with `FinishDroppedOnReloadError` before the snapshot is saved or anything else is written. When it is present, re-resolve it with `resolveFinish` over the reloaded project settings and rewrite run-status's `finish` once the resume is cleared, at the point where the snapshot is saved. A recorded id of null re-resolves with no finish.
- In `src/cli/definitions/resume.ts`, drop phase-03's placeholder: `executePlan` reads the finish from the cleared plan (`opts.cleared.finish`). Pass the same finish's code review value (recorded, or re-applied after a reload) to `readReviewInstructionsForRun` (`src/cli/commands/bundledInstructions.ts`), in place of the placeholder's: without it, a finish that turned the code review on over a project that has it off would lose the review at resume without any message. Under a finish only, the resume's preview and start print `finish: <id> (recorded at start)` beside the existing `security:` line.
- Next-steps oracle: add `FinishDroppedOnReloadError` for resume to `tests/fixtures/nextSteps/refusals.json` and `tests/fixtures/nextSteps/refusalCases.ts`, in this phase.
- Tests (in-phase), in `tests/integration/resumeGateProfile.test.ts` or a new describe block of `tests/integration/finishRun.test.ts`, laying `finishKeys(change)` with `setConfig`: a reload with `light` still defined but changed to `codeReview: false` rewrites run-status's `finish` with the new values and sources, and the resumed run follows them.
- Also in-phase, in `tests/integration/finishRun.test.ts`: over a project with the code review off (`finishKeys({ review: … })`), a run started under a finish that sets `codeReview: true` pauses in its phase, then `phax resume <run> --yes` takes it to review and its code review session did run, as the fake backend's sessions show.

### Planned files to create

- (none)

### Planned files to edit

- `tests/integration/finishResume.acceptance.test.ts`
- `src/domain/errors.ts`
- `src/app/resumePreflight.ts`
- `src/app/resume.ts`
- `src/cli/definitions/resume.ts`
- `tests/fixtures/nextSteps/refusals.json`
- `tests/fixtures/nextSteps/refusalCases.ts`
- `tests/integration/finishRun.test.ts`

### Optional files that may be edited

- `src/app/resumeCheck.ts`
- `src/app/runStatusStore.ts`
- `src/cli/definitions/runOutcome.ts`
- `src/cli/commands/runLayers.ts`
- `tests/integration/resumeGateProfile.test.ts`
- `tests/integration/resumeRefusedUnchanged.test.ts`
- `tests/unit/nextSteps/refusalsFile.test.ts`

### Boundary contracts

app (resumePreflight) reads run-status's `finish` and the resumed configuration, and answers a `ClearedPlan` carrying the applied `AppliedFinish`, or fails with `FinishDroppedOnReloadError` (exit 2) before any write. `executePlan` reads it as `opts.cleared.finish`; cli (resume.ts) hands its code review value to `readReviewInstructionsForRun`. The snapshot and the record are written only once the resume is cleared.

### Test strategy

- a reload re-applies the recorded finish over the reloaded settings, rewrites the record and the run follows it — medium · example · run-status.json's finish after the reload and the fake backend's sessions · in-phase · resume-keeps-profile
- a run started under a finish that turns the code review on, over a project that has it off, still runs the code review after a pause and a resume — medium · example · the fake backend's sessions · in-phase · resume-keeps-profile
- the reload refusal of resume has its entry in the next-steps refusals oracle — small · table · tests/fixtures/nextSteps/refusals.json · in-phase · resume-reload-dropped

### Implementation order

1. `FinishDroppedOnReloadError` and its exit-2 mapping
2. Recorded finish and reload re-application in `resumePreflight`, carried in the `ClearedPlan`, with the record rewrite at the snapshot save
3. Drop the placeholder in `resume.ts`, pass the code review value to `readReviewInstructionsForRun`, and print the recorded-finish line
4. Refusals oracle entries
5. Remove the acceptance markers and add the in-phase tests

### Excluded scope

- A `--finish` flag on resume (the spec keeps the recorded finish).
- Any change to what run or do resolve at start.
- Editing `tests/fixtures/finish/finishRepo.ts`.

### Verification

phase-06's acceptance tests pass with their markers removed and their content otherwise unchanged. A resume without a recorded finish (id null) prints and runs as before.

### Expected handoff content

Record the following: where resume reads and re-resolves the finish and how it reaches the `ClearedPlan`; the value it passes to `readReviewInstructionsForRun`; the refusal's message and steps; where the record is rewritten after a reload; the preview line; and the oracle entries. Give each acceptance test's result once its marker is removed. Explain any deviation from the planned file lists.

### Commit subject

`feat(resume): keep the run's recorded finish and refuse a reload that drops it`

### Commit body

phax resume applies the finish a run recorded at its start. With --reload-config it re-applies that finish over the reloaded project settings and rewrites the record; when the reloaded phax.json no longer defines the finish, it refuses with exit 2 before writing anything, so the configuration snapshot stays as it was.

---

## phase-08 — Docs: the finishes page and its links {#phase-08-finishes-docs}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief assigns claude-opus-5-5 at medium as this run's default, the docs phase included.

An operator or an orchestrating agent can learn from `docs/finishes.md` how to name finishes, run a small task under one, read what it left out, and run that step by hand. The phax-do, gate-profiles, upgrading and JSON-output pages link to it and state what changed.

### Detailed instructions

- Follow `.claude/skills/write-docs/SKILL.md` for every page. When a change touches a paragraph, rewrite the whole paragraph. Use made-up examples only (no real project, run or person); `light`, `push-only` and an `export-invoices-as-csv` run are fine.
- Create `docs/finishes.md` from the spec's section 11. Its reader is an operator or an orchestrating agent who wants small tasks to skip a costly review or not publish, without changing what the project's runs do by default. Show a phax.json with both reviews on, `publish.auto` on, and a `light` finish setting `complianceReview` to false and `publish` to none. Then show `phax do --task task.json --finish light --by operator --dry-run` with its finish lines, the final report's left-out list, and the next steps `phax review-compliance <run>` and `phax publish-pr <run>`.
- The page explains that the gate says what must be green and the finish says what phax does once it is green. It states the three keys and the three publication levels, and that only phax.json declares finishes. It states that a finish never touches the gate, the protected paths, the security mode or the agent's commands, and never skips the reconciliation, the handoff or the records. It says that a step the project settings turn off is not announced or offered by a finish, and that a run without `--finish` behaves as before. It also covers resume keeping the recorded finish, `--reload-config` re-applying it and refusing when it was removed, and where the record lives (run-status.json's `finish`, the phase record, `phax records explain`).
- The page also says what happens to findings on a pull request that a finish opened. `phax finding fix`, `dismiss` and `defer` follow the project's `publish.auto`, not the finish. On a project with `publish.auto` off, they do not update that pull request, just as they do not update one opened by hand with `phax publish-pr`: the operator runs `phax finding post <run> <id>…`. Link to `docs/findings.md` for the command.
- Register the page in `site/pages.ts` (route `/guide/finishes`, under the same section as gate profiles) and in `site/build/sources.ts`.
- Link it from `docs/phax-do.md` (the `--finish` option and its dry-run lines) and from `docs/gate-profiles.md` (gate versus finish).
- In `docs/upgrading.md`, document the phax-config stamp that admits `finishes` and `phax schema upgrade` for an older-stamped phax.json that adds it. Document the run-status stamp: a run started by 0.53 and still paused reads as legacy and cannot be resumed, so finish it with 0.53 or start it again. Document the phase record's `finish`, not recorded in older records.
- In `docs/json-output.md`, document `finish` in the dry-run reports of run and do and in the `review_open` answer, the `review_open/left-out` next steps, and `finish` in `phax records explain --json`.
- Check `docs/cli/reference.md` against `pnpm docs:cli`, and regenerate it if a help string changed.

### Planned files to create

- `docs/finishes.md`

### Planned files to edit

- `docs/phax-do.md`
- `docs/gate-profiles.md`
- `docs/upgrading.md`
- `docs/json-output.md`
- `site/pages.ts`
- `site/build/sources.ts`

### Optional files that may be edited

- `docs/delegating.md`
- `docs/cli/reference.md`
- `README.md`

### Test strategy

- (none)

### Implementation order

1. `docs/finishes.md`
2. Register it in `site/pages.ts` and `site/build/sources.ts`
3. Links and paragraphs in `docs/phax-do.md` and `docs/gate-profiles.md`
4. `docs/upgrading.md` and `docs/json-output.md`

### Excluded scope

- Any code or help string change.
- Release notes, which are written at release.

### Verification

The terminal `pnpm site:build` builds the new page and its links, and every command and JSON field the pages name exists in the code as phases 01 to 07 left it.

### Expected handoff content

List each page written or changed with the sections touched, the route registered, and any statement checked against the code (flag names, JSON fields, refusal texts). Explain any deviation from the planned file lists.

### Commit subject

`docs(finishes): document finishes and link them from do and gate profiles`

### Commit body

docs/finishes.md explains how to name finishes in phax.json, run a call under one, read what it left out and run that step by hand, and how resume keeps the recorded finish. The phax-do and gate-profiles pages link to it, the upgrading guide covers the new phax-config, run-status and phase record stamps, and the JSON output page documents the finish fields and the left-out next steps.
