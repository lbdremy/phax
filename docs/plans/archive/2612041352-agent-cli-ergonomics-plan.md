---
status: Completed
source-spec: docs/specs/2612041035-agent-cli-ergonomics.md
completes-spec: true
approved:
  date: 2026-12-06
  baseline: 7545e9f
---
# Agent CLI ergonomics

Implements the approved spec agent-cli-ergonomics in full, as three separable parts in this order. (1) The confirmation convention for the four confirming commands (`phax resume`, `phax reset-phase`, `phax prune`, `phax agent setup providers`): `--dry-run` previews and exits 0, `--yes` acts, and a call that would act with neither refuses with exit 15 and a sentence naming both, terminal or not, under `--json` as one `error` line. prune's y/N prompt and `--write` are removed, and every next-step command line phax prints to act carries `--yes`. (2) `phax ls` lists the current project by default. `--all` lists the whole registry, `--linked` adds the linked code repository's namespace, `--complete` follows the same scope, and outside a project `ls` lists the phax home's registry. (3) The help split: `--help` is short (usage, summary, arguments, options, exit codes, examples, topic names, at most 300 words), `phax help <command> <topic>` prints one topic, the long text moves into topics without being cut, and the usage spec, docs/cli/reference.md, the README CLI summary and the completions are regenerated. Docs come last: docs/upgrading.md, docs/json-output.md and the README exit-code table.

Phases 01/02, 03/04 and 06/07 are acceptance pairs. The acceptance tests are written first, marked with vitest's `it.fails`, and frozen, and the next phase passes them. Phase 09 is an interactive review of the first help split (phase 08), whose pattern phases 10 and 11 repeat.

