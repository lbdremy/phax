---
status: Completed
source-spec: docs/specs/2612110752-stamped-run-files-follow-up.md
completes-spec: true
approved:
  date: 2026-12-11
  baseline: 6a4f672
---
# Stamped run files follow-up

This plan closes the five gaps #319 (stamped-run-files) left before the 0.47.0 cut, which stays held until this run merges. It does four things:

- Every writer of a stamped run file that does not read first now reads the existing file through the bridge and refuses a newer stamp, writing nothing. These are publishing (`phax publish-pr` and run completion's auto-publish), review-handoff generation (`phax review-handoff` and run completion), and a fresh phase entry's model-resolution.json, security.json and agent-binding.json.
- The security-posture JSON Schemas refuse an empty `beforeGate:` origin, and a corpus-wide parity check holds every published snapshot to its decoder wherever JSON Schema can say so.
- `adjust-plan-sessions/<plan slug>/session.json` becomes the stamped format `adjust-plan-session`, with a pre-schema shape, and is read only through the bridge on every path.
- The `phax ls` help and the docs say what 0.47.0 does.

Order (every phase stays green):

1. phase-01 writes the acceptance tests of the three newer-stamp refusals (publish, review handoff, fresh phase entry) against today's entries, each marked as expected to fail.
2. phase-02 makes those writers read first and removes the markers.
3. phase-03 fixes the `beforeGate:` rendering in the JSON Schema renderer and adds the two refused corpus cases.
4. phase-04 adds the schema-decoder parity check across every registered format, with its beyond-JSON-Schema marks and released-gap list, and fixes any gap JSON Schema can express in an unreleased snapshot.
5. phase-05 registers `adjust-plan-session` completely, and `phax adjust-plan` reads session.json only through the bridge.
6. phase-06 corrects the `phax ls` help.
7. phase-07 does the docs and NEXT_STEPS.md.

Guard lifts. The operator merges these into `tests/unit/architecturalGuards.test.ts` before `phax run`, exactly as the spec's §6 names them, and restores them after the merge. No phase edits that file.

- `CLOSURE_SRC_PENDING` lists exactly `src/schemas/adjustPlanSession.ts` and `src/schemas/history/adjust-plan-session/pre-schema.ts`.
- `type BridgePendingFormat = "adjust-plan-session"`. The restore adds `decodeAdjustPlanSessionFile` to `BRIDGE_ONLY_DECODERS` and both modules to `CLOSURE_SRC_ALLOWLIST`.

Two things stop a phase, and the phase says so in its handoff:

- any other `src/` module would enter the schemas package closure. `src/schemas/adjustPlanSession.ts` imports only `effect`, `./providerId.js` and `./schemaUrl.js`. The frozen module imports only `effect`.
- a `decode<Format>File` would be named anywhere in `src/` other than its declaring module and `src/schemas/persisted.ts`. App code calls the bridge's `read<Format>File` readers, never a decoder.

Rules every phase keeps:

- Regenerated files change only through the repo's scripts, never by hand:
  - `pnpm exec tsx scripts/schemas-check.ts --write` writes `packages/schemas/snapshots/**`, `packages/schemas/history.lock.json`, `packages/schemas/src/generated/index.ts`, `packages/schemas/shipped-json.json` and the `CURRENT_STAMPS` entries in `src/schemas/release.ts`. Run it without `--write` afterwards and make it pass.
  - `pnpm gen:usage-spec` writes `phax.usage.kdl`.
  - `pnpm docs:cli` writes `docs/cli/reference.md` and the README CLI summary.
  - The one exception is `tests/behaviourCorpus/baseline/package-exports.json`, which has no generating script (see Technical arbitrations).
- Protected files no phase edits: `.oxlintrc.json`, `.oxfmtrc.json`, `knip.json`, `knip-baseline.json`, `lint-baseline.json`, `tsconfig*.json`, `packages/schemas/tsconfig.build.json`, vitest configs, `tests/unit/architecturalGuards*.test.ts`, `.github/workflows/**`, `.github/rulesets/**`, `phax.json`, `scripts/lint-baseline.ts`, `scripts/lintBaseline.ts`, `scripts/knip-baseline.ts`, `scripts/knipBaseline.ts`. New lint disables are refused, so tests use no unsafe type assertions (`as` on parsed JSON goes through a guard or a schema decode).
- `tsconfig.json` sets `noUnusedLocals`, and knip runs `--production --strict` against a protected baseline. A phase adds only exports that production code or the schemas package uses by the end of that phase.
- 0.47.0 is unreleased and held. New and changed current shapes are stamped 0.47.0 through a `next` snapshot.
- A test never writes the literal `0.47.0` or `next` where a helper exists. It takes stamps from `PHAX_RELEASE`, `CURRENT_STAMPS`, `currentSchemaUrl` and `CURRENT_SHAPES`, and builds a newer stamp one minor above `PHAX_RELEASE`.
- Behaviour-corpus refusal wording uses the tokens `{package-version}` and `{older-than-release:0.47.0}`, never the literal release. Refused current cases are named `constraint <path> <keyword>`. The release rehearsal (`scripts/release.sh`) is the operator's and is not run by a phase.
- Tests never read `~/.phax`, `~/.claude`, `~/.codex`, `~/.vibe` or the global git config. They use a temporary PHAX home, `tests/helpers/isolateGit.ts`, the fake backend and recording fake providers. A test that starts the phax CLI as a process gets its own temporary repository. Fixtures use made-up names (garden-sync, example.garden-sync, /work/garden, example.com).
- Each phase's handoff lists the corpus case names it added or changed, and every file it regenerated with the command used.

## Gate profile

`standard`

## Required commands

- `pnpm exec tsx`
- `pnpm gen:usage-spec`
- `pnpm docs:cli`
- `pnpm test:property:deep`
- `git log`

Every command above is already in `security.agentCommands` of phax.json, so no security configuration change is needed. Each one is used as follows:

- `pnpm exec tsx` runs `scripts/schemas-check.ts`: with `--write` it regenerates snapshots, stamps, lock lines and shipped JSON, and without it it checks them.
- `pnpm gen:usage-spec` and `pnpm docs:cli` regenerate `phax.usage.kdl` and `docs/cli/reference.md` after the `phax ls` help change.
- `pnpm test:property:deep` runs the persisted-format properties once after `adjust-plan-session` is registered.
- `git log` finds the shape of session.json phax wrote before, for the frozen module.

## Technical arbitrations

- How the `beforeGate:` gap is closed (§10 left open): in the renderer only. The frozen security-posture pre-schema module cannot change, and its snapshot must stay its render, so only a renderer rule closes both snapshots. The rule lives in `src/schemas/publishedJsonSchema.ts`, or in `draft07Document` in `src/schemas/schemaUrl.ts` if that is where the AST is reachable. A `Schema.TemplateLiteral` part that is a string carrying a non-empty (min length ≥ 1) check renders `[\s\S]+` in place of `[\s\S]*?`. `src/schemas/securityPosture.ts` is not changed, so the decoder and its refusal wording stay as they are. Only the three security-posture patterns render differently, and the schemas check proves no released snapshot changes. Loss accepted: the renderer carries one rule specific to template literals.
- The corpus marking (§10 left open). A refused case whose rule JSON Schema cannot express carries `"jsonSchema": { "kind": "beyond", "rule": "<the rule in words>" }` beside `name`, `input` and `expected`. `tests/behaviourCorpus/corpus.ts` accepts that key only on a case whose `expected` is a refusal, with a non-empty `rule`, and a capture keeps it. Loss accepted: 42 case files gain a mark on their newer-release case, one line each.
- Where released gaps are listed (§10 left open): in one new file, `tests/behaviourCorpus/releasedGaps.json`, outside `cases/` so the case walk never reads it. It holds `{ "gaps": [{ "format", "snapshot", "case", "rule" }] }`, where `snapshot` is an X.Y.Z release or `pre-schema`. A gap belongs to a snapshot, not to a case, and a released snapshot never changes, so the list sits beside the corpus rather than inside a case.
- Where the parity check lives (§10 left open): the logic goes in a new pure helper, `tests/helpers/snapshotParity.ts`. It takes the corpus format files, a snapshot loader, the release ledger and the released-gap list, and returns findings naming the format, the shape and the case. Its test, `tests/unit/schemasPackage/snapshotParity.test.ts`, runs it on the real tree (no finding) and on in-memory altered copies (the spec's catch and released-gap criteria). The unknown-key test in `tests/unit/schemasPackage/preSchemaModules.test.ts` stays as it is, because it probes an extra key no corpus case holds.
- Which snapshot judges a case. A format file's `shapes[<shape>]` cases use `<shape>.schema.json`. An accepted current case uses the snapshot of the shape its expectation names (through `shapeAt` with the tree's ledger). A refused current case uses the snapshot of the release its `$schema` names when the format has that snapshot, else the current shape's (`CURRENT_SHAPES`). A snapshot is unreleased when it is `next`, or when it is `pre-schema` and the format has no X.Y.Z snapshot in `packages/schemas/releases.json`. Every other snapshot is released.
- The refusals' exit codes (§10 left open), each within its command's existing error family. `phax publish-pr`: `ReviewFailedError` (exit 1), whose message is the bridge's message alone. `phax review-handoff`: `ReviewFailedError` (exit 1), carrying the bridge's message. A fresh phase entry: a new domain error, `RunFileNewerError { message, file }` in `src/domain/errors.ts`, surfaced by `phax run` and `phax resume` the way `RoutingRefusedError` is. `phax adjust-plan`: its existing `refused` result. At run completion, a refused auto-publish takes the existing non-fatal path: the run stays review_open and the message is printed as a `[phax] Warning:` line. A refused handoff takes the path a handoff failure takes today.
- One read-first helper. A new `src/app/newerRunFile.ts` exports `newerRunFileMessage(path, read)`, which reads `path` through the `FileSystem` port and runs the given bridge reader. It answers the bridge's message only when the read fails with reason `newer-release`. In every other case it answers null, so the writer proceeds as it does today: the file is absent, the read errors, the content is not JSON, or it is undecodable, pre-schema or current. Publishing, review handoff, the fresh phase entry and adjust-plan all use it, so §5.7's 'only a newer stamp changes what a writer does' is one function.
- A fresh phase entry checks before anything else in `resolvePhaseAgent` (src/app/executePlan.ts), which both fresh-entry paths call. It reads model-resolution.json with `readModelResolutionFile`, security.json with `readSecurityPostureFile` (any shape: a pre-schema posture is not a newer stamp) and agent-binding.json with `readAgentBindingFile`, and fails on the first newer stamp, before routing, before any write and before any session.
- An acceptance pair only for the three newer-stamp refusals (ac-publish-refused, ac-handoff-refused, ac-entry-refused). Their entries already exist, so their acceptance tests fail on their assertions today without stubs, and freezing them keeps phase-02 from narrowing what 'writes nothing' means. ac-older-replaced already passes today, so an expected-failure marker cannot hold it, and it is an in-phase test of phase-02. The parity, format, help and docs criteria judge new internals or generated text, so they are in-phase tests. Loss accepted: those criteria are not frozen before their code.
- `tests/behaviourCorpus/baseline/package-exports.json` has no generating script (the Effect 3 capture script is retired), so phase-05 adds exactly the new runtime export names of `packages/schemas/src/index.ts`, in sorted position, as #319 did. `tests/unit/behaviourCorpus/package.test.ts` checks the result. Loss accepted: a hand edit to a baseline, limited to the names the format adds.
- adjust-plan-session follows code-review-session's pattern exactly. Current-shape module: `AdjustPlanSessionFileSchema`, `decodeAdjustPlanSessionFile`, `encodeAdjustPlanSessionFile`, the types `AdjustPlanSessionFile` and `AdjustPlanSession` (= the file without `$schema`). Frozen module: `AdjustPlanSessionPreSchemaSchema` and `decodeAdjustPlanSessionPreSchema`, with excess refused as today. Bridge: `readAdjustPlanSessionFile: Reader<RunFileRead<AdjustPlanSession>>`, label `adjust-plan session`, lifted by dropping `version`. Package: `adjustPlanSessionFormat`, `parseAdjustPlanSession`, `toLatestAdjustPlanSession`, `LatestAdjustPlanSession`, `AdjustPlanSessionShapes` and `AdjustPlanSessionShape` in `packages/schemas/src/formats/runFiles.ts`, exported with `AdjustPlanSessionSchema` and `AdjustPlanSessionPreSchemaSchema`.

---

## phase-01 — Acceptance tests for the newer-stamp refusals of three writers {#phase-01-acceptance-read-first}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases; medium effort because the tests drive existing entries through existing harnesses.
**Acceptance phase:** passed by phase-02
**Acceptance test files:** `tests/integration/readFirstWriters.test.ts`

Freeze, before any code changes, what 'refuse a newer stamp and write nothing' means for publishing, review-handoff generation and a fresh phase entry. These are acceptance tests against today's entries, each marked as expected to fail.

### Detailed instructions

- Read the preamble first, then: `src/app/publishRun.ts` (`publishRun`, `writeRecordAndReport`), `src/cli/definitions/publishPr.ts` (`makePublishPrCommand` and its `deps.gitLayer` / `deps.githubLayer`), `src/app/reviewHandoff.ts` (`generateReviewHandoff`), `src/cli/definitions/review.ts` (the review-handoff command), `src/app/executePlan.ts` (`resolvePhaseAgent` and its two call sites, and the write of agent-binding.json after it), `src/schemas/persisted.ts` (the newer-stamp message: `<file>: <label> <X.Y.Z> is newer than this phax (<release>) — upgrade phax to read it`). Read the harnesses of `tests/integration/publishRun.test.ts`, `tests/unit/cli/publishPr.test.ts`, `tests/integration/reviewHandoff.test.ts`, `tests/integration/reviewHandoffCommand.test.ts`, `tests/integration/executePlan.test.ts` and `tests/integration/stampedRunFiles.test.ts`, and reuse their existing helpers by import.
- Create `tests/integration/readFirstWriters.test.ts`, the only acceptance test file. Put every fixture builder it needs inside this file, or import existing helpers unchanged. Do not create or edit a helper file: a helper outside the acceptance file is not frozen with it.
- The newer stamp is built from the running release, never written as a literal: one minor above `PHAX_RELEASE` (e.g. via the same helper `tests/unit/schemas/stampedRunFiles.test.ts` uses), giving `https://docs.phax.run/schemas/<format>/<newer>.json`. The stamped document's other keys are a valid current document of the format, built from an existing test document (e.g. `tests/unit/schemasPackage/documents.ts`).
- describe 'publishing a run whose publication.json is newer' (ac-publish-refused): a review_open run named garden-sync (namespace example) whose publication.json carries the newer stamp, published with a recording fake Git and a recording fake GitHub. Drive it through `makePublishPrCommand` with injected layers when the CLI harness allows, else through `publishRun` with the fake layers. Assert: the command fails (non-zero / `ReviewFailedError`) with a message that contains `publication.json` and `upgrade phax`; the fake Git recorded no `pushBranch`; the fake GitHub recorded no create or update of a pull request; publication.json and final-report.md are byte for byte as before (final-report.md as seeded, or still absent when it was absent).
- describe 'regenerating the review handoff over a newer reconciliation' (ac-handoff-refused): a run in review whose global-file-reconciliation.json carries the newer stamp, with seeded global-file-reconciliation.md, review-handoff.md and final-report.md. Run the review-handoff entry (`generateReviewHandoff`, or the command when its harness is direct). Assert: it fails with a message containing `global-file-reconciliation.json` and `upgrade phax`; the four files are byte for byte as before.
- describe 'entering phase-02 fresh over a newer agent-binding.json' (ac-entry-refused): a two-phase run with a recording fake provider whose phase-02 folder holds, before phase-02 is entered, an agent-binding.json carrying the newer stamp, and no model-resolution.json or security.json. Find a deterministic seam that the existing harness offers, and say in the handoff which one you used. For example, the fake provider's phase-01 turn writes the file into the run folder, or the run stops after phase-01 and the test seeds the file before resuming. Assert: the fake provider started no session for phase-02; phase-02/agent-binding.json is byte for byte as before; phase-02 holds no model-resolution.json and no security.json; the run fails with a message containing `phase-02/agent-binding.json` (the path) and `upgrade phax`.
- Mark every test with `it.fails` (the acceptance provider's marker). No `skip`, `todo`, `only`, `skipIf` or `runIf` anywhere in the file, and give every test in a block a distinct title.
- Check each test fails for the reason it states: temporarily run it without its marker and confirm the failure is an assertion about the push, the pull request, the bytes or the missing refusal, not a setup error, a missing export or a type error. Put the marker back before committing. Record each observed failure in the handoff.
- Do not change any `src/` file.

### Planned files to create

- `tests/integration/readFirstWriters.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Boundary contracts

Consumer: the acceptance tests. Producers: `publishRun` / `phax publish-pr` and `generateReviewHandoff` / `phax review-handoff` (cli → app), and the phase entry inside `executePlan` (app → ports through the fake provider, fake Git and fake GitHub). The stable shape is the observable effect only: the failure and its message, the recorded fake calls, and the bytes of the run-folder files. Tests never assert on a helper, a call order or an internal type.

### Test strategy

- publishing a run whose publication.json is stamped by a newer phax fails naming the file, pushes nothing, opens or updates no pull request and leaves publication.json and final-report.md byte for byte — medium · example · the recording fake Git and GitHub calls, the seeded file bytes and the bridge's message · acceptance · ac-publish-refused
- regenerating the review handoff over a newer global-file-reconciliation.json fails naming the file and leaves its .json, its .md, review-handoff.md and final-report.md byte for byte — medium · example · the seeded file bytes and the bridge's message · acceptance · ac-handoff-refused
- entering phase-02 fresh over a newer agent-binding.json starts no session, writes no model-resolution.json or security.json and fails naming phase-02/agent-binding.json — medium · example · the recording fake provider's sessions, the phase folder's files and the bridge's message · acceptance · ac-entry-refused

### Implementation order

1. Read the entries and the existing harnesses.
2. Write the publication test, then the review-handoff test, then the phase-entry test.
3. Check each one fails on its assertion without its marker; restore the markers.

### Excluded scope

- Any change under `src/` (phase-02).
- The older-or-unreadable replacement criterion (ac-older-replaced), which passes today and is an in-phase test of phase-02.
- `phax adjust-plan` (phase-05).

### Verification

With the markers in place, `pnpm test` is green. Removing one test's marker locally turns that test red on an assertion about pushes, pull requests, bytes or the missing refusal; record each in the handoff. The acceptance provider's `authored` verdict finds every test in the file marked.

### Expected handoff content

- The exact path `tests/integration/readFirstWriters.test.ts` and its describe/test titles.
- The seam used to seed phase-02/agent-binding.json before phase-02 is entered, and the entry (command or use case) each test drives.
- For each test, the assertion it fails on today without its marker.
- Any deviation from the planned file lists, with the reason.

### Commit subject

`test(run-files): acceptance tests for newer-stamp refusals of three writers`

### Commit body

Freeze what refusing a newer stamp means for publishing, review-handoff
generation and a fresh phase entry: the command fails naming the file and
saying to upgrade phax, nothing is pushed or started, and every file is left
byte for byte. Each test is marked as expected to fail; the next phase makes
the writers read first and removes the markers.

---

## phase-02 — Publishing, review handoff and a fresh phase entry read first {#phase-02-read-first-writers}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases; medium effort because each writer follows the read-first pattern review-code already holds.

Publishing, review-handoff generation and a fresh phase entry read their existing run files through the bridge first and refuse a newer stamp, writing nothing and starting nothing. Every other read outcome keeps today's behaviour, and the frozen acceptance tests pass.

### Detailed instructions

- Read the preamble first (Technical arbitrations: the helper, the exit codes, the phase-entry check), then `tests/integration/readFirstWriters.test.ts` (frozen: your only change to it is removing every `.fails` marker), `src/schemas/persisted.ts` (`readPublicationFile`, `readGlobalFileReconciliationFile`, `readModelResolutionFile`, `readSecurityPostureFile`, `readAgentBindingFile`, `PersistedReadError.reason`), `src/app/reviewCode.ts` (`readExistingCodeReviewSession`, the F1 pattern) and `src/ports/fs.ts`.
- Create `src/app/newerRunFile.ts` exporting `newerRunFileMessage(path: string, read: (file: string, input: unknown) => Result.Result<unknown, PersistedReadError>): Effect.Effect<string | null, never, FileSystem>`. It answers the read's message only when the read fails with `reason === "newer-release"`, and null in every other case: the file is absent, `readText` errors, the content is not JSON, or it is undecodable, pre-schema or current. Give it a header comment saying it is the one place a writer of a stamped run file asks whether a newer phax wrote it.
- Add `RunFileNewerError` to `src/domain/errors.ts` as a `Data.TaggedError("RunFileNewerError")<{ readonly message: string; readonly file: string }>`, with a doc comment.
- Publishing (`src/app/publishRun.ts`): add `"refused"` to `PublicationResultKind`. As the first step of `publishRun`, right after the `publish.run` step-started event and before the review-handoff precondition (whose `fail` writes publication.json), call `newerRunFileMessage(join(info.runPath, PUBLICATION_FILENAME), readPublicationFile)`. On a message, record the step as failed in telemetry and return `{ kind: "refused", failureReason: message }`, with no record. Write nothing, push nothing and call no GitHub operation.
- `src/cli/definitions/publishPr.ts`: a `refused` publication fails with `ReviewFailedError` whose message is the bridge's message alone (no 'Publication failed' prefix, no retry hint), so exit 1.
- Run completion (`src/app/executePlan.ts`, the auto-publish block): when `publishRun` answers `refused`, print `[phax] Warning: <message>` through `output.warn` and leave the run review_open (the existing non-fatal path).
- Review handoff (`src/app/reviewHandoff.ts`): as the first step of `generateReviewHandoff`, before `generateGlobalReconciliation`, call `newerRunFileMessage(join(info.runPath, "global-file-reconciliation.json"), readGlobalFileReconciliationFile)`. On a message, fail with `RunFileNewerError` and add it to the error union. Make `src/cli/definitions/review.ts` map it to `ReviewFailedError` carrying the bridge's message unchanged. Make every other caller (`src/app/effectRunner.ts` at run completion) handle it the way it handles `ReviewHandoffArtifactMissingError` today.
- Fresh phase entry (`src/app/executePlan.ts`): at the very start of `resolvePhaseAgent`, before `resolveSecurityPolicy` and routing, check `model-resolution.json` (`readModelResolutionFile`), `security.json` (`readSecurityPostureFile`, which reads any shape) and `agent-binding.json` (`readAgentBindingFile`) in `phaseFolderPath`, in that order. On the first message, fail with `RunFileNewerError { message, file }`. Add the error to the effect's union and surface it from `phax run` and `phax resume` exactly as `RoutingRefusedError` is surfaced (follow it through the run's error handling and CLI definitions). Update the comment above `resolvePhaseAgent`.
- Do not change the writers that already read first (code-review-session, config-snapshot, the security.json rewrites of a resume or stop close, the agent-binding patches).
- Remove every `.fails` marker from `tests/integration/readFirstWriters.test.ts` and change nothing else in that file. If an acceptance test seems wrong, do not adjust it: stop and say so in the handoff.
- Older or unreadable files are still replaced (ac-older-replaced). In `tests/integration/stampedRunFiles.test.ts`, add tests for two review_open runs. One has a publication.json holding `"version": 1` and no `$schema`: after `phax publish-pr`, its publication.json starts with `$schema` equal to `currentSchemaUrl("publication")`. The other has a global-file-reconciliation.json that is not JSON: after `phax review-handoff`, it starts with `currentSchemaUrl("global-file-reconciliation")`. Reuse that file's harnesses.
- Create `tests/unit/newerRunFile.test.ts`. It covers `newerRunFileMessage` against an in-memory FileSystem layer, over absent, not JSON, undecodable, pre-schema, current and newer-stamped files: only the newer one answers a message, and it is the reader's message.

### Planned files to create

- `src/app/newerRunFile.ts`
- `tests/unit/newerRunFile.test.ts`

### Planned files to edit

- `src/app/publishRun.ts`
- `src/app/reviewHandoff.ts`
- `src/app/executePlan.ts`
- `src/cli/definitions/publishPr.ts`
- `src/cli/definitions/review.ts`
- `src/domain/errors.ts`
- `tests/integration/readFirstWriters.test.ts`
- `tests/integration/stampedRunFiles.test.ts`

### Optional files that may be edited

- `src/app/effectRunner.ts`
- `src/app/generateGlobalReconciliation.ts`
- `src/cli/definitions/run.ts`
- `src/cli/definitions/resume.ts`
- `src/app/resume.ts`
- `tests/integration/publishRun.test.ts`
- `tests/integration/reviewHandoff.test.ts`
- `tests/integration/reviewHandoffCommand.test.ts`
- `tests/integration/executePlan.test.ts`
- `tests/integration/__snapshots__/executePlan.test.ts.snap`
- `tests/unit/cli/publishPr.test.ts`

### Boundary contracts

cli → app: `publishRun` answers `{ kind: "refused", failureReason }`, and `generateReviewHandoff` fails with `RunFileNewerError`. The CLI renders both as `ReviewFailedError` carrying the bridge's message (exit 1). app → ports: `newerRunFileMessage` reads only through the `FileSystem` port and the bridge's `read<Format>File` readers, never a decoder. app → domain: `RunFileNewerError { message, file }` is the typed failure of a fresh phase entry, surfaced by `phax run` / `phax resume` like `RoutingRefusedError`.

### Test strategy

- only a read failing with reason newer-release answers a message; absent, not-JSON, undecodable, pre-schema and current files answer null — small · table · the reader's own message for the newer file and null for every other row · in-phase
- a publication.json holding version 1 and a global-file-reconciliation.json that is not JSON are each rewritten at their current stamp by publish-pr and review-handoff — medium · example · the rewritten file's first key equals currentSchemaUrl of its format · in-phase · ac-older-replaced

### Implementation order

1. `RunFileNewerError` and `src/app/newerRunFile.ts` with its unit test.
2. Publishing: `publishRun`, `phax publish-pr`, run completion's auto-publish.
3. Review handoff: `generateReviewHandoff`, the review command, run completion's caller.
4. Fresh phase entry: `resolvePhaseAgent` and the run's error surfacing.
5. Remove the acceptance markers, then add the older-or-unreadable tests.

### Excluded scope

- `phax adjust-plan` and session.json (phase-05).
- Writers that already read first (code-review-session, config-snapshot, security.json rewrites, agent-binding patches): unchanged.
- How reading commands such as `phax ls` show a newer publication.json.
- Any lock between two phax releases writing the same run.

### Verification

The unmarked tests in `tests/integration/readFirstWriters.test.ts` pass unchanged apart from their removed markers, and the acceptance provider's `passed` verdict finds no marker left and no changed test. The ac-older-replaced tests show a version-1 publication.json and a non-JSON reconciliation rewritten at their current stamps. `pnpm audit:architecture` shows `src/app/newerRunFile.ts` reaching files only through the FileSystem port.

### Expected handoff content

- The exact path and signature of `newerRunFileMessage` in `src/app/newerRunFile.ts`, and `RunFileNewerError`'s fields in `src/domain/errors.ts`.
- The exit code each refusal gives (`phax publish-pr`, `phax review-handoff`, `phax run` / `phax resume` at a fresh entry), and how run completion reports a refused auto-publish and a refused handoff.
- Confirmation that the only change to `tests/integration/readFirstWriters.test.ts` is the removal of the markers.
- Any deviation from the planned file lists, with the reason.

### Commit subject

`fix(run-files): publish, review handoff and phase entry refuse a newer stamp`

### Commit body

Publishing, review-handoff generation and a fresh phase entry now read their
existing run files through the bridge first. A publication.json,
global-file-reconciliation.json, model-resolution.json, security.json or
agent-binding.json stamped by a newer phax is refused with the bridge's
message: nothing is pushed, no session starts and no file is written. Absent,
not-JSON, undecodable and pre-schema files are replaced as before. One helper,
newerRunFileMessage, decides it for every writer.

---

## phase-03 — The security-posture schemas refuse an empty beforeGate origin {#phase-03-before-gate-origin}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases; medium effort because the change is one rendering rule proved by the existing schemas check.

The published JSON Schemas of security-posture's current and pre-schema shapes reject a protected glob origin of `beforeGate:` with nothing after the colon, as the package does, and still accept `beforeGate:<step id>`. The fix is in the renderer, and the frozen module is untouched.

### Detailed instructions

- Read the preamble first (Technical arbitrations: the renderer rule), then: `src/schemas/publishedJsonSchema.ts`, `draft07Document` in `src/schemas/schemaUrl.ts`, `packages/schemas/build/jsonSchemas.ts` (`renderEntry`, `findJsonSchemaGaps`), `src/schemas/securityPosture.ts` line 39 and `src/schemas/history/security-posture/pre-schema.ts` line 178 (read only: never edit either module), and `packages/schemas/snapshots/security-posture/next.schema.json` (line 196) and `pre-schema.schema.json` (lines 997, 1346).
- Add one renderer rule. A `Schema.TemplateLiteral` part that is a string carrying a min-length check of at least 1 (as `Schema.NonEmptyString` does) renders `[\s\S]+` in place of `[\s\S]*?`. Implement it on the AST before generation where Effect allows (for example by giving each such TemplateLiteral node its corrected JSON Schema). Otherwise, replace exactly the patterns those nodes render, located by walking the AST, never by a global string replace. No other rendered pattern may change. Keep `src/schemas/publishedJsonSchema.ts` importing only `effect` and `./schemaUrl.js`.
- Run `pnpm exec tsx scripts/schemas-check.ts --write`, then without `--write`, and make it pass. Exactly the three security-posture patterns change, to `^beforeGate:[\s\S]+$`. If the check reports any released snapshot as changed, the rule is too wide: narrow it.
- Corpus (`tests/behaviourCorpus/cases/formats/security-posture.json`). Add a refused current case whose first protected glob has origin `beforeGate:`, refused at that origin. Name it in the `constraint <path> <keyword>` form `tests/unit/behaviourCorpus/coverage.test.ts` expects for that constraint. If a case of that name already exists for the origin, change that case's input origin to `beforeGate:` instead of adding a second case with the same name. Add a refused pre-schema case: a version 5 document whose first protected glob has origin `beforeGate:`. Write each `expected` refusal by hand, exactly as the package and the frozen decoder answer it (the replay test checks it). Use the corpus tokens wherever the wording names a release.
- In `tests/unit/schemasPackage/jsonSchemas.test.ts`, add Ajv tests with `new Ajv({ strict: false })`, as `tests/unit/schemasPackage/preSchemaModules.test.ts` does. The committed `next` and `pre-schema` snapshots each reject a document whose first protected glob has origin `beforeGate:`, with the error at instance path `/protectedPaths/globs/0/origin`, and each accept the same document with origin `beforeGate:lint`. Use a current document and a version 5 document.
- Add a renderer unit test, in the same file or `tests/unit/schemas/publishedJsonSchema.test.ts`. A made-up struct with `Schema.TemplateLiteral(["prefix:", Schema.NonEmptyString])` renders `^prefix:[\s\S]+$`, and one with `Schema.TemplateLiteral(["prefix:", Schema.String])` still renders `^prefix:[\s\S]*?$`.

### Planned files to create

- (none)

### Planned files to edit

- `src/schemas/publishedJsonSchema.ts`
- `packages/schemas/snapshots/security-posture/next.schema.json`
- `packages/schemas/snapshots/security-posture/pre-schema.schema.json`
- `tests/behaviourCorpus/cases/formats/security-posture.json`
- `tests/unit/schemasPackage/jsonSchemas.test.ts`

### Optional files that may be edited

- `src/schemas/schemaUrl.ts`
- `packages/schemas/build/jsonSchemas.ts`
- `packages/schemas/shipped-json.json`
- `packages/schemas/history.lock.json`
- `tests/behaviourCorpus/baseline/snapshot-digests.json`
- `tests/unit/schemas/publishedJsonSchema.test.ts`

### Boundary contracts

Producer: the renderer (`renderPublishedJsonSchema` / `draft07Document`) shared by the package build and the schemas check. Consumers: every published snapshot and the package's `json/*.schema.json`. The contract is that a snapshot rejects what its decoder rejects for this construct, and that the render of every other construct, and every released snapshot, is unchanged.

### Test strategy

- the next and pre-schema security-posture snapshots reject origin beforeGate: at protectedPaths.globs.0.origin and accept beforeGate:lint — small · boundary · Ajv validation of the committed snapshots and the error's instance path · in-phase · ac-origin-empty-refused
- a template literal part with a non-empty check renders [\s\S]+ while a plain string part still renders [\s\S]*? — small · example · the rendered pattern strings · in-phase
- the package refuses the new current and pre-schema beforeGate: corpus cases with the recorded wording — small · example · the corpus case's expected refusal · in-phase · ac-origin-empty-refused

### Implementation order

1. The renderer rule and its unit test.
2. Regenerate with the schemas check and confirm only three patterns changed.
3. Corpus cases, then the Ajv snapshot tests.

### Excluded scope

- Editing `src/schemas/securityPosture.ts` or the frozen `src/schemas/history/security-posture/pre-schema.ts`.
- Any released snapshot.
- The corpus-wide parity check (phase-04).

### Verification

`pnpm exec tsx scripts/schemas-check.ts` passes, and the diff of `packages/schemas/snapshots/` is exactly the three security-posture pattern lines. The Ajv tests reject `beforeGate:` and accept `beforeGate:lint` against both committed snapshots. The new corpus cases replay to their recorded refusals.

### Expected handoff content

- Where the renderer rule lives (file and function) and how it finds the template literal parts.
- The corpus case names added or changed in `tests/behaviourCorpus/cases/formats/security-posture.json`.
- Every regenerated file and the command used.
- Any deviation from the planned file lists, with the reason.

### Commit subject

`fix(schemas): render a non-empty template literal part as [\s\S]+`

### Commit body

The security-posture JSON Schemas rendered the protected glob origin
`beforeGate:<step id>` as `^beforeGate:[\s\S]*?$`, accepting an empty step id
the package refuses. The renderer now renders a template literal part with a
non-empty check as `[\s\S]+`, which fixes the current and pre-schema snapshots
without touching the frozen module. The corpus holds a refused current and
pre-schema case with origin `beforeGate:`.

---

## phase-04 — The schema-decoder parity check across every format {#phase-04-snapshot-parity}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief assigns claude-opus-5-5 at high effort to the parity check: it designs a check the repository does not hold yet and judges, format by format, which disagreements JSON Schema can express.

A test holds every registered format's current and pre-schema snapshots to the behaviour corpus. Accepted cases validate, and refused cases are rejected unless they are marked beyond JSON Schema with their rule or listed as a released gap of a released snapshot. The check names the format, the shape and the case of every disagreement.

### Detailed instructions

- Read the preamble first (Technical arbitrations: the marking, the released-gap list, where the check lives, which snapshot judges a case, released vs unreleased), then: `tests/behaviourCorpus/corpus.ts` (`FormatCaseFile`, `isCase`, `shapeAt`, `expectedAt`, `parseReleaseLedger`, `captureCorpusFile`), `tests/unit/schemasPackage/preSchemaModules.test.ts` (Ajv usage, how it loads the corpus), `tests/unit/behaviourCorpus/coverage.test.ts`, `packages/schemas/src/generated/index.ts` (`CURRENT_SHAPES`), `packages/schemas/releases.json` and `scripts/schemas-check.ts` (which parses the corpus through `corpus.ts`).
- Corpus marking: in `tests/behaviourCorpus/corpus.ts`, a case may carry `jsonSchema: { kind: "beyond", rule: string }`. The guard accepts it only when `expected` is a refusal and `rule` is non-empty, and refuses any other key, as today. Export the type, keep `captureCorpusFile` and `flattenFormatFile` carrying the key through, and make sure `scripts/schemas-check.ts` still reads every case file.
- Create `tests/behaviourCorpus/releasedGaps.json` as `{ "gaps": [] }` plus every released gap the check finds. Each entry is `{ "format", "snapshot", "case", "rule" }`, with `snapshot` an X.Y.Z release or `pre-schema`.
- Create the pure helper `tests/helpers/snapshotParity.ts` (Effect-free, no file reads of its own). It exports `snapshotParityFindings(input)`, where `input` holds the format case files, `snapshot(format, shape) => object | null`, the cut `releases` and the released `gaps`. It returns a list of readable finding strings, each naming the format, the shape and the case:
    - an accepted case that does not validate against its snapshot;
    - a refused case that validates, is not marked beyond and is not listed for that snapshot;
    - a case marked beyond with no rule, or one that its snapshot rejects ('marked beyond JSON Schema but rejected by its snapshot');
    - a listed gap whose snapshot is unreleased ('the snapshot is unreleased'), whose case does not exist, or whose case its snapshot rejects;
    - a case whose snapshot file does not exist.
    Skip cases whose `expected` is null. Compile each snapshot once with `new Ajv({ strict: false })`.
- Create `tests/unit/schemasPackage/snapshotParity.test.ts`. It loads the real format case files, the snapshots under `packages/schemas/snapshots/`, the ledger and `releasedGaps.json`, and expects `snapshotParityFindings` to answer `[]` (ac-parity-passes). On in-memory copies of the same inputs it checks three things:
    - with the beyond mark removed from security-posture's 'refuses a security posture stamped by a newer release', exactly one finding names security-posture, its current shape and that case;
    - with a mark added to security-posture's 'constraint mode enum', a finding names that case as marked although its snapshot rejects it (ac-parity-catches);
    - with a gap listed for one of security-posture's refused cases against its `next` snapshot, a finding names the case and says the snapshot is unreleased (ac-parity-released).
    Also check that every listed gap in the real file names a snapshot in the ledger.
- Mark every newer-release case: each of the 42 format case files that holds a refusal 'is newer than @lbdremy/phax-schemas {package-version}' gets `"jsonSchema": { "kind": "beyond", "rule": "the package refuses a stamp newer than its own version" }` on that case.
- Run the check and work through every remaining finding:
    - a refused case whose rule JSON Schema cannot express (a refinement, a cross-field or cross-member rule such as model-resolution's 'refuses a tier beside a route', a decode-time transformation) is marked beyond with its rule in words;
    - a gap JSON Schema can express in a released snapshot is listed in `releasedGaps.json`;
    - a gap JSON Schema can express in an unreleased snapshot (any `next`, or the pre-schema of a format first registered for 0.47.0) is fixed: in the current-shape module (a `toJsonSchema`-annotated check) for a current shape, or in the renderer for a frozen module, then regenerated with `pnpm exec tsx scripts/schemas-check.ts --write` and checked without it;
    - an accepted case that does not validate is a snapshot defect, fixed the same way when unreleased and listed with its rule in the handoff when released.
    Never edit a frozen module, a released snapshot or `history.lock.json` by hand.
- If a fix to an unreleased snapshot would change a decoder's behaviour (a refusal wording, an accepted document), stop and say so in the handoff. This phase fixes renderings, not decoders.
- Leave the unknown-key test in `tests/unit/schemasPackage/preSchemaModules.test.ts` as it is.

### Planned files to create

- `tests/helpers/snapshotParity.ts`
- `tests/unit/schemasPackage/snapshotParity.test.ts`
- `tests/behaviourCorpus/releasedGaps.json`

### Planned files to edit

- `tests/behaviourCorpus/corpus.ts`
- `tests/behaviourCorpus/cases/formats/acceptance-request.json`
- `tests/behaviourCorpus/cases/formats/architecture-report.json`
- `tests/behaviourCorpus/cases/formats/architecture-request.json`
- `tests/behaviourCorpus/cases/formats/artifact-status.json`
- `tests/behaviourCorpus/cases/formats/authoring-record-manifest.json`
- `tests/behaviourCorpus/cases/formats/brief-record.json`
- `tests/behaviourCorpus/cases/formats/brief-report.json`
- `tests/behaviourCorpus/cases/formats/brief-request.json`
- `tests/behaviourCorpus/cases/formats/code-review.json`
- `tests/behaviourCorpus/cases/formats/compliance-review.json`
- `tests/behaviourCorpus/cases/formats/cost-ledger.json`
- `tests/behaviourCorpus/cases/formats/decide-verdicts.json`
- `tests/behaviourCorpus/cases/formats/decision-record-manifest.json`
- `tests/behaviourCorpus/cases/formats/first-reading.json`
- `tests/behaviourCorpus/cases/formats/gate-attribution.json`
- `tests/behaviourCorpus/cases/formats/gate-report.json`
- `tests/behaviourCorpus/cases/formats/gate-request.json`
- `tests/behaviourCorpus/cases/formats/hand-decision-answer.json`
- `tests/behaviourCorpus/cases/formats/interactive-handoff.json`
- `tests/behaviourCorpus/cases/formats/interactive-session.json`
- `tests/behaviourCorpus/cases/formats/oracle-request.json`
- `tests/behaviourCorpus/cases/formats/phase-file-reconciliation.json`
- `tests/behaviourCorpus/cases/formats/phase-record-manifest.json`
- `tests/behaviourCorpus/cases/formats/phase-status.json`
- `tests/behaviourCorpus/cases/formats/phax-plan-extraction.json`
- `tests/behaviourCorpus/cases/formats/phax-plan.json`
- `tests/behaviourCorpus/cases/formats/plan-approval-record.json`
- `tests/behaviourCorpus/cases/formats/plan-approvals.json`
- `tests/behaviourCorpus/cases/formats/plan-document.json`
- `tests/behaviourCorpus/cases/formats/plan-hand-decision-answer.json`
- `tests/behaviourCorpus/cases/formats/plan-lint.json`
- `tests/behaviourCorpus/cases/formats/plan-overview.json`
- `tests/behaviourCorpus/cases/formats/registry.json`
- `tests/behaviourCorpus/cases/formats/review-record-manifest.json`
- `tests/behaviourCorpus/cases/formats/review-stop.json`
- `tests/behaviourCorpus/cases/formats/run-list.json`
- `tests/behaviourCorpus/cases/formats/run-status.json`
- `tests/behaviourCorpus/cases/formats/security-posture.json`
- `tests/behaviourCorpus/cases/formats/spec-approval-record.json`
- `tests/behaviourCorpus/cases/formats/spec-approvals.json`
- `tests/behaviourCorpus/cases/formats/spec-document.json`
- `tests/behaviourCorpus/cases/formats/spec-hand-decision-answer.json`

### Optional files that may be edited

- `tests/behaviourCorpus/cases/formats/model-resolution.json`
- `tests/behaviourCorpus/cases/formats/global-file-reconciliation.json`
- `tests/behaviourCorpus/cases/formats/agent-binding.json`
- `tests/behaviourCorpus/cases/formats/code-review-session.json`
- `tests/behaviourCorpus/cases/formats/config-snapshot.json`
- `tests/behaviourCorpus/cases/formats/publication.json`
- `tests/behaviourCorpus/cases/formats/handoff-findings.json`
- `tests/behaviourCorpus/cases/formats/phase-handoff.json`
- `tests/behaviourCorpus/cases/formats/finding-list.json`
- `tests/behaviourCorpus/cases/formats/finding-fate-record-manifest.json`
- `tests/behaviourCorpus/cases/formats/code-review-answer.json`
- `tests/behaviourCorpus/cases/formats/compliance-review-answer.json`
- `tests/behaviourCorpus/cases/formats/revision-record-manifest.json`
- `tests/unit/behaviourCorpus/capture.test.ts`
- `tests/unit/behaviourCorpus/replay.test.ts`
- `src/schemas/publishedJsonSchema.ts`
- `src/schemas/schemaUrl.ts`
- `packages/schemas/snapshots/run-status/next.schema.json`
- `packages/schemas/snapshots/handoff-findings/next.schema.json`
- `packages/schemas/snapshots/phase-file-reconciliation/next.schema.json`
- `packages/schemas/snapshots/phase-handoff/next.schema.json`
- `packages/schemas/snapshots/agent-binding/next.schema.json`
- `packages/schemas/snapshots/code-review-session/next.schema.json`
- `packages/schemas/snapshots/config-snapshot/next.schema.json`
- `packages/schemas/snapshots/global-file-reconciliation/next.schema.json`
- `packages/schemas/snapshots/model-resolution/next.schema.json`
- `packages/schemas/snapshots/publication/next.schema.json`
- `packages/schemas/snapshots/security-posture/next.schema.json`
- `packages/schemas/shipped-json.json`

### Boundary contracts

Consumer: the parity test. Producers: the corpus (`tests/behaviourCorpus/corpus.ts` and its case files, whose cases may now carry a `jsonSchema` beyond mark), the committed snapshots, the release ledger and `tests/behaviourCorpus/releasedGaps.json`. `scripts/schemas-check.ts` also consumes `corpus.ts`, so the case-file guard must keep accepting every file it accepted before.

### Test strategy

- every accepted corpus case validates against the snapshot of the shape the package reads it as, and every refused one is rejected, marked beyond with a rule, or listed as a released gap — small · table · Ajv against every committed snapshot, giving an empty findings list · in-phase · ac-parity-passes
- removing the beyond mark from the newer-release case, or marking 'constraint mode enum', makes the check name the format, the shape and the case — small · metamorphic · the findings of the altered corpus against the empty findings of the real one · in-phase · ac-parity-catches
- a gap listed against an unreleased snapshot is a finding naming the case and the unreleased snapshot, and every real listed gap names a cut release — small · example · the findings list and packages/schemas/releases.json · in-phase · ac-parity-released
- the case-file guard accepts a beyond mark only on a refused case with a non-empty rule — small · boundary · parseCorpusFile accepting or throwing · in-phase

### Implementation order

1. The corpus marking in `corpus.ts`, with its guard test.
2. The pure helper and its altered-input tests.
3. Mark the 42 newer-release cases.
4. Run the check on the real tree; mark, list or fix each finding; regenerate where a snapshot changed.

### Excluded scope

- Editing a released snapshot or a frozen module.
- Changing any decoder's behaviour.
- adjust-plan-session (phase-05), whose cases join the check there.

### Verification

`tests/unit/schemasPackage/snapshotParity.test.ts` passes, with the real tree giving no finding. The three altered inputs give exactly the expected findings. `pnpm exec tsx scripts/schemas-check.ts` passes, and no released snapshot's bytes change.

### Expected handoff content

- The exact paths `tests/helpers/snapshotParity.ts`, `tests/unit/schemasPackage/snapshotParity.test.ts` and `tests/behaviourCorpus/releasedGaps.json`, and the signature of `snapshotParityFindings`.
- Every case marked beyond JSON Schema, by format and case name, with its rule.
- Every released gap listed, and every unreleased gap fixed (where and how), with the files regenerated and the command used.
- Any deviation from the planned file lists, with the reason.

### Commit subject

`test(schemas): hold every snapshot to its decoder over the behaviour corpus`

### Commit body

A parity check runs every registered format's corpus cases against the
snapshot of the shape the package reads them as. Accepted cases must validate.
Refused cases must be rejected, unless the corpus marks them beyond JSON Schema
with their rule or a released snapshot lists them as a gap. Unreleased gaps are
fixed in the renderer or the current shape. It names the format, the shape and
the case of each disagreement.

---

## phase-05 — The adjust-plan-session format {#phase-05-adjust-plan-session}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief assigns claude-opus-5-5 at high effort to the new format: one phase registers it completely across schemas, bridge, package, corpus, property registry and adjust-plan, under the closure and bridge guards.

`adjust-plan-sessions/<plan slug>/session.json` is written with `$schema` at adjust-plan-session's current stamp and no `version`. It is published in `@lbdremy/phax-schemas` with its pre-schema shape, covered by the corpus and the parity check, and read by `phax adjust-plan` only through the bridge on every path. A newer stamp is refused with or without `--new-session`.

### Detailed instructions

- Read the preamble first (the guard lifts, the stops, and the adjust-plan-session arbitration), then follow `code-review-session` as the pattern file by file: `src/schemas/codeReviewSession.ts`, `src/schemas/history/code-review-session/pre-schema.ts`, `readCodeReviewSessionFile` in `src/schemas/persisted.ts`, `codeReviewSessionFormat` in `packages/schemas/src/formats/runFiles.ts`, and every test table that names `code-review-session` (`git grep -n code-review-session tests packages`). Also read `src/app/adjustPlan.ts`, `src/schemas/adjustPlanSession.ts`, and `docs/property-tests.md` ('Registering a format or a frozen shape').
- Register the id: append `adjust-plan-session` at the end of `FORMAT_IDS` in `src/schemas/schemaUrl.ts` (not `SCHEMA_BORN_FORMAT_IDS`), and extend the doc comment with this spec's slug.
- Rewrite `src/schemas/adjustPlanSession.ts` as the current-shape module, importing only `effect`, `./providerId.js` and `./schemaUrl.js`, with a header comment like codeReviewSession.ts's. It holds `AdjustPlanSessionFileSchema = Schema.Struct({ $schema: schemaUrlField("adjust-plan-session"), planPath, landedRunKey, provider, sessionId, cwd, createdAt, updatedAt })`, with no `version`. It also holds the types `AdjustPlanSessionFile` and `AdjustPlanSession` (`Omit<AdjustPlanSessionFile, "$schema">`), `decodeAdjustPlanSessionFile` (`onExcessProperty: "error"`, `reportInput: true`) and `encodeAdjustPlanSessionFile`. Remove `decodeAdjustPlanSession` and `encodeAdjustPlanSession`.
- Create the frozen module `src/schemas/history/adjust-plan-session/pre-schema.ts`. Its header says it is the version 1 shape phax wrote from the first `phax adjust-plan` until this release, is never edited, and is imported in phax only by `src/schemas/persisted.ts`. It imports only `effect` and declares its own provider literal set: the ids phax wrote, checked against `src/schemas/providerId.ts` and `git log -p -- src/schemas/adjustPlanSession.ts`. It exports `AdjustPlanSessionPreSchemaSchema`, the type `AdjustPlanSessionPreSchema` and `decodeAdjustPlanSessionPreSchema`, with excess refused as today.
- Bridge: add `readAdjustPlanSessionFile: Reader<RunFileRead<AdjustPlanSession>>` on `readRunFile` in `src/schemas/persisted.ts`, with label `adjust-plan session`, the pre-schema value lifted by dropping `version`, and a doc comment.
- `src/app/adjustPlan.ts`: on every path, read session.json first, before the reconciliation read and before any write. Read the text through the `FileSystem` port, then `JSON.parse`, then `readAdjustPlanSessionFile`. A failure with reason `newer-release` returns `{ kind: "refused", message }` with the bridge's message, with or without `--new-session`, after recording the step as failed. It writes neither session.json nor the prompt. Absent, not-JSON or otherwise unreadable means no record, as today. Without `--new-session`, a record of either shape is resumed and rewritten in the current shape with a new `updatedAt`. With `--new-session`, the record is ignored. Every write is `JSON.stringify(encodeAdjustPlanSessionFile(withSchemaUrl("adjust-plan-session", session)), null, 2)`, and the new-session record no longer carries `version`. Change nothing else in the file.
- Package: in `packages/schemas/src/formats/runFiles.ts`, add `adjustPlanSessionFormat = defineFormat<AdjustPlanSessionShapes>({ id: "adjust-plan-session", label: "adjust-plan session", preSchema: { schema, decode }, releases: [], current: { name: CURRENT_SHAPES["adjust-plan-session"], shape } })`. Also add `parseAdjustPlanSession`, `LatestAdjustPlanSession`, `toLatestAdjustPlanSession` (drops `$schema` or `version`, keeps every other fact), `AdjustPlanSessionShapes` and `AdjustPlanSessionShape`, and extend the module's header comment. Export them, `AdjustPlanSessionFileSchema as AdjustPlanSessionSchema`, `AdjustPlanSessionFile as AdjustPlanSession` and `AdjustPlanSessionPreSchemaSchema` / `AdjustPlanSessionPreSchema` from `packages/schemas/src/index.ts`, and add the format to its format map. Add it to `FORMAT_DEFINITIONS`, `EXCESS` (`error`) and `PRE_SCHEMA_EXCESS` (`error`) in `packages/schemas/build/jsonSchemas.ts`.
- Run `pnpm exec tsx scripts/schemas-check.ts --write`. It writes `packages/schemas/snapshots/adjust-plan-session/pre-schema.schema.json` and `next.schema.json`, the `CURRENT_STAMPS` entry in `src/schemas/release.ts`, the `packages/schemas/history.lock.json` line, `packages/schemas/src/generated/index.ts` and `packages/schemas/shipped-json.json`. Then run it without `--write` and make it pass.
- Add the new runtime export names to `tests/behaviourCorpus/baseline/package-exports.json` in sorted position, and only those: there is no generating script.
- Behaviour corpus. Write `tests/behaviourCorpus/cases/formats/adjust-plan-session.json` with:
    - accepted current cases that together set every property path, starting from the spec's §6 'after' example;
    - one refused current case per constraint of the next snapshot, each named exactly `constraint <path> <keyword>` (for example `constraint provider enum`, `constraint $schema required`, and a `version` key refused as an additional property) and refused at that path, with refusal wording using `{package-version}` and `{older-than-release:0.47.0}`, never a literal release;
    - pre-schema cases: an accepted one (the spec's §6 'before' example), a refused one, and one refused case per constraint of the pre-schema snapshot.
    Write `tests/behaviourCorpus/cases/encode/adjust-plan-session.json` with encode cases that set every property path of the next snapshot. Write every `expected` by hand. Add the id to `WRITTEN_FORMATS` in `tests/unit/behaviourCorpus/coverage.test.ts`. Its `constraint $schema required` reading must accept the pre-schema refusal wording, as the seven formats' readings do. Register the subjects in `tests/behaviourCorpus/subjects.ts`: the parse map, `frozen("adjust-plan-session/pre-schema", …)`, the written-format list and a `roundTrip(decodeAdjustPlanSessionFile, encodeAdjustPlanSessionFile)`. Run `tests/unit/schemasPackage/snapshotParity.test.ts` and make it pass with no new mark or gap, fixing the case or the module if it finds one.
- Per-format tables, each following its `code-review-session` entry: `tests/helpers/property/formatRegistry.ts` (current entry and frozen `pre-schema`; then run `pnpm test:property:deep` once and record the seed and result), `tests/unit/schemaUrl.test.ts`, `tests/type/schemasPackage.ts`, `tests/unit/schemasPackage/documents.ts` and `documents.test.ts`, `exports.test.ts`, `currentShapes.test.ts`, `jsonSchemas.test.ts`, `parity.test.ts` and `preSchemaModules.test.ts`. In `tests/unit/site/schemas.test.ts`, add `adjust-plan-session` to `STAMPED_AT_0_47_0`.
- Writers and README: make `tests/integration/persistedProducer.test.ts` drive `phax adjust-plan` (or its use case) so that session.json is covered by 'covers every format id phax writes', 'starts with $schema' and 'carries no version'. Add the README `## Persisted formats` row `Adjust-plan session` | `adjust-plan-session` | `<run folder>/adjust-plan-sessions/<plan>/session.json` | `parseAdjustPlanSession` | `json/adjust-plan-session.schema.json`, and its line in `tests/unit/readmePersistedFormats.test.ts`. Do not change the README's prose (phase-07).
- Tests. In `tests/unit/schemas/stampedRunFiles.test.ts`, add an `adjust-plan-session` block:
    - the §6 'after' document reads as `current`;
    - the 'before' document reads as `pre-schema` with the same value minus `$schema`;
    - a current-stamped document carrying `version` is refused;
    - a document stamped one minor above `PHAX_RELEASE` is refused as newer, saying to upgrade.
    In `tests/unit/schemasPackage/runFileFormats.test.ts`, `parseAdjustPlanSession` reads the stamped document as `CURRENT_SHAPES["adjust-plan-session"]` and the version 1 one as `pre-schema`, and `parseDocument` identifies the stamped one as `adjust-plan-session`. In `tests/integration/adjustPlan.test.ts`, with a fake provider and a landed garden-sync run holding a global-file-reconciliation.json:
    - a new session writes session.json with `$schema` `currentSchemaUrl("adjust-plan-session")` first and no `version`, deep-equal without `$schema` to the old record without `version`;
    - a version 1 session.json with sessionId `5c8e1d72-0a4b-4f39-b6e2-9d17c3a0f845` is resumed with that session id, and rewritten with `$schema` first, no `version`, a new `updatedAt` and every other key unchanged;
    - a newer-stamped session.json is refused with and without `--new-session`, naming session.json and saying to upgrade, with no provider session started and session.json and the prompt byte for byte as before (the prompt still absent if it was).
    Update `tests/unit/adjustPlanSession.test.ts` to the new names. Never write the opened version literally.
- Stop and say so in the handoff if any `src/` module other than the two lifted ones enters the schemas closure, or if `decodeAdjustPlanSessionFile` is named outside `src/schemas/adjustPlanSession.ts` and `src/schemas/persisted.ts`.

### Planned files to create

- `src/schemas/history/adjust-plan-session/pre-schema.ts`
- `packages/schemas/snapshots/adjust-plan-session/pre-schema.schema.json`
- `packages/schemas/snapshots/adjust-plan-session/next.schema.json`
- `tests/behaviourCorpus/cases/formats/adjust-plan-session.json`
- `tests/behaviourCorpus/cases/encode/adjust-plan-session.json`

### Planned files to edit

- `src/schemas/adjustPlanSession.ts`
- `src/schemas/persisted.ts`
- `src/schemas/schemaUrl.ts`
- `src/schemas/release.ts`
- `src/app/adjustPlan.ts`
- `packages/schemas/src/formats/runFiles.ts`
- `packages/schemas/src/index.ts`
- `packages/schemas/build/jsonSchemas.ts`
- `packages/schemas/src/generated/index.ts`
- `packages/schemas/shipped-json.json`
- `packages/schemas/history.lock.json`
- `tests/behaviourCorpus/baseline/package-exports.json`
- `tests/behaviourCorpus/subjects.ts`
- `tests/unit/behaviourCorpus/coverage.test.ts`
- `tests/helpers/property/formatRegistry.ts`
- `tests/unit/schemaUrl.test.ts`
- `tests/type/schemasPackage.ts`
- `tests/unit/schemasPackage/documents.ts`
- `tests/unit/schemasPackage/documents.test.ts`
- `tests/unit/schemasPackage/exports.test.ts`
- `tests/unit/schemasPackage/currentShapes.test.ts`
- `tests/unit/schemasPackage/jsonSchemas.test.ts`
- `tests/unit/schemasPackage/parity.test.ts`
- `tests/unit/schemasPackage/preSchemaModules.test.ts`
- `tests/unit/schemasPackage/runFileFormats.test.ts`
- `tests/unit/schemas/stampedRunFiles.test.ts`
- `tests/unit/site/schemas.test.ts`
- `tests/unit/readmePersistedFormats.test.ts`
- `tests/unit/adjustPlanSession.test.ts`
- `tests/integration/adjustPlan.test.ts`
- `tests/integration/persistedProducer.test.ts`
- `README.md`

### Optional files that may be edited

- `src/cli/definitions/adjustPlan.ts`
- `tests/integration/adjustPlanCommand.test.ts`
- `tests/integration/stampedRunFiles.test.ts`
- `tests/behaviourCorpus/baseline/snapshot-digests.json`
- `tests/behaviourCorpus/releasedGaps.json`
- `tests/unit/schemasPackage/shippedJson.test.ts`
- `tests/unit/schemasPackage/parseDocument.test.ts`
- `tests/unit/property/persistedFormats.property.test.ts`
- `tests/unit/persisted.test.ts`
- `tests/type/runFileShapes.ts`
- `packages/schemas/README.md`

### Boundary contracts

app → schemas: `src/app/adjustPlan.ts` reads session.json only through `readAdjustPlanSessionFile` (a `RunFileRead<AdjustPlanSession>`) and writes it through `encodeAdjustPlanSessionFile(withSchemaUrl("adjust-plan-session", …))`. Schemas package → readers: `parseAdjustPlanSession` answers `{ ok, shape, value }` with shape `pre-schema` or the current shape, `toLatestAdjustPlanSession` gives the session without `$schema` or `version`, and `json/adjust-plan-session.schema.json` is the published JSON Schema.

### Test strategy

- a new adjust-plan session writes session.json with the adjust-plan-session $schema first, no version, and otherwise the same keys and values as before — medium · example · currentSchemaUrl and the old record without version, deep-equal · in-phase · ac-session-stamped
- a version 1 session.json is resumed with its session id and rewritten stamped, without version, with a new updatedAt — medium · example · the recorded provider invocation and the rewritten file · in-phase · ac-session-pre-schema-resumed
- a newer session.json is refused with and without --new-session, starting no session and leaving session.json and the prompt byte for byte — medium · example · the bridge's message, the fake provider's sessions and the seeded bytes · in-phase · ac-session-newer-refused
- the package parses a stamped session.json at the current shape and a version 1 one as pre-schema, parseDocument identifies the format, and both JSON Schemas ship — small · example · CURRENT_SHAPES, the pre-schema shape name and the shipped json list · in-phase · ac-session-package
- the adjust-plan-session corpus covers every property path, has one constraint case per snapshot constraint and its pre-schema and encode cases, and passes the parity check — small · table · the coverage test's constraint list from the snapshots and the parity findings · in-phase · ac-session-corpus-and-bridge
- any session record phax writes, of either shape, reads back through the bridge and the package to the same session — small · property · round-trip equality through readAdjustPlanSessionFile and toLatestAdjustPlanSession, on the fixed gate seed · in-phase · ac-session-package

### Implementation order

1. Format id, the current-shape module and the frozen module.
2. The bridge reader, then `src/app/adjustPlan.ts`.
3. Package format and exports, then regenerate with the schemas check and update the exports baseline.
4. Corpus and encode cases, subjects and coverage, then the parity check.
5. Per-format test tables, the property registry, the producer test and the README row.
6. Unit and integration tests of the criteria.

### Excluded scope

- The run's copy of phax.json (`stamped-phax-json`).
- Which provider `phax adjust-plan` resumes with, or anything session.json records beyond `$schema` and `version`.
- Carrying session.json on the records branch.
- The README prose, docs/json-output.md and docs/upgrading.md (phase-07).
- Editing `tests/unit/architecturalGuards.test.ts`.

### Verification

`pnpm exec tsx scripts/schemas-check.ts` passes with the two new snapshots and the history.lock.json line. `pnpm test:property:deep` passes once (seed recorded). The parity check gives no finding for adjust-plan-session. `pnpm audit:architecture` passes with the operator's lifts, and no `src/` module outside `src/schemas/` decodes session.json.

### Expected handoff content

- The exports of `src/schemas/adjustPlanSession.ts`, `src/schemas/history/adjust-plan-session/pre-schema.ts`, `readAdjustPlanSessionFile` and the package's new names.
- The provider literal set the frozen module declares and how it was established.
- The corpus case names added (formats and encode files).
- Every regenerated file with the command used, the names added to `package-exports.json`, and the `pnpm test:property:deep` seed and result.
- Confirmation that no other module entered the closure and `decodeAdjustPlanSessionFile` is named only in its module and the bridge.
- Any deviation from the planned file lists, with the reason.

### Commit subject

`feat(schemas): stamp adjust-plan session.json as adjust-plan-session`

### Commit body

adjust-plan-sessions/<plan>/session.json is now written with $schema at the
adjust-plan-session stamp and no version. It is published in
@lbdremy/phax-schemas with parseAdjustPlanSession and its pre-schema shape, and
is covered by the behaviour corpus and the parity check. phax adjust-plan
reads it only through the bridge on every path: a version 1 file is resumed,
and a file stamped by a newer phax is refused with or without --new-session,
writing nothing.

---

## phase-06 — phax ls help names both null cases of pullRequest {#phase-06-ls-help}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium

`phax ls --help` says pullRequest is null when phax opened no pull request for the run or the run's publication record cannot be read, matching the run-list schema's description.

### Detailed instructions

- In `src/cli/definitions/ls.ts` (the `json` topic, around line 369), replace `or null when it opened none.` with `or null when it opened none or its publication record cannot be read.`, so the text contains exactly `pullRequest is the URL of the pull request phax opened for the run, or null when it opened none or its publication record cannot be read.`. Change nothing else.
- Regenerate with `pnpm gen:usage-spec` (phax.usage.kdl), then `pnpm docs:cli` (docs/cli/reference.md and the README CLI summary). Do not hand-edit either output.
- Leave `tests/fixtures/helpTopics/remaining.json` as it is. Its frozen sentence is still found verbatim inside the new one, which `tests/unit/helpTopicsPreserved.test.ts` checks.
- In `tests/unit/cli/ls.test.ts`, add a test that the `ls` command's help (its summary, help and topics, as `tests/unit/helpTopicsPreserved.test.ts` collects them) contains the sentence above.

### Planned files to create

- (none)

### Planned files to edit

- `src/cli/definitions/ls.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`
- `tests/unit/cli/ls.test.ts`

### Optional files that may be edited

- `README.md`

### Test strategy

- the ls help contains the sentence naming both null cases of pullRequest — small · example · the exact sentence from the spec · in-phase · ac-ls-help

### Implementation order

1. Edit the help text.
2. Regenerate the usage spec and the CLI reference.
3. Add the help test.

### Excluded scope

- A pull request field in `phax session-info --json` (decided leave-to-ls).
- How `phax ls` reads a newer publication.json.

### Verification

Running the built CLI's `phax ls --help` prints the sentence. `phax.usage.kdl` and `docs/cli/reference.md` differ from main only by that sentence, and `tests/unit/helpTopicsPreserved.test.ts` still passes.

### Expected handoff content

- The changed sentence and where it lives.
- Every regenerated file with the command used.
- Any deviation from the planned file lists, with the reason.

### Commit subject

`docs(cli): phax ls help says pullRequest is null when its record is unreadable`

### Commit body

Since stamped run files, phax ls answers pullRequest null not only when phax
opened no pull request but also when the run's publication record cannot be
read, a newer one included. The help now says both, as the run-list schema
already does. Usage spec and CLI reference regenerated.

---

## phase-07 — Docs for 0.47.0 and NEXT_STEPS {#phase-07-docs}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium

The README, docs/json-output.md and the existing 0.47.0 entry of docs/upgrading.md say what 0.47.0 does: eight stamped run files with session.json among them, the run's phax.json copy as the only unstamped run-folder JSON file, schemas that refuse what the package refuses except named rules, and no rewrite of a run file a newer phax wrote. NEXT_STEPS.md records the follow-up as done.

### Detailed instructions

- README.md, `## Persisted formats` (about line 1034). Replace the sentence naming two unstamped exceptions with: in a run folder, every JSON file phax writes starts with `$schema` except the run's copy of `phax.json`, which carries an integer `version`. Add the sentence: each format's JSON Schema refuses what the package refuses, except the rules JSON Schema cannot express (a stamp newer than the package, for one). The `adjust-plan-session` table row already exists (phase-05): do not duplicate it.
- docs/json-output.md (about line 147): name only the run's copy of phax.json as the unstamped run-folder JSON file whose written-file `format` is null, and drop session.json (adjust-plan writes no written-file record).
- docs/upgrading.md: amend the existing 0.47.0 entry and add no new entry. 'Seven run files are stamped' becomes 'Eight run files are stamped', with `adjust-plan-sessions/<plan>/session.json` (`adjust-plan-session`) after `model-resolution.json` (`model-resolution`). 'cannot read these seven files' becomes 'these eight files'. Add one bullet: **phax never rewrites a run file a newer phax wrote.** `phax publish-pr`, `phax review-handoff`, `phax adjust-plan` and a phase entry refuse it, naming the file. Add no line for the `beforeGate:` fix, because no release published that snapshot.
- NEXT_STEPS.md: tick `stamped-run-files-follow-up` with its spec slug `2612110752-stamped-run-files-follow-up` and this plan's slug `stamped-run-files-follow-up`. Tick the five left-overs under `stamped-run-files`: publishRun read-first, the security-posture snapshot vs decoder, session.json unstamped, the `phax ls` help, and the session-info pull request URL (left to `phax ls --json`, decided).
- In `tests/unit/readmePersistedFormats.test.ts`, add an assertion that the section names the run's copy of `phax.json` as the only exception and no longer mentions `session.json` as one.
- Refer to plans and specs by slug, never by stamp, and use made-up names in any example.

### Planned files to create

- (none)

### Planned files to edit

- `README.md`
- `docs/json-output.md`
- `docs/upgrading.md`
- `NEXT_STEPS.md`
- `tests/unit/readmePersistedFormats.test.ts`

### Optional files that may be edited

- `packages/schemas/README.md`

### Test strategy

- the README persisted formats section lists adjust-plan-session and names the run's phax.json copy as the only unstamped run-folder JSON file — small · example · the README section's table and exception sentence · in-phase · ac-docs

### Implementation order

1. README.md, then docs/json-output.md, then docs/upgrading.md.
2. The README test assertion.
3. NEXT_STEPS.md.

### Excluded scope

- A new docs page or a docs/format-stability.md.
- A new docs/upgrading.md entry.
- Any code change.

### Verification

A reader of the README's 'Persisted formats' section sees the adjust-plan-session row, the single phax.json exception and the agreement sentence. docs/json-output.md names only the phax.json copy. The 0.47.0 entry of docs/upgrading.md says eight files and carries the newer-file bullet, and no new entry exists.

### Expected handoff content

- The exact sentences added or changed in each doc.
- The NEXT_STEPS.md items ticked.
- Any deviation from the planned file lists, with the reason.

### Commit subject

`docs: eight stamped run files and no rewrite of a newer one in 0.47.0`

### Commit body

The README names the run's phax.json copy as the only unstamped run-folder
JSON file and says each JSON Schema refuses what the package refuses, except
the rules JSON Schema cannot express. docs/json-output.md drops session.json
from its exceptions. The 0.47.0 entry of docs/upgrading.md says eight run
files are stamped and that phax never rewrites one a newer phax wrote.
NEXT_STEPS.md ticks the follow-up.
