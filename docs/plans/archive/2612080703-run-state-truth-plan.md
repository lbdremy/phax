---
status: Completed
source-spec: docs/specs/2612071703-run-state-truth.md
completes-spec: true
approved:
  date: 2026-12-08
  baseline: b3c856c
---
# Run state tells the truth

Implements the approved spec run-state-truth (revised and re-approved on 2026-12-08) in one run, ordered from core to surface as its §10 asks. (1) The persisted shapes. run-status's 0.33.0 shape is frozen as `src/schemas/history/run-status/0.33.0.ts`, and the current shape gains the required `security` and `providerPriority`, which `phax run` records with source `flag`/`config` and `flag`/`model-routing`. A legacy run (run-status stamped 0.33.0, 0.26.0, 0.17.0 or pre-schema) is finished with the release that started it. Every writer of its run-status.json (`phax resume`, `phax reset-phase`, `phax archive` and every other write path) refuses it with exit 2, before any lock or write, naming the release to finish or archive it with. Reading commands still read it by its own frozen shape, and `phax prune` still deletes it. Nothing lifts, migrates or rewrites a legacy run. security.json moves to version 5 with the `mcp-narrowed` mark. (2) The resume use case: every resume runs with the recorded mode and priority, warns about drift (a configuration saying `isolated` included) and keeps the recorded value, and records an explicit `--provider-priority`. A resume refused at the restarted phase leaves the run as it was, and a resumed session rewrites its phase's security.json. (3) The provider flags and marks. Codex sessions get `--ignore-user-config` plus one `-c mcp_servers.<name>={…}` per allowlisted server, and an allowlist entry Codex cannot take is refused. Vibe's grep is confined and `local-only` loads no server. Review sessions get the named git subcommands only. MCP marks are derived from what each session was told, and the capability record and `phax security status` report per MCP mode. (4) The CLI lines, JSON answers, hints and docs.

Four acceptance pairs carry the spec's observable criteria: phase-01/02 (a legacy run is refused by every writer), phase-03/04 (the resume runs with the recorded values), phase-05/06 (a refused resume changes nothing; a resumed session rewrites security.json) and phase-07/08 (the provider flags and marks). Each acceptance test goes through a stable entry: the `phax run`, `phax resume`, `phax reset-phase` and `phax archive` entries the integration suite already drives; the run-status write entries `dispatch()` and `recordGateProfileInRunStatus`; the Backend port; `phax security status --json`; the domain flag builders; and one stubbed pure function (`mcpMarksOf`). No phase runs a real provider CLI. Tests use a temporary PHAX_HOME, CODEX_HOME and VIBE_HOME and fake provider binaries that record their argument vector and environment. They never read ~/.phax, ~/.claude, ~/.codex, ~/.vibe or the global git config.