Repository constraints every phase holds to: phax.json is protected and keeps its 0.45.0 shape (no phase edits it). Protected files no phase edits: .oxlintrc.json, .oxfmtrc.json, knip.json, knip-baseline.json, lint-baseline.json, tsconfig*.json, packages/schemas/tsconfig.build.json, vitest configs, tests/unit/architecturalGuards*.test.ts, .github/workflows/**, .github/rulesets/**, and scripts/lint-baseline.ts, scripts/lintBaseline.ts, scripts/knip-baseline.ts, scripts/knipBaseline.ts. This plan runs beside `piped-writers`: no phase edits src/app/gates.ts, src/app/beforeGate.ts, src/app/fixLoop.ts or the config schema (src/schemas/phaxConfig.ts). Tests use made-up project configs, a made-up phax home (tests/helpers/isolatePhaxHome.ts) and their own temporary git repositories as working directory, never ~/.phax. No back-compat shim: the previewing exit 0, prune's prompt and `--write` are removed, never kept behind a flag, variable or config key. Every phase that changes a command's flags, help or examples re-runs `pnpm gen:usage-spec` and `pnpm docs:cli`, so phax.usage.kdl, docs/cli/reference.md and the README CLI summary stay in step (tests/integration/usageSpecDrift.test.ts and tests/integration/docsCliDrift.test.ts check them).

## Gate profile

`standard`

## Required commands

- `pnpm gen:usage-spec`
- `pnpm docs:cli`

Both commands are already in `security.agentCommands` of this repository's phax.json, and `usage` (which `pnpm docs:cli` runs) is there too. No security configuration change is needed, and none may be made, since phax.json is protected during the run.

## Technical arbitrations

- Confirmation decision lives in the domain: a new `src/domain/confirmation.ts` maps (`dryRun`, `yes`) to `dry-run` | `yes` | `required` (`--dry-run` wins over `--yes`) and builds the sentence `<command> refused: it would <action>; pass --yes to proceed or --dry-run to preview only`. The four definitions only choose between preview, refuse and act. The declared error tag is `ConfirmationRequiredError`, with exit 15, fields `{ message }`, and text `✗ <message>` on stderr. Loss accepted: the refusal carries a sentence, not a structured next command (a non-goal of the spec).
- 15 is returned only for a call that would act. Each command's own checks run first and keep their codes. Nothing to do is: for `resume`, a run already in review (answers `already-in-review`). For `prune`, no archived run selected (answers `nothing-to-prune`), or a selection in which every run would be kept: that call answers the kept runs as an applied prune that kept them (exit 3), built from the plan without running the apply step, so nothing is written. For `agent setup providers`, providers.json exists with bytes equal to the reconciled config and either no `--with-routing` or model-routing.json already present: that call answers the report with `write: false`, exit 0. Loss accepted: an unconfirmed all-kept prune exits 3, not 15.
- `agent setup providers --with-routing` no longer scaffolds model-routing.json on a preview: `--dry-run` changes nothing (spec §5.1), so scaffolding happens only with `--yes`. Loss accepted: the one-step scaffold without writing providers.json is gone.
- `--write` is retired through the command's `retiredOptions` with the sentence `--write is gone: pass --yes to write, or --dry-run to preview`. The runner refuses it with exit 64 before anything is read. Loss accepted: none beyond the removal the spec decides.
- prune's `Prompt` dependency is removed from its use case and its layers. The clack prompt adapter stays only if another command (`init`) still uses it. Loss accepted: a person retypes the command with `--yes` (decided in q-terminal).
- `phax ls --linked --all` is refused as a refused call (exit 64), by a check on the flags decoder, because `--all` already lists everything. Loss accepted: a caller cannot combine them, which would add nothing.
- When the process repository and its linked code repository resolve different `state.root` values, `phax ls --linked` reads each namespace from its own project's state root (the code repository's runs are created under the code repository's resolved state root), and reads once when both are equal. Loss accepted: a second registry read, and a corrupt registry under the code repository's state root fails `--linked` with exit 1.
- The empty-scope line (`(no runs in <project>; phax ls --all lists every project)`, or `… phax ls --linked adds the linked code repository` in a project with a `code.root`) is text-mode only. It is carried from the run to the render by a side table keyed on the answered run list, the same pattern `--complete` already uses, so the run-list document keeps its shape. Loss accepted: `--json` callers get no hint (they see `runs: []`).
- Scope resolution (current project, `--linked`, `--all`, outside a project) is a new app use case `src/app/lsScope.ts`, and the namespace filter is pure domain code in `src/domain/runList.ts`. 'Outside a project' means no git root or no phax.json found from the working directory. A phax.json that is found but does not load keeps today's exit-1 configuration error. Loss accepted: none.
- Short help layout: the usage line, summary, arguments, options, then `Exit codes:` with one `<code>  <label>` line for 0 and every code the command declares (its `exits` and `verdicts`), then examples, then `Topics (phax help <command> <topic>):` with the topic names. Labels come from one program-level table in `src/cli/definitions/program.ts` that mirrors the README exit-code table. Loss accepted: the labels live in two places, and the docs phase keeps them in step.
- Topics are a new optional `topics` declaration on a command in the command library (`{ name, text }[]`, kebab-case names, unique, misdeclaration a defect). The runner answers `phax help <command words> <topic>` itself: it prints `phax <command> — <topic>`, a blank line, the text, exit 0. An unknown topic is refused with exit 64, listing the topics. In the usage spec, a command's `long_help` holds every topic in full under its name, so `usage generate markdown` keeps them in docs/cli/reference.md. A `cmd help` tree mirrors each command that declares topics with an optional `[topic]` argument whose choices are the topic names, so shell completion offers them. Loss accepted: the reference gains a `phax help` section listing those commands.
- 'Moved, not cut' is checked mechanically. Before a help-split phase moves a command's long help, it copies the current long help into a fixture JSON under tests/fixtures/helpTopics/, and a test asserts that every sentence of that fixture appears verbatim in the command's short help or in one of its topics. Loss accepted: the fixtures duplicate the help text in the test tree.
- The 300-word budget is enforced from the first help phase by tests/integration/helpBudget.test.ts. It runs over every command of the contract catalogue, in process, with a `PENDING_SPLIT` list of commands still over budget. Phases 10 and 11 shrink the list, and phase 11 removes it. Words are whitespace-separated tokens of the printed help. Loss accepted: an interim allow-list exists between phases 08 and 11.
- Printed next-step commands: every `phax resume`, `phax reset-phase`, `phax prune` and `phax agent setup providers` command line phax prints for its reader to run in order to act carries `--yes`. This includes the descriptive `phax resume <run> will …` lines of the reset-phase preview and the `--write` messages of src/app/loadRouting.ts. The bare mention 'followed by phax reset-phase' in src/app/fixLoop.ts is prose with no run named, not a command line, and stays untouched because this plan keeps out of that file. Loss accepted: that one sentence keeps naming the command without `--yes`.
- Models: the operator's brief sets `claude-opus-5-5` for this plan's phases (effort by phase) and `claude-sonnet-5` for the mechanical help-split phases. Each departure from the policy default states its reason on the phase.

---

## phase-01 — Acceptance tests: resume and reset-phase confirmation {#phase-01-confirm-resume-reset-acceptance}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief sets claude-opus-5-5 for this plan; an acceptance test frozen before the code needs care that it fails for the stated reason.
**Acceptance phase:** passed by phase-02
**Acceptance test files:** `tests/integration/helpers/confirmRunFixture.ts`, `tests/integration/confirmResumeReset.test.ts`

Write the frozen acceptance tests of the confirmation convention for `phax resume` and `phax reset-phase`: `--dry-run` previews with exit 0, `--dry-run` wins over `--yes`, a call that would act without `--yes` refuses with exit 15 (with or without a terminal, and under `--json` as one error line), the `--json-schema` contract declares 15, and other refusals keep their codes.

### Detailed instructions

- Create tests/integration/helpers/confirmRunFixture.ts. It builds, inside a fresh temporary git repository with a made-up phax.json (`name: "example"`) and a made-up phax home (reuse tests/helpers/isolatePhaxHome.ts and tests/helpers/tempGit.ts), the run fixtures the tests need: an interrupted run `garden-sync` whose next phase is `phase-03`; a run with a failed `phase-02` that has its phase folder, worktree and branch; a run already in review named `done`. Reuse the existing fixture builders (tests/helpers/runStatusFixture.ts, tests/helpers/phaseStatusFixture.ts, tests/helpers/stoppedRunFixture.ts, tests/integration/resetPhase.test.ts and tests/integration/resetResume.test.ts show how such runs are laid out) by importing them, never by editing them. Expose a snapshot function that returns the run's run-status.json bytes, the phase folder listing, whether the worktree path and branch exist, and whether a lock file exists, so a test can compare before and after.
- Create tests/integration/confirmResumeReset.test.ts. Drive the real CLI through the runner, in process where possible (tests/helpers/runnerCall.ts) with `process.cwd()` pointed at the fixture repository. Use a spawned CLI only where a real non-terminal stdin is needed (tests/helpers/boundedSpawn.ts with stdin closed). Every test runs in its own temporary repository, never in the phase worktree.
- Mark every test in the file with vitest's expected-failure marker (`it.fails`), so the test command stays green. Each must fail today on its assertion, not on a missing module: these tests import only modules that exist today. Today `--dry-run` is an unknown option (exit 64) and a call without `--yes` previews with exit 0, so every assertion on exit 0-with-preview or exit 15 fails for the stated reason.
- resume-dry-run: `phax resume garden-sync --dry-run --json` exits 0, stdout holds one answer whose `outcome.kind` is `preview` and whose `nextPhaseId` is `phase-03`, and the snapshot (state, files, no lock) is unchanged.
- reset-dry-run: `phax reset-phase garden-sync phase-02 --dry-run` exits 0, stdout holds `Would reset phase "phase-02"`, and does not hold `Pass --yes to proceed`; the phase folder, worktree and branch still exist.
- dry-run-beats-yes: `phax reset-phase garden-sync phase-02 --dry-run --yes` answers the preview with exit 0, and the worktree and branch still exist.
- resume-no-terminal: with stdin not a terminal, `phax resume garden-sync` exits 15, stdout is empty, stderr contains `--yes` and `--dry-run`, and the run's state is unchanged.
- reset-no-terminal: with stdin not a terminal, `phax reset-phase garden-sync phase-02` exits 15, stderr names `--yes`, and the phase folder, worktree and branch are unchanged.
- terminal-refuses (resume half): with `process.stdin.isTTY` forced to true for the in-process call, `phax resume garden-sync` in text mode exits 15 naming `--yes` and `--dry-run`, reads no input (spy on the prompt module src/infra/prompt.ts and assert it is never called), and changes nothing.
- json-refusal: with `process.stdin.isTTY` forced true, `phax resume garden-sync --json` exits 15, stdout is empty, and stderr holds exactly one JSON line whose `kind` is `error` and whose `exit` is 15.
- contract-lists-15 (resume and reset-phase half): `phax resume --json-schema` and `phax reset-phase --json-schema` each list an entry with `exit` 15 in their `errors`. Do not test the README row here; the docs phase does.
- checks-before-15: `phax resume nope` (no such run) exits 1 with its unknown-run sentence. `phax resume done` (a run in review) exits 0 and answers `already-in-review`. Neither exits 15.
- Name the spec's criterion id in each test title, e.g. `resume-dry-run: …`.

### Planned files to create

- `tests/integration/helpers/confirmRunFixture.ts`
- `tests/integration/confirmResumeReset.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Boundary contracts

Consumer: an agent or script calling `phax resume` / `phax reset-phase`. Producer: the two command definitions through the runner. Contract pinned: exit 0 only for an asked-for preview (`--dry-run`) or for work done, exit 15 with nothing on stdout for an unconfirmed call that would act, and the `preview` outcome shape unchanged.

### Test strategy

- resume --dry-run --json previews phase-03 with exit 0 and changes nothing — medium · example · preview outcome fields and the before/after run snapshot · acceptance · resume-dry-run
- reset-phase --dry-run prints the would-reset line with exit 0 and keeps folder, worktree and branch — medium · example · stdout text and the before/after phase snapshot · acceptance · reset-dry-run
- --dry-run with --yes answers the preview and resets nothing — medium · example · exit 0, preview outcome, worktree and branch present · acceptance · dry-run-beats-yes
- resume without --yes and without a terminal exits 15 with empty stdout — medium · example · exit code, empty stdout, stderr naming --yes and --dry-run, unchanged state · acceptance · resume-no-terminal
- reset-phase without --yes and without a terminal exits 15 and keeps the phase — medium · example · exit code, stderr naming --yes, unchanged phase snapshot · acceptance · reset-no-terminal
- resume on a terminal without --yes refuses with 15 and never prompts — medium · example · exit code, prompt spy never called, unchanged snapshot · acceptance · terminal-refuses
- resume --json without --yes writes one error line with exit 15 and nothing on stdout — medium · example · one stderr JSON line with kind error and exit 15 · acceptance · json-refusal
- resume and reset-phase contracts declare an error with exit 15 — small · example · the errors list of each --json-schema document · acceptance · contract-lists-15
- an unknown run keeps exit 1 and a run in review keeps already-in-review, never 15 — medium · example · exit codes and the already-in-review outcome · acceptance · checks-before-15

### Implementation order

1. Write the fixture helper and check it builds each run layout.
2. Write each test against today's behaviour, see it fail on its assertion, then mark it `it.fails`.
3. Run `pnpm test tests/integration/confirmResumeReset.test.ts` and confirm the file is green with every test marked.

### Excluded scope

- Any change under src/ (phase-02).
- prune and agent setup providers (phase-03).
- The README exit-code row (phase-12).
- Editing existing test helpers; import them only.

### Verification

Every test in tests/integration/confirmResumeReset.test.ts is marked `it.fails`, and each, unmarked, fails on its assertion (wrong exit code or output) against today's code, not on an import or type error.

### Expected handoff content

The two file paths, the exported fixture functions and their signatures, the in-process vs spawned split per test, how the terminal is faked, and, for each test, the assertion it fails on today. Any deviation from the planned files, with the reason.

### Commit subject

`test(cli): acceptance tests for resume and reset-phase confirmation`

### Commit body

Add expected-failure acceptance tests for the confirmation convention of
phax resume and phax reset-phase: --dry-run previews with exit 0 and wins
over --yes, an unconfirmed call that would act exits 15 with nothing on
stdout (terminal or not, one error line under --json), the contracts
declare 15, and other refusals keep their codes. The next phase removes
the markers.

---

## phase-02 — Confirmation convention for resume and reset-phase {#phase-02-confirm-resume-reset}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief sets claude-opus-5-5; this phase designs the shared confirmation shape that phase-04 repeats, so it takes high effort.

Make `phax resume` and `phax reset-phase` follow the confirmation convention: `--dry-run` previews and exits 0, `--yes` acts, and a call that would act with neither refuses with exit 15 and a sentence naming both, terminal or not, as one error line under `--json`, after the command's own checks and before any lock.

### Detailed instructions

- Create src/domain/confirmation.ts (pure). Export `type Confirmation = "dry-run" | "yes" | "required"`. Export `confirmationOf({ dryRun, yes }): Confirmation`, where dry-run wins over yes. Export `CONFIRMATION_REQUIRED_EXIT = 15`. Export `confirmationRequiredMessage(command: string, action: string): string`, returning `${command} refused: it would ${action}; pass --yes to proceed or --dry-run to preview only`.
- In src/cli/definitions/shared.ts add a shared `ConfirmationRequiredError` (`Data.TaggedError("ConfirmationRequiredError")<{ message: string }>`) and the pieces each confirming definition spreads into its contract: exit 15, `MessageFields`, and the text `✗ ${message}`. Phase-04 reuses it for prune and agent setup providers.
- src/cli/definitions/resume.ts: add a `dryRun` flag (`--dry-run`, description `Preview only: print where the run would resume and change nothing`). Keep `yes` (`-y`). Compute the confirmation with `confirmationOf`. Keep every check before it as today: configuration, telemetry config, provider priority, resumeConfiguration and resumePreflight, each with its code, and `already-in-review` answered before the confirmation. Then, when the confirmation is `required`, fail with `ConfirmationRequiredError`, message `confirmationRequiredMessage("resume", `resume "${qualifiedName}" from phase ${n}: ${nextPhaseId}`)`, BEFORE any `say` line, so stdout stays empty. On `dry-run`, say the same lines as today's preview minus `Pass --yes to proceed.` and answer the unchanged `preview` outcome. On `yes`, behave as today. No lock is taken before the confirmation. Declare `ConfirmationRequiredError` (exit 15) beside `runExits`/`runErrors`/`runTexts` in resume's contract only; do not change src/cli/definitions/runOutcome.ts unless spreading needs an export.
- src/cli/definitions/resetPhase.ts: add `dryRun` (`--dry-run`, `Preview only: print what the reset would discard and change nothing`). Order: configuration, run reference, then `previewResetPhase` (its refusals keep exit 1). Then on `required` fail with `ConfirmationRequiredError`, message `confirmationRequiredMessage("reset-phase", `reset phase "${phaseId}" of run "${qualifiedName}"`)`, with nothing on stdout, including no `Target:` line. On `dry-run` answer the preview, whose render drops the trailing `Pass --yes to proceed.`. On `yes` reset as today under the lock.
- Rewrite the parts of RESUME_HELP and RESET_PHASE_HELP, the header comments and the `yes` flag descriptions that describe the old preview ("Without --yes it prints where it would resume and exits 0, asking nothing"): `--dry-run` previews, `--yes` acts, without either a call that would act exits 15. Change only those sentences. Update `examples` to `phax resume usage-cli --dry-run`, `phax resume usage-cli --yes`, `phax reset-phase usage-cli phase-02 --dry-run`, `phax reset-phase usage-cli phase-02 --yes`.
- Remove the `it.fails` markers from tests/integration/confirmResumeReset.test.ts. That is the only change allowed to it and to tests/integration/helpers/confirmRunFixture.ts. If a frozen test cannot pass without a change to it, stop and say so in the handoff rather than edit it.
- Update existing tests that asserted the old preview-on-no-`--yes` behaviour (exit 0 with `Pass --yes to proceed.`) to call `--dry-run`, or to expect 15 where they test an unconfirmed call. Candidates: tests/unit/cli/resume.test.ts, tests/integration/resume.test.ts, tests/integration/resetPhase.test.ts, tests/integration/resetResume.test.ts, tests/integration/heldStopCommands.test.ts, tests/integration/cliRefusedCodes.test.ts, tests/unit/resumeArgv.test.ts, tests/e2e/resetPhase.test.ts.
- Add tests/unit/confirmation.test.ts: a table over all four (dryRun, yes) pairs, plus the sentence shape.
- Run `pnpm gen:usage-spec` and `pnpm docs:cli` so phax.usage.kdl, docs/cli/reference.md and the README CLI summary carry the new flags and help.

### Planned files to create

- `src/domain/confirmation.ts`
- `tests/unit/confirmation.test.ts`

### Planned files to edit

- `src/cli/definitions/shared.ts`
- `src/cli/definitions/resume.ts`
- `src/cli/definitions/resetPhase.ts`
- `tests/integration/confirmResumeReset.test.ts`
- `tests/unit/cli/resume.test.ts`
- `tests/integration/resetPhase.test.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`
- `README.md`

### Optional files that may be edited

- `src/cli/definitions/runOutcome.ts`
- `tests/integration/resume.test.ts`
- `tests/integration/resetResume.test.ts`
- `tests/integration/heldStopCommands.test.ts`
- `tests/integration/cliRefusedCodes.test.ts`
- `tests/unit/resumeArgv.test.ts`
- `tests/e2e/resetPhase.test.ts`
- `tests/integration/usageSpecExamples.test.ts`
- `tests/unit/schemasPackage/documents.ts`

### Boundary contracts

cli → domain: the definitions consume `confirmationOf` and `confirmationRequiredMessage` from src/domain/confirmation.ts (the would-act decision and its sentence). cli → app: resumePreflight and previewResetPhase stay the producers of what would happen. They are called unchanged, and only the definitions choose preview, refuse or act. Consumer contract for callers: exit 15, empty stdout, one `error` line under --json with `error: "ConfirmationRequiredError"` and `fields.message`.

### Test strategy

- --dry-run wins over --yes, and neither flag means required — small · table · the four-row (dryRun, yes) table · in-phase · dry-run-beats-yes
- the refusal sentence names the command, the action, --yes and --dry-run — small · example · expected sentence · in-phase
- existing resume and reset-phase tests pass with --dry-run where they previewed — medium · example · the updated expected outputs · in-phase

### Implementation order

1. src/domain/confirmation.ts and its unit test.
2. The shared error in src/cli/definitions/shared.ts.
3. resume.ts, then resetPhase.ts.
4. Remove the acceptance markers and run the acceptance file.
5. Update the existing tests that pinned the old preview.
6. Regenerate the usage spec, reference and README CLI summary.

### Excluded scope

- prune and agent setup providers (phase-04).
- The next-step hint lines elsewhere in src/ (phase-05).
- Splitting the long help into topics (phase-08); only the sentences about the old preview change here.
- docs/json-output.md, docs/upgrading.md and the README exit-code table (phase-12).

### Verification

tests/integration/confirmResumeReset.test.ts passes with no `it.fails` marker left. `phax resume <run>` with neither flag in a test repository exits 15 with empty stdout, and `phax resume --json-schema` lists an error with exit 15.

### Expected handoff content

The exports of src/domain/confirmation.ts and of the shared `ConfirmationRequiredError` helpers in src/cli/definitions/shared.ts, with their exact names and how a definition spreads them into its contract. The exact refusal sentences for resume and reset-phase. The list of existing tests changed and why. Any deviation from the planned files, with the reason.

### Commit subject

`feat(cli): resume and reset-phase preview only on --dry-run, refuse with 15`

### Commit body

phax resume and phax reset-phase now preview only when asked with
--dry-run (exit 0, nothing changed, no lock), act with --yes, and refuse
an unconfirmed call that would act with exit 15 and a sentence naming
--yes and --dry-run, terminal or not; under --json it is one error line
and nothing on stdout. Their own checks run first and keep their codes.

The decision and its sentence live in src/domain/confirmation.ts; the
definitions only choose preview, refuse or act.

---

## phase-03 — Acceptance tests: prune and agent setup providers confirmation {#phase-03-confirm-prune-providers-acceptance}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief sets claude-opus-5-5 for this plan; frozen acceptance tests must fail for the stated reason.
**Acceptance phase:** passed by phase-04
**Acceptance test files:** `tests/integration/confirmPruneProviders.test.ts`

Write the frozen acceptance tests of the confirmation convention for `phax prune` and `phax agent setup providers`. prune refuses an unconfirmed call with 15 instead of 1 (no terminal), instead of a y/N prompt (terminal) and instead of 64 (`--json`). Provider setup previews on `--dry-run`, refuses an unconfirmed write with 15, writes on `--yes`, and refuses `--write` with 64. Both contracts declare 15.

### Detailed instructions

- Create tests/integration/confirmPruneProviders.test.ts. Each test runs in its own temporary git repository with a made-up phax.json and a made-up phax home. For prune, build an archived run `old-idea` the way tests/integration/pruneCommand.test.ts does, importing tests/integration/helpers/pruneRepo.ts without editing it. For provider setup, use a phax home with no providers.json and the fake shell / file-system layers tests/integration/agentSetupProviders.test.ts uses, so no real provider executable is probed.
- Drive the commands through the runner in process (tests/helpers/runnerCall.ts), or spawned where a closed stdin is needed (tests/helpers/boundedSpawn.ts).
- Mark every test `it.fails`. Each must fail today on its assertion: prune exits 1 without a terminal and 64 under --json; `--dry-run` and `--yes` are unknown options of `agent setup providers` (64); a plain `agent setup providers` exits 0; `--write` is accepted today.
- prune-no-terminal: with stdin not a terminal, `phax prune old-idea` exits 15 (not 1), and the archived run (archive folder and registry entry) still exists.
- terminal-refuses (prune half): with `process.stdin.isTTY` forced true, `phax prune old-idea` in text mode exits 15, its stderr names `--yes` and `--dry-run`, the prompt module (src/infra/prompt.ts) is never called, and nothing is deleted.
- prune-json: `phax prune old-idea --json` writes exactly one stderr line whose `kind` is `error` and `exit` is 15 (not a `refused` line with 64), stdout is empty, and the run is not deleted.
- contract-lists-15 (prune and providers half): `phax prune --json-schema` and `phax agent setup providers --json-schema` each list an error with `exit` 15.
- providers-dry-run: `phax agent setup providers --dry-run` prints the report, exits 0, and writes no file in the phax home (compare the home's file listing before and after).
- providers-unconfirmed: `phax agent setup providers` exits 15, stderr names `--yes` and `--dry-run`, and no file is written.
- providers-writes: `phax agent setup providers --yes` exits 0 and providers.json is written with the bytes the reconciled config serializes to (`JSON.stringify(plan.config, null, 2)`, the same bytes `--write` wrote; read the expected config from the command's `--json` answer or from planProviderConfig).
- providers-write-gone: `phax agent setup providers --write` exits 64 and writes no file.
- Name the criterion id in each test title.

### Planned files to create

- `tests/integration/confirmPruneProviders.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Boundary contracts

Consumer: an agent or script calling `phax prune` and `phax agent setup providers`. Producer: those definitions through the runner. Contract pinned: one exit code (15) for 'would act, not confirmed' in every mode, `--dry-run` as the only preview, `--yes` as the only write confirmation.

### Test strategy

- prune without a terminal and without --yes exits 15 and deletes nothing — medium · example · exit code and the archive folder and registry entry still present · acceptance · prune-no-terminal
- prune on a terminal without --yes refuses with 15 and never prompts — medium · example · exit code, prompt spy never called, nothing deleted · acceptance · terminal-refuses
- prune --json without --yes is one error line with exit 15, not a refused line — medium · example · one stderr JSON line with kind error and exit 15, empty stdout · acceptance · prune-json
- prune and agent setup providers contracts declare exit 15 — small · example · the errors list of each --json-schema document · acceptance · contract-lists-15
- provider setup --dry-run reports and writes nothing — medium · example · exit 0 and the phax home listing before and after · acceptance · providers-dry-run
- provider setup without --yes or --dry-run refuses an unconfirmed write with 15 — medium · example · exit code, stderr naming both flags, no file written · acceptance · providers-unconfirmed
- provider setup --yes writes providers.json as --write did — medium · example · providers.json bytes equal to the reconciled config serialized · acceptance · providers-writes
- provider setup --write is refused with 64 and writes nothing — medium · example · exit code and the phax home listing · acceptance · providers-write-gone

### Implementation order

1. Write each test against today's code and see it fail on its assertion.
2. Mark each `it.fails` and confirm the file is green.

### Excluded scope

- Any change under src/ (phase-04).
- Editing tests/integration/helpers/pruneRepo.ts or any other existing helper; import only.

### Verification

Every test in tests/integration/confirmPruneProviders.test.ts is marked `it.fails` and, unmarked, fails on its assertion against today's code.

### Expected handoff content

The file path, how the archived run and the provider home are built (which helpers and fake layers), how the terminal is faked, and the assertion each test fails on today. Any deviation from the planned files, with the reason.

### Commit subject

`test(cli): acceptance tests for prune and provider setup confirmation`

### Commit body

Add expected-failure acceptance tests: phax prune refuses an unconfirmed
call with 15 (no terminal, terminal and --json alike) and never prompts;
phax agent setup providers previews on --dry-run, refuses an unconfirmed
write with 15, writes on --yes and refuses --write with 64; both
contracts declare 15. The next phase removes the markers.

---

## phase-04 — Confirmation convention for prune and agent setup providers {#phase-04-confirm-prune-providers}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief sets claude-opus-5-5; the phase removes a port dependency and splits a use case across domain, app and cli, so it takes high effort.

Make `phax prune` and `phax agent setup providers` follow the confirmation convention: prune's y/N prompt and its exit 1 / 64 for an unconfirmed call become the exit-15 refusal. Provider setup previews on `--dry-run`, writes on `--yes`, refuses an unconfirmed write with 15, and `--write` is gone (refused with 64).

### Detailed instructions

- Reuse src/domain/confirmation.ts (`confirmationOf`, `confirmationRequiredMessage`) and the shared `ConfirmationRequiredError` contract pieces in src/cli/definitions/shared.ts, both from phase-02.
- src/domain/prune.ts: replace `PruneConfirmation`/`confirmationMode` with the shared `Confirmation`. In `PruneResult` drop `declined`, and rename `confirmation-missing` to `confirmation-required` (keeping the plan). Update `pruneExitCode` accordingly, or delete it if nothing uses it (knip).
- src/app/prune.ts: remove the `Prompt` dependency and the prompt branch. Call `onPreview` only when the confirmation is `dry-run` or `yes`, so an unconfirmed call writes nothing on stdout. Would act means at least one selected run would be pruned (`plan.totals.pruned > 0`). On `required` with a would-act plan, answer `confirmation-required` before any deletion or lock. On `required` with nothing to prune (every selected run would be kept), answer the kept runs as an applied result built from the plan without running the apply step (exit 3 via the existing verdict), as the preamble's arbitration says. With no archived run selected, keep `nothing-to-prune`.
- src/cli/definitions/prune.ts: drop `prompts` and `unprompted` (so `--json` is no longer refused with 64), drop `PRUNE_UNPROMPTED`, `PruneDeclined`, `PruneConfirmationMissing` and the clack prompt layer from `REAL_PRUNE_LAYERS`. Map `confirmation-required` to `ConfirmationRequiredError` with the message `confirmationRequiredMessage("prune", `delete ${names}`)`, where names are the would-prune runs' qualified names joined by `, `. Rewrite the help paragraph about confirmation ("Always prints a preview first, then asks for confirmation on a TTY …") to the new rule, and the `yes`/`dryRun` flag descriptions. Keep the rest of the help text.
- If src/infra/prompt.ts's `makeClackPromptLayer` and the Prompt port are still used by `init` or another command, leave them. If prune was their last user, knip will say so: remove only what becomes unused.
- Provider setup, app: split src/app/providerSetup.ts into a planning step that reads and probes and writes nothing, returning the plan, the current providers.json text (or null), whether model-routing.json exists, the paths and `wouldWrite`, and an apply step that writes exactly what `write: true` wrote today (backup, providers.json, and model-routing.json when `withRouting` and absent). Add a pure `providerSetupWouldWrite({ currentText, plannedText, withRouting, routingExists })` to src/domain/routing/providerSetup.ts. It is true unless providers.json exists with bytes equal to `JSON.stringify(plan.config, null, 2)` and (`withRouting` is false or model-routing.json exists).
- Provider setup, CLI (src/cli/definitions/agent.ts): flags become `dryRun` (`--dry-run`, `Report what would change and write nothing`), `yes` (`-y`, `--yes`, `Write the reconciled config (writes a timestamped backup first)`), `prune` and `withRouting` unchanged. Add `retiredOptions: { write: "--write is gone: pass --yes to write, or --dry-run to preview" }` (exit 64). Behaviour: `dry-run` answers the report (`write: false`) and writes nothing, so `--with-routing` no longer scaffolds on a preview. `yes` plans then applies (`write: true`). `required` with `wouldWrite` fails with `ConfirmationRequiredError`, message `confirmationRequiredMessage("agent setup providers", `write ${providerConfigPath}`)`. `required` without `wouldWrite` answers the report with exit 0. Keep the output schema and the render unchanged, apart from the summary's `(dry-run by default)` which becomes `(preview with --dry-run, write with --yes)`.
- Remove the `it.fails` markers from tests/integration/confirmPruneProviders.test.ts. That is the only change allowed to it. Do not edit tests/integration/helpers/pruneRepo.ts.
- Update existing tests that pinned the prompt, exit 1 / 64 or `--write`: tests/integration/pruneCommand.test.ts, tests/unit/prune.test.ts, tests/integration/prune.test.ts, tests/integration/agentSetupProviders.test.ts, tests/unit/routing/providerSetup.test.ts, tests/unit/cli/agent.test.ts, tests/integration/vibeProviderUpgrade.test.ts, tests/integration/agentGroupJson.test.ts.
- Add a table test for `providerSetupWouldWrite` in tests/unit/routing/providerSetup.test.ts.
- Run `pnpm gen:usage-spec` and `pnpm docs:cli`.

### Planned files to create

- (none)

### Planned files to edit

- `src/domain/prune.ts`
- `src/app/prune.ts`
- `src/cli/definitions/prune.ts`
- `src/app/providerSetup.ts`
- `src/domain/routing/providerSetup.ts`
- `src/cli/definitions/agent.ts`
- `tests/integration/confirmPruneProviders.test.ts`
- `tests/integration/pruneCommand.test.ts`
- `tests/unit/prune.test.ts`
- `tests/integration/agentSetupProviders.test.ts`
- `tests/unit/routing/providerSetup.test.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`
- `README.md`

### Optional files that may be edited

- `src/cli/definitions/shared.ts`
- `src/domain/confirmation.ts`
- `src/infra/prompt.ts`
- `src/ports/prompt.ts`
- `tests/integration/prune.test.ts`
- `tests/integration/pruneCostLedger.test.ts`
- `tests/unit/cli/agent.test.ts`
- `tests/integration/vibeProviderUpgrade.test.ts`
- `tests/integration/agentGroupJson.test.ts`
- `tests/integration/cliRefusedCodes.test.ts`
- `tests/integration/usageSpecExamples.test.ts`

### Boundary contracts

cli → app: prune's use case no longer requires the Prompt service. Its result says `confirmation-required` with the plan, and the definition only maps it to the error. The provider setup use case is split into plan (pure reads and probes, plus `wouldWrite`) and apply (writes). The definition chooses report, refuse or apply. domain: `providerSetupWouldWrite` is the single rule for 'nothing to do'.

### Test strategy

- would-write is false only for identical providers.json bytes with no routing scaffold owed — small · table · table over (file present, bytes equal, withRouting, routing exists) · in-phase
- an unconfirmed prune of only kept runs answers them as kept with exit 3 and deletes nothing — medium · example · exit 3, kept outcomes, archive folder and registry entry present · in-phase
- provider setup --dry-run --with-routing scaffolds no model-routing.json — medium · example · model-routing.json absent after the call · in-phase · providers-dry-run
- the prune use case never asks and answers confirmation-required before any deletion — small · example · use case result kind against fake ports with no Prompt provided · in-phase · terminal-refuses

### Implementation order

1. Domain: prune confirmation types and providerSetupWouldWrite, with their unit tests.
2. App: prune without Prompt; provider setup split into plan and apply.
3. CLI: prune.ts, then agent.ts.
4. Remove the acceptance markers and run the acceptance file.
5. Update the existing tests.
6. Regenerate the usage spec, reference and README CLI summary.

### Excluded scope

- `phax init --yes`, `archive --force`, `unlock --force`, `plans status --apply`: unchanged.
- What provider setup reports or writes on `--yes`, and its `--prune` and `--with-routing` options: unchanged.
- The `--write` mentions in src/app/loadRouting.ts messages (phase-05) and in docs (phase-12).

### Verification

tests/integration/confirmPruneProviders.test.ts passes with no `it.fails` left. `phax prune <archived run> --json` in a test repository exits 15 with one error line, and `phax agent setup providers --write` exits 64.

### Expected handoff content

The new prune result kinds, the provider setup plan/apply function names and signatures in src/app/providerSetup.ts, the `providerSetupWouldWrite` signature, the exact refusal sentences, whether the Prompt port and clack adapter were kept (and who still uses them), and the existing tests changed. Any deviation from the planned files, with the reason.

### Commit subject

`feat(cli): prune and agent setup providers confirm with --yes, refuse with 15`

### Commit body

phax prune no longer asks y/N: without --yes or --dry-run, a call that
would delete runs refuses with exit 15 on a terminal, without one and
under --json alike (it exited 1 and 64). phax agent setup providers
previews on --dry-run, writes on --yes and refuses an unconfirmed write
with 15; --write is retired with exit 64. A call with nothing to do
answers as before.

Provider setup is split into a planning step and an apply step so the
preview writes nothing, --with-routing included.

---

## phase-05 — Every printed command that acts carries --yes {#phase-05-next-steps-carry-yes}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief sets claude-opus-5-5 for this plan; the work is string changes plus a table test, so medium effort.

Every `phax resume`, `phax reset-phase`, `phax prune` and `phax agent setup providers` command line phax prints for its reader to run next in order to act includes `--yes`, and none still says `--write`.

### Detailed instructions

- Add `--yes` to the reset-phase command lines that lack it: src/domain/whatsNext.ts (the `phax reset-phase ${scenario.shortName} ${phaseArg}` command and the `followed by phax reset-phase ${scenario.shortName} ${scenario.phaseId}` sentence), src/app/resumeInstructions.ts (`phax reset-phase ${input.shortName} ${phaseId}`), src/app/resume.ts (`Use \`phax reset-phase ${shortName}\``), src/app/executePlan.ts (the two messages naming `phax reset-phase ${shortName}` …, string changes only), and src/domain/resetPhaseRefusal.ts (`Reset "…" first (\`phax reset-phase … …\`)`).
- src/cli/definitions/resetPhase.ts preview render: the two lines `phax resume ${q} will …` become `phax resume ${q} --yes will …`.
- src/app/loadRouting.ts: the two messages `Run \`phax agent setup providers --write\` to drop them …` become `--yes`, and so does the doc comment. Also update the doc comments in src/domain/routing/defaults.ts that mention `--write`.
- src/app/phaxContext.ts: the sentence `then run phax reset-phase and phax resume.` names no run. Leave it if no run name is in reach, and say so in the handoff; otherwise add the run and `--yes` to both.
- Do not edit src/app/fixLoop.ts, src/app/gates.ts or src/app/beforeGate.ts (they belong to the parallel `piped-writers` plan). fixLoop's 'followed by phax reset-phase' is prose without a run name and stays.
- Grep src/ for `phax resume`, `phax reset-phase`, `phax prune`, `agent setup providers` and `--write` once more, and fix any other printed command line meant to act. Leave help texts that describe a flag, and examples showing `--dry-run`.
- Create tests/unit/nextStepCommands.test.ts. (1) A table over the next-step builders for a rate limit, a usage limit, a network failure, exhausted gates, an acceptance-step pause, a held stop, an interactive stop and a refused close (buildWhatsNext and renderWhatsNext in src/domain/whatsNext.ts, and the resume-instructions builders in src/app/resumeInstructions.ts). Every rendered line holding `phax resume`, `phax reset-phase`, `phax prune` or `phax agent setup providers` must hold `--yes` and never `--write`. (2) An example over the reset-phase result and preview renders through the CLI runner with fake layers (the pattern of tests/integration/resetPhase.test.ts) and over `loadProviderConfig`'s obsolete-field refusal message. (3) A fitness scan of src/**/*.ts string literals: every literal matching `phax (resume|reset-phase|prune|agent setup providers) \$\{` holds `--yes`, with an explicit, commented allow-list for src/app/fixLoop.ts and for help texts.
- Update the existing tests asserting the old strings: tests/unit/whatsNext.test.ts, tests/unit/routing/loadRouting.test.ts, and any other one the change breaks.

