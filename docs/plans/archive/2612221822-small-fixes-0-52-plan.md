---
status: Completed
source-spec: docs/specs/2612221329-small-fixes-0-52.md
completes-spec: true
approved:
  date: 2026-12-22
  baseline: "8024405"
---
# Small fixes 0.52

Implement docs/specs/2612221329-small-fixes-0-52.md in full: fixes 1 to 4 of its brief (fix 5 is already fixed and dropped by the spec). The operator's verdicts of §9b are settled: the coverage test also holds every moved format to its `next` snapshot in the gate's existing `pnpm test` step (q-coverage-direction `next-snapshot`), and a null tag's refusal reads `Expected PhaseId | null` (q-null-label `label-or-null`).

Phases run in this order. Fix 1 lands first, alone (phase-01), so that every later phase that adds or moves a format is held to its `next` snapshot by its own gate. Fix 2 (phase-02) changes the refusal adapter and the corpus lines it reaches. Fix 3 (phase-03) marks every group of the usage spec as requiring a subcommand and regenerates the usage spec, the CLI reference and the README list. Fix 4 takes three phases, core to surface. phase-04 adds the `plan-audit-request` and `plan-audit-report` formats, born with `$schema` at 0.52.0, with their `next` snapshots, schemas-package entries and corpus cases, and its gate runs the new check of phase-01 on them. phase-05 is an acceptance phase: it writes the frozen acceptance tests of `phax plans lint`'s versioned auditor. phase-06 passes them, by wiring the stamped request and the stamped answer into the lint, and then updates the help, the README's Plan auditor section, upgrading.md and the hello-world example auditor.

No phase edits a protected path: `tests/unit/architecturalGuards*.test.ts`, `phax.json`, the tsconfig and vitest configs, and `.github/**`. No test reads a real `~/.phax`, `~/.claude`, `~/.codex` or `~/.vibe`, or the global git config. Tests that need a repository or a home use temporary directories, as the existing suites do.

## Guard lifts

The operator merges these on main before `phax run`, in one pull request, following the guard-lifts skill:

1. `tests/unit/architecturalGuards.test.ts`, `BRIDGE_ONLY_DECODERS`. Add `type BridgePendingFormat = "plan-audit-request" | "plan-audit-report";` and `const BRIDGE_ONLY_PENDING: ReadonlyArray<string> = ["plan-audit-request", "plan-audit-report"];`. Type the map `{ readonly [F in Exclude<FormatId, BridgePendingFormat>]: ReadonlyArray<string> }`, read it through `const BRIDGE_ONLY_DECODER_LISTS: ReadonlyMap<string, ReadonlyArray<string>> = new Map(Object.entries(BRIDGE_ONLY_DECODERS))`, and in the "names at least one file decoder for every format" loop add `if (BRIDGE_ONLY_PENDING.includes(formatId)) continue;` before reading the list from `BRIDGE_ONLY_DECODER_LISTS`. The comment names the small-fixes-0-52 run and says that the restore removes it.
2. The same file, the closure: `const CLOSURE_SRC_PENDING = ["src/schemas/planAudit.ts"];`, with the closure expectation filtering out `CLOSURE_SRC_PENDING` before comparing with `CLOSURE_SRC_ALLOWLIST`. phase-04 keeps `src/schemas/planAudit.ts` importing only `effect` and `./schemaUrl.js`, so no other module enters the closure.
3. `phax.json`, the `standard` profile's `pnpm test` step: its `partial.files` becomes `pnpm test tests/unit/behaviourCorpus/coverage.test.ts <files>`, so that the files form also runs the coverage check when a phase changes only snapshots or case files, which vitest cannot map to a test file (see Technical arbitrations). The allowed prefix only narrows, so this widens no session's reach.

The restore follows the merge, in one pull request. Move `src/schemas/planAudit.ts` into `CLOSURE_SRC_ALLOWLIST`, sorted, and remove `CLOSURE_SRC_PENDING` and its filter. Add `"plan-audit-request": ["decodePlanAuditRequestFile"]` and `"plan-audit-report": ["decodePlanAuditReportFile"]` to `BRIDGE_ONLY_DECODERS`, and remove the pending type, the list, the map lookup and the loop's `continue`. Then run the guard file, `pnpm test:type` and `pnpm lint`. The `phax.json` partial stays. If the restored bridge check fails, the run named a decoder outside the bridge, and the restore fixes the code, never the guard.

## Gate profile

`standard`

## Required commands

- (none)

No new command. Phases regenerate the usage spec and the CLI reference with `pnpm gen:usage-spec` and `pnpm docs:cli`, the schemas package's derived files and `next` snapshots with `pnpm exec tsx scripts/schemas-check.ts --write`, and run the gate's partial forms `pnpm test <files>` and `pnpm test --changed`. The `usage` CLI is already granted. All of these are already allowed by `security.agentCommands` or by the gate profile, so `phax.json` needs no security change.

## Technical arbitrations

- Where the null-tag rule sits (fix 2): in `tagRefusals` of `src/schemas/refusal/adapter.ts`, on the label of a tag refusal, and not in `searchTree`. The rule fires when every literal registered at a tag key is `null`, at least one union member declares that key non-optional with a non-null type, and the value is accepted by none of those declarations. Its `expected` is then the labels of those declarations, deduplicated in member order, then `null`, joined by ` | ` (`PhaseId | null`). The search tree, the members tried, the set-aside members and the search order stay as they are. Loss accepted: the adapter still models Effect 3's null tag, and the non-null member's own deeper refusal may still follow the tag line as a second line. The first line, which is the one phax prints, is the one the spec governs. The corpus replay is the oracle that no other refusal changed.
- The coverage check under the profile's partial forms (fix 1). phax never runs a partial command: it only shows it to the agent and allowlists it, and the gate's verdict is always the whole `pnpm test`, which runs the coverage test. For the diff form (`pnpm test --changed`), phase-01 imports every snapshot, case file, the release ledger, history.lock.json and schemaUrl.ts into coverage.test.ts's module graph, through `import.meta.glob` with `?raw`. vitest then maps a changed JSON file to the coverage test, with no edit to phax.json or vitest.config.ts. The files form (`pnpm test <files>`) cannot be fixed in the code: vitest matches the named paths against test files, and a snapshot path matches none. So the operator's guard lift prefixes that form with the coverage test (see Guard lifts). Loss accepted: every files-form run also pays the coverage test's few seconds.
- `plan-audit-request` has no encode cases, like `architecture-request`. phax writes it on the auditor's stdin with `withSchemaUrl`, and no Schema encoder is involved, so it stays out of `WRITTEN_FORMATS` with a line saying why. Loss accepted: no encode case proves the request phax writes. Instead, phase-05's acceptance test pins the exact stdin, and phase-06 decodes that stdin with the package's `parsePlanAuditRequest`.
- Fix 4 is cut into the formats (phase-04), the acceptance tests (phase-05) and the wiring (phase-06). The formats phase is fully judged by its own gate, phase-01's `next` check included, before the lint relies on them. Loss accepted: between phase-04 and phase-06 the schemas package publishes two formats that the lint does not use yet, and the old unversioned decoder stays in `src/schemas/planAudit.ts` until phase-06 removes it.
- The two new formats keep today's field types: a request phase's `id` and a finding's `phases[]` are non-empty strings, not the `PhaseId` pattern, and `files[]` and `message` are non-empty strings. Loss accepted: an auditor that answers a malformed phase id is accepted, as it is today, and the projection's shape does not change beyond `$schema`.
- Fix 3 removes `groups: "plain"` from phax's program (`src/cli/definitions/program.ts`) and keeps the command library's `usage.groups` option, its conformance case `usage.plain-groups` and its unit test. Loss accepted: the library keeps an option that phax no longer uses.

