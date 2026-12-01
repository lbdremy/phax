---
status: Completed
source-spec: docs/specs/2611301942-preflight-proofs.md
completes-spec: true
approved:
  date: 2026-12-01
  baseline: 0b4abc9
---
# Preflight proofs

A use case's preflight becomes an app function that returns a proof: a brand over the checked value, minted only by `definePreflight` in `src/app/proof.ts`, after the check succeeds. The use case takes the proof in place of the raw value, so calling it without its preflight does not compile, from the CLI, the planned desktop app or a test. The plan follows the spec's §10 migration order. (1) The usable home: the command library's program preflight slot returns a value to the command's run (a library gain with its conformance case), `checkPhaxHome` returns a `UsableHome`, every app function that reads or writes under the home requires it, and `phaxHomeOfRun` goes. (2) The shared run preflight set returns a `ClearedPlan` that `executePlan` requires, and `executePlan` runs no preflight itself. `prepareRunBranch` loses its second clean-tree check, and a resume refuses a routing configuration it cannot load. (3) The fresh-run clearance (staleness, short name and declared gate profile move out of the run definition) and the resume preflight (`ResumableRun`, which carries the resume decision).

Before any code moves, phase-01 records every run and resume refusal as it reads today (stderr, exit code, --json line kind). Two acceptance phases freeze the behaviour the migration must reach: the usable home (phase-03, passed by phase-04), then the single clearing of a fresh run and the resume's routing refusal (phase-06, passed by phase-07). An interactive phase (phase-05) lets a person review the proof pattern that phases 07–09 repeat. Every test reaches a proof only by calling the real preflight with fake adapters. No test reads ~/.phax, a real credential store, ~/.claude, ~/.codex, ~/.vibe or the global git config.

The architectural guards, `lint-baseline.json` and `knip-baseline.json` are the operator's. No phase edits them. The rules and baseline entries the operator handles are listed under Technical arbitrations.

## Gate profile

`standard`

## Required commands

- (none)

No new command: every gate step and every command a phase runs is a `pnpm` script the repository already defines.

## Technical arbitrations

