---
status: Completed
source-spec: docs/specs/2612140829-stamped-phax-json.md
completes-spec: true
approved:
  date: 2026-12-14
  baseline: 7942e5a
---
# Stamped phax.json and its overlays

This plan makes phax.json and its two overlays into stamped formats of `@lbdremy/phax-schemas`. phax.json becomes `phax-config`. phax.local.json and the phax home's config.json become `phax-user-overlay`. Each layer names its published shape in `$schema`, stamped 0.48.0 through a `next` snapshot, and the integer `version` goes. Each has a frozen pre-schema module that reads the 0.47 shape. Each is published with a parse function and a JSON Schema, covered by the behaviour corpus and the parity check, and read by phax only through bridge readers in `src/schemas/persisted.ts`. Every config-loading command refuses a 0.47 layer with exit 2, before any other check, naming each such layer and `phax schema upgrade`. That command now stamps the older layers, changes only `$schema` and `version`, and no longer writes phax.schema.json or phax.user.schema.json. `phax init` writes a stamped phax.json. A resume on a snapshot that holds a 0.47 layer names `--reload-config`. Run folders no longer get a copy of phax.json.

The order follows the spec's §10. Every phase stays green:

1. phase-01: the `phax-config` format, complete: the shape move out of `src/schemas/phaxConfig.ts` into `src/schemas/phaxConfigFormat.ts`, the frozen module, snapshots, package, bridge readers, corpus and parity. loadConfig's project layer, the code link and the init wizard move onto the bridge.
2. phase-02: the `phax-user-overlay` format, complete. loadConfig's two overlays and `homeStateRoot` move onto the bridge.
3. phase-03: phax writes a stamped phax.json (`phax init` through the encoder, encode cases, `WRITTEN_FORMATS`), and every test fixture and the example project write stamped layers.
4. phases 04 and 05: an acceptance pair. phase-04 freezes the refusal criteria as tests, and phase-05 adds the older-shape refusals and the snapshot refusal.
5. phases 06 and 07: an acceptance pair. phase-06 freezes the `phax schema upgrade` and `phax init` criteria, and phase-07 implements them and removes the local editor schemas.
6. phase-08: the run folder's phax.json is no longer written.
7. phase-09: the docs.

Guard lifts. These are the operator's and are already in `tests/unit/architecturalGuards.test.ts` when the run starts; no phase edits that file.

- `CLOSURE_SRC_PENDING` lists exactly `src/domain/security/types.ts`, `src/schemas/assignments.ts`, `src/schemas/history/phax-config/pre-schema.ts`, `src/schemas/history/phax-user-overlay/pre-schema.ts`, `src/schemas/phaxConfigFormat.ts`, `src/schemas/recordsConfig.ts` and `src/schemas/securityConfig.ts`.
- `BridgePendingFormat` is exactly `"phax-config" | "phax-user-overlay"`.
- `CLOSURE_FORBIDDEN_FILES` does not change: `src/schemas/phaxConfig.ts` stays in it.
- After the merge, the restore adds `decodePhaxConfigFile` and `decodePhaxUserOverlayFile` to `BRIDGE_ONLY_DECODERS` and the seven modules to `CLOSURE_SRC_ALLOWLIST`.

Two things stop a phase, and the phase says so in its handoff:

- any other `src/` module would enter the schemas package closure;
- `decodePhaxConfigFile` or `decodePhaxUserOverlayFile` would be named anywhere in `src/` other than `src/schemas/phaxConfigFormat.ts` and `src/schemas/persisted.ts`.

The build gates every phase in a fixed way:

- `noUnusedLocals` and knip `--production --strict` (protected baseline): a phase adds only exports that production code or the schemas package uses by the end of that phase.
- Regenerated files change only through the repo's scripts, never by hand: `packages/schemas/snapshots/**`, `packages/schemas/history.lock.json`, `packages/schemas/src/generated/index.ts`, `packages/schemas/shipped-json.json`, `packages/schemas/json/**` and `CURRENT_STAMPS` in `src/schemas/release.ts` through `pnpm exec tsx scripts/schemas-check.ts --write`; `phax.usage.kdl` through `pnpm gen:usage-spec`; `docs/cli/reference.md` through `pnpm docs:cli`. `tests/behaviourCorpus/baseline/package-exports.json` is the one hand edit, and only for new export names.
- Protected files no phase edits: `.oxlintrc.json`, `.oxfmtrc.json`, `knip.json`, `knip-baseline.json`, `oxlint-baseline.json`, `tsconfig*.json`, `packages/schemas/tsconfig.build.json`, vitest configs, `tests/unit/architecturalGuards*.test.ts`, `.github/workflows/**`, `.github/rulesets/**`, `phax.json`, `phax.local.json`. New lint disables are refused, so tests use no unsafe type assertions.
- This repository's phax.json, phax.local.json, phax.schema.json, phax.user.schema.json and the operator's `~/.phax` are read by the installed phax 0.47 that drives the run. No phase edits or deletes them. No test decodes this repository's phax.json or reads `~/.phax`, `~/.claude`, `~/.codex`, `~/.vibe` or the global git config. Never run `pnpm dev schema upgrade` (it is in agentCommands) or any `pnpm dev` command against this checkout: from phase-07 the first would rewrite the protected phax.json, and from phase-05 the second refuses this checkout's 0.47-shaped config. Tests use a temporary PHAX_HOME, `tests/helpers/isolateGit.ts` and their own temporary repositories.
- Tests never name the opened release or a `next` shape literally. Stamps come from `PHAX_RELEASE`, `CURRENT_STAMPS` and `currentSchemaUrl`. Release-bound refusal wording in corpus cases uses `{package-version}` and `{older-than-release:0.48.0}`. Fixtures use made-up names: garden, example.garden-sync, /work/garden, /home/gardener.
- Each phase's handoff lists its corpus case names and every file it regenerated, with the command used.

## Gate profile

`standard`

## Required commands

- `pnpm exec tsx`
- `pnpm test:property:deep`
- `pnpm gen:usage-spec`
- `pnpm docs:cli`
- `git log`
- `git grep`
- `git mv`

Every command above is already in `security.agentCommands` of phax.json, so no security configuration change is needed. `pnpm exec tsx` runs `scripts/schemas-check.ts`: with `--write` it generates snapshots, stamps, lock lines and package outputs, and without it it checks them. `pnpm test:property:deep` runs the persisted-format properties once after each format is registered. `pnpm gen:usage-spec` and `pnpm docs:cli` regenerate `phax.usage.kdl` and `docs/cli/reference.md` once `phax init` and `phax schema upgrade` change. `git log` and `git grep` find the 0.47 shapes and check where decoders are named. `git mv` moves the two corpus subjects from `config/` to `formats/`.

## Technical arbitrations

- Bridge readers. `src/schemas/persisted.ts` adds `readPhaxConfigFile: Reader<RunFileRead<PhaxConfig, PhaxConfigPreSchema>>` (phase-01) and `readPhaxUserOverlayFile: Reader<RunFileRead<PhaxUserOverlay, PhaxUserOverlayPreSchema>>` (phase-02). Both are built on the existing `readRunFile`, with `fromPreSchema` the identity, so a pre-schema value stays in its frozen type and is never lifted by the bridge. For phax-config, a document whose `$schema` is absent, or is a string that does not start with `https://docs.phax.run/schemas/`, is classified as pre-schema. Any `https://docs.phax.run/schemas/` URL goes through readPersisted's ordinary checks: another format is refused, a newer stamp is refused naming the file and saying to upgrade phax, and the current shape decodes. For phax-user-overlay, only a document without `$schema` is pre-schema. phase-01 extends `readRunFile`'s spec with an optional classification hook if it needs one, and records what it chose.
- The code link reads `code` alone. phase-01 adds the bridge reader `readPhaxConfigCode(file, input)`. It applies the phax-config stamp classification (refusing a newer stamp or another format) and then decodes only the `code` key with `decodeCodeLinkDeclaration`, in either shape, so no other config problem blocks an approval (§5.17). The init wizard's read of an existing name uses `readPhaxConfigFile` and takes either shape; a failure gives no name, as today.
- A transitional read inside the run. In phases 01 to 04, loadConfig, `homeStateRoot` and the snapshot resolution accept a pre-schema layer, read by its frozen module, and use its value without `version` and `$schema`. This keeps every existing fixture green while phase-03 migrates the fixtures, and it lets the acceptance tests of phase-04 fail on their assertions. phase-05 replaces it with the older-shape refusal. Loss accepted: for four phases the run's code reads the older shape, which the shipped result never does. No release is cut in between.
- Order of checks (phase-05). loadConfig reads the raw JSON of the three layers. Before any refusal it runs today on raw JSON (`oracles`, name, gate-profile shape, `beforeGate`, pipes, partials, protected paths), it classifies each layer through the bridge. A newer stamp, another format, or a stamped layer refused by its current decoder fails with that layer's bridge error. Every pre-schema layer is then gathered into one older-shape refusal (exit 2) naming each one. Only then do today's raw refusals run.
- Refusal wording, settled here (§10 left these open; tests assert file paths, `version`, `phax schema upgrade`, `--reload-config` and the exit, never the full sentence). The older-shape refusal: `Configuration written for phax 0.47 or earlier is not read:`, then one indented line per layer, `<absolute path>: "version": <n>, and $schema "<value>" names no published format` (or `"version": <n>, and no $schema`, or `no $schema` for an overlay), then `Run \`phax schema upgrade\`, review the change and commit phax.json (see docs/upgrading.md).` The snapshot refusal (exit 2): `<snapshot path>: its <project|local overlay|global overlay> layer (<source>) was read in the 0.47 shape (<reason>). Run \`phax schema upgrade\`, commit, then \`phax resume <run> --reload-config\`.` The text `0.47` is the fixed pre-schema boundary and may be written in src/. Tests and corpus cases still take release values from the helpers.
- `phax schema upgrade` answer. Text: one `Upgraded <absolute path> to <schema URL>` line per rewritten layer, or `Every configuration layer is current`. `--json`: `{ kind: "upgraded" | "current", files: [{ path, format }], written: [...] }`, where `files` uses absolute paths and `written` holds the written-file records with each layer's `$schema` as `format`. A layer its frozen module refuses fails the command with exit 2, naming the file and the frozen module's first violation path (e.g. `gateProfiles.standard`), and writes no layer. A layer with a newer stamp fails the command with exit 2, naming the file and saying to upgrade phax, and writes no layer. Every layer is checked before any is written. Each write is atomic through the FileSystem port.
- How `phax schema upgrade` keeps the bytes (§10 left open). A pure domain function, `stampLayerText(text, schemaUrl)` in `src/domain/config/stampLayerText.ts`, scans the top-level JSON object with a small scanner that respects strings, escapes and nesting. It removes the top-level `$schema` and `version` members together with their separator: the comma that follows them, or the comma before them when the member is last. The whitespace before each removed member up to the previous line break also goes. It then inserts `"$schema": "<url>"` as the first member. When the first remaining member starts on its own line, the new member gets that member's indentation and a newline plus a comma. When the object is on one line, it is written as `{ "$schema": "<url>", ...`, and an object left empty becomes `{ "$schema": "<url>" }`. Every byte outside those spans is kept. Loss accepted: a comment-free JSON scanner of our own instead of a library, about a hundred lines, covered by example and property tests.
- Package exports (§10 left open), following the `parse<Format>` / `toLatest<Format>` pattern: `parsePhaxConfig`, `toLatestPhaxConfig`, `LatestPhaxConfig`, `PhaxConfigShapes`, `PhaxConfigShape`, `phaxConfigFormat`, `PhaxConfigFileSchema`, `PhaxConfigPreSchemaSchema`, and for the overlay `parsePhaxUserOverlay`, `toLatestPhaxUserOverlay`, `LatestPhaxUserOverlay`, `PhaxUserOverlayShapes`, `PhaxUserOverlayShape`, `phaxUserOverlayFormat`, `PhaxUserOverlayFileSchema`, `PhaxUserOverlayPreSchemaSchema`. Both format objects live in one new module, `packages/schemas/src/formats/configLayers.ts`. `toLatest…` drops `$schema` and `version` and keeps every other key.
- Field descriptions (§10 left open). The shapes move into `phaxConfigFormat.ts` with their `description` annotations, and the published `next` snapshot keeps whatever the snapshot renderer emits for them, so editors keep their hover help. If the equivalence judge or the parity check rejects a description, the phase drops that annotation from the schema and records it. It does not change the judge.
- `ResolvedConfig.raw` carries neither `$schema` nor `version` from phase-01 on. mergeConfigLayers stops copying both. Nothing reads them, and the run folder's copy that wrote them goes in phase-08.
- Encode cases and `WRITTEN_FORMATS` for phax-config land in phase-03 with `encodePhaxConfigFile`'s first writer (`phax init`), not in phase-01. Loss accepted: phase-01 does not register phax-config completely as the brief lists it, because knip refuses an encoder no production code calls. `phax-user-overlay` is never encoded, so it never joins `WRITTEN_FORMATS`.
- Two acceptance pairs. phase-04 freezes the older-shape refusal criteria (`ac-older-refused`, `ac-snapshot-older`) and phase-05 passes them. phase-06 freezes the upgrade and init criteria (`ac-upgrade-rewrites`, `ac-upgrade-outside-project`, `ac-upgrade-unreadable`, `ac-init-stamped`) and phase-07 passes them. Both acceptance test files drive the phax CLI as a process, each test in its own temporary repository and PHAX_HOME, so they need no stubs and fail on their assertions until the passing phase. The other criteria are in-phase tests: `ac-version-refused` and part of `ac-newer` already hold once phase-01 lands, so a frozen test of them could not fail first.