---

## phase-01 — Coverage check holds a moved format to its next snapshot {#phase-01-coverage-next}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium
**Assignment reason:** The repository's planning skill now defaults to claude-sonnet-5-6, which the installed phax 0.51.0 catalog does not know and its run-start preflight would refuse; claude-sonnet-5-5 at medium is the same assignment on a model 0.51.0 knows.

The behaviour corpus coverage test also holds every moved format (one with a released snapshot and a `next` snapshot) to its `next` snapshot: its paths, its constraints and, for a format phax writes, its encode cases. It names the format, `next` and what is missing. The test also enters vitest's module graph for every file it reads, so `pnpm test --changed` runs it when a phase changes only snapshots or case files. A phase that moves a format without the cases its new shape needs now fails its own gate, not the release rehearsal.

### Detailed instructions

- Create `tests/behaviourCorpus/coverage.ts`, a pure, Effect-free module. It imports nothing from `effect`, directly or through another module, as coverage.test.ts does today. Move into it from `tests/unit/behaviourCorpus/coverage.test.ts` the helpers that do not touch the file system: `schemaPaths`, `documentPaths`, `constraintPaths` with `CONSTRAINT_KEYWORDS` and the `Constraint` type, `constraintCaseName`, `compareReleases`, and `isRecord` if both files need it. Keep the path notation comment with the moved helpers.
- Add `checkedSnapshots(names: ReadonlyArray<string>): ReadonlyArray<string>` to that module. Its input is the stems of a format's snapshot files (`0.48.0`, `pre-schema`, `next`, …), and it ignores `pre-schema`. With a release-named stem and `next` present, it returns `[<highest release>, "next"]`. With release-named stems only, it returns `[<highest release>]`. With `next` alone (a format born in the opened release), it returns `["next"]`, as `latestRelease` does today. With neither, it throws `no snapshot for <id>`-style.
- Add pure finders to the same module, each returning a sorted array. `unsetPaths(snapshot, documents)` returns the paths of `schemaPaths(snapshot)` that no document sets. `uncoveredConstraints(snapshot, refusedCaseNames)` returns the `constraint <path> <keyword>` names of `constraintPaths(snapshot)` that are not in the set, excluding `constraint $schema required` as the test does today. Add one message helper per check, which the test uses as the expectation's message, so the failure output names the format and the snapshot: `<id> <snapshot>: paths no accepted current case sets`, `<id> <snapshot>: constraints without a refused current case` and `<id> <snapshot>: paths no encoded case sets`. Here `<snapshot>` is the release or `next`.
- In `tests/unit/behaviourCorpus/coverage.test.ts`, run the path check, the constraint check and (for `WRITTEN_FORMATS`) the encode check once per snapshot that `checkedSnapshots` returns for the format. For a snapshot, the accepted current cases that count are those whose `shapeAt(c.expected.shape, c.input, releases)` equals that snapshot's name: `next` for the `next` snapshot, the release for a released one. The encode check, as today, counts every encode case's value. Keep the existing titles for the latest released snapshot, or for `next` on a format that has nothing else: "sets every property path of its latest released JSON Schema", "<id> has a refused current case per constraint of its latest snapshot" and "<id> has encode cases that set every property path of its latest snapshot". For the `next` snapshot of a moved format, add "sets every property path of its next JSON Schema", "<id> has a refused current case per constraint of its next snapshot" and "<id> has encode cases that set every property path of its next snapshot". Leave the `$schema`-reading test, the frozen-module tests and the "refuses each constraint case at the path it names" test reading what they read today.
- Bring every file the coverage test reads into its module graph, so that `vitest --changed` maps a changed snapshot or case file to it. Use `import.meta.glob(<patterns>, { query: "?raw", import: "default", eager: true })` from the test file, over `packages/schemas/snapshots/*/*.schema.json`, `tests/behaviourCorpus/cases/formats/*.json`, `tests/behaviourCorpus/cases/encode/*.json`, `packages/schemas/releases.json`, `packages/schemas/history.lock.json` and `src/schemas/schemaUrl.ts`. Glob paths are relative to the test file. `?raw` loads each file as text without running it, so the test stays Effect-free. Read the contents from those maps instead of `readFileSync` wherever the test read the same file. Type `import.meta.glob` with a local `declare global { interface ImportMeta { glob(...): Record<string, string> } }` in the test file, or with a `/// <reference types="vite/client" />` if `vite/client` resolves from the repository root. Never edit a tsconfig or vitest config, which are protected.
- Add a test to coverage.test.ts named "reads every snapshot and case file through its module graph". It lists `packages/schemas/snapshots/*/`, `tests/behaviourCorpus/cases/formats/` and `tests/behaviourCorpus/cases/encode/` with `readdirSync`, and expects each glob's keys, as repo-relative paths, to equal that listing. A file the glob misses then fails the test instead of escaping `--changed`.
- Create `tests/unit/behaviourCorpus/coverageNext.test.ts` with in-memory fixtures, not the repository tree. One fixture format has a released snapshot and a `next` snapshot. The `next` snapshot adds a nested property path, a `required` key, a `pattern` and an `enum` that the released one lacks. The fixture also has accepted current cases (some `next`-shaped, some released-shaped), refused cases named `constraint <path> <keyword>`, and encode values. Assert the findings and messages of the finders, which are what the coverage test prints.
- Manual check of the diff form, recorded in the handoff. Append a newline to one case file under `tests/behaviourCorpus/cases/formats/` and run `pnpm test --changed`. The coverage test must run. Then restore the file byte for byte with your editor, since `git checkout` is not an allowed command. If vitest does not pick the coverage test up, do not edit any config. Say so in the handoff: the gate's whole `pnpm test` still runs the check.

### Planned files to create

- `tests/behaviourCorpus/coverage.ts`
- `tests/unit/behaviourCorpus/coverageNext.test.ts`

### Planned files to edit

- `tests/unit/behaviourCorpus/coverage.test.ts`

### Optional files that may be edited

- `tests/behaviourCorpus/corpus.ts`

### Test strategy

- a next snapshot's property path that no accepted next-shaped current case sets is a finding naming the format, next and the path — small · example · the expected unsetPaths result and the message `<id> next: paths no accepted current case sets` · in-phase · ac-next-unset-path-fails
- each kind of constraint of a next snapshot (required, pattern, enum) without a refused current case is a finding named `constraint <path> <keyword>` — small · table · one row per constraint keyword with the expected uncoveredConstraints names and message · in-phase · ac-next-uncovered-constraint-fails
- a written format's next snapshot path that no encode case sets is a finding naming the format, next and the path — small · example · the expected unsetPaths result over the encode values and the message `<id> next: paths no encoded case sets` · in-phase · ac-next-encode-fails
- a moved format whose cases cover every path and constraint of both its released and its next snapshot yields no finding — small · example · empty finder results for both snapshots · in-phase · ac-next-covered-passes
- the snapshots checked are the highest release, plus next only beside a release, next alone for a format born in the open release, and never pre-schema — small · boundary · expected checkedSnapshots lists for release-only, next-only, both, pre-schema plus release, and none (throws) · in-phase · ac-no-next-passes
- on this repository's tree, which has no moved format, the coverage test passes and holds each format to its latest released snapshot as before — medium · smoke · coverage.test.ts green over the committed snapshots and case files · in-phase · ac-no-next-passes
- every snapshot, format case and encode case file is in the coverage test's module graph, so a change to one alone selects the test under `pnpm test --changed` — medium · example · the glob keys equal the readdirSync listing of each directory · in-phase · ac-gate-runs-check

