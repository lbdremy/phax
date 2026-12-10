---
status: Completed
source-spec: docs/specs/2612100848-stamped-run-files.md
completes-spec: true
approved:
  date: 2026-12-10
  baseline: b8662c3
---
# Stamped run files

This plan makes the seven unstamped JSON files phax writes in a run folder into stamped formats: `security.json` (`security-posture`), `config-snapshot.json` (`config-snapshot`), `publication.json` (`publication`), `code-review-session.json` (`code-review-session`), `agent-binding.json` (`agent-binding`), `global-file-reconciliation.json` (`global-file-reconciliation`) and `model-resolution.json` (`model-resolution`). Each one starts with `$schema` at its current stamp, 0.47.0 through a `next` snapshot, and drops the integer `version`. Each has one frozen pre-schema module that reads every shape phax wrote before, is published in `@lbdremy/phax-schemas` with a parse function, a `toLatest…` upgrade and a JSON Schema, is covered by the behaviour corpus, and is read by phax only through a bridge reader in `src/schemas/persisted.ts`. Live-run readers of `security.json` and `config-snapshot.json` take only the current shape and refuse a pre-schema file by name. The other five formats' readers take any shape. The in-code version 1 to 4 lifts of `security.json` and the `unrecorded` origin leave phax.

The order is the spec's §10 order:

1. phase-01: the shared work (the bridge's run-file read pattern, the package's per-format pre-schema refusal wording, the corpus `$schema required` reading, the site test), together with the first format, `code-review-session`, which is the first consumer of that work;
2. phase-02: an interactive review of that pattern before six phases repeat it;
3. phases 03 to 07: one format per phase, from fewest readers to most: `publication`, `agent-binding` (with `phax session-info --json`), `model-resolution`, `global-file-reconciliation`, then `config-snapshot`, which adds the live-run refusal;
4. phases 08 and 09: `security-posture`, split in two. phase-08 registers the format in the package. phase-09 moves phax's writers and readers onto it and removes the lifts;
5. phase-10: the docs.

Every format phase registers its format completely: id, snapshots, frozen module, history.lock.json line, package format and exports, bridge reader, every reader and writer moved, corpus and encode cases, property registry entry, README row and persisted-producer coverage. phase-08 is the one exception: phax's writer and readers move in phase-09.