- Proof modules (the registry the operator's guard names, one `definePreflight<P>` call per proof, in its module): `UsableHome` in `src/app/phaxHome.ts` (phase-04); `ClearedPlan` in `src/app/runPreflight.ts` (phase-07); `FreshRunClearance` in `src/app/runPreflight.ts` (phase-08); `ResumableRun` in `src/app/resumePreflight.ts` (phase-09). The rules the operator writes in `tests/unit/architecturalGuards*.test.ts` after the run: (1) `Brand.nominal`, `Brand.make` and `Brand.check` applied to a proof type appear only in `src/app/proof.ts`; (2) `definePreflight<P>` is called only in P's registered module above, exactly once; (3) no persisted schema module (`src/schemas/**`) names a proof type. With these rules, `ac-forge-audit` and `ac-persist-audit` are proven by the operator's guard, and `ac-cast-lint` by the active `typescript/no-unsafe-type-assertion` rule. No phase writes a test for these three criteria, and no baseline entry may accept an assertion to a proof type.
- Baselines the operator may lift before the run, because a phase is likely to remove the diagnostic and `pnpm lint` / `pnpm knip` fail on a stale entry. lint-baseline.json: `src/cli/commandLibrary/contract/define.ts` no-unsafe-type-assertion ×2 and `src/cli/commandLibrary/commander/run.ts` ×5 and `src/cli/commandLibrary/contract/conformance/cases.ts` ×4 (phase-02); `src/app/executePlan.ts` no-unsafe-type-assertion ×11 and `src/app/runPreflight.ts` consistent-return ×4 (phases 07–08); `src/cli/definitions/run.ts` no-unsafe-type-assertion ×4 (phase-08); `src/cli/definitions/resume.ts` no-unsafe-type-assertion ×1 (phases 07, 09). knip-baseline.json: the `src/app/runPreflight.ts` entries `RUN_PREFLIGHT_CHECKS`, `mcpAllowlistPreflight`, `FreshRunPreflightStep`, `RunPreflightCheck`, `RunPreflightRefusal` (phases 07–09 rewrite that module). A phase that removes a baselined diagnostic or export says so in its handoff, naming the entry.
- Proof shape and minting (settled by the spec, q-proof-shape): a proof is `T & Brand.Brand<"Name">` over the checked value. `definePreflight<P>()(check)` runs the check and brands its success with `Brand.nominal<P>()` (effect 4.1.4). Nowhere is there an `as` to a proof type, nor a test factory that builds a proof.
- The slot's value on the run context: its own key, `preflight`, present only when the program's preflight ran (absent for a free command and for a program without a preflight). phax's definitions read it through one helper in `src/cli/definitions/shared.ts` that turns an absent value into a defect, never reached because the only free command, `completions`, reads no home. Loss accepted: the absence is checked at runtime, not by the type; typing free-ness per command would thread command words through the library's types.
- The routing load moves into the shared run preflight set (`runPreflights` loads the routing table and the provider catalog from the `UsableHome`, applying the provider-priority override, as its first step). The cleared plan therefore states a routing it loaded itself, never one handed in. Fresh run and resume share one refusal path (`Failed to load routing config: <reason>`, exit 2). The fresh run's order is unchanged: skill-edit consent over every phase, then routing, then the ten checks. Loss accepted: unit tests of `runPreflights` must provide a home (a fake FileSystem) rather than pass a routing value.
- The fresh run's plan checks (staleness, short-name match and validity, declared gate profile) become one exported app function, `runnablePlanChecks`. `freshRunPreflight` calls it as its first step, and the `--dry-run` path calls it alone, so a dry run still refuses on them before printing its report, as today. Loss accepted: the dry run's refusals come from an app function that returns no proof, since a dry run is not a migrated use case.
- The staleness check keeps reading through the FileSystem port rooted at the repository it gates (the process repository for a linked plan). The fresh-run preflight's input carries that rooted FileSystem layer as a `Layer.Layer<FileSystem>` value built by the CLI, and the preflight provides it to the staleness read only. Loss accepted: one preflight input is a layer rather than plain data.
- The resume preflight is one app function, `resumePreflight`, returning `ResumableRun`. The located run (from `resolveRunRef`) is an unbranded field inside it, with no `LocatedRun` proof in this plan. Loss accepted: the later migrations of reset-phase, enter-phase, the session commands, archive, review, publish and finding introduce the `LocatedRun` proof themselves. Reading plan.md, decoding the run id and running the shared set from the next phase stay a second app step (`clearResumedRun`), taken only with --yes, as today.
- The resume's progress lines (`Skipping <phase> (produced no changes).`, `would resume from …`) are said by the CLI after `resumePreflight` returns. A refusal that comes after the decision (recorded gate profile, --skip-acceptance, plan error) on a run with skipped phases is no longer preceded by its `Skipping` lines. Loss accepted: those progress lines are not part of a refusal's text, exit or line kind, and the goldens record runs with no skipped phase.
- `prepareRunBranch` loses its second clean-tree check and its `allowDirty` parameter (q-defence: trust). `executePlan` loses `allowDirty`, `routing`, `providerConfig`, `gateProfileId`, `startIndex`, `plan` and `planMd`, and takes them from the `ClearedPlan` instead. The run's identity (short name, branch) stays an `executePlan` input, because a fresh run may bump the short name after the plan is cleared.
- The golden refusal tests and the frozen-in-place regression tests that phase-01 writes are ordinary tests (they pass on today's code, so they cannot carry an expected-failure marker). Later phases keep them unchanged: an edit to them shows up as a file-plan deviation.

## Arbitrated questions

### q-resume-io-allowlist — Phase-09 moves resume's last direct reads (run-status.json, publication.json, plan.md) into the app, so `src/cli/definitions/resume.ts` stops importing `node:fs`. The operator's direct-I/O guard keeps its allowlist honest, so it then fails on the stale `src/cli/definitions/resume.ts` entry. Removing the entry before the run instead fails phases 01–08, where resume.ts still reads directly. How does the run get past it?

- operator-relax — Before the run, the operator makes the guard tolerate resume.ts's entry whether or not it still imports Node I/O (excluded from the honesty check), and removes the entry after the run — abandons: the honesty check on that one allowlist entry for the run's duration: a stale resume.ts entry passes the guard until the operator removes it
- keep-plan-md-read — Phase-09 leaves the --yes-only plan.md read (`Cannot read plan.md at …`, exit 2) in resume.ts through node:fs, so the entry stays honest — abandons: §5.3 for that one check: a CLI definition keeps a check on the world, and the desktop app would have to copy the plan.md read
- hold-and-edit — The operator runs with `--hold phase-08` and, at the stop, updates the guard so that phase-09 runs against an allowlist without resume.ts — abandons: an unattended run, and a guard edit made inside a run's review stop rather than as the operator's own reviewed commit

Recommendation: operator-relax — The guard is the operator's, and the migration's end state is resume.ts with no direct I/O, which is the honest allowlist. Relaxing one entry's honesty for the run's duration keeps every phase gate-verifiable without bending §5.3. The operator closes it with a one-line removal after the run.

Decision: operator-relax — by operator (Rémy Loubradou), 2026-12-01
Why: The guard is the operator's, and the migration's end state is resume.ts with no direct I/O, which is the honest allowlist. Relaxing one entry's honesty for the run's duration keeps every phase gate-verifiable without bending §5.3. The operator closes it with a one-line removal after the run. Advocate: The strongest case for hold-and-edit: the allowlist's honesty check is never loosened, since the entry is removed at the very point where resume.ts stops reading directly, with no cleanup left to remember after the run. Principles: E0, C3, C4. Reversibility: cheap. Revised: none. Phase: phase-09.

## Decision log

- 2026-12-01 q-resume-io-allowlist decided operator-relax — operator (Rémy Loubradou)

---

## phase-01 — Record the run and resume refusal goldens {#phase-01-refusal-goldens}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief sets claude-opus-5-5 as this plan's default phase model.

Freeze, before any code moves, how every preflight refusal of `phax run` and `phax resume` reads today: its stderr, its exit code and, under --json, its line kind. Also freeze that a refused fresh run leaves nothing behind and asks nothing. Every later phase must keep these tests green, unedited.

### Detailed instructions

- Write `tests/integration/preflightRefusalGoldens.test.ts`. It drives phax's whole program through the runner (`runner.run(makePhaxProgram(), memoryIo(...))` as `tests/integration/injectedEnvironment.test.ts` does, or `phaxCall` from `tests/helpers/runnerCall.ts` when it accepts the call's env). Each case runs in a temporary git repository (reuse `tests/integration/helpers/preflightRepo.ts` and `tests/helpers/tempGit.ts`) with `PHAX_HOME` naming a temporary home handed through the runner's `Io` env, never the process environment.
- Do not `vi.mock` `src/app/loadRouting.js`: the routing case needs the real loader reading a `model-routing.json` that does not decode under the temporary home. A valid home serves the defaults when it holds no routing file. Keep every provider CLI unreachable as `tests/integration/runPreflightBeforeNaming.test.ts` does (its `vi.mock` of the backend/provider modules). The plans used must extract deterministically (well-formed plan.md, no model call).
- Cases, each run twice, without and with `--json`: (a) the shared set under `phax run`: required commands (exit 11), skill-edit consent (11), mcp.allow (11), records destination (11), phase models (11, `Model preflight failed: …`), phase sections (11), assignment bounds (11), acceptance phases (11), interactive phases (11). (b) The fresh run: plan staleness (an Approved plan under docs/plans/ whose approval no longer matches: reuse an existing staleness fixture, `grep -r PlanStaleError tests/`), short-name mismatch (2), invalid short name (2), declared gate profile undefined (2), routing load (`Failed to load routing config: <reason>`, 2), hold (`Hold preflight failed`, 11), dirty tree (3). (c) The resume: run not found (1), unreadable run-status.json (2), recorded gate profile missing (2), recorded gate profile undefined (2), --skip-acceptance at a phase outside any acceptance pair (1), and one shared-set refusal on `phax resume <run> --yes` (a phase model removed from the catalog after the run started, exit 11). Build each resume fixture run with no skipped phase.
- For each case assert, as literal expected values written in the test: the exact stderr text (normalize temporary paths to placeholders), the exit code, and under --json the refused/error line's kind (and its tag or exit field where the line carries one). Obtain the expected values by running the current code once, then write them in by hand. Never use `toMatchSnapshot` (a later phase could update a snapshot with `-u`).
- Write `tests/integration/freshRunRefusalLeavesNothing.test.ts`. It sets up a plan whose phase-02 names a model absent from the provider catalog, with stdin closed (the `Io`'s stdin is not a terminal and yields nothing) and runs `phax run --plan <plan>`. It asserts exit 11, stderr starting `phax run failed: Model preflight failed: 1 phase(s) have invalid model configuration.`, no prompt written, and no run folder, registry entry, branch `phax/<slug>`, lock or semantic.jsonl left behind.
- Touch no file under `src/`: this phase records behaviour, it does not change it. If a case turns out unreachable on today's code (for example the shared set's own gate-profile check, which the run definition's declared-profile check shadows), leave it out and name it in the handoff.

### Planned files to create

- `tests/integration/preflightRefusalGoldens.test.ts`
- `tests/integration/freshRunRefusalLeavesNothing.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- `tests/integration/helpers/preflightRepo.ts`
- `tests/helpers/runnerCall.ts`

### Test strategy

- every refusal of the shared set, the fresh run and the resume keeps its stderr text, exit code and --json line kind — medium · table · literal stderr, exit and line kind recorded from today's code · in-phase · ac-refusals-golden
- a fresh run refused by the model preflight exits 11 with today's sentence, prompts nothing and leaves no run folder, registry entry, branch, lock or semantic.jsonl — medium · example · exit code, stderr prefix and the absence of each artefact on disk and in git · in-phase · ac-fresh-refusal

### Implementation order

1. Fixture helpers: temporary repository, temporary PHAX_HOME, plan builders per case
2. Fresh-run cases, then shared-set cases, then resume cases
3. The leaves-nothing test

### Excluded scope

- Any change under src/
- Recording the resume's routing fallback, which phase-07 changes on purpose
- Tests for the operator's guards and lint rules

### Verification

Both new test files pass against the unchanged source tree, with and without --json for every case, and no test reads the real ~/.phax (the setup guard `tests/setup/phaxHomeGuard.ts` stays silent).

### Expected handoff content

The list of recorded cases with their exit codes, any case left out with the reason, how the temporary PHAX_HOME reaches the runner, and the note that later phases must keep both files unedited.

### Commit subject

`test(preflight): record run and resume refusal goldens`

### Commit body

Record every preflight refusal of phax run and phax resume as it reads today: stderr, exit code and the --json line kind, for the shared set, the fresh run's checks and the resume's checks. Add the regression that a fresh run refused by the model preflight prompts nothing and leaves no run folder, registry entry, branch, lock or telemetry file. These tests guard the preflight-proofs migration.

---

## phase-02 — Program preflight's value reaches the command's run {#phase-02-preflight-slot-value}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief sets claude-opus-5-5 as this plan's default; high effort because the type parameter must thread through the library's public types without an assertion.

The command library's program preflight can return a value, and the runner hands it unchanged to the command's run as `preflight` on the run context. A free command and a program without a preflight hand none. This is a library gain with its conformance case, and the library knows nothing of what the value means.

### Detailed instructions

- In `src/cli/commandLibrary/contract/command.ts`, give `Program` a type parameter `P` for the preflight's success value (`preflight?: (call: PreflightCall) => Effect.Effect<P, PreflightRefused, R>`). Add `preflight?: P` to `RunContext`, documented as a gain carried for upstream in the file's style: present only when the program's preflight ran for this call, absent for a free command (`envFree`) and for a program that declares no preflight.
- Thread `P` through `CommandDef`, `Command`, `Group`, `Services`-like helpers and `defineProgram` / `defineCommand` in `src/cli/commandLibrary/contract/define.ts`, so that a command can type the `preflight` it is handed and `defineProgram` refuses, by its types, a command whose expected `P` the program's preflight does not produce. Two goals: phax's program and every existing definition compile unchanged in this phase (a default `P` that existing definitions satisfy), and a later phase can type `preflight` as a specific value in every phax definition without an `as`. A curried binder (for example `defineCommandFor<P>()` returning a `defineCommand` with `P` fixed) is one way to reach that. Choose the shape and document it.
- In `src/cli/commandLibrary/commander/run.ts` (`preflightThen` and the code that builds the run context), keep the preflight's success value and set it on the run context as received, without reading it. Skip it when the command is free or the program has no preflight. Order is unchanged: sources decoded, preflight, notice, prompts refusal, check, run.
- Add the conformance case `program.preflight-value` to `src/cli/commandLibrary/contract/conformance/cases.ts`, next to `program.preflight-order`. Use a program whose preflight succeeds with a value V (an object), a command whose run answers what it was handed as `preflight`, and a free command whose run answers whether it was handed a `preflight` key. Assert that the first answers V (the same reference or an equal value, as the case can observe), that the free command's preflight is never asked and that its run has no `preflight` key. Register the case wherever cases are listed (suite, report).
- Keep phax's program (`src/cli/definitions/program.ts`) behaving exactly as today. Its preflight may keep returning void in this phase.
- Do not add any `as` to the library. Where a `P` default or variance needs care, prefer a type-level helper over an assertion. If an existing baselined assertion in define.ts, run.ts or cases.ts disappears, say so in the handoff.

### Planned files to create

- (none)

### Planned files to edit

- `src/cli/commandLibrary/contract/command.ts`
- `src/cli/commandLibrary/contract/define.ts`
- `src/cli/commandLibrary/commander/run.ts`
- `src/cli/commandLibrary/contract/conformance/cases.ts`

### Optional files that may be edited

- `src/cli/commandLibrary/contract/index.ts`
- `src/cli/commandLibrary/contract/conformance/suite.ts`
- `src/cli/commandLibrary/contract/conformance/index.ts`
- `src/cli/commandLibrary/contract/conformanceReport.ts`
- `src/cli/definitions/program.ts`
- `tests/unit/commandLibrary/conformance.test.ts`
- `tests/unit/commandLibrary/conformanceEnvironment.test.ts`
- `tests/type/commandLibrarySamples.ts`

### Boundary contracts

Producer: the command library's runner. Consumer: any program's commands (phax's definitions from phase-04). Contract: the value the program's preflight succeeded with reaches `RunContext.preflight` unchanged, and is absent when no preflight ran. The library never inspects the value.

### Test strategy

- a program preflight's value V reaches the command's run as handed, and a free command's run is handed no preflight value while its preflight is never asked — small · example · the run's answer equals V; the free run's context has no preflight key; the preflight call log is empty · in-phase · ac-slot-conformance
- a command typed for a preflight value the program does not produce is refused by the types — small · example · a @ts-expect-error that holds under pnpm test:type · in-phase

### Implementation order

1. Contract types (command.ts), then define.ts
2. Runner (commander/run.ts)
3. Conformance case and its registration
4. Type-level sample

### Excluded scope

- Any phax-specific use of the value (phase-04)
- Changing the order or rendering of the preflight's refusal
- The command check slot's signature

### Verification

The new conformance case passes against the commander runner. Every existing conformance case still passes. `phax validate` and `phax completions` behave as before when run through the program.

### Expected handoff content

The exact type shape chosen (where `P` lives, how a command fixes it, the binder's name and module), how a free command's absence is represented, the new case id, and any baselined lint diagnostic that disappeared.

### Commit subject

`feat(command-library): hand the program preflight's value to run`

### Commit body

The program's preflight may now succeed with a value, which the runner hands unchanged to the command's run as `preflight` on the run context. A free command, or a program without a preflight, is handed none. The library carries the value without reading it. Covered by the conformance case program.preflight-value.

---

## phase-03 — Acceptance tests for the usable home {#phase-03-usable-home-acceptance}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief sets claude-opus-5-5 as this plan's default phase model.
**Acceptance phase:** passed by phase-04
**Acceptance test files:** `tests/unit/usableHome.test.ts`

Freeze, before the migration, what the home check must return: a usable home for the default home (with no disk read), for an existing directory and for an absent path.

### Detailed instructions

- Write `tests/unit/usableHome.test.ts` with three tests, each marked with vitest's expected-failure marker (`it.fails`), with distinct titles and none skipped.
- Each test builds the home with `phaxHomeOf(env, userHome)` from `src/app/phaxHome.ts` (a fixed `userHome` such as `/u`), calls `checkPhaxHome(home)` and runs it with a FileSystem layer that records every `entryKind` call. Use the repository's fake FileSystem under `src/infra/fakes/` when one exists, wrapped to record calls. Otherwise write a recording layer in the test that implements the `FileSystem` port without any `as`.
- Test 1, default home: env without PHAX_HOME. The success value equals `{ path: "/u/.phax", from: "default" }` and `entryKind` was never called. Test 2, PHAX_HOME naming an existing directory D (the fake reports `directory`): the success value equals `{ path: D, from: "PHAX_HOME" }`. Test 3, PHAX_HOME naming an absent path A: the success value equals `{ path: A, from: "PHAX_HOME" }`.
- Assert on the success value with `toEqual` (a brand adds no runtime field). Today `checkPhaxHome` succeeds with `undefined`, so each test fails on its value assertion, not on a missing module or type: the file must typecheck against today's `checkPhaxHome(home: PhaxHome)` and against phase-04's preflight of the same call shape.
- The refusal of an existing file F is already covered by `tests/unit/phaxHome.test.ts` and passes today, so it is not an acceptance test here. Do not edit that file.

### Planned files to create

- `tests/unit/usableHome.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Boundary contracts

Consumer: these tests. Producer: `checkPhaxHome` in `src/app/phaxHome.ts`, entered through its stable call `checkPhaxHome(phaxHomeOf(env, userHome))` over the FileSystem port.

### Test strategy

- the home check succeeds with a usable home of the checked path and origin for the default home (no entryKind call), an existing directory and an absent path — small · table · the expected { path, from } record and the recorded entryKind calls · acceptance · ac-home-proof

### Implementation order

1. Recording FileSystem layer
2. The three marked tests

### Excluded scope

- Any change under src/
- The file refusal case (already covered and green)

### Verification

With the markers in place the file passes. Removing a marker locally makes that test fail on its toEqual assertion, not on a type or import error.

### Expected handoff content

The test titles, the fake FileSystem used and how it records calls, and confirmation that each test failed on its assertion before being marked.

### Commit subject

`test(home): add acceptance tests for the usable home`

### Commit body

Freeze what checkPhaxHome must return once it yields a proof: a usable home for the default home without a disk read, for an existing directory and for an absent path. Marked as expected failures until phase-04 makes the home check return its proof.

---

## phase-04 — definePreflight and the usable home {#phase-04-usable-home}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief sets claude-opus-5-5 as this plan's default; high effort because the change crosses the library, every command definition and some twenty app functions at once.

Proofs become real. `definePreflight` in `src/app/proof.ts` is the one mint, and `checkPhaxHome` returns a `UsableHome` minted through it. phax's program preflight hands that home to every command's run, and every app function that reads or writes under the home requires it. A hand-built `{ path, from }` no longer typechecks where a home is read, and `phaxHomeOfRun` is gone.

### Detailed instructions

- Create `src/app/proof.ts`. `definePreflight<P extends Brand.Brand<any>>()` returns a function that takes `check: (input: I) => Effect.Effect<Brand.Unbranded<P>, E, R>` and returns `(input: I) => Effect.Effect<P, E, R>`. That preflight runs the check first, then brands its success with `Brand.nominal<P>()` (effect 4.1.4: check the exact `Brand` API in `node_modules/effect`). On failure it fails with the check's own error and brands nothing. Export only what production code imports (knip runs in `--production --strict`). Document the module as the only place a proof is minted.
- Unit-test it in `tests/unit/proof.test.ts` with a test-only brand declared in the test (`type TestProof = { n: number } & Brand.Brand<"TestProof">`). The check records its calls and accepts or refuses by input. The accepted call runs the check once and returns its value as the branded value. The refused call fails with the check's own error and yields no value.
- In `src/app/phaxHome.ts`, declare `export type UsableHome = PhaxHome & Brand.Brand<"UsableHome">` and redefine `export const checkPhaxHome = definePreflight<UsableHome>()((home: PhaxHome) => …)`, its check returning the home it checked (the default home still not read, the symlink walk unchanged). This is the only `definePreflight<UsableHome>` call.
- In `src/cli/definitions/program.ts`, the program preflight now succeeds with `checkPhaxHome(phaxHomeOf(call.env))`'s `UsableHome`. Its refusal mapping (source env, path PHAX_HOME, exit 2) is unchanged. Use phase-02's library shape so that phax's commands are typed for a `UsableHome` preflight value.
- In `src/cli/definitions/shared.ts`, remove `phaxHomeOfRun`. Add one helper that reads the run context's `preflight` and returns the `UsableHome`, turning an absent value into a defect (`Effect.die` with a sentence naming the command). This branch is never reached, because only `completions` is free. Change `configured(home)` to take a `UsableHome`.
- Change every app function that reads or writes a file under the home to take `UsableHome` instead of `PhaxHome`, with no overload and no optional raw parameter: `loadConfig` and `describeConfigSources` (`src/app/loadConfig.ts`), `loadModelRouting`, `loadProviderConfig`, `readProviderConfigFile` (`src/app/loadRouting.ts`), `effectiveStateRoot` (`src/app/projectContext.ts`), `executePlan`, `publishRun`, `findingFix`, `findingList`, `findingPost`, `findingSettle`, `lintPlan`, `estimatePlan`, `reviewEntry`, `initWizard`, `providerSetup`, `assignmentBoundFindings` (`src/app/assignmentBounds.ts`), `freshRunPreflight`'s input (`src/app/runPreflight.ts`). Also change `loadTelemetryConfig` (`src/app/loadTelemetryConfig.ts`) to take the `UsableHome` and compute `telemetry.json` itself, updating its callers (`src/cli/commands/runLayers.ts`, run.ts, resume.ts). Domain helpers over `PhaxHome` (`phaxHomeFile`, the notice) keep `PhaxHome`: a `UsableHome` is one.
- In every definition under `src/cli/definitions/` that called `phaxHomeOfRun(programEnv)`, take the home from the run context through the shared helper instead, and type internal helpers (`resolveTarget`, `listRuns`, `reviewConfigured`, `loadConfigs`, the `home` fields of call records) as `UsableHome`.
- Tests: change every test that hands a literal `{ path, from }` home to an app function so that it obtains its home by calling the real `checkPhaxHome` over a fake or temporary-directory FileSystem (a shared helper in `tests/helpers/testHome.ts` may run it). No helper builds a `UsableHome` any other way. Remove the markers from `tests/unit/usableHome.test.ts`, which is the only change to that file.
- Add `tests/type/usableHome.ts`. It calls `loadModelRouting`, `loadProviderConfig` and `loadConfig` with an object literal `{ path: "/tmp/h", from: "PHAX_HOME" }`, each under `// @ts-expect-error`, then with the value `checkPhaxHome` returned (yielded inside an `Effect.gen`), which typechecks.
- Add `tests/integration/homeCheckedOnce.test.ts`: `PHAX_HOME` names a temporary directory B, and `makePhaxProgram({ fileSystemLayer })` gets a layer wrapping the Node filesystem that counts `entryKind` calls on B. `phax validate --json` runs through the runner from a temporary repository, then the test asserts that the answer's home is `{ "path": B, "from": "PHAX_HOME" }` and that `entryKind` was called on B exactly once.
- No `as` to `UsableHome` anywhere, in src or tests. Keep the operator's guard on the one home resolution point (`src/app/phaxHome.ts`) satisfied: no new module builds a home.

### Planned files to create

- `src/app/proof.ts`
- `tests/unit/proof.test.ts`
- `tests/type/usableHome.ts`
- `tests/integration/homeCheckedOnce.test.ts`

### Planned files to edit

- `tests/unit/usableHome.test.ts`
- `src/app/phaxHome.ts`
- `src/cli/definitions/program.ts`
- `src/cli/definitions/shared.ts`
- `src/app/loadConfig.ts`
- `src/app/loadRouting.ts`
- `src/app/loadTelemetryConfig.ts`
- `src/app/projectContext.ts`
- `src/app/executePlan.ts`
- `src/app/publishRun.ts`
- `src/app/findingFix.ts`
- `src/app/findingList.ts`
- `src/app/findingPost.ts`
- `src/app/findingSettle.ts`
- `src/app/lintPlan.ts`
- `src/app/estimatePlan.ts`
- `src/app/reviewEntry.ts`
- `src/app/initWizard.ts`
- `src/app/providerSetup.ts`
- `src/app/assignmentBounds.ts`
- `src/app/runPreflight.ts`
- `src/cli/commands/runLayers.ts`
- `src/cli/definitions/validate.ts`
- `src/cli/definitions/unlock.ts`
- `src/cli/definitions/sessions.ts`
- `src/cli/definitions/sessionInfo.ts`
- `src/cli/definitions/security.ts`
- `src/cli/definitions/run.ts`
- `src/cli/definitions/review.ts`
- `src/cli/definitions/resume.ts`
- `src/cli/definitions/resetPhase.ts`
- `src/cli/definitions/report.ts`
- `src/cli/definitions/recordsExplain.ts`
- `src/cli/definitions/records.ts`
- `src/cli/definitions/publishPr.ts`
- `src/cli/definitions/prune.ts`
- `src/cli/definitions/plansStatus.ts`
- `src/cli/definitions/plansOverview.ts`
- `src/cli/definitions/plansOverlap.ts`
- `src/cli/definitions/plansLint.ts`
- `src/cli/definitions/plansEstimate.ts`
- `src/cli/definitions/path.ts`
- `src/cli/definitions/ls.ts`
- `src/cli/definitions/init.ts`
- `src/cli/definitions/finding.ts`
- `src/cli/definitions/cost.ts`
- `src/cli/definitions/brief.ts`
- `src/cli/definitions/artifactRevise.ts`
- `src/cli/definitions/artifactNew.ts`
- `src/cli/definitions/artifactMigrations.ts`
- `src/cli/definitions/artifactDecide.ts`
- `src/cli/definitions/archive.ts`
- `src/cli/definitions/architecture.ts`
- `src/cli/definitions/agent.ts`
- `src/cli/definitions/adjustPlan.ts`
- `tests/unit/phaxHome.test.ts`

### Optional files that may be edited

- `src/domain/phaxHome.ts`
- `src/cli/main.ts`
- `tests/helpers/testHome.ts`
- `tests/helpers/isolatePhaxHome.ts`
- `tests/e2e/helpers/operatorPhaxHome.ts`
- `tests/fixtures/findings/fateRunRepo.ts`
- `tests/fixtures/findings/findingRunRepo.ts`
- `tests/fixtures/run/runCommandsRepo.ts`
- `tests/integration/agentGroupJson.test.ts`
- `tests/integration/complianceReviewRecord.test.ts`
- `tests/integration/e2eTempHome.test.ts`
- `tests/integration/findingLanded.test.ts`
- `tests/integration/injectedEnvironment.test.ts`
- `tests/integration/loadConfigLayers.test.ts`
- `tests/integration/partialCommandsConfig.test.ts`
- `tests/integration/repoRootedCli.test.ts`
- `tests/integration/resume.test.ts`
- `tests/integration/resumePreflightRechecks.test.ts`
- `tests/integration/runPreflightBeforeNaming.test.ts`
- `tests/integration/validateHome.test.ts`
- `tests/integration/vibeInstallerRemoved.test.ts`
- `tests/integration/vibeProviderUpgrade.test.ts`
- `tests/unit/cli/validate.test.ts`
- `tests/unit/loadConfig.test.ts`
- `tests/unit/loadTelemetryConfig.test.ts`
- `tests/unit/phaxHomeGuard.test.ts`
- `tests/unit/projectContext.test.ts`
- `tests/unit/routing/loadRouting.test.ts`
- `tests/unit/cli/phaxProgram.test.ts`
- `tests/integration/executePlan.test.ts`
- `tests/integration/modelPreflight.test.ts`
- `tests/unit/runPreflight.test.ts`
- `tests/unit/lintPlan.test.ts`
- `tests/unit/estimatePlan.test.ts`

### Boundary contracts

Producer: `checkPhaxHome` (src/app/phaxHome.ts), minted through `definePreflight` (src/app/proof.ts). Carrier: the command library's `RunContext.preflight` (phase-02). Consumers: every app function that reads or writes under the home, which now requires `UsableHome`. phax's definitions only pass it along, through the helper in src/cli/definitions/shared.ts.

### Test strategy

- definePreflight runs its check once and brands the check's result on success, and fails with the check's own error and no value on refusal — small · example · the check's call log, the returned value and the failure's identity · in-phase · ac-define-preflight
- the routing load, the provider catalog load and loadConfig refuse an object-literal home and accept the home checkPhaxHome returned — small · example · @ts-expect-error holding under pnpm test:type · in-phase · ac-home-type
- phax validate --json answers the PHAX_HOME home and the home is read exactly once per call — medium · example · the answer's home record and an entryKind call count of 1 on B · in-phase · ac-home-once
- the program preflight hands the usable home to every command's run and a missing value is a defect, never a silent recomputation — small · example · the home a command's run receives equals the checked one · in-phase

### Implementation order

1. src/app/proof.ts and its unit test
2. UsableHome and checkPhaxHome through definePreflight; remove the usable-home markers
3. App functions that read the home take UsableHome
4. program.ts preflight value, shared.ts helper, phaxHomeOfRun removed
5. Every definition takes the home from the run context
6. Tests updated to obtain the home through checkPhaxHome; type test; home-once test

### Excluded scope

- The run and resume preflights (phases 07–09)
- Adding the operator's guards or baseline entries
- Changing any refusal's text or exit code

### Verification

`grep -rn phaxHomeOfRun src tests` finds nothing. `grep -rn "as UsableHome" src tests` finds nothing. The usable-home acceptance tests pass without markers. The goldens of phase-01 pass unchanged.

### Expected handoff content

`definePreflight`'s exact signature and module, `UsableHome`'s module (src/app/phaxHome.ts), the shared helper's name and how definitions call it, the list of app functions now taking `UsableHome`, the test helper that obtains a home, and any baselined lint or knip entry that became stale.

### Commit subject

`feat(home): check the home once and hand its proof to every reader`

### Commit body

Add definePreflight in src/app/proof.ts, the only place a proof is minted: it runs a check and brands its success. checkPhaxHome now returns a UsableHome through it, and phax's program preflight hands that home to every command's run. Every app function that reads or writes under the home requires the proof. phaxHomeOfRun is gone: the home checked is the home used.

---

## phase-05 — Review the proof pattern {#phase-05-review-proof-pattern}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief sets claude-opus-5-5 as this plan's default phase model.
**Mode:** interactive

A person reviews the proof pattern phase-04 set before phases 07–09 repeat it for the cleared plan, the fresh-run clearance and the resumable run.

### Detailed instructions

- Review `src/app/proof.ts`: `definePreflight`'s signature, how the brand is applied, and that nothing else can mint a proof.
- Review the shape `UsableHome = PhaxHome & Brand.Brand<"UsableHome">` and its single `definePreflight<UsableHome>()` call in `src/app/phaxHome.ts`. Phases 07 (`ClearedPlan` in src/app/runPreflight.ts), 08 (`FreshRunClearance` in src/app/runPreflight.ts) and 09 (`ResumableRun` in src/app/resumePreflight.ts) declare their proofs the same way.
- Review how definitions read the home from the run context (the helper in `src/cli/definitions/shared.ts`) and how tests obtain a home through the real `checkPhaxHome` (no factory builds a proof). Phases 07–09 reuse that test approach for every proof.
- Correct the pattern in place if it is wrong. The later phases follow what this stop leaves.

### Planned files to create

- (none)

### Planned files to edit

- (none)

### Optional files that may be edited

- `src/app/proof.ts`
- `src/app/phaxHome.ts`
- `src/cli/definitions/shared.ts`
- `src/cli/definitions/program.ts`
- `tests/unit/proof.test.ts`
- `tests/helpers/testHome.ts`

### Test strategy

- (none)

### Implementation order

1. Read proof.ts and phaxHome.ts
2. Read shared.ts and one definition
3. Read the test helper

### Excluded scope

- New proofs
- Run or resume changes

### Verification

Any correction keeps the tests of phase-04 and the goldens of phase-01 green.

### Expected handoff content

What the reviewer changed in the pattern, if anything, and the rule later phases must follow.

### Commit subject

`refactor(proof): apply the review of the proof pattern`

### Commit body

Corrections from the review of the proof pattern (definePreflight, UsableHome, the run context's home and the tests' way to a proof) before the run preflights repeat it.

---

## phase-06 — Acceptance tests for a fresh run cleared once and a resume that refuses broken routing {#phase-06-cleared-plan-acceptance}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief sets claude-opus-5-5 as this plan's default phase model.
**Acceptance phase:** passed by phase-07
**Acceptance test files:** `tests/integration/freshRunClearsOnce.test.ts`, `tests/integration/resumeRoutingRefusal.test.ts`

Freeze two behaviours the cleared-plan migration must reach: a fresh run probes its mcp.allow entry and the working tree exactly once, and a resume refuses a routing configuration it cannot load instead of falling back to the defaults.

### Detailed instructions

- Write `tests/integration/freshRunClearsOnce.test.ts`, one test marked `it.fails`. The fixture: a clean temporary git repository whose phax.json sets `security.mcp` to allowlist mode with one `mcp.allow` entry naming a readable file, a one- or two-phase plan, a temporary PHAX_HOME, and fake provider and Git behaviour sufficient for the first phase to run and commit. Model the fake provider wiring on `tests/integration/executePlan.test.ts` and `tests/integration/runPreflightBeforeNaming.test.ts`.
- Count through the adapters, not through app internals: `vi.mock` `src/infra/fs.js` and `src/infra/git.js` so that every FileSystem layer they build counts `exists` calls on the mcp.allow entry, and every Git layer counts `isClean` calls. Wrap every exported layer and layer factory, since run.ts and the run layers build their own, and delegate to the real implementation otherwise.
- Run `phax run --plan <plan>` through the runner and assert: the mcp.allow entry was probed exactly once, `isClean` was called exactly once, and the first phase ran with the gate steps of the plan's declared gate profile (read from the phase's recorded gate attribution or the commands the fake shell saw). Today both counts are 2 (the fresh-run preflight and executePlan each run the set, and prepareRunBranch checks the tree again), so the test fails on its count assertions.
- Write `tests/integration/resumeRoutingRefusal.test.ts`, one test marked `it.fails`. Its fixture is a run interrupted after phase-01 (phase-01 committed, phase-02 pending), built only through stable entries: a `phax run` call through the runner whose fake provider stops at phase-02 (a rate-limit pause), or run files written by hand in the test. Do not call `executePlan` or `runPreflights` directly, because phase-07 changes their signatures. Then write a `model-routing.json` that does not decode into the temporary PHAX_HOME.
- Run `phax resume <run> --yes` through the runner and assert: exit 2, stderr holds `Failed to load routing config: ` followed by the reason, and phase-02 did not resume (no phase-02 worktree or branch, no agent session reached the fake provider). Today the resume falls back to the default routing and resumes, so the test fails on its exit-code assertion.
- Every test added carries the marker, has a distinct title and runs (no skip, todo or only). Keep fixtures, fakes and counters inside the two files, so that what the tests judge with is frozen with them.

### Planned files to create

- `tests/integration/freshRunClearsOnce.test.ts`
- `tests/integration/resumeRoutingRefusal.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Boundary contracts

Consumer: these tests. Producers: `phax run` and `phax resume` as the runner calls them, and the FileSystem and Git ports' adapters, observed through counting wrappers.

### Test strategy

- a fresh run probes its mcp.allow entry once and the working tree once, and runs its first phase with the declared profile's gate steps — medium · example · exists and isClean call counts of 1 and the phase's recorded gate steps · acceptance · ac-fresh-once
- a resume whose home routing file does not decode refuses with the fresh run's text and exit 2 and resumes no phase — medium · example · exit 2, the stderr sentence and the absence of a phase-02 worktree and session · acceptance · ac-resume-routing

### Implementation order

1. Counting wrappers over src/infra/fs.js and src/infra/git.js
2. Fresh-run fixture and its marked test
3. Interrupted-run fixture and the marked resume test

### Excluded scope

- Any change under src/
- Tests of the fresh-run clearance's plan checks or the resume preview (in-phase in phases 08 and 09)

### Verification

With the markers in place both files pass. Removing a marker locally makes the fresh-run test fail on its count assertions and the resume test on its exit-code assertion, never on an import or type error.

### Expected handoff content

How the counters are installed, how the interrupted run is built, the counts observed today (expected 2 and 2), and confirmation that each test failed on its assertion before being marked.

### Commit subject

`test(run): add acceptance tests for one clearing per fresh run and resume routing`

### Commit body

Freeze two behaviours of the cleared-plan migration. A fresh run probes its mcp.allow entry and its working tree exactly once. A resume refuses a routing configuration it cannot load with exit 2 instead of resuming on the defaults. Marked as expected failures until phase-07.

---

## phase-07 — The run's execution requires a cleared plan {#phase-07-cleared-plan}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief sets claude-opus-5-5 as this plan's default; high effort because executePlan's input contract and some fifty callers change together.

`runPreflights` returns a `ClearedPlan` proof (the plan, its first phase still to run, the gate steps, the located sections, and the routing table and provider catalog it loaded and checked against). `executePlan` requires that proof and runs no preflight itself. A fresh run clears its plan once. A resume clears it again from its next phase before any work, refusing a routing configuration it cannot load.

### Detailed instructions

- In `src/app/runPreflight.ts`, declare `export type ClearedPlan = { plan; planMd; planPath; startIndex; gateProfileId; workspaceId; gateSteps; planSections; routing; providerConfig } & Brand.Brand<"ClearedPlan">` (field names indicative) and redefine `runPreflights = definePreflight<ClearedPlan>()((input) => …)`. This is the only `definePreflight<ClearedPlan>` call.
- `RunPreflightInput` loses `routing` and `providerConfig` and gains `home: UsableHome` and `priorityOverride?: NonEmptyArray<ProviderId>`. As its first step, `runPreflights` loads the routing table and the provider catalog from the home (`loadModelRouting`, `loadProviderConfig`), fails with their `ConfigValidationError` when either does not load, and applies the override. Then it runs the ten checks in `RUN_PREFLIGHT_CHECKS` order, unchanged.
- `freshRunPreflight` stops loading routing itself. Its order stays: skill-edit consent over every phase, then `runPreflights` from phase 0 (routing, then the ten checks), the hold, the clean tree. It returns the `ClearedPlan` beside the hold (plain record in this phase; phase-08 makes it a proof). Keep `FreshRunPreflightStep`'s values.
- In `src/app/executePlan.ts`, the input takes `cleared: ClearedPlan` and `home: UsableHome`, and drops `plan`, `planMd`, `routing`, `providerConfig`, `gateProfileId`, `startIndex` and `allowDirty`: every use reads them from `cleared`. Remove the `runPreflights` call at its top and the `DEFAULT_MODEL_ROUTING` / `DEFAULT_PROVIDER_CONFIG` defaults. The run's identity stays an input: keep `shortName` and add `branch` (fresh run: the possibly bumped `runPlan.run.branch`; resume: the persisted plan's `run.branch`). Route every `plan.run.shortName` / `plan.run.branch` use in executePlan through those inputs (`grep -n "plan.run\." src/app/executePlan.ts`).
- In `src/app/worktree.ts`, `prepareRunBranch` loses its clean-tree check and its `allowDirty` parameter (q-defence: trust the proof). Update its comment. `checkCleanWorkingTree` stays for the fresh-run preflight.
- In `src/cli/definitions/run.ts`, hand `freshRunPreflight`'s cleared plan to `executePlan`. Take `providerConfig` for `provideRunLayers` from the cleared plan. Keep the `Failed to load routing config: <reason>` exit-2 mapping and every other refusal's rendering.
- In `src/cli/definitions/resume.ts`, with --yes: after reading plan.md and decoding the run id, call `runPreflights` from `decision.nextPhaseIndex` with the recorded gate profile, `allowSkillEdits: runStatus.allowSkillEdits === true`, the home and the override, before the run lock, telemetry layer and `executePlan`. Remove the default routing fallback. Render a `ConfigValidationError` as `Failed to load routing config: <reason>` with exit 2, as run does. Render every other shared-set refusal exactly as phase-01's goldens recorded it when it came out of executePlan (`failureLines(..., "phax resume failed", retry)`).
- Tests: add `tests/helpers/clearPlan.ts`, which obtains a `ClearedPlan` only by calling the real `runPreflights` with fake adapters (a fake FileSystem home serving the routing defaults, the fake shell). Update every test that calls `executePlan` to clear its plan through it. Update `tests/unit/runPreflight.test.ts` to the new input. Rewrite `tests/integration/runBranchDirtyTree.test.ts`: branch creation no longer refuses a dirty tree, and the fresh-run preflight is what refuses it.
- Add `tests/type/clearedPlan.ts`: a call to `executePlan` passing a plan, routing and provider config without a cleared plan fails under `// @ts-expect-error`, and a call passing the value `runPreflights` returned typechecks.
- Remove the markers from `tests/integration/freshRunClearsOnce.test.ts` and `tests/integration/resumeRoutingRefusal.test.ts`. That is the only change to those files.
- Do not newly import `RUN_PREFLIGHT_CHECKS`, `mcpAllowlistPreflight`, `FreshRunPreflightStep`, `RunPreflightCheck` or `RunPreflightRefusal` from production code, and do not remove them (their knip baseline entries are the operator's). Report any that became stale.

### Planned files to create

- `tests/helpers/clearPlan.ts`
- `tests/type/clearedPlan.ts`

### Planned files to edit

- `src/app/runPreflight.ts`
- `src/app/executePlan.ts`
- `src/app/worktree.ts`
- `src/cli/definitions/run.ts`
- `src/cli/definitions/resume.ts`
- `tests/integration/freshRunClearsOnce.test.ts`
- `tests/integration/resumeRoutingRefusal.test.ts`
- `tests/unit/runPreflight.test.ts`
- `tests/integration/runBranchDirtyTree.test.ts`
- `tests/integration/executePlan.test.ts`
- `tests/integration/acceptancePhases.test.ts`
- `tests/integration/acceptancePreflight.test.ts`
- `tests/integration/agentCommandGrants.test.ts`
- `tests/integration/briefRecords.test.ts`
- `tests/integration/complianceReviewRecord.test.ts`
- `tests/integration/costLedger.test.ts`
- `tests/integration/declaredStopRun.test.ts`
- `tests/integration/gateLogTrailer.test.ts`
- `tests/integration/gateRefusal.test.ts`
- `tests/integration/gateRequest.test.ts`
- `tests/integration/headlessCodeReviewRunEnd.test.ts`
- `tests/integration/holdPreflight.test.ts`
- `tests/integration/modelPreflight.test.ts`
- `tests/integration/networkPause.test.ts`
- `tests/integration/partialCommandsNeverRun.test.ts`
- `tests/integration/partialCommandsRun.test.ts`
- `tests/integration/perPhaseBranch.test.ts`
- `tests/integration/phasePromptGate.test.ts`
- `tests/integration/phaxContextSymlink.test.ts`
- `tests/integration/protectedPathsAdditive.test.ts`
- `tests/integration/protectedPathsGate.test.ts`
- `tests/integration/protectedPathsNativeRules.test.ts`
- `tests/integration/pushedBrief.test.ts`
- `tests/integration/rateLimit.test.ts`
- `tests/integration/reconciliation.test.ts`
- `tests/integration/resume.test.ts`
- `tests/integration/resumeFromCleanup.test.ts`
- `tests/integration/resumeFromCommit.test.ts`
- `tests/integration/resumeFromCompletion.test.ts`
- `tests/integration/resumeHandoff.test.ts`
- `tests/integration/routing.test.ts`
- `tests/integration/runCarriesCompletion.test.ts`
- `tests/integration/runFailureOrder.test.ts`
- `tests/integration/setupFailure.test.ts`
- `tests/integration/skillEditConsent.test.ts`
- `tests/integration/skillEditGrants.test.ts`
- `tests/integration/stateMachineContract.test.ts`
- `tests/integration/telemetry/end-to-end.test.ts`
- `tests/integration/worktreePointerRun.test.ts`
- `tests/helpers/heldRunFixture.ts`
- `tests/helpers/projectOnlyHarness.ts`
- `tests/e2e/gateExhaustionResume.test.ts`
- `tests/e2e/resetPhase.test.ts`
- `tests/e2e/semanticTrace.declaredStop.test.ts`
- `tests/e2e/semanticTrace.heldStop.test.ts`
- `tests/e2e/semanticTrace.providers.test.ts`
- `tests/e2e/semanticTrace.test.ts`

### Optional files that may be edited

- `src/cli/commands/runLayers.ts`
- `src/cli/definitions/runOutcome.ts`
- `src/domain/errors.ts`
- `tests/integration/__snapshots__/executePlan.test.ts.snap`
- `tests/integration/runPreflightBeforeNaming.test.ts`
- `tests/integration/resumePreflightRechecks.test.ts`
- `tests/integration/resumeGateProfile.test.ts`
- `tests/integration/resetResume.test.ts`
- `tests/helpers/inspectResume.ts`
- `tests/integration/helpers/preflightRepo.ts`
- `tests/unit/worktree.test.ts`

### Boundary contracts

Producer: `runPreflights` (src/app/runPreflight.ts), minting `ClearedPlan` through `definePreflight`. Consumer: `executePlan` (src/app/executePlan.ts), which requires it and reads gate steps, sections, routing, provider catalog and start index only from it. Clients: run.ts (through `freshRunPreflight`) and resume.ts (calling `runPreflights` from the next phase). Contract: one cleared plan per process, built just before the use.

### Test strategy

- executePlan refuses a raw plan, routing and provider config and accepts the cleared plan runPreflights returned — small · example · @ts-expect-error holding under pnpm test:type · in-phase · ac-execute-type
- the cleared plan carries the plan, its first phase still to run, the resolved gate steps, the located sections and the routing and catalog loaded from the home — small · example · expected fields against a fixture plan and a fake home · in-phase
- runPreflights refuses an undecodable routing file under the home with the loader's ConfigValidationError before any check — small · example · the typed refusal and an empty check log · in-phase · ac-resume-routing
- branch creation no longer re-checks the working tree, and a dirty tree is refused by the fresh-run preflight with exit 3 — medium · example · exit 3 with today's sentence, and no isClean call from prepareRunBranch · in-phase

### Implementation order

1. ClearedPlan and runPreflights through definePreflight, with the routing load inside
2. freshRunPreflight hands the cleared plan on
3. prepareRunBranch without its re-check
4. executePlan takes the cleared plan and runs no preflight
5. run.ts and resume.ts
6. Test helper and every executePlan caller; type test; remove the acceptance markers

### Excluded scope

- Moving staleness, short name and declared gate profile into the app (phase-08)
- The resume preflight and ResumableRun (phase-09)
- Documentation of the resume refusal (phase-10)

### Verification

Both acceptance files pass with their markers removed. `grep -n runPreflights src/app/executePlan.ts` finds nothing. Phase-01's goldens pass unchanged. `grep -rn "as ClearedPlan" src tests` finds nothing.

### Expected handoff content

`ClearedPlan`'s fields and module, `RunPreflightInput`'s new shape, `executePlan`'s new input (including the `branch` input and where each caller takes it from), the test helper's name and signature, the list of test files changed, and any baselined lint or knip entry that became stale.

### Commit subject

`feat(run): require a cleared plan to execute a run`

### Commit body

runPreflights now loads the routing table and provider catalog from the usable home and returns a ClearedPlan proof carrying the plan, its first phase still to run, the gate steps, the located sections and the routing it checked against. executePlan requires that proof and runs no preflight, so a fresh run clears its plan once. prepareRunBranch no longer re-checks the tree. A resume clears its plan from its next phase before any work, and refuses a routing configuration it cannot load with exit 2 instead of falling back to the defaults.

---

## phase-08 — The fresh-run clearance owns the run's plan checks {#phase-08-fresh-run-clearance}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief sets claude-opus-5-5 as this plan's default; high effort because the staleness read keeps a FileSystem root distinct from the rest of the preflight.

The checks `phax run`'s definition makes inline today (plan staleness, short-name match and validity, the declared gate profile) move into the app's fresh-run preflight. That preflight returns a `FreshRunClearance` proof (the cleared plan, the resolved hold, the decoded short name), so another client gets the same refusals without copying them.

### Detailed instructions

- In `src/app/runPreflight.ts`, export `runnablePlanChecks(input)`: staleness for a repo-tracked or linked plan (today's `computeStalenessForPlan` path from run.ts, including `resolveCodeLink` for an unlinked plan), the short-name argument match, the short name's validity (`decodeShortName`), then the declared gate profile (`resolveGateProfileById(config.raw, plan.run.gateProfile, undefined)`). It succeeds with the decoded `ShortName`. Each refusal is a typed error whose message is today's sentence. Reuse `PlanStaleError` and `GateProfileUndefinedError`, and add tagged errors for the short-name mismatch and the invalid short name in `src/domain/errors.ts`, wired into `exitCodeForError` (exit 2).
- The staleness read keeps today's FileSystem root: the input carries `stalenessFileSystem: Layer.Layer<FileSystem>` (built by run.ts: rooted at the process repository for a linked plan, else the repo-rooted layer), which `runnablePlanChecks` provides to the staleness read only. The input also carries the plan link and the plan's repo-relative path.
- Declare `export type FreshRunClearance = { cleared: ClearedPlan; hold: RunHold; shortName: ShortName } & Brand.Brand<"FreshRunClearance">` in `src/app/runPreflight.ts`, and redefine `freshRunPreflight = definePreflight<FreshRunClearance>()((input) => …)`. This is the only `definePreflight<FreshRunClearance>` call. Order: `runnablePlanChecks`, skill-edit consent over every phase, `runPreflights` from phase 0, hold, clean tree. The input gains what the plan checks need. Extend `FreshRunPreflightStep` with the three new steps.
- In `src/cli/definitions/run.ts`, remove the inline staleness, short-name and declared-gate-profile code. The `--dry-run` path calls `runnablePlanChecks` and then builds its report. The other path calls only `freshRunPreflight` and hands `clearance.cleared` to `executePlan`, with `clearance.shortName` as the base of the unique short name. Each refusal renders exactly as phase-01's goldens recorded: `phax run refused: <message>` for a staleness read failure, the stale error's message, the two short-name sentences, the undefined-gate-profile sentence followed by `  the plan declares it under ## Gate profile; no worktree was created`. Every check on the world leaves run.ts, while input validation (hold value, security mode, provider priority) stays.
- Add `tests/unit/freshRunPreflight.test.ts`: call `freshRunPreflight` directly with fake adapters (fake FileSystem, fake Git, fake shell, a home from the real `checkPhaxHome`), once each on a stale plan, a short-name argument that does not match the plan and a plan declaring an undefined gate profile. Each call refuses with the sentence `phax run` writes for it today and returns no proof. Add a passing case that returns a clearance whose cleared plan starts at phase 0.
- Update `tests/integration/runPreflightBeforeNaming.test.ts` so that its `SCENARIOS` covers the new `FreshRunPreflightStep` values (its keyed table forces it), each asserting that nothing is named.

### Planned files to create

- `tests/unit/freshRunPreflight.test.ts`

### Planned files to edit

- `src/app/runPreflight.ts`
- `src/cli/definitions/run.ts`
- `src/domain/errors.ts`
- `src/cli/commands/runLayers.ts`
- `tests/integration/runPreflightBeforeNaming.test.ts`

### Optional files that may be edited

- `src/cli/definitions/runOutcome.ts`
- `src/app/planStaleness.ts`
- `src/app/dryRun.ts`
- `tests/unit/runPreflight.test.ts`
- `tests/helpers/clearPlan.ts`
- `tests/integration/helpers/preflightRepo.ts`
- `tests/type/clearedPlan.ts`

### Boundary contracts

Producer: `freshRunPreflight` (src/app/runPreflight.ts), minting `FreshRunClearance` through `definePreflight`, plus the exported `runnablePlanChecks` used alone by the dry run. Consumer: run.ts, which renders refusals and hands `clearance.cleared` to `executePlan`. Contract: typed errors carrying today's sentences, mapped to today's exits by `exitCodeForError`.

### Test strategy

- the app's fresh-run preflight, called without the CLI, refuses a stale plan, a mismatched short name and an undefined declared gate profile with today's sentences and returns no proof — small · example · the refusal message equal to the sentence phax run writes today · in-phase · ac-app-checks
- every fresh-run preflight step, the three new ones included, refuses before the run is named and leaves nothing behind — medium · table · the FreshRunPreflightStep-keyed scenario table and its no-trace assertions · in-phase · ac-fresh-refusal
- a dry run still refuses a stale plan, a mismatched short name and an undefined gate profile before printing its report — medium · example · today's exit code and sentence, and no dry-run report · in-phase

### Implementation order

1. Typed errors in src/domain/errors.ts and their exit codes
2. runnablePlanChecks
3. FreshRunClearance and freshRunPreflight through definePreflight
4. run.ts slimmed, dry run calling runnablePlanChecks
5. Tests

### Excluded scope

- The resume preflight (phase-09)
- The plan status gate (`checkPlanRunnable`), the plan link resolution and the configuration load, which keep their places
- Changing any refusal text or exit code

### Verification

`grep -n "computeStalenessForPlan\|resolveGateProfileById\|decodeShortName" src/cli/definitions/run.ts` finds nothing. Phase-01's goldens pass unchanged, with and without --json.

### Expected handoff content

`runnablePlanChecks`' and `freshRunPreflight`'s input and output shapes, the new error tags and exits, how run.ts builds the staleness FileSystem layer, and any baselined lint or knip entry that became stale.

### Commit subject

`feat(run): move the run's plan checks into the fresh-run clearance`

### Commit body

Plan staleness, the short-name match and validity, and the declared gate profile leave phax run's definition for the app. freshRunPreflight runs them first and returns a FreshRunClearance proof holding the cleared plan, the resolved hold and the short name. The dry run calls the same plan checks. Refusals keep their text and exit codes.

---

## phase-09 — The resume preflight decides where a run resumes {#phase-09-resume-preflight}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief sets claude-opus-5-5 as this plan's default; high effort because the resume's checks move behind the FileSystem port while keeping every sentence and exit.

A resume's checks on the world move into `resumePreflight` in the app. It returns a `ResumableRun` proof: the located run, its status, its recorded gate profile still defined, the plan reread, and the resume decision (the next phase and the step it owes, or 'already in review'). Without --yes the CLI only prints that decision and stops. With --yes it clears the plan from the next phase in that process before any work.

### Detailed instructions

- Create `src/app/resumePreflight.ts`. Declare `export type ResumableRun = { … } & Brand.Brand<"ResumableRun">` and `export const resumePreflight = definePreflight<ResumableRun>()((input) => …)`. This is the only `definePreflight<ResumableRun>` call. Input: the run reference, the config, the state root, `skipAcceptance`. Steps, in today's order and with today's sentences and exits: `resolveRunRef` (run not found / ambiguous / unresolvable, exit 1); `run-status.json` read through the FileSystem port and decoded with `readRunStatusFile` (`Cannot read run-status.json: …` / decode failure, exit 2); `inspectResumeOfRun` (`Cannot read the run's phases: …`, exit 2); the decision. When the run is already in review, the proof's decision is the in-review variant, carrying its message, completed phase count and the pull request URL read from `publication.json` through the port. Otherwise: other decision refusals (exit 1), `loadPlan` of `phax-plan.json` (`Plan error: …`, exit 2), the recorded gate profile missing or undefined (exit 2, today's two sentences), and the --skip-acceptance refusal (exit 1). The located run (namespace, short name, run info, crossProject, qualified name) is an unbranded field: no `LocatedRun` proof.
- In the same module, export `clearResumedRun(resumable, { home, config, priorityOverride, workspaceId })`. It reads `plan.md` from the run folder through the port (`Cannot read plan.md at "…": …`, exit 2), decodes the run id (`Invalid runId in run-status.json`, exit 2), then calls `runPreflights` from the decision's next phase with the recorded gate profile and `allowSkillEdits` from the run status. It returns the `ClearedPlan` and the run id. It mints no proof of its own.
- Represent each refusal as a typed error carrying today's sentence, and add tags to `src/domain/errors.ts` where none fits. resume.ts maps them to today's exit codes. Provide a FileSystem layer that can read the run folder under the state root (check how `makeRepoRootedFileSystemLayer` treats absolute paths outside the repository and choose accordingly).
- In `src/cli/definitions/resume.ts`: input validation stays (provider priority parse). The definition calls `resumePreflight`, says the `Skipping …` lines and the `would resume from …` lines (owed step, skip-acceptance) from the proof's decision, and without --yes says `Pass --yes to proceed.` and answers the preview. With --yes it calls `clearResumedRun`, rendering a routing `ConfigValidationError` as `Failed to load routing config: <reason>` exit 2 and other shared-set refusals as phase-01's goldens recorded. It then hands the cleared plan to `executePlan`. Remove every direct `node:fs` read from resume.ts. The definition decides nothing about where the run resumes.
- Run and resume declare no command check, or one holding input validation only. Add `tests/unit/cli/runResumeCheckSlot.test.ts`, which asserts that the `check` of `runCommand` and of `resumeCommand` is absent.
- Add `tests/unit/resumePreflight.test.ts`: on a run interrupted after phase-01 (fixture files written in a temporary state root, read through a fake or temporary-directory FileSystem), `resumePreflight` called directly returns a resumable run whose next phase is phase-02. Also cover a run already in review, and one refusal case per step. Extend it, or `tests/unit/cli/resume.test.ts`, so that `phax resume <run>` without --yes prints `would resume from phase 2: phase-02` and `Pass --yes to proceed.`, exits 0, and creates no branch, worktree or agent session.
- Extend `tests/integration/resumePreflightRechecks.test.ts`: a run interrupted after phase-01 whose phase-02 model has since left the provider catalog. With fake Git and provider adapters, `phax resume <run> --yes` exits 11 with the model preflight's text, creates no branch or worktree for phase-02 and starts no agent session.
- See the plan's open question q-resume-io-allowlist: removing resume.ts's last `node:fs` import interacts with the operator's direct-I/O guard. Follow the operator's decision recorded there.

### Planned files to create

- `src/app/resumePreflight.ts`
- `tests/unit/resumePreflight.test.ts`
- `tests/unit/cli/runResumeCheckSlot.test.ts`

### Planned files to edit

- `src/cli/definitions/resume.ts`
- `src/domain/errors.ts`
- `tests/integration/resumePreflightRechecks.test.ts`

### Optional files that may be edited

- `src/cli/commands/runLayers.ts`
- `src/cli/definitions/runOutcome.ts`
- `src/app/resolveRunRef.ts`
- `src/app/resume.ts`
- `src/app/loadPlan.ts`
- `src/app/runPreflight.ts`
- `tests/unit/cli/resume.test.ts`
- `tests/integration/resume.test.ts`
- `tests/integration/resumeGateProfile.test.ts`
- `tests/helpers/inspectResume.ts`
- `tests/helpers/clearPlan.ts`

### Boundary contracts

Producer: `resumePreflight` (src/app/resumePreflight.ts), minting `ResumableRun` through `definePreflight`, and `clearResumedRun`, returning the `ClearedPlan` from `runPreflights`. Consumer: resume.ts, which prints the decision, stops without --yes, and hands the cleared plan to `executePlan`. Contract: the decision is the application's, and printing it and stopping is the interface's.

### Test strategy

- the app's resume preflight returns a resumable run whose next phase is phase-02 for a run interrupted after phase-01, and the preview prints that decision, exits 0 and creates nothing — medium · example · the proof's next phase, the two stdout lines, exit 0 and no branch, worktree or session · in-phase · ac-resume-preview
- a resume whose next phase's model has left the catalog exits 11 with the model preflight's text before any branch, worktree or agent session — medium · example · exit 11, the stderr text, the fake Git's branch log and the fake provider's session log · in-phase · ac-resume-rechecks
- run and resume hold no check on the world in their command check slot — small · example · the check slot of each definition is absent · in-phase · ac-check-slot
- each resume preflight step refuses with today's sentence and exit, and an already-in-review run yields the in-review decision — small · table · typed refusals carrying today's sentences per step · in-phase · ac-refusals-golden

### Implementation order

1. Typed errors
2. resumePreflight and ResumableRun
3. clearResumedRun
4. resume.ts slimmed
5. Tests

### Excluded scope

- The located-run proof for reset-phase, enter-phase, the session commands, archive, review, publish and finding (later migrations)
- `phax artifact decide`'s check, which stays in its check slot
- Editing the operator's architectural guards

### Verification

`grep -n "node:fs\|readFileSync" src/cli/definitions/resume.ts` finds nothing (unless the operator's answer to q-resume-io-allowlist keeps the plan.md read). Phase-01's goldens pass unchanged. `grep -rn "as ResumableRun" src tests` finds nothing.

### Expected handoff content

`ResumableRun`'s fields and module, `clearResumedRun`'s signature, the new error tags and exits, the FileSystem layer used for the run folder, how the direct-I/O allowlist question was handled, and any baselined lint or knip entry that became stale.

### Commit subject

`feat(resume): decide where a run resumes in the app's resume preflight`

### Commit body

resumePreflight returns a ResumableRun proof: the run located, its status, its recorded gate profile still defined, the plan reread and the resume decision, 'already in review' included. phax resume prints that decision and stops without --yes. With --yes it clears the plan from the next phase in the same process before any work. resume.ts no longer reads the run's files itself. Refusals keep their text and exit codes.

---

## phase-10 — Document the resume's routing refusal {#phase-10-resume-routing-docs}

**Recommended model:** claude-sonnet-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief assigns claude-sonnet-5 to mechanical documentation phases.

Operators learn that `phax resume --yes` now refuses a routing table or provider catalog it cannot load, as `phax run` does, instead of resuming on the defaults.

### Detailed instructions

- In `docs/model-routing.md`, where it describes loading `model-routing.json` and the provider catalog, add the sentence: `phax resume <run> --yes` refuses a routing table or provider catalog under the home that does not load, with `Failed to load routing config: <reason>` and exit 2, as `phax run` does. Repair the file, then resume again. Remove or correct any sentence there that says a resume falls back to the default routing.
- In `docs/upgrading.md`, under `## Release by release`, add an entry for the next release in the section's existing style (read the newest entry and copy its heading form): a resume no longer falls back to the default routing and provider catalog when the home's routing files do not load. It refuses with exit 2, and the remedy is to fix or remove the broken file.
- If `docs/cli/reference.md` states the old fallback in prose written by hand, correct that sentence. Leave generated sections alone.

### Planned files to create

- (none)

### Planned files to edit

- `docs/model-routing.md`
- `docs/upgrading.md`

### Optional files that may be edited

- `docs/cli/reference.md`

### Test strategy

- (none)

### Implementation order

1. docs/model-routing.md
2. docs/upgrading.md

### Excluded scope

- Any code or help-text change
- Documenting internal proofs, which have no operator-visible surface

### Verification

`grep -n "Failed to load routing config" docs/model-routing.md docs/upgrading.md` finds both new sentences. No remaining sentence in docs/model-routing.md says a resume falls back to the defaults. The site still builds.

### Expected handoff content

The two sentences added, where they sit, and any sentence corrected in docs/cli/reference.md.

### Commit subject

`docs(routing): a resume refuses an unloadable routing configuration`

### Commit body

Say in the routing documentation and the upgrade notes that phax resume --yes now refuses with exit 2 when the home's routing table or provider catalog does not load, as phax run does, instead of resuming on the defaults.