### Implementation order

1. Move the pure helpers into tests/behaviourCorpus/coverage.ts and keep coverage.test.ts green unchanged in behaviour.
2. Add checkedSnapshots, the finders and the message helpers, with coverageNext.test.ts.
3. Loop the three checks over checkedSnapshots in coverage.test.ts.
4. Add the raw glob imports and the module-graph test.
5. Run the manual `pnpm test --changed` check and restore the touched case file.

### Excluded scope

- Running the release rehearsal or any part of scripts/release.sh in the gate (q-coverage-direction chose next-snapshot).
- Editing phax.json, vitest.config.ts or any tsconfig; the files-form partial is the operator's guard lift.
- Catching other tests that pass only until the cut or the opening, such as #343's parseDocument assumption.
- Changing the planning skill's format-move guidance.
- Adding or moving any format; corpus case files are not edited in this phase.

### Verification

coverageNext.test.ts fails each fixture's missing path, constraint and encode path with a message naming the fixture format and `next`, and passes the covered fixture. coverage.test.ts passes on the committed tree. With one case file touched, `pnpm test --changed` runs coverage.test.ts. The handoff records this manual check.

### Expected handoff content

The module path `tests/behaviourCorpus/coverage.ts` and the signatures of `checkedSnapshots`, `unsetPaths`, `uncoveredConstraints` and the message helpers. The exact titles of the new `next` tests. How `import.meta.glob` is typed. The result of the manual `pnpm test --changed` check. Any deviation from the planned file lists, with the reason.

### Commit subject

`test(corpus): hold a moved format's cases to its next snapshot`

### Commit body

The behaviour corpus coverage test read only a format's highest released snapshot, so a phase that moved a format passed its gate and failed later at the release rehearsal, when next was renamed to the release (#271, #275, #343). It now also checks a moved format's next snapshot: the paths its accepted next-shaped current cases set, a refused current case per constraint, and, for a format phax writes, its encode cases. Each finding names the format, next and what is missing.

The pure helpers move to tests/behaviourCorpus/coverage.ts and are tested on in-memory fixtures. The test also imports every snapshot and case file as raw text, so vitest --changed selects it when only those files change.

---

## phase-02 — A null tag's refusal names the non-null member {#phase-02-null-tag-label}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** high
**Assignment reason:** The repository's planning skill now defaults to claude-sonnet-5-6, which the installed phax 0.51.0 catalog does not know; claude-sonnet-5-5 is the model 0.51.0 knows, at high because the refusal adapter's union rules are intricate and the change must leave every other refusal line byte for byte.

A value at a null tag (a key one union member declares `null` and another declares non-null) that neither member accepts is refused with a line naming the non-null member's label then `null`. A bad cost-ledger `entries[].phase` now reads `entries.0.phase: Expected PhaseId | null, actual ""`, not `Expected null`. Every other refusal line is unchanged, and the behaviour corpus records the new lines.

### Detailed instructions

- In `src/schemas/refusal/adapter.ts`, change only how `tagRefusals` labels a tag refusal. It needs the union's AST: pass `issue.ast` from `unionRefusals`. For a tag key whose registered literals are all `null`, collect the non-null declarations of that key. These are the property signatures with that name, non-optional, whose `lookThrough` type is not `Null`, across `unionMembers(ast)` that are objects. If there is at least one, and none accepts the value (`Schema.is(Schema.make(p.type))(value)`, as `acceptsOf` does), the refusal's `expected` is `[...dedupe(declarations.map((p) => labelOf(p.type))), "null"].join(" | ")`. Do not prefix it with `one of`: the line must read `Expected PhaseId | null`. Otherwise, with no non-null declaration, a literal other than null registered at the key, or a value a non-null declaration accepts, the tag refusal stays exactly as today.
- Check in `src/schemas/refusal/render.ts` that the refusal renders as `<path>: Expected <expected>, actual <value>` for the kind you give it. Keep `invalid-value` unless rendering requires `invalid-type`, and say which in the handoff.
- Leave `searchTree`, `triedMembers`, `searchOrder`, `wholeUnionRefusal`, the `accepted` map built from the tags and the chosen-member logic untouched. These decide the members tried and the order of lines, and changing them would reach refusals the null-tag rule does not cover.
- Add table rows to `tests/unit/schemas/refusal/adapter.test.ts` on a small union that mirrors the cost-ledger entry. One member has a literal role tag and `phase` as a pattern string carrying `refusalLabel("PhaseId")`. The other has a literal-union role and `phase: Schema.Null`. Rows: role `phase` with `phase: ""` and with `phase: 42` give the first refusal `Expected PhaseId | null` at `phase`; the null member with `phase: null` decodes; a valid PhaseId with another key wrong leaves the tag line as today; a union whose tag is a non-null literal is unchanged.
- Run the corpus replay (`pnpm test tests/unit/behaviourCorpus`). It reports every captured refusal the rule changes. Update the captured `refusal` text of exactly those cases, current or frozen, in the case files under `tests/behaviourCorpus/cases/`, and never a case's input or name. The spec expects the cost-ledger cases at lines reading `entries.0.phase: Expected null, actual 42` and `actual ""`, the two decision-record-manifest cases `commit: Expected null, actual ""` and the handoff-findings case `findings.0.deviation: Expected null, actual "renamed"`. If the replay reports a changed line that did not read `Expected null` at a null tag before, the rule reaches too far: fix the adapter, not the case.
- Run the whole unit suite. Other tests that pin a refusal line (`tests/unit/schemas/**`, `tests/unit/costLedger*`, `tests/integration/**`) may read one of the changed lines. Update only a line that is a null-tag line, and name each one in the handoff.

### Planned files to create

- (none)

### Planned files to edit

- `src/schemas/refusal/adapter.ts`
- `tests/unit/schemas/refusal/adapter.test.ts`
- `tests/behaviourCorpus/cases/formats/cost-ledger.json`
- `tests/behaviourCorpus/cases/formats/decision-record-manifest.json`
- `tests/behaviourCorpus/cases/formats/handoff-findings.json`

### Optional files that may be edited

- `src/schemas/refusal/render.ts`
- `tests/unit/schemas/refusal/render.test.ts`
- `tests/unit/costLedger.test.ts`
- `tests/unit/schemas/costLedger.test.ts`
- `tests/unit/schemas/decisionRecord.test.ts`
- `tests/unit/schemas/handoffFindings.test.ts`

### Boundary contracts

Consumer: every reader that prints a refusal line (`firstRefusal` through `render.ts`), the behaviour corpus replay and the schemas package's parse. Producer: `refusalsOf` in `src/schemas/refusal/adapter.ts`. Contract: the `Refusal` record is unchanged in shape; only the `expected` label of a null-tag refusal changes, under the condition above, and the order of refusals is unchanged.

### Test strategy