### Planned files to create

- `tests/unit/nextStepCommands.test.ts`

### Planned files to edit

- `src/domain/whatsNext.ts`
- `src/app/resumeInstructions.ts`
- `src/app/resume.ts`
- `src/app/executePlan.ts`
- `src/domain/resetPhaseRefusal.ts`
- `src/cli/definitions/resetPhase.ts`
- `src/app/loadRouting.ts`
- `tests/unit/whatsNext.test.ts`
- `tests/unit/routing/loadRouting.test.ts`

### Optional files that may be edited

- `src/domain/routing/defaults.ts`
- `src/app/phaxContext.ts`
- `tests/unit/resumeInstructions.test.ts`
- `tests/integration/resetPhase.test.ts`
- `tests/integration/vibeProviderUpgrade.test.ts`
- `tests/unit/routing/vibeModelCatalog.test.ts`
- `tests/integration/executePlan.test.ts`
- `tests/integration/phaxContextSymlink.test.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`
- `README.md`

### Test strategy

- every next-step line naming a confirming command carries --yes and never --write, across rate limit, network, exhausted gates, acceptance step, held stop, phase reset and provider-file messages — small · table · per-scenario rendered lines checked against the --yes rule · in-phase · hints-include-yes
- no string literal in src/ prints a confirming command with a run name but without --yes — small · example · source scan with a documented allow-list · in-phase · hints-include-yes