The operator lifts `tests/unit/architecturalGuards.test.ts` before the run with a `CLOSURE_SRC_PENDING` list naming `src/schemas/history/run-status/0.33.0.ts` only, and restores it after the merge. No phase edits that file or any other protected file: .oxlintrc.json, .oxfmtrc.json, knip.json, knip-baseline.json, lint-baseline.json, tsconfig*.json, packages/schemas/tsconfig.build.json, vitest configs, tests/unit/architecturalGuards*.test.ts, .github/workflows/**, .github/rulesets/**, phax.json, scripts/lint-baseline.ts, scripts/lintBaseline.ts, scripts/knip-baseline.ts and scripts/knipBaseline.ts.

The operator's brief assigns `claude-opus-5-5` to the code phases, with effort set per phase, and allows a lighter model for the docs phase. Each Opus phase therefore carries an Assignment reason. The docs phase takes the default assignment.

## Gate profile

`standard`

## Required commands

- (none)

This plan introduces no new command: every step it relies on is already in the `standard` gate profile, run through pnpm.

## Technical arbitrations

- Translating an `mcp.allow` local server for Codex (§10 open item). The server object is read from the file's `mcpServers` map and decoded by a schema at the boundary. A local server is one with `command`, an optional `args` string array, an optional `env` string map and an optional `type` of `"stdio"`, and no other key. It becomes `-c mcp_servers.<name>={command=<s>,args=[<s>,…],env={<k>=<s>,…}}`, where every string is written with JSON string quoting (TOML basic strings take JSON's escapes), every env key is quoted the same way, and `args=[]` and `env={}` are written when absent. A server name must match `^[A-Za-z0-9_-]+$` (a TOML bare key). A name outside it, a `url`, a `type` other than stdio, or any other key is refused with exit 11, like a remote server, naming the file and the server. Loss accepted: an allowlisted server with a dotted or spaced name, or with options such as `cwd` or `timeout`, cannot run on Codex under `allowlist`, even where Codex might accept a quoted key.
- How the restarted phase's late refusals leave the run unchanged (§10 open item). They move before `RunResumeRequested`, into a read-only restart check: the fresh-entry routing of the restarted phase, the provider confinement check through a new read-only Backend operation, the missing acceptance commit, and this spec's refusals. Nothing is undone by a compensating transition. Loss accepted: confinement is checked twice, once in the restart check and once at spawn. A Vibe config file that appears between the two is still caught at spawn, and then fails the run as today.
- Indicative wording (§10 open item): the preview, drift warning, priority override line, legacy refusal sentence and allowlist refusal use the spec's §6 lines verbatim as their final wording, with only the run's own values substituted.
- Mode drift is warned whenever the run's configuration (snapshot or reloaded) gives a `security.profile` other than the recorded mode, whatever the recorded source, as §4 defines drift. That includes `isolated`: a resume never runs isolated, because a run records only `secure` or `unsafe`, and a configuration saying `isolated` is warned and ignored. Priority drift is warned only for a `model-routing`-sourced recorded priority. Loss accepted: a run started with `--security secure` over an `unsafe` profile prints the drift warning at every resume.
- §5.16 is applied by its text: every Codex session whose MCP mode is `disabled` or `local-only`, including unsafe and read-only ones (reviews, authoring, decide, revise, closing turns), and every `codex exec resume` fix or handoff turn, takes `--ignore-user-config`. `codex exec resume` accepts the flag (the 2026-12-08 probe, recorded in the spec's q-codex-user-settings decision). Loss accepted: an unsafe Codex run under `disabled` or `local-only` also leaves out the user's other Codex settings. Its MCP is enforced rather than marked.
- Codex completions (`buildCodexCompletionArgs`: plan extraction and other sealed structured calls) carry no security policy and so no MCP mode. This run leaves them unchanged. The docs phase records the residual in NEXT_STEPS.md beside SEC-01. Loss accepted: a sealed Codex completion still loads the user's MCP servers until that follow-up.
- MCP marks come from one pure function, `mcpMarksOf` in `src/domain/security/mcpMarks.ts`. It reads the told MCP part of a session (its argument vector and the environment phax adds), never the configured mode alone. Each provider adapter splices in exactly the MCP part the domain builders produce, so the record and the process share one source. `evaluateProviderSecurity` no longer sets MCP marks.
- The resume's recorded priority, when a resume's `--provider-priority` replaces it, is written through `dispatch()` by a new run event the reducer handles without a state change. It is written after every restart check passes and before `RunResumeRequested`, so a refused resume writes nothing.
- Where the legacy check sits, and its tag (§10 open item). One read-for-write entry, `src/app/runStatusStore.ts`, answers a run's current status or a typed `LegacyRunRefusedError` (`_tag: "LegacyRunRefusedError"`, exit 2). Each writing command calls it first, before any lock, preview, branch, worktree, move or registry change: `phax resume` in its resume preflight, `phax reset-phase` in both preview and reset, `phax archive` before it moves anything. Every write of run-status.json also goes through the store's writer, which refuses a legacy file on disk, so no path can write one even when a command forgot the check. That covers `dispatch()`'s effect runner, reset-phase's direct write, `recordGateProfileInRunStatus`, resume's own write and the interrupt handler. The exit-2 refusal comes before the exit-15 confirmation refusal. Loss accepted: a writing command reads run-status.json twice, once at its entry and once at each write.
- The writers, taken from the code (§10 open item). run-status.json is written by the effect runner behind `dispatch()` (reached by executePlan, fixLoop, handoffGeneration, commit, closeStop, interactiveStop, cleanup, finalReview, archive and resetPhase), by reset-phase's direct write in `src/app/resetPhase.ts`, by `recordGateProfileInRunStatus` in `src/app/gates.ts`, by resume's write in `src/app/resume.ts`, by the interrupt handler in `src/cli/interruptHandler.ts`, and by `createRunFolder` (new runs only, never a legacy one). The only CLI commands that name an existing run and reach them are `phax resume`, `phax reset-phase` and `phax archive`. Every other writer is covered at its write entry. `phax prune` deletes a run folder without dispatching. phase-02 confirms that against the code, and changes prune so it never dispatches on a legacy run if it does.
- "The last release before this one" in the legacy sentence is the previous minor of PHAX_RELEASE (`phax 0.46` for 0.47.0), since phax releases every minor. Loss accepted: a skipped minor would make the sentence name a release that was never published.
- Reading a legacy run. `readRunStatusFile` answers either the current status or the legacy file in its own frozen type with its stamp, never an older file lifted into the current type. The commands that only read (`phax ls`, `phax session-info` and the other status and records readers) take what they show from a read-only view built from either answer. Writers accept only the current answer. Loss accepted: reading commands are written against that view, not against `RunStatus`.
- q-legacy-at-rest is closed by the operator's verdict `other` of 2026-12-08: the revised spec re-decides q-legacy as `refuse-legacy`, so no legacy run is ever written, lifted or held in an in-memory variant, and none of the question's three options applies. No phase is written to any of its options; phase-01 and phase-02 follow the revised spec.

## Arbitrated questions

### q-legacy-at-rest — A legacy run (run-status.json stamped 0.33.0 or older, with no `security` or `providerPriority`) can be rewritten before its first resume by any `dispatch()` that is not a resume: `phax archive`, `phax reset-phase`, a cleanup. The new fields are required and the reader has no configuration from which to lift them. How is such a run held in memory and written back?

- keep-frozen-shape — Read it into an explicit in-memory legacy variant that only the writer and the resume look at. Until a resume records the values, write it back at its frozen 0.33.0 shape and stamp, through an encoder persisted.ts exposes for the frozen module. — abandons: One write stamp per format: phax writes a frozen shape it otherwise only reads, and the one writer branches on the variant until the run's first resume.
- pending-variant — Add a third, value-less variant to the current shape, `{ "source": "unrecorded" }` with no mode and no providers. The reader lifts a legacy file to it, any write stores it, and the first resume replaces it with `{ mode, source: "unrecorded" }`. — abandons: The spec's normative run-status surface: a current-stamp file can hold a security with no mode, so every reader and the schemas package's consumers must handle it.
- lift-with-context — Give every reader of run-status.json the run's configuration snapshot and the home's model-routing.json, so a legacy file lifts to `{ mode, source: "unrecorded" }` wherever it is read. — abandons: Pure readers and the first resume as the moment of recording: every read site gains configuration reads, and an archive or reset-phase records a value the spec says the resume takes.

Recommendation: keep-frozen-shape — It honours the normative surface exactly (every current-stamp file names a mode and a priority) and the non-goal of not rewriting the run-status.json of runs that are not resumed into the new shape. The cost sits in one place, `dispatch()`, which is already the only writer. pending-variant changes an approved normative surface, and lift-with-context records values at a moment the spec does not name. Phase-01 is written to the recommendation. Another verdict reshapes only phase-01's reader and writer instructions.

Decision: other — by operator (Rémy Loubradou), 2026-12-08
Why: Decided by the operator on 2026-12-08: moot. The spec's q-legacy is now refuse-legacy: every writer of an older run's run-status.json refuses with exit 2 naming the release to finish it with, so a legacy run is never held in a new variant nor written back; read-only commands read it by its frozen shape. The phases follow the revised spec (phase-01/02). Advocate: The strongest case for keep-frozen-shape: it lets a run started by an earlier release be archived or reset with the current phax, writing it back at its frozen shape, so no operator is forced to keep an older release installed just to finish a paused run. Principles: E0, C2, P9. Reversibility: cheap. Revised: preamble.technicalArbitrations. Phase: phase-02.

## Decision log

- 2026-12-08 q-legacy-at-rest decided other — operator (Rémy Loubradou) — revised 1 section

---

## phase-01 — Acceptance tests: every writer refuses a legacy run {#phase-01-legacy-acceptance}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases. Frozen acceptance tests must reach every run-status writer through stable entries and fail for the stated reason.
**Acceptance phase:** passed by phase-02
**Acceptance test files:** `tests/helpers/legacyRunFixture.ts`, `tests/integration/legacyRunResumeRefused.test.ts`, `tests/integration/legacyRunResetRefused.test.ts`, `tests/integration/legacyRunArchiveRefused.test.ts`, `tests/integration/legacyRunWritersRefused.test.ts`

Write the frozen acceptance tests for the legacy refusal. A run started by an earlier release (run-status.json stamped 0.33.0, with no `security` and no `providerPriority`) is refused with exit 2 by `phax resume`, `phax reset-phase`, `phax archive` and every other run-status write entry, before any lock or write, and its files, worktree, branch and registry entry stay as they were. Every test fails today on its assertion.

### Detailed instructions

- Write acceptance tests only. Every test you add carries vitest's expected-failure marker (`it.fails` / `test.fails`), so the test command stays green. Do not change any `src/` file.
- Create `tests/helpers/legacyRunFixture.ts`. It builds a real run through the `phax run` entry the integration suite uses, with a fake backend, in a temporary repository, PHAX_HOME and state root, from a small four-phase plan paused as `rate_limited` at phase-03, with phase-03's worktree and branch present. Look at `tests/helpers/stoppedRunFixture.ts`, `tests/integration/rateLimit.test.ts` and `tests/integration/resetPhase.test.ts` for how. Then it rewrites the run's run-status.json into a legacy file: `$schema` set to `https://docs.phax.run/schemas/run-status/0.33.0.json`, and the `security` and `providerPriority` keys removed if present. Today that is the file's own shape. After phase-02 it is what an earlier release wrote. It returns the run reference, the qualified name, the paths of the run folder, worktree and registry, the branch name, and a helper that snapshots the bytes of run-status.json, every phase status.json, every security.json and the registry. It never reads the real home or ~/.codex, ~/.vibe or ~/.claude.
- The legacy sentence is matched on its parts, never as a whole (its wording is indicative). It must name the run's qualified name and the stamp (`run-status 0.33.0`), and say the run was started by an earlier phax whose run state this release does not write. It must also name `phax 0.46` as the release to finish or archive it with, and say to start the plan again. Write one shared assertion helper for this inside each test file, or in the fixture.
- `tests/integration/legacyRunResumeRefused.test.ts` (ac-legacy-resume-refused). Run `phax resume <run> --yes`, `phax resume <run> --dry-run`, a bare `phax resume <run>`, and `phax resume <run> --yes --json`. Each must exit 2 with the legacy sentence. The bare one must not exit 15. Under `--json` there must be exactly one `error` line and nothing on stdout. Afterwards no lock file of the run is left (look where the resume lock lives in the existing resume tests), no session started (the fake backend saw no call), and the snapshot is byte-identical.
- `tests/integration/legacyRunResetRefused.test.ts` (ac-legacy-reset-refused). Run `phax reset-phase <run> phase-03 --yes` and `phax reset-phase <run> phase-03 --dry-run` (and the bare form). Each must exit 2 with the legacy sentence. The run's files must be byte-identical, phase-03's worktree must still exist with the same HEAD, and its branch must point at the same commit.
- `tests/integration/legacyRunArchiveRefused.test.ts` (ac-legacy-archive-refused). `phax archive <run>` must exit 2 with the legacy sentence, the run folder must stay at its path with byte-identical files, and the registry must be byte-identical.
- `tests/integration/legacyRunWritersRefused.test.ts` (ac-legacy-writers-refused). The writers the plan takes from the code, beyond the three commands above, are the run-status write entries every other use case reaches: `dispatch` in `src/app/dispatcher.ts` (behind executePlan, fixLoop, handoffGeneration, commit, closeStop, interactiveStop, cleanup and finalReview), `recordGateProfileInRunStatus` in `src/app/gates.ts`, and the interrupt handler's run-status write in `src/cli/interruptHandler.ts` through its exported entry. Call each through its existing export, as `tests/integration/dispatcher.test.ts` and the gate-profile tests do: dispatch a run event that would write (for example `RunFailed`), record a gate profile, and run the interrupt handling against the legacy run. Each must fail with an error whose `_tag` is `"LegacyRunRefusedError"` (assert the tag string; do not import the type, which does not exist yet), and leave run-status.json and every other file of the run byte-identical. If the interrupt handler has no export a test can call, leave it out and say so in the handoff.
- Do not test reading commands or prune here. They read and delete legacy runs correctly today, so they cannot be expected failures. phase-02 adds them as in-phase regression tests.
- Check that each test fails for the reason it states: run each without its marker once and confirm the failure is an assertion (an exit code other than 2, a missing sentence, a moved file, a missing tag), never a missing module, a type error or a fixture crash. Then restore the marker.

### Planned files to create

- `tests/helpers/legacyRunFixture.ts`
- `tests/integration/legacyRunResumeRefused.test.ts`
- `tests/integration/legacyRunResetRefused.test.ts`
- `tests/integration/legacyRunArchiveRefused.test.ts`
- `tests/integration/legacyRunWritersRefused.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Boundary contracts

The tests consume the `phax resume`, `phax reset-phase` and `phax archive` command entries, with their exit codes, stdout, stderr and `--json` lines. They also consume the run-status write entries `dispatch` (`src/app/dispatcher.ts`), `recordGateProfileInRunStatus` (`src/app/gates.ts`) and the interrupt handler's export, and the run's files, worktree, branch and registry on disk. They fix the refusal's tag string `LegacyRunRefusedError` that phase-02 implements.

### Test strategy

- phax resume refuses a legacy run with exit 2 on --yes, --dry-run, --json and bare, before any lock, write or session — medium · example · exit code, legacy sentence parts, json lines, absent lock, byte snapshots · acceptance · ac-legacy-resume-refused
- phax reset-phase refuses a legacy run with exit 2 and leaves its files, worktree and branch — medium · example · exit code, sentence parts, byte snapshots, worktree HEAD and branch commit · acceptance · ac-legacy-reset-refused
- phax archive refuses a legacy run with exit 2, moving and registering nothing — medium · example · exit code, sentence parts, run folder path, byte snapshots of files and registry · acceptance · ac-legacy-archive-refused
- every other run-status write entry refuses a legacy run with LegacyRunRefusedError and writes nothing — medium · table · error tag per write entry and byte-identical run files · acceptance · ac-legacy-writers-refused

### Implementation order

1. The legacy-run fixture and the byte snapshot helper
2. Resume refusal tests
3. Reset-phase and archive refusal tests
4. Write-entry table test
5. Run each unmarked once to confirm an assertion failure, then mark it

### Excluded scope

- Any `src/` change, including stubs: every entry the tests use already exists.
- Reading commands and `phax prune` on a legacy run (phase-02's in-phase tests).
- Runs stamped 0.26.0, 0.17.0 or pre-schema on writers: the refusal is one rule for all of them, and phase-02's unit test covers each stamp.

### Verification

The test command stays green with every new test marked as an expected failure. Run once without its marker, each new test fails on an exit code, a missing sentence part, a changed file or a missing error tag, never on an import, a type or a fixture error.

### Expected handoff content

The fixture's API in `tests/helpers/legacyRunFixture.ts`. The write entries the table test covers, with how each is called, and whether the interrupt handler was included. For each test, the assertion it fails on today. The exact sentence parts asserted, so phase-02's sentence matches them. Any deviation from the planned file lists, with the reason.

### Commit subject

`test(run-status): acceptance tests for refusing to write a legacy run`

### Commit body

Add frozen acceptance tests, marked as expected failures, for runs started by
an earlier release: phax resume, phax reset-phase and phax archive refuse them
with exit 2 before any lock or write, naming the release to finish them with,
and every other run-status write entry refuses with LegacyRunRefusedError,
leaving the run's files, worktree, branch and registry as they were.

---

## phase-02 — Run-status records its mode and priority; legacy runs refused by every writer; security.json version 5 {#phase-02-recorded-shapes}

**Recommended model:** claude-opus-5-5
**Recommended effort:** xhigh
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases. This phase moves a published persisted format under a protected closure guard and puts a refusal in front of every run-status writer.

run-status.json's 0.33.0 shape is frozen, and the current shape records the security mode and provider priority a run started with, each with its source. `phax run` writes both. A run started by an earlier release is read by its own frozen shape and refused with exit 2 by every writer, before any lock or write. Reading commands still show it, and `phax prune` still deletes it. security.json moves to version 5, which adds the `mcp-narrowed` mark.

### Detailed instructions

- Remove the expected-failure markers from `tests/integration/legacyRunResumeRefused.test.ts`, `tests/integration/legacyRunResetRefused.test.ts`, `tests/integration/legacyRunArchiveRefused.test.ts` and `tests/integration/legacyRunWritersRefused.test.ts`. That is the only change to them and to `tests/helpers/legacyRunFixture.ts`.
- Freeze today's run-status shape first, before changing it. Create `src/schemas/history/run-status/0.33.0.ts`, a standalone module in the style of `src/schemas/history/run-status/0.26.0.ts`. It holds: a header comment naming the releases that wrote it (0.33.0 up to 0.46.x) and the rule that it is never edited and that only `src/schemas/persisted.ts` may import it in phax; a copy of the current run-status fields of `src/schemas/status.ts` (state literals, hold union, all optional keys) that imports nothing but `effect` and the modules 0.26.0.ts already imports; and the exports `RunStatusV0_33_0Schema`, the type `RunStatusV0_33_0` and `decodeRunStatusV0_33_0`.
- Wire the frozen module as the 0.26.0 one is wired: import it in `packages/schemas/src/formats/runDirectory.ts` as the `0.33.0` release (shape map, decoder list, union types), and export its schema and type from `packages/schemas/src/index.ts` beside the 0.26.0 ones. Add its behaviour-corpus subject in `tests/behaviourCorpus/subjects.ts` (`frozen("run-status/0.33.0", decodeRunStatusV0_33_0, …)`), its format-registry line in `tests/helpers/property/formatRegistry.ts`, and its type in `tests/type/schemasPackage.ts`. Then run `pnpm exec tsx scripts/schemas-check.ts --write` to refresh the derived files: the `packages/schemas/history.lock.json` line, `packages/schemas/snapshots/run-status/next.schema.json`, `src/schemas/release.ts` (run-status's current stamp becomes PHAX_RELEASE 0.47.0) and the generated current-shape names.
- Never edit `tests/unit/architecturalGuards.test.ts`. The operator's pre-run lift adds `CLOSURE_SRC_PENDING` naming `src/schemas/history/run-status/0.33.0.ts` only. If that list is missing, or if the schemas package's closure brings in any other `src/` module, stop and say so in the handoff instead of working around the guard. The new current fields must import nothing outside the closure: `ProviderIdSchema` from `src/schemas/providerId.ts` is in it, but `securityConfig.ts` and `securityPosture.ts` are not. Declare the recorded mode literal (`"secure" | "unsafe"`) inside `src/schemas/status.ts`.
- Grow the current shape in `src/schemas/status.ts`. Add `security: { mode: "secure" | "unsafe", source: "flag" | "config" }` and `providerPriority: { providers: NonEmptyArray<ProviderId>, source: "flag" | "model-routing" }`. Both are required, with no default and nothing optional, and their sources hold only what a new run produces. Export the types (`RecordedSecurity`, `RecordedPriority`) for later phases.
- Reading a run's status, in `src/schemas/persisted.ts`. `readRunStatusFile` answers a discriminated result: the current status, or a legacy file read by its own frozen decoder (0.33.0, 0.26.0, 0.17.0 or pre-schema) with its stamp and its frozen type. It never lifts an older file into the current type, and phax adds no in-memory variant of the current state for it. A current-stamp document without `security` or `providerPriority` is refused. Give the commands that only read (`src/app/resolveRunInfo.ts` behind `phax ls` and `phax session-info`, `src/app/findingList.ts`, `src/app/publishRun.ts`, and any other reader the compiler shows) a read-only view built from either answer (namespace, shortName, runId, state, timestamps, phasesCount, currentPhaseIndex, gateProfileId, stoppedReason, lastError, hold where the shape has one), so they answer for a legacy run as for any run and never write.
- The legacy refusal. Add `LegacyRunRefusedError` to `src/domain/errors.ts` (`_tag: "LegacyRunRefusedError"`), carrying the qualified run name and the legacy stamp. Its message is the spec's §6 sentence: `Run "<qualified name>" was started by an earlier phax (run-status <stamp>), whose run state phax <PHAX_RELEASE> does not write. Finish or archive it with phax <previous minor>, the last release before this one, or start the plan again.` Here `<previous minor>` is the previous minor of PHAX_RELEASE (0.46 for 0.47.0); a pre-schema file names its stamp as `pre-schema`. The CLI maps it to exit 2, wherever typed errors map to exit codes, and under `--json` to one `error` line with nothing on stdout.
- One read-for-write entry. Create `src/app/runStatusStore.ts` with `readRunStatusForWrite(runPath)` (the current status, or `LegacyRunRefusedError`) and `writeRunStatus(runPath, status)` (re-reads the file on disk and refuses a legacy one before writing). Route every run-status.json write through `writeRunStatus`: the effect runner behind `dispatch()` (`src/app/effectRunner.ts`, and `src/app/dispatcher.ts`'s read), reset-phase's direct write (`src/app/resetPhase.ts`), `recordGateProfileInRunStatus` (`src/app/gates.ts`), resume's write (`src/app/resume.ts`) and the interrupt handler (`src/cli/interruptHandler.ts`). `createRunFolder` writes a new run and stays as it is apart from the recording below. Keep the exported signatures of `dispatch`, `recordGateProfileInRunStatus` and the interrupt handler's entry, which phase-01's tests call.
- Refuse at each writing command's entry, before any lock, preview, write, branch, worktree, move or registry change. `phax resume` in the resume preflight (`src/app/resumePreflight.ts`, the first read of run-status.json), so `--dry-run`, `--yes` and the bare form all answer 2, never 15. `phax reset-phase` in both `previewResetPhase` and `resetPhase` (`src/app/resetPhase.ts`). `phax archive` in `src/app/archive.ts`, before it moves or registers anything.
- `phax prune` must still delete a legacy run as it deletes any other selected run, with no refusal and no write to its run-status.json first. Read `src/app/prune.ts`. If its path dispatches through cleanup before deleting, change it so a legacy run is deleted without dispatching, and say so in the handoff.
- Record at `phax run`. In `src/cli/definitions/run.ts`, the effective mode is `--security` (source `flag`) or the configuration's `security.profile` (source `config`); `isolated` is still refused before this point. The effective priority is `--provider-priority` (source `flag`) or the `providerPriority` of the phax home's model-routing.json as the run preflight loaded it (source `model-routing`). Pass both to `createRunFolder` in `src/app/runFolder.ts` as a new required argument, and write them into the initial run-status.json. Update every caller of `createRunFolder`.
- Resume behaviour for a current run does not change in this phase. `phax resume` still takes its mode and priority as today (phase-04 changes that), but it must compile against the new reader result.
- security.json version 5 in `src/schemas/securityPosture.ts`. The current schema is `version: 5`, and `marks` gains `"mcp-narrowed"` (`"partial-filesystem" | "mcp-unenforced" | "mcp-narrowed" | "command-precision"`). `readSecurityPosture` lifts version 4 unchanged (only the version moves) and versions 1 to 3 as today. Update the writers that set `version: 4` (`src/app/executePlan.ts`'s `resolvePhaseAgent`, and any other the compiler finds) to write 5. Nothing sets `mcp-narrowed` yet (phase-08 does).
- Behaviour corpus. Update `tests/behaviourCorpus/cases/formats/run-status.json` and `tests/behaviourCorpus/cases/encode/run-status.json` for the new current shape. Add accepted cases that together set every property path of `security` and `providerPriority` (each source, each mode, one and several providers), and one refused case per new constraint (each field missing, an unknown mode, an unknown source including `unrecorded`, an empty provider list, an unknown provider id). Add cases that a 0.33.0-stamped document reads through the frozen decoder, so `tests/unit/behaviourCorpus/coverage.test.ts` is satisfied against the next snapshot. A captured expectation is never changed. Bring each new case's expectation with it.
- Update test fixtures that build a RunStatus or write run-status.json by hand (`tests/helpers/runStatusFixture.ts` and, as the compiler requires, the others in the optional list), giving current-shape fixtures recorded values. Tests that relied on an older file being lifted and written back (for example `tests/integration/legacyRunFiles.test.ts`) now expect the legacy refusal from writers and the frozen read from readers.
- In-phase tests. `tests/integration/runRecordsSources.test.ts` (ac-default-sources): in a temporary repository and PHAX_HOME, model-routing.json lists `["codex-cli","claude-code"]` and phax.json's `security.profile` is `secure`. `phax run --plan <plan>` must create a run-status.json holding `security: {mode: secure, source: config}` and `providerPriority: {providers: [codex-cli, claude-code], source: model-routing}`. A second case passes `--security secure --provider-priority claude-code` and expects source `flag` for both. `tests/integration/legacyRunRead.test.ts` (ac-legacy-read): legacy runs stamped 0.33.0, 0.26.0, 0.17.0 and pre-schema, taken from the behaviour corpus's accepted cases, in a temporary PHAX_HOME. `phax ls`, `phax session-info <run> --json` and the other commands that only read run-status.json answer for each as for any run, exit as for a current run, and leave every run-status.json byte-identical. `tests/integration/legacyRunPrune.test.ts` (ac-legacy-prune): a legacy run that `phax prune` would select is deleted by `phax prune --yes`, with no refusal and no write before the deletion. `tests/unit/runStatusStore.test.ts`: a table over every stamp (current, 0.33.0, 0.26.0, 0.17.0, pre-schema), checking that the read-for-write answer is the status or the typed refusal, that the writer writes nothing for a legacy file, and that the sentence names the stamp and `phax 0.46`.

### Planned files to create

- `src/schemas/history/run-status/0.33.0.ts`
- `packages/schemas/snapshots/run-status/next.schema.json`
- `src/app/runStatusStore.ts`
- `tests/integration/runRecordsSources.test.ts`
- `tests/integration/legacyRunRead.test.ts`
- `tests/integration/legacyRunPrune.test.ts`
- `tests/unit/runStatusStore.test.ts`

### Planned files to edit

- `tests/integration/legacyRunResumeRefused.test.ts`
- `tests/integration/legacyRunResetRefused.test.ts`
- `tests/integration/legacyRunArchiveRefused.test.ts`
- `tests/integration/legacyRunWritersRefused.test.ts`
- `src/schemas/status.ts`
- `src/schemas/persisted.ts`
- `src/schemas/securityPosture.ts`
- `src/schemas/release.ts`
- `src/domain/errors.ts`
- `src/app/runFolder.ts`
- `src/app/executePlan.ts`
- `src/app/effectRunner.ts`
- `src/app/dispatcher.ts`
- `src/app/gates.ts`
- `src/app/resetPhase.ts`
- `src/app/resume.ts`
- `src/app/resumePreflight.ts`
- `src/app/archive.ts`
- `src/app/resolveRunInfo.ts`
- `src/cli/interruptHandler.ts`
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
- `tests/unit/persisted.test.ts`
- `tests/unit/security/posture.test.ts`

### Optional files that may be edited

- `src/app/findingList.ts`
- `src/app/publishRun.ts`
- `src/app/prune.ts`
- `src/app/cleanup.ts`
- `src/app/resolveLandedRun.ts`
- `src/app/interactiveFiles.ts`
- `src/app/runPreflight.ts`
- `src/domain/reducer.ts`
- `src/cli/definitions/resume.ts`
- `src/cli/definitions/resetPhase.ts`
- `src/cli/definitions/archive.ts`
- `src/cli/definitions/ls.ts`
- `src/cli/definitions/sessionInfo.ts`
- `src/cli/definitions/program.ts`
- `packages/schemas/src/generated/index.ts`
- `packages/schemas/shipped-json.json`
- `tests/behaviourCorpus/baseline/snapshot-digests.json`
- `tests/unit/schemasPackage/exports.test.ts`
- `tests/unit/schemasPackage/currentShapes.test.ts`
- `tests/unit/schemasPackage/documents.ts`
- `tests/unit/schemasPackage/runDirectoryFormats.test.ts`
- `tests/unit/schemasPackage/frozenHistory.test.ts`
- `tests/unit/schemas/acceptanceRecordLiftCases.ts`
- `tests/unit/schemas.test.ts`
- `tests/unit/resolveRunInfo.test.ts`
- `tests/unit/interruptHandler.test.ts`
- `tests/helpers/stoppedRunFixture.ts`
- `tests/helpers/heldRunFixture.ts`
- `tests/integration/helpers/confirmRunFixture.ts`
- `tests/fixtures/run/runCommandsRepo.ts`
- `tests/helpers/property/reducerInputs.ts`
- `tests/unit/continueCommands.test.ts`
- `tests/integration/protectedPathsAdditive.test.ts`
- `tests/integration/finalReport.test.ts`
- `tests/integration/planCacheStore.test.ts`
- `tests/integration/legacyRunFiles.test.ts`
- `tests/integration/persistedProducer.test.ts`
- `tests/integration/runFolder.test.ts`
- `tests/integration/prune.test.ts`
- `tests/integration/archive.test.ts`
- `tests/integration/resetPhase.test.ts`
- `tests/integration/dispatcher.test.ts`

### Boundary contracts

`phax run` (producer, cli → app `createRunFolder`) → run-status.json (persisted): the effective mode and priority, each with its source, written at creation. run-status.json → `src/schemas/persisted.ts` (decoder) → readers: the current status, or a legacy file in its own frozen type and stamp, never lifted. Reading commands (consumers) take a read-only view of either. Writers (consumers) go through `src/app/runStatusStore.ts`, which answers the current status or `LegacyRunRefusedError` (exit 2), and whose writer refuses a legacy file on disk. Writing commands call the store before any lock. The schemas package (consumer) gains the frozen 0.33.0 module and the new current shape. security.json (producer: executePlan) → `readSecurityPosture` (consumer): version 5, with version 4 and older lifted.

### Test strategy

- every phase-01 acceptance test passes with its marker removed — medium · example · the frozen acceptance tests · in-phase
- a run created without flags records security from config and priority from model-routing.json — medium · example · run-status.json's security and providerPriority · in-phase · ac-default-sources
- a run created with --security and --provider-priority records both with source flag — medium · example · run-status.json's security and providerPriority · in-phase
- reading commands answer for legacy runs of every older stamp as for any run and leave their files unchanged — medium · table · command answers and exit codes per stamp · byte-identical run-status.json · in-phase · ac-legacy-read
- phax prune deletes a selected legacy run without refusing or writing it first — medium · example · absent run folder and no write to run-status.json before deletion · in-phase · ac-legacy-prune
- the read-for-write entry answers the status or the typed refusal for every stamp, and the writer never writes a legacy file — small · table · expected answer and sentence per stamp · FileSystem fake writes · in-phase · ac-legacy-writers-refused
- every property path of the new fields is accepted and each constraint refused — small · table · behaviour-corpus coverage against the next snapshot · in-phase
- a current run-status round-trips through encode and the reader — small · property · decode(encode(x)) equals x · fixed seed · in-phase
- security.json version 4 lifts to version 5 unchanged and versions 1 to 3 as before — small · example · readSecurityPosture result · in-phase

### Implementation order

1. Freeze run-status 0.33.0 as its history module, wire it into the package, corpus subjects, format registry and type tests
2. Run schemas-check --write for the lock line, the next snapshot and release.ts
3. Grow the current run-status shape; the persisted.ts reader's current-or-legacy answer and the reading commands' view
4. LegacyRunRefusedError, the run-status store, and every write routed through it
5. Entry checks in resume, reset-phase and archive; prune confirmed
6. Record mode and priority at phax run through createRunFolder
7. security.json version 5 with mcp-narrowed
8. Corpus cases, fixtures and in-phase tests; remove the acceptance markers

### Excluded scope

- Any change to how `phax resume` chooses the mode or priority of a current run (phase-04).
- Lifting, migrating or rewriting a legacy run's run-status.json in any way, or an option that forces it.
- Setting the `mcp-narrowed` or `mcp-unenforced` marks (phase-08).
- Editing `tests/unit/architecturalGuards.test.ts` or any other protected file.
- Showing the recorded values in `phax ls` or `phax session-info` (a spec non-goal).

### Verification

Through the real `phax run` entry with a fake backend, run-status.json carries the recorded mode and priority with the right sources, both with and without flags. A 0.33.0-stamped run is refused with exit 2 by resume, reset-phase and archive, is listed by `phax ls`, and is deleted by `phax prune --yes`. No code path in `src/` writes run-status.json except `createRunFolder` and `writeRunStatus`. The schemas check reports run-status's next snapshot and the frozen module's lock line, and nothing else.

### Expected handoff content

The exact exports of `src/schemas/history/run-status/0.33.0.ts`, of the new `src/schemas/status.ts` types (`RecordedSecurity`, `RecordedPriority`), of the reader's current-or-legacy result and of the reading view. The API of `src/app/runStatusStore.ts` and `LegacyRunRefusedError`, with where each writing command calls it. Whether prune had to change. The new `createRunFolder` signature. The security.json version 5 type and where it is written. Whether `CLOSURE_SRC_PENDING` was present and the closure stayed at the one module. Any deviation from the planned file lists, with the reason.

### Commit subject

`feat(run-status): record mode and priority, refuse to write a legacy run`

### Commit body

Freeze run-status 0.33.0 as a history module and grow the current shape with
the required security and providerPriority fields, recorded by phax run with
their sources. A run started by an earlier release is read by its own frozen
shape and never lifted. Every writer refuses it with exit 2 before any lock
or write, through one read-for-write store, naming the release to finish it
with. Reading commands still show it and prune still deletes it.
security.json moves to version 5 with the mcp-narrowed mark.

---

## phase-03 — Acceptance tests: a resume runs with the recorded values {#phase-03-resume-acceptance}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases. Frozen acceptance tests must observe the resume through stable entries only and fail for the stated reason, which needs care with the integration fixtures.
**Acceptance phase:** passed by phase-04
**Acceptance test files:** `tests/helpers/recordedRunFixture.ts`, `tests/integration/resumeRecordedMode.test.ts`, `tests/integration/resumeRecordedPriority.test.ts`

Write the frozen acceptance tests for the resume's recorded mode and priority. A secure run over an unsafe configuration resumes secure. A run keeps its provider priority. Configuration and model-routing drift are warned and ignored. A reloaded `isolated` profile is warned and never runs. An explicit `--provider-priority` on a resume is recorded. Every test fails today on its assertion.

### Detailed instructions

- Write acceptance tests only. Every test you add carries vitest's expected-failure marker (`it.fails` / `test.fails`), so the test command stays green. Do not change any `src/` file.
- Drive everything through the stable entries the integration suite already uses for resume: the `phax run` and `phax resume` command entries in a temporary repository, a temporary PHAX_HOME (its own model-routing.json and providers.json) and a temporary state root. Look at `tests/integration/resumeGateProfile.test.ts`, `tests/integration/resumeRoutingRefusal.test.ts`, `tests/integration/rateLimit.test.ts` and `tests/helpers/stoppedRunFixture.ts` for how a paused run is made and resumed. Observe sessions either through the fake Backend's recorded `AgentRunOptions` (`provider`, `security.mode`) or through a fake provider binary that records its argument vector, whichever those tests already use. Never assert on internal helpers or call order.
- Create `tests/helpers/recordedRunFixture.ts`. It builds a paused run (rate-limited, or paused before a named phase) from a small multi-phase plan, with a chosen phax.json `security.profile`, a chosen model-routing.json priority and chosen `phax run` flags. Every run it makes is a current run, recorded by phase-02's `phax run`. It returns the run reference, the state paths and a helper to read run-status.json. It never reads the real home or ~/.codex, ~/.vibe or ~/.claude.
- `tests/integration/resumeRecordedMode.test.ts`. (a) ac-secure-flag-over-unsafe-config: phax.json says `unsafe`, the run is started with `--security secure` and pauses at phase-02. `phax resume <run> --yes` must leave run-status.json's `security` at `{mode: secure, source: flag}`. Every session must start secure (no `--dangerously-bypass-approvals-and-sandbox`, no `bypassPermissions`, or `security.mode` secure in the recorded options), each resumed phase's security.json must say `"mode": "secure"`, and stderr must not hold `UNSAFE MODE`. (b) ac-drift-warned: a run recorded `secure` from `config`, then the main checkout's phax.json is changed to `unsafe`. `phax resume <run> --yes --reload-config` must print a warning on stderr naming `secure` and `unsafe` and saying to start a new run, start its sessions secure, and leave run-status.json's `security` unchanged. (c) ac-isolated-refused: a run recorded `secure` from `flag`, then the main checkout's phax.json is changed to `isolated`. `phax resume <run> --yes --reload-config` must print a warning naming `secure` and `isolated` and saying to start a new run, give every session it starts the secure flags (`security.mode` secure, never isolated), and leave run-status.json's `security` unchanged.
- `tests/integration/resumeRecordedPriority.test.ts`. (a) ac-priority-kept: model-routing.json lists `mistral-vibe` first, and the run is started with `--provider-priority claude-code`. A plain `phax resume <run> --yes` must route phase-02 to claude-code and keep `providerPriority: {providers: [claude-code], source: flag}`. (b) ac-routing-drift-warned: a run recorded its priority from `model-routing`, then model-routing.json's `providerPriority` is edited. The resume must print a warning naming both lists and route the restarted phase by the recorded list. (c) ac-priority-flag-replaces: a run recorded `claude-code → mistral-vibe`. `phax resume <run> --yes --provider-priority codex-cli,claude-code`, with the restarted phase pausing again, must print a line naming both the new and the replaced priority, route the restarted phase to codex-cli, and hold `providerPriority: {providers: [codex-cli, claude-code], source: flag}`, recorded before that phase's session starts (read it from the fake session's first call). A later plain `phax resume <run> --yes` must route by that list.
- Check that each test fails for the reason it states: run each without its marker once and confirm the failure is an assertion (a wrong provider, a missing warning, an unchanged field), never a missing module, a type error or a fixture crash. Then restore the marker. Do not include `phax resume --security` (already refused today with exit 64; phase-09 covers it) or legacy runs (phase-01 and phase-02).
- Assert wording loosely where the spec marks it indicative: the drift warning and the override line are matched on the values they name and on the `new run` hint, not on the whole sentence.

### Planned files to create

- `tests/helpers/recordedRunFixture.ts`
- `tests/integration/resumeRecordedMode.test.ts`
- `tests/integration/resumeRecordedPriority.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Boundary contracts

The tests consume the `phax run` / `phax resume` command entries and the persisted files they write: run-status.json's `security` and `providerPriority` (phase-02's shape), each phase's security.json `mode`, the exit code and stderr. They observe sessions through the Backend port's recorded options or a fake provider binary's recorded argv. They do not depend on any module phase-04 will create.

### Test strategy

- a run started --security secure over an unsafe config resumes secure, with no banner — medium · example · run-status.json security, session flags, security.json mode, stderr · acceptance · ac-secure-flag-over-unsafe-config
- a plain resume routes by the priority recorded at start, not model-routing.json — medium · example · provider of the restarted phase's session and run-status.json providerPriority · acceptance · ac-priority-kept
- a reloaded unsafe profile is warned and the recorded secure mode kept — medium · example · stderr warning naming both modes · session flags · unchanged security · acceptance · ac-drift-warned
- a reloaded isolated profile is warned and every session runs secure — medium · example · stderr warning naming secure and isolated · session flags · unchanged security · acceptance · ac-isolated-refused
- an edited model-routing.json is warned and the recorded list routes — medium · example · stderr warning naming both lists · restarted phase's provider · acceptance · ac-routing-drift-warned
- a resume's --provider-priority is recorded before the phase starts and kept by later plain resumes — medium · example · override line · run-status.json at the first session call · later routing · acceptance · ac-priority-flag-replaces

### Implementation order

1. The recorded-run fixture
2. Recorded mode tests, isolated drift included
3. Recorded priority tests
4. Run each unmarked once to confirm an assertion failure, then mark it

### Excluded scope

- Any `src/` change, including stubs: every entry the tests use already exists.
- Legacy runs (phase-01 and phase-02).
- The resume preview's lines and JSON, the unsafe banner on resume, the pause hints and the `--security` refusal (phase-09).
- Refusals at the restarted phase and the security.json rewrite (phase-05).

### Verification

The test command stays green with every new test marked as an expected failure. Run once without its marker, each new test fails on an assertion about run-status.json, routing, a warning or session flags, never on an import, a type or a fixture error.

### Expected handoff content

The fixture's API in `tests/helpers/recordedRunFixture.ts` (how to make a paused recorded run and read its files). For each test, the assertion it fails on today. Which observation channel the tests use for sessions (fake Backend options or fake binary argv). Any deviation from the planned file lists, with the reason.

### Commit subject

`test(resume): acceptance tests for resuming with the recorded mode and priority`

### Commit body

Add frozen acceptance tests, marked as expected failures, for a resume that
runs with the mode and priority recorded at start: secure over an unsafe
config, the kept priority, warned configuration and model-routing drift, a
reloaded isolated profile warned and run secure, and an explicit
--provider-priority recorded before the restarted phase starts.

---

## phase-04 — A resume runs with the recorded mode and priority {#phase-04-resume-recorded}

**Recommended model:** claude-opus-5-5
**Recommended effort:** xhigh
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases. This phase designs a new decision on the resume path and a new reducer event, closing SEC-04.

`phax resume` runs every phase, fix turn, handoff turn and run-end review with the mode and priority the run recorded. It warns about drift and keeps the recorded value, so a configuration saying `isolated` never runs isolated. It also records an explicit `--provider-priority` before the restarted phase starts.

### Detailed instructions

- Remove the expected-failure markers from `tests/integration/resumeRecordedMode.test.ts` and `tests/integration/resumeRecordedPriority.test.ts`. That is the only change to them and to `tests/helpers/recordedRunFixture.ts`.
- Create the pure decision `src/domain/resumeRecorded.ts`. Its inputs are the run's recorded security and priority (a current run's; a legacy run never reaches it, phase-02 refuses one first), the run's configuration `security.profile` (snapshot or reloaded: `secure`, `unsafe` or `isolated`), model-routing.json's current `providerPriority`, and the resume's `--provider-priority` (or none). It answers: the effective mode and its source; the effective priority and its source; whether a new priority must be written to run-status.json (a flag that differs from the recorded list); and the facts to report (mode drift with recorded and current values, priority drift with both lists, the replaced priority). Rules: the recorded mode always wins, and drift is warned whenever the configuration's profile differs, `isolated` included, whatever the source. The recorded priority always wins without a flag, and drift is warned only for a `model-routing` source. A flag equal to the recorded list changes nothing. A different flag becomes the priority with source `flag`. Keep it free of I/O.
- Wire it into the resume use case. `clearResumedRun` / `checkResume` (`src/app/resumePreflight.ts`, `src/app/resumeCheck.ts`) read model-routing.json from the home and call the decision. The routing that clears and runs the resume is always built with the effective priority as its override, so a model-routing.json edit cannot reorder it. Pass the effective mode to `executePlan` as `securityMode`, so every phase session, fix turn, handoff turn and run-end review of the resume uses it. A resume never passes `isolated` anywhere.
- Record through the run-status store (`src/app/runStatusStore.ts`, phase-02). Add a run event to `src/domain/events.ts`, handled in `src/domain/reducer.ts` with no state change, that records a priority given on the resume. Read the state-machines skill first and transition nothing outside `src/domain/state.ts`. Dispatch it in the resume after every check passes and before `RunResumeRequested`, so a refused resume writes nothing and the restarted phase's first session already sees the recorded value.
- Print, from the facts the use case answers (no logic in the command file), in `src/cli/definitions/resume.ts`. Mode drift: `Warning: phax.json now says security.profile "<current>"; this run keeps "<recorded>", the mode it started with. Start a new run to change it.` Priority drift: a warning naming both lists the same way. Replaced priority: `provider priority: <new> (from --provider-priority, replaces <old> recorded at start)`. Under `--json` these go out as `note` lines. Lists are joined with ` → `.
- Keep the resume's other answers as they are. The preview's `security:` / `provider priority:` lines, the JSON preview fields, the unsafe banner and the hints are phase-09's.
- Add `tests/unit/resumeRecorded.test.ts`: a table over (recorded mode secure or unsafe, from flag or config) × (configuration profile secure, unsafe or isolated) × (recorded priority source flag or model-routing) × (model-routing list same or edited) × (flag absent, equal or different), with the expected answer per row. Add a property: the recorded mode is the effective mode for every configuration profile, and the effective mode is never `isolated` (fixed seed). Extend `tests/unit/reducer.test.ts` for the new event.
- The routing for the run-end reviews and every later phase comes from the same cleared routing, so no second source of priority remains. Search `src/` for other readers of `providerPriority` or `config.security.profile` on the resume path and route them through the effective values.

### Planned files to create

- `src/domain/resumeRecorded.ts`
- `tests/unit/resumeRecorded.test.ts`

### Planned files to edit

- `tests/integration/resumeRecordedMode.test.ts`
- `tests/integration/resumeRecordedPriority.test.ts`
- `src/app/resumePreflight.ts`
- `src/app/resumeCheck.ts`
- `src/cli/definitions/resume.ts`
- `src/domain/events.ts`
- `src/domain/reducer.ts`
- `tests/unit/reducer.test.ts`

### Optional files that may be edited

- `src/app/executePlan.ts`
- `src/app/resume.ts`
- `src/app/runPreflight.ts`
- `src/app/dispatcher.ts`
- `src/app/effectRunner.ts`
- `src/app/runStatusStore.ts`
- `src/domain/state.ts`
- `src/domain/errors.ts`
- `src/domain/routing/priorityOverride.ts`
- `src/cli/definitions/runOutcome.ts`
- `src/cli/commands/sessionFailureOutput.ts`
- `tests/helpers/property/reducerInputs.ts`
- `tests/unit/resumePreflight.test.ts`
- `tests/unit/resume.test.ts`
- `tests/unit/cli/resume.test.ts`
- `tests/integration/resume.test.ts`
- `tests/integration/resumePreflightRechecks.test.ts`
- `tests/integration/stoppedRunCommands.test.ts`

### Boundary contracts

cli `resume.ts` (consumer) → app `checkResume` (producer): the cleared resume now carries the effective mode and priority with their sources, the facts to report and whether a record is owed. app → domain `resumeRecorded.ts`: a pure decision over the recorded values, the configuration profile, model-routing.json's list and the flag. app → `dispatch()` (reducer) → run-status store: a new run event that writes the priority without a state change, dispatched before `RunResumeRequested`. app → `executePlan`: `securityMode` is the recorded mode and the cleared routing carries the recorded priority.

### Test strategy

- every phase-03 acceptance test passes with its marker removed — medium · example · the frozen acceptance tests · in-phase
- the effective mode, priority, sources, drift facts and record owed follow the decision table for every combination — small · table · expected answer per row · in-phase · ac-routing-drift-warned
- the recorded mode is the effective mode whatever the configuration says, and never isolated — small · property · invariant over generated profiles · fixed seed · in-phase · ac-drift-warned
- the record event changes only the recorded priority and never the run's state — small · table · reducer disposition and written status per state · in-phase · ac-priority-flag-replaces

### Implementation order

1. Pure decision in src/domain/resumeRecorded.ts with its table test
2. Record event in events.ts and reducer.ts
3. Wire the decision, the routing override and the recording into the resume use case
4. Print the warnings and the override line from the answered facts
5. Remove the acceptance markers

### Excluded scope

- Legacy runs: phase-02 refuses them before this decision runs.
- The preview's security and provider priority lines, the JSON preview fields, the unsafe banner on resume and the plain hints (phase-09).
- Late refusals at the restarted phase and the security.json rewrite (phase-06).
- A `--security` option on resume, or any way to change a run's mode.

### Verification

The two acceptance test files pass unchanged apart from the removed markers. A resume of a recorded run no longer reads `security.profile` or model-routing.json's order to choose its mode or routing, and no resumed session is ever given `isolated`.

### Expected handoff content

The exported API of `src/domain/resumeRecorded.ts`. The new event's name and payload. What the cleared resume now carries (field names) for phase-06 and phase-09 to read: the effective mode and priority with sources, and the drift facts. Any deviation from the planned file lists, with the reason.

### Commit subject

`feat(resume): resume with the recorded security mode and provider priority`

### Commit body

A resume now runs every phase, fix turn, handoff turn and run-end review
with the mode and priority the run recorded. Configuration and model-routing
drift are warned and ignored, so a profile reloaded as isolated never runs
isolated. An explicit --provider-priority is recorded before the restarted
phase starts.

---

## phase-05 — Acceptance tests: a refused resume changes nothing; a resumed session rewrites security.json {#phase-05-refusal-acceptance}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases. The refusal fixtures span providers.json, a temporary VIBE_HOME and acceptance pairs.
**Acceptance phase:** passed by phase-06
**Acceptance test files:** `tests/integration/resumeRefusedUnchanged.test.ts`, `tests/integration/resumedSecurityJson.test.ts`

Write the frozen acceptance tests for two things. First, a resume refused at the restarted phase (a routing refusal, a Vibe confinement refusal, a missing acceptance commit) leaves run-status.json, every status.json and every security.json byte-identical, and resumes once the cause is removed. Second, a resumed fix session rewrites its phase's security.json with what it was given, keeping the stop section.

### Detailed instructions

- Write acceptance tests only, each marked with vitest's expected-failure marker. Change no `src/` file. Reuse `tests/helpers/recordedRunFixture.ts` and the existing helpers as they are. Put any extra setup inside the test files.
- `tests/integration/resumeRefusedUnchanged.test.ts` (ac-refused-resume-unchanged). Build a run paused as `rate_limited` at phase-03, then take a byte snapshot of run-status.json, every phase status.json and every security.json. Run three cases, each from a fresh run. (1) Routing refusal: the temporary PHAX_HOME's providers.json disables the only provider that serves phase-03. (2) Confinement refusal: phase-03 routes to Vibe, and a temporary VIBE_HOME holds `agents/accept-edits.toml` (use `tests/helpers/vibe3Fixtures.ts` for the fake vibe and its home). (3) Missing acceptance commit: phase-03 passes an acceptance phase whose status noted no commit. In each case `phax resume <run> --yes` must exit with that refusal's existing code, and all snapshotted files must be byte-identical afterwards (state still `rate_limited`, with the same stoppedReason, lastError and updatedAt). After the cause is removed, `phax resume <run> --yes` must resume from phase-03 (the next session is phase-03's).
- `tests/integration/resumedSecurityJson.test.ts` (ac-resumed-security-json). A phase paused as gates_exhausted has a security.json written at its start, with a non-null `stop` section set by hand in the fixture to stand for a closed stop. Reload the configuration with an extra `security.filesystem.allowWrite` path in the main checkout's phax.json. When `phax resume <run> --yes --reload-config` starts the phase's fix session, the phase's security.json must list the extra path in `filesystem.allowWrite`, name the session's provider, and keep its `stop` section byte-equal to before.
- Confirm that each test fails on its assertion today (the run becomes `failed`, or security.json is not rewritten), not on a fixture error. Then mark it.

### Planned files to create

- `tests/integration/resumeRefusedUnchanged.test.ts`
- `tests/integration/resumedSecurityJson.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Boundary contracts

The tests consume the `phax resume` entry, its exit codes and the run's files on disk (run-status.json, status.json, security.json). They configure providers only through a temporary PHAX_HOME's providers.json and a temporary VIBE_HOME.

### Test strategy

- a routing, confinement or acceptance-commit refusal at the restarted phase leaves every run file byte-identical, and the run resumes once the cause is gone — medium · example · byte snapshots of run-status.json, status.json and security.json · exit codes · next session's phase · acceptance · ac-refused-resume-unchanged
- a resumed fix session rewrites security.json with the reloaded allowWrite and its provider, keeping stop — medium · example · security.json before and after the resume · acceptance · ac-resumed-security-json

### Implementation order

1. Refused-resume cases with byte snapshots
2. Resumed security.json case
3. Confirm assertion failures, then mark

### Excluded scope

- Any `src/` change.
- The legacy refusal (phase-01 and phase-02).
- Codex allowlist refusals (phase-07 and phase-08): they are run preflight refusals.

### Verification

The test command stays green with both files marked. Unmarked, each test fails on the run's state having moved, or on security.json being unchanged.

### Expected handoff content

For each case, the refusal's exit code and the assertion it fails on today. Any setup that had to live inside the test files. Any deviation from the planned file lists, with the reason.

### Commit subject

`test(resume): acceptance tests for refused resumes and rewritten security.json`

### Commit body

Add frozen acceptance tests, marked as expected failures: a resume refused at
the restarted phase (routing, Vibe confinement, missing acceptance commit)
leaves run-status.json, status.json and security.json byte-identical, and a
resumed fix session rewrites its phase's security.json, keeping its stop.

---

## phase-06 — Refused resumes leave the run as it was; resumed sessions rewrite security.json {#phase-06-refused-resume}

**Recommended model:** claude-opus-5-5
**Recommended effort:** xhigh
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases. This phase reorders the resume's state transitions and adds a port operation across every provider adapter.

A resume refused before the restarted phase's first agent session starts leaves the run exactly as it was, because every late refusal now runs in a read-only restart check before `RunResumeRequested`. A resumed session rewrites its phase's security.json with the posture it was given, keeping the stop section.

### Detailed instructions

- Remove the expected-failure markers from `tests/integration/resumeRefusedUnchanged.test.ts` and `tests/integration/resumedSecurityJson.test.ts`. That is the only change to them.
- Create `src/app/restartCheck.ts`, a read-only check of the restarted phase that writes nothing. It covers: the passing phase's acceptance commit (today `acceptanceCommitOf`, inside the phase loop); for a phase entered fresh, the routing resolution `resolvePhaseAgent` performs (`resolveModel` with `securityFilterFor` over the effective mode's policy), answering the same `RoutingRefusedError`; and the provider confinement refusal for the session that would start. Call it in `src/app/executePlan.ts` on the resume path while `reentryReading` is true, before `RunResumeRequested`, and before phase-04's priority record if that runs in executePlan; if it runs in the resume use case, make sure the restart check runs first. A refusal from it then leaves the state untouched through the existing `reentryReading` guard.
- Provider confinement as a read-only port operation. Add to `BackendOps` in `src/ports/backend.ts` an operation that, given the `AgentRunOptions` a session would start with, answers either nothing or the refusal message, without spawning. Implement it in `src/infra/providers/dispatcher.ts`, delegating per provider: Vibe reuses `confinementRefusal` from `src/infra/providers/mistralVibe.ts` (the `accept-edits.toml` override and extra-root `.vibe/`/`.agents/` checks); Claude Code and Codex answer the no-writable-path refusal their flag builders throw today. Implement it in `src/infra/fakes/backend.ts` so tests can script a refusal. The spawn-time checks stay as they are (defence in depth).
- Keep each refusal's exit code (routing, confinement, missing acceptance commit), as §10 says. A refusal found at spawn time after the restart check passed still fails the run as today.
- security.json for resumed sessions. Extract the posture construction from `resolvePhaseAgent` into `src/app/phasePosture.ts` (a function that builds the SecurityPosture from the policy, the routed provider, the frozen commands, the marks and the protected list). Both paths use it: a phase entered fresh writes it as today, and every resumed session (re-entered phase, fix session, handoff turn) rewrites the phase's security.json with the posture that session is given, keeping the file's existing `stop` section exactly as read through `readSecurityPosture`. phase-08 adds the MCP marks to this function, so keep the marks an input.
- Update the resume help topics in `src/cli/definitions/resume.ts` (`configuration` and `acceptance`): a missing acceptance commit no longer fails the run; it is refused and the run is left as it was.
- Update existing tests that asserted the old behaviour (a late refusal failing the run), for example `tests/integration/resumeRoutingRefusal.test.ts` and the acceptance-phase resume tests. Each such assertion moves to 'state unchanged'.
- Add `tests/unit/restartCheck.test.ts`: against fake ports, a scripted refusal of each kind answers the right typed error and no write reaches the FileSystem fake. Add `tests/integration/backendConfinementContract.test.ts`, showing that the fake's confinement operation and the dispatcher's agree on the Vibe `accept-edits.toml` case in a temporary VIBE_HOME.

### Planned files to create

- `src/app/restartCheck.ts`
- `src/app/phasePosture.ts`
- `tests/unit/restartCheck.test.ts`
- `tests/integration/backendConfinementContract.test.ts`

### Planned files to edit

- `tests/integration/resumeRefusedUnchanged.test.ts`
- `tests/integration/resumedSecurityJson.test.ts`
- `src/app/executePlan.ts`
- `src/ports/backend.ts`
- `src/infra/providers/dispatcher.ts`
- `src/infra/providers/mistralVibe.ts`
- `src/infra/fakes/backend.ts`
- `src/cli/definitions/resume.ts`
- `tests/integration/resumeRoutingRefusal.test.ts`

### Optional files that may be edited

- `src/infra/providers/claudeCode.ts`
- `src/infra/providers/codexCli.ts`
- `src/domain/session/vibeFlags.ts`
- `src/domain/errors.ts`
- `src/app/resumeCheck.ts`
- `src/app/resumePreflight.ts`
- `src/app/interactiveFiles.ts`
- `src/app/closeStop.ts`
- `src/app/fixLoop.ts`
- `src/app/handoffGeneration.ts`
- `tests/integration/acceptancePhases.test.ts`
- `tests/integration/acceptancePairReview.test.ts`
- `tests/integration/resume.test.ts`
- `tests/integration/vibeHomeUntouched.test.ts`
- `tests/unit/providers/mistralVibe.test.ts`

### Boundary contracts

app `executePlan` (consumer) → app `restartCheck` (producer): a typed refusal or nothing, read-only, before `RunResumeRequested`. app `restartCheck` (consumer) → Backend port (producer): a read-only confinement answer for the session's `AgentRunOptions`, implemented by the dispatcher per provider and by the fake, and held to one contract case. app `phasePosture` (producer) → security.json (persisted): the posture a session was given, with the stop section carried over on a rewrite.

### Test strategy

- every phase-05 acceptance test passes with its marker removed — medium · example · the frozen acceptance tests · in-phase
- each late refusal kind is answered by the restart check with its typed error and no write — small · table · typed error per scripted refusal · FileSystem fake writes · in-phase · ac-refused-resume-unchanged
- the fake and the real dispatcher agree on the Vibe accept-edits.toml confinement refusal — medium · contract · shared suite over a temporary VIBE_HOME · in-phase
- a rewritten security.json carries the session's policy and provider and the stop it had — small · example · phasePosture output against the read file · in-phase · ac-resumed-security-json

### Implementation order

1. Backend port confinement operation, its dispatcher and fake implementations, and the contract case
2. phasePosture extraction from resolvePhaseAgent
3. restartCheck module and its unit test
4. Call the restart check before RunResumeRequested; rewrite security.json on resumed sessions
5. Help topics and the tests that asserted a failed run
6. Remove the acceptance markers

### Excluded scope

- MCP marks and provider flags (phase-08).
- The Codex allowlist refusal (phase-08, a run preflight check).
- The legacy refusal (phase-02).
- Any compensating transition that undoes RunResumeRequested.

### Verification

Both acceptance test files pass unchanged apart from the removed markers. A refusal at the restarted phase no longer dispatches `RunFailed`, and the existing refusal exit codes are unchanged. A fresh phase still writes security.json exactly as before (same content for the same inputs).

### Expected handoff content

The new Backend operation's name and signature. `phasePosture`'s signature, and how marks are passed in, for phase-08. The order of the restart check, the priority record and `RunResumeRequested`. Tests whose old expectation changed, with why. Any deviation from the planned file lists, with the reason.

### Commit subject

`fix(resume): a refused resume leaves the run as it was`

### Commit body

Late refusals at the restarted phase (routing, provider confinement, a
missing acceptance commit) now run in a read-only restart check before
RunResumeRequested, so a refused resume changes no run file. Confinement is
asked of the Backend port without spawning. A resumed session rewrites its
phase's security.json with the posture it was given, keeping the stop section.

---

## phase-07 — Acceptance tests: provider MCP flags, marks and confinement {#phase-07-provider-acceptance}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases. The fake provider binaries must record argv and environment faithfully across Codex and Vibe without touching the real homes.
**Acceptance phase:** passed by phase-08
**Acceptance test files:** `tests/helpers/recordingProviders.ts`, `tests/integration/codexMcpSession.test.ts`, `tests/integration/codexAllowlistRefused.test.ts`, `tests/integration/mcpSessionMarks.test.ts`, `tests/integration/securityStatusMcp.test.ts`, `tests/unit/security/mcpMarks.test.ts`, `tests/unit/session/vibeConfinement.test.ts`, `tests/unit/security/reviewGit.test.ts`

Write the frozen acceptance tests for what each provider is told. Codex starts no MCP server under `disabled` and `local-only`, and exactly the allowlisted ones under `allowlist`, carrying phax's settings only. An allowlist entry Codex cannot take is refused. Marks follow the arguments. Vibe's grep is confined and `local-only` loads nothing. Unsafe sessions are marked. No session is granted a bare git. `phax security status --json` reports per MCP mode.

### Detailed instructions

- Write acceptance tests, each marked with vitest's expected-failure marker. The only `src/` file you create is the stub `src/domain/security/mcpMarks.ts`. It exports `type McpMark = "mcp-unenforced" | "mcp-narrowed"` and `mcpMarksOf(input: { readonly provider: ProviderId; readonly securityMode: "secure" | "unsafe"; readonly mcpMode: McpMode; readonly readOnly: boolean; readonly argv: readonly string[]; readonly env: Readonly<Record<string, string>> }): readonly McpMark[]`, which throws `new Error("not implemented: mcpMarksOf")`. phase-08 implements it with this exact signature. Import `ProviderId` and `McpMode` from where the domain already takes them.
- Create `tests/helpers/recordingProviders.ts`: writes fake `codex` and `vibe` executables into a temporary directory. Each records its argument vector and its environment (only the keys a test asks for, plus `CODEX_HOME`, `VIBE_HOME` and every `VIBE_*` variable) to a JSON file, then answers a minimal successful session. Base it on `tests/helpers/answerSchemaArgv.ts`, `tests/integration/effectiveProtectedList.test.ts` and `tests/helpers/vibe3Fixtures.ts`, without editing them. It also writes a temporary CODEX_HOME whose config.toml declares an `[mcp_servers.fake_user]` entry, a `profile` and a `model_provider`. Tests point providers.json's executable at the fakes.
- `tests/integration/codexMcpSession.test.ts`, through `phax run` on a one-phase plan routed to codex-cli, secure. (a) ac-codex-mcp-off: with `mcp.mode` `disabled`, then `local-only`, the recorded argv holds `--ignore-user-config` and no argument starting `mcp_servers`. The phase's security.json `marks` holds no `mcp-unenforced`, and holds `mcp-narrowed` under `local-only` only. (b) ac-codex-allowlist: with `mcp.mode: allowlist` and one `mcp.allow` file `{"mcpServers":{"nx":{"command":"npx","args":["-y","nx-mcp"],"env":{}}}}`, the argv holds `--ignore-user-config` and exactly one `-c` value starting `mcp_servers.`, equal to `mcp_servers.nx={command="npx",args=["-y","nx-mcp"],env={}}`. Nothing from the CODEX_HOME config.toml appears, and the marks hold neither MCP mark. (c) ac-codex-own-settings: under `disabled`, the argv holds `--ignore-user-config`, `-m <model>`, `model_reasoning_effort=…`, `sandbox_mode=…`, `approval_policy=…`, `sandbox_workspace_write.writable_roots=…` and `sandbox_workspace_write.network_access=…`, and no value from that config.toml (`fake_user`, the profile name, the model provider name). The recorded `CODEX_HOME` equals the one the test set.
- `tests/integration/codexAllowlistRefused.test.ts` (ac-codex-allowlist-refused): a plan whose phase-02 routes to codex-cli under `mcp.mode: allowlist`, with an `mcp.allow` file declaring `{"mcpServers":{"remote":{"type":"http","url":"https://mcp.example/"}}}`. `phax run --plan <plan>` must exit 11 with a message naming the file path and `remote`, and create no worktree and no run folder. Then, for a run paused before phase-02 with the same allowlist added through `--reload-config`, `phax resume <run> --yes --reload-config` must exit 11 naming both, with run-status.json, status.json and security.json byte-identical.
- `tests/integration/mcpSessionMarks.test.ts`. (a) ac-unsafe-mcp-marked: an unsafe run with `mcp.mode: disabled` on claude-code (fake backend or the claude fake the suite uses); the phase's security.json `marks` holds `mcp-unenforced`. (b) ac-vibe-allowlist-narrowed: a secure Vibe phase with `mcp.mode: allowlist`; the recorded environment holds `VIBE_ENABLE_MCP=false` and the marks hold `mcp-narrowed`. (c) ac-vibe-local-only: a secure Vibe phase with `mcp.mode: local-only`; the environment holds `VIBE_ENABLE_MCP=false` and `VIBE_ENABLE_CONNECTORS=false`, and the marks hold `mcp-narrowed`.
- `tests/unit/security/mcpMarks.test.ts` (ac-codex-capability, marks part): `mcpMarksOf` for codex-cli, secure, `disabled`, with an argv as phax builds it but lacking `--ignore-user-config`, answers `["mcp-unenforced"]`. With `--ignore-user-config` it answers `[]`. Under `local-only` with the flag it answers `["mcp-narrowed"]`. For claude-code, unsafe, `disabled`, with an argv carrying no `--strict-mcp-config`, it answers `["mcp-unenforced"]`. Under `provider-default` it always answers `[]`.
- `tests/integration/securityStatusMcp.test.ts` (ac-codex-capability, status part): `phax security status --json` reports, for each provider, its MCP support per mode as `providers[].mcp: { disabled, "local-only", allowlist }`, each `enforced`, `narrowed` or `unsupported`. codex-cli: enforced, narrowed, enforced. claude-code: enforced, narrowed, enforced. mistral-vibe: enforced, narrowed, narrowed. These are the values of the spec's §6 table for secure sessions.
- `tests/unit/session/vibeConfinement.test.ts`. (a) ac-vibe-grep: `buildVibeFlags` for a secure phase session and for a read-only session gives a `VIBE_TOOLS` whose `grep` entry is exactly `{"allowlist":[],"outside_workdir":"deny"}`. `vibeConfigMismatch`, given an exported config whose `tools.grep.outside_workdir` is another value, answers a mismatch naming `tools.grep.outside_workdir`. (b) ac-vibe-local-only, refusal part: under `local-only`, `buildVibeFlags`' env holds both MCP variables at `false`, and `vibeConfigMismatch` with an exported config holding `enable_mcp: true` answers a mismatch.
- `tests/unit/security/reviewGit.test.ts` (ac-review-git): `resolveReviewSecurityPolicy` (the policy behind code review, compliance review, authoring, decide and revise sessions) answers no `agentCommands` entry equal to `git`, and any git entry is one of exactly `git log`, `git diff`, `git show`, `git status`, `git ls-files`, `git blame`. Do the same for the policies the review and authoring use cases hand to their sessions, through their exported entries if they expose one, otherwise through `resolveReviewSecurityPolicy` and `CODE_REVIEW_AGENT_COMMANDS`.
- Confirm each test fails on its assertion. For `mcpMarks.test.ts`, the stub's throw is the planned recognizable failure. Every other test must fail on a missing flag, a missing mark, a wrong env value or a wrong JSON field, never on a fixture or import error. Then mark it.

### Planned files to create

- `src/domain/security/mcpMarks.ts`
- `tests/helpers/recordingProviders.ts`
- `tests/integration/codexMcpSession.test.ts`
- `tests/integration/codexAllowlistRefused.test.ts`
- `tests/integration/mcpSessionMarks.test.ts`
- `tests/integration/securityStatusMcp.test.ts`
- `tests/unit/security/mcpMarks.test.ts`
- `tests/unit/session/vibeConfinement.test.ts`
- `tests/unit/security/reviewGit.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Boundary contracts

Tests consume: the `phax run` / `phax resume` entries with fake provider binaries recording argv and environment; security.json `marks`; `phax security status --json`; the domain builders `buildVibeFlags`, `vibeConfigMismatch` and `resolveReviewSecurityPolicy`; and the stubbed `mcpMarksOf` with the signature phase-08 keeps.

### Test strategy

- a Codex session under disabled or local-only is told --ignore-user-config and no MCP server — medium · example · recorded argv and security.json marks · acceptance · ac-codex-mcp-off
- a Codex session under allowlist loads exactly the allowlisted server, translated from its file — medium · example · recorded argv's one mcp_servers entry and marks · acceptance · ac-codex-allowlist
- a Codex session carries phax's settings and nothing of the user's config.toml, with CODEX_HOME unchanged — medium · example · recorded argv and environment · acceptance · ac-codex-own-settings
- a Codex allowlist entry that is not a local command is refused with exit 11 on run and on resume, changing nothing — medium · example · exit code, message naming file and server, absent run folder, byte-identical files · acceptance · ac-codex-allowlist-refused
- marks follow the told argv, and the status report gives MCP support per mode — small · table · expected marks per argv · status JSON per provider and mode · acceptance · ac-codex-capability
- an unsafe claude-code session under disabled is marked mcp-unenforced — medium · example · security.json marks · acceptance · ac-unsafe-mcp-marked
- a Vibe allowlist session turns MCP off and is marked narrowed — medium · example · recorded environment and security.json marks · acceptance · ac-vibe-allowlist-narrowed
- Vibe grep denies outside the working directories, and an exported config that loosens it is refused — small · example · VIBE_TOOLS grep entry · vibeConfigMismatch answer · acceptance · ac-vibe-grep
- Vibe local-only turns MCP and connectors off, is marked narrowed, and refuses enable_mcp true — medium · example · recorded environment · marks · vibeConfigMismatch answer · acceptance · ac-vibe-local-only
- no review, authoring, decide or revise policy grants a bare git — small · example · the six named git subcommands · acceptance · ac-review-git

### Implementation order

1. mcpMarksOf stub with its frozen signature
2. Recording provider fakes and the temporary CODEX_HOME
3. Codex session and allowlist refusal tests
4. Marks, status and Vibe tests
5. Review git test
6. Confirm assertion failures, then mark

### Excluded scope

- Any implementation beyond the throwing `mcpMarksOf` stub.
- Running a real codex or vibe CLI.
- Codex completions (`buildCodexCompletionArgs`), left unchanged by this run.

### Verification

The test command stays green with every new test marked. Unmarked, each fails on a missing flag, mark, env value or JSON field, or on the stub's not-implemented error, never on a fixture or import error.

### Expected handoff content

The stub's exact signature. The recording fakes' API and the file they record to. For each test, the assertion it fails on today. The exact `-c` value the allowlist test expects, so phase-08's translation matches it. Any deviation from the planned file lists, with the reason.

### Commit subject

`test(security): acceptance tests for provider MCP flags, marks and confinement`

### Commit body

Add frozen acceptance tests, marked as expected failures, for what each
provider is told: Codex --ignore-user-config with exactly the allowlisted
servers and phax's own settings, the allowlist refusal, marks derived from
the arguments, Vibe grep and local-only confinement, unsafe sessions marked,
no bare git, and per-mode MCP support in phax security status. Stub
mcpMarksOf for phase-08.

---

## phase-08 — Provider MCP flags and marks tell the truth {#phase-08-provider-flags}

**Recommended model:** claude-opus-5-5
**Recommended effort:** xhigh
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases. This phase builds a new Codex confinement surface and a TOML translation across the domain, adapters, preflight and records, on a security boundary.

Every session's MCP confinement is what its provider is told, and the record says so. Codex gets `--ignore-user-config` plus one `-c mcp_servers.<name>={…}` per allowlisted local server, and a server it cannot take is refused at preflight with exit 11. Vibe's grep is confined, and `local-only` loads no server. Review sessions get the six named git subcommands only. Marks are derived from what each session was told. The capability record and `phax security status` report per MCP mode.

### Detailed instructions

- Remove the expected-failure markers from `tests/integration/codexMcpSession.test.ts`, `tests/integration/codexAllowlistRefused.test.ts`, `tests/integration/mcpSessionMarks.test.ts`, `tests/integration/securityStatusMcp.test.ts`, `tests/unit/security/mcpMarks.test.ts`, `tests/unit/session/vibeConfinement.test.ts` and `tests/unit/security/reviewGit.test.ts`. That is the only change to them and to `tests/helpers/recordingProviders.ts`.
- Decode `mcp.allow` files at the boundary. Create `src/schemas/mcpAllowFile.ts`: an `mcpServers` map whose values are decoded either as a local server (`command` string; optional `args` string array; optional `env` string-to-string map; optional `type: "stdio"`; no other key) or as a server Codex cannot take (anything else, keeping its name for the message). Create `src/app/mcpAllowServers.ts`, which reads each `mcp.allow` file through the FileSystem port and decodes it.
- Codex flags in `src/domain/session/codexMcp.ts` (pure). `codexMcpFlags(mcpMode, servers)` answers `[]` for `provider-default`, `["--ignore-user-config"]` for `disabled` and `local-only`, and `["--ignore-user-config", "-c", "mcp_servers.<name>={command=<q>,args=[<q>,…],env={<qk>=<q>,…}}", …]` for `allowlist`, one pair per server in file order then name order. `<q>` is `JSON.stringify` of the string, and env keys are quoted the same way. A name outside `^[A-Za-z0-9_-]+$` is refused. Codex receives no `-c mcp_servers={}`. Splice the result into every Codex argv phax builds with a security policy: `buildCodexArgs` in `src/infra/providers/codexCli.ts`, for `codex exec` and `codex exec resume` alike, and for secure, unsafe and read-only sessions. Thread the decoded allowlisted servers to the adapter on `AgentRunOptions` (`src/ports/backend.ts`). Fix the comment in `src/domain/session/codexFlags.ts` that says no MCP flag exists. Leave `buildCodexCompletionArgs` unchanged.
- Codex allowlist preflight. Add a run preflight check in `src/app/runPreflight.ts`, beside `mcp-allow`, that runs for `phax run` and for every resume through the shared set. When `mcp.mode` is `allowlist` and any phase still to run (from `startIndex`) routes to codex-cli under the run's security filter, it decodes every `mcp.allow` file. It refuses with `SecurityPreflightError` (exit 11), naming the first file and server Codex cannot take, in the spec's wording: `Security preflight failed: <phase> routes to codex-cli under mcp.mode "allowlist", and server "<name>" of <file> is not a local command Codex can be given (only command, args and env are passed to Codex).` A clearing that passes carries the decoded servers for executePlan.
- Marks from what was told. Implement `mcpMarksOf` in `src/domain/security/mcpMarks.ts` without changing its signature. `provider-default` gives `[]`. Otherwise, read the told MCP part. Codex: `--ignore-user-config` present with no `mcp_servers.` entry gives `mcp-narrowed` under `local-only` and under `allowlist` with no server, and `[]` under `disabled`; under `allowlist` with the allowlisted entries present it gives `[]`; with the flag absent it gives `mcp-unenforced`. Claude Code: `--strict-mcp-config` present gives `mcp-narrowed` under `local-only`, `[]` under `disabled`, and `[]` under `allowlist` with `--mcp-config`; absent, it gives `mcp-unenforced` (an unsafe session). Vibe: `VIBE_ENABLE_MCP=false` gives `[]` under `disabled` and `mcp-narrowed` under `local-only` and `allowlist`; absent, it gives `mcp-unenforced`. Remove MCP from `evaluateProviderSecurity` in `src/domain/security/capabilities.ts`. Pass `mcpMarksOf`'s answer, computed from the same domain builders the adapters splice (`codexMcpFlags`, the Claude permission flags, `buildVibeFlags`' env), into `src/app/phasePosture.ts` (phase-06), so security.json records it for fresh and resumed sessions alike, in secure and unsafe mode.
- Capability record. Replace `mcpAllowlist` in `PROVIDER_SECURITY_CAPABILITIES` with a per-mode record `mcp: { disabled, "local-only", allowlist }` of `"enforced" | "narrowed" | "unsupported"` for secure sessions. Use exactly the spec's §6 table: codex-cli enforced, narrowed, enforced; claude-code enforced, narrowed, enforced; mistral-vibe enforced, narrowed, narrowed. Export it for the docs test. Update `src/app/securityStatus.ts` and `src/cli/definitions/security.ts`: the JSON answer carries `providers[].mcp` per mode, and the text table shows one column per mode. Keep `securityFilterFor` unchanged in effect.
- Vibe in `src/domain/session/vibeFlags.ts`. The grep tool entry of every secure or read-only `VIBE_TOOLS` gains `outside_workdir: "deny"`. `mcpEnv` turns MCP and connectors off for `local-only` as for `disabled` and `allowlist`. `vibeConfigMismatch` also refuses an exported config whose `tools.grep.outside_workdir` is not `deny`, and one with `enable_mcp: true` or `enable_connectors: true` when phax turned them off. Update the header comment.
- Review git. `resolveReviewSecurityPolicy` in `src/domain/security/resolveReviewPolicy.ts` grants `CODE_REVIEW_AGENT_COMMANDS` instead of `["git"]`. Check that authoring, decide, decideVerdicts and revise (`src/app/authorArtifact.ts`, `src/app/decideArtifact.ts`, `src/app/decideVerdicts.ts`, `src/app/reviseArtifact.ts`) never add a bare `git` to what they grant.
- In-phase tests: `tests/unit/session/codexMcp.test.ts`, a property over generated server names, commands, arguments and environment (fixed seed). Every generated string must survive `JSON.stringify` quoting as a TOML basic string. Check this by parsing the inline table back with a small hand-written TOML inline-table reader in the test, or with an exact expected-string table if no reader is practical. Invalid names are refused. `tests/unit/schemas/mcpAllowFile.test.ts`: fuzz arbitrary JSON into the decoder, which never crashes and refuses or classifies every value. Update `tests/unit/security/capabilities.test.ts`, `tests/unit/session/vibeFlags.test.ts`, `tests/unit/providers/codexCli.test.ts` and `tests/unit/security/resolveReviewPolicy.test.ts` for the new shapes.

### Planned files to create

- `src/schemas/mcpAllowFile.ts`
- `src/app/mcpAllowServers.ts`
- `src/domain/session/codexMcp.ts`
- `tests/unit/session/codexMcp.test.ts`
- `tests/unit/schemas/mcpAllowFile.test.ts`

### Planned files to edit

- `tests/integration/codexMcpSession.test.ts`
- `tests/integration/codexAllowlistRefused.test.ts`
- `tests/integration/mcpSessionMarks.test.ts`
- `tests/integration/securityStatusMcp.test.ts`
- `tests/unit/security/mcpMarks.test.ts`
- `tests/unit/session/vibeConfinement.test.ts`
- `tests/unit/security/reviewGit.test.ts`
- `src/domain/security/mcpMarks.ts`
- `src/domain/security/capabilities.ts`
- `src/domain/session/codexFlags.ts`
- `src/domain/session/vibeFlags.ts`
- `src/domain/security/resolveReviewPolicy.ts`
- `src/infra/providers/codexCli.ts`
- `src/ports/backend.ts`
- `src/app/runPreflight.ts`
- `src/app/executePlan.ts`
- `src/app/phasePosture.ts`
- `src/app/securityStatus.ts`
- `src/cli/definitions/security.ts`
- `tests/unit/security/capabilities.test.ts`
- `tests/unit/session/vibeFlags.test.ts`
- `tests/unit/providers/codexCli.test.ts`
- `tests/unit/security/resolveReviewPolicy.test.ts`

### Optional files that may be edited

- `src/domain/session/codex.ts`
- `src/domain/session/claudePermissionFlags.ts`
- `src/domain/security/types.ts`
- `src/domain/security/agentCommands.ts`
- `src/domain/errors.ts`
- `src/infra/providers/claudeCode.ts`
- `src/infra/providers/mistralVibe.ts`
- `src/infra/providers/dispatcher.ts`
- `src/infra/fakes/backend.ts`
- `src/app/authorArtifact.ts`
- `src/app/decideArtifact.ts`
- `src/app/decideVerdicts.ts`
- `src/app/reviseArtifact.ts`
- `src/app/reviewCode.ts`
- `src/app/reviewCompliance.ts`
- `src/app/resumePreflight.ts`
- `src/app/interactiveFiles.ts`
- `src/app/interactiveStop.ts`
- `src/app/closeStop.ts`
- `tests/unit/codexReadOnlyArgs.test.ts`
- `tests/unit/providers/mistralVibe.test.ts`
- `tests/unit/vibeExport.test.ts`
- `tests/unit/security/posture.test.ts`
- `tests/integration/preflightRefusalGoldens.test.ts`
- `tests/integration/runPreflightBeforeNaming.test.ts`

### Boundary contracts

`mcp.allow` files (external input) → `src/schemas/mcpAllowFile.ts` (decoder) → app `mcpAllowServers` (FileSystem port) → run preflight (refusal, exit 11) and `ClearedPlan` → executePlan → `AgentRunOptions` → Codex adapter. domain `codexMcpFlags` and `buildVibeFlags` / the Claude permission flags (producers) → provider adapters and `mcpMarksOf` (consumers): one told MCP part feeds both the process and the record. domain capability record (producer) → `phax security status` (app and cli) and phase-10's docs test (consumers): per-mode `enforced | narrowed | unsupported`.

### Test strategy

- every phase-07 acceptance test passes with its marker removed — medium · example · the frozen acceptance tests · in-phase
- every local server translates to a -c mcp_servers entry whose strings read back unchanged, and invalid names are refused — small · property · round-trip through a TOML inline-table read · fixed seed · in-phase · ac-codex-allowlist
- the mcp.allow decoder never crashes on arbitrary JSON and classifies or refuses every value — small · fuzz · typed result for every input · fixed seed · in-phase · ac-codex-allowlist-refused
- mcpMarksOf answers the expected marks for every provider, security mode, MCP mode and told part — small · table · expected marks per row · in-phase · ac-codex-capability
- the review policy grants exactly the six git subcommands — small · example · CODE_REVIEW_AGENT_COMMANDS · in-phase · ac-review-git

### Implementation order

1. mcp.allow decoder and its fuzz test
2. codexMcpFlags with its translation property
3. mcpMarksOf and the per-mode capability record
4. Codex adapter splicing and AgentRunOptions threading
5. Codex allowlist preflight check
6. Vibe grep, local-only env and config mismatch
7. Review policy git
8. phasePosture marks wiring and security status
9. Remove the acceptance markers

### Excluded scope

- Codex completions (`buildCodexCompletionArgs`): unchanged; phase-10 records the residual in NEXT_STEPS.md.
- Reading any provider's user configuration (~/.codex, ~/.vibe, ~/.claude).
- A declared-overrides key in providers.json (q-codex-user-settings decided documented-loss).
- docs/security.md and the other docs (phase-10).

### Verification

All seven acceptance test files pass unchanged apart from the removed markers. No Codex argv phax builds with a policy contains `mcp_servers={}`. A secure Claude Code session's argv is unchanged from before this phase. `phax security status` text and JSON both show the three MCP modes per provider.

### Expected handoff content

The exported names of `codexMcpFlags`, `mcpMarksOf`, the capability record's per-mode field, and the decoder in `src/schemas/mcpAllowFile.ts`. The new `phax security status --json` field shape (for docs/json-output.md). The preflight check's id and message. Confirmation that completions were left unchanged. Any deviation from the planned file lists, with the reason.

### Commit subject

`fix(security): tell providers the MCP policy and record what they were told`

### Commit body

Codex sessions under disabled, local-only and allowlist start with
--ignore-user-config, plus one -c mcp_servers.<name> per allowlisted local
server translated from its mcp.allow file. A server Codex cannot take is
refused at preflight with exit 11. Vibe grep denies outside the working
directories and local-only loads no server. Review sessions get the named git
subcommands only. security.json marks mcp-unenforced and mcp-narrowed from
the arguments each session was given, and phax security status reports MCP
support per mode.

---

## phase-09 — Resume lines, JSON answers, unsafe banner and plain hints {#phase-09-resume-surface}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases. This phase changes a normative JSON answer and the hint path across the CLI, domain and app layers.

`phax resume --dry-run` and `--yes` print the mode and priority they resume with, each with its source, and the JSON preview carries both. Resuming an unsafe run prints the unsafe banner `phax run` prints. Pause outcomes, retry hints and resume-instructions.md name the plain `phax resume <run> --yes`.

### Detailed instructions

- Move the unsafe banner out of `src/cli/definitions/run.ts` into `src/cli/unsafeBanner.ts` (export it), so both commands and phase-10's docs test use one text. `phax run`'s output must stay byte-identical.
- Resume lines in `src/cli/definitions/resume.ts`, rendered from the facts phase-04's cleared resume carries (no decision in the command file). After the `configuration:` line, on `--dry-run` and on `--yes`, print `security: <mode> (recorded at start, from <--security | phax.json security.profile>)` and `provider priority: <a → b> (recorded at start, from <--provider-priority | model-routing.json>)`, as in the spec's §6 examples. A priority replaced on this resume keeps phase-04's override line instead of a second priority line.
- JSON preview: the `preview` outcome gains `security: { mode, source }` and `providerPriority: { providers, source }`, exactly the spec's normative §6 shape. Add them to the answer schema in the resume definition, or wherever the preview outcome is declared.
- Unsafe banner on resume: when the resume would run `unsafe`, print the banner on stderr before the restarted phase starts, on `--dry-run` and on `--yes`. Under `--json` it goes out as `note` lines. A bare `phax resume <run>`, refused for want of `--yes` (exit 15), prints nothing else, so the banner comes after the confirmation check. A legacy run's exit-2 refusal (phase-02) stays ahead of all of this.
- Plain hints. Every resume command phax names is `phax resume <run> --yes` without `--provider-priority`, because the run remembers its priority. That covers `resumeRetryCommand` and its callers (`src/cli/definitions/runOutcome.ts`, `src/cli/definitions/resume.ts`, `src/cli/commands/sessionFailureOutput.ts`), the pause scenarios in `src/domain/whatsNext.ts`, and resume-instructions.md (`src/app/resumeInstructions.ts`, and the reducer command that writes it if it carries the flag). Remove the now-unused priority parameter end to end, so knip stays clean.
- `phax resume` keeps having no `--security` option. Add `tests/integration/resumeNoSecurityOption.test.ts` (ac-no-security-option): `phax resume <run> --yes --security unsafe` exits 64 with `error: unknown option '--security'` (a `refused` line under `--json`), and run-status.json is byte-identical.
- Tests: `tests/integration/resumePreviewRecorded.test.ts` (ac-preview-shows): a paused run that recorded secure from `flag` and `claude-code, codex-cli` from `flag`. The text preview holds the `security: secure` and `provider priority: claude-code → codex-cli` lines with their sources, and the `--json` preview outcome holds both objects. `tests/integration/resumeUnsafeBanner.test.ts` (ac-unsafe-banner): for a run that recorded `unsafe`, `--dry-run` and `--yes --json` print the banner (as note lines under `--json`), and a bare `phax resume <run>` exits 15 with nothing else printed. `tests/integration/pausePlainHints.test.ts` (ac-plain-hints): a run started with `--provider-priority claude-code` that pauses on a rate limit answers `phax run --json` with `resumeCommand: "phax resume <run> --yes"`, and resume-instructions.md names the same command. Reuse `tests/helpers/recordedRunFixture.ts` as it is.
- If a command's flags or help text change, regenerate `phax.usage.kdl` and the CLI reference with the package scripts the CONTRIBUTING guide names (`pnpm gen:usage-spec`, `pnpm docs:cli`). No flag is expected to change.

### Planned files to create

- `src/cli/unsafeBanner.ts`
- `tests/integration/resumePreviewRecorded.test.ts`
- `tests/integration/resumeUnsafeBanner.test.ts`
- `tests/integration/pausePlainHints.test.ts`
- `tests/integration/resumeNoSecurityOption.test.ts`

### Planned files to edit

- `src/cli/definitions/resume.ts`
- `src/cli/definitions/run.ts`
- `src/cli/definitions/runOutcome.ts`
- `src/cli/commands/sessionFailureOutput.ts`
- `src/domain/whatsNext.ts`
- `src/app/resumeInstructions.ts`

### Optional files that may be edited

- `src/domain/reducer.ts`
- `src/cli/definitions/program.ts`
- `src/app/resumePreflight.ts`
- `src/app/resumeCheck.ts`
- `src/app/runPreflight.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`
- `README.md`
- `tests/unit/cli/resume.test.ts`
- `tests/unit/reducer.test.ts`
- `tests/integration/rateLimit.test.ts`
- `tests/integration/networkPause.test.ts`
- `tests/integration/lifecycleCommandsJson.test.ts`
- `tests/integration/resume.test.ts`
- `tests/integration/stoppedRunCommands.test.ts`
- `tests/integration/heldStopCommands.test.ts`

### Boundary contracts

cli `resume.ts` (consumer) → app cleared resume (producer, phase-04): the effective mode and priority with their sources, which the command renders as lines, JSON preview fields and the banner. `phax resume --dry-run --json` (producer) → scripts and docs/json-output.md (consumers): the preview outcome's `security` and `providerPriority`. domain `whatsNext` / app `resumeInstructions` (producers) → pause outcomes and resume-instructions.md: the plain resume command.

### Test strategy

- the text preview names the mode and priority with their sources, and the JSON preview carries both — medium · example · preview lines and the JSON outcome fields · in-phase · ac-preview-shows
- a resume in unsafe mode prints phax run's banner on dry-run and yes, and nothing on a refused bare resume — medium · example · stderr and note lines · exit 15 with empty output · in-phase · ac-unsafe-banner
- pause outcomes and resume-instructions.md name the plain resume command — medium · example · resumeCommand field and the instructions file · in-phase · ac-plain-hints
- phax resume refuses --security with exit 64 and changes nothing — medium · example · exit code, error line, byte-identical run-status.json · in-phase · ac-no-security-option
- phax run's unsafe banner is byte-identical after the move — small · example · the banner text before the move · in-phase

### Implementation order

1. Move the unsafe banner to src/cli/unsafeBanner.ts
2. Preview and --yes lines with sources; JSON preview fields
3. Banner on resume after the confirmation check
4. Plain hints end to end, removing the unused priority parameter
5. Integration tests

### Excluded scope

- Showing the recorded values in `phax ls` or `phax session-info`.
- Any change to how the mode or priority is chosen (phase-04).
- Docs pages (phase-10).

### Verification

`phax resume <run> --dry-run` against a recorded run prints the two new lines after `configuration:`. The JSON preview validates against its answer schema with the two new fields. No string `--provider-priority` remains in any resume hint phax produces. `phax run --security unsafe` prints the same banner bytes as before.

### Expected handoff content

The location of the banner. The exact preview line formats and JSON field names, for docs/json-output.md and docs/security.md. Which hint call sites changed. Whether phax.usage.kdl or the CLI reference had to be regenerated. Any deviation from the planned file lists, with the reason.

### Commit subject

`feat(resume): show the recorded mode and priority, warn unsafe, plain hints`

### Commit body

phax resume --dry-run and --yes print the security mode and provider
priority they resume with and where each came from. The JSON preview carries
both. Resuming an unsafe run prints the banner phax run prints. Pause
outcomes, retry hints and resume-instructions.md name the plain
phax resume <run> --yes, since the run remembers its priority.

---

## phase-10 — Docs follow the code {#phase-10-docs}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium

docs/security.md, docs/upgrading.md, docs/json-output.md and docs/model-routing.md say what the code now does, and docs/upgrading.md states once that a run is finished with the release that started it. A test checks docs/security.md's capability table and unsafe banner against the code. NEXT_STEPS.md takes the probe's finding 4 and the completion residual, and ticks the two follow-ups this run closes. The Codex probe script is kept for a person to rerun.

### Detailed instructions

- docs/security.md. Replace the capability table's MCP column with one column per MCP mode (`disabled`, `local-only`, `allowlist`). Each cell is `enforced`, `narrowed (none)` or `unsupported`, from the code's capability record: codex-cli enforced, narrowed, enforced; claude-code enforced, narrowed, enforced; mistral-vibe enforced, narrowed, narrowed. Add the note that unsafe sessions read `unsupported` wherever their flags carry no MCP restriction. MCP modes list: `local-only` loads no server on any provider. Codex section: `--ignore-user-config`, which leaves out every other key of `$CODEX_HOME/config.toml` (profiles, model providers, any other setting) while sign-in still uses `CODEX_HOME`; `provider-default` is the mode that keeps them; allowlisted servers are passed one by one, and a server that is not a local command is refused with exit 11. Resume behaviour: the recorded mode and priority, the drift warning (a configuration saying `isolated` is drift, so a resume never runs isolated), the banner on resume, `--provider-priority` recorded, and security.json rewritten by resumed sessions. Marks: add `mcp-narrowed` and security.json version 5. Replace the unsafe banner block with the exact text of `src/cli/unsafeBanner.ts`. Use the spec's §11 example for the resume preview.
- Create `tests/unit/securityDocs.test.ts` (ac-capability-docs). It parses docs/security.md's capability table and compares every MCP cell with the code's capability record. It checks that the page states that a Codex session under `disabled`, `local-only` or `allowlist` leaves out the user's other Codex settings. It checks that the page's unsafe banner block equals the banner `src/cli/unsafeBanner.ts` exports. It reads the page from the repository with the test's file helpers and must not read any home directory.
- docs/upgrading.md, as the spec's §6 upgrading surface shows. In the 'Release by release' preamble, state the general rule once, kept apart from the exit-12 upgrade steps the preamble already names. A run is finished with the phax release that started it. A release that changes what a run's state must hold does not write the state of a run started by an earlier release: every command that would (`phax resume`, `phax reset-phase`, `phax archive`, …) refuses with exit 2 and names the run, while `phax ls` and the other reading commands still show it and `phax prune` still deletes it. In the open 0.47.0 section, open with 'Finish paused runs with 0.46': a run started before 0.47.0 is finished or archived with phax 0.46, or its plan is started again. Then: run-status's new fields and stamp; `--provider-priority` on resume now recorded; pause hints without the flag; Codex sessions under `disabled`, `local-only` and `allowlist` started with `--ignore-user-config`, and what that leaves out; allowlisted servers passed to Codex one by one, with an entry Codex cannot take refused; Vibe `local-only` loading none and grep confined; security.json version 5 with `mcp-narrowed`; a refused resume no longer failing the run; review sessions granted named git subcommands only.
- docs/json-output.md: the resume preview's `security` and `providerPriority`; the banner, drift warning and override line as `note` lines; the legacy refusal as one `error` line with exit 2, on every writer (`phax resume`, `phax reset-phase`, `phax archive`), ahead of exit 15; `phax security status --json`'s per-mode `mcp` field, as phase-08's handoff names it.
- docs/model-routing.md: `--provider-priority` on `phax run` and `phax resume` is recorded with the run, and a later plain resume keeps it. This replaces the 'that single invocation without writing any file' wording.
- NEXT_STEPS.md. Add to SEC-01: a worktree's `.codex/config.toml` loads under a trusted main repository whenever the user config loads, that is under `mcp.mode: "provider-default"` (the probe's finding 4, codex-cli 0.172.0, 2026-12-08). Add a follow-up: Codex completions (`buildCodexCompletionArgs`) carry no MCP mode and still load the user's MCP servers. Tick the two Small follow-ups this run closes: 'a run does not keep its --provider-priority' and 'a refused phax resume should leave the run as it was'.
- Create `spikes/codex-mcp-probe/probe.sh`. It holds the spec's §10 probe script verbatim (steps 1 to 4). Then come the `--ignore-user-config` runs (evidence 5 and 6): no marker under `codex exec --ignore-user-config`, in the repository and in the trusted worktree, also with `-c 'mcp_servers={}'`; and exactly `started allowed` with one `-c mcp_servers.fake_allowed={…}`. Last comes the `codex exec resume --ignore-user-config` acceptance check. Open it with a header comment: a person reruns it outside any phase whenever the supported codex-cli moves; it reads only what it creates, never ~/.codex, auth.json or a credential, with `OPENAI_API_KEY` and `CODEX_API_KEY` unset (`unset` them at its top); last run codex-cli 0.172.0 on 2026-12-08. Never run it in this phase.
- Keep the site build green: pages linked from the docs site keep their anchors, and any renamed heading has its inbound links updated.

### Planned files to create

- `tests/unit/securityDocs.test.ts`
- `spikes/codex-mcp-probe/probe.sh`

### Planned files to edit

- `docs/security.md`
- `docs/upgrading.md`
- `docs/json-output.md`
- `docs/model-routing.md`
- `NEXT_STEPS.md`

### Optional files that may be edited

- `README.md`
- `docs/cli/reference.md`
- `docs/state-machine.md`
- `docs/acceptance-phases.md`
- `tests/unit/site/links.test.ts`

### Boundary contracts

The code's capability record and `src/cli/unsafeBanner.ts` (producers) → docs/security.md (consumer), held in step by `tests/unit/securityDocs.test.ts`.

### Test strategy

- docs/security.md's MCP cells, its Codex settings sentence and its unsafe banner match the code — small · table · the capability record per provider and mode · the exported banner · in-phase · ac-capability-docs

### Implementation order

1. docs/security.md and its docs test
2. docs/upgrading.md (the general rule and the 0.47.0 section), docs/json-output.md, docs/model-routing.md
3. NEXT_STEPS.md
4. The probe script

### Excluded scope

- Running the probe script, or any real provider CLI.
- Any `src/` change: if the docs test reveals a code disagreement, report it in the handoff instead of changing the code.

### Verification

The docs test passes against the current code and fails if any table cell is changed by hand. The terminal site build renders the edited pages with no broken link. Every point of the spec's §10 docs list appears on the page it names, including the general rule in docs/upgrading.md's preamble.

### Expected handoff content

Each docs page edited, with its new sections. The docs test's parse rule for the table. The NEXT_STEPS.md entries added and ticked. Confirmation that the probe script was written but not run. Any deviation from the planned file lists, with the reason.

### Commit subject

`docs(security): document recorded run state and told MCP confinement`

### Commit body

docs/security.md's capability table now says, per MCP mode, what each
provider is told, and a test holds it and the unsafe banner to the code.
The upgrade guide states that a run is finished with the release that started
it, and 0.47.0 refuses to write older runs. JSON output and model routing
describe the recorded mode and priority, the legacy refusal, Codex's
--ignore-user-config and its loss, and security.json version 5. NEXT_STEPS
takes the worktree .codex finding into SEC-01 and the completion residual.
The Codex probe script is kept for a person to rerun.