- a value at a null tag that no member accepts is refused first as `Expected <non-null label> | null`, and the null-tag rule leaves every other union case as it was — small · table · expected Refusal records per row of the mirror union · in-phase · ac-cost-ledger-phase-label
- a current cost-ledger entry with role phase and phase "" or 42 is refused with a line starting `entries.0.phase: Expected` and naming PhaseId, never `Expected null, actual` — small · example · the captured refusal lines of cost-ledger.json replayed through the cost-ledger subject · in-phase · ac-cost-ledger-phase-label
- a run-level cost-ledger entry with phase null is still accepted — small · example · the captured accepted cases of cost-ledger.json · in-phase · ac-null-still-accepted
- the decision-record-manifest commit and handoff-findings deviation cases name their non-null member's label and none reads `Expected null` alone — small · example · the recaptured refusal lines of those case files · in-phase · ac-other-null-tags
- the corpus replay passes, and the only captured refusals changed are lines that read `Expected null` at a null tag before — small · table · every case of the behaviour corpus against its captured expectation · in-phase · ac-corpus-replay-green

### Implementation order

1. Add the adapter table rows (they fail first).
2. Change tagRefusals' label under the null-tag condition.
3. Replay the corpus and update exactly the null-tag lines it reports.
4. Run the unit and integration suites and update any other pinned null-tag line.

### Excluded scope

- Changing the search tree, the members tried, the search order or any other union rule of the adapter.
- The `Expected PhaseId` alone form (q-null-label chose label-or-null).
- The corpus's refused "NaN" and null documents.
- Any schema change: cost-ledger, decision-record-manifest and handoff-findings keep their shapes and snapshots.

### Verification

Decoding a current cost ledger whose phase entry has `phase: ""` (then `42`) prints `entries.0.phase: Expected PhaseId | null, actual ""` (then `actual 42`). A `compliance` entry with `phase: null` decodes. The corpus replay is green, and the diff of `tests/behaviourCorpus/cases/` changes only `refusal` strings that read `Expected null` before.

### Expected handoff content

Every captured refusal changed, as file, case name, old line and new line, and confirmation that each read `Expected null` at a null tag before. The refusal kind used and why. Any other test line updated. Any deviation from the planned file lists, with the reason.

### Commit subject

`fix(refusal): name the non-null member at a null tag`

### Commit body