### Implementation order

1. Change the strings in domain, then app, then cli.
2. Write the table test and the source scan.
3. Update the existing tests that pinned the old strings.

### Excluded scope

- src/app/fixLoop.ts, src/app/gates.ts, src/app/beforeGate.ts (owned by the piped-writers plan).
- Docs mentions of `--write` (phase-12).
- The structured next command on refusals (a spec non-goal).

### Verification

tests/unit/nextStepCommands.test.ts passes. A grep of src/ for `providers --write` finds nothing outside comments that describe the removal.

### Expected handoff content

Every file and line whose printed command changed, the allow-list of the source scan with the reason for each entry, and what happened with src/app/phaxContext.ts. Any deviation from the planned files, with the reason.

### Commit subject

`fix(cli): every printed resume, reset-phase and provider-setup command carries --yes`

### Commit body

Next-step lines that tell the reader to run phax reset-phase, phax resume
or phax agent setup providers now include --yes, and the provider-file
messages no longer name the retired --write. A table test over the pause
and stop scenarios and a source scan keep it so.

---

## phase-06 — Acceptance tests: project-scoped phax ls {#phase-06-ls-scope-acceptance}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief sets claude-opus-5-5 for this plan; the fixtures span linked repositories and phase worktrees and must be right the first time, as they freeze.
**Acceptance phase:** passed by phase-07
**Acceptance test files:** `tests/integration/helpers/lsScopeFixture.ts`, `tests/integration/lsScope.test.ts`