---

## phase-01 — The phax-config format and its bridge readers {#phase-01-phax-config-format}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief makes claude-opus-5-5 this run's default and asks for high effort on the formats. The phase designs the configuration layers' bridge classification and moves the shape across the package closure.

phax.json becomes the `phax-config` format: a current shape stamped through a `next` snapshot with `$schema` required and no `version`, and a frozen pre-schema module for the 0.47 shape. It is published in the schemas package, covered by the corpus and the parity check, and read by phax only through the bridge. loadConfig's project layer, the plan-approval code link and the init wizard move onto the bridge.

### Detailed instructions

- Read the preamble first. Then read: `src/schemas/phaxConfig.ts`; `src/schemas/persisted.ts` (`readPersisted`, `readRunFile`, `RunFileRead`, `readConfigSnapshotFile`, `currentSchemaUrl`, `withSchemaUrl`); `src/schemas/configSnapshot.ts` and `src/schemas/history/config-snapshot/pre-schema.ts` (the latest format registered with a pre-schema shape); `packages/schemas/src/formats/runFiles.ts`; `packages/schemas/src/shapes.ts`; `packages/schemas/build/jsonSchemas.ts`; `tests/behaviourCorpus/subjects.ts`; `tests/behaviourCorpus/cases/config/phax-config.json`; `tests/behaviourCorpus/cases/formats/config-snapshot.json` (the layout of current and pre-schema groups); `tests/unit/behaviourCorpus/coverage.test.ts`; `tests/helpers/property/formatRegistry.ts`; `tests/unit/site/schemas.test.ts`; `src/app/loadConfig.ts`; `src/app/codeLink.ts`; `src/app/initWizard.ts`; `src/domain/config/mergeLayers.ts`. Also read `docs/plans/archive/2612100942-stamped-run-files-plan.md` phase-07 (config-snapshot), which registered a format the same way.
- Shape move. Create `src/schemas/phaxConfigFormat.ts`. It imports only `effect`, `./securityConfig.js`, `./recordsConfig.js`, `./assignments.js`, `./architecture.js`, `./surface.js`, `./schemaUrl.js` and `./phaxPlan.js`, and never `phaxConfig.ts` or a domain module. Move into it, with their description annotations, every schema value the two layer shapes are built from (publish, brief, plan auditor, gate step, before-gate step, gate profile, effort, compliance and code review, authoring, the code-link declaration shape if the file shape needs it, …).
- It declares `PhaxConfigFileSchema = Schema.Struct({ $schema: schemaUrlField("phax-config"), …every other key PhaxConfigSchema has today… })` with no `version` key. It also declares the type `PhaxConfigFile`, the type `PhaxConfig` (`Omit<PhaxConfigFile, "$schema">`), `decodePhaxConfigFile` (`onExcessProperty: "error"`, `reportInput: true`, so a stamped document carrying `version` is refused at `version`) and `encodePhaxConfigFile`. Do not export the encoder yet: phase-03 adds its first writer.
- In the same module, move the overlay shape unchanged as `PhaxUserOverlaySchema`, with its type `PhaxUserOverlay` and `decodePhaxUserOverlay`, exactly as `phaxConfig.ts` has them today. phase-02 turns it into the stamped format.
- `src/schemas/phaxConfig.ts` keeps the resolution (ResolvedConfig and its Protection type, `resolve*`, defaults), `decodeCodeLinkDeclaration` and the editor-schema functions (`getPhaxConfigJsonSchema` now renders `PhaxConfigFileSchema`, and `getPhaxUserOverlayJsonSchema` renders the moved overlay schema). It imports the shapes from `phaxConfigFormat.ts`. `PhaxConfigSchema` and `decodePhaxConfig` leave it. Keep every exported type name other modules use as a type alias, so importers do not churn. Update the importers of the moved schema values so they import from `phaxConfigFormat.ts`, and list each one in the handoff.
- Frozen module. Create `src/schemas/history/phax-config/pre-schema.ts`. It imports only `effect`, declares its own literal sets, and has a header comment: the phax.json shape phax 0.47.x decodes, never edited, imported in phax only by `src/schemas/persisted.ts`. It is today's `PhaxConfigSchema`, copied with every sub-schema inlined: `version: Literal(1)` required, `$schema` optional and any string, and today's excess policy. Use `git log -p src/schemas/phaxConfig.ts` and the other moved modules at the last 0.47 commit to copy them exactly. It exports `PhaxConfigPreSchemaSchema`, the type `PhaxConfigPreSchema` and `decodePhaxConfigPreSchema`.
- Register the id. Append `phax-config` at the end of `FORMAT_IDS` in `src/schemas/schemaUrl.ts` (not `SCHEMA_BORN_FORMAT_IDS`) and extend the doc comment with the spec's slug.
- Bridge. In `src/schemas/persisted.ts`, add `readPhaxConfigFile: Reader<RunFileRead<PhaxConfig, PhaxConfigPreSchema>>` (label `phax.json`) with the classification the preamble's first arbitration sets. Also add `readPhaxConfigCode(file, input)`, which classifies the stamp the same way and decodes only `code` with `decodeCodeLinkDeclaration` in either shape. Extend the header comment with one paragraph on configuration layers.
- Consumers. `src/app/loadConfig.ts`: the project layer is read by `readPhaxConfigFile` where `decodePhaxConfig` is called today, after the existing raw refusals. A `pre-schema` read is used without `version` and `$schema`, the transitional read the preamble describes, with a comment naming phase-05. A bridge failure keeps today's config refusal exit and starts with the file. `src/app/codeLink.ts`: the approval reads `code` through `readPhaxConfigCode`, so a newer stamp is refused naming phax.json and saying to upgrade phax. `src/app/initWizard.ts`: the existing-name read uses `readPhaxConfigFile`, in either shape. `src/domain/config/mergeLayers.ts`: stop copying `version` and `$schema` into `ResolvedConfig.raw`, and drop them from the type.
- Package. Create `packages/schemas/src/formats/configLayers.ts` with a header comment saying it holds the configuration layers the stamped-phax-json spec registers. It defines `phaxConfigFormat = defineFormat<PhaxConfigShapes>({ id: "phax-config", label: "phax.json", preSchema: { schema, decode }, releases: [], current: { name: CURRENT_SHAPES["phax-config"], shape } })`. Also add `parsePhaxConfig`, `LatestPhaxConfig`, `toLatestPhaxConfig` (which drops `$schema` and `version`), `PhaxConfigShapes` and `PhaxConfigShape`. `defineFormat` must read `{"$schema": "./phax.schema.json", "version": 1, …}` as `pre-schema`: if `packages/schemas/src/shapes.ts` routes any `$schema` string to the current shape, extend it with a per-format rule saying that a `$schema` outside `https://docs.phax.run/schemas/` counts as pre-schema, used only by phax-config. Export everything and both schemas from `packages/schemas/src/index.ts`, add the format to its format map, and add the format to `FORMAT_DEFINITIONS` in `packages/schemas/build/jsonSchemas.ts` with excess `error`. Add the new export names to `tests/behaviourCorpus/baseline/package-exports.json` by hand.
- Run `pnpm exec tsx scripts/schemas-check.ts --write`. It writes `packages/schemas/snapshots/phax-config/next.schema.json` and `pre-schema.schema.json`, the `CURRENT_STAMPS` entry, the history.lock.json line, `packages/schemas/src/generated/index.ts`, `packages/schemas/shipped-json.json` and `packages/schemas/json/phax-config.schema.json`. Then run it without `--write` and make it pass.
- Corpus. Run `git mv tests/behaviourCorpus/cases/config/phax-config.json tests/behaviourCorpus/cases/formats/phax-config.json`, and change the subject in `tests/behaviourCorpus/subjects.ts` to `formats/phax-config`, read through the bridge reader and the package like `formats/config-snapshot`. The moved 0.47 cases become the pre-schema group unchanged, accepted and refused alike. Add one refused pre-schema case per constraint of the pre-schema snapshot if any is missing. Write the current group: accepted cases that together set every property path of the next snapshot (start from the spec's §6 after example), and one refused case per constraint, named exactly `constraint <path> <keyword>` and refused at that path. These include `constraint $schema required` with the `{older-than-release:0.48.0}` reading, `constraint version unexpected`, and a newer stamp refused with `{package-version}`. A rule JSON Schema cannot express carries `"jsonSchema": { "kind": "beyond", "rule": … }`. One it can express is fixed in the `next` shape instead. Make the parity check pass for both snapshots.
- Property registry: add a `phax-config` entry to `tests/helpers/property/formatRegistry.ts`, with `valid` derived from `PhaxConfigFileSchema` with `$schema` first, `parse` through `parsePhaxConfig`, `phax: { read: readPhaxConfigFile }`, and a frozen `pre-schema` entry. Leave `write` out until phase-03 adds the encoder, if the registry allows it; otherwise record what you did. Run `pnpm test:property:deep` once and record the seed and the result.
- Per-format tables: `tests/unit/schemaUrl.test.ts`, `tests/type/schemasPackage.ts`, `tests/unit/schemasPackage/documents.ts`, and `tests/unit/site/schemas.test.ts` (add `phax-config` to the formats first stamped after 0.17.0, with the release taken from `PHAX_RELEASE`). In `tests/integration/persistedProducer.test.ts`, put `phax-config` in `NEVER_WRITTEN` with a comment naming phase-03. Add a README `## Persisted formats` row: `phax.json` | `phax-config` | `phax.json` | `parsePhaxConfig` | `json/phax-config.schema.json`.
- Tests. Create `tests/unit/schemas/stampedConfigLayers.test.ts` with a phax-config block covering:
      - the spec's §6 after example reads as `current`;
      - the before example reads as `pre-schema`;
      - a current stamp carrying `version: 1` is refused, naming the file and `version`;
      - a stamp one minor above `PHAX_RELEASE` is refused as newer, saying to upgrade;
      - `readPhaxConfigCode` reads `code` in both shapes and refuses the newer stamp;
      - the `ac-same-keys` check: every accepted case of the pre-schema group (the 0.47 cases), given `currentSchemaUrl("phax-config")` and stripped of `version`, reads as current. Its resolved configuration, from the same pure merge and resolution loadConfig uses, deep-equals the one resolved from the frozen module's read of the original.
    Create `tests/unit/schemasPackage/configLayerFormats.test.ts`: `parsePhaxConfig` reads a stamped document at the current shape and the 0.47 document as `pre-schema`, `toLatestPhaxConfig` gives the same value for both, and `parseDocument` identifies the stamped one as `phax-config`. Create `tests/integration/stampedConfigLayers.test.ts`, which runs the CLI in a temporary repository and PHAX_HOME:
      - `phax validate` on a stamped phax.json that also holds `version` exits 2, naming phax.json and `version`;
      - `phax validate` on a phax.json stamped above `PHAX_RELEASE` refuses, naming phax.json and saying to upgrade phax;
      - `phax artifact approve <plan> --by operator` on that newer stamp refuses the same way, and phax.json stays byte for byte as before;
      - a process repository whose phax.json has the 0.47 shape with `code` gets its approval recorded with the code link's baseline. Reuse the harness of `tests/integration/codeLinkApproval.test.ts`.
    Update the tests that used `decodePhaxConfig` (`tests/integration/exampleProviders.test.ts`, `tests/unit/schemas.test.ts`, the config schema unit tests) to `readPhaxConfigFile` or `decodePhaxConfigFile` through its test-visible path, without type assertions.
- Stop and say so in the handoff if any module beyond `phaxConfigFormat.ts` and the frozen module (and the pending `securityConfig.ts`, `recordsConfig.ts`, `assignments.ts`, `src/domain/security/types.ts`) enters the closure. Also stop if `decodePhaxConfigFile` is named outside `phaxConfigFormat.ts` and the bridge.

### Planned files to create

- `src/schemas/phaxConfigFormat.ts`
- `src/schemas/history/phax-config/pre-schema.ts`
- `packages/schemas/src/formats/configLayers.ts`
- `packages/schemas/snapshots/phax-config/next.schema.json`
- `packages/schemas/snapshots/phax-config/pre-schema.schema.json`
- `packages/schemas/json/phax-config.schema.json`
- `tests/behaviourCorpus/cases/formats/phax-config.json`
- `tests/unit/schemas/stampedConfigLayers.test.ts`
- `tests/unit/schemasPackage/configLayerFormats.test.ts`
- `tests/integration/stampedConfigLayers.test.ts`

### Planned files to edit

- `src/schemas/phaxConfig.ts`
- `src/schemas/persisted.ts`
- `src/schemas/schemaUrl.ts`
- `src/schemas/release.ts`
- `src/app/loadConfig.ts`
- `src/app/codeLink.ts`
- `src/app/initWizard.ts`
- `src/domain/config/mergeLayers.ts`
- `packages/schemas/src/index.ts`
- `packages/schemas/build/jsonSchemas.ts`
- `packages/schemas/src/generated/index.ts`
- `packages/schemas/shipped-json.json`
- `packages/schemas/history.lock.json`
- `tests/behaviourCorpus/subjects.ts`
- `tests/behaviourCorpus/baseline/package-exports.json`
- `tests/helpers/property/formatRegistry.ts`
- `tests/unit/schemaUrl.test.ts`
- `tests/type/schemasPackage.ts`
- `tests/unit/schemasPackage/documents.ts`
- `tests/unit/site/schemas.test.ts`
- `tests/integration/persistedProducer.test.ts`
- `tests/integration/exampleProviders.test.ts`
- `tests/unit/schemas.test.ts`
- `README.md`

### Optional files that may be edited

- `tests/behaviourCorpus/cases/config/phax-config.json`
- `packages/schemas/src/shapes.ts`
- `packages/schemas/README.md`
- `tests/behaviourCorpus/corpus.ts`
- `tests/behaviourCorpus/baseline/snapshot-digests.json`
- `tests/unit/behaviourCorpus/coverage.test.ts`
- `tests/unit/schemasPackage/parity.test.ts`
- `tests/unit/schemasPackage/snapshotParity.test.ts`
- `tests/unit/schemasPackage/shapes.test.ts`
- `tests/unit/schemasPackage/exports.test.ts`
- `tests/unit/schemasPackage/jsonSchemas.test.ts`
- `tests/unit/schemasPackage/shippedJson.test.ts`
- `tests/unit/schemasPackage/preSchemaModules.test.ts`
- `tests/unit/schemasPackage/frozenHistory.test.ts`
- `tests/unit/schemasPackage/parseDocument.test.ts`
- `tests/unit/schemasPackage/currentShapes.test.ts`
- `tests/unit/property/persistedFormats.property.test.ts`
- `tests/unit/phaxConfigJsonSchema.test.ts`
- `tests/unit/mergeLayers.test.ts`
- `tests/unit/loadConfig.test.ts`
- `tests/unit/config/codeLink.test.ts`
- `tests/unit/schemas/publishConfig.test.ts`
- `tests/unit/schemas/briefConfig.test.ts`
- `tests/unit/schemas/planAuditorConfig.test.ts`
- `tests/unit/schemas/codeReviewConfig.test.ts`
- `tests/unit/schemas/complianceReviewConfig.test.ts`
- `tests/unit/schemas/assignments.test.ts`
- `tests/unit/recordsConfig.test.ts`
- `tests/unit/gateProfile.test.ts`
- `tests/integration/runFolder.test.ts`
- `tests/integration/initWizard.test.ts`
- `src/domain/init/buildConfig.ts`
- `src/domain/gate/gateProfile.ts`
- `src/domain/gate/gateSection.ts`
- `src/domain/gate/selectSteps.ts`
- `src/domain/gate/partialCommand.ts`
- `src/domain/brief/render.ts`
- `src/domain/decide/model.ts`
- `src/app/initProject.ts`
- `src/app/runFolder.ts`
- `src/cli/definitions/shared.ts`
- `src/schemas/securityConfig.ts`
- `src/schemas/recordsConfig.ts`
- `src/schemas/assignments.ts`

### Boundary contracts

Producer: the bridge, `src/schemas/persisted.ts`. Consumers: loadConfig (project layer), the code link and the init wizard. `readPhaxConfigFile(file, input)` returns `Result<RunFileRead<PhaxConfig, PhaxConfigPreSchema>, PersistedReadError>`, tagged `current` or `pre-schema`, and a failure's message starts with the file. `readPhaxConfigCode(file, input)` returns the `code` declaration in either shape, or fails on a newer stamp or another format. On the package side, `packages/schemas/src/formats/configLayers.ts` exports `phaxConfigFormat` and `parsePhaxConfig`, whose success names the shape it read. `src/schemas/phaxConfigFormat.ts` is in the package closure, and `src/schemas/phaxConfig.ts` never is.

### Test strategy

- a stamped phax.json reads as current, the 0.47 phax.json (local $schema, version 1) as pre-schema, a stamped one with version is refused at version, and one stamped above PHAX_RELEASE is refused as newer — small · example · the spec's §6 before and after documents and the bridge's PersistedReadError messages · in-phase · ac-version-refused
- every 0.47 accepted phax-config case, stamped and stripped of version, reads as current and resolves deep-equal to the frozen module's resolution of the original — small · metamorphic · the resolved configuration of the same case read by the frozen pre-schema module · in-phase · ac-same-keys
- phax validate refuses a stamped phax.json holding version with exit 2 naming phax.json and version — medium · smoke · exit code 2 and the refusal text · in-phase · ac-version-refused
- phax validate and phax artifact approve refuse a phax.json stamped above PHAX_RELEASE as newer than this phax, and leave it byte for byte — medium · smoke · refusal text naming phax.json and the running release, file bytes before and after · in-phase · ac-newer
- a plan approval on a process repository whose phax.json has the 0.47 shape still records the code link's baseline — medium · smoke · the approval record's code-link baseline · in-phase · ac-code-link-older
- the phax-config current shape accepts every property path and refuses each constraint at its path, and its pre-schema module accepts the 0.47 cases and refuses each of its constraints — small · table · behaviour corpus cases against the next and pre-schema snapshots, and the parity check · in-phase · ac-corpus
- parsePhaxConfig reads a stamped document at the current shape and the 0.47 one as pre-schema, and parseDocument identifies the stamped one as phax-config — small · example · the package's shape names and format id · in-phase · ac-package-shapes
- generated phax-config documents parse in the package and in phax's reader alike — small · property · the format registry's parse and phax reader, on a fixed seed · in-phase

### Implementation order

1. `src/schemas/phaxConfigFormat.ts` and the slimmed `src/schemas/phaxConfig.ts`, with importers updated
2. The frozen pre-schema module and the format id
3. The bridge readers `readPhaxConfigFile` and `readPhaxConfigCode`
4. loadConfig's project layer, the code link, the init wizard and mergeConfigLayers
5. The package format, exports and JSON-schema definition; `pnpm exec tsx scripts/schemas-check.ts --write`
6. The corpus move, its current and pre-schema groups, and parity
7. The registry entry and the deep property run
8. Per-format tables, README row and the unit, package and integration tests

### Excluded scope

- The phax-user-overlay format and the overlays' reads (phase-02).
- `encodePhaxConfigFile`, encode cases, `WRITTEN_FORMATS` and `phax init`'s stamped write (phase-03).
- The older-shape refusal and the snapshot refusal (phase-05).
- `phax schema upgrade` and removing the editor-schema functions (phase-07).
- Editing `tests/unit/architecturalGuards.test.ts` or this repository's phax.json.

### Verification

`pnpm exec tsx scripts/schemas-check.ts` passes, and the corpus coverage and parity tests pass for `phax-config`. The 0.47 cases resolve identically once stamped. `git grep -n decodePhaxConfigFile src/` names only `src/schemas/phaxConfigFormat.ts` and `src/schemas/persisted.ts`. `git grep -n decodePhaxConfig\b src/` finds nothing.

### Expected handoff content

Give:
- the exports of `src/schemas/phaxConfigFormat.ts`, the frozen module and `packages/schemas/src/formats/configLayers.ts`;
- the signatures of `readPhaxConfigFile` and `readPhaxConfigCode`;
- how the local-path `$schema` is classified as pre-schema in the bridge and in `defineFormat`;
- every importer moved to `phaxConfigFormat.ts`;
- where loadConfig keeps the transitional pre-schema read (phase-05 replaces it);
- every corpus case name, the lock line, every regenerated file with its command, and the deep property run's seed and result;
- the `git grep` results, and whether any module beyond the planned ones entered the closure.
Explain any deviation from the planned file lists. phase-02 repeats this pattern for the overlay.

### Commit subject

`feat(schemas): register phax.json as the stamped phax-config format`

### Commit body

phax.json's shape moves out of phaxConfig.ts into phaxConfigFormat.ts as the phax-config format: $schema required, no version, stamped through a next snapshot. Its 0.47 shape is frozen in a pre-schema module. The format is published in @lbdremy/phax-schemas (parsePhaxConfig, JSON Schemas) and covered by the behaviour corpus, which moves to formats/phax-config with current and pre-schema groups, and by the parity check. loadConfig's project layer, the plan-approval code link and the init wizard now read phax.json only through the bridge. A stamped phax.json carrying version, or one stamped newer than this phax, is refused.

---

## phase-02 — The phax-user-overlay format {#phase-02-phax-user-overlay-format}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief makes claude-opus-5-5 this run's default and asks for high effort on the formats. Frozen modules cannot be fixed after landing, so they must be exact the first time.

phax.local.json and the phax home's config.json become the `phax-user-overlay` format: a current shape stamped through a `next` snapshot with `$schema` required, and a frozen pre-schema module for the 0.47 overlay without `$schema`. It is published, covered by the corpus and the parity check, and read by phax only through the bridge, both by loadConfig's overlays and by `homeStateRoot`.

### Detailed instructions

- Read the preamble and phase-01's handoff. Repeat phase-01's pattern for the overlay, reading `src/schemas/phaxConfigFormat.ts`, the phax-config blocks of `src/schemas/persisted.ts` and `packages/schemas/src/formats/configLayers.ts`, and `tests/behaviourCorpus/cases/formats/phax-config.json`.
- In `src/schemas/phaxConfigFormat.ts`, replace the moved overlay schema with `PhaxUserOverlayFileSchema = Schema.Struct({ $schema: schemaUrlField("phax-user-overlay"), …the overlay keys of today… })`, the type `PhaxUserOverlayFile`, the type `PhaxUserOverlay` (`Omit<…, "$schema">`) and `decodePhaxUserOverlayFile` (`onExcessProperty: "error"`, `reportInput: true`). Remove `decodePhaxUserOverlay`. `getPhaxUserOverlayJsonSchema` in `phaxConfig.ts` renders the new schema until phase-07 removes it.
- Create the frozen module `src/schemas/history/phax-user-overlay/pre-schema.ts`. It imports only `effect`, declares its own literal sets, and has the same kind of header comment as phase-01's frozen module. It is the 0.47 overlay shape exactly, with `$schema` and `version` refused as unexpected keys, and exports `PhaxUserOverlayPreSchemaSchema`, the type `PhaxUserOverlayPreSchema` and `decodePhaxUserOverlayPreSchema`.
- Append `phax-user-overlay` to `FORMAT_IDS` after `phax-config`. In the bridge, add `readPhaxUserOverlayFile: Reader<RunFileRead<PhaxUserOverlay, PhaxUserOverlayPreSchema>>` (label `configuration overlay`). Only a document without `$schema` is pre-schema.
- Consumers. In `src/app/loadConfig.ts`, the local and global overlays are read by `readPhaxUserOverlayFile`, and `homeStateRoot` reads the global overlay the same way. A pre-schema read is used as is, the transitional read, with a comment naming phase-05. A bridge failure keeps today's exit and starts with the file. A newer stamp is refused naming the file and saying to upgrade phax.
- Package. In `packages/schemas/src/formats/configLayers.ts`, add `phaxUserOverlayFormat`, `parsePhaxUserOverlay`, `LatestPhaxUserOverlay`, `toLatestPhaxUserOverlay`, `PhaxUserOverlayShapes` and `PhaxUserOverlayShape`. Export them and both schemas from the index and add the format to its format map. Add the format to `FORMAT_DEFINITIONS` with excess `error`, and add the new names to `tests/behaviourCorpus/baseline/package-exports.json`. Run `pnpm exec tsx scripts/schemas-check.ts --write`, then run it without `--write` and make it pass.
- Corpus. Run `git mv tests/behaviourCorpus/cases/config/phax-user-overlay.json tests/behaviourCorpus/cases/formats/phax-user-overlay.json` and change the subject to `formats/phax-user-overlay`. The moved 0.47 cases become the pre-schema group, completed with one refused case per constraint of the pre-schema snapshot. The current group has accepted cases setting every property path, starting from the spec's §6 overlay after example. It also has one refused case per constraint, named `constraint <path> <keyword>`, including `constraint $schema required` with `{older-than-release:0.48.0}` and a newer stamp with `{package-version}`. There are no encode cases: phax never encodes an overlay. Make the parity check pass for both snapshots.
- Registry entry `phax-user-overlay` in `tests/helpers/property/formatRegistry.ts`, with a frozen `pre-schema` entry. Run `pnpm test:property:deep` and record the seed and the result. Per-format tables: `tests/unit/schemaUrl.test.ts`, `tests/type/schemasPackage.ts`, `tests/unit/schemasPackage/documents.ts`, `tests/unit/site/schemas.test.ts` (first stamped at `PHAX_RELEASE`), and `tests/integration/persistedProducer.test.ts` (`NEVER_WRITTEN`, with a comment saying phax edits overlay text and never encodes one). README `## Persisted formats` row: `Configuration overlay` | `phax-user-overlay` | `phax.local.json`, `<phax home>/config.json` | `parsePhaxUserOverlay` | `json/phax-user-overlay.schema.json`.
- Tests. Extend `tests/unit/schemas/stampedConfigLayers.test.ts` with a phax-user-overlay block:
      - the §6 after example reads as current, the before example as pre-schema;
      - an overlay with `$schema: "./x.json"` is refused;
      - a stamped overlay carrying `version` is refused at `version`;
      - a newer stamp is refused;
      - the `ac-same-keys` check over the pre-schema group's accepted cases, each merged over the same stamped project layer, gives resolved configurations deep-equal to the frozen reads.
    Extend `tests/unit/schemasPackage/configLayerFormats.test.ts` with `parsePhaxUserOverlay` on both shapes, and with `parseDocument` identifying a stamped overlay. Update `tests/unit/phaxUserOverlaySchema.test.ts` to the new names.
- Stop and say so if a module beyond the pending ones enters the closure, or if `decodePhaxUserOverlayFile` is named outside `phaxConfigFormat.ts` and the bridge.

### Planned files to create

- `src/schemas/history/phax-user-overlay/pre-schema.ts`
- `packages/schemas/snapshots/phax-user-overlay/next.schema.json`
- `packages/schemas/snapshots/phax-user-overlay/pre-schema.schema.json`
- `packages/schemas/json/phax-user-overlay.schema.json`
- `tests/behaviourCorpus/cases/formats/phax-user-overlay.json`

### Planned files to edit

- `src/schemas/phaxConfigFormat.ts`
- `src/schemas/phaxConfig.ts`
- `src/schemas/persisted.ts`
- `src/schemas/schemaUrl.ts`
- `src/schemas/release.ts`
- `src/app/loadConfig.ts`
- `packages/schemas/src/formats/configLayers.ts`
- `packages/schemas/src/index.ts`
- `packages/schemas/build/jsonSchemas.ts`
- `packages/schemas/src/generated/index.ts`
- `packages/schemas/shipped-json.json`
- `packages/schemas/history.lock.json`
- `tests/behaviourCorpus/subjects.ts`
- `tests/behaviourCorpus/baseline/package-exports.json`
- `tests/helpers/property/formatRegistry.ts`
- `tests/unit/schemaUrl.test.ts`
- `tests/type/schemasPackage.ts`
- `tests/unit/schemasPackage/documents.ts`
- `tests/unit/site/schemas.test.ts`
- `tests/integration/persistedProducer.test.ts`
- `tests/unit/schemas/stampedConfigLayers.test.ts`
- `tests/unit/schemasPackage/configLayerFormats.test.ts`
- `tests/unit/phaxUserOverlaySchema.test.ts`
- `README.md`

### Optional files that may be edited

- `tests/behaviourCorpus/cases/config/phax-user-overlay.json`
- `packages/schemas/src/shapes.ts`
- `packages/schemas/README.md`
- `tests/behaviourCorpus/baseline/snapshot-digests.json`
- `tests/unit/behaviourCorpus/coverage.test.ts`
- `tests/unit/schemasPackage/parity.test.ts`
- `tests/unit/schemasPackage/snapshotParity.test.ts`
- `tests/unit/schemasPackage/exports.test.ts`
- `tests/unit/schemasPackage/jsonSchemas.test.ts`
- `tests/unit/schemasPackage/shippedJson.test.ts`
- `tests/unit/schemasPackage/preSchemaModules.test.ts`
- `tests/unit/schemasPackage/frozenHistory.test.ts`
- `tests/unit/schemasPackage/parseDocument.test.ts`
- `tests/unit/property/persistedFormats.property.test.ts`
- `tests/unit/loadConfig.test.ts`
- `tests/unit/mergeLayers.test.ts`
- `tests/integration/loadConfigLayers.test.ts`
- `tests/integration/validateHome.test.ts`
- `src/domain/config/mergeLayers.ts`

### Boundary contracts

Producer: the bridge. Consumers: loadConfig's two overlays and `homeStateRoot`. `readPhaxUserOverlayFile(file, input)` returns `Result<RunFileRead<PhaxUserOverlay, PhaxUserOverlayPreSchema>, PersistedReadError>`, and a failure starts with the file. On the package side, `phaxUserOverlayFormat` and `parsePhaxUserOverlay` are exported from `packages/schemas/src/formats/configLayers.ts`.

### Test strategy

- a stamped overlay reads as current and one without $schema as pre-schema; a stamped overlay with version, one with a local $schema and one stamped above PHAX_RELEASE are refused — small · example · the spec's §6 overlay before and after documents and the bridge's PersistedReadError messages · in-phase · ac-package-shapes
- every 0.47 accepted overlay case, stamped, resolves deep-equal to the frozen module's resolution of the original when merged over the same project layer — small · metamorphic · the resolved configuration of the same case read by the frozen pre-schema module · in-phase · ac-same-keys
- the phax-user-overlay current shape accepts every property path and refuses each constraint at its path, and its pre-schema module accepts, refuses and refuses each of its constraints — small · table · behaviour corpus cases against the next and pre-schema snapshots, and the parity check · in-phase · ac-corpus
- parsePhaxUserOverlay reads each shape by name and parseDocument identifies a stamped overlay — small · example · the package's shape names and format id · in-phase · ac-package-shapes
- generated overlay documents parse in the package and in phax's reader alike — small · property · the format registry's parse and phax reader, on a fixed seed · in-phase

### Implementation order

1. The overlay's current shape in `phaxConfigFormat.ts`, the frozen module and the id
2. `readPhaxUserOverlayFile`, then loadConfig's overlays and `homeStateRoot`
3. The package format and exports; `pnpm exec tsx scripts/schemas-check.ts --write`
4. The corpus move, its groups and parity
5. The registry entry, the deep property run, per-format tables, README row and tests

### Excluded scope

- The older-shape refusal (phase-05).
- Any change to which keys an overlay accepts.
- providers.json, model-routing.json and telemetry.json in the phax home.

### Verification

`pnpm exec tsx scripts/schemas-check.ts` passes, and coverage and parity pass for `phax-user-overlay`. `git grep -n decodePhaxUserOverlay src/` names only `src/schemas/phaxConfigFormat.ts` and `src/schemas/persisted.ts`.

### Expected handoff content

Give:
- the exports added to `phaxConfigFormat.ts` and `configLayers.ts`;
- the signature of `readPhaxUserOverlayFile`;
- where loadConfig and `homeStateRoot` keep the transitional pre-schema read;
- every corpus case name, the lock line, every regenerated file with its command, and the deep property run's seed and result;
- the `git grep` results.
Explain any deviation from the planned file lists.

### Commit subject

`feat(schemas): register the configuration overlays as the phax-user-overlay format`

### Commit body

phax.local.json and the phax home's config.json become the phax-user-overlay format: $schema required, stamped through a next snapshot, with their 0.47 shape frozen in a pre-schema module. The format is published with parsePhaxUserOverlay and its JSON Schemas, covered by the corpus (moved to formats/phax-user-overlay) and the parity check, and read by loadConfig and homeStateRoot only through the bridge.

---

## phase-03 — phax init writes a stamped phax.json, and every fixture holds stamped layers {#phase-03-stamped-fixtures}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief makes claude-opus-5-5 this run's default. Medium effort because the work is mostly a mechanical but wide fixture migration.

Every configuration layer phax writes, and every one the test suite and the example project build, is stamped. `phax init` writes phax.json through `encodePhaxConfigFile`, with `$schema` first naming `phax-config` at the current stamp and no `version`. A run's config snapshot then holds layers that each name their format. Nothing yet refuses a 0.47 layer, so the suite stays green.

### Detailed instructions

- Read the preamble and the handoffs of phase-01 and phase-02.
- Writer. Export `encodePhaxConfigFile` from `src/schemas/phaxConfigFormat.ts`. `src/domain/init/buildPhaxConfig` (in `src/domain/init/buildConfig.ts`) builds the config value without `$schema` or `version`. `src/app/initProject.ts` and `src/app/initWizard.ts` write `JSON.stringify(encodePhaxConfigFile(withSchemaUrl("phax-config", config)), null, 2) + "\n"`, so `$schema` is the first key. Both still write phax.schema.json and phax.user.schema.json until phase-07. `InitResult.schemaReference` becomes `currentSchemaUrl("phax-config")`. The written-file record for phax.json then carries that URL as its `format`; if `written()` does not derive it, make it.
- Corpus. Write `tests/behaviourCorpus/cases/encode/phax-config.json` with encode cases that set every property path of the next snapshot. Add `phax-config` to `WRITTEN_FORMATS`, remove it from `NEVER_WRITTEN` in `tests/integration/persistedProducer.test.ts`, and make `driveWriters` run `phax init` so that phax-config is covered. Add `write` through `encodePhaxConfigFile` to its registry entry, and run `pnpm test:property:deep`.
- Fixture helper. Create `tests/helpers/configLayers.ts` exporting `stampedPhaxJson(config)` and `stampedOverlay(overlay)`. Each returns the object with `$schema: currentSchemaUrl(<format>)` first and no `version`, typed against `PhaxConfig` / `PhaxUserOverlay` without assertions.
- Migrate every fixture. Find with `git grep -n -e '"version": 1' -e 'version: 1' -e 'phax.schema.json' tests/` every place a test or helper writes a phax.json, phax.local.json or phax home config.json, or a config-snapshot layer that a resume resolves. Rewrite each one to use the helper (or `currentSchemaUrl` inline in a JSON template) without `version`. Leave alone the `version` keys of other formats and every behaviour-corpus case except as phase-01 and phase-02 set them. Do not touch the pre-schema groups. Tests that deliberately build a 0.47 layer stay 0.47 and get a comment saying so. Rerun the grep until it shows only those.
- Static files. `examples/hello-world/phax.json` gets the published phax-config URL as its first key, written literally because it is an example, not a test, and loses `version`. Its test in `tests/integration/exampleProviders.test.ts` asserts that it reads as `current`. `tests/e2e/fixtures/minimal-repo/phax.json` loses `version`, and `tests/e2e/helpers/tempEnv.ts` sets its `$schema` from `currentSchemaUrl` when it copies the fixture, so no test file names the release.
- Snapshot layers. Add to `tests/integration/stampedConfigLayers.test.ts` the `ac-snapshot-names` test. `phax run --plan <plan>` with a stamped phax.json and phax.local.json and a fake provider writes a config-snapshot.json whose `$schema` is `currentSchemaUrl("config-snapshot")`, whose project and localOverlay layers carry their formats' current URLs, and whose globalOverlay is null. `parseDocument` from `packages/schemas/src/index.ts` identifies each non-null layer by its format id. Reuse the harness of `tests/integration/configSnapshotRun.test.ts`. Also add an init test: `phax init --yes --json` in an empty repository writes phax.json whose first key is `$schema` with `currentSchemaUrl("phax-config")` and no `version`, its written record for phax.json has that `format`, and `phax validate` exits 0.
- Do not edit this repository's phax.json, phax.local.json, phax.schema.json or phax.user.schema.json.

### Planned files to create

- `tests/helpers/configLayers.ts`
- `tests/behaviourCorpus/cases/encode/phax-config.json`

### Planned files to edit

- `src/schemas/phaxConfigFormat.ts`
- `src/domain/init/buildConfig.ts`
- `src/app/initProject.ts`
- `src/app/initWizard.ts`
- `tests/unit/behaviourCorpus/coverage.test.ts`
- `tests/integration/persistedProducer.test.ts`
- `tests/helpers/property/formatRegistry.ts`
- `tests/integration/stampedConfigLayers.test.ts`
- `tests/integration/exampleProviders.test.ts`
- `examples/hello-world/phax.json`
- `tests/e2e/fixtures/minimal-repo/phax.json`
- `tests/e2e/helpers/tempEnv.ts`
- `tests/helpers/beforeGateRun.ts`
- `tests/helpers/recordedRunFixture.ts`
- `tests/helpers/recordingProviders.ts`
- `tests/helpers/heldRunFixture.ts`
- `tests/helpers/projectOnlyHarness.ts`
- `tests/integration/helpers/preflightRepo.ts`
- `tests/integration/helpers/lsScopeFixture.ts`
- `tests/integration/helpers/pruneRepo.ts`
- `tests/integration/helpers/confirmRunFixture.ts`
- `tests/fixtures/codeLink/linkedProject.ts`
- `tests/fixtures/records/branchTipRepos.ts`
- `tests/fixtures/run/runCommandsRepo.ts`
- `tests/unit/buildConfig.test.ts`
- `tests/unit/initProject.test.ts`
- `tests/integration/initCommand.test.ts`
- `tests/integration/initWizard.test.ts`
- `tests/unit/loadConfig.test.ts`
- `tests/integration/loadConfigLayers.test.ts`
- `tests/unit/cli/validate.test.ts`
- `tests/integration/executePlan.test.ts`
- `tests/integration/configSnapshotRun.test.ts`
- `tests/unit/configSnapshot.test.ts`

### Optional files that may be edited

- `src/cli/definitions/init.ts`
- `src/cli/commandLibrary/contract/index.ts`
- `src/schemas/persisted.ts`
- `tests/helpers/stoppedRunFixture.ts`
- `tests/helpers/decideVerdictsHarness.ts`
- `tests/helpers/reviseHarness.ts`
- `tests/helpers/vibe3Fixtures.ts`
- `tests/helpers/legacyRunFixture.ts`
- `tests/helpers/isolatePhaxHome.ts`
- `tests/fixtures/artifact/stdinDocumentsRepo.ts`
- `tests/fixtures/codeLink/linkedRun.ts`
- `tests/fixtures/findings/findingRunRepo.ts`
- `tests/fixtures/findings/fateRunRepo.ts`
- `tests/fixtures/findings/prRunRepo.ts`
- `tests/fixtures/records/jsonContractsRepo.ts`
- `tests/unit/cli/init.test.ts`
- `tests/unit/cli/ls.test.ts`
- `tests/unit/cli/resume.test.ts`
- `tests/unit/cli/run.test.ts`
- `tests/unit/resume.test.ts`
- `tests/unit/resumePreflight.test.ts`
- `tests/unit/runPreflight.test.ts`
- `tests/unit/lsScope.test.ts`
- `tests/unit/mergeLayers.test.ts`
- `tests/unit/schemas.test.ts`
- `tests/integration/registry.test.ts`
- `tests/integration/sessionInfo.test.ts`
- `tests/integration/recordsExplain.test.ts`
- `tests/integration/plansOverlapLanded.test.ts`
- `tests/integration/resumeGateProfile.test.ts`
- `tests/integration/validateHome.test.ts`
- `tests/integration/pipeConfig.test.ts`
- `tests/integration/beforeGateConfig.test.ts`
- `tests/integration/protectedPathsConfig.test.ts`
- `tests/integration/codeLinkApproval.test.ts`
- `tests/integration/codeLinkConfig.test.ts`
- `tests/integration/planLink.test.ts`
- `tests/integration/recordsInit.test.ts`
- `tests/unit/cli/recordsInitWritten.test.ts`
- `tests/integration/stampedRunFiles.test.ts`
- `tests/unit/schemas/stampedRunFiles.test.ts`

### Boundary contracts

Producer: `encodePhaxConfigFile` in `src/schemas/phaxConfigFormat.ts`. Consumers: `phax init` (both the non-interactive path and the wizard), whose written-file record for phax.json carries the layer's `$schema` as `format`. Test side: `tests/helpers/configLayers.ts` is the one way tests build a current layer.

### Test strategy

- phax init writes phax.json with $schema first at the phax-config current stamp and no version, its written record carries that format, and phax validate exits 0 — medium · smoke · the file's first key and currentSchemaUrl of phax-config · in-phase · ac-init-stamped
- a run's config-snapshot.json keeps its own config-snapshot stamp while each non-null layer names its format, as parseDocument identifies it — medium · smoke · currentSchemaUrl of config-snapshot, phax-config and phax-user-overlay, and parseDocument's format id · in-phase · ac-snapshot-names
- the phax-config encoder writes every property path of the next snapshot — small · table · behaviour corpus encode cases against the next snapshot · in-phase · ac-corpus
- every format phax writes is covered by the persisted-producer test, phax-config included, starting with $schema and carrying no version — medium · example · the persisted-producer coverage list · in-phase

### Implementation order

1. `encodePhaxConfigFile` and `phax init`'s writes
2. Encode cases, `WRITTEN_FORMATS`, persisted-producer coverage and the registry `write`
3. `tests/helpers/configLayers.ts`
4. Fixture migration across helpers, then test files, rerunning the grep
5. The example project and the e2e fixture
6. The init and snapshot tests

### Excluded scope

- Refusing a 0.47 layer (phase-05).
- Stopping the local schema files (phase-07).
- This repository's phax.json and local schema files.
- Prose docs (phase-09).

### Verification

The fixture grep shows only fixtures that deliberately build a 0.47 layer, each with its comment. `phax init --yes --json` in a temporary repository writes a stamped phax.json. The whole suite passes with stamped fixtures.

### Expected handoff content

Give:
- the signature of `encodePhaxConfigFile` and of the helpers in `tests/helpers/configLayers.ts`;
- the final fixture grep output and the list of fixtures kept in the 0.47 shape on purpose;
- every test file edited that is not in the planned lists, as an expected deviation;
- the encode case names, and the deep property run's seed and result.

### Commit subject

`feat(init): write a stamped phax.json and stamp every test layer`

### Commit body

phax init writes phax.json through encodePhaxConfigFile, with $schema first naming phax-config at its current stamp and no version, and reports that format in its written record. phax-config joins the written formats with encode cases. Every test fixture, the e2e fixture and examples/hello-world now write stamped layers through one helper, and a run's config snapshot shows each layer naming its format.

---

## phase-04 — Acceptance tests: older layers are refused {#phase-04-acceptance-refusals}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief makes claude-opus-5-5 this run's default. Medium effort because frozen acceptance tests must fail for the right reason on the first try.
**Acceptance phase:** passed by phase-05
**Acceptance test files:** `tests/integration/olderConfigRefused.test.ts`

The refusal criteria of the spec are frozen as CLI tests before their code exists. A 0.47 project stops every config-loading command with exit 2, naming its older layers and `phax schema upgrade`, before any other check. A resume on a snapshot holding a 0.47 layer names `--reload-config`. phase-05 passes these tests.

### Detailed instructions

- Read the preamble, the spec's §5.8, §5.19 and §6 (the indicative refusals), and `tests/integration/vitestAcceptanceExample.test.ts` for the expected-failure marker this repository uses. Every test this phase adds carries that marker, so the gate stays green.
- Create `tests/integration/olderConfigRefused.test.ts`. Each test gets its own temporary repository and PHAX_HOME and runs the phax CLI as a process, reusing the harness of `tests/integration/helpers/preflightRepo.ts` and `tests/integration/validateHome.test.ts`. The 0.47 documents are written literally in the test file, since they are frozen with it. Current layers come from `tests/helpers/configLayers.ts`.
- Test `ac-older-refused`. The setup is:
      - a project whose phax.json is `{"$schema": "./phax.schema.json", "version": 1, …}` and also declares a pipe step that phax refuses;
      - a phax.local.json without `$schema`;
      - a PHAX_HOME config.json stamped through `stampedOverlay`;
      - an Approved plan.
    For each of `phax validate`, `phax plans lint <plan>` and `phax run --plan <plan>`:
      - the exit is 2;
      - one message names the phax.json path and the phax.local.json path, does not name config.json, and contains `phax schema upgrade`;
      - the message does not contain the pipe refusal's text, which proves the order;
      - no `.phax/runs` folder, no `phax/` branch and no extra worktree exists;
      - both files are byte for byte as before.
- Test `ac-snapshot-older`. Start a run that pauses, using a stamped project and the recorded or held-run fixtures (`tests/helpers/heldRunFixture.ts` or `tests/helpers/stoppedRunFixture.ts`). Rewrite its config-snapshot.json so that the project layer has the 0.47 shape (`version: 1`, `$schema: ./phax.schema.json`), leaving the snapshot's own `$schema` alone. The main checkout's phax.json stays stamped. Then:
      - `phax resume <run> --yes` exits 2, naming config-snapshot.json, the project layer and `--reload-config`, and every file under the run folder is byte for byte as before;
      - `phax resume <run> --yes --reload-config` then resumes, and config-snapshot.json has a project layer stamped `currentSchemaUrl("phax-config")` and a `reloads` entry with `changed: true`.
- Each test must fail on its own assertion against the code as phase-03 left it, not because something is missing. Run the file without the markers once to see each test fail for the reason it states, then put the markers back. Record the failure lines in the handoff.
- Test only the surface the spec shows: exit codes, the files and commands named, and the absence of writes. Never pin a sentence's exact wording, a module or a call order.

### Planned files to create

- `tests/integration/olderConfigRefused.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- `tests/helpers/configLayers.ts`

### Boundary contracts

Consumer: these tests. Producer: the phax CLI as a process. The contract is exit 2, a message naming the older layer files and `phax schema upgrade` (or config-snapshot.json and `--reload-config`), and nothing written.

### Test strategy

- validate, plans lint and run on a 0.47 project exit 2 naming phax.json and phax.local.json but not a stamped config.json, and phax schema upgrade, before the pipe refusal, with no run folder, branch or worktree and both files unchanged — medium · smoke · exit code, the message's named paths and command, repository state and file bytes before and after · acceptance · ac-older-refused
- resume on a snapshot with a 0.47 project layer exits 2 naming config-snapshot.json, the project layer and --reload-config with the run folder unchanged, and --reload-config then resumes with a stamped project layer and a changed reload — medium · smoke · exit code, named paths, run-folder bytes, and the reloaded snapshot's layer $schema and reloads entry · acceptance · ac-snapshot-older

### Implementation order

1. The 0.47 project setup in the test file
2. The ac-older-refused test over the three commands
3. The paused-run setup and the ac-snapshot-older test
4. A run without markers to see each failure, then the markers restored

### Excluded scope

- Any change under `src/`.
- `phax schema upgrade` behaviour (phase-06 and phase-07).
- Pinning exact refusal sentences.

### Verification

With the markers, the file passes in the gate. Without them, each test fails on an assertion about the missing refusal, never on a missing import or a setup error.

### Expected handoff content

Give:
- the test names and the fixtures they build;
- each test's failure line when run without its marker;
- any helper that was touched, with the reason.
phase-05 removes the markers and changes nothing else in this file.

### Commit subject

`test(config): freeze the older-layer refusals as acceptance tests`

### Commit body

Acceptance tests, marked as expected failures, for the 0.47 project refused with exit 2 before any other check by validate, plans lint and run, naming its older layers and phax schema upgrade and writing nothing, and for a resume on a snapshot with a 0.47 layer naming --reload-config.

---

## phase-05 — Refuse older layers before any other check {#phase-05-older-layers-refused}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief makes claude-opus-5-5 this run's default and asks for high effort on the loadConfig move. The phase reorders loadConfig's checks across every config-loading command.

Every config-loading command, inside or outside a project, refuses a configuration that has a layer in its 0.47 shape. It exits 2 before any other check, naming every such layer and `phax schema upgrade`, and writes nothing. A resume without `--reload-config` refuses a snapshot holding a 0.47 layer and names `phax resume <run> --reload-config`. The transitional pre-schema read leaves phax.

### Detailed instructions

- Read the preamble (Order of checks, Refusal wording) and the handoffs of phase-01 to phase-04. The acceptance tests in `tests/integration/olderConfigRefused.test.ts` are frozen: remove their expected-failure markers and change nothing else in that file.
- In `src/app/loadConfig.ts`, add a typed error (for example `OlderConfigLayersError`) that lists each older layer with its absolute path and reason, rendered with the preamble's wording and mapped to exit 2 wherever config errors are mapped. Then:
      - read the raw JSON of each present layer;
      - classify each one through `readPhaxConfigFile` or `readPhaxUserOverlayFile` before any of today's raw refusals; a bridge error (newer stamp, another format, a stamped layer its current decoder refuses) fails with that layer's error;
      - gather every `pre-schema` read into the one older-shape refusal;
      - only then run today's raw refusals and the decode of the current values.
    Remove the transitional pre-schema read and its phase-05 comments.
- `homeStateRoot` applies the same refusal to the global overlay, outside any project, naming config.json and `phax schema upgrade`, with exit 2.
- Snapshot. In `src/app/configSnapshot.ts`, `resolveConfigSnapshot` resolves each snapshot layer through the same classification. A pre-schema layer gives a refusal (exit 2) naming config-snapshot.json, the layer and its source, and `phax resume <run> --reload-config`, with the preamble's wording. `src/app/resume.ts` maps it to exit 2 and writes nothing. Reload (`reloadConfigSnapshot`) is unchanged: it replaces the layers without resolving the old ones.
- Errors in the CLI: make sure `src/cli/definitions/shared.ts` (or wherever config errors are reported) renders the new errors with exit 2. A `--json` caller gets the existing config-error shape.
- Unit tests in `tests/unit/loadConfig.test.ts`:
      - all three layers 0.47 gives one error naming all three;
      - a newer stamp in one layer is refused, naming that file and saying to upgrade;
      - a 0.47 phax.json carrying `oracles` gives the older-shape refusal, not the `oracles` one, which proves the order.
    Extend `tests/unit/configSnapshot.test.ts` for the snapshot refusal. Add the `ac-upgrade-outside-project` first half to `tests/integration/stampedConfigLayers.test.ts`: `phax ls --all` outside any repository, with a PHAX_HOME config.json without `$schema`, exits 2 naming config.json and `phax schema upgrade`.
- After this phase no `src/` module outside `src/schemas/` decodes a layer with a schema of its own. Check with `git grep` for `decodePhaxConfigFile`, `decodePhaxUserOverlayFile` and the frozen decoders, and record the result: this is what the restored guard checks (`ac-bridge-only`).
- If a test that is not an acceptance file fails because its fixture still builds a 0.47 layer, stamp it with `tests/helpers/configLayers.ts` and list it as a deviation.

### Planned files to create

- (none)

### Planned files to edit

- `src/app/loadConfig.ts`
- `src/app/configSnapshot.ts`
- `src/app/resume.ts`
- `tests/integration/olderConfigRefused.test.ts`
- `tests/unit/loadConfig.test.ts`
- `tests/unit/configSnapshot.test.ts`
- `tests/integration/stampedConfigLayers.test.ts`

### Optional files that may be edited

- `src/schemas/persisted.ts`
- `src/cli/definitions/shared.ts`
- `src/cli/definitions/resume.ts`
- `src/cli/definitions/validate.ts`
- `src/app/resumePreflight.ts`
- `src/app/phaxHome.ts`
- `tests/unit/cli/validate.test.ts`
- `tests/unit/cli/reportConfigError.test.ts`
- `tests/unit/resume.test.ts`
- `tests/integration/loadConfigLayers.test.ts`
- `tests/integration/validateHome.test.ts`
- `tests/integration/preflightRefusalGoldens.test.ts`
- `tests/integration/configSnapshotRun.test.ts`
- `tests/helpers/configLayers.ts`

### Boundary contracts

Producer: loadConfig, `homeStateRoot` and `resolveConfigSnapshot`. Consumers: every config-loading command and `phax resume`. The contract is an error value that lists each older layer's absolute path and reason, which the CLI renders with exit 2 and the named command `phax schema upgrade` (or, for a snapshot, `phax resume <run> --reload-config`). Classification comes only from the bridge readers.

### Test strategy

- the frozen older-layer acceptance tests pass with their markers removed — medium · smoke · tests/integration/olderConfigRefused.test.ts · in-phase · ac-older-refused
- loadConfig gathers every pre-schema layer into one refusal before the raw refusals, and refuses a newer stamp by file — small · example · the typed error's listed layers, and its precedence over the oracles refusal · in-phase · ac-older-refused
- resolveConfigSnapshot refuses a snapshot with a pre-schema layer naming the snapshot, the layer and --reload-config — small · example · the snapshot refusal's fields · in-phase · ac-snapshot-older
- phax ls --all outside a repository with a pre-schema home config.json exits 2 naming config.json and phax schema upgrade — medium · smoke · exit code and message · in-phase · ac-upgrade-outside-project
- only the bridge and phaxConfigFormat.ts name the two layer decoders, and no src module outside src/schemas decodes a layer — small · example · pnpm audit:architecture with the operator's pending lift, and the recorded git grep · in-phase · ac-bridge-only

### Implementation order

1. The typed older-shape error and its exit mapping
2. loadConfig's classification pass ahead of the raw refusals, with the transitional read removed
3. `homeStateRoot`
4. The snapshot refusal in `resolveConfigSnapshot` and resume
5. Markers removed and the unit and integration tests

### Excluded scope

- `phax schema upgrade` (phase-07).
- Changing the config-snapshot format or its stamp.
- Re-stamping a stamped layer at a later release.

### Verification

The acceptance file passes without markers. A 0.47 phax.json carrying `oracles` is refused for its shape first. `git grep` shows no transitional pre-schema read left in loadConfig.

### Expected handoff content

Give:
- the error types added, their exit mapping and the rendered wording;
- the order of checks in loadConfig as implemented;
- the snapshot refusal's text;
- the `git grep` results for the layer decoders;
- every fixture stamped beyond the planned files, as a deviation.

### Commit subject

`feat(config): refuse a 0.47 configuration layer, naming phax schema upgrade`

### Commit body

Every config-loading command now classifies phax.json and its overlays through the bridge before any other check and refuses with exit 2 when a layer is still in its 0.47 shape, naming every such layer and phax schema upgrade and writing nothing. homeStateRoot does the same outside a project. phax resume refuses a snapshot holding a 0.47 layer and names phax resume <run> --reload-config. The transitional read of the older shape is gone.

---

## phase-06 — Acceptance tests: phax schema upgrade and phax init {#phase-06-acceptance-upgrade}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief makes claude-opus-5-5 this run's default. Medium effort because frozen acceptance tests must state a precise byte-keeping oracle.
**Acceptance phase:** passed by phase-07
**Acceptance test files:** `tests/integration/schemaUpgradeLayers.test.ts`

The criteria for `phax schema upgrade` and `phax init` are frozen as CLI tests before their code exists. The upgrade stamps only the older layers, keeps every other byte, acts on the global overlay alone outside a project, and refuses an unreadable older layer while writing nothing. `phax init` writes no local schema files. phase-07 passes these tests.

### Detailed instructions

- Read the preamble (the upgrade answer and the byte-keeping rule), the spec's §5.9 to §5.14 and §6, and `tests/integration/vitestAcceptanceExample.test.ts` for the marker. Every test carries the expected-failure marker.
- Create `tests/integration/schemaUpgradeLayers.test.ts`. Each test gets its own temporary repository (or a directory outside any repository) and its own PHAX_HOME, and runs the phax CLI as a process. The 0.47 documents are written literally in the file, one member per line with two-space indentation, and the expected stamps come from `currentSchemaUrl`.
- Test `ac-upgrade-rewrites`. Set up a phax.json `{"$schema": "./phax.schema.json", "version": 1, …}`, a phax.local.json without `$schema`, and a PHAX_HOME config.json without `$schema`, then run `phax schema upgrade`, `phax validate`, and `phax schema upgrade` again. Assert:
      - the first upgrade's output names all three files;
      - phax.json's first member is `$schema` with `currentSchemaUrl("phax-config")` and it has no `version`;
      - the two overlays' first member is `$schema` with `currentSchemaUrl("phax-user-overlay")`;
      - for each file, the lines of the result without its `$schema` line equal the lines of the original without its `$schema` and `version` lines, which is the byte-keeping oracle;
      - `phax validate` exits 0;
      - the second upgrade writes nothing (every file's bytes unchanged) and says every layer is current;
      - `--json` on a fresh setup answers `kind` `upgraded` with `files` listing each path and its format, and `current` with empty `files` and `written` afterwards.
- Test `ac-upgrade-outside-project`. In a directory outside any git repository, with a PHAX_HOME config.json without `$schema`, run `phax ls --all`, then `phax schema upgrade`, then `phax ls --all`. The upgrade rewrites only config.json and the second `phax ls --all` exits 0. Assert the first `phax ls --all` exit too, since phase-05 already makes it 2.
- Test `ac-upgrade-unreadable`. With a phax.json carrying `"version": 1` whose gate profile `standard` is a list of steps, and a phax.local.json without `$schema`, `phax schema upgrade` exits non-zero, naming phax.json and `gateProfiles.standard`, and both files are byte for byte as before.
- Test `ac-init-stamped`. In an empty git repository named garden, `phax init --yes --json` writes phax.json whose first key is `$schema` with `currentSchemaUrl("phax-config")` and no `version`. Neither phax.schema.json nor phax.user.schema.json exists. The written record for phax.json has that `format`, and `phax validate` exits 0.
- Each test must fail on its own assertion against the code as phase-05 left it: today the upgrade rewrites the local schema files and never touches the layers, and init still writes the schema files. Run without markers once, record each failure line, then restore the markers.
- Test only the surface the spec shows. Never pin the upgrade's exact sentences beyond the paths, the URLs and the `current` statement's key words.

### Planned files to create

- `tests/integration/schemaUpgradeLayers.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- `tests/helpers/configLayers.ts`

### Boundary contracts

Consumer: these tests. Producer: `phax schema upgrade` and `phax init` as processes. The contract is the rewritten layers' first member, the kept lines, the paths and formats in the output and in `--json`, the exit codes and the files that must not exist.

### Test strategy

- phax schema upgrade stamps the three older layers keeping every other line, validate then passes, and a second upgrade writes nothing and says every layer is current — medium · smoke · each file's first member against currentSchemaUrl, the original lines minus $schema and version, and file bytes across the second run · acceptance · ac-upgrade-rewrites
- outside a repository, the upgrade rewrites only the home config.json and phax ls --all then exits 0 — medium · smoke · exit codes and the home config.json's first member · acceptance · ac-upgrade-outside-project
- an older phax.json its frozen module refuses fails the upgrade naming phax.json and gateProfiles.standard, and no layer changes — medium · smoke · non-zero exit, named path, file bytes before and after · acceptance · ac-upgrade-unreadable
- phax init --yes --json writes a stamped phax.json and no phax.schema.json or phax.user.schema.json, and validate exits 0 — medium · smoke · the file's first key, the absence of both schema files and the written record's format · acceptance · ac-init-stamped

### Implementation order

1. The literal 0.47 layer fixtures
2. ac-upgrade-rewrites, then ac-upgrade-outside-project, then ac-upgrade-unreadable
3. ac-init-stamped
4. A run without markers to see each failure, then the markers restored

### Excluded scope

- Any change under `src/`.
- The newer-stamp case of `phax schema upgrade` (an in-phase test in phase-07).

### Verification

With the markers, the file passes in the gate. Without them, each test fails on an assertion about the upgrade or init behaviour, never on setup.

### Expected handoff content

Give:
- the test names and fixtures;
- each test's failure line without its marker.
phase-07 removes the markers and changes nothing else in this file.

### Commit subject

`test(schema): freeze phax schema upgrade and phax init as acceptance tests`

### Commit body

Acceptance tests, marked as expected failures, for phax schema upgrade stamping only the older layers while keeping every other byte, acting on the global overlay alone outside a project, refusing a layer its frozen module cannot read without writing anything, and for phax init writing a stamped phax.json and no local schema files.

---

## phase-07 — phax schema upgrade stamps the layers, and no local editor schemas {#phase-07-schema-upgrade}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief makes claude-opus-5-5 this run's default. High effort because the phase designs a byte-keeping JSON text edit and a new home-reading command.

`phax schema upgrade` reads the project's phax.json, the phax.local.json beside it and the phax home's config.json (or only config.json outside a project) without loading the configuration. It rewrites each layer still in its 0.47 shape so that `$schema` names its format at the current stamp, removes `version`, keeps every other byte, and prints each file. `phax init` and `phax schema upgrade` no longer write phax.schema.json or phax.user.schema.json, and the editor-schema functions go.

### Detailed instructions

- Read the preamble and the handoffs of phases 05 and 06. Remove the markers in `tests/integration/schemaUpgradeLayers.test.ts` and change nothing else in that file.
- Domain. Create `src/domain/config/stampLayerText.ts` exporting `stampLayerText(text: string, schemaUrl: string): Result<string, StampLayerTextError>`, pure and implementing the preamble's byte-keeping rule. It fails, never throws, when the text is not a single top-level JSON object. Create `tests/unit/config/stampLayerText.test.ts` with:
      - examples: multi-line, one-line, empty object, `version` or `$schema` last (trailing comma), both absent, tabs, CRLF line ends, strings containing `"$schema"` and braces, and nested `version` keys left alone;
      - a property on a fixed seed: for generated objects rendered with `JSON.stringify(_, null, n)`, the result parses to the input minus `version` and `$schema` plus the new `$schema` first, and stamping twice equals stamping once.
- App. Create `src/app/upgradeConfigLayers.ts` with `upgradeConfigLayers({ cwd, home })`, an Effect using the FileSystem port only. It:
      - locates phax.json from `cwd` with `locatePhaxConfig`, then phax.local.json beside it, and the global overlay path the same way loadConfig derives it from the home;
      - reads each present file and classifies it with the bridge readers;
      - refuses, before writing anything, with exit 2 when any layer has a newer stamp, another format or a decoder refusal, naming the file (for a pre-schema decode failure, the first violation's path, such as `gateProfiles.standard`);
      - otherwise rewrites each pre-schema layer through `stampLayerText` with `currentSchemaUrl` of its format and writes it atomically;
      - answers `{ kind: "upgraded" | "current", files: [{ path, format }] }`.
    It loads no configuration and does not need phax.json: outside a project it handles the global overlay alone.
- CLI. Rewrite `src/cli/definitions/schema.ts`. The command summary is `Stamp phax.json and its overlays with their published format when a release asks; changes only $schema and version`, and the group summary is `Upgrade the configuration layers to the running phax`. The command takes the home from the program's preflight `UsableHome`, calls `upgradeConfigLayers`, and answers `{ kind, files, written }`, with `written` holding written-file records (the layer's `$schema` as `format`). It renders `Upgraded <path> to <url>` lines or `Every configuration layer is current`. Remove `NoPhaxConfigError`. The new refusals exit 2.
- Remove local editor schemas. Delete `upgradeConfigSchema`, `writeConfigSchemaFile`, `serializePhaxConfigSchema`, `serializePhaxUserOverlaySchema` and the schema-file writes from `src/app/initProject.ts` and `src/app/initWizard.ts`. Delete `getPhaxConfigJsonSchema` and `getPhaxUserOverlayJsonSchema` from `src/schemas/phaxConfig.ts`, and `editorJsonSchema` from `src/schemas/schemaUrl.ts` if nothing else uses it. `InitResult` drops `schemaPath` and `userSchemaPath`. `phax init --json` answers `configPath`, `schemaReference` (the published URL) and its written record for phax.json only. Update `src/cli/definitions/init.ts` and its text output.
- Delete the tests of the removed functions (`tests/unit/upgradeConfigSchema.test.ts`, `tests/unit/phaxConfigJsonSchema.test.ts`, and `tests/fixtures/editorSchemas/0.35.0/phax.schema.json` if only they read it), and rewrite `tests/unit/cli/schemaUpgrade.test.ts`, `tests/unit/initProject.test.ts`, `tests/unit/cli/init.test.ts` and `tests/integration/initCommand.test.ts` to the new answers. Add to `tests/integration/stampedConfigLayers.test.ts` the `ac-newer` upgrade case: with phax.json stamped above `PHAX_RELEASE`, `phax schema upgrade` exits 2 naming phax.json and saying to upgrade phax, and phax.json is byte for byte as before.
- Regenerate `phax.usage.kdl` with `pnpm gen:usage-spec` and `docs/cli/reference.md` with `pnpm docs:cli`. Update the help fixtures that compare against generated help (`tests/fixtures/help/phax-root-help.txt` and the `tests/fixtures/helpTopics/*.json` entries for init and schema) through the comparing test's update path if it has one, and record which. Never hand-edit the generated files.
- Never run `pnpm dev schema upgrade` or the built binary's `schema upgrade` in this checkout: it would rewrite the protected phax.json. Run it only in temporary directories, through the tests.

### Planned files to create

- `src/domain/config/stampLayerText.ts`
- `src/app/upgradeConfigLayers.ts`
- `tests/unit/config/stampLayerText.test.ts`

### Planned files to edit

- `src/cli/definitions/schema.ts`
- `src/cli/definitions/init.ts`
- `src/app/initProject.ts`
- `src/app/initWizard.ts`
- `src/schemas/phaxConfig.ts`
- `tests/integration/schemaUpgradeLayers.test.ts`
- `tests/integration/stampedConfigLayers.test.ts`
- `tests/unit/cli/schemaUpgrade.test.ts`
- `tests/unit/initProject.test.ts`
- `tests/unit/cli/init.test.ts`
- `tests/integration/initCommand.test.ts`
- `tests/integration/initWizard.test.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`

### Optional files that may be edited

- `src/schemas/schemaUrl.ts`
- `src/schemas/persisted.ts`
- `src/app/loadConfig.ts`
- `src/cli/definitions/program.ts`
- `tests/unit/upgradeConfigSchema.test.ts`
- `tests/unit/phaxConfigJsonSchema.test.ts`
- `tests/unit/phaxUserOverlaySchema.test.ts`
- `tests/fixtures/editorSchemas/0.35.0/phax.schema.json`
- `tests/fixtures/help/phax-root-help.txt`
- `tests/fixtures/helpTopics/remaining.json`
- `tests/fixtures/helpTopics/run-family.json`
- `tests/fixtures/helpTopics/artifact-plans-review.json`
- `tests/unit/cli/definitionsRender.test.ts`
- `tests/unit/schemaUrl.test.ts`
- `tests/integration/groupCommandsJson.test.ts`
- `tests/integration/lifecycleCommandsJson.test.ts`
- `tests/integration/persistedProducer.test.ts`

### Boundary contracts

Domain producer: `stampLayerText(text, schemaUrl)`, a pure text transform. App producer: `upgradeConfigLayers({ cwd, home })`, which reads and writes only through the FileSystem port and classifies only through the bridge readers. It answers `{ kind, files: [{ path, format }] }` or fails with a typed refusal naming the file. CLI consumer: `phax schema upgrade` renders the answer and maps refusals to exit 2.

### Test strategy

- the frozen upgrade and init acceptance tests pass with their markers removed — medium · smoke · tests/integration/schemaUpgradeLayers.test.ts · in-phase · ac-upgrade-rewrites
- stampLayerText keeps every byte outside $schema and version for multi-line, one-line, empty, trailing-comma, CRLF and tricky-string objects — small · boundary · hand-written expected texts · in-phase · ac-upgrade-rewrites
- stamping parses to the input minus version and $schema plus the new $schema first, and is idempotent — small · property · JSON.parse of the result and a second stamping, on a fixed seed · in-phase
- phax schema upgrade refuses a phax.json stamped above PHAX_RELEASE naming it and saying to upgrade phax, leaving it byte for byte — medium · smoke · exit code 2, message and file bytes · in-phase · ac-newer
- upgradeConfigLayers writes no layer when any layer is refused, and only the global overlay outside a project — small · example · a fake FileSystem's write log · in-phase · ac-upgrade-unreadable

### Implementation order

1. `stampLayerText` and its tests
2. `upgradeConfigLayers` and its unit tests
3. `phax schema upgrade`'s definition
4. Removing the local editor schemas from init, the wizard and phaxConfig.ts
5. Markers removed, tests rewritten, generated usage and help regenerated

### Excluded scope

- The run folder's phax.json (phase-08).
- Prose docs (phase-09).
- This repository's phax.json and local schema files: the operator upgrades them after 0.48.0 is installed.

### Verification

The acceptance file passes without markers. `git grep -n -e phax.schema.json -e phax.user.schema.json src/` finds nothing. `pnpm gen:usage-spec` and `pnpm docs:cli` leave no diff when rerun.

### Expected handoff content

Give:
- the signatures of `stampLayerText` and `upgradeConfigLayers`, and the CLI's answer schema;
- every function and file removed;
- the help-fixture update path used, and every regenerated file with its command;
- the property test's seed.
Explain any deviation.

### Commit subject

`feat(schema): phax schema upgrade stamps the configuration layers`

### Commit body

phax schema upgrade now reads phax.json, phax.local.json and the phax home's config.json without loading the configuration. It rewrites each layer still in its 0.47 shape so that $schema names its published format and version is gone, keeping every other byte, and refuses without writing when a layer is unreadable or newer. Outside a project it upgrades the global overlay alone. phax init and the upgrade no longer write phax.schema.json or phax.user.schema.json, and the editor-schema functions are removed.

---

## phase-08 — Stop writing phax.json into the run folder {#phase-08-no-run-copy}

**Recommended model:** claude-opus-5-5
**Recommended effort:** low
**Assignment reason:** The operator's brief makes claude-opus-5-5 this run's default. Low effort because the change is one removal and its tests.

A run folder no longer holds a merged copy of phax.json. config-snapshot.json is the run's record of its configuration, and every JSON file a run writes starts with `$schema`.

### Detailed instructions

- In `src/app/runFolder.ts`, remove the write of `<run folder>/phax.json` (`JSON.stringify(config.raw)`) and anything that only served it, such as a written-file record or a run-folder layout entry. If `ResolvedConfig.raw` has no reader left, keep it unless knip or `noUnusedLocals` flags it, and say which.
- Remove the exception for the run copy wherever a test or a check carves one out: `tests/integration/persistedProducer.test.ts` (every run-folder JSON file starts with `$schema`) and `tests/integration/runFolder.test.ts` (the layout).
- Add the `ac-no-run-copy` test to `tests/integration/stampedConfigLayers.test.ts`. A `phax run --plan <plan>` with a stamped phax.json and a fake provider completes; the run folder has no phax.json, and every `*.json` file in it, at any depth, starts with `$schema`.
- Leave run folders an earlier phax wrote untouched. No reader is added for the old copy.

### Planned files to create

- (none)

### Planned files to edit

- `src/app/runFolder.ts`
- `tests/integration/persistedProducer.test.ts`
- `tests/integration/runFolder.test.ts`
- `tests/integration/stampedConfigLayers.test.ts`

### Optional files that may be edited

- `src/schemas/phaxConfig.ts`
- `src/domain/config/mergeLayers.ts`
- `src/app/executePlan.ts`
- `tests/unit/mergeLayers.test.ts`
- `tests/integration/configSnapshotRun.test.ts`
- `tests/integration/legacyRunFiles.test.ts`
- `tests/integration/readFirstWriters.test.ts`

### Test strategy

- a completed run's folder has no phax.json and every JSON file in it starts with $schema — medium · smoke · a walk of the run folder · in-phase · ac-no-run-copy

### Implementation order

1. Remove the write in `runFolder.ts`
2. Remove the test exceptions
3. Add the run-folder walk test

### Excluded scope

- Rewriting existing run folders.
- Changing config-snapshot.json.
- Docs (phase-09).

### Verification

`git grep -n "phax.json" src/app/runFolder.ts` finds no write. The run-folder walk test passes.

### Expected handoff content

Give what was removed with the copy and whether `ResolvedConfig.raw` stayed. Explain any deviation.

### Commit subject

`feat(runs): stop writing a merged phax.json into the run folder`

### Commit body

Runs no longer write <run folder>/phax.json, a merge of the layers that nothing read and that went stale on --reload-config. config-snapshot.json is the run's record of its configuration, and every JSON file in a run folder now starts with $schema.

---

## phase-09 — The docs say what 0.48.0 does {#phase-09-docs}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium

The documentation tells an operator upgrading from 0.47 why every command now stops, the one command that fixes it, what it changes, and what happens to a run in flight. Every phax.json and overlay example is stamped, and the persisted formats list the two new formats.

### Detailed instructions

- Read the spec's §6 docs/upgrading.md surface and §11. Use made-up names (garden, garden-sync, /work/garden, /home/gardener).
- `docs/upgrading.md`: add a NEW `### 0.48.0` entry; the 0.47.0 entry is released and stays unedited. Following §11, the entry says:
      - `phax validate` (and every config-loading command) refuses with exit 2, naming the 0.47 files, until `phax schema upgrade` is run, reviewed and committed;
      - the `git diff phax.json` shows only `$schema` set to the published phax-config URL and `version` removed, with phax-user-overlay for phax.local.json and ~/.phax/config.json;
      - delete phax.schema.json and phax.user.schema.json;
      - a run 0.47.0 started resumes with `phax resume <run> --reload-config` once phax.json is upgraded;
      - upgrade the team together, since phax 0.47 refuses stamped layers; give a machine that keeps 0.47 its own `PHAX_HOME`;
      - runs no longer write `<run folder>/phax.json`, so read config-snapshot.json.
    Change the 'After every upgrade' line for `phax schema upgrade` to `# stamps phax.json and its overlays when a release asks`.
- `README.md`:
      - 'Set up a project' shows a phax.json starting with the phax-config URL and no `version`, and its text no longer mentions the local schema files;
      - 'Check and upgrade' says what `phax schema upgrade` does now;
      - the Persisted formats table already has the two rows from phases 01 and 02: check their locations, parse functions and JSON Schemas;
      - remove the sentence saying the run's copy of phax.json is the one unstamped run-folder file.
    `docs/json-output.md`: drop the run's phax.json from the written-file exceptions (around line 147). `docs/security.md` and `docs/plan-extraction-model.md`: every phax.json example starts with the phax-config URL and has no `version`, and every overlay example starts with the phax-user-overlay URL. Write the published URL at 0.48.0 literally in docs.
- `NEXT_STEPS.md`: tick `stamped-phax-json`.
- If a docs test (`tests/unit/readmePersistedFormats.test.ts`, `tests/unit/site/releaseDocs.test.ts` or another) fails, fix the docs, not the test, unless the test pins the removed exception. Record that in the handoff.

### Planned files to create

- (none)

### Planned files to edit

- `docs/upgrading.md`
- `README.md`
- `docs/json-output.md`
- `docs/security.md`
- `docs/plan-extraction-model.md`
- `NEXT_STEPS.md`

### Optional files that may be edited

- `tests/unit/readmePersistedFormats.test.ts`
- `tests/unit/site/releaseDocs.test.ts`
- `packages/schemas/README.md`
- `docs/property-tests.md`

### Test strategy

- the README persisted-formats table lists phax-config and phax-user-overlay with their locations, parse functions and JSON Schemas — small · example · tests/unit/readmePersistedFormats.test.ts against the format ids · in-phase · ac-docs

### Implementation order

1. docs/upgrading.md
2. README.md
3. docs/json-output.md, docs/security.md, docs/plan-extraction-model.md
4. NEXT_STEPS.md

### Excluded scope

- Code changes.
- Editing the released 0.47.0 upgrade entry.
- This repository's phax.json and local schema files.

### Verification

`git grep -n '"version": 1' README.md docs/security.md docs/plan-extraction-model.md` finds no phax.json example. `git grep -n phax.schema.json README.md docs/` names it only in the 0.48.0 entry's delete instruction and in older entries. Neither the README nor docs/json-output.md names an unstamped run-folder file.

### Expected handoff content

Give the sections changed in each file and the 0.48.0 entry's final text. Name the operator's follow-up: run `phax schema upgrade` in this repository once 0.48.0 is installed, delete phax.schema.json and phax.user.schema.json, commit, and restore the guard lifts after the merge.

### Commit subject

`docs: describe stamped phax.json and its overlays for 0.48.0`

### Commit body

docs/upgrading.md gains a 0.48.0 entry: a 0.47 project is refused with exit 2 until phax schema upgrade is run and committed, only $schema and version change, the local schema files go, a run 0.47.0 started resumes with --reload-config, phax 0.47 refuses stamped layers, and runs no longer write <run folder>/phax.json. The README, json-output, security and plan-extraction docs show stamped layers and drop the unstamped run-file exception. NEXT_STEPS ticks stamped-phax-json.