A union whose members tell themselves apart by a key one declares null (a cost-ledger entry's phase) refused a bad value there as `Expected null`, so the non-null member's label, PhaseId, never showed. The tag refusal now names every non-null declaration of the key, then null: `entries.0.phase: Expected PhaseId | null, actual ""`. It does so only when no declaration accepts the value; every other refusal is unchanged. The behaviour corpus recaptures the cost-ledger, decision-record-manifest and handoff-findings lines that read `Expected null`.

---

## phase-03 — Every group requires a subcommand in the usage spec {#phase-03-groups-required}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** low
**Assignment reason:** The repository's planning skill now defaults to claude-sonnet-5-6, which the installed phax 0.51.0 catalog does not know; claude-sonnet-5-5 is the model 0.51.0 knows, at low because the change is one option removed, two regenerations and two tests, all checked by the gate.

The usage spec phax prints with `phax --usage` and commits as phax.usage.kdl writes `subcommand_required=#true` on every group, nested groups included, and on no leaf command. The regenerated CLI reference and the README command list then show a group's subcommand as required, matching phax's refusal of a group called alone.

### Detailed instructions

- In `src/cli/definitions/program.ts`, remove `groups: "plain"` from the program's `usage` options (around line 189), so the generator writes groups with its default `subcommand-required`. Keep the command library's `usage.groups` option, its `usage.plain-groups` conformance case and `tests/unit/commandLibrary/commander/programGains.test.ts` as they are.
- Regenerate with `pnpm gen:usage-spec`, then `pnpm docs:cli`, which rewrites `docs/cli/reference.md` and the README's generated CLI section. Never edit phax.usage.kdl, docs/cli/reference.md or the README's generated section by hand. The root line `phax [FLAGS] [SUBCOMMAND]` must stay as it is, because the root is not a group.
- In `tests/integration/usageSpecDeclarations.test.ts`, replace "declares no subcommand_required: the program writes its groups plainly" with a test that reads the group tree of `phaxProgram`, nested groups included. Every group's `cmd` line in the committed spec ends with `subcommand_required=#true {`, and no command on the runner (every path of `MIGRATED_COMMANDS`) carries `subcommand_required`. Reuse the file's `usageDeclarations` helper or the committed text. The existing drift tests keep checking that the committed spec equals the printed one.
- In `tests/integration/docsCliDrift.test.ts`, add a test. In `docs/cli/reference.md` and in the README's generated section, no line names a group's usage with `[SUBCOMMAND]` (`phax agent [SUBCOMMAND]`, `phax agent setup [SUBCOMMAND]`, `phax cost [SUBCOMMAND]`, `phax finding [SUBCOMMAND]`, `phax handoff [SUBCOMMAND]` are gone), and the root `phax [FLAGS] [SUBCOMMAND]` line is still present. Do not assert the exact spelling the `usage` CLI gives a required subcommand.
- Run the integration suite. A test or help-topic fixture that pinned a group's `[SUBCOMMAND]` usage changes only by regeneration or to the new spelling. Name each one in the handoff.

### Planned files to create

- (none)

### Planned files to edit

- `src/cli/definitions/program.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`
- `README.md`
- `tests/integration/usageSpecDeclarations.test.ts`
- `tests/integration/docsCliDrift.test.ts`

### Optional files that may be edited

- `tests/fixtures/helpTopics/artifact-plans-review.json`
- `tests/fixtures/helpTopics/remaining.json`
- `tests/integration/helpTopics.test.ts`

### Test strategy

- every group's cmd line in phax.usage.kdl, nested groups included, ends with `subcommand_required=#true {` and no leaf command carries subcommand_required — medium · table · the program's group tree and MIGRATED_COMMANDS against the committed spec · in-phase · ac-usage-groups-required
- the committed phax.usage.kdl equals the spec `phax --usage` prints — medium · example · the existing usage-spec drift check · in-phase · ac-usage-groups-required
- the regenerated reference and README list no group usage as `[SUBCOMMAND]` while the root line `phax [FLAGS] [SUBCOMMAND]` is unchanged — medium · example · the committed docs/cli/reference.md and README section, matched to a fresh generation · in-phase · ac-reference-groups-required

### Implementation order

1. Remove the plain-groups option from the program.
2. Regenerate the usage spec, then the reference and README.
3. Rewrite the usage-spec test and add the reference test.
4. Run the integration suite and fix any pinned spelling.

### Excluded scope

- Removing the command library's `usage.groups` option or its conformance case.
- Marking the root command as requiring a subcommand.
- Changing how the runner refuses a group called alone or any help text.

### Verification

`pnpm dev --usage` prints `subcommand_required=#true` on `cmd agent`, `cmd agent setup`, `cmd cost`, `cmd finding` and `cmd handoff`, and on every other group, and on no leaf. `phax agent [SUBCOMMAND]` no longer appears in docs/cli/reference.md or README.md, and `phax [FLAGS] [SUBCOMMAND]` still does.

### Expected handoff content

The spelling the `usage` CLI gives a required subcommand in the reference (for example `<SUBCOMMAND>`). The list of groups now marked. Any fixture or test updated for the new spelling. Any deviation from the planned file lists, with the reason.

### Commit subject

`fix(cli): mark every group as requiring a subcommand in the usage spec`

### Commit body

phax refuses a group called alone, but its usage spec wrote groups plainly, so the generated reference and README showed `phax agent [SUBCOMMAND]` as if the subcommand were optional. The program drops its `groups: "plain"` opt-out: phax.usage.kdl now writes subcommand_required=#true on every group, nested ones included, and the reference and README are regenerated from it. The usage-spec test now pins every group as required and no leaf.

---

## phase-04 — The plan-audit-request and plan-audit-report formats {#phase-04-plan-audit-formats}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** high
**Assignment reason:** The repository's planning skill now defaults to claude-sonnet-5-6, which the installed phax 0.51.0 catalog does not know; claude-sonnet-5-5 is the model 0.51.0 knows, at high because a new format touches some twenty registries, snapshots and corpus files that must all agree.

Add `plan-audit-request` (what phax writes on a plan auditor's stdin) and `plan-audit-report` (what the auditor prints) as formats born with `$schema` at 0.52.0. Each has its file schema and decoder, a `next` snapshot, the schemas package's parse and JSON Schema, and a behaviour-corpus case file covering every path and constraint, which phase-01's check holds to the `next` snapshot at this phase's own gate. The lint does not use them yet.

### Detailed instructions

- Follow the architecture request and report as the template: `src/schemas/architecture.ts`, `packages/schemas/src/formats/architecture.ts`, and every test registry that names `architecture-request` or `architecture-report` (search with `git grep -n 'architecture-re'`). Where a later format such as `do-request` shows a newer convention, follow `do-request`.
- In `src/schemas/planAudit.ts`, add `PlanAuditRequestFileSchema = Schema.Struct({ $schema: schemaUrlField("plan-audit-request"), phases: Schema.Array(Schema.Struct({ id: Schema.NonEmptyString, files: Schema.Array(Schema.NonEmptyString) })) })` and `PlanAuditReportFileSchema = Schema.Struct({ $schema: schemaUrlField("plan-audit-report"), findings: Schema.Array(PlanAuditFindingSchema) })`. Export their types `PlanAuditRequestFile` and `PlanAuditReportFile`, and `decodePlanAuditRequestFile` and `decodePlanAuditReportFile` with the decode options `src/schemas/architecture.ts` uses (a key the schema does not name is refused, and `reportInput: true`). Keep `PlanAuditResponseSchema`, `PlanAuditResponse` and `decodePlanAuditResponse` as they are: phase-06 removes them. The module imports only `effect` and `./schemaUrl.js`, because the operator's closure lift names only this module. If it needs anything else, stop and say so in the handoff.
- In `src/schemas/schemaUrl.ts`, append `"plan-audit-request"` and `"plan-audit-report"` to `FORMAT_IDS` after `"do-request"`, and to `SCHEMA_BORN_FORMAT_IDS`, extending both doc comments ("then the plan auditor's request and report, of spec small-fixes-0-52", "born at 0.52.0"). In `src/schemas/release.ts`, add both to `CURRENT_STAMPS` at `"0.52.0"`, the package version while a `next` snapshot exists.
- Create `packages/schemas/src/formats/planAudit.ts` modeled on `formats/architecture.ts`: `planAuditRequestFormat` and `planAuditReportFormat` (`preSchema: null`, `releases: []`, `current` named by `CURRENT_SHAPES`), `parsePlanAuditRequest` and `parsePlanAuditReport`, the `…Shapes` and `…Shape` types, `LatestPlanAuditRequest` and `LatestPlanAuditReport`, and the `toLatest…` functions. Register both in `packages/schemas/src/index.ts` (the shapes map, the formats map and the exports) and in `packages/schemas/build/jsonSchemas.ts` (the format, with excess `"error"`).
- Run `pnpm exec tsx scripts/schemas-check.ts --write`. It writes `packages/schemas/snapshots/plan-audit-request/next.schema.json`, `packages/schemas/snapshots/plan-audit-report/next.schema.json` and `packages/schemas/src/generated/index.ts`, and any derived file it owns, such as `packages/schemas/shipped-json.json`. Never hand-edit a generated file. Then run it without `--write`: it must pass.
- Create `tests/behaviourCorpus/cases/formats/plan-audit-request.json` and `tests/behaviourCorpus/cases/formats/plan-audit-report.json`, in the shape of `architecture-request.json` and `architecture-report.json`. The accepted current cases, captured with shape `next`, together set every path of the `next` snapshot: `$schema`, `phases`, `phases[]`, `phases[].id`, `phases[].files`, `phases[].files[]`; and `$schema`, `findings`, `findings[]`, `findings[].message`, `findings[].phases`, `findings[].phases[]`. Add one refused current case per constraint of the snapshot, named `constraint <path> <keyword>`, each refused at the path it names. These include `required` on each key, `minLength` on each non-empty string, the `$schema` pattern, and the `constraint $schema required` case (a schema-born format refuses it). Fill the expectations with the corpus capture, never by hand.
- Register both formats in the test registries that are keyed by format id, or that list every format, following the `architecture-request` and `architecture-report` entries: `tests/behaviourCorpus/subjects.ts`, `tests/helpers/property/formatRegistry.ts`, `tests/type/schemasPackage.ts`, `tests/unit/schemaUrl.test.ts`, `tests/unit/schemasPackage/currentShapes.test.ts`, `tests/unit/schemasPackage/documents.ts`, `tests/unit/schemasPackage/documents.test.ts`, `tests/unit/schemasPackage/jsonSchemas.test.ts`, `tests/unit/schemasPackage/parity.test.ts` and `tests/integration/persistedProducer.test.ts`. `pnpm test:type` names any registry missed.
- Extend `tests/unit/schemas/planAudit.test.ts`, which already exists on main and tests the unversioned `decodePlanAuditResponse`. Add cases: a stamped request and a stamped report decode; a report without `$schema`, with another format's URL, or with an unknown key is refused by its decoder; the package's `parsePlanAuditRequest` and `parsePlanAuditReport` read a stamped document as shape `next`. Keep the existing cases of `decodePlanAuditResponse` as they are in this phase: they go in phase-06, which removes that decoder.
- Do not add either format to `WRITTEN_FORMATS` in `tests/unit/behaviourCorpus/coverage.test.ts`. Add them to its "Left out" comment: plan-audit-request is written on the auditor's stdin with `withSchemaUrl` and no Schema encoder, like architecture-request, and plan-audit-report is the auditor's answer, read only. Phase-01's next check runs on both, and since each has only a `next` snapshot, `next` is its latest.
- Never edit `tests/unit/architecturalGuards.test.ts`. The operator's lift lists both ids as pending in `BRIDGE_ONLY_DECODERS` and `src/schemas/planAudit.ts` in `CLOSURE_SRC_PENDING`. If the guard file holds neither lift, or if the package's closure brings in another `src/` module, stop and say so in the handoff rather than work around it. Do not name `decodePlanAuditRequestFile` or `decodePlanAuditReportFile` in any `src/` module other than `src/schemas/planAudit.ts`. phase-06 reads the report through the bridge in `src/schemas/persisted.ts`.
- If `tests/unit/behaviourCorpus/package.test.ts` or `tests/unit/schemasPackage/shippedJson.test.ts` asks for it, update `tests/behaviourCorpus/baseline/package-exports.json` or `snapshot-digests.json` the way the test says, and name the change in the handoff.

### Planned files to create

- `packages/schemas/src/formats/planAudit.ts`
- `packages/schemas/snapshots/plan-audit-request/next.schema.json`
- `packages/schemas/snapshots/plan-audit-report/next.schema.json`
- `tests/behaviourCorpus/cases/formats/plan-audit-request.json`
- `tests/behaviourCorpus/cases/formats/plan-audit-report.json`

### Planned files to edit

- `src/schemas/planAudit.ts`
- `src/schemas/schemaUrl.ts`
- `src/schemas/release.ts`
- `packages/schemas/src/index.ts`
- `packages/schemas/src/generated/index.ts`
- `packages/schemas/build/jsonSchemas.ts`
- `tests/behaviourCorpus/subjects.ts`
- `tests/helpers/property/formatRegistry.ts`
- `tests/type/schemasPackage.ts`
- `tests/unit/schemaUrl.test.ts`
- `tests/unit/schemasPackage/currentShapes.test.ts`
- `tests/unit/schemasPackage/documents.ts`
- `tests/unit/schemasPackage/documents.test.ts`
- `tests/unit/schemasPackage/jsonSchemas.test.ts`
- `tests/unit/schemasPackage/parity.test.ts`
- `tests/integration/persistedProducer.test.ts`
- `tests/unit/behaviourCorpus/coverage.test.ts`
- `tests/unit/schemas/planAudit.test.ts`

### Optional files that may be edited

- `packages/schemas/shipped-json.json`
- `tests/behaviourCorpus/baseline/package-exports.json`
- `tests/behaviourCorpus/baseline/snapshot-digests.json`
- `tests/unit/schemasPackage/shippedJson.test.ts`
- `docs/json-output.md`

### Boundary contracts

Producer: `src/schemas/planAudit.ts` (file schemas and decoders) and the schemas package's `formats/planAudit.ts` (parse, JSON Schema). Consumers: the schemas package's users and the docs site, which serves the JSON Schemas once the release is cut; in phase-06, the bridge's `readPlanAuditReport` and the plan auditor use case. Contract: request `{ $schema: plan-audit-request URL, phases: [{ id, files[] }] }`, report `{ $schema: plan-audit-report URL, findings: [{ message, phases[] }] }`, both refusing an unknown key, both current at 0.52.0.

### Test strategy

- plan-audit-request and plan-audit-report are format ids born with $schema, current at 0.52.0 with a next snapshot each — small · example · FORMAT_IDS, SCHEMA_BORN_FORMAT_IDS, CURRENT_STAMPS and the snapshot directories · in-phase · ac-formats-published
- each format's corpus cases set every path and refuse every constraint of its next snapshot, each refused at the path it names — small · table · the coverage test's next checks over the new case files · in-phase · ac-formats-published
- a stamped request and report decode, and a report without $schema, of another format or with an unknown key is refused — small · example · decoder results and the package parse's shape name · in-phase
- a generated request or report round-trips through encode and the package's parse — small · property · the format registry's round-trip invariant on the fixed gate seed · in-phase
- the package's JSON Schema of each format equals its committed next snapshot — medium · example · scripts/schemas-check.ts and the schemasPackage jsonSchemas and parity tests · in-phase · ac-formats-published

### Implementation order

1. File schemas and decoders in src/schemas/planAudit.ts.
2. FORMAT_IDS, SCHEMA_BORN_FORMAT_IDS and CURRENT_STAMPS.
3. The package's format module, index and JSON Schema registration.
4. schemas-check --write for the snapshots and generated files.
5. Corpus case files, captured.
6. Test registries until test:type and the suites pass.

### Excluded scope

- Wiring either format into `phax plans lint` or the plan auditor use case (phase-06).
- Removing the unversioned `decodePlanAuditResponse` (phase-06).
- Encode cases for either format.
- Editing tests/unit/architecturalGuards.test.ts; the lift and the restore are the operator's.
- Any docs or help change.

### Verification

`pnpm exec tsx scripts/schemas-check.ts` passes without `--write`. Under coverage.test.ts, both new formats are checked against their `next` snapshot (paths, constraints, `$schema` reading) and pass. `parsePlanAuditReport` reads `{"$schema": "https://docs.phax.run/schemas/plan-audit-report/0.52.0.json", "findings": []}` as shape `next` and refuses `{"findings": []}`.

### Expected handoff content

The exported names of `src/schemas/planAudit.ts` and `packages/schemas/src/formats/planAudit.ts`, with the decoder names `decodePlanAuditRequestFile` and `decodePlanAuditReportFile` the operator's restore adds to `BRIDGE_ONLY_DECODERS`. Confirmation that `src/schemas/planAudit.ts` imports only `effect` and `./schemaUrl.js`. The corpus case names added. Any baseline file updated. Any deviation from the planned file lists, with the reason.

### Commit subject

`feat(schemas): add the plan-audit-request and plan-audit-report formats`

### Commit body

The plan auditor is the last provider boundary without a versioned document. Add its request and its report as formats born with $schema at 0.52.0, like the architecture provider's: file schemas and decoders in src/schemas/planAudit.ts, next snapshots, the schemas package's parse and JSON Schemas, and behaviour-corpus cases covering every path and constraint of each next snapshot. The lint does not use them yet; the unversioned decoder stays until the auditor is wired to the new formats.

---

## phase-05 — Acceptance tests of the versioned plan auditor {#phase-05-auditor-acceptance}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium
**Assignment reason:** The repository's planning skill now defaults to claude-sonnet-5-6, which the installed phax 0.51.0 catalog does not know; claude-sonnet-5-5 at medium is the same assignment on a model 0.51.0 knows.
**Acceptance phase:** passed by phase-06
**Acceptance test files:** `tests/integration/planAuditorStamped.acceptance.test.ts`

Write the frozen acceptance tests of `phax plans lint`'s plan auditor boundary. The auditor receives a request stamped `plan-audit-request`. An answer without `$schema`, of another format, newer than the running phax, or older than the format's current stamp becomes exactly one advisory warning naming the reason and the URL phax reads, never the answer's findings, and never an error. Every test is marked as expected to fail, because the lint does not yet stamp or read stamps.

### Detailed instructions

- Create `tests/integration/planAuditorStamped.acceptance.test.ts`. It is self-contained: it imports `lintPlan` from `src/app/lintPlan.ts`, the fake fs, shell and git and the config types, as `tests/integration/lintPlan.test.ts` does. Copy that file's minimal runner (`lintEffect` / `runLint`, around lines 176-210) and a minimal conforming plan text (its `planMd` shape, one or two phases with planned files that exist in the fake fs). Never import from another test file. Register the auditor as `{ ...config, planAuditor: { command: "audit-plan" } }`, as that file's advisory block does, and script the fake shell's stdout per test.
- Mark every test with `it.fails` (or `test.fails`), the expected-failure marker the vitest-acceptance provider reads, and put no `skip`, `only`, `todo`, `skipIf` or `runIf` on any test or block. Give each test a distinct title.
- Test 1, the stamped request (ac-request-stamped). With the auditor answering a valid stamped report, the single shell call's stdin parses to an object whose keys are exactly `$schema` and `phases`. `$schema` equals `https://docs.phax.run/schemas/plan-audit-request/0.52.0.json`, and `phases` equals the projection (the ordered phases, each with its planned create and edit files).
- Test 2, an unstamped answer (ac-unstamped-answer-refused). The auditor answers `{"findings": [{"message": "m", "phases": ["phase-01"]}]}`. The report then holds exactly one finding with check `advisory`, severity `warning` and phase `null`. Its message starts with `the plan auditor failed: `, contains `carries $schema`, and contains `https://docs.phax.run/schemas/plan-audit-report/0.52.0.json`. No finding has message `m`, and no finding has severity `error`.
- Test 3, a table (`it.fails.each` or one `it.fails` looping over rows) of three answers carrying the same findings (ac-wrong-stamp-refused). `$schema` `https://docs.phax.run/schemas/architecture-report/0.26.0.json` expects the message to contain `architecture-report is not read by this phax`. `https://docs.phax.run/schemas/plan-audit-report/99.0.0.json` expects `is newer than this phax`. `https://docs.phax.run/schemas/plan-audit-report/0.51.0.json` expects `is an older shape`. Each row expects exactly one advisory warning with phase `null`, starting `the plan auditor failed: `, containing its reason and `https://docs.phax.run/schemas/plan-audit-report/0.52.0.json`, with no finding `m` and no `error` finding.
- Hardcode `0.52.0` in the URLs: it is the format's birth stamp, which the release cut keeps. Do not import CURRENT_STAMPS or any reader that phase-06 will add.
- Each test must fail on its own assertion against today's code, never on a missing module, export or type. Today the request carries no `$schema`, and the lint reads every answer's findings whatever its `$schema`. Run the file: every marked test passes (its inner assertion fails). If one of them passes unmarked, it is not an acceptance test of a change. Remove it and say so in the handoff.
- Do not edit `tests/integration/lintPlan.test.ts` or any source file in this phase.

### Planned files to create

- `tests/integration/planAuditorStamped.acceptance.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Boundary contracts

Consumer: a plan auditor command, which reads phax's request on stdin and prints its answer. Producer: the lintPlan use case (`phax plans lint`). Contract under test: the stdin request is `{ $schema: plan-audit-request/0.52.0, phases }` and nothing else; the answer is read only when its `$schema` names plan-audit-report from the current stamp up to the running release; any refusal is one advisory warning naming the reason and the URL phax reads, and never changes the exit code.

### Test strategy

- the plan auditor's stdin is a JSON object with exactly $schema and phases, $schema naming plan-audit-request at 0.52.0 — small · example · the fake shell's recorded stdin against the expected object · acceptance · ac-request-stamped
- an answer without $schema is exactly one advisory warning saying it lacks $schema and naming the plan-audit-report URL, none of its findings, and no error — small · example · the lint report's findings · acceptance · ac-unstamped-answer-refused
- an answer of another format, a newer release or an older stamp is exactly one advisory warning naming its reason and the URL phax reads, none of its findings, and no error — small · table · one row per $schema with its reason text and the lint report's findings · acceptance · ac-wrong-stamp-refused

### Implementation order

1. Copy the minimal lint runner and plan text into the new file.
2. Write the request test, the unstamped test and the three-row table, each marked with `.fails`.
3. Run the file and confirm every marked test fails on its assertion.

### Excluded scope

- Any change to src/ or to the existing lint tests (phase-06).
- The stamped answer's findings test, which already passes today and is phase-06's in-phase test.
- The example auditor and docs.

### Verification

`pnpm test tests/integration/planAuditorStamped.acceptance.test.ts` is green with every test marked `.fails`. Removing a marker by hand shows that test failing on its assertion (no `$schema` in the stdin, or the finding `m` reported), not on an import or type error.

### Expected handoff content

The file path and every test title. For each test, the assertion it fails on against today's code. Any test removed because it passed unmarked. Any deviation from the planned file lists, with the reason.

### Commit subject

`test(lint): acceptance tests of the versioned plan auditor`

### Commit body

Frozen acceptance tests for the plan auditor boundary of `phax plans lint`, marked as expected to fail until the next phase versions it. The auditor receives a request stamped plan-audit-request 0.52.0 with exactly $schema and phases. An answer without $schema, naming another format, a newer release or an older stamp is one advisory warning naming the reason and the URL phax reads, never its findings and never an error.

---

## phase-06 — Version the plan auditor's request and answer {#phase-06-versioned-auditor}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** high
**Assignment reason:** The repository's planning skill now defaults to claude-sonnet-5-6, which the installed phax 0.51.0 catalog does not know; claude-sonnet-5-5 is the model 0.51.0 knows, at high because the phase crosses the schema, app, CLI help, docs and example layers and must pass frozen acceptance tests it cannot adjust.

`phax plans lint` writes the plan auditor a request stamped `plan-audit-request`, and reads its answer as a `plan-audit-report`, the way the architecture provider's report is read. An answer that is unstamped, of another format, newer or older is one advisory warning naming the reason and the URL phax reads. The help, the README's Plan auditor section, upgrading.md and the hello-world example auditor say so. This phase passes phase-05's acceptance tests.

### Detailed instructions

- In `src/schemas/persisted.ts`, add `"plan-audit-report"` to `ReportFormatId` and add `readPlanAuditReport(input, bounds = { current: CURRENT_STAMPS["plan-audit-report"], running: PHAX_RELEASE })`, which calls `readReport("plan-audit-report", decodePlanAuditReportFile, input, bounds)`, beside `readArchitectureReport`. Extend the comment at the top of the file that lists the reports read, and `readReport`'s doc. The bridge is the only `src/` module other than `src/schemas/planAudit.ts` that names `decodePlanAuditReportFile`.
- In `src/app/planAuditor.ts`, follow `src/app/architectureProvider.ts`. Stamp the request with `withSchemaUrl("plan-audit-request", request)`, and run `runProviderQuery` with a pass-through decode (`(raw: unknown) => Result.succeed(raw)`). Read the answer with `readPlanAuditReport`. A `ReportError` becomes `PlanAuditorError` with `message: describeReportError(error)`, so `auditorFailureFinding` renders `the plan auditor failed: a plan-audit-report document carries $schema; this phax reads https://docs.phax.run/schemas/plan-audit-report/0.52.0.json`. A process failure keeps today's mapping. On success, return the report without `$schema`. Keep the 30 s cap.
- In `src/schemas/planAudit.ts`, remove `PlanAuditResponseSchema`, `PlanAuditResponse` and `decodePlanAuditResponse`, and remove the existing cases of `decodePlanAuditResponse` from `tests/unit/schemas/planAudit.test.ts`, keeping the stamped-format cases phase-04 added. Type the auditor's answer as `Omit<PlanAuditReportFile, "$schema">`, or the package's `LatestPlanAuditReport` if `src/` may import it (it may not, if that breaks a layer rule). Update `src/app/lintPlan.ts` and `src/domain/plan/lint.ts` only where the type name changes. `auditorFailureFinding` and the fan-out stay as they are.
- Rewrite the advisory sentence of `phax plans lint`'s help in `src/cli/definitions/plansLint.ts` (the `help` string and the `checks` topic), following the write-docs skill and rewriting each touched sentence whole. phax writes a `plan-audit-request` on the auditor's stdin: its `$schema` and the plan projection, the ordered phases each with its planned create and edit files, and nothing else. It reads the answer only as a `plan-audit-report` carrying `$schema`. An answer without `$schema`, of another format, newer than this phax or older than the format's current stamp is a single warning naming the URL phax reads. Advisory findings never affect the exit code. Then run `pnpm gen:usage-spec` and `pnpm docs:cli`, which regenerate phax.usage.kdl, docs/cli/reference.md and the README's generated section.
- Rewrite the README's `### Plan auditor` paragraph whole, following the write-docs skill, for a reader who writes or maintains an auditor. Use the §11 example: phax.json registers `"planAuditor": { "command": "node ./audit-plan.mjs" }`. The auditor reads `{"$schema": "https://docs.phax.run/schemas/plan-audit-request/0.52.0.json", "phases": [...]}` on stdin and prints `{"$schema": "https://docs.phax.run/schemas/plan-audit-report/0.52.0.json", "findings": [...]}`. An answer without `$schema` becomes the one warning `the plan auditor failed: a plan-audit-report document carries $schema; this phax reads https://docs.phax.run/schemas/plan-audit-report/0.52.0.json`. Link the two schemas' URLs.
- Add a 0.52.0 entry to `docs/upgrading.md` in the file's existing style. A plan auditor now receives a stamped request (`$schema` beside `phases`), and must stamp its answer with the `plan-audit-report` `$schema`. phax refuses an unstamped answer, with no fallback, as one advisory warning.
- Update `examples/hello-world/audit-plan.mjs`. It reads `phases` from the stamped request (the request's `$schema` is ignored or checked to name `plan-audit-request`) and prints `{ "$schema": "https://docs.phax.run/schemas/plan-audit-report/0.52.0.json", findings }`. Update `tests/integration/exampleProviders.test.ts` so the example's answer is read through the lint, or through `readPlanAuditReport`, and its findings come back.
- Update the existing tests to the stamped boundary. In `tests/integration/lintPlan.test.ts`, the advisory block's fake stdouts carry the plan-audit-report `$schema`, and "sends exactly the phase projection" expects the `$schema` key too. Update `tests/integration/planAuditor.test.ts` likewise. Add an in-phase test in lintPlan.test.ts with the spec's stamped answer, `{"$schema": ".../plan-audit-report/0.52.0.json", "findings": [{"message": "m", "phases": ["phase-01"]}]}`: it gives one advisory warning `m` on phase-01 and no error. Add another that decodes the stdin phax sent with the schemas package's `parsePlanAuditRequest` as shape `next`.
- In `tests/integration/planAuditorStamped.acceptance.test.ts`, remove every `.fails` marker. That is the only change to that file: no title, assertion, row or helper changes. If an acceptance test cannot pass without another change, stop and say so in the handoff.
- Search the repository for any remaining unstamped auditor fixture (`git grep -n 'findings: \[' tests/ examples/` and `planAuditor`) and update the ones the lint now refuses. Fixtures under `tests/fixtures/helpTopics/` change only if a test that pins the plans lint help fails, and then to the regenerated text.

### Planned files to create

- (none)

### Planned files to edit

- `src/schemas/persisted.ts`
- `src/schemas/planAudit.ts`
- `src/app/planAuditor.ts`
- `src/cli/definitions/plansLint.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`
- `README.md`
- `docs/upgrading.md`
- `examples/hello-world/audit-plan.mjs`
- `tests/integration/lintPlan.test.ts`
- `tests/integration/planAuditor.test.ts`
- `tests/integration/exampleProviders.test.ts`
- `tests/integration/planAuditorStamped.acceptance.test.ts`
- `tests/unit/schemas/planAudit.test.ts`

### Optional files that may be edited

- `src/app/lintPlan.ts`
- `src/domain/plan/lint.ts`
- `src/domain/plan/projection.ts`
- `tests/unit/planProjection.test.ts`
- `tests/unit/planLint.test.ts`
- `tests/fixtures/helpTopics/artifact-plans-review.json`
- `tests/integration/helpTopics.test.ts`

### Boundary contracts

Consumer: a plan auditor command (the operator's, and examples/hello-world/audit-plan.mjs). Producer: `queryPlanAuditor` in `src/app/planAuditor.ts`, called by `lintPlan`. Contract: phax writes `{ $schema: plan-audit-request/<current stamp>, phases: [{ id, files }] }` on stdin and reads the answer through the bridge's `readPlanAuditReport` (`src/schemas/persisted.ts`): only a `plan-audit-report` stamp from the format's current stamp up to the running release is read; every refusal is a `PlanAuditorError` whose message is `describeReportError`'s line, rendered by `auditorFailureFinding` as one advisory warning. The app layer reaches the decoder only through the bridge.

### Test strategy

- a stamped plan-audit-report answer's findings are advisory warnings naming their phases, and the exit code is what the other checks alone give — small · example · the lint report's findings for the spec's example answer · in-phase · ac-stamped-answer-findings
- the request phax writes on the auditor's stdin decodes with the schemas package as plan-audit-request, shape next — small · example · parsePlanAuditRequest on the recorded stdin · in-phase · ac-request-stamped
- the hello-world example auditor reads the stamped request and its stamped answer is read back with its findings — medium · smoke · the example's findings for a plan that touches src without its test · in-phase · ac-stamped-answer-findings
- the plan auditor run as a real process with a stamped answer is read, and an unstamped one is one failure warning — medium · example · queryPlanAuditor's result against a scripted node auditor · in-phase · ac-unstamped-answer-refused

### Implementation order

1. readPlanAuditReport in the bridge.
2. Stamp the request and read the answer in src/app/planAuditor.ts; remove the unversioned decoder and its unit cases.
3. Update lintPlan.test.ts, planAuditor.test.ts and the example with its test.
4. Remove the acceptance markers and run the acceptance file.
5. Rewrite the help, regenerate the usage spec and reference, then the README section and upgrading.md.

### Excluded scope

- A fallback that reads an unversioned auditor answer.
- Changing the request's projection beyond $schema, or the auditor's 30 s cap.
- Editing tests/unit/architecturalGuards.test.ts or phax.json.
- Any change to the acceptance tests other than removing their `.fails` markers.

### Verification

In a temporary repository whose phax.json registers the hello-world auditor, `pnpm dev plans lint <plan>` prints the example's advisory warnings. With an auditor that prints `{"findings": []}`, it prints `warning advisory: the plan auditor failed: a plan-audit-report document carries $schema; this phax reads https://docs.phax.run/schemas/plan-audit-report/0.52.0.json` and exits 0. The acceptance file passes with no marker left.

### Expected handoff content

The signature of `readPlanAuditReport` and how `queryPlanAuditor` maps a `ReportError`. The exact warning line for an unstamped answer. The removal of `decodePlanAuditResponse` and of its unit cases. Each test fixture updated to a stamped answer. Confirmation that the acceptance file's only change is the removed markers. Any deviation from the planned file lists, with the reason.

### Commit subject

`feat(lint): version the plan auditor's request and answer`

### Commit body

Every JSON document crossing a provider boundary carries $schema (decision of 2026-10-06), and the plan auditor was the last one without it. `phax plans lint` now writes the auditor a plan-audit-request carrying $schema beside the phases. It reads the answer through the bridge as a plan-audit-report, as the architecture report is read. An answer without $schema, of another format, newer than this phax or older than the current stamp is one advisory warning naming the reason and the URL phax reads, and never changes the exit code. There is no unversioned fallback.

The help, the regenerated reference, the README's Plan auditor section, upgrading.md and the hello-world example auditor follow.