Write the frozen acceptance tests of `phax ls` scoping. By default it lists the current project (also from a phase worktree), and plain `ls` ignores a linked repository, even a broken one. `--linked` adds the linked code repository, fails on a broken link and is refused without one. `--all` lists the registry. Outside a project `ls` lists everything with exit 0, and a broken phax.json still refuses. Filters apply within the scope, `--complete` follows it, and an empty listing points to `--all` or `--linked`.

### Detailed instructions

- Create tests/integration/helpers/lsScopeFixture.ts. It builds a made-up phax home whose registry (registry.json under the home's runs state, laid out as src/app/registry.ts reads it; tests/integration/runList.test.ts shows how) holds runs of the namespaces garden, demo and refunds, with chosen states (including a failed run in garden and a failed run in demo). It also builds temporary git repositories: a `garden` project (phax.json `name: "garden"`), a process repository `garden-process` whose phax.json declares `code.root` naming an ignored, untracked nested checkout of the garden project (follow tests/fixtures/codeLink/linkedProject.ts for a valid link), a process repository whose `code.root` names a repository with an invalid phax.json, a project with no `code.root`, a git repository whose phax.json is not valid JSON, a phase worktree of a garden run (a linked worktree with a `.phax-context/` directory at its root), and a directory outside any git repository. No repository's phax.json sets `state.root`, so every project resolves the made-up phax home as its state root.
- Create tests/integration/lsScope.test.ts. Spawn the real CLI (tests/helpers/boundedSpawn.ts, `cliArgs`) with the made-up phax home in the environment (tests/helpers/isolatePhaxHome.ts) and the fixture directory as working directory, never the phase worktree.
- Mark every test `it.fails`. Each fails today on its assertion: today `ls` lists every namespace, `--all`/`--linked` are unknown options (exit 64), and outside a project `ls` exits 1.
- ls-lists-project: in garden, `phax ls --json`: every run has namespace garden and every garden run of the registry is there.
- ls-phase-worktree: in the garden phase worktree, `phax ls --json` lists only garden runs and exits 0.
- ls-ignores-broken-link: in the process repository whose link is broken, `phax ls --json` exits 0 and lists only that repository's namespace.
- ls-linked-lists-both: in garden-process, `phax ls --linked --json` holds the runs of garden-process and garden and none of demo.
- ls-linked-broken-refused: in the broken-link process repository, `phax ls --linked` exits 1, stdout lists nothing, and stderr names the link problem (the code root or the linked phax.json).
- ls-linked-without-link: in the project with no `code.root`, `phax ls --linked` exits 1, lists nothing, and stderr says there is no link (contains `links no code repository`).
- ls-all-lists-registry: in garden, `phax ls --all --json` holds the runs of garden, demo and refunds.
- ls-outside-lists-all: outside any git repository, `phax ls --json` lists the three namespaces and exits 0.
- ls-broken-config: in the repository whose phax.json is not valid JSON, `phax ls` exits 1 with its configuration error (`Config error:`) and lists nothing.
- ls-filter-in-scope: in garden, `phax ls --failed --json` lists only garden's failed run, and `phax ls --failed --all --json` lists both failed runs.
- ls-complete-scoped: in garden, `phax ls --complete` prints `short-name:state` lines for garden's runs only.
- ls-empty-names-all: in a project named garden with no failed run (build a registry variant), `phax ls --failed` in text mode prints a line containing `garden` and `phax ls --all`, and exits 0.
- ls-empty-names-linked: in garden-process with no failed run of its own, `phax ls --failed` prints a line containing `garden-process` and `phax ls --linked`, not `phax ls --all`, and exits 0.
- Name the criterion id in each test title.

### Planned files to create

- `tests/integration/helpers/lsScopeFixture.ts`
- `tests/integration/lsScope.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Boundary contracts

Consumer: an agent in one repository asking `phax ls`, and shell completion calling `phax ls --complete`. Producer: the ls command. Contract pinned: which runs are listed per scope; the run-list document's shape is unchanged.

### Test strategy

- plain ls in a project lists exactly that project's runs — medium · example · namespaces of the answered runs against the fixture registry · acceptance · ls-lists-project
- ls in a phase worktree lists the run's project — medium · example · namespaces of the answered runs · acceptance · ls-phase-worktree
- plain ls never reads the linked repository, even a broken one — medium · example · exit 0 and only the process repository's namespace · acceptance · ls-ignores-broken-link
- ls --linked lists the current and the linked namespaces only — medium · example · set of namespaces in the answer · acceptance · ls-linked-lists-both
- ls --linked with a broken link exits 1 naming the link problem — medium · example · exit code, empty stdout, stderr naming the link · acceptance · ls-linked-broken-refused
- ls --linked without a link exits 1 saying there is none — medium · example · exit code and stderr sentence · acceptance · ls-linked-without-link
- ls --all lists every namespace of the registry — medium · example · set of namespaces in the answer · acceptance · ls-all-lists-registry
- ls outside a project lists the phax home's registry with exit 0 — medium · example · exit code and namespaces · acceptance · ls-outside-lists-all
- a phax.json that does not load still refuses with exit 1 — medium · example · exit code and the Config error line · acceptance · ls-broken-config
- state filters apply within the default and --all scopes — medium · example · runs listed by --failed and by --failed --all · acceptance · ls-filter-in-scope
- ls --complete offers only the project's runs — medium · example · short-name:state lines against garden's runs · acceptance · ls-complete-scoped
- an empty project listing names the project and phax ls --all — medium · example · stdout line content and exit 0 · acceptance · ls-empty-names-all
- an empty process-repository listing names the project and phax ls --linked — medium · example · stdout line content and exit 0 · acceptance · ls-empty-names-linked

### Implementation order

1. Write the fixture helper and check each layout builds.
2. Write each test, see it fail on its assertion, mark it `it.fails`.
3. Confirm the file is green.

### Excluded scope

- Any change under src/ (phase-07).
- `--linked` combined with `--all`, and differing `state.root` values (phase-07's in-phase tests).

### Verification

Every test in tests/integration/lsScope.test.ts is marked `it.fails` and, unmarked, fails on its assertion against today's code.

### Expected handoff content

The two file paths, the fixture's exported builders and what each layout holds (namespaces, states, link validity), and the assertion each test fails on today. Any deviation from the planned files, with the reason.

### Commit subject

`test(cli): acceptance tests for project-scoped phax ls`

### Commit body

Add expected-failure acceptance tests for phax ls scoping: the current
project by default (phase worktrees included), --linked adding the linked
code repository, --all for the registry, the whole registry outside a
project, a broken phax.json still refused, filters and --complete within
the scope, and the empty-listing pointers. The next phase removes the
markers.

---

## phase-07 — Project-scoped phax ls with --all and --linked {#phase-07-ls-scope}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief sets claude-opus-5-5; the phase moves listing logic out of the CLI into a new use case that crosses the code link, so it takes high effort.

`phax ls` lists the current project's runs by default. `--all` lists the whole registry under the project's state root, and `--linked` adds the linked code repository's namespace, reading its phax.json only then. Outside a project it lists the phax home's registry with exit 0. Filters and `--complete` follow the scope, and an empty text listing points to `--all` or `--linked`.

### Detailed instructions

- Domain, src/domain/runList.ts: add a pure scope type `LsScope = { kind: "namespaces"; namespaces: readonly string[] } | { kind: "all" }` and `inScope(entry, scope): boolean`. Add a pure `emptyScopeLine(project: string, linksCode: boolean): string` returning `(no runs in ${project}; phax ls --all lists every project)` or `(no runs in ${project}; phax ls --linked adds the linked code repository)`.
- App, new src/app/lsScope.ts: `resolveLsScope({ cwd, home, all, linked })` returns the registries to read, each as `{ stateRoot, scope }`, plus the current config (or null outside a project) and the hint data. Rules. Outside a project, meaning `locatePhaxConfig(cwd)` from src/app/loadConfig.ts finds no git root or no phax.json: without `--linked`, read the phax home's registry (`home.path`) with scope `all`; with `--linked`, refuse with the no-link error. Inside a project, `loadConfig(cwd, home)`, whose failure keeps today's `Config error:` exit 1. Default: scope = [config.namespace] under config.stateRoot, and never read another phax.json. `--all`: scope `all` under config.stateRoot. `--linked`: when `config.code` is undefined, refuse `ls refused: phax.json links no code repository` (exit 1). Otherwise call `resolveCodeLink(config)` (src/app/codeLink.ts) with the git and file-system layers, then `loadConfig(link.path, home)` for the code repository's namespace and state root. Any failure refuses with exit 1 and a message naming the link (`ls refused: the linked code repository ${config.code.root}: ${reason}`). The scope is [config.namespace] under config.stateRoot plus [code.namespace] under code.stateRoot (one read when the state roots are equal).
- CLI, src/cli/definitions/ls.ts: add flags `all` (`List every run of the registry, every project`) and `linked` (`Also list the runs of the code repository phax.json links (code.root)`). Refuse the two together in the flags decoder (a Schema check on the flags struct), so the runner refuses the call with exit 64. Replace the body of `listRuns`: call `resolveLsScope`, read each registry, keep the entries `inScope`, and reconcile and filter them on state as today (filters apply within the scope). Compute `--complete` from the same scoped entries. Records pending stay computed only for rows of the current project's namespace, and are absent outside a project. Declare a new tagged error for the link refusals (exit 1, `MessageFields`, text the message prefixed `✗ `).
- Empty-scope line: in text mode, when the scope is the default (not `--all`, not `--linked`, inside a project) and the list is empty, render `emptyScopeLine(config.namespace, config.code !== undefined)` in place of `(no runs)`. Carry it to `render` through a module-level `WeakMap<RunListFile, string>` filled by `run`, as `completions` already does. The run-list document keeps its shape.
- Rewrite the `help` text of ls to say the scope rules (the current project by default, `--all`, `--linked`, outside a project), keeping the rest. Add examples `phax ls --all` and `phax ls --linked`.
- Remove the `it.fails` markers from tests/integration/lsScope.test.ts. That is the only change allowed to it and to tests/integration/helpers/lsScopeFixture.ts.
- Update tests/unit/cli/ls.test.ts, tests/integration/runList.test.ts, tests/integration/lsJsonContracts.test.ts and tests/integration/usageSpecCompleters.test.ts where they assume every namespace is listed.
- In-phase tests: tests/unit/lsScope.test.ts covers `inScope` and `emptyScopeLine` (table), `resolveLsScope` with different state roots for the two linked projects (two registries read, each namespace from its own), and `--linked --all` refused with 64 through the runner.
- Run `pnpm gen:usage-spec` and `pnpm docs:cli`.

### Planned files to create

- `src/app/lsScope.ts`
- `tests/unit/lsScope.test.ts`

### Planned files to edit

- `src/domain/runList.ts`
- `src/cli/definitions/ls.ts`
- `tests/integration/lsScope.test.ts`
- `tests/unit/cli/ls.test.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`
- `README.md`

### Optional files that may be edited

- `src/app/loadConfig.ts`
- `src/app/codeLink.ts`
- `src/app/registry.ts`
- `tests/integration/runList.test.ts`
- `tests/integration/lsJsonContracts.test.ts`
- `tests/integration/usageSpecCompleters.test.ts`
- `tests/unit/runList.test.ts`
- `tests/integration/phaseGuard.test.ts`

### Boundary contracts

cli → app: ls.ts consumes `resolveLsScope` (src/app/lsScope.ts), which answers the registries to read and their scopes, or a typed refusal (configuration error, no link, broken link). app → domain: `inScope` and `emptyScopeLine` in src/domain/runList.ts. app → ports: the code link is checked through the Git and FileSystem ports (resolveCodeLink). Only the `--linked` path reads the linked phax.json.

### Test strategy

- inScope keeps exactly the scope's namespaces, and all keeps every entry — small · table · expected membership per (scope, namespace) · in-phase · ls-lists-project
- --linked reads each namespace from its own project's state root when the roots differ — medium · example · runs listed from two made-up state roots · in-phase · ls-linked-lists-both
- --linked together with --all is a refused call with exit 64 — medium · example · refused line and exit code · in-phase
- the empty-scope line names the project and the right pointer — small · table · expected line per (project, linksCode) · in-phase · ls-empty-names-all

### Implementation order

1. Domain scope helpers and their tests.
2. src/app/lsScope.ts and its tests.
3. ls.ts flags, listing, completion, empty line, help.
4. Remove the acceptance markers, run the acceptance file.
5. Update the existing ls tests and regenerate the usage spec and reference.

### Excluded scope

- A new ls column or any change to the run-list document's shape.
- Scoping by repository path or workspace.
- Following any link but `code.root`, and following it without `--linked`.

### Verification

tests/integration/lsScope.test.ts passes with no `it.fails` left. `phax ls --linked --all` is refused with 64. `phax ls --complete` in a test project prints only that project's runs.

### Expected handoff content

The exports of src/app/lsScope.ts and their signatures, the domain helpers added to src/domain/runList.ts, the ls error tags and sentences, how the empty line reaches the render, and the existing tests changed. Any deviation from the planned files, with the reason.

### Commit subject

`feat(cli): phax ls lists the current project, with --all and --linked`

### Commit body

phax ls now lists the runs of the project it runs in. --all lists the
whole registry and --linked adds the linked code repository's runs,
reading its phax.json only then. Outside a project ls lists the phax
home's registry instead of failing. Filters and --complete follow the
scope, and an empty listing points to --all or --linked. --linked with
--all is a refused call.

Scope resolution is a new app use case (src/app/lsScope.ts) over pure
domain helpers; the run-list document keeps its shape.

---

## phase-08 — Help topics and short help, starting with the run family {#phase-08-help-topics-run-family}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief sets claude-opus-5-5; this phase designs a new command-library feature (topics, short-help layout, usage-spec emission) that later phases repeat, so it takes high effort.

The command library gains topics. A command's `--help` (and `phax help <command>`) is short: usage, summary, arguments, options, the exit codes it declares, examples and its topic names. `phax help <command> <topic>` prints one topic, and an unknown topic is refused with 64. The usage spec keeps every topic in full for the reference and offers topic names to completion. `phax run`, `phax resume` and `phax reset-phase` move their long help into topics without cutting it.

### Detailed instructions

- Contract (src/cli/commandLibrary/contract/command.ts and wherever commands are validated, e.g. define.ts / the misdeclared check in src/cli/commandLibrary/commander/run.ts): add an optional `topics?: ReadonlyArray<{ readonly name: string; readonly text: string }>` to a command (leaf commands only). Names are kebab-case and unique within the command. A misdeclaration (duplicate name, empty text, a name that is not kebab-case) is a defect, reported as other misdeclarations are.
- Program (src/cli/commandLibrary/contract/command.ts program shape, then src/cli/definitions/program.ts): add an optional program-level `exitLabels: Record<number, string>`. phax declares one short label per code of the README exit-code table (0–14, 15 `confirmation required`, 64, 70, 130).
- Short help (src/cli/commandLibrary/commander/commanderAdapter.ts and run.ts): the command's own help shows the summary, then its optional short `help` paragraph if it keeps one, then arguments and options as today, then `Exit codes:` with one `  <code>  <label>` line for 0 and every code in the command's `exits` and `verdicts` (sorted, deduplicated), then `Examples:`, then, when it declares topics, `Topics (phax help <command words> <topic>):` with the topic names on one line. `phax <command> --help` and `phax help <command>` print the same text.
- Topic call (src/cli/commandLibrary/commander/run.ts, `asHelp` or a step beside it): when the help command's words resolve to a leaf command and exactly one more non-option word follows, answer the topic. On stdout, print `phax <command words> — <topic>`, a blank line, then the topic text, and exit 0. If the command has no such topic, refuse with exit 64 and the line `error: phax <command words> has no topic '<word>'; topics: <a, b, …>` (or `has no topics` when it declares none). Under `--json` the refusal is the usual `refused` line.
- Usage spec (src/cli/commandLibrary/contract/usage.ts): a command's `long_help` becomes its topics in full, each as `<topic>` on its own line, a blank line, then the text, separated by blank lines, so `usage generate markdown` keeps them in docs/cli/reference.md under the command. When the program has `helpCommand`, emit a `cmd help` node holding, for every command that declares topics, nested `cmd` nodes following its group path, each with an `arg "[topic]"` whose choices are its topic names, so completion after `phax help run ` offers them. Check the KDL against the `usage` CLI (`usage generate markdown`, `usage complete-word --help` for the completion syntax).
- Move the long help of `run` (RUN_HELP in src/cli/definitions/run.ts) into topics. Required names: `gates` (gate reports), `acceptance` (the acceptance step and acceptance preflight), `hold` (`--hold`), `protected-paths`, `linked-plans` (linked process-repository plans), `configuration` (the configuration snapshot). Add more topics only for paragraphs that fit none of these (e.g. `extraction` for the extraction cache, `assignment` for assignment bounds, `interactive` for interactive phases). Do the same for `resume` (RESUME_HELP) and `reset-phase` (RESET_PHASE_HELP), choosing topic names from their paragraphs (e.g. resume: `handoff`, `acceptance`, `review-close`, `configuration`). Keep a one-or-two-sentence `help` only when it fits the budget. Move text, never cut or reword it, except where a sentence must name the topic it now lives in.
- Before moving, copy each of the three commands' current long help verbatim into tests/fixtures/helpTopics/run-family.json (`{ "run": "…", "resume": "…", "reset-phase": "…" }`). Create tests/unit/helpTopicsPreserved.test.ts. For every command in every tests/fixtures/helpTopics/*.json, split the fixture into sentences (on `. `, `.\n` and paragraph breaks, whitespace normalized) and assert each sentence appears verbatim in the command's short help or in one of its topics.
- Create tests/integration/helpBudget.test.ts. For every command of the contract catalogue, run `<words> --help` and `help <words>` in process through the runner (tests/helpers/runnerCall.ts). Assert both print the same text and that it has at most 300 whitespace-separated words, except for the commands in an explicit `PENDING_SPLIT` list, which holds exactly the commands still over budget at the end of this phase (computed, not guessed). Phases 10 and 11 empty it.
- Create tests/integration/helpTopics.test.ts for this phase's criteria. run-help-short: `phax run --help` holds the usage line, the options, an `Exit codes` section listing every code `run` declares, and the topic names with `phax help run <topic>`, in at most 300 words. help-topic-prints: `phax help run hold` exits 0, prints the `--hold [selection]` text, and none of the other topics' texts. help-unknown-topic-refused: `phax help run holds` exits 64 and lists run's topics. reference-keeps-topics: the committed docs/cli/reference.md section of `phax run` holds each of run's topics in full, byte-equal to what `phax help run <topic>` prints after its heading. topics-complete: `usage complete-word` against the generated phax.usage.kdl, after `phax help run `, offers gates, acceptance, hold, protected-paths, linked-plans and configuration.
- Add unit tests for the library pieces in tests/unit/commandLibrary/commander/helpTopics.test.ts: topic misdeclarations are defects, the exit-code section, the topic call and its refusal, and the usage-spec nodes, against a small made-up program.
- Run `pnpm gen:usage-spec` and `pnpm docs:cli`. Update the existing help and usage tests the new layout changes (tests/unit/commandLibrary/commander/help.test.ts, tests/unit/commandLibrary/commander/usage.test.ts, tests/integration/rootHelp.test.ts, tests/integration/usageSpecDeclarations.test.ts, tests/unit/commandLibrary/commander/programGains.test.ts).

### Planned files to create

- `tests/fixtures/helpTopics/run-family.json`
- `tests/unit/helpTopicsPreserved.test.ts`
- `tests/integration/helpBudget.test.ts`
- `tests/integration/helpTopics.test.ts`
- `tests/unit/commandLibrary/commander/helpTopics.test.ts`

### Planned files to edit

- `src/cli/commandLibrary/contract/command.ts`
- `src/cli/commandLibrary/contract/usage.ts`
- `src/cli/commandLibrary/commander/commanderAdapter.ts`
- `src/cli/commandLibrary/commander/run.ts`
- `src/cli/definitions/program.ts`
- `src/cli/definitions/run.ts`
- `src/cli/definitions/resume.ts`
- `src/cli/definitions/resetPhase.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`
- `README.md`

### Optional files that may be edited

- `src/cli/commandLibrary/contract/define.ts`
- `src/cli/commandLibrary/contract/index.ts`
- `src/cli/commandLibrary/contract/catalogue.ts`
- `src/cli/commandLibrary/contract/shapes.ts`
- `src/cli/commandLibrary/commander/shape.ts`
- `src/cli/commandLibrary/contract/conformance/cases.ts`
- `src/cli/commands/usageSpec.ts`
- `scripts/generate-usage-spec.ts`
- `src/cli/definitions/runOutcome.ts`
- `tests/unit/commandLibrary/commander/help.test.ts`
- `tests/unit/commandLibrary/commander/usage.test.ts`
- `tests/unit/commandLibrary/commander/programGains.test.ts`
- `tests/integration/rootHelp.test.ts`
- `tests/integration/usageSpecDeclarations.test.ts`
- `tests/integration/usageSpecLint.test.ts`
- `tests/integration/usageParity.test.ts`
- `tests/unit/commandLibrary/contract/exports.test.ts`

### Boundary contracts

Command library contract (consumer: every definition under src/cli/definitions/; producer: src/cli/commandLibrary). A command declares `topics: { name, text }[]`, and the program declares `exitLabels`. The library owns the short-help layout, the topic call and its refusal, and the usage-spec emission. Definitions only declare text. Consumer: the usage CLI and scripts/docs-cli.ts read `long_help` (topics in full) and the `cmd help` tree.

### Test strategy

- phax run --help is the short help with exit codes and topic names in at most 300 words — medium · example · printed text sections and word count · in-phase · run-help-short
- phax help run hold prints only the hold topic with exit 0 — medium · example · the hold topic text and absence of the other topics' texts · in-phase · help-topic-prints
- an unknown topic is refused with 64 listing run's topics — medium · example · exit code and the listed topic names · in-phase · help-unknown-topic-refused
- docs/cli/reference.md holds each of run's topics in full — medium · example · byte equality with phax help run <topic> output · in-phase · reference-keeps-topics
- shell completion after phax help run offers its topic names — medium · example · usage complete-word output against the generated spec · in-phase · topics-complete
- every sentence of the pre-split long help survives in the short help or a topic — small · metamorphic · sentences of the frozen fixture against short help plus topics · in-phase
- --help and phax help print the same text, within budget except the pending list — medium · table · every catalogue command's printed help and word count · in-phase · every-help-in-budget
- topic misdeclarations are defects and the exit-code section lists declared codes — small · example · defect output and expected help text of a made-up program · in-phase

### Implementation order

1. Capture the run-family fixture before touching any help text.
2. Contract: topics and exitLabels, with misdeclaration checks.
3. Short help layout and the topic call in the commander adapter and runner.
4. Usage-spec emission: long_help as topics, the help tree.
5. Move run, resume and reset-phase into topics.
6. Regenerate the spec and reference; write the integration tests and the budget test with its computed pending list.

### Excluded scope

- Splitting any command outside run, resume and reset-phase (phases 10 and 11).
- `--help=<topic>`, man pages, documentation-site changes (spec non-goals).
- Rewording help text beyond what the split needs.

### Verification

`phax run --help` prints at most 300 words and ends with the topic names. `phax help run hold` prints the hold text. docs/cli/reference.md under `phax run` holds every topic. tests/integration/helpBudget.test.ts lists exactly the commands still over budget.

### Expected handoff content

The `topics` and `exitLabels` contract shapes and their file paths, the topic names chosen for run, resume and reset-phase with the paragraphs each holds, the short-help layout, the usage-spec shape for topics and the help tree, the fixture JSON format and how helpTopicsPreserved.test.ts discovers fixtures, and the exact `PENDING_SPLIT` list grouped by family (artifact/plans/review vs the rest). Any deviation from the planned files, with the reason.

### Commit subject

`feat(cli): short --help with exit codes and topics; run, resume and reset-phase split`

### Commit body

A command's --help now prints the usage, summary, arguments, options,
the exit codes it declares, examples and its topic names, and
phax help <command> <topic> prints one topic (an unknown topic is
refused with 64). The usage spec keeps every topic in full, so the CLI
reference keeps the long text, and offers topic names to completion.

phax run, phax resume and phax reset-phase move their long help into
topics, unchanged; a fixture test checks no sentence was cut, and a
budget test holds every command's help to 300 words.

---

## phase-09 — Review the help split pattern {#phase-09-review-help-split}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium
**Mode:** interactive

A person reviews the first help split before phases 10 and 11 repeat it across every other command: the short-help layout, the exit-code labels, the topic names and boundaries of run, resume and reset-phase, and how the reference shows topics.

### Detailed instructions

- Review `phax run --help`, `phax resume --help`, `phax reset-phase --help` and `phax help run <topic>` for each topic. Check: does each short help give what an agent needs for the call, and do the topic names say where the long text lives?
- Review the exit-code labels in src/cli/definitions/program.ts against the README exit-code table.
- Review the topic boundaries: every paragraph of the old long help sits in one topic that a reader would look for (tests/fixtures/helpTopics/run-family.json holds the old text).
- Review docs/cli/reference.md under `phax run`, and the `phax help` section the usage spec now adds.
- The pattern at stake is repeated by phase-10 (artifact, plans and review families) and phase-11 (every other command). A correction here (a topic naming rule, the label wording, the short-help layout) is what those phases will copy.
- Corrections touch only the optional files below. Re-run `pnpm gen:usage-spec` and `pnpm docs:cli` after any help change.

### Planned files to create

- (none)

### Planned files to edit

- (none)

### Optional files that may be edited

- `src/cli/definitions/run.ts`
- `src/cli/definitions/resume.ts`
- `src/cli/definitions/resetPhase.ts`
- `src/cli/definitions/program.ts`
- `src/cli/commandLibrary/commander/commanderAdapter.ts`
- `src/cli/commandLibrary/commander/run.ts`
- `src/cli/commandLibrary/contract/usage.ts`
- `tests/integration/helpTopics.test.ts`
- `tests/integration/helpBudget.test.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`
- `README.md`

### Test strategy

- (none)

### Implementation order

1. Read the printed help and topics.
2. Correct in place, regenerate, close the stop with phax resume.

### Excluded scope

- Splitting other commands (phases 10 and 11).

### Verification

The gate passes on the reviewed tree. Any correction is committed with the close and carried to phases 10 and 11 under Review corrections.

### Expected handoff content

What the person changed (layout, labels, topic names or boundaries) and the rule phases 10 and 11 must follow as a result.

### Commit subject

`chore(cli): review the help split pattern`

### Commit body

Review stop after the first help split: the short-help layout, the
exit-code labels and the topic names and boundaries of run, resume and
reset-phase, before the other commands repeat the pattern.

---

## phase-10 — Help split: artifact, plans and review families {#phase-10-help-split-artifact-plans-review}

**Recommended model:** claude-sonnet-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief names claude-sonnet-5 for the mechanical help-split phases, which repeat a pattern the code already holds.

Every command of the `phax artifact` and `phax plans` groups and the review commands (`review-handoff`, `review-compliance`, `review-code`) prints a short help within 300 words. Long text moves into topics without being cut, and the reference keeps it.

### Detailed instructions

- Follow the pattern phase-08 set and phase-09 reviewed: the `topics` declaration on the command, short help layout, topic naming (kebab-case, named for what a reader looks up), and moving text verbatim. Read the handoffs and any Review corrections first.
- Scope: the commands in src/cli/definitions/artifact*.ts, src/cli/definitions/plans*.ts and src/cli/definitions/review.ts that are in the `PENDING_SPLIT` list of tests/integration/helpBudget.test.ts. A command already within budget is left untouched.
- Before moving, copy each split command's current long help verbatim into tests/fixtures/helpTopics/artifact-plans-review.json (keys: the command words joined by spaces, e.g. `artifact new plan`). tests/unit/helpTopicsPreserved.test.ts then checks it. Extend that test only if its fixture discovery needs it.
- Split each command's long help into topics. Keep a short `help` sentence only within budget. Do not reword.
- Remove the split commands from `PENDING_SPLIT`.
- Run `pnpm gen:usage-spec` and `pnpm docs:cli`. Update any existing test that pinned a moved help text.

### Planned files to create

- `tests/fixtures/helpTopics/artifact-plans-review.json`

### Planned files to edit

- `tests/integration/helpBudget.test.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`
- `README.md`

### Optional files that may be edited

- `src/cli/definitions/artifact.ts`
- `src/cli/definitions/artifactNew.ts`
- `src/cli/definitions/artifactDecide.ts`
- `src/cli/definitions/artifactRevise.ts`
- `src/cli/definitions/artifactStatus.ts`
- `src/cli/definitions/artifactTransitions.ts`
- `src/cli/definitions/artifactMigrations.ts`
- `src/cli/definitions/artifactSchema.ts`
- `src/cli/definitions/plansLint.ts`
- `src/cli/definitions/plansOverview.ts`
- `src/cli/definitions/plansStatus.ts`
- `src/cli/definitions/plansEstimate.ts`
- `src/cli/definitions/plansOverlap.ts`
- `src/cli/definitions/review.ts`
- `tests/unit/helpTopicsPreserved.test.ts`
- `tests/integration/usageSpecExamples.test.ts`

### Test strategy

- every sentence of the artifact, plans and review commands' long help survives in short help or topics — small · metamorphic · sentences of the frozen fixture against short help plus topics · in-phase
- the artifact, plans and review commands print at most 300 words and the same text for --help and phax help — medium · table · printed help and word count per command · in-phase · every-help-in-budget

### Implementation order

1. Capture the fixture.
2. Split each command in PENDING_SPLIT of this family.
3. Shrink PENDING_SPLIT, regenerate the spec and reference.

### Excluded scope

- Commands outside the artifact, plans and review families (phase-11).
- Changes to the command library.

### Verification

No artifact, plans or review command remains in `PENDING_SPLIT`. `phax help artifact new plan` lists its topics when it has any, and the reference keeps their text.

### Expected handoff content

The commands split, with their topic names, the commands left in PENDING_SPLIT, and any help text that could not be moved verbatim and why. Any deviation from the planned files, with the reason.

### Commit subject

`docs(cli): short help and topics for the artifact, plans and review commands`

### Commit body

Move the long help of the artifact, plans and review commands into
topics, unchanged, so each --help fits in 300 words; the CLI reference
keeps every topic in full.

---

## phase-11 — Help split: every remaining command {#phase-11-help-split-remaining}

**Recommended model:** claude-sonnet-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief names claude-sonnet-5 for the mechanical help-split phases, which repeat a pattern the code already holds.

Every remaining command prints a short help within 300 words, so the budget holds across the whole contract catalogue with no exception. Long text moves into topics without being cut.

### Detailed instructions

- Follow the same pattern as phase-08 and phase-10, with any correction phase-09 recorded.
- Scope: every command still in `PENDING_SPLIT` of tests/integration/helpBudget.test.ts (agent, architecture, archive, brief, completions, cost, finding, init, ls, path, prune, publish-pr, records, records explain, report, schema, security, session-info, sessions (enter, enter-phase, shell, open), skills, unlock, validate, adjust-plan: only those over budget).
- Before moving, copy each split command's current long help verbatim into tests/fixtures/helpTopics/remaining.json.
- Split, then delete `PENDING_SPLIT` from tests/integration/helpBudget.test.ts, so the test holds every command of the catalogue to 300 words and to `--help` equal to `phax help <command>`.
- Run `pnpm gen:usage-spec` and `pnpm docs:cli`. Update any existing test that pinned a moved help text.

### Planned files to create

- `tests/fixtures/helpTopics/remaining.json`

### Planned files to edit

- `tests/integration/helpBudget.test.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`
- `README.md`

### Optional files that may be edited

- `src/cli/definitions/agent.ts`
- `src/cli/definitions/architecture.ts`
- `src/cli/definitions/archive.ts`
- `src/cli/definitions/brief.ts`
- `src/cli/definitions/completions.ts`
- `src/cli/definitions/cost.ts`
- `src/cli/definitions/finding.ts`
- `src/cli/definitions/init.ts`
- `src/cli/definitions/ls.ts`
- `src/cli/definitions/path.ts`
- `src/cli/definitions/prune.ts`
- `src/cli/definitions/publishPr.ts`
- `src/cli/definitions/records.ts`
- `src/cli/definitions/recordsExplain.ts`
- `src/cli/definitions/report.ts`
- `src/cli/definitions/schema.ts`
- `src/cli/definitions/security.ts`
- `src/cli/definitions/sessionInfo.ts`
- `src/cli/definitions/sessions.ts`
- `src/cli/definitions/skills.ts`
- `src/cli/definitions/unlock.ts`
- `src/cli/definitions/validate.ts`
- `src/cli/definitions/adjustPlan.ts`
- `src/cli/definitions/program.ts`
- `tests/unit/helpTopicsPreserved.test.ts`
- `tests/integration/usageSpecExamples.test.ts`
- `tests/integration/rootHelp.test.ts`

### Test strategy

- every command of the contract catalogue prints at most 300 words, the same for --help and phax help, with no exception list — medium · table · printed help and word count per catalogue command · in-phase · every-help-in-budget
- every sentence of the remaining commands' long help survives in short help or topics — small · metamorphic · sentences of the frozen fixture against short help plus topics · in-phase

### Implementation order

1. Capture the fixture.
2. Split each remaining command over budget.
3. Delete PENDING_SPLIT, regenerate the spec and reference.

### Excluded scope

- Changes to the command library.
- Group-level help that is not in the contract catalogue, unless it is over budget.

### Verification

tests/integration/helpBudget.test.ts has no exception list and passes over the whole catalogue.

### Expected handoff content

The commands split with their topic names, confirmation that PENDING_SPLIT is gone, and any text that could not be moved verbatim and why. Any deviation from the planned files, with the reason.

### Commit subject

`docs(cli): short help and topics for every remaining command`

### Commit body

Move the long help of the remaining commands into topics, unchanged, so
every command's --help fits in 300 words; the budget test now holds the
whole contract catalogue with no exception.

---

## phase-12 — Docs: upgrade notes, machine answers and exit code 15 {#phase-12-docs}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief sets claude-opus-5-5 for this plan's phases; the docs must match the shipped behaviour exactly.

The documentation tells script and agent authors what changed: docs/upgrading.md has the 0.46.0 entry, docs/json-output.md documents previews on `--dry-run` only and exit 15, the README exit-code table has 15, and no doc still tells a reader to pass `--write`.

### Detailed instructions

- docs/upgrading.md: add (or extend, if present) the `### 0.46.0` section above `### 0.45.0`, following the spec's §6 example. It names each change with before → after: previews need `--dry-run`; exit 15; prune's prompt removed and its 1 and 64 for an unconfirmed call → 15; `agent setup providers` `--write` → `--yes` and its report → `--dry-run` (and `--with-routing` scaffolds only with `--yes`); `phax ls` scoped to the current project with `--all` and `--linked`, and listing everything outside a project; short `--help` with topics (`phax help run`, `phax help run hold`).
- docs/json-output.md: rewrite the sentence at line 137 as the spec's §6 'after' says. The `preview` outcome of `resume` and `reset-phase` comes only from `--dry-run` (`run`'s answer keeps `dry-run`). Add a bullet for exit 15 under the exit codes ('confirmation required: the command would act; pass `--yes` to proceed or `--dry-run` to preview'). Drop prune from the commands that refuse `--json` in their prompting mode. Fix any other sentence there about prune's prompt.
- README.md: add the row `| 15   | Confirmation required: the command would act; pass --yes, or --dry-run to preview |` between 14 and 64, aligned with the table. Replace `phax agent setup providers --write` (around line 699) with `--yes`. Leave the generated CLI summary section to `pnpm docs:cli`.
- Replace the remaining `--write` instructions: docs/model-routing.md (two places), docs/phax-home.md, docs/model-catalog.md (prose outside any generated block only; `pnpm gen:model-catalog --check` must stay green), docs/cli/inventory.md (the flags column: `--dry-run`, `--yes`, `--prune`, `--with-routing`; also add `--dry-run` to resume and reset-phase rows and `--all`, `--linked` to ls if the inventory lists flags).
- Make sure the exit-code labels in src/cli/definitions/program.ts (phase-08) match the README table's wording for 15. Change only the label strings if they differ, and regenerate.
- Create tests/integration/readmeExitCodes.test.ts: the README exit-code table has a row for 15 naming `--yes` and `--dry-run`, and every code in the program's `exitLabels` has a README row.
- Run `pnpm docs:cli` last so the README CLI summary stays in step.