Guard lifts (the operator's, already present in `tests/unit/architecturalGuards.test.ts` at the start of the run; no phase edits that file):

- `CLOSURE_SRC_PENDING`, excluded from the exact closure check, lists exactly these fourteen modules: `src/schemas/codeReviewSession.ts`, `src/schemas/configSnapshot.ts`, `src/schemas/globalReconciliation.ts`, `src/schemas/history/agent-binding/pre-schema.ts`, `src/schemas/history/code-review-session/pre-schema.ts`, `src/schemas/history/config-snapshot/pre-schema.ts`, `src/schemas/history/global-file-reconciliation/pre-schema.ts`, `src/schemas/history/model-resolution/pre-schema.ts`, `src/schemas/history/publication/pre-schema.ts`, `src/schemas/history/security-posture/pre-schema.ts`, `src/schemas/modelResolution.ts`, `src/schemas/phaseAgentBinding.ts`, `src/schemas/publication.ts`, `src/schemas/securityPosture.ts`.
- `BridgePendingFormat` / `BRIDGE_ONLY_PENDING` exclude exactly these seven ids from `BRIDGE_ONLY_DECODERS`: `agent-binding`, `code-review-session`, `config-snapshot`, `global-file-reconciliation`, `model-resolution`, `publication`, `security-posture`. The restore after the merge adds `decodeSecurityPostureFile`, `decodeConfigSnapshotFile`, `decodePublicationFile`, `decodeCodeReviewSessionFile`, `decodeAgentBindingFile`, `decodeGlobalFileReconciliationFile` and `decodeModelResolutionFile`.

Two things stop a phase, and the phase says so in its handoff:

- any other `src/` module would enter the schemas package closure. The seven current-shape modules import only `effect` and modules already in `CLOSURE_SRC_ALLOWLIST` (`schemaUrl.ts`, `providerId.ts`, `questions.ts`, `strictString.ts`, `refusal/*`), and never a frozen module. Each frozen module imports only `effect`.
- a `decode<Format>File` would be named anywhere in `src/` other than its declaring module and `src/schemas/persisted.ts`. The restore checks this exactly, and the last run's restore had to fix a decoder named directly by a judge.

The build gates every phase in a fixed way:

- `tsconfig.json` sets `noUnusedLocals`, and knip runs in `--production --strict` mode with a protected baseline. A phase therefore adds only exports that production code or the schemas package uses by the end of that phase, never a helper for a later phase.
- Regenerated files (`packages/schemas/snapshots/**`, `packages/schemas/history.lock.json`, `packages/schemas/src/generated/index.ts`, `packages/schemas/shipped-json.json`, the `CURRENT_STAMPS` entries in `src/schemas/release.ts`) change only through `pnpm exec tsx scripts/schemas-check.ts --write`. Never hand-edit them.
- Protected files no phase edits: `.oxlintrc.json`, `.oxfmtrc.json`, `knip.json`, `knip-baseline.json`, `lint-baseline.json`, `tsconfig*.json`, `packages/schemas/tsconfig.build.json`, vitest configs, `tests/unit/architecturalGuards*.test.ts`, `.github/workflows/**`, `.github/rulesets/**`, `phax.json`, `scripts/lint-baseline.ts`, `scripts/lintBaseline.ts`, `scripts/knip-baseline.ts`, `scripts/knipBaseline.ts`. New lint disables are refused, so tests use no unsafe type assertions.
- A test never names the opened version or a `next` shape literally. It takes stamps from `PHAX_RELEASE`, `CURRENT_STAMPS`, `currentSchemaUrl` and `CURRENT_SHAPES`. Only behaviour-corpus cases may read across a cut.
- Tests never read `~/.phax`, `~/.claude`, `~/.codex`, `~/.vibe` or the global git config. They use a temporary PHAX home, `tests/helpers/isolateGit.ts`, the fake backend and recording fake providers. A test that starts the phax CLI as a process gets its own temporary repository. Fixtures use made-up names (garden-sync, /work/garden, example.com).

## Gate profile

`standard`

## Required commands

- `pnpm exec tsx`
- `pnpm test:property:deep`
- `git log`

Every command above is already in `security.agentCommands` of phax.json, so no security configuration change is needed. `pnpm exec tsx` runs `scripts/schemas-check.ts`, with `--write` to generate snapshots, stamps and lock lines and without it to check them. `pnpm test:property:deep` runs the persisted-format properties once after each format is registered. `git log` finds the older shapes of `model-resolution.json` (before `route`) and of `security.json` (versions 1 to 4) that the frozen modules must read.

## Technical arbitrations

- Bridge readers (§10 left open). `src/schemas/persisted.ts` exports `RunFileRead<Current, PreSchema = Current>` = `{ shape: "current"; value: Current } | { shape: "pre-schema"; value: PreSchema }`, built on `readPersisted` through one internal helper. Readers: `readCodeReviewSessionFile`, `readPublicationFile`, `readAgentBindingFile`, `readGlobalFileReconciliationFile` (each `RunFileRead<T>`, the pre-schema value lifted to the in-memory value by dropping `version`, plus `reviewCorrectedInPhases: []` on older reconciliation entries); `readModelResolutionFile` (`RunFileRead<ModelResolution, ModelResolutionPreSchema>`, never lifted); `readConfigSnapshotFile` and `readSecurityPostureFile` (`RunFileRead<Current, PreSchema>`, the pre-schema value in its frozen type). Each `Reader` takes `(file, input)` like every bridge reader, and a failure is a `PersistedReadError` whose message starts with the file.
- The live-run refusal (§10 left open). `currentShapeOnly(read, { file, format, label })` in the bridge, added in phase-07 by its first consumer and reused in phase-09, turns a pre-schema read into a `PersistedReadError`: `<file>: a <label> written before $schema (pre-schema, version <n>) is read only as a record — finish this run with the phax that started it`. phax's callers add their own frame. enter-phase keeps `Cannot rebuild the posture of phase "<id>": … phax will not open its session unconfined.`, and resume keeps `ConfigSnapshotUnreadableError`. Loss accepted: the shared refusal lands in phase-07, not in phase-01's shared work, because `noUnusedLocals` and knip refuse an unused helper.
- model-resolution readers that need only `selected` (§10 left open). The bridge builds the view: `modelResolutionSelection(read)` returns `selected` from either shape, and `src/app/interactiveFiles.ts`'s own partial decoder goes. A pre-0.45 file without `route` is never lifted to the current type, and the package's `toLatestModelResolution` gives `route: Unknown`.
- Package exports (§10 left open), in the `parse<Format>` / `toLatest<Format>` pattern: `parseCodeReviewSession`, `parsePublication`, `parseAgentBinding`, `parseModelResolution`, `parseGlobalFileReconciliation`, `parseConfigSnapshot`, `parseSecurityPosture`. Each has `toLatest…`, `Latest…`, `…Shapes` and `…Shape`, and its format object (`codeReviewSessionFormat`, …) lives in one new module, `packages/schemas/src/formats/runFiles.ts`. Schema names: `<Format>FileSchema` for the current shape and `<Format>PreSchemaSchema` for the frozen one.
- Every current shape is strict (`onExcessProperty: "error"`, and `error` in the JSON-schema excess map). Today publication, agent-binding, global-file-reconciliation and model-resolution ignore extra keys, so this is the only way their current shape refuses a stamped `version` (§5.2) without a `version` key typed `never`. Each frozen pre-schema module keeps today's decoder's excess policy, so every file phax wrote still reads. Loss accepted: a hand-edited stamped file with an extra key no longer reads. phax writes none.
- The package's pre-schema refusal wording. `defineFormat` names a format's own first `$schema` release: the first entry of `releases`, else the current shape's name when it is a release, else none, which gives 'older than the first release that writes $schema'. Every existing pre-schema format's first release is 0.17.0, so its wording does not change. After the cut the seven say 'older than phax 0.47.0, the first supported release'. The corpus reading in `tests/unit/behaviourCorpus/coverage.test.ts` accepts exactly the wording that matches each format's snapshots.
- The format-domain compile-time checks leave the format modules. The publication ↔ `PublicationRecord`, model-resolution ↔ `RoutingResolution`, and security-posture literal sets ↔ `securityConfig.ts` / `modelRouting.ts` checks become type-level tests in one new `tests/type/runFileShapes.ts`, which `pnpm test:type` compiles. Loss accepted: a drift fails `pnpm test:type`, not `pnpm typecheck`.
- agent-binding patches (`patchAgentBindingSession`, `patchAgentBindingStatus`) read any shape through the bridge and write the current shape back. No 0.47.0 command patches a 0.46 run's binding: resume, reset and archive refuse such runs before any write.
- security-posture is split in two phases. phase-08 registers the format with the package and the corpus, and decouples `securityPosture.ts` from `modelRouting.ts` and `securityConfig.ts`. phax's writer and live readers move in phase-09, and until then `security-posture` sits in the persisted-producer test's `NEVER_WRITTEN` list with a comment naming phase-09, as the phase-handoff run did. Loss accepted: for one phase, the module holds both the stamped file schema and today's version-5 reader with its lifts.
- The frozen security-posture module reads versions 1 to 5 as a union keyed by `version`. Each version keeps the literal sets it wrote (marks, agent-command sources, provider ids, network profiles, MCP modes). None of its origin sets holds `unrecorded`, because phax never wrote it. `toLatestSecurityPosture` gives `Unknown` for `stop` before version 2, `protectedPaths` before version 3, and each glob's origin in version 3.
- No acceptance pair. Every criterion is pinned by the spec's own examples, and each format's surface is created in the phase that tests it. An acceptance phase would need stubs for seven bridge readers and package formats. Loss accepted: no criterion is frozen before its code. Each is an in-phase test in the phase that lands its format.
- Two shared test files grow through the run: `tests/unit/schemas/stampedRunFiles.test.ts` (bridge reads per format: current, pre-schema, stamped with `version`, newer stamp, same facts as the spec's before example) and `tests/integration/stampedRunFiles.test.ts` (the CLI criteria). `tests/unit/schemasPackage/runFileFormats.test.ts` holds the package's parse and upgrade cases. phase-01 creates all three.

---

## phase-01 — The run-file read pattern and the code-review-session format {#phase-01-code-review-session}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases. High effort because the phase designs the run-file read pattern and the per-format refusal wording that six later phases repeat.

code-review-session.json becomes the first stamped run file. phax writes it with `$schema` and no `version`, reads it only through the bridge's new run-file read pattern, and publishes it in the schemas package with its pre-schema shape. The package's pre-schema refusal, the corpus coverage reading and the site test learn that a pre-schema format can first write `$schema` after 0.17.0.

### Detailed instructions

- Read the preamble first, then these files: `src/schemas/persisted.ts` (`readPersisted`, `readRegistryFile`, `withSchemaUrl`, `currentSchemaUrl`); `src/schemas/schemaUrl.ts`; `src/schemas/release.ts`; `src/schemas/reviewStop.ts` (a current-shape module using `schemaUrlField`); `src/schemas/history/registry/pre-schema.ts` (a frozen pre-schema module); `packages/schemas/src/formats/runDirectory.ts` (`registryFormat`, `toLatestRegistry`); `packages/schemas/src/shapes.ts` (`defineFormat`, `preSchemaUnsupportedMessage`, `FIRST_SUPPORTED_RELEASE`); `packages/schemas/build/jsonSchemas.ts` (`FORMAT_DEFINITIONS`, the excess map); `tests/unit/behaviourCorpus/coverage.test.ts` (`refusedAtItsPath`, `WRITTEN_FORMATS`); `tests/helpers/property/formatRegistry.ts`; `docs/property-tests.md` ('Registering a format or a frozen shape'); `tests/integration/persistedProducer.test.ts` (`driveWriters`, `NEVER_WRITTEN`); `tests/unit/site/schemas.test.ts`; `tests/unit/readmePersistedFormats.test.ts`. Also read `docs/plans/archive/2612090926-phase-handoff-answered-plan.md` phase-02, which registered formats the same way.
- Shared bridge pattern. In `src/schemas/persisted.ts`, export `type RunFileRead<Current, PreSchema = Current> = { readonly shape: "current"; readonly value: Current } | { readonly shape: "pre-schema"; readonly value: PreSchema }`. Add one non-exported helper, `readRunFile(input, spec)`, on `readPersisted`. Its spec holds `format`, `label`, `file`, `decodeCurrent`, `decodePreSchema` and `fromPreSchema`. A current document is returned as `{ shape: "current", value }` with `$schema` dropped, and a pre-schema one as `{ shape: "pre-schema", value: fromPreSchema(decoded) }`. The newer-stamp refusal is `readPersisted`'s own. Extend the module's header comment with one paragraph on run files. Every later format's reader is built on this helper.
- Package wording. In `packages/schemas/src/shapes.ts`, `defineFormat` passes `preSchemaUnsupportedMessage` the format's own first `$schema` release: the first entry of `spec.releases`, else `spec.current.name` when it is an X.Y.Z release, else `null`. It no longer uses the global `FIRST_SUPPORTED_RELEASE`. Leave `developmentBuildMessage` and the `$schema` checks alone. Check that every existing pre-schema format lists 0.17.0 first, so its wording is unchanged, and record any exception in the handoff. Cover both wordings in `tests/unit/schemasPackage/shapes.test.ts` with an injected made-up format.
- Corpus reading. In `tests/unit/behaviourCorpus/coverage.test.ts`, `refusedAtItsPath` accepts a `constraint $schema required` refusal only with the wording that matches the case's format: `older than phax <its lowest release-named snapshot>` when `packages/schemas/snapshots/<id>/` holds one, otherwise `older than the first release that writes $schema`. The reading must not accept 0.17.0 alone, and must not accept any wording for every format. Pass the format id in wherever the function is called.
- Site test. In `tests/unit/site/schemas.test.ts`, the real-ledger check that every `PRE_SCHEMA_FORMAT_IDS` format is served from 0.17.0 becomes: served from 0.17.0, or from no release at all when the format's only snapshots are `pre-schema` and `next`. Replace the hard-coded counts of the made-up ledger (26 files, '13 served (ledger: 1 × 13 formats)') with values computed from `PRE_SCHEMA_FORMAT_IDS.length`. Do not change `site/build/`.
- Register `code-review-session`. Append it at the end of `FORMAT_IDS` in `src/schemas/schemaUrl.ts` (not `SCHEMA_BORN_FORMAT_IDS`) and extend the doc comment with the spec's slug.
- Rewrite `src/schemas/codeReviewSession.ts` as the current-shape module. It imports only `effect`, `./providerId.js` and `./schemaUrl.js`. It exports:
    - `CodeReviewSessionFileSchema = Schema.Struct({ $schema: schemaUrlField("code-review-session"), shortName, runId, provider, sessionId, worktreePath, createdAt, updatedAt })`, with no `version`;
    - the types `CodeReviewSessionFile` and `CodeReviewSession` (`Omit<CodeReviewSessionFile, "$schema">`);
    - `decodeCodeReviewSessionFile`, with `onExcessProperty: "error"` and `reportInput: true`;
    - `encodeCodeReviewSessionFile`.
    Remove `decodeCodeReviewSession` and `encodeCodeReviewSession`.
- Create the frozen module `src/schemas/history/code-review-session/pre-schema.ts`. Give it a header comment: the version 1 shape phax wrote from the first `phax review-code` until this release, never edited, imported in phax only by `src/schemas/persisted.ts`. It imports only `effect` and declares its own provider literal set (the ids phax wrote; check `src/schemas/providerId.ts`). It exports `CodeReviewSessionPreSchemaSchema`, the type `CodeReviewSessionPreSchema` and `decodeCodeReviewSessionPreSchema`, with today's strictness (`onExcessProperty: "error"`).
- In the bridge, add `readCodeReviewSessionFile: Reader<RunFileRead<CodeReviewSession>>` on `readRunFile`, label `code review session`. Its pre-schema value is lifted by dropping `version`.
- `src/app/reviewCode.ts`: every write of the session becomes `JSON.stringify(encodeCodeReviewSessionFile(withSchemaUrl("code-review-session", session)), null, 2)`, and the session values no longer carry `version`. The read goes through `readCodeReviewSessionFile(path, parsed)`. A read failure keeps today's outcome, with the `PersistedReadError` message in place of the old decoder text. Change nothing else in the file.
- Package. Create `packages/schemas/src/formats/runFiles.ts` with a header comment saying it holds the seven run-folder files the stamped-run-files spec registers. Add `codeReviewSessionFormat = defineFormat<CodeReviewSessionShapes>({ id: "code-review-session", label: "code review session", preSchema: { schema, decode }, releases: [], current: { name: CURRENT_SHAPES["code-review-session"], shape } })`. Also add `parseCodeReviewSession`, `LatestCodeReviewSession` and `toLatestCodeReviewSession` (drops `$schema` or `version` and keeps every other fact), and the types `CodeReviewSessionShapes` and `CodeReviewSessionShape`. Export them, and both schemas, from `packages/schemas/src/index.ts` and add the format to its format map. Add the format to `FORMAT_DEFINITIONS` in `packages/schemas/build/jsonSchemas.ts`, with excess `error`.
- Run `pnpm exec tsx scripts/schemas-check.ts --write`. It writes `packages/schemas/snapshots/code-review-session/pre-schema.schema.json` and `next.schema.json`, the format's `CURRENT_STAMPS` entry, the history.lock.json line, `packages/schemas/src/generated/index.ts` and `packages/schemas/shipped-json.json`. Then run it without `--write` and make it pass.
- Behaviour corpus. Write `tests/behaviourCorpus/cases/formats/code-review-session.json` with:
    - accepted current cases that together set every property path, starting from the spec's §6 after example;
    - one refused current case per constraint of the next snapshot, each named exactly `constraint <path> <keyword>` (for example `constraint provider enum`, `constraint $schema required`, a `version` key refused as an additional property), each refused at that path;
    - for the pre-schema module: an accepted case (the spec's before example), a refused case, and one refused case per constraint of the pre-schema snapshot.
    Write `tests/behaviourCorpus/cases/encode/code-review-session.json` with encode cases that set every property path of the next snapshot. Add the id to `WRITTEN_FORMATS`. Touch `tests/behaviourCorpus/subjects.ts` or the digests only if their checks ask for it. A descriptive case name fails the release rehearsal: use the `constraint` form.
- Property registry. Add a `code-review-session` entry to `tests/helpers/property/formatRegistry.ts`: `valid` derived from `CodeReviewSessionFileSchema` with `$schema` first, `write` through `encodeCodeReviewSessionFile`, `parse` through `parseCodeReviewSession`, `phax: { read: readCodeReviewSessionFile }`, and a frozen `pre-schema` entry that both readers read. Run `pnpm test:property:deep` once and record the seed and the result.
- Per-format tables: `tests/unit/schemaUrl.test.ts`, `tests/type/schemasPackage.ts`, `tests/unit/schemasPackage/documents.ts` (a valid document of the format). In `tests/integration/persistedProducer.test.ts`, make `driveWriters` write a code-review-session.json through phax's writer path, so that 'covers every format id phax writes', 'starts with $schema' and 'carries no version' cover it. Add a README `## Persisted formats` row: `Code review session` | `code-review-session` | `<run folder>/code-review-session.json` | `parseCodeReviewSession` | `json/code-review-session.schema.json`.
- Create `tests/unit/schemas/stampedRunFiles.test.ts` with a `code-review-session` block:
    - the spec's after document reads as `current`;
    - the spec's before document reads as `pre-schema` with the same value as the after document minus `$schema`;
    - a document stamped at the current stamp that carries `version: 1` is refused, naming the file and `version`;
    - a document stamped one minor release above `PHAX_RELEASE` is refused as newer than this phax, saying to upgrade;
    - encoding the spec's in-memory value through the writer's path gives a document that, without `$schema`, deep-equals the before example without `version`.
    Create `tests/unit/schemasPackage/runFileFormats.test.ts`: `parseCodeReviewSession` reads the after example at the current shape and the before example as `pre-schema`, `toLatestCodeReviewSession` gives the same value for both, and `parseDocument` identifies the stamped document as `code-review-session`. Create `tests/integration/stampedRunFiles.test.ts`: `phax review-code <run> --json` with a fake provider gives the code-review-session.json written record a `format` equal to `currentSchemaUrl("code-review-session")`. Reuse the harness of `tests/integration/reviewCodeCommand.test.ts`. Update `tests/unit/codeReviewSession.test.ts` to the new names. Never name the opened version.
- Stop and say so in the handoff if any `src/` module other than `src/schemas/codeReviewSession.ts` and its frozen module enters the closure, or if `decodeCodeReviewSessionFile` is named outside its module and the bridge.

### Planned files to create

- `src/schemas/history/code-review-session/pre-schema.ts`
- `packages/schemas/src/formats/runFiles.ts`
- `packages/schemas/snapshots/code-review-session/pre-schema.schema.json`
- `packages/schemas/snapshots/code-review-session/next.schema.json`
- `tests/behaviourCorpus/cases/formats/code-review-session.json`
- `tests/behaviourCorpus/cases/encode/code-review-session.json`
- `tests/unit/schemas/stampedRunFiles.test.ts`
- `tests/unit/schemasPackage/runFileFormats.test.ts`
- `tests/integration/stampedRunFiles.test.ts`

### Planned files to edit

- `src/schemas/persisted.ts`
- `src/schemas/schemaUrl.ts`
- `src/schemas/release.ts`
- `src/schemas/codeReviewSession.ts`
- `src/app/reviewCode.ts`
- `packages/schemas/src/shapes.ts`
- `packages/schemas/src/index.ts`
- `packages/schemas/build/jsonSchemas.ts`
- `packages/schemas/src/generated/index.ts`
- `packages/schemas/shipped-json.json`
- `packages/schemas/history.lock.json`
- `tests/unit/behaviourCorpus/coverage.test.ts`
- `tests/unit/site/schemas.test.ts`
- `tests/unit/schemasPackage/shapes.test.ts`
- `tests/helpers/property/formatRegistry.ts`
- `tests/unit/schemaUrl.test.ts`
- `tests/type/schemasPackage.ts`
- `tests/unit/schemasPackage/documents.ts`
- `tests/integration/persistedProducer.test.ts`
- `tests/unit/codeReviewSession.test.ts`
- `README.md`

### Optional files that may be edited

- `tests/behaviourCorpus/subjects.ts`
- `tests/behaviourCorpus/baseline/snapshot-digests.json`
- `tests/unit/schemasPackage/parity.test.ts`
- `tests/unit/schemasPackage/currentShapes.test.ts`
- `tests/unit/schemasPackage/jsonSchemas.test.ts`
- `tests/unit/schemasPackage/exports.test.ts`
- `tests/unit/schemasPackage/shippedJson.test.ts`
- `tests/unit/schemasPackage/preSchemaModules.test.ts`
- `tests/unit/schemasPackage/frozenHistory.test.ts`
- `tests/unit/schemasPackage/documents.test.ts`
- `tests/unit/schemasPackage/parseDocument.test.ts`
- `tests/unit/property/persistedFormats.property.test.ts`
- `tests/unit/persisted.test.ts`
- `tests/unit/releaseCut.test.ts`
- `tests/integration/reviewCode.test.ts`
- `tests/integration/reviewCodeHeadless.test.ts`
- `tests/integration/reviewCodeCommand.test.ts`
- `tests/unit/cli/reviewCode.test.ts`
- `packages/schemas/README.md`

### Boundary contracts

Producer: the bridge, `src/schemas/persisted.ts`. Consumers: `src/app/reviewCode.ts` now, and every later format phase. A run-file reader is `(file, input) => Result<RunFileRead<…>, PersistedReadError>`. `RunFileRead` tags the shape it read, `current` or `pre-schema`, and a failure's message starts with the file. The package side: `packages/schemas/src/formats/runFiles.ts` holds one `defineFormat` per run file, with no releases and a `next` current shape, and `defineFormat`'s pre-schema refusal names the format's own first `$schema` release or none.

### Test strategy

- a code-review-session.json review-code writes starts with the code-review-session $schema at its current stamp and has no version — medium · example · the file's first key and currentSchemaUrl of the format · in-phase · ac-run-files-stamped
- review-code --json gives the code-review-session.json written record the file's $schema as its format — medium · smoke · currentSchemaUrl("code-review-session") · in-phase · ac-written-format
- the bridge reads the spec's after document as current and its before document as pre-schema, both to the same facts, and the writer's document minus $schema equals the before example minus version — small · example · the spec's §6 before and after documents · in-phase · ac-same-facts
- a stamped session carrying version is refused naming the file and version, and one stamped above PHAX_RELEASE is refused as newer, saying to upgrade — small · example · the bridge's PersistedReadError messages · in-phase · ac-version-refused
- a pre-schema format with no release-named snapshot is refused without $schema as older than the first release that writes $schema, and one listing 0.17.0 keeps its 0.17.0 wording — small · example · preSchemaUnsupportedMessage wording for an injected format · in-phase
- the code-review-session current shape accepts every property path and refuses each constraint at its path, and its pre-schema module accepts, refuses, and refuses each of its constraints — small · table · behaviour corpus cases against the next and pre-schema snapshots · in-phase · ac-corpus-coverage
- generated code-review-session documents round-trip and phax's reader agrees with the package — small · property · the format registry's write, parse and phax reader, on a fixed seed · in-phase
- parseCodeReviewSession reads each shape by name and parseDocument identifies a stamped session as code-review-session — small · example · the package's shape names and format id · in-phase · ac-package-files

### Implementation order

1. The bridge's `RunFileRead` type and `readRunFile` helper
2. The package's per-format pre-schema wording and its shapes test
3. The current-shape module, the frozen pre-schema module and the id
4. The bridge reader and reviewCode's writes and read
5. The package format, exports and JSON-schema definition; `pnpm exec tsx scripts/schemas-check.ts --write`
6. The corpus reading, the corpus and encode cases, and `WRITTEN_FORMATS`
7. The registry entry and the deep property run
8. The site test, per-format tables, persisted-producer coverage and README row
9. The unit, package and integration tests

### Excluded scope

- The other six formats (phases 03 to 09).
- The live-run refusal helper `currentShapeOnly` (phase-07, its first consumer).
- `site/build/` and the release-cut scripts.
- Editing `tests/unit/architecturalGuards.test.ts`.

### Verification

`pnpm exec tsx scripts/schemas-check.ts` passes, and the behaviour-corpus coverage test passes for `code-review-session` against its next and pre-schema snapshots. The spec's before and after documents read to the same facts. A review-code run writes a stamped session and reports its format. A `git grep -n decodeCodeReviewSessionFile src/` names only `src/schemas/codeReviewSession.ts` and `src/schemas/persisted.ts`.

### Expected handoff content

Give:
- the exact signatures of `RunFileRead`, `readRunFile` and `readCodeReviewSessionFile`;
- the exports of `src/schemas/codeReviewSession.ts`, the frozen module and `packages/schemas/src/formats/runFiles.ts`;
- the new rule in `defineFormat` and in the corpus reading, as implemented, and whether any existing pre-schema format's first release is not 0.17.0;
- the site test change, every corpus case name, the lock line, and the deep property run's seed and result;
- the `git grep` result for `decodeCodeReviewSessionFile`, and whether any module beyond the two planned ones entered the closure (expected: none).
Explain any deviation from the planned file lists. The next phase reviews this pattern, and phases 03 to 09 repeat it.

### Commit subject

`feat(schemas): stamp code-review-session.json and read run files through the bridge`

### Commit body

code-review-session.json is written with $schema at its current stamp and no version, read only through the bridge's new run-file reader (which reports the shape it read), and published in @lbdremy/phax-schemas with its frozen pre-schema shape, JSON Schema, corpus and encode cases. The package's pre-schema refusal now names a format's own first $schema release, or says it is older than the first release that writes $schema, and the corpus reading and site test follow it.

---

## phase-02 — Review the run-file pattern before it repeats {#phase-02-review-pattern}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium
**Mode:** interactive

A person reviews phase-01's pattern: the bridge reader, the current-shape and frozen modules, the package format, the corpus cases and the three shared test files. Phases 03 to 09 repeat this pattern for six more formats, so a correction made here is made once.

### Detailed instructions

- Review phase-01's commit against the preamble's Technical arbitrations. Points to look at:
    - the shape of `RunFileRead` and `readRunFile` in `src/schemas/persisted.ts`, and the reader's label and messages;
    - `src/schemas/codeReviewSession.ts`: only `$schema` first, no `version`, strict, and no import beyond `effect`, `providerId.ts` and `schemaUrl.ts`;
    - `src/schemas/history/code-review-session/pre-schema.ts`: imports only `effect`, header comment, today's strictness;
    - `packages/schemas/src/formats/runFiles.ts`: the format, the parse function and `toLatestCodeReviewSession`;
    - `defineFormat`'s per-format pre-schema wording and the corpus `$schema required` reading;
    - the corpus case names (`constraint <path> <keyword>`) and the encode cases;
    - the layout of `tests/unit/schemas/stampedRunFiles.test.ts`, `tests/unit/schemasPackage/runFileFormats.test.ts` and `tests/integration/stampedRunFiles.test.ts`, which later phases extend.
- The pattern is repeated by phase-03 (publication), phase-04 (agent-binding), phase-05 (model-resolution), phase-06 (global-file-reconciliation), phase-07 (config-snapshot) and phases 08 and 09 (security-posture). A correction to names, messages or test layout here saves six repetitions.
- Check by hand that `decodeCodeReviewSessionFile` is named only in its declaring module and in the bridge.

### Planned files to create

- (none)

### Planned files to edit

- (none)

### Optional files that may be edited

- `src/schemas/persisted.ts`
- `src/schemas/codeReviewSession.ts`
- `src/schemas/history/code-review-session/pre-schema.ts`
- `src/app/reviewCode.ts`
- `packages/schemas/src/shapes.ts`
- `packages/schemas/src/formats/runFiles.ts`
- `packages/schemas/src/index.ts`
- `tests/unit/behaviourCorpus/coverage.test.ts`
- `tests/behaviourCorpus/cases/formats/code-review-session.json`
- `tests/behaviourCorpus/cases/encode/code-review-session.json`
- `tests/unit/schemas/stampedRunFiles.test.ts`
- `tests/unit/schemasPackage/runFileFormats.test.ts`
- `tests/integration/stampedRunFiles.test.ts`
- `tests/helpers/property/formatRegistry.ts`

### Test strategy

- (none)

### Implementation order

1. Read phase-01's handoff and commit
2. Review the bridge reader and the modules
3. Review the package format and the corpus
4. Review the shared test files

### Excluded scope

- Any other format.
- Editing a frozen module after its history.lock.json line exists: a correction there regenerates the lock through `pnpm exec tsx scripts/schemas-check.ts --write`, before any later phase depends on it.
- Editing `tests/unit/architecturalGuards.test.ts`.

### Verification

The person's corrections, if any, pass the declared gate profile when the stop closes, and `pnpm exec tsx scripts/schemas-check.ts` still passes.

### Expected handoff content

List each correction made to the pattern, with its file, so that phases 03 to 09 repeat the corrected form. If no correction was made, say so.

### Commit subject

`refactor(schemas): adjust the run-file pattern after review`

### Commit body

The person's corrections to the run-file read pattern, the code-review-session format and the shared tests, made before six more formats repeat them.

---

## phase-03 — The publication format {#phase-03-publication}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases. Medium effort because the phase repeats phase-01's pattern for a format with three readers.

publication.json is written with `$schema` and no `version`, read through the bridge by the pull-request lookups (session-info and ls, the finding commands, resume preflight) for live and archived runs, and published with its pre-schema shape. A stamped publication that still carries `version` is refused, naming it.

### Detailed instructions

- Read the preamble, phase-01's handoff (and phase-02's corrections, if any), then:
    - phase-01's pattern in `src/schemas/persisted.ts` (`RunFileRead`, `readRunFile`, `readCodeReviewSessionFile`), `src/schemas/codeReviewSession.ts`, `src/schemas/history/code-review-session/pre-schema.ts` and `packages/schemas/src/formats/runFiles.ts`;
    - `src/schemas/publication.ts`, `src/domain/publish/types.ts` (`PublicationRecord`);
    - the readers: `src/app/resolveRunInfo.ts`, `src/app/findingPullRequest.ts` and `src/app/resumePreflight.ts` (`readPullRequestUrl`);
    - the writer: `src/app/publishRun.ts`.
- Register `publication`: append it at the end of `FORMAT_IDS` in `src/schemas/schemaUrl.ts`.
- Rewrite `src/schemas/publication.ts` as the current-shape module. It imports only `effect` and `./schemaUrl.js`, and no longer imports `src/domain/publish/types.ts`. It exports:
    - `PublicationFileSchema`: `$schema: schemaUrlField("publication")` first, then today's fields in today's order without `version` (`baseBranch`, `pullRequestUrl` and `failureReason` stay `optionalKey`, as phax writes them);
    - the types `PublicationFile` and `Publication` (without `$schema`);
    - `decodePublicationFile`, strict with `reportInput: true`;
    - `encodePublicationFile`.
    Remove `decodePublication`, `encodePublication` and the compile-time check.
- Create `tests/type/runFileShapes.ts`. Its header says it holds the compile-time agreement between run-file formats and the domain types they record. It holds the moved check: `Publication` is assignable to `PublicationRecord`, and `PublicationRecord` is assignable to `Publication`. Use the repo's existing type-test style in `tests/type/`.
- Create the frozen module `src/schemas/history/publication/pre-schema.ts`, importing only `effect`. It holds the version 1 shape with today's (non-strict) excess policy and its own literal sets for push and PR status. It exports `PublicationPreSchemaSchema`, the type `PublicationPreSchema` and `decodePublicationPreSchema`, under the same header-comment rules as phase-01's frozen module.
- Bridge: add `readPublicationFile: Reader<RunFileRead<Publication>>`, label `publication record`. Its pre-schema value is lifted by dropping `version`.
- Move every reader to `readPublicationFile`: `resolveRunInfo.ts` (live and archived runs), `findingPullRequest.ts`, and `resumePreflight.ts`. Each keeps today's outcome: the pull request URL, or null where it answered null on an unreadable file. In `publishRun.ts`, write `JSON.stringify(encodePublicationFile(withSchemaUrl("publication", record)), null, 2)` with no `version` in the value.
- Package: in `packages/schemas/src/formats/runFiles.ts` add `publicationFormat` (label `publication record`, no releases, the `next` current shape), `parsePublication`, `LatestPublication`, `toLatestPublication`, `PublicationShapes` and `PublicationShape`. Export them and both schemas from `packages/schemas/src/index.ts`, add the format to its format map, and add it to `FORMAT_DEFINITIONS` in `packages/schemas/build/jsonSchemas.ts` with excess `error`.
- Run `pnpm exec tsx scripts/schemas-check.ts --write`. It writes `packages/schemas/snapshots/publication/pre-schema.schema.json` and `next.schema.json`, the stamp, the lock line and the generated files. Then run it without `--write`.
- Corpus. `tests/behaviourCorpus/cases/formats/publication.json` holds:
    - accepted current cases setting every property path, including `baseBranch`, `pullRequestUrl` and `failureReason`;
    - one refused current case per constraint of the next snapshot, named `constraint <path> <keyword>` (for example `constraint pushStatus enum`, `constraint provider const` or whatever keyword the snapshot uses), including a `version` key refused as an additional property;
    - the pre-schema accepted case, refused case, and constraint cases.
    `tests/behaviourCorpus/cases/encode/publication.json` holds encode cases setting every property path. Add the id to `WRITTEN_FORMATS`.
- Registry: add a `publication` entry in `tests/helpers/property/formatRegistry.ts` (`phax: { read: readPublicationFile }`, a frozen pre-schema entry). Run `pnpm test:property:deep` once and record the seed and the result.
- Tables and coverage: `tests/unit/schemaUrl.test.ts`, `tests/type/schemasPackage.ts`, `tests/unit/schemasPackage/documents.ts`. `driveWriters` in `tests/integration/persistedProducer.test.ts` writes a publication.json through `publishRun`'s writer. README row: `Publication record` | `publication` | `<run folder>/publication.json` | `parsePublication` | `json/publication.schema.json`.
- Tests:
    - `tests/unit/schemas/stampedRunFiles.test.ts` gains a `publication` block with the spec's §6 before and after examples. It checks current, pre-schema, same facts, and a newer stamp. It also checks the spec's case: a publication stamped at the current stamp that also holds `"version": 1` is refused by the bridge, and the message names the file and `version`.
    - `tests/unit/schemasPackage/runFileFormats.test.ts` gains the publication parse and upgrade cases.
    - `tests/integration/stampedRunFiles.test.ts` gains: a run published to a fake remote writes publication.json starting with the publication `$schema` and no `version`, and `phax session-info <run> --json` answers its pull request URL; `phax session-info` on a run whose publication.json holds `"version": 1` answers the same URL.
    - Update `tests/unit/schemas/publication.test.ts` to the new names.
- Stop and say so in the handoff if any `src/` module beyond the two planned ones enters the closure, or if `decodePublicationFile` is named outside its module and the bridge.

### Planned files to create

- `src/schemas/history/publication/pre-schema.ts`
- `packages/schemas/snapshots/publication/pre-schema.schema.json`
- `packages/schemas/snapshots/publication/next.schema.json`
- `tests/behaviourCorpus/cases/formats/publication.json`
- `tests/behaviourCorpus/cases/encode/publication.json`
- `tests/type/runFileShapes.ts`

### Planned files to edit

- `src/schemas/publication.ts`
- `src/schemas/persisted.ts`
- `src/schemas/schemaUrl.ts`
- `src/schemas/release.ts`
- `src/app/publishRun.ts`
- `src/app/resolveRunInfo.ts`
- `src/app/findingPullRequest.ts`
- `src/app/resumePreflight.ts`
- `packages/schemas/src/formats/runFiles.ts`
- `packages/schemas/src/index.ts`
- `packages/schemas/build/jsonSchemas.ts`
- `packages/schemas/src/generated/index.ts`
- `packages/schemas/shipped-json.json`
- `packages/schemas/history.lock.json`
- `tests/unit/behaviourCorpus/coverage.test.ts`
- `tests/helpers/property/formatRegistry.ts`
- `tests/unit/schemaUrl.test.ts`
- `tests/type/schemasPackage.ts`
- `tests/unit/schemasPackage/documents.ts`
- `tests/integration/persistedProducer.test.ts`
- `tests/unit/schemas/stampedRunFiles.test.ts`
- `tests/unit/schemasPackage/runFileFormats.test.ts`
- `tests/integration/stampedRunFiles.test.ts`
- `tests/unit/schemas/publication.test.ts`
- `README.md`

### Optional files that may be edited

- `tests/behaviourCorpus/subjects.ts`
- `tests/behaviourCorpus/baseline/snapshot-digests.json`
- `tests/unit/schemasPackage/parity.test.ts`
- `tests/unit/schemasPackage/currentShapes.test.ts`
- `tests/unit/schemasPackage/jsonSchemas.test.ts`
- `tests/unit/schemasPackage/exports.test.ts`
- `tests/unit/schemasPackage/shippedJson.test.ts`
- `tests/unit/schemasPackage/preSchemaModules.test.ts`
- `tests/unit/schemasPackage/documents.test.ts`
- `tests/unit/site/schemas.test.ts`
- `tests/unit/property/persistedFormats.property.test.ts`
- `tests/unit/resolveRunInfo.test.ts`
- `tests/unit/resumePreflight.test.ts`
- `tests/integration/publishRun.test.ts`
- `tests/integration/findingPullRequest.test.ts`
- `tests/integration/findingPullRequestLocal.test.ts`
- `tests/integration/sessionInfo.test.ts`
- `tests/unit/cli/publishPr.test.ts`
- `tests/fixtures/codeLink/linkedRun.ts`
- `tests/integration/legacyRunRead.test.ts`
- `src/domain/publish/types.ts`
- `packages/schemas/README.md`

### Boundary contracts

Producer: `readPublicationFile` in the bridge, `RunFileRead<Publication>`. Consumers: `resolveRunInfo` (session-info and ls, live and archived), `findingPullRequest`, `resumePreflight`. Each takes `value.pullRequestUrl` whatever the shape. The writer, `publishRun`, encodes the `Publication` value under `withSchemaUrl("publication", …)`. Domain agreement: `Publication` and `PublicationRecord` are mutually assignable, checked in `tests/type/runFileShapes.ts`.

### Test strategy

- a publication.json stamped at the current stamp that also holds version 1 is refused by the bridge, naming the file and version — small · example · the PersistedReadError message · in-phase · ac-version-refused
- a run published to a fake remote writes publication.json starting with the publication $schema and no version — medium · example · the file's first key and currentSchemaUrl("publication") · in-phase · ac-run-files-stamped
- the writer's publication minus $schema equals the spec's before example minus version, and the bridge reads both examples to the same facts — small · example · the spec's §6 before and after documents · in-phase · ac-same-facts
- session-info answers the pull request URL of a run whose publication.json holds version 1 — medium · example · the URL the fixture's file records · in-phase · ac-reading-older-files
- the publication current shape accepts every property path and refuses each constraint at its path, and its pre-schema module accepts, refuses, and refuses each of its constraints — small · table · behaviour corpus cases against the next and pre-schema snapshots · in-phase · ac-corpus-coverage
- generated publication documents round-trip and phax's reader agrees with the package — small · property · the format registry, on a fixed seed · in-phase
- Publication and PublicationRecord stay mutually assignable — small · example · pnpm test:type compiling tests/type/runFileShapes.ts · in-phase
- parsePublication reads each shape by name and parseDocument identifies a stamped publication — small · example · the package's shape names and format id · in-phase · ac-package-files

### Implementation order

1. The current-shape module, the type test, the frozen module and the id
2. The bridge reader; the readers and the writer moved
3. The package format and exports; `pnpm exec tsx scripts/schemas-check.ts --write`
4. Corpus, encode cases and `WRITTEN_FORMATS`; the registry and the deep property run
5. Tables, persisted-producer coverage, README row and tests

### Excluded scope

- agent-binding.json, which publishRun also reads (phase-04).
- The docs pages (phase-10), apart from the README row.
- Editing `tests/unit/architecturalGuards.test.ts`.

### Verification

`pnpm exec tsx scripts/schemas-check.ts` passes, and the coverage test passes for `publication`. The spec's stamped-with-version publication is refused, naming `version`. A `git grep -n decodePublicationFile src/` names only `src/schemas/publication.ts` and `src/schemas/persisted.ts`, and `git grep -n decodePublication\b src/` names nothing.

### Expected handoff content

Give the exports of `src/schemas/publication.ts` and of its frozen module, `readPublicationFile`'s signature, the package exports added, each reader moved, and the corpus case names. Give the deep property run's seed and result, the `git grep` result, and whether any module beyond the two planned ones entered the closure (expected: none). Explain any deviation from the planned file lists.

### Commit subject

`feat(schemas): stamp publication.json`

### Commit body

publication.json is written with $schema and no version, read through the bridge by session-info, ls, the finding commands and resume preflight for any shape phax wrote, and published with its frozen pre-schema shape. Its current shape is strict, so a stamped file still carrying version is refused. The compile-time check against PublicationRecord moves to a type test.

---

## phase-04 — The agent-binding format and session-info's binding {#phase-04-agent-binding}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases. Medium effort because the phase repeats the pattern, although it moves more readers and changes a command answer.

agent-binding.json is written and patched with `$schema` and no `version`, read through the bridge by every command that shows or continues a phase's session, and published with its pre-schema shape. `phax session-info --json` answers the binding's recorded facts without `version` or `$schema`, whatever shape the file was read in.

### Detailed instructions

- Read the preamble, phase-01's handoff and phase-02's corrections, then:
    - phase-01's pattern (`src/schemas/persisted.ts`, `src/schemas/codeReviewSession.ts`, its frozen module, `packages/schemas/src/formats/runFiles.ts`);
    - `src/schemas/phaseAgentBinding.ts`, `src/app/agentBinding.ts`;
    - the binding's writer and readers: the `writeAgentBinding` call in `src/app/executePlan.ts` (around the `version: 1` literal), `src/app/publishRun.ts` (its binding read), `src/app/reviewCode.ts` (its binding read), `src/cli/definitions/sessionInfo.ts`, `src/cli/definitions/sessions.ts`, `src/cli/definitions/adjustPlan.ts`, `src/app/enterPhase.ts`, `src/app/archive.ts`.
- Register `agent-binding`: append it at the end of `FORMAT_IDS`.
- Rewrite `src/schemas/phaseAgentBinding.ts`. It imports only `effect`, `./providerId.js`, `./refusal/adapter.js`, `./strictString.js` and `./schemaUrl.js`. It exports:
    - `PhaseAgentBindingSchema`, today's fields without `version` (the in-memory binding, which `session-info`'s answer also uses);
    - `AgentBindingFileSchema = Schema.Struct({ $schema: schemaUrlField("agent-binding"), ...PhaseAgentBindingSchema.fields })`;
    - the types `PhaseAgentBinding` and `AgentBindingFile`;
    - `decodeAgentBindingFile`, strict with `reportInput: true`;
    - `encodeAgentBindingFile`.
    Remove `decodePhaseAgentBinding` and `encodePhaseAgentBinding`.
- Create the frozen module `src/schemas/history/agent-binding/pre-schema.ts`, importing only `effect`. It holds the version 1 shape with today's non-strict policy and its own literal sets: adapter, status, provider ids, and the `phase-NN` pattern written with `Schema.String.check` of a regex built inside the module. It exports `AgentBindingPreSchemaSchema`, the type `AgentBindingPreSchema` and `decodeAgentBindingPreSchema`.
- Bridge: add `readAgentBindingFile: Reader<RunFileRead<PhaseAgentBinding>>`, label `agent binding`. Its pre-schema value is lifted by dropping `version`.
- `src/app/agentBinding.ts` keeps its `node:fs` I/O (moving it to the port is a non-goal), but every decode goes through `readAgentBindingFile(filePath, parsed)`. Every write is `JSON.stringify(encodeAgentBindingFile(withSchemaUrl("agent-binding", binding)), null, 2)`. The two patches read any shape and write the current shape back. `readAgentBinding` keeps its `Result<PhaseAgentBinding, string>` answer, with the bridge's message on failure.
- Move `publishRun.ts`'s and `reviewCode.ts`'s binding decodes onto `readAgentBindingFile`, keeping each outcome. Drop `version: 1` from `executePlan.ts`'s `writeAgentBinding` value. The domain session types (`src/domain/session/*.ts`) keep importing the `PhaseAgentBinding` type, now without `version`. Fix any code that read `binding.version`.
- `src/cli/definitions/sessionInfo.ts`: `binding` and `debug.agentBinding` use `PhaseAgentBindingSchema`, so neither carries `version` nor `$schema`, whatever shape the file was read in. `debug.modelResolution` stays the raw text.
- Package: add `agentBindingFormat` (label `agent binding`), `parseAgentBinding`, `LatestAgentBinding`, `toLatestAgentBinding`, `AgentBindingShapes` and `AgentBindingShape` to `packages/schemas/src/formats/runFiles.ts`. Export them and both schemas from `packages/schemas/src/index.ts`, add the format to its format map, and add it to `FORMAT_DEFINITIONS` with excess `error`. Then run `pnpm exec tsx scripts/schemas-check.ts --write`, and then without `--write`.
- Corpus. `tests/behaviourCorpus/cases/formats/agent-binding.json` holds:
    - accepted current cases setting every property path, with `sessionId` and `sessionHandle` both null and both set;
    - refused current cases named `constraint <path> <keyword>`: `phaseId` pattern, `adapter` enum, `status` enum, `version` as an additional property, and each other constraint of the next snapshot;
    - the pre-schema accepted case, refused case and constraint cases.
    Add encode cases in `tests/behaviourCorpus/cases/encode/agent-binding.json` and add the id to `WRITTEN_FORMATS`.
- Registry entry with `phax: { read: readAgentBindingFile }` and a frozen pre-schema entry. Run `pnpm test:property:deep` once and record the seed and the result. Update the per-format tables (`tests/unit/schemaUrl.test.ts`, `tests/type/schemasPackage.ts`, `tests/unit/schemasPackage/documents.ts`). `driveWriters` writes an agent-binding.json through `writeAgentBinding`. README row: `Agent binding` | `agent-binding` | `<run folder>/<phase-id>/agent-binding.json` | `parseAgentBinding` | `json/agent-binding.schema.json`.
- Tests:
    - `tests/unit/schemas/stampedRunFiles.test.ts` gains an `agent-binding` block: current, pre-schema, same facts against the spec's examples, a stamped binding with `version` refused, and the spec's case of a binding stamped `https://docs.phax.run/schemas/agent-binding/<one minor above PHAX_RELEASE>.json`, refused with a message naming the file and saying it is newer than this phax (`PHAX_RELEASE`) and to upgrade phax.
    - `tests/unit/schemasPackage/runFileFormats.test.ts` gains the agent-binding cases.
    - `tests/integration/stampedRunFiles.test.ts` gains the spec's session-info case: `phax session-info <run> --json --debug`, once on a phase whose binding is stamped and once on another run's phase whose binding holds `"version": 1`. Neither answer's `binding` nor its `debug.agentBinding` has `version` or `$schema`, and both hold the binding's other recorded keys. It also checks that a run's phase-01/agent-binding.json starts with the agent-binding `$schema`.
    - Update `tests/unit/phaseAgentBinding.test.ts` and `tests/integration/sessionInfo.test.ts`.
- Stop and say so in the handoff if any module beyond the two planned ones enters the closure, or if `decodeAgentBindingFile` is named outside its module and the bridge.

### Planned files to create

- `src/schemas/history/agent-binding/pre-schema.ts`
- `packages/schemas/snapshots/agent-binding/pre-schema.schema.json`
- `packages/schemas/snapshots/agent-binding/next.schema.json`
- `tests/behaviourCorpus/cases/formats/agent-binding.json`
- `tests/behaviourCorpus/cases/encode/agent-binding.json`

### Planned files to edit

- `src/schemas/phaseAgentBinding.ts`
- `src/schemas/persisted.ts`
- `src/schemas/schemaUrl.ts`
- `src/schemas/release.ts`
- `src/app/agentBinding.ts`
- `src/app/executePlan.ts`
- `src/app/publishRun.ts`
- `src/app/reviewCode.ts`
- `src/cli/definitions/sessionInfo.ts`
- `packages/schemas/src/formats/runFiles.ts`
- `packages/schemas/src/index.ts`
- `packages/schemas/build/jsonSchemas.ts`
- `packages/schemas/src/generated/index.ts`
- `packages/schemas/shipped-json.json`
- `packages/schemas/history.lock.json`
- `tests/unit/behaviourCorpus/coverage.test.ts`
- `tests/helpers/property/formatRegistry.ts`
- `tests/unit/schemaUrl.test.ts`
- `tests/type/schemasPackage.ts`
- `tests/unit/schemasPackage/documents.ts`
- `tests/integration/persistedProducer.test.ts`
- `tests/unit/schemas/stampedRunFiles.test.ts`
- `tests/unit/schemasPackage/runFileFormats.test.ts`
- `tests/integration/stampedRunFiles.test.ts`
- `tests/unit/phaseAgentBinding.test.ts`
- `tests/integration/sessionInfo.test.ts`
- `README.md`

### Optional files that may be edited

- `src/app/enterPhase.ts`
- `src/app/archive.ts`
- `src/cli/definitions/sessions.ts`
- `src/cli/definitions/adjustPlan.ts`
- `src/domain/session/claude.ts`
- `src/domain/session/codex.ts`
- `src/domain/session/mistral.ts`
- `src/domain/session/types.ts`
- `tests/behaviourCorpus/subjects.ts`
- `tests/behaviourCorpus/baseline/snapshot-digests.json`
- `tests/unit/schemasPackage/parity.test.ts`
- `tests/unit/schemasPackage/currentShapes.test.ts`
- `tests/unit/schemasPackage/jsonSchemas.test.ts`
- `tests/unit/schemasPackage/exports.test.ts`
- `tests/unit/schemasPackage/shippedJson.test.ts`
- `tests/unit/schemasPackage/preSchemaModules.test.ts`
- `tests/unit/schemasPackage/documents.test.ts`
- `tests/unit/property/persistedFormats.property.test.ts`
- `tests/unit/schemas/identifierLabels.test.ts`
- `tests/unit/continueCommands.test.ts`
- `tests/unit/cli/enterPhase.test.ts`
- `tests/integration/enterPhase.test.ts`
- `tests/integration/archive.test.ts`
- `tests/integration/publishRun.test.ts`
- `tests/integration/reviewCode.test.ts`
- `tests/integration/adjustPlanCommand.test.ts`
- `tests/integration/executePlan.test.ts`
- `tests/integration/__snapshots__/executePlan.test.ts.snap`
- `tests/helpers/stoppedRunFixture.ts`
- `tests/helpers/heldRunFixture.ts`
- `tests/helpers/legacyRunFixture.ts`
- `packages/schemas/README.md`

### Boundary contracts

Producer: `readAgentBindingFile` in the bridge, `RunFileRead<PhaseAgentBinding>`, read through `src/app/agentBinding.ts`'s `readAgentBinding` by sessions, session-info, enter-phase and adjust-plan, and directly by publishRun and reviewCode. Consumers see the in-memory `PhaseAgentBinding`, with no `version` and no `$schema`. `phax session-info --json`'s `binding` and `debug.agentBinding` are that value, declared by `PhaseAgentBindingSchema`.

### Test strategy

- session-info --json --debug answers a stamped binding and a version 1 binding with neither version nor $schema in binding or debug.agentBinding, and every other recorded key kept — medium · example · the binding file's recorded keys minus version and $schema · in-phase · ac-session-info-binding
- an agent binding stamped one minor release above PHAX_RELEASE is refused, naming the file, newer than this phax, and upgrade — small · example · the bridge's newer-stamp message · in-phase · ac-newer-refused
- a run's phase agent-binding.json starts with the agent-binding $schema at its current stamp and has no version — medium · example · currentSchemaUrl("agent-binding") · in-phase · ac-run-files-stamped
- the written binding minus $schema equals the spec's before example minus version, and the bridge reads both examples to the same facts — small · example · the spec's §6 before and after documents · in-phase · ac-same-facts
- session-info answers the provider and model of a phase whose binding holds version 1 — medium · example · the fixture binding's provider and model · in-phase · ac-reading-older-files
- the agent-binding current shape accepts every property path and refuses each constraint at its path, and its pre-schema module accepts, refuses, and refuses each of its constraints — small · table · behaviour corpus cases against the next and pre-schema snapshots · in-phase · ac-corpus-coverage
- generated agent-binding documents round-trip and phax's reader agrees with the package — small · property · the format registry, on a fixed seed · in-phase
- parseAgentBinding reads each shape by name and parseDocument identifies a stamped binding — small · example · the package's shape names and format id · in-phase · ac-package-files

### Implementation order

1. The current-shape module, the frozen module and the id
2. The bridge reader; agentBinding.ts, publishRun, reviewCode and the executePlan writer
3. session-info's answer schema
4. The package format; `pnpm exec tsx scripts/schemas-check.ts --write`
5. Corpus, encode cases, registry and the deep property run
6. Tables, persisted-producer coverage, README row and tests

### Excluded scope

- Moving agent-binding.json's file I/O onto the FileSystem port (a spec non-goal).
- `debug.modelResolution`, which stays the raw file text.
- `phax records explain`, which keeps carrying the file as bytes.
- Editing `tests/unit/architecturalGuards.test.ts`.

### Verification

`pnpm exec tsx scripts/schemas-check.ts` passes, and the coverage test passes for `agent-binding`. The spec's session-info `jq` checks (`.binding.version` and `.debug.agentBinding.version` are null, and the first keys are adapter, cwd and effort) hold for a stamped binding and a version 1 binding. A `git grep -n decodeAgentBindingFile src/` names only the declaring module and the bridge, and `git grep -n decodePhaseAgentBinding src/` names nothing.

### Expected handoff content

Give the exports of `src/schemas/phaseAgentBinding.ts` and of its frozen module, `readAgentBindingFile`'s signature, every reader and writer moved, the corpus case names, the deep property run's seed and result, and the `git grep` results. Say whether any module beyond the two planned ones entered the closure (expected: none). Explain any deviation from the planned file lists.

### Commit subject

`feat(schemas): stamp agent-binding.json; session-info's binding drops version`

### Commit body

agent-binding.json is written and patched with $schema and no version, read through the bridge by sessions, session-info, enter-phase, adjust-plan, review-code and publishing, for any shape phax wrote, and published with its frozen pre-schema shape. phax session-info --json answers the binding's recorded facts without version or $schema.

---

## phase-05 — The model-resolution format {#phase-05-model-resolution}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases. High effort because the phase gives a schema to a file that has none, recovers its older shape from git history, and decouples its literal sets from the routing config.

model-resolution.json, today written with no schema at all, is written through a strict stamped schema with `$schema` first. Phase entry, enter-phase and stop closes read it only through the bridge's selection view, which serves both the current shape and the older shapes, with or without `route`. It is published with its pre-schema shape, and the package's upgrade gives `Unknown` for a route phax did not record.

### Detailed instructions

- Read the preamble, phase-01's handoff and phase-02's corrections, then:
    - phase-01's pattern;
    - `src/domain/routing/types.ts` (`RoutingResolution`, `RoutingRoute`, `ModelFamily`, `ThinkingLevel`, `Relationship`, `ProviderId`) and `src/domain/routing/resolve.ts`;
    - the writer in `src/app/executePlan.ts` (`resolvePhaseAgent`, `JSON.stringify(resolution, null, 2)`);
    - `src/app/interactiveFiles.ts` (`ModelResolutionSelectionSchema`, `readModelResolution`) and its callers in `src/app/enterPhase.ts`, `src/app/closeStop.ts` and `src/app/executePlan.ts`;
    - `src/cli/definitions/sessionInfo.ts` (raw text under `--debug`).
    Use `git log -p -- src/domain/routing/types.ts src/domain/routing/resolve.ts` to find the resolution's shape before `route` (before 0.45.0), and any key it held then.
- Register `model-resolution` at the end of `FORMAT_IDS`.
- Create `src/schemas/modelResolution.ts`, the current-shape module. It imports only `effect`, `./providerId.js` and `./schemaUrl.js`, and declares its own literal sets for model family, thinking level and relationship. It imports nothing from `modelRouting.ts`. It exports:
    - `ModelResolutionFileSchema`: `$schema` first, then `requested { model, family, effort }`, `selected { provider, family, thinking (optionalKey), concreteModel }`, `relationship`, `route` (the union of `{ kind: "direct" }` and `{ kind: "anchor", anchor { model, effort }, toAnchor, fromAnchor }`), `reason`, and `skippedForSecurity` (optionalKey, an array of `{ provider, reason }`). Keys stay in the order phax writes them.
    - the types `ModelResolutionFile` and `ModelResolution`;
    - `decodeModelResolutionFile`, strict;
    - `encodeModelResolutionFile`.
- Add to `tests/type/runFileShapes.ts`: `RoutingResolution` is assignable to `ModelResolution`, and each local literal set equals the domain's union (`ModelFamily`, `ThinkingLevel`, `Relationship`, `ProviderId`).
- Create the frozen module `src/schemas/history/model-resolution/pre-schema.ts`, importing only `effect`. It is a union of the shape with `route` (0.45.0 to this release) and the shape without it (before 0.45.0), with the literal sets those releases wrote and the excess policy that reads every file phax wrote. A file written by `JSON.stringify` had no schema, so accept the keys phax wrote and nothing it did not. It exports `ModelResolutionPreSchemaSchema`, the type `ModelResolutionPreSchema` and `decodeModelResolutionPreSchema`.
- Bridge: add `readModelResolutionFile: Reader<RunFileRead<ModelResolution, ModelResolutionPreSchema>>` (label `model resolution`, pre-schema never lifted). Also add `modelResolutionSelection(read)`, which returns `selected` from either shape.
- Writer: in `executePlan.ts`, write `JSON.stringify(encodeModelResolutionFile(withSchemaUrl("model-resolution", resolution)), null, 2)`. Readers: in `interactiveFiles.ts`, remove `ModelResolutionSelectionSchema`. `readModelResolution` reads through `readModelResolutionFile`, then `modelResolutionSelection`, and keeps its `PhaseModel` answer and its `FsError` naming the file. The callers in enterPhase, closeStop and executePlan stay unchanged.
- Package: add `modelResolutionFormat` (label `model resolution`), `parseModelResolution`, `LatestModelResolution` (with `route: RoutingRoute | Unknown`), `toLatestModelResolution` (a pre-0.45 resolution gets `route: Unknown`; otherwise drops `$schema` and keeps every fact), `ModelResolutionShapes` and `ModelResolutionShape`. Export them and both schemas, add the format to the format map, and add it to `FORMAT_DEFINITIONS` with excess `error`. Run `pnpm exec tsx scripts/schemas-check.ts --write`, then without `--write`.
- Corpus. `tests/behaviourCorpus/cases/formats/model-resolution.json` holds:
    - accepted current cases setting every property path: a `direct` route, an `anchor` route, `thinking` set and absent, `skippedForSecurity` set and absent;
    - refused current cases named `constraint <path> <keyword>` (for example `constraint relationship enum`, `constraint requested.family enum`, `constraint route.kind …`, and `version` as an additional property), one per constraint of the next snapshot;
    - pre-schema accepted cases with and without `route`, a refused case, and the pre-schema constraint cases.
    Add encode cases and add the id to `WRITTEN_FORMATS`.
- Registry entry with `phax: { read: readModelResolutionFile }` and a frozen pre-schema entry. Run `pnpm test:property:deep` once and record the seed and the result. Update the per-format tables. `driveWriters` writes a model-resolution.json through the phase-entry writer. README row: `Model resolution` | `model-resolution` | `<run folder>/<phase-id>/model-resolution.json` | `parseModelResolution` | `json/model-resolution.schema.json`.
- Tests:
    - `tests/unit/schemas/stampedRunFiles.test.ts` gains a `model-resolution` block: current, pre-schema with and without `route`, same facts against the spec's examples, `version` refused, and a newer stamp refused. A table checks that `modelResolutionSelection` gives the same provider, model and thinking for each shape.
    - `tests/unit/schemasPackage/runFileFormats.test.ts` checks that `toLatestModelResolution` of a pre-0.45 file has `route` `Unknown`.
    - `tests/integration/stampedRunFiles.test.ts` checks that a run's phase-01/model-resolution.json starts with the model-resolution `$schema` and has no `version`.
- Stop and say so in the handoff if any module beyond `src/schemas/modelResolution.ts` and its frozen module enters the closure, or if `decodeModelResolutionFile` is named outside its module and the bridge.

### Planned files to create

- `src/schemas/modelResolution.ts`
- `src/schemas/history/model-resolution/pre-schema.ts`
- `packages/schemas/snapshots/model-resolution/pre-schema.schema.json`
- `packages/schemas/snapshots/model-resolution/next.schema.json`
- `tests/behaviourCorpus/cases/formats/model-resolution.json`
- `tests/behaviourCorpus/cases/encode/model-resolution.json`

### Planned files to edit

- `src/schemas/persisted.ts`
- `src/schemas/schemaUrl.ts`
- `src/schemas/release.ts`
- `src/app/executePlan.ts`
- `src/app/interactiveFiles.ts`
- `packages/schemas/src/formats/runFiles.ts`
- `packages/schemas/src/index.ts`
- `packages/schemas/build/jsonSchemas.ts`
- `packages/schemas/src/generated/index.ts`
- `packages/schemas/shipped-json.json`
- `packages/schemas/history.lock.json`
- `tests/unit/behaviourCorpus/coverage.test.ts`
- `tests/helpers/property/formatRegistry.ts`
- `tests/unit/schemaUrl.test.ts`
- `tests/type/schemasPackage.ts`
- `tests/type/runFileShapes.ts`
- `tests/unit/schemasPackage/documents.ts`
- `tests/integration/persistedProducer.test.ts`
- `tests/unit/schemas/stampedRunFiles.test.ts`
- `tests/unit/schemasPackage/runFileFormats.test.ts`
- `tests/integration/stampedRunFiles.test.ts`
- `README.md`

### Optional files that may be edited

- `src/app/enterPhase.ts`
- `src/app/closeStop.ts`
- `tests/behaviourCorpus/subjects.ts`
- `tests/behaviourCorpus/baseline/snapshot-digests.json`
- `tests/unit/schemasPackage/parity.test.ts`
- `tests/unit/schemasPackage/currentShapes.test.ts`
- `tests/unit/schemasPackage/jsonSchemas.test.ts`
- `tests/unit/schemasPackage/exports.test.ts`
- `tests/unit/schemasPackage/shippedJson.test.ts`
- `tests/unit/schemasPackage/preSchemaModules.test.ts`
- `tests/unit/schemasPackage/documents.test.ts`
- `tests/unit/property/persistedFormats.property.test.ts`
- `tests/integration/enterPhase.test.ts`
- `tests/integration/enterPhaseStop.test.ts`
- `tests/integration/routing.test.ts`
- `tests/integration/executePlan.test.ts`
- `tests/integration/__snapshots__/executePlan.test.ts.snap`
- `tests/helpers/stoppedRunFixture.ts`
- `tests/helpers/heldRunFixture.ts`
- `tests/helpers/legacyRunFixture.ts`
- `tests/unit/continueCommands.test.ts`
- `packages/schemas/README.md`

### Boundary contracts

Producer: `readModelResolutionFile` and `modelResolutionSelection` in the bridge. Consumers: `readModelResolution` in `src/app/interactiveFiles.ts`, and through it phase entry, enter-phase and stop closes. Each needs only `selected.provider`, `selected.concreteModel` and `selected.thinking`, from any shape. Domain agreement: `RoutingResolution` encodes as `ModelResolution`, checked in `tests/type/runFileShapes.ts`.

### Test strategy

- a run's phase model-resolution.json starts with the model-resolution $schema at its current stamp and has no version — medium · example · currentSchemaUrl("model-resolution") · in-phase · ac-run-files-stamped
- the written resolution minus $schema equals the spec's before example, and the bridge reads both examples to the same facts — small · example · the spec's §6 before and after documents · in-phase · ac-same-facts
- the selection view gives the same provider, model and thinking for a current file, a pre-schema file with route and one without — small · table · the selected block of each fixture · in-phase · ac-reading-older-files
- toLatestModelResolution of a file without route gives route Unknown and keeps every other fact — small · example · the package's UNKNOWN and the fixture's facts · in-phase
- the model-resolution current shape accepts every property path and refuses each constraint at its path, and its pre-schema module accepts, refuses, and refuses each of its constraints — small · table · behaviour corpus cases against the next and pre-schema snapshots · in-phase · ac-corpus-coverage
- generated model-resolution documents round-trip and phax's reader agrees with the package — small · property · the format registry, on a fixed seed · in-phase
- RoutingResolution stays assignable to ModelResolution and the local literal sets equal the routing unions — small · example · pnpm test:type compiling tests/type/runFileShapes.ts · in-phase

### Implementation order

1. The current-shape module and the type agreement
2. The frozen module, from the git history of the resolution's shape
3. The bridge reader and the selection view; the writer and interactiveFiles
4. The package format; `pnpm exec tsx scripts/schemas-check.ts --write`
5. Corpus, encode cases, registry and the deep property run
6. Tables, persisted-producer coverage, README row and tests

### Excluded scope

- `phax agent resolve --json`, which keeps its answer without `$schema` (a spec non-goal).
- `phax session-info --debug`'s raw text, which now simply shows the `$schema`.
- Editing `tests/unit/architecturalGuards.test.ts`.

### Verification

`pnpm exec tsx scripts/schemas-check.ts` passes, and the coverage test passes for `model-resolution`. A pre-0.45 fixture without `route` still lets the phase-entry reader take its selection. `git grep -n 'JSON.stringify(resolution' src/` names nothing, and `git grep -n decodeModelResolutionFile src/` names only the declaring module and the bridge.

### Expected handoff content

Give the exports of `src/schemas/modelResolution.ts` and of its frozen module, the shape before 0.45.0 as read in git history (with the commit), `readModelResolutionFile`'s and `modelResolutionSelection`'s signatures, the corpus case names, the deep property run's seed and result, and the `git grep` results. Say whether any module beyond the two planned ones entered the closure (expected: none). Explain any deviation from the planned file lists.

### Commit subject

`feat(schemas): stamp model-resolution.json`

### Commit body

model-resolution.json, written until now as a bare JSON.stringify of the resolution, gets a strict stamped schema with $schema first and the literal sets declared in its own module. Phase entry, enter-phase and stop closes read its selection through the bridge from any shape, including files written before route. The package's upgrade gives route Unknown where it was not recorded.

---

## phase-06 — The global-file-reconciliation format {#phase-06-global-file-reconciliation}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases. Medium effort because the phase repeats the pattern, adding a two-shape frozen union and the 0.46 reading-command test.

global-file-reconciliation.json is written with `$schema`, read through the bridge by `phax plans overlap --landed`, adjust-plan and review-code for live and archived runs, and published with a pre-schema shape covering its two unversioned shapes. Older entries keep their `reviewCorrectedInPhases: []` lift, and a run started by phax 0.46 still reads in the reading commands.

### Detailed instructions

- Read the preamble, phase-01's handoff and phase-02's corrections, then:
    - phase-01's pattern;
    - `src/schemas/globalReconciliation.ts` (the current and legacy shapes, `decodeGlobalFileReconciliation`);
    - the writer `src/app/generateGlobalReconciliation.ts`;
    - the readers `src/app/analyzePlanOverlap.ts`, `src/app/adjustPlan.ts` and `src/app/reviewCode.ts`, plus `src/app/resolveLandedRun.ts` and `src/app/reviewHandoff.ts` (its written-file list);
    - `tests/helpers/legacyRunFixture.ts`.
- Register `global-file-reconciliation` at the end of `FORMAT_IDS`.
- Rewrite `src/schemas/globalReconciliation.ts` as the current-shape module, importing only `effect` and `./schemaUrl.js`. Update the header comment. It exports:
    - `GlobalFileReconciliationFileSchema`: `$schema` first, then `files`, `unplanned`, `missing` and `attentionPoints`, with today's current entry shape;
    - the types `GlobalFileReconciliationFile`, `GlobalFileReconciliation` and `GlobalFileEntry`;
    - `decodeGlobalFileReconciliationFile`, strict;
    - `encodeGlobalFileReconciliationFile`.
    Remove `decodeGlobalFileReconciliation` and the legacy schema from this module.
- Create the frozen module `src/schemas/history/global-file-reconciliation/pre-schema.ts`, importing only `effect`. It holds a union of both unversioned shapes: the shape after review corrections first, then the one before them (no `reviewCorrectedInPhases`, no `review-corrected` status), each with today's non-strict policy and its own literal sets. It exports `GlobalFileReconciliationPreSchemaSchema`, the type `GlobalFileReconciliationPreSchema` and `decodeGlobalFileReconciliationPreSchema`.
- Bridge: add `readGlobalFileReconciliationFile: Reader<RunFileRead<GlobalFileReconciliation>>`, label `global file reconciliation`. Its pre-schema value is lifted by giving every entry lacking `reviewCorrectedInPhases` an empty one, exactly as today.
- Writer: `generateGlobalReconciliation.ts` writes `JSON.stringify(encodeGlobalFileReconciliationFile(withSchemaUrl("global-file-reconciliation", global)), null, 2)`. Readers: `analyzePlanOverlap.ts`, `adjustPlan.ts` and `reviewCode.ts` read through the bridge and keep their messages' framing (`Failed to decode global-file-reconciliation.json at …`), with the bridge's message as the reason.
- Package: add `globalFileReconciliationFormat` (label `global file reconciliation`), `parseGlobalFileReconciliation`, `LatestGlobalFileReconciliation`, `toLatestGlobalFileReconciliation` (older entries get `reviewCorrectedInPhases: []`, as phax's reader does), `GlobalFileReconciliationShapes` and `GlobalFileReconciliationShape`. Export them and both schemas, add the format to the format map, and add it to `FORMAT_DEFINITIONS` with excess `error`. Run `pnpm exec tsx scripts/schemas-check.ts --write`, then without `--write`.
- Corpus. `tests/behaviourCorpus/cases/formats/global-file-reconciliation.json` holds:
    - accepted current cases setting every property path, including a `review-corrected` entry;
    - refused current cases named `constraint <path> <keyword>`, one per constraint of the next snapshot (for example `constraint files[].status enum`, `constraint files[].attention enum`, and `version` as an additional property);
    - pre-schema accepted cases of both shapes, a refused case, and the pre-schema constraint cases.
    Add encode cases and add the id to `WRITTEN_FORMATS`.
- Registry entry with `phax: { read: readGlobalFileReconciliationFile }` and a frozen pre-schema entry. The registry mirrors the `[]` lift: add a repair or an agreement note only if the property test asks for one, and record which. Run `pnpm test:property:deep` once and record the seed and the result. Update the per-format tables. `driveWriters` writes the file through `generateGlobalReconciliation`. README row: `Global file reconciliation` | `global-file-reconciliation` | `<run folder>/global-file-reconciliation.json` | `parseGlobalFileReconciliation` | `json/global-file-reconciliation.schema.json`.
- Tests in `tests/unit/schemas/stampedRunFiles.test.ts` (a `global-file-reconciliation` block):
    - current read;
    - both pre-schema shapes, the older one read with `reviewCorrectedInPhases: []` on each entry;
    - same facts against the spec's examples;
    - `version` refused;
    - a newer stamp refused.
    `tests/unit/schemasPackage/runFileFormats.test.ts` gets the same lift through the package.
- Tests in `tests/integration/stampedRunFiles.test.ts`:
    - `phax review-handoff <run> --json` gives the global-file-reconciliation.json written record a `format` equal to `currentSchemaUrl("global-file-reconciliation")`;
    - the spec's 0.46 case. Build a live run started by phax 0.46 (run-status stamped 0.33.0, through `tests/helpers/legacyRunFixture.ts`) whose publication.json and agent-binding.json hold `"version": 1`, whose model-resolution.json has no `route`, and whose global-file-reconciliation.json entries have no `reviewCorrectedInPhases`. Then `phax session-info <run> --json` answers the run's pull request URL and the phase's provider and model from the binding, and `phax plans overlap --landed <run> <plan>` answers the run's landed footprint, each entry read with `reviewCorrectedInPhases: []`.
    Update `tests/unit/globalReconciliation.test.ts` to the new names.
- Stop and say so in the handoff if any module beyond the two planned ones enters the closure, or if `decodeGlobalFileReconciliationFile` is named outside its module and the bridge.

### Planned files to create

- `src/schemas/history/global-file-reconciliation/pre-schema.ts`
- `packages/schemas/snapshots/global-file-reconciliation/pre-schema.schema.json`
- `packages/schemas/snapshots/global-file-reconciliation/next.schema.json`
- `tests/behaviourCorpus/cases/formats/global-file-reconciliation.json`
- `tests/behaviourCorpus/cases/encode/global-file-reconciliation.json`

### Planned files to edit

- `src/schemas/globalReconciliation.ts`
- `src/schemas/persisted.ts`
- `src/schemas/schemaUrl.ts`
- `src/schemas/release.ts`
- `src/app/generateGlobalReconciliation.ts`
- `src/app/analyzePlanOverlap.ts`
- `src/app/adjustPlan.ts`
- `src/app/reviewCode.ts`
- `packages/schemas/src/formats/runFiles.ts`
- `packages/schemas/src/index.ts`
- `packages/schemas/build/jsonSchemas.ts`
- `packages/schemas/src/generated/index.ts`
- `packages/schemas/shipped-json.json`
- `packages/schemas/history.lock.json`
- `tests/unit/behaviourCorpus/coverage.test.ts`
- `tests/helpers/property/formatRegistry.ts`
- `tests/unit/schemaUrl.test.ts`
- `tests/type/schemasPackage.ts`
- `tests/unit/schemasPackage/documents.ts`
- `tests/integration/persistedProducer.test.ts`
- `tests/unit/schemas/stampedRunFiles.test.ts`
- `tests/unit/schemasPackage/runFileFormats.test.ts`
- `tests/integration/stampedRunFiles.test.ts`
- `tests/unit/globalReconciliation.test.ts`
- `README.md`

### Optional files that may be edited

- `src/app/resolveLandedRun.ts`
- `src/app/reviewHandoff.ts`
- `src/domain/review/codeReviewWorklist.ts`
- `src/domain/reconciliation/global.ts`
- `tests/helpers/legacyRunFixture.ts`
- `tests/behaviourCorpus/subjects.ts`
- `tests/behaviourCorpus/baseline/snapshot-digests.json`
- `tests/unit/schemasPackage/parity.test.ts`
- `tests/unit/schemasPackage/currentShapes.test.ts`
- `tests/unit/schemasPackage/jsonSchemas.test.ts`
- `tests/unit/schemasPackage/exports.test.ts`
- `tests/unit/schemasPackage/shippedJson.test.ts`
- `tests/unit/schemasPackage/preSchemaModules.test.ts`
- `tests/unit/schemasPackage/documents.test.ts`
- `tests/unit/property/persistedFormats.property.test.ts`
- `tests/integration/generateGlobalReconciliation.test.ts`
- `tests/integration/analyzePlanOverlap.test.ts`
- `tests/integration/plansOverlapLanded.test.ts`
- `tests/integration/plansOverlapCommand.test.ts`
- `tests/integration/adjustPlan.test.ts`
- `tests/integration/adjustPlanCommand.test.ts`
- `tests/integration/reviewCode.test.ts`
- `tests/integration/reviewHandoff.test.ts`
- `tests/integration/reviewHandoffCommand.test.ts`
- `tests/integration/legacyRunRead.test.ts`
- `tests/integration/runCarriesCompletion.test.ts`
- `packages/schemas/README.md`

### Boundary contracts

Producer: `readGlobalFileReconciliationFile` in the bridge, `RunFileRead<GlobalFileReconciliation>`, with every entry carrying `reviewCorrectedInPhases` whatever the shape. Consumers: `analyzePlanOverlap` (`phax plans overlap --landed`, live or archived runs), `adjustPlan` and `reviewCode`. Writer: `generateGlobalReconciliation`, run by `phax review-handoff` and run completion.

### Test strategy

- review-handoff --json gives the global-file-reconciliation.json written record the file's $schema as its format — medium · smoke · currentSchemaUrl("global-file-reconciliation") · in-phase · ac-written-format
- a live run started by phax 0.46 reads in session-info (pull request URL, provider and model) and plans overlap --landed (its footprint, each entry with reviewCorrectedInPhases []) — medium · example · the fixture's recorded URL, provider, model and file list · in-phase · ac-reading-older-files
- an entry written before review corrections reads with reviewCorrectedInPhases [] through the bridge and the package alike — small · example · the fixture entry plus an empty reviewCorrectedInPhases · in-phase · ac-reading-older-files
- the written reconciliation minus $schema equals the spec's before example, and the run file starts with the format's $schema — small · example · the spec's §6 before and after documents · in-phase · ac-same-facts
- a run's global-file-reconciliation.json starts with its format's $schema at the current stamp and has no version — medium · example · currentSchemaUrl("global-file-reconciliation") · in-phase · ac-run-files-stamped
- the global-file-reconciliation current shape accepts every property path and refuses each constraint at its path, and its pre-schema module accepts both shapes, refuses, and refuses each of its constraints — small · table · behaviour corpus cases against the next and pre-schema snapshots · in-phase · ac-corpus-coverage
- generated global-file-reconciliation documents round-trip and phax's reader agrees with the package — small · property · the format registry, on a fixed seed · in-phase

### Implementation order

1. The current-shape module, the frozen union module and the id
2. The bridge reader with the lift; the writer and the three readers
3. The package format; `pnpm exec tsx scripts/schemas-check.ts --write`
4. Corpus, encode cases, registry and the deep property run
5. Tables, persisted-producer coverage, README row and tests, including the 0.46 run

### Excluded scope

- global-file-reconciliation.md and its rendering.
- phase-file-reconciliation, which is already stamped.
- Editing `tests/unit/architecturalGuards.test.ts`.

### Verification

`pnpm exec tsx scripts/schemas-check.ts` passes, and the coverage test passes for `global-file-reconciliation`. A 0.46 run fixture still answers in session-info and plans overlap --landed. `git grep -n decodeGlobalFileReconciliation src/` names only `decodeGlobalFileReconciliationFile` in the declaring module and the bridge.

### Expected handoff content

Give the exports of `src/schemas/globalReconciliation.ts` and of its frozen module, `readGlobalFileReconciliationFile`'s signature, every reader moved, the corpus case names, the deep property run's seed and result, any registry repair added, and the `git grep` result. Say whether any module beyond the two planned ones entered the closure (expected: none). Explain any deviation from the planned file lists.

### Commit subject

`feat(schemas): stamp global-file-reconciliation.json`

### Commit body

global-file-reconciliation.json is written with $schema, read through the bridge by plans overlap --landed, adjust-plan and review-code for live and archived runs, and published with a pre-schema shape covering its two unversioned shapes. Entries written before review corrections keep their reviewCorrectedInPhases [] lift, and a run started by 0.46 still reads in the reading commands.

---

## phase-07 — The config-snapshot format and the live-run refusal {#phase-07-config-snapshot}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases. High effort because the phase designs the live-run refusal that security.json reuses, and must prove that a refused resume writes nothing.

config-snapshot.json is written with `$schema` and no `version`, its layers still any JSON, and published with its pre-schema shape. `phax resume` reads it only in its current shape: a snapshot written before `$schema` is refused, naming the file and its pre-schema shape, and never lifted. The bridge gains the shared live-run refusal that security.json reuses in phase-09.

### Detailed instructions

- Read the preamble, phase-01's handoff and phase-02's corrections, then:
    - phase-01's pattern;
    - `src/schemas/configSnapshot.ts` and `src/app/configSnapshot.ts` (`takeConfigSnapshot`, `reloadConfigSnapshot`, `writeConfigSnapshot`, `readConfigSnapshot`);
    - `src/app/resume.ts`, `src/domain/config/profileOrigin.ts`;
    - `ConfigSnapshotUnreadableError` in `src/domain/errors.ts`, and the exit code it maps to;
    - `src/app/runStatusStore.ts` (the 0.47.0 legacy-run refusal);
    - `tests/integration/configSnapshotRun.test.ts`.
- Register `config-snapshot` at the end of `FORMAT_IDS`.
- Rewrite `src/schemas/configSnapshot.ts`, importing only `effect`, `./questions.js` and `./schemaUrl.js`. Its header says it is a published format whose layers stay any JSON until stamped-phax-json. It exports:
    - `ConfigSnapshotFileSchema`: `$schema` first, then `takenAt`, `sources`, `layers` (project: `Schema.Json`; each overlay: `Schema.NullOr(Schema.Json)`) and `reloads`, with no `version`;
    - the types `ConfigSnapshotFile` and `ConfigSnapshot`;
    - `decodeConfigSnapshotFile`, strict at the top level and in `sources` and `reloads`, with the layers' content unconstrained;
    - `encodeConfigSnapshotFile`.
    Remove `decodeConfigSnapshot` and `encodeConfigSnapshot`.
- Create the frozen module `src/schemas/history/config-snapshot/pre-schema.ts`, importing only `effect`. It holds the version 1 shape with today's strictness and its own timestamp check (a copy of what `TimestampSchema` accepts, declared locally). It exports `ConfigSnapshotPreSchemaSchema`, the type `ConfigSnapshotPreSchema` and `decodeConfigSnapshotPreSchema`.
- Bridge:
    - add `readConfigSnapshotFile: Reader<RunFileRead<ConfigSnapshot, ConfigSnapshotPreSchema>>`, label `config snapshot`, with the pre-schema value kept in its frozen type and never lifted;
    - add `currentShapeOnly(read, { file, format, label })`, generic over a pre-schema value that holds an integer `version`. It returns the current value, or a `PersistedReadError` whose message is exactly `<file>: a <label> written before $schema (pre-schema, version <n>) is read only as a record — finish this run with the phax that started it`.
    Document both in the header comment as the live-run pattern.
- `src/app/configSnapshot.ts`:
    - `takeConfigSnapshot` and `reloadConfigSnapshot` build values without `version`;
    - `writeConfigSnapshot` writes `encodeConfigSnapshotFile(withSchemaUrl("config-snapshot", snapshot))`;
    - `readConfigSnapshot` reads through `readConfigSnapshotFile`, then `currentShapeOnly`. Any failure, including a pre-schema refusal, is `ConfigSnapshotUnreadableError` carrying the bridge's message, before any write.
    Fix the type users in `resume.ts` and `profileOrigin.ts` only if the dropped `version` forces it.
- Package: add `configSnapshotFormat` (label `config snapshot`), `parseConfigSnapshot`, `LatestConfigSnapshot`, `toLatestConfigSnapshot` (drops `version` or `$schema`; the layers are kept as read), `ConfigSnapshotShapes` and `ConfigSnapshotShape`. Export them and both schemas, add the format to the format map, and add it to `FORMAT_DEFINITIONS` with excess `error`. Run `pnpm exec tsx scripts/schemas-check.ts --write`, then without `--write`.
- Corpus. `tests/behaviourCorpus/cases/formats/config-snapshot.json` holds:
    - accepted current cases setting every property path: overlays null and present, a project layer with a key no phax.json defines, and a reload;
    - refused current cases named `constraint <path> <keyword>`, one per constraint of the next snapshot (for example `constraint reloads[].changed type`, `constraint takenAt pattern` or `format`, `constraint sources.project minLength`, and `version` as an additional property);
    - the pre-schema accepted case, refused case and constraint cases.
    Add encode cases and add the id to `WRITTEN_FORMATS`.
- Registry: a `config-snapshot` entry with `phax: { read: readConfigSnapshotFile }`. Both readers read the pre-schema shape (the bridge reports it, and only `readConfigSnapshot` refuses it), so no agreement exception is expected. Add one only if the property test proves otherwise, and record why. Run `pnpm test:property:deep` once and record the seed and the result. Update the per-format tables. `driveWriters` writes the snapshot through `writeConfigSnapshot`. README row: `Config snapshot` | `config-snapshot` | `<run folder>/config-snapshot.json` | `parseConfigSnapshot` | `json/config-snapshot.schema.json`.
- Tests in `tests/unit/schemas/stampedRunFiles.test.ts` (a `config-snapshot` block):
    - the spec's layers case: a snapshot at the current stamp whose project layer holds a key no phax.json defines reads, and a copy whose `reloads[0].changed` is the string "yes" is refused at `reloads.0.changed`;
    - the pre-schema read reports `pre-schema`;
    - `currentShapeOnly` refuses it with the exact message;
    - same facts against the spec's examples;
    - `version` refused, and a newer stamp refused.
- Tests in `tests/integration/stampedRunFiles.test.ts`. The spec's resume case: a run at the current run-status stamp whose config-snapshot.json holds `"version": 1` and no `$schema`. `phax resume <run> --yes` exits 2 with the config snapshot unreadable error, naming the file and its pre-schema shape, and writes nothing: every file under the run folder and the worktree is byte-identical before and after. Also check that a run's config-snapshot.json, and one rewritten by `--reload-config`, start with the config-snapshot `$schema`. Update `tests/unit/configSnapshot.test.ts` and `tests/integration/configSnapshotRun.test.ts`.
- Stop and say so in the handoff if any module beyond the two planned ones enters the closure, or if `decodeConfigSnapshotFile` is named outside its module and the bridge.

### Planned files to create

- `src/schemas/history/config-snapshot/pre-schema.ts`
- `packages/schemas/snapshots/config-snapshot/pre-schema.schema.json`
- `packages/schemas/snapshots/config-snapshot/next.schema.json`
- `tests/behaviourCorpus/cases/formats/config-snapshot.json`
- `tests/behaviourCorpus/cases/encode/config-snapshot.json`

### Planned files to edit

- `src/schemas/configSnapshot.ts`
- `src/schemas/persisted.ts`
- `src/schemas/schemaUrl.ts`
- `src/schemas/release.ts`
- `src/app/configSnapshot.ts`
- `packages/schemas/src/formats/runFiles.ts`
- `packages/schemas/src/index.ts`
- `packages/schemas/build/jsonSchemas.ts`
- `packages/schemas/src/generated/index.ts`
- `packages/schemas/shipped-json.json`
- `packages/schemas/history.lock.json`
- `tests/unit/behaviourCorpus/coverage.test.ts`
- `tests/helpers/property/formatRegistry.ts`
- `tests/unit/schemaUrl.test.ts`
- `tests/type/schemasPackage.ts`
- `tests/unit/schemasPackage/documents.ts`
- `tests/integration/persistedProducer.test.ts`
- `tests/unit/schemas/stampedRunFiles.test.ts`
- `tests/unit/schemasPackage/runFileFormats.test.ts`
- `tests/integration/stampedRunFiles.test.ts`
- `tests/unit/configSnapshot.test.ts`
- `tests/integration/configSnapshotRun.test.ts`
- `README.md`

### Optional files that may be edited

- `src/app/resume.ts`
- `src/domain/config/profileOrigin.ts`
- `src/domain/errors.ts`
- `tests/behaviourCorpus/subjects.ts`
- `tests/behaviourCorpus/baseline/snapshot-digests.json`
- `tests/unit/schemasPackage/parity.test.ts`
- `tests/unit/schemasPackage/currentShapes.test.ts`
- `tests/unit/schemasPackage/jsonSchemas.test.ts`
- `tests/unit/schemasPackage/exports.test.ts`
- `tests/unit/schemasPackage/shippedJson.test.ts`
- `tests/unit/schemasPackage/preSchemaModules.test.ts`
- `tests/unit/schemasPackage/documents.test.ts`
- `tests/unit/property/persistedFormats.property.test.ts`
- `tests/unit/resume.test.ts`
- `tests/unit/cli/resume.test.ts`
- `tests/integration/resume.test.ts`
- `tests/integration/resumeGateProfile.test.ts`
- `tests/integration/legacyRunResumeRefused.test.ts`
- `tests/helpers/projectOnlyHarness.ts`
- `packages/schemas/README.md`

### Boundary contracts

Producer: `readConfigSnapshotFile` and `currentShapeOnly` in the bridge. `currentShapeOnly` is the live-run pattern: a pre-schema read of a format whose live readers take only the current shape becomes a `PersistedReadError` naming the file, `pre-schema` and the recorded version. Consumer: `readConfigSnapshot` in `src/app/configSnapshot.ts`, read by every `phax resume`, which maps any failure to `ConfigSnapshotUnreadableError` before it writes anything. phase-09 reuses `currentShapeOnly` for security.json.

### Test strategy

- a current-stamp snapshot whose project layer holds a key no phax.json defines reads, and one whose reloads[0].changed is "yes" is refused at reloads.0.changed — small · example · the bridge's result and the refusal's path · in-phase · ac-config-layers
- phax resume on a run whose config-snapshot.json holds version 1 and no $schema exits 2 with the config snapshot unreadable error naming the file and pre-schema, and writes nothing — medium · example · exit code, message, and the run folder's bytes before and after · in-phase · ac-resume-pre-schema-snapshot
- currentShapeOnly refuses a pre-schema read with the exact live-run sentence naming the file, the shape and the version — small · example · the sentence fixed in the preamble · in-phase
- a run's config-snapshot.json, and one rewritten by --reload-config, start with the config-snapshot $schema and have no version — medium · example · currentSchemaUrl("config-snapshot") · in-phase · ac-run-files-stamped
- the written snapshot minus $schema equals the spec's before example minus version — small · example · the spec's §6 before document · in-phase · ac-same-facts
- the config-snapshot current shape accepts every property path and refuses each constraint at its path, and its pre-schema module accepts, refuses, and refuses each of its constraints — small · table · behaviour corpus cases against the next and pre-schema snapshots · in-phase · ac-corpus-coverage
- generated config-snapshot documents round-trip and phax's reader agrees with the package — small · property · the format registry, on a fixed seed · in-phase

### Implementation order

1. The current-shape module, the frozen module and the id
2. The bridge reader and `currentShapeOnly`
3. The writer and the resume reader in src/app/configSnapshot.ts
4. The package format; `pnpm exec tsx scripts/schemas-check.ts --write`
5. Corpus, encode cases, registry and the deep property run
6. Tables, persisted-producer coverage, README row and tests

### Excluded scope

- Validating the content of the layers (it waits for stamped-phax-json).
- A lift of a pre-schema snapshot in a live run, or a second refusal of 0.46 runs.
- security.json (phases 08 and 09).
- Editing `tests/unit/architecturalGuards.test.ts`.

### Verification

`pnpm exec tsx scripts/schemas-check.ts` passes, and the coverage test passes for `config-snapshot`. The resume of a run with a version 1 snapshot exits 2 and leaves every byte unchanged. `git grep -n decodeConfigSnapshotFile src/` names only the declaring module and the bridge, and `git grep -n 'decodeConfigSnapshot\b' src/` names nothing.

### Expected handoff content

Give the exports of `src/schemas/configSnapshot.ts` and of its frozen module. Give the exact signatures of `readConfigSnapshotFile` and `currentShapeOnly`, and the refusal sentence as implemented (phase-09 reuses it for security.json). Give the corpus case names, the deep property run's seed and result, any agreement exception, and the `git grep` results. Say whether any module beyond the two planned ones entered the closure (expected: none). Explain any deviation from the planned file lists.

### Commit subject

`feat(schemas): stamp config-snapshot.json; resume refuses a pre-schema snapshot`

### Commit body

config-snapshot.json is written with $schema and no version, its layers still any JSON, and published with its frozen pre-schema shape. phax resume reads it only in its current shape: a snapshot written before $schema is refused by name and never lifted. The bridge gains currentShapeOnly, the shared refusal for a live-run reader.

---

## phase-08 — The security-posture format in the schemas package {#phase-08-security-posture-format}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases. High effort because the phase freezes five versions of a security record exactly and designs an upgrade that must never invent a fact.

`security-posture` is registered as a stamped format. Its current shape has `$schema` first, no `version`, and no `unrecorded` origin. Its frozen pre-schema module reads versions 1 to 5. It is published with `parseSecurityPosture` and a `toLatestSecurityPosture` that gives `Unknown` for every fact an older version did not record. `src/schemas/securityPosture.ts` stops importing `modelRouting.ts` and `securityConfig.ts`. phax's own writer and readers move in phase-09.

### Detailed instructions

- Read the preamble, phase-01's handoff, phase-02's corrections and phase-07's handoff (for `currentShapeOnly`), then:
    - `src/schemas/securityPosture.ts` (versions 1 to 5, `readSecurityPosture`, the `unrecorded` origin);
    - `src/schemas/modelRouting.ts` (`ProviderIdSchema`), `src/schemas/securityConfig.ts` (`NetworkProfileSchema`, `McpModeSchema`), `src/schemas/providerId.ts`;
    - `packages/schemas/src/formats/runDirectory.ts` (`toLatestRunStatus` with `UNKNOWN`) and `packages/schemas/src/shapes.ts` (`UNKNOWN`, `Unknown`);
    - `tests/integration/persistedProducer.test.ts` (`NEVER_WRITTEN` and the phase-handoff precedent comment).
    Use `git log -p -- src/schemas/securityPosture.ts` to confirm each version's literal sets.
- Register `security-posture` at the end of `FORMAT_IDS`.
- In `src/schemas/securityPosture.ts`:
    - replace the imports of `modelRouting.ts` and `securityConfig.ts`: take `ProviderIdSchema` from `./providerId.js`, and declare the network-profile and MCP-mode literal sets locally;
    - add `SecurityPostureFileSchema`: `$schema: schemaUrlField("security-posture")` first, then the version-5 fields without `version`, and an origin set without `unrecorded` (`global`, `profile`, `config`, `beforeGate:<step id>`);
    - add the types `SecurityPostureFile` and `SecurityPostureValue` (without `$schema`), and `decodeSecurityPostureFile`, strict.
    Export only what the package uses. Do not add the encoder or a bridge reader here: phase-09 adds them with their consumers. Leave today's `SecurityPosture` type, `decodeSecurityPosture`, `encodeSecurityPosture` and `readSecurityPosture`, with its lifts, untouched for phase-09 to remove. The module now imports only `effect`, `./providerId.js` and `./schemaUrl.js`.
- Add to `tests/type/runFileShapes.ts`: the local network-profile and MCP-mode literal sets equal those of `securityConfig.ts`, and the provider ids equal `modelRouting.ts`'s.
- Create the frozen module `src/schemas/history/security-posture/pre-schema.ts`, importing only `effect`. It holds versions 1 to 5 as a union keyed by `version`, each with the strictness today's decoder gives it (version 1 not strict, versions 2 to 5 strict) and the literal sets it wrote:
    - marks: `mcp-narrowed` only in version 5;
    - agent-command sources: `handoff` only in version 5;
    - origins: none in version 3, `global`/`profile`/`config`/`beforeGate:*` in versions 4 and 5, never `unrecorded`;
    - the provider, network-profile and MCP-mode sets of those releases.
    It exports `SecurityPosturePreSchemaSchema`, the type `SecurityPosturePreSchema` and `decodeSecurityPosturePreSchema`.
- Package: add `securityPostureFormat` (label `security posture`) and `parseSecurityPosture` to `packages/schemas/src/formats/runFiles.ts`. Add `LatestSecurityPosture`, a union where each fact an older version lacks may be `Unknown`. Add `toLatestSecurityPosture`, which drops `$schema` or `version` and gives `Unknown` for:
    - `protectedPaths` and `stop` in version 1;
    - `protectedPaths` in version 2;
    - each glob's `origin` in version 3.
    It never invents a value. Also add the types `SecurityPostureShapes` and `SecurityPostureShape`. Export them and both schemas, add the format to the format map, and add it to `FORMAT_DEFINITIONS` with excess `error`. Run `pnpm exec tsx scripts/schemas-check.ts --write`, then without `--write`.
- Corpus. `tests/behaviourCorpus/cases/formats/security-posture.json` holds:
    - accepted current cases setting every property path: `protectedPaths` null and set, a `beforeGate:<id>` origin, a closed `stop` with both turn kinds, every agent-command source including `handoff` and `partial`;
    - one refused current case per constraint of the next snapshot, named `constraint <path> <keyword>`. These include `constraint mode enum`, `constraint agentCommands[].source enum`, a glob origin `unrecorded` refused at its path (name it with the keyword the snapshot gives its origin constraint), and `version` as an additional property;
    - for the pre-schema module: an accepted case for each of versions 1 to 5, a refused case, and one refused case per constraint of the pre-schema snapshot.
    Add encode cases written through the format's Schema encoder (`Schema.encodeSync(SecurityPostureFileSchema)` in the test, not a phax export) and add the id to `WRITTEN_FORMATS`.
- Registry: a `security-posture` entry in `tests/helpers/property/formatRegistry.ts`. `write` is the Schema encoder, `parse` is `parseSecurityPosture`, and `phax` is `writeOnly` with the reason "phax's bridge reader lands in phase-09 of plan stamped-run-files". Add a frozen `pre-schema` entry. Run `pnpm test:property:deep` once and record the seed and the result.
- Persisted producer: add `"security-posture"` to `NEVER_WRITTEN` in `tests/integration/persistedProducer.test.ts`, with the comment "phax writes security.json stamped from phase-09 of plan stamped-run-files, which removes this entry". Update the per-format tables (`tests/unit/schemaUrl.test.ts`, `tests/type/schemasPackage.ts`, `tests/unit/schemasPackage/documents.ts`). README row: `Security posture` | `security-posture` | `<run folder>/<phase-id>/security.json` | `parseSecurityPosture` | `json/security-posture.schema.json`.
- Tests in `tests/unit/schemasPackage/runFileFormats.test.ts`:
    - the spec's package case: a security.json stamped at the current stamp parses as the current shape (`CURRENT_SHAPES["security-posture"]`), and a version 3 file without `$schema` parses as `pre-schema`, and `toLatestSecurityPosture` of it gives each protected glob an `Unknown` origin;
    - a table over versions 1 to 5 of which facts are `Unknown`;
    - all seven formats together: `parseDocument` identifies one stamped document of each as its format id, and the built package's JSON-schema list (`packages/schemas/shipped-json.json`) holds `json/<id>.schema.json` for each of the seven ids.
- Stop and say so in the handoff if any module beyond `src/schemas/securityPosture.ts` and its frozen module enters the closure. `modelRouting.ts` and `securityConfig.ts` must not. Also stop if `decodeSecurityPostureFile` is named outside its module and the bridge (here: only the package names it).

### Planned files to create

- `src/schemas/history/security-posture/pre-schema.ts`
- `packages/schemas/snapshots/security-posture/pre-schema.schema.json`
- `packages/schemas/snapshots/security-posture/next.schema.json`
- `tests/behaviourCorpus/cases/formats/security-posture.json`
- `tests/behaviourCorpus/cases/encode/security-posture.json`

### Planned files to edit

- `src/schemas/securityPosture.ts`
- `src/schemas/schemaUrl.ts`
- `src/schemas/release.ts`
- `packages/schemas/src/formats/runFiles.ts`
- `packages/schemas/src/index.ts`
- `packages/schemas/build/jsonSchemas.ts`
- `packages/schemas/src/generated/index.ts`
- `packages/schemas/shipped-json.json`
- `packages/schemas/history.lock.json`
- `tests/unit/behaviourCorpus/coverage.test.ts`
- `tests/helpers/property/formatRegistry.ts`
- `tests/unit/schemaUrl.test.ts`
- `tests/type/schemasPackage.ts`
- `tests/type/runFileShapes.ts`
- `tests/unit/schemasPackage/documents.ts`
- `tests/integration/persistedProducer.test.ts`
- `tests/unit/schemasPackage/runFileFormats.test.ts`
- `README.md`

### Optional files that may be edited

- `tests/behaviourCorpus/subjects.ts`
- `tests/behaviourCorpus/baseline/snapshot-digests.json`
- `tests/unit/schemasPackage/parity.test.ts`
- `tests/unit/schemasPackage/currentShapes.test.ts`
- `tests/unit/schemasPackage/jsonSchemas.test.ts`
- `tests/unit/schemasPackage/exports.test.ts`
- `tests/unit/schemasPackage/shippedJson.test.ts`
- `tests/unit/schemasPackage/preSchemaModules.test.ts`
- `tests/unit/schemasPackage/documents.test.ts`
- `tests/unit/schemasPackage/parseDocument.test.ts`
- `tests/unit/property/persistedFormats.property.test.ts`
- `tests/unit/security/posture.test.ts`
- `packages/schemas/README.md`

### Boundary contracts

Producer: `src/schemas/securityPosture.ts`'s `SecurityPostureFileSchema` and `decodeSecurityPostureFile`, and the frozen pre-schema module, published through `@lbdremy/phax-schemas` as `securityPostureFormat`, `parseSecurityPosture` and `toLatestSecurityPosture`. Consumers: auditors and the package's `parseDocument` now, and phax's bridge in phase-09. The current shape is the version-5 facts with `$schema` in place of `version`, and an origin is `global`, `profile`, `config` or `beforeGate:<step id>`.

### Test strategy

- parseSecurityPosture reads a stamped security.json as the current shape and a version 3 file as pre-schema, and toLatestSecurityPosture gives each of its globs an Unknown origin — small · example · CURRENT_SHAPES["security-posture"], "pre-schema" and UNKNOWN · in-phase · ac-package-parse
- toLatestSecurityPosture gives Unknown for stop before version 2, protectedPaths before version 3 and glob origins in version 3, and keeps every recorded fact — small · table · per-version expected Unknown fields · in-phase · ac-package-parse
- the current security-posture shape refuses a glob origin unrecorded at its path, and every other constraint by name — small · table · behaviour corpus cases named constraint <path> <keyword> against the next snapshot · in-phase · ac-unrecorded-refused
- the security-posture current shape accepts every property path, and the pre-schema module accepts each of versions 1 to 5, refuses, and refuses each of its constraints — small · table · behaviour corpus cases against the next and pre-schema snapshots · in-phase · ac-corpus-coverage
- parseDocument identifies one stamped document of each of the seven formats, and the package ships json/<id>.schema.json for each — small · table · the seven format ids and packages/schemas/shipped-json.json · in-phase · ac-package-files
- generated security-posture documents round-trip through the package — small · property · the format registry's write and parse, on a fixed seed · in-phase
- the local network-profile, MCP-mode and provider literal sets equal the config and routing ones — small · example · pnpm test:type compiling tests/type/runFileShapes.ts · in-phase

### Implementation order

1. Decouple securityPosture.ts's imports, and the type agreement
2. The stamped file schema and the id
3. The frozen versions 1 to 5 module, checked against git history
4. The package format and the Unknown upgrade; `pnpm exec tsx scripts/schemas-check.ts --write`
5. Corpus, encode cases, registry and the deep property run
6. NEVER_WRITTEN entry, tables, README row and package tests

### Excluded scope

- phax's writer of security.json, its bridge reader, the live-run refusal and the removal of the in-code lifts and `unrecorded` (phase-09).
- docs/security.md (phase-10).
- `phax security status`, which reads no security.json.
- Editing `tests/unit/architecturalGuards.test.ts`.

### Verification

`pnpm exec tsx scripts/schemas-check.ts` passes, and the coverage test passes for `security-posture` against both snapshots. `git grep -n -e modelRouting -e securityConfig src/schemas/securityPosture.ts` names nothing, and the closure check passes with only the fourteen pending modules beyond the allowlist.

### Expected handoff content

Give the exports added to `src/schemas/securityPosture.ts`, the frozen module's union and each version's literal sets (with the git commits that confirm them), and the package exports and `LatestSecurityPosture`. Give the corpus case names (including the `unrecorded` case's exact name), the deep property run's seed and result, and the `NEVER_WRITTEN` entry. State precisely what phase-09 must remove: the version-5 schema, `readSecurityPosture`, `decodeSecurityPosture`, `encodeSecurityPosture` and the V1 to V4 schemas. Say whether any module beyond the two planned ones entered the closure (expected: none). Explain any deviation from the planned file lists.

### Commit subject

`feat(schemas): publish the security-posture format`

### Commit body

security-posture joins @lbdremy/phax-schemas: a current shape with $schema first, no version and no unrecorded origin, and a frozen pre-schema module reading versions 1 to 5. parseSecurityPosture names the shape it read, and toLatestSecurityPosture gives Unknown for every fact an older version did not record. securityPosture.ts no longer imports the routing or security config schemas.

---

## phase-09 — phax writes and reads security.json stamped {#phase-09-security-posture-in-phax}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases. High effort because the phase changes how every live session's confinement is rebuilt, and must refuse rather than lift without weakening any reader.

phax writes every security.json with `$schema` and no `version`. Phase entry, `phax enter-phase`, continued sessions, stop closes, resumes and the final report read it only through the bridge and only in its current shape. A pre-schema security.json is refused by name: enter-phase refuses it with `Cannot rebuild the posture of phase …` and opens no session. The in-code version 1 to 4 lifts and the `unrecorded` origin leave phax.

### Detailed instructions

- Read the preamble, phase-07's handoff (`readConfigSnapshotFile`, `currentShapeOnly` and the refusal sentence) and phase-08's handoff (what to remove), then:
    - `src/schemas/securityPosture.ts`, `src/schemas/persisted.ts`;
    - `src/app/interactiveFiles.ts` (`readSecurityFile`, `writeSecurityFile`, `readPhasePosture`), `src/app/phasePosture.ts` (`version: 5`, the stop-keeping rewrite);
    - `src/app/finalReport.ts` (`readPostureOf`), `src/app/enterPhase.ts` (`readPhaseFacts`, `unreadable`), `src/app/closeStop.ts`, `src/app/executePlan.ts` (`applySecurityPosture`, the resume rewrite);
    - `src/domain/security/postureToPolicy.ts`.
- In `src/schemas/securityPosture.ts`, remove the version-5 `SecurityPostureSchema`, the V1 to V4 schemas and decoders, `readSecurityPosture`, `decodeSecurityPosture`, `encodeSecurityPosture` and the `unrecorded` comment. Export the in-memory `SecurityPosture` type as the current value without `$schema`; it replaces phase-08's `SecurityPostureValue` name, so pick one name and keep it everywhere. Add `encodeSecurityPostureFile`. The module keeps importing only `effect`, `./providerId.js` and `./schemaUrl.js`.
- Bridge: add `readSecurityPostureFile: Reader<RunFileRead<SecurityPosture, SecurityPosturePreSchema>>`, label `security posture`, with the pre-schema value kept in its frozen type and never lifted.
- `src/app/interactiveFiles.ts`:
    - `readSecurityFile` reads through `readSecurityPostureFile`, then `currentShapeOnly`, and keeps its `FsError` carrying the bridge's message. A version 4 file then reads `…/security.json: a security posture written before $schema (pre-schema, version 4) is read only as a record — finish this run with the phax that started it`, and enter-phase's `unreadable` wraps it into the spec's sentence ending `phax will not open its session unconfined.`;
    - `writeSecurityFile` writes `JSON.stringify(encodeSecurityPostureFile(withSchemaUrl("security-posture", posture)), null, 2)`.
    In `src/app/phasePosture.ts`, drop `version: 5`. `src/app/finalReport.ts`'s `readPostureOf` reads through the same bridge reader and `currentShapeOnly`, and reports `unreadable` with the bridge's first line as the violation. Remove `formatParseError` use there if it becomes unused. Fix any other user of the removed names (`closeStop.ts`, `executePlan.ts`, `postureToPolicy.ts`) only as the compiler asks.
- Remove `"security-posture"` and its comment from `NEVER_WRITTEN` in `tests/integration/persistedProducer.test.ts`, and make `driveWriters` write a security.json through `writeSecurityFile`. In `tests/helpers/property/formatRegistry.ts`, replace the `writeOnly` entry with `phax: { read: readSecurityPostureFile }` and `write` with `encodeSecurityPostureFile`. Run `pnpm test:property:deep` once and record the seed and the result.
- Update every test fixture that writes a security.json as a current file: drop `version`, add `$schema` through `currentSchemaUrl("security-posture")`, and turn an `unrecorded` origin into a recorded one. A fixture that means an older file stays without `$schema` and now expects the refusal. Start with `tests/unit/security/posture.test.ts` and the fixture helpers, and follow `pnpm test`.
- Tests in `tests/unit/schemas/stampedRunFiles.test.ts` (a `security-posture` block):
    - the spec's `unrecorded` case: a security.json at the current stamp whose first glob has origin `unrecorded` is refused by the bridge at `protectedPaths.globs.0.origin`;
    - a version 4 file reads as `pre-schema` and `currentShapeOnly` refuses it with the exact sentence;
    - same facts: the writer's posture minus `$schema` equals the spec's before example minus `version`;
    - a stamped posture with `version` is refused, and a newer stamp is refused.
- Tests in `tests/integration/stampedRunFiles.test.ts`:
    - a plan with one headless phase and a fake provider. After `phax run` enters phase-01, phase-01/security.json's first key is `$schema` with `currentSchemaUrl("security-posture")` and it has no `version`;
    - the spec's enter-phase case: a run whose phase-02/security.json holds `"version": 4` and no `$schema`. `phax enter-phase <run> phase-02` refuses with `Cannot rebuild the posture of phase "phase-02"`, naming the file and its pre-schema shape, and opens no session (the recording provider records no spawn);
    - the final report of a run whose phase security.json is pre-schema shows it unreadable, naming the shape.
    Update `tests/integration/finalReport.test.ts`.
- Finally, run `git grep -n -e decodeSecurityPostureFile -e decodeConfigSnapshotFile -e decodePublicationFile -e decodeCodeReviewSessionFile -e decodeAgentBindingFile -e decodeGlobalFileReconciliationFile -e decodeModelResolutionFile src/`. Each name must appear only in its declaring module and `src/schemas/persisted.ts`. Fix any other occurrence in the code, not in the guard. Also run `git grep -n -e readSecurityPosture -e unrecorded src/`; only expected occurrences may remain (none of `readSecurityPosture`).

### Planned files to create

- (none)

### Planned files to edit

- `src/schemas/securityPosture.ts`
- `src/schemas/persisted.ts`
- `src/app/interactiveFiles.ts`
- `src/app/phasePosture.ts`
- `src/app/finalReport.ts`
- `tests/integration/persistedProducer.test.ts`
- `tests/helpers/property/formatRegistry.ts`
- `tests/unit/security/posture.test.ts`
- `tests/unit/schemas/stampedRunFiles.test.ts`
- `tests/integration/stampedRunFiles.test.ts`
- `tests/integration/finalReport.test.ts`

### Optional files that may be edited

- `src/app/enterPhase.ts`
- `src/app/closeStop.ts`
- `src/app/executePlan.ts`
- `src/domain/security/postureToPolicy.ts`
- `src/cli/definitions/security.ts`
- `tests/type/runFileShapes.ts`
- `tests/unit/schemasPackage/runFileFormats.test.ts`
- `tests/unit/property/persistedFormats.property.test.ts`
- `tests/helpers/stoppedRunFixture.ts`
- `tests/helpers/heldRunFixture.ts`
- `tests/helpers/legacyRunFixture.ts`
- `tests/unit/continueCommands.test.ts`
- `tests/unit/cli/enterPhase.test.ts`
- `tests/integration/enterPhase.test.ts`
- `tests/integration/enterPhaseStop.test.ts`
- `tests/integration/closeStopNetwork.test.ts`
- `tests/integration/beforeGateProtectionSurfaces.test.ts`
- `tests/integration/protectedPathsAdditive.test.ts`
- `tests/integration/protectedPathsNativeRules.test.ts`
- `tests/integration/effectiveProtectedList.test.ts`
- `tests/integration/resumedSecurityJson.test.ts`
- `tests/integration/stopSecurityRecord.test.ts`
- `tests/integration/agentCommandGrants.test.ts`
- `tests/integration/handoffGrants.test.ts`
- `tests/integration/skillEditGrants.test.ts`
- `tests/integration/partialCommandsRun.test.ts`
- `tests/integration/declaredStopRun.test.ts`
- `tests/integration/heldStopClose.test.ts`
- `tests/integration/declaredStopClose.test.ts`
- `tests/integration/executePlan.test.ts`
- `tests/integration/__snapshots__/executePlan.test.ts.snap`
- `tests/integration/recordsExplain.test.ts`
- `tests/unit/security/effectiveProtectedList.test.ts`

### Boundary contracts

Producer: `readSecurityPostureFile` and `currentShapeOnly` in the bridge. Consumers: `readSecurityFile` and `readPhasePosture` in `src/app/interactiveFiles.ts`, and through them phase entry, `phax enter-phase`, continued sessions, stop closes and resume rewrites; `readPostureOf` in `src/app/finalReport.ts`. Each gets the current `SecurityPosture`, or a refusal naming the file, `pre-schema` and the recorded version, and never a lifted older posture. Writer: `writeSecurityFile`, at a fresh phase entry, a resume rewrite, the handoff turn and a stop close.

### Test strategy

- after phax run enters phase-01 with a fake provider, phase-01/security.json's first key is the security-posture $schema at its current stamp and it has no version — medium · smoke · currentSchemaUrl("security-posture") and the file's keys · in-phase · ac-security-stamped
- enter-phase on a phase whose security.json holds version 4 and no $schema refuses with Cannot rebuild the posture of phase "phase-02", naming the file and pre-schema, and starts no session — medium · example · the refusal sentence and the recording provider's empty spawn log · in-phase · ac-enter-pre-schema
- a security.json at the current stamp whose first glob has origin unrecorded is refused by the bridge at protectedPaths.globs.0.origin — small · example · the PersistedReadError's path · in-phase · ac-unrecorded-refused
- the written posture minus $schema equals the spec's before example minus version — small · example · the spec's §6 before document · in-phase · ac-same-facts
- every persisted file the producer drives, security.json included, starts with $schema at its format's current stamp and carries no version — medium · example · CURRENT_STAMPS per format · in-phase · ac-run-files-stamped
- the final report shows a pre-schema security.json as unreadable, naming its shape — medium · example · the report's Security section text · in-phase
- each of the seven decode…File names appears in src/ only in its declaring module and the bridge — small · example · git grep of src/ for the seven names, recorded in the handoff · in-phase · ac-bridge-guard
- generated security-posture documents round-trip and phax's reader agrees with the package — small · property · the format registry, on a fixed seed · in-phase

### Implementation order

1. The bridge reader and the encoder
2. Remove the version-5 schema and the lifts; rename the in-memory type
3. interactiveFiles, phasePosture and finalReport; the compiler's other callers
4. persisted-producer coverage and the registry's phax reader; the deep property run
5. Fixtures, then the unit and integration tests
6. The git grep checks

### Excluded scope

- A lift of an older security.json in a live run, or a second refusal for 0.46 runs.
- `phax records explain`, which keeps carrying security.json as bytes, and `phax security status`.
- Docs (phase-10).
- Editing `tests/unit/architecturalGuards.test.ts`.

### Verification

A run enters phase-01 and writes a stamped security.json. The spec's enter-phase refusal holds for a version 4 file. `git grep -n readSecurityPosture src/` names nothing. The seven-decoder `git grep` names only declaring modules and the bridge. The persisted-producer test covers `security-posture` with no `NEVER_WRITTEN` entry.

### Expected handoff content

Give `readSecurityPostureFile`'s signature, the final exports of `src/schemas/securityPosture.ts`, the in-memory type's name, the exact refusal sentence as enter-phase prints it, every reader and writer changed, the fixtures updated, and the deep property run's seed and result. Paste the output of both `git grep` checks. Say whether any module beyond the fourteen pending ones is in the closure (expected: none), so the operator's restore can move the fourteen into `CLOSURE_SRC_ALLOWLIST` and add the seven decoders to `BRIDGE_ONLY_DECODERS`. Explain any deviation from the planned file lists.

### Commit subject

`feat(security): write and read security.json as the stamped security-posture format`

### Commit body

phax writes security.json with $schema and no version, and reads it only through the bridge in its current shape: phase entry, enter-phase, continued sessions, stop closes, resumes and the final report refuse a pre-schema posture by name instead of lifting it, and enter-phase still says phax will not open the session unconfined. The in-code version 1 to 4 lifts and the unrecorded origin leave phax.

---

## phase-10 — Document the seven stamped run files {#phase-10-docs}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium

The documentation says what is now true. The README's persisted formats table lists all seven formats and its claim that every file phax writes starts with `$schema` holds. The 0.47.0 upgrade entry names the stamps, the dropped `version`, the package and the session-info binding. docs/security.md shows a stamped security.json an auditor can validate. docs/json-output.md says every file a run writes names its format in a written-file record. NEXT_STEPS.md ticks the work.

### Detailed instructions

- Read the spec's §6 and §11 (`docs/specs/2612100848-stamped-run-files.md`) and the handoffs of phases 01, 03 to 09 for the final export names (`parseSecurityPosture`, `toLatestSecurityPosture`, and the others) and the live-run refusal sentence.
- README.md `## Persisted formats`: phases 01 and 03 to 08 added the seven rows. Check that each names its id, location and parse function, and fix any that does not. Make the section's prose say, truthfully, that every file phax writes in a run folder starts with `$schema`, and that security.json and config-snapshot.json written before `$schema` are read only as records. Keep the table's column layout.
- docs/upgrading.md: amend the existing `### 0.47.0` entry; never add a new entry. Replace its 'security.json is version 5' and 'new agent-command source' lines with the stamped `security-posture` format. Add that:
    - the seven files are stamped (each id at 0.47.0) and their `version` key is gone;
    - an older `@lbdremy/phax-schemas` cannot read them, so upgrade the package to read 0.47.0 runs;
    - a run started by a 0.47.0 pre-release build before this change meets its unstamped security.json and config-snapshot.json as unreadable (finish it with that build, or start its plan again);
    - `phax session-info --json`'s `binding` and `debug.agentBinding` no longer carry `version`.
- docs/security.md 'Security Artifacts': replace the version 5 example with the spec's §6 after example, starting with `"$schema": "https://docs.phax.run/schemas/security-posture/0.47.0.json"`. Replace 'is version 5' with the security-posture format. Add the §11 reader's example: validate a security.json with `parseSecurityPosture` from `@lbdremy/phax-schemas`; a version 4 file from an older record parses as `pre-schema`, and `toLatestSecurityPosture` upgrades it without inventing a fact (Unknown where it recorded nothing). Say that phax itself refuses a pre-schema security.json in a live run, quoting the enter-phase refusal.
- docs/json-output.md: where written-file records are described, say that every file a run writes names its format, so `format` is the document's `$schema` for code-review-session.json and global-file-reconciliation.json too. Show the spec's two `jq` after-examples.
- NEXT_STEPS.md: tick `stamped-run-files` in wave A (`- [x]`) and point it at the spec and this plan by slug. Leave the other entries alone.
- Optionally update `packages/schemas/README.md` if it lists the package's formats or parse functions.
- Use only made-up names in examples (garden-sync, /work/garden, example.com). Name no command or script that does not exist.

### Planned files to create

- (none)

### Planned files to edit

- `README.md`
- `docs/upgrading.md`
- `docs/security.md`
- `docs/json-output.md`
- `NEXT_STEPS.md`

### Optional files that may be edited

- `packages/schemas/README.md`
- `tests/unit/readmePersistedFormats.test.ts`

### Test strategy

- the README's persisted formats table lists each of the seven ids once with its location, a real exported parse function and its JSON Schema file — small · example · tests/unit/readmePersistedFormats.test.ts against FORMAT_IDS and the package's exports · in-phase · ac-docs

### Implementation order

1. README.md table check and prose
2. docs/upgrading.md 0.47.0 entry
3. docs/security.md Security Artifacts
4. docs/json-output.md
5. NEXT_STEPS.md

### Excluded scope

- Any code change.
- A new docs/upgrading.md entry.
- `docs/cli/reference.md` and `phax.usage.kdl`: no command or flag changes.

### Verification

`tests/unit/readmePersistedFormats.test.ts` passes. The docs/security.md example decodes with the security-posture current shape: check it by pasting it into a scratch `parseSecurityPosture` call in the handoff, not in a committed file. The 0.47.0 entry holds each of the four statements the spec's ac-docs criterion names.

### Expected handoff content

List each page changed and the section edited. Quote the 0.47.0 entry's new lines and docs/security.md's new example. Confirm the example parses as the current shape, and name the NEXT_STEPS.md line ticked. Explain any deviation from the planned file lists.

### Commit subject

`docs: document the seven stamped run files`

### Commit body

The README's persisted formats table and prose, the 0.47.0 upgrade entry, docs/security.md's security artifacts and docs/json-output.md's written-file records now describe security-posture, config-snapshot, publication, code-review-session, agent-binding, global-file-reconciliation and model-resolution as stamped formats, read before $schema only as records where a live run would need a lift. NEXT_STEPS.md ticks stamped-run-files.