### Planned files to create

- `tests/integration/readmeExitCodes.test.ts`

### Planned files to edit

- `docs/upgrading.md`
- `docs/json-output.md`
- `README.md`
- `docs/model-routing.md`
- `docs/phax-home.md`

### Optional files that may be edited

- `docs/model-catalog.md`
- `docs/cli/inventory.md`
- `src/cli/definitions/program.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`

### Test strategy

- the README exit-code table has a row for 15 naming --yes and --dry-run — small · example · the parsed README table · in-phase · contract-lists-15
- every exit label the program declares has a README row — small · table · program exitLabels against the README table rows · in-phase

### Implementation order

1. README exit-code table and its test.
2. docs/json-output.md.
3. docs/upgrading.md.
4. The remaining --write mentions.
5. Regenerate the CLI summary.

### Excluded scope

- Documentation-site changes beyond what the regenerated reference brings (a spec non-goal).
- Archived briefs and plans under docs/briefs/archive and docs/plans/archive: history, left as written.
- NEXT_STEPS.md.

### Verification

A grep of README.md and docs/ (outside archive folders and specs) for `providers --write` finds nothing. The README table has 15, and docs/json-output.md's exit-code list has 15.

### Expected handoff content

The sections added or rewritten in each doc, the exact README row, and any `--write` mention left on purpose with its reason. Any deviation from the planned files, with the reason.

### Commit subject

`docs: upgrade notes for 0.46.0, exit code 15 and previews on --dry-run`

### Commit body

docs/upgrading.md names each change of this release for script and agent
authors: previews on --dry-run, exit 15 for an unconfirmed call, prune's
prompt removed, provider setup writing on --yes, phax ls scoped to the
project with --all and --linked, and short --help with topics.
docs/json-output.md and the README exit-code table document exit 15, and
no doc still tells a reader to pass --write.
