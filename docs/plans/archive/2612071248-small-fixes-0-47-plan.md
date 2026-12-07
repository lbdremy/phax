---
status: Completed
source-spec: docs/specs/2612071047-small-fixes-0-47.md
completes-spec: true
approved:
  date: 2026-12-07
  baseline: 8836a32
---
# Small fixes 0.47

Three small, independent fixes to shipped behaviour, one phase each, every phase carrying its own docs (no docs phase).

1. phase-01 — A gate refusal (a refused gate or acceptance report step, or a refused before-gate protected writer: the `GateStepRefused` pause) persists `stoppedReason: "gate_refused"` instead of `gates_exhausted`. Phase state, run state, lastError, resume instructions, whats-next, the `gate.refused` trace, the `paused`/`gate-refused` outcome and exit 4 stay the same. `phax session-info` and run-status show the new value because it is what gets persisted. resume and reset-phase key on the phase state and do not change.
2. phase-02 — The npm launcher (`npm/bin/phax`) shows its update notice only when the cached latest is strictly newer by SemVer 2.0.0 precedence, and names `mise upgrade npm:@lbdremy/phax` when its own file lies under a mise `installs/npm-lbdremy-phax/` directory. Otherwise it names `npm update -g @lbdremy/phax`. The launcher's own path becomes a config value (`launcherPath`), so tests pass a path of their own and the launcher still reads no process environment.
3. phase-03 — The usage spec generator writes one `env "<NAME>" help="<description>"` node per command variable in place of the `after_long_help "Environment: …"` note. The command library stops the program on a command variable without a description. `phax.usage.kdl` and `docs/cli/reference.md` are regenerated with the package scripts.

No persisted shape moves: run-status `stoppedReason` is a free `NonEmptyString` in the current shape and in every frozen one. So nothing is frozen under `src/schemas/history/`, and no guard needs lifting. If a phase finds a shape that must move after all, it stops and says so in its handoff instead of freezing one.

The operator moves the usage pin to 7.5.0 before the run (`mise.toml`, `mise.lock`, PR #304). No phase edits `mise.toml` or `mise.lock`, and none runs `mise install` or `mise lock`. Protected files no phase edits: phax.json, .oxlintrc.json, .oxfmtrc.json, knip.json, knip-baseline.json, lint-baseline.json, tsconfig*.json, vitest configs, tests/unit/architecturalGuards*.test.ts, .github/**, and the baseline scripts.

The spec's arbitrated questions are settled by the operator: q-hint is own-path, q-phase-state is stop-reason-only, q-env-default is help-text. All tests are in-phase. The operator asked for three phases, so the plan declares no acceptance pair.

## Gate profile

`standard`

## Required commands

- (none)

No new command: every phase runs only the package scripts the `standard` gate profile already runs, plus `pnpm gen:usage-spec` and `pnpm docs:cli`, which are existing package scripts.

## Technical arbitrations

- The mise hint is `mise upgrade npm:@lbdremy/phax`. mise's `upgrade [TOOL@VERSION]...` takes the tool by its backend-qualified name, and `npm:@lbdremy/phax` is the name of the operator's npm-backend install (`installs/npm-lbdremy-phax/`). Loss accepted: an install pinned to an exact version in a mise config needs `mise upgrade --bump npm:@lbdremy/phax` (or an edited pin). The hint names the plain command, which upgrades the default `latest`/prefix pin, and it is one line the operator can adapt.
- Mise detection is by the launcher's own file path (q-hint: own-path). The path is matched on a `installs/npm-lbdremy-phax/` directory segment, with either separator. The path comes from a `launcherPath` config value that `productionConfig()` fills with `__filename`. Loss accepted: a relocated or re-laid-out mise data directory, pnpm and volta installs all get the npm hint, as today.
- The SemVer compare is written inside the launcher, with no dependency. An unparseable running or cached version means no notice. Loss accepted: a hand-written comparator, pinned by its own table test, instead of a vetted library.
- The Markdown that usage 7.5.0's `generate markdown` writes for an env node is not pinned by the plan. phase-03 regenerates the reference with `pnpm docs:cli` and records the exact rendering in its handoff. Its tests assert only an Environment heading on the command's entry, listing each variable with its help, and no bare `Environment: …` line. Loss accepted: the reference's exact layout follows usage, not phax.
- The env node's help is the variable's description verbatim, default parenthetical included (q-env-default: help-text). There is no `default_note` on env nodes. Loss accepted: a tool reading `usage generate json` gets a command variable's default only as prose.
- The check for an undescribed command variable sits beside `backingMisdeclared` in `src/cli/commandLibrary/commander/run.ts`, one more program-shape defect checked before any command runs. Loss accepted: the check runs on every program start, as the other shape checks do.
- Each phase carries its own docs and NEXT_STEPS.md ticks. There is no separate docs phase. Loss accepted: phase-01 and phase-02 both touch docs/upgrading.md (phase-01 adds the 0.47.0 entry, phase-02 adds the mise route to the opening block and a launcher line to the entry), and NEXT_STEPS.md is touched by all three phases.

---

## phase-01 — A gate refusal persists its own stop reason {#phase-01-refusal-stop-reason}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief for this run names claude-opus-5-5 at medium as the model for every phase, in place of the policy default claude-sonnet-5-5.

A run stopped by a gate refusal (a refused gate or acceptance report step, or a refused before-gate protected writer) persists `stoppedReason: "gate_refused"`. Every reader of the run can then tell it from fix-attempt exhaustion by a field: `phax session-info` in text and `--json`, run-status.json, `phax ls`, and the records. Everything else about the pause stays as it is today.

### Detailed instructions

- In `src/domain/reducer.ts`, case `GateStepRefused` (around line 590), change the `PersistState` patch's `run.stoppedReason` from `"gates_exhausted"` to `"gate_refused"`. Change nothing else in that transition: the target `run: "interrupted"`, `phase: { state: "gates_exhausted", attempt }`, the `lastError` wording, the `WriteResumeInstructions` effect (kind `gate_refused`), the trace and every other effect stay as they are. Update the comment above the case: the refusal reuses the exhaustion pause's phase state and run state, but persists its own stop reason.
- Leave `FixAttemptsExhausted` untouched: it keeps `stoppedReason: "gates_exhausted"`.
- Do not touch `src/domain/state.ts`, the transition matrix, resume (`RunResumeRequested`) or reset (`PhaseResetRequested`). They key on the phase state `gates_exhausted`, which does not change. Confirm with a grep that nothing in `src/` compares `stoppedReason` with `"gates_exhausted"`. If something does, report it in the handoff.
- Do not touch `src/schemas/status.ts` or anything under `src/schemas/history/`: `stoppedReason` stays `NonEmptyString`. If a schema or frozen shape turns out to need a change, stop and say so in the handoff.
- Update the tests that pin the refusal's stop reason: `tests/unit/reducerGateRefusal.test.ts` (the test at line ~47 says `persists stoppedReason gates_exhausted`: rename it and expect `gate_refused`), `tests/integration/gateRefusal.test.ts` (run-status at ~line 239 expects `gate_refused`, phase status still `gates_exhausted`, no fix attempt counted), and `tests/integration/beforeGateWriters.test.ts` (~line 97, a refused before-gate writer: `stoppedReason: "gate_refused"`, and assert `lastError` starts with `Before-gate step`). Keep `tests/unit/reducer.test.ts`'s FixAttemptsExhausted test asserting `gates_exhausted`.
- Grep `tests/` for other assertions of `stoppedReason: "gates_exhausted"` on a refusal path, and update only those that are refusals. Candidates: tests/integration/acceptancePhases.test.ts, acceptancePairReview.test.ts, agentCommandGrants.test.ts, helpers/confirmRunFixture.ts, executePlan.test.ts, gateLogTrailer.test.ts, tests/helpers/property/reducerInputs.ts. Exhaustion cases (e.g. protectedPathsGate.test.ts ~line 744, the protected-file-left-changed exhaustion) keep `gates_exhausted`.
- In `tests/integration/gateRefusal.test.ts`, keep the existing case at ~line 232 ('pauses like exhaustion, and resume runs the gate first with the full fix budget') green: it is the refusal-resume test the spec names. Where it reads run-status, the refused stop now carries `gate_refused`. Also keep the exit 4 / paused `gate-refused` / resume-instructions assertions of the case at ~line 210 as they are.
- In `tests/integration/sessionInfo.test.ts`, add a case using the existing run-status writer (its `extra: { stoppedReason, lastError }` parameter) with `stoppedReason: "gate_refused"` and a `Gate step refused: …` lastError. Assert the text output carries `Stopped reason:   gate_refused` (the exact spacing the command prints today) and that `--json`'s `stoppedReason` is `"gate_refused"`.
- In `tests/integration/resetPhase.test.ts`, add a case (or extend an existing gates_exhausted one) for a run stopped by a refusal: run `interrupted`, phase `gates_exhausted`, `stoppedReason: "gate_refused"`. Assert that `phax reset-phase <run> <phase> --yes` resets the phase and leaves the run's `stoppedReason` as `phase_reset`, as for an exhausted phase. Follow the file's existing fixture pattern. Every test that spawns the phax CLI uses its own temporary repository as its working directory.
- Optionally add an accepted run-status case holding `"stoppedReason": "gate_refused"` to `tests/behaviourCorpus/cases/formats/run-status.json`, as documentation, if that file's format makes it a one-entry addition.
- docs/upgrading.md: add a `### 0.47.0` entry above 0.46.0, with the bullet from the spec's §11. **A refused gate stop says so.** A gate step that refuses to run, or a before-gate writer phax refuses, now records `stoppedReason: "gate_refused"` in run-status and `phax session-info`, where it recorded `gates_exhausted`. The phase stays `gates_exhausted` and the exit code stays 4. A script that found every gate stop by `gates_exhausted` matches both values. Include the `phax session-info garden-sync --json | jq .stoppedReason   # "gate_refused"` example. Runs paused before 0.47.0 keep `gates_exhausted` and are not rewritten.
- docs/json-output.md: add one sentence where the paused outcome / exit 4 is documented: `phax session-info --json`'s `stoppedReason` is `gate_refused` for a refused gate stop and `gates_exhausted` for exhaustion.
- NEXT_STEPS.md: tick the small follow-up 'A refusal stops with its own reason, not `gates_exhausted`' (~line 444): `- [x]`, with a short note that it shipped as stop-reason-only in 0.47.0, the phase state unchanged. Touch no other entry.

### Planned files to create

- (none)

### Planned files to edit

- `src/domain/reducer.ts`
- `tests/unit/reducerGateRefusal.test.ts`
- `tests/integration/gateRefusal.test.ts`
- `tests/integration/beforeGateWriters.test.ts`
- `tests/integration/sessionInfo.test.ts`
- `tests/integration/resetPhase.test.ts`
- `docs/upgrading.md`
- `docs/json-output.md`
- `NEXT_STEPS.md`

### Optional files that may be edited

- `tests/unit/reducer.test.ts`
- `tests/integration/acceptancePhases.test.ts`
- `tests/integration/acceptancePairReview.test.ts`
- `tests/integration/agentCommandGrants.test.ts`
- `tests/integration/executePlan.test.ts`
- `tests/integration/gateLogTrailer.test.ts`
- `tests/integration/helpers/confirmRunFixture.ts`
- `tests/helpers/property/reducerInputs.ts`
- `tests/behaviourCorpus/cases/formats/run-status.json`
- `docs/state-machine.md`

### Boundary contracts

domain → ports (PersistState effect): the reducer's `PersistState` patch is the producer, and the run-status writer, then every reader (session-info, `phax ls`, records), are the consumers. The contract is the existing `stoppedReason: NonEmptyString`, and only the value written for `GateStepRefused` changes. No schema moves.

### Test strategy

- GateStepRefused persists stoppedReason gate_refused, with its run/phase targets, lastError and other effects unchanged — small · example · expected PersistState patch and target state · in-phase · ac-refused-step-reason
- FixAttemptsExhausted still persists stoppedReason gates_exhausted — small · example · expected PersistState patch · in-phase · ac-exhaustion-reason
- a configured gate step reporting refused leaves run-status interrupted with gate_refused, the phase gates_exhausted, and no fix attempt counted — medium · example · run-status.json and phase status.json contents, prompt count · in-phase · ac-refused-step-reason
- a refused before-gate protected writer persists gate_refused with a lastError starting Before-gate step — medium · example · run-status.json contents · in-phase · ac-refused-writer-reason
- the refusal pause still exits 4 with a paused gate-refused outcome and the same resume instructions — medium · example · exit code, outcome reason and resume-instructions.md text as today · in-phase · ac-pause-unchanged
- session-info prints Stopped reason gate_refused in text and stoppedReason gate_refused under --json — medium · example · expected text line and JSON field · in-phase · ac-session-info
- resume after a refusal runs the gate first with the full fix budget and commits when it passes — medium · example · the existing refusal-resume expectations · in-phase · ac-resume-after-fix
- reset-phase on a refused run resets the phase and records stoppedReason phase_reset — medium · example · run-status.json after reset · in-phase · ac-reset-after-refusal

### Implementation order

1. Change the reducer's GateStepRefused patch and its unit test.
2. Update the integration tests that pin the refusal's run-status (gateRefusal, beforeGateWriters, and any other refusal path found by grep).
3. Add the session-info and reset-phase cases.
4. Write the docs: upgrading 0.47.0 entry, json-output sentence, NEXT_STEPS tick.

### Excluded scope

- A new phase state for a refusal; any change to src/domain/state.ts, the transition matrix, resume or reset-phase logic.
- Any schema change under src/schemas/, frozen shapes under src/schemas/history/, or a new @lbdremy/phax-schemas.
- The paused outcome's reason, exit codes, resume-instructions text, whats-next and the gate.refused trace.
- The launcher and the usage spec (phase-02, phase-03).

### Verification

`grep -rn '"gates_exhausted"' src/domain/reducer.ts` shows the stop reason only in the FixAttemptsExhausted patch, and the phase-state targets are unchanged. The refusal integration tests read `gate_refused` from run-status.json while the phase status reads `gates_exhausted`, and the refusal-resume test passes unchanged in what it expects of the resume.

### Expected handoff content

Record the one-line reducer change (`src/domain/reducer.ts`, GateStepRefused patch). List every test file whose expectation moved from `gates_exhausted` to `gate_refused`, and every one kept at `gates_exhausted` because it is exhaustion. Name the new session-info and reset-phase test cases. Confirm that nothing in src compares stoppedReason and that no schema moved. Explain any deviation from the planned file lists.

### Commit subject

`fix(run): persist gate_refused as the stop reason of a gate refusal`

### Commit body

A refused gate or acceptance report step, or a refused before-gate protected writer, used to persist stoppedReason gates_exhausted, the same value as fix-attempt exhaustion. It now persists gate_refused, so session-info, run-status and the records tell the two apart by a field. The phase state stays gates_exhausted, and resume, reset-phase, the paused gate-refused outcome, the resume instructions and exit 4 are unchanged. No persisted shape moves: stoppedReason is a free non-empty string. Documented in docs/upgrading.md (0.47.0) and docs/json-output.md.

---

## phase-02 — Launcher update notice: only a newer release, with the hint that fits the install {#phase-02-launcher-update-notice}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief for this run names claude-opus-5-5 at medium as the model for every phase, in place of the policy default claude-sonnet-5-5.

The npm launcher announces an update only when the cached latest release is strictly newer than the running version by SemVer 2.0.0 precedence, so it never offers a downgrade. It names `mise upgrade npm:@lbdremy/phax` when it runs from a mise install, and `npm update -g @lbdremy/phax` otherwise.

### Detailed instructions

- `npm/bin/phax` is plain Node (CommonJS, no dependencies) and must read no process environment. `tests/unit/npmLauncherConfig.test.ts` forbids the word `env` (regex `\benv\b`) anywhere past the shebang, and any `process[` index. Keep every new identifier, comment and string free of the standalone word `env`.
- Add a `launcherPath` value to `productionConfig()`, set to `__filename`: the launcher's own file, from where it runs. Document it in the comment above as the path used to choose the update hint.
- Add `compareVersions(a, b)` (or similarly named) implementing SemVer 2.0.0 precedence. Parse `MAJOR.MINOR.PATCH[-PRERELEASE][+BUILD]`, with numeric identifiers without leading zeros, and return null when either side does not parse. Compare major, minor, patch numerically. A version with a prerelease precedes the same version without one. Compare prerelease identifiers left to right: numeric ones numerically, alphanumeric ones in ASCII order, a numeric one before an alphanumeric one, and a shorter list before a longer one it prefixes. Ignore build metadata. Add `isNewer(running, latest)`, which returns true only when both parse and latest is strictly greater.
- Add `updateHint(launcherPath)`: when the path contains a directory segment sequence `installs/npm-lbdremy-phax/` (with `/` or `\\` separators), return `mise upgrade npm:@lbdremy/phax`. Otherwise return `npm update -g @lbdremy/phax`.
- In `checkForUpdate(config)`, keep the cache read and the background refresh exactly as they are. Replace the `cache.latest !== config.version` condition with `typeof cache.latest === "string" && isNewer(config.version, cache.latest)`. Print the same two lines as today: `\nphax: update available v<running> → v<latest>\n` then `  to update: <updateHint(config.launcherPath)>\n\n`. Do not change the update interval, the timeout, the download or the redirect path.
- Export `compareVersions`/`isNewer` and `updateHint` from `module.exports` so tests can drive them.
- `tests/helpers/launcherFixture.ts`: add `launcherPath: string` to the `LauncherConfig` type. `testConfig` spreads `productionConfig()`, so it inherits the repo's real `npm/bin/phax` path (an npm-like path) and tests override `launcherPath` as needed.
- `tests/unit/npmLauncherConfig.test.ts`: add an assertion that `productionConfig().launcherPath` is the launcher's own file (`LAUNCHER_SOURCE`, resolved). Keep the 'reads no process.env' test as is.
- Create `tests/unit/npmLauncherVersions.test.ts`, a table over `isNewer`. The spec pairs (running → cached): `0.47.0-rc.1 → 0.47.0`, `0.47.0-rc.2 → 0.47.0-rc.10`, `0.47.0-alpha → 0.47.0-alpha.1`, `0.47.0-1 → 0.47.0-alpha`, `0.47.0 → 0.47.1-rc.1` and `0.9.0 → 0.10.0` are all newer; `0.47.0 → 0.47.0-rc.1` is not. Add boundary rows: equal versions, `0.47.0 → 0.46.0`, `not-a-version`, `v0.48.0` (leading v is not SemVer), a leading-zero `0.047.0`, `0.47.0+build.1 → 0.47.0` (equal), and an empty string, all not newer. Add `updateHint` examples: a path under `<home>/.local/share/mise/installs/npm-lbdremy-phax/0.47.0/node_modules/.bin/phax` gives the mise command, and a global npm prefix path (`/usr/local/lib/node_modules/@lbdremy/phax/bin/phax`) gives the npm command.
- Create `tests/integration/npmLauncherUpdateNotice.test.ts`, which drives `checkForUpdate` against a temporary home of the test's own (mkdtemp, removed afterwards). Write `<home>/.phax/bin/.update-check.json` as `{ latest, checkedAt: Date.now() }`, so it is fresh and no refresh starts. Build the config with `testConfig(home, server, { version, launcherPath })` and a fixture server, so a stray refresh never reaches the network. Spy on `process.stderr.write`. Cases: running 0.47.0 with cache 0.46.0 prints no `update available` and no `to update:`; equal prints nothing; `not-a-version` prints nothing; 0.48.0 prints `phax: update available v0.47.0 → v0.48.0` followed by a `to update:` line; every spec prerelease pair through checkForUpdate (announced or silent as listed); a mise launcherPath under the temporary home's `.local/share/mise/installs/npm-lbdremy-phax/0.47.0/node_modules/.bin/phax` names `mise upgrade npm:@lbdremy/phax` and not `npm update -g`; a global npm prefix path prints exactly `  to update: npm update -g @lbdremy/phax`. Never read the real home or `~/.phax`.
- `tests/integration/npmLauncherProcess.test.ts`: leave the existing cases (placeCached, the update-stall case) as they are. Add one case: with a fresh cache whose latest is `not-a-version`, the spawned launcher (HOME set to the test's temporary home, as the file already does) prints no `update available`, and the binary still starts and its exit is forwarded. Reuse the file's existing helpers.
- docs/upgrading.md: in the opening upgrade block, name the mise route `mise upgrade npm:@lbdremy/phax` next to `npm install -g @lbdremy/phax@latest`. In the `### 0.47.0` entry (create it if phase-01's is absent), add a bullet: the launcher's update notice now shows only a strictly newer release, and names the mise command for a mise install.
- NEXT_STEPS.md: merge the two duplicated launcher entries ('The launcher's update notice offers a downgrade', ~line 452, and 'The launcher offers a downgrade as an update', ~line 481) into one ticked `- [x]` entry noting it shipped in 0.47.0 (semver compare and the install-aware hint). Remove the duplicate.

### Planned files to create

- `tests/unit/npmLauncherVersions.test.ts`
- `tests/integration/npmLauncherUpdateNotice.test.ts`

### Planned files to edit

- `npm/bin/phax`
- `tests/helpers/launcherFixture.ts`
- `tests/unit/npmLauncherConfig.test.ts`
- `tests/integration/npmLauncherProcess.test.ts`
- `docs/upgrading.md`
- `NEXT_STEPS.md`

### Optional files that may be edited

- `tests/integration/npmLauncherDownload.test.ts`
- `README.md`

### Boundary contracts

launcher config → checkForUpdate: `productionConfig()` is the only producer of values, and tests produce their own through `testConfig`. The new `launcherPath: string` is the one added key, and the launcher still reads no process environment.

### Test strategy

- isNewer orders versions by SemVer 2.0.0 precedence over every spec pair and the boundary rows, and is false for an unparseable side — small · table · the spec's pair list and SemVer 2.0.0 precedence rules · in-phase · ac-prerelease-order
- a fresh cache naming the previous release prints no update available and no to update line — medium · example · captured stderr · in-phase · ac-stale-cache-silent
- a cache equal to the running version prints nothing — medium · example · captured stderr · in-phase · ac-equal-silent
- a cache holding not-a-version prints nothing and the spawned launcher still starts the binary — medium · example · captured stderr and the forwarded exit · in-phase · ac-unreadable-silent
- a newer cached release prints the update available line naming both versions, then a to update line — medium · example · expected stderr text · in-phase · ac-newer-announced
- checkForUpdate announces every spec prerelease pair except 0.47.0 → 0.47.0-rc.1 — medium · table · the spec's pair list · in-phase · ac-prerelease-order
- a launcherPath under a mise installs/npm-lbdremy-phax directory names mise upgrade npm:@lbdremy/phax, not npm update -g — medium · example · expected to update line · in-phase · ac-mise-hint
- a launcherPath under a global npm prefix names npm update -g @lbdremy/phax exactly — medium · example · expected to update line · in-phase · ac-npm-hint
- productionConfig carries the launcher's own path and the launcher source still names no env — small · example · LAUNCHER_SOURCE and the existing source regex · in-phase

### Implementation order

1. Add compareVersions/isNewer and updateHint to npm/bin/phax with the version table test.
2. Add launcherPath to productionConfig and the fixture type; wire checkForUpdate.
3. Write the update-notice integration tests and the process case.
4. Write docs/upgrading.md and the NEXT_STEPS.md merge.

### Excluded scope

- The download, checksum, provenance and redirect path; the 24-hour refresh interval and 5-second update timeout.
- Refreshing the cache early after an upgrade.
- Reading any environment variable in the launcher.
- mise.toml and mise.lock.

### Verification

The new tests drive checkForUpdate only against a temporary home and a fixture server, and a grep of the new test files shows no `os.homedir()` or real `~/.phax` path. The launcher source still passes the no-env regex test. The spec's seven prerelease pairs appear verbatim in the table test.

### Expected handoff content

Name the exported functions added to `npm/bin/phax` (names and signatures), the `launcherPath` config key, and the exact mise hint string. Record the regex used to detect a mise install. List the new test files and the case added to npmLauncherProcess.test.ts. Explain any deviation from the planned file lists.

### Commit subject

`fix(launcher): announce only a newer release, with the install's update command`

### Commit body

The npm launcher showed its update notice whenever the cached latest release differed from the running version, so right after an upgrade it offered the previous release. It now compares by SemVer 2.0.0 precedence, prereleases included, and stays silent for an equal, older or unparseable cached version. The hint names `mise upgrade npm:@lbdremy/phax` when the launcher runs from a mise npm-backend install, found from its own path (a new launcherPath config value), and `npm update -g @lbdremy/phax` otherwise. The launcher still reads no environment.

---

## phase-03 — Command variables as usage env nodes {#phase-03-usage-env-nodes}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief for this run names claude-opus-5-5 at medium as the model for every phase, in place of the policy default claude-sonnet-5-5.

The usage spec declares each command variable (CLAUDE_CONFIG_DIR, CODEX_HOME, VIBE_HOME on the commands that build a provider backend) as its own usage 7.5.0 `env "NAME" help="…"` node, carrying its description, instead of a prose `after_long_help "Environment: …"` note. The CLI reference then lists them under each command's Environment heading, `usage generate json` exposes them as `envs`, and `usage lint` checks them. A command variable without a description stops the program.

### Detailed instructions

- Precondition: the operator moved the usage pin to 7.5.0 before the run. Do not edit `mise.toml` or `mise.lock`, and do not run `mise install`/`mise lock`. If `usage --version` on PATH in the worktree is not 7.5.0, say so in the handoff and do not work around it.
- `src/cli/commandLibrary/contract/usage.ts`: change `unbackedVariables(inputs)` to return the env contract's field shapes that back no flag, in declared order. Use `flagShapes(inputs.env.contract)`, which gives `field` and `help` from the `description` annotation, as `configNode` already does for program variables. In `commandNode`, replace the `after_long_help "Environment: …"` child with one `env ${quoted(field.field)}${property("help", field.help)}` node per variable, at depth + 1, as the block's first children before the examples. Update the gain comments: usage 7.5.0 has a per-command env node, documentation only. Do not add `default_note`, `long_help`, `deprecated` or `hide` (help-text decision). Flag-backed variables stay as the flag's `env=` and program variables stay root `config` props.
- `src/cli/commandLibrary/commander/run.ts`: next to `backingMisdeclared`, add a program-shape check, e.g. `commandVariableUndescribed(program)`. It finds the first command, in program order, whose env declares a variable that backs none of its flags and has no description. It returns a defect line naming the command's full name and the variable, in the style of `backingMisdeclared`, e.g. `error: <command> reads <VAR> with no description`. Wire it wherever `backingMisdeclared` is consulted, so the program stops with the defect exit before any command runs. Flag-backed variables are exempt (their help is the flag's).
- `src/cli/commandLibrary/contract/conformance/cases.ts`: rewrite `usage.command-env` (~line 4036). `open`'s first two children are `    env "TOOL_EDITOR" help="<ToolEditor's description>"` and `    env "TOOL_PAGER" help="<ToolPager's description>"`, in that order. Both blocks still hold the `--shell <path>` flag with `env="TOOL_SHELL"`. `launch` holds no `env ` child node. Neither block holds an `after_long_help` line. Update its comment. Add a new case (e.g. `usage.command-env-undescribed`) beside `flags.env-backed`: a program with a command `ok` and a command `bare` whose env declares TOOL_EDITOR without a description. Calling `ok` stops the program with the defect exit, the message names `bare` and `TOOL_EDITOR`, and neither command's handler ran. Check the other conformance fixtures that declare a command env (search `envProgram`, `strip(`) and give any undescribed unbacked variable a description, so existing cases stay green.
- The conformance cases run through tests/unit/commandLibrary/conformance.test.ts and conformanceEnvironment.test.ts; if either keeps a list of case ids, add the new id there.
- `tests/integration/usageSpecEnvironment.test.ts`: replace the `run` after_long_help case with one that expects `run`'s declarations to include `env "CLAUDE_CONFIG_DIR" help=…`, `env "CODEX_HOME" help=…` and `env "VIBE_HOME" help=…` in that order. Each help equals the description read from `ProviderVariables` in `src/schemas/providerVariables.ts`: read it from the schema's annotations, don't copy the strings. Expect no `after_long_help` declaration on `run`. Add a case: no command's block holds an `after_long_help` starting with `Environment:`, and every command whose input env is ProviderVariables (run, resume, the review commands, sessions, artifact new/decide/revise, adjust-plan, plans estimate/overlap/status) holds the three env nodes. Add a case: `shell` holds `flag --shell` with env SHELL and no `env ` node. Keep the existing PHAX_HOME config cases. If `tests/helpers/usageKdl.ts` does not parse `env` child lines, extend it.
- `tests/integration/usageParity.test.ts` (it already runs `usage generate json` from PATH): add an assertion that the `run` command's entry has `envs` naming CLAUDE_CONFIG_DIR, CODEX_HOME and VIBE_HOME, each with its help, and that `shell`'s entry has no envs (absent or empty). Read the field name from what usage 7.5.0 emits, and record it in the handoff.
- Regenerate with the package scripts only, never by hand: `pnpm gen:usage-spec` (writes phax.usage.kdl) then `pnpm docs:cli` (writes docs/cli/reference.md, and README.md's generated CLI reference block if the script writes it). The drift tests (usageSpecDrift, docsCliDrift) keep them equal. `tests/integration/usageSpecLint.test.ts` must pass unchanged, with no `missing-env-help` or `duplicate-env`.
- Add a reference test, in `tests/integration/usageSpecEnvironment.test.ts` or beside the existing reference reads: in docs/cli/reference.md, the `phax run` and `phax enter-phase` entries each have an Environment heading listing CLAUDE_CONFIG_DIR, CODEX_HOME and VIBE_HOME with their help, and no line `Environment: CLAUDE_CONFIG_DIR, CODEX_HOME, VIBE_HOME` remains anywhere in the file. Match on what usage 7.5.0 renders: read the regenerated file first, then pin the heading and items.
- tests/integration/completions.test.ts and tests/integration/helpTopics.test.ts must stay green. Env nodes add nothing to completions.
- docs/upstream/usage-per-command-env.md: mark the draft as shipped at the top (usage 7.5.0, jdx/usage#1689; phax now writes env nodes and the after_long_help workaround is gone). Keep the file rather than deleting it.
- NEXT_STEPS.md: tick 'Declare per-command variables as usage `env` nodes' (~line 474) as `- [x]`, with a one-line note that it shipped with usage 7.5.0 and SHELL stays the backing of `phax shell --shell`. No docs/upgrading.md entry: nothing persisted moves and no command, flag or variable changes.

### Planned files to create

- (none)

### Planned files to edit

- `src/cli/commandLibrary/contract/usage.ts`
- `src/cli/commandLibrary/commander/run.ts`
- `src/cli/commandLibrary/contract/conformance/cases.ts`
- `tests/integration/usageSpecEnvironment.test.ts`
- `tests/integration/usageParity.test.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`
- `docs/upstream/usage-per-command-env.md`
- `NEXT_STEPS.md`

### Optional files that may be edited

- `tests/helpers/usageKdl.ts`
- `tests/unit/commandLibrary/conformance.test.ts`
- `tests/unit/commandLibrary/conformanceEnvironment.test.ts`
- `tests/unit/commandLibrary/commander/usage.test.ts`
- `README.md`
- `src/cli/commandLibrary/contract/shapes.ts`

### Boundary contracts

command definitions → usage spec generator → usage CLI: a command's `env` source (an Effect Struct whose fields carry `description` annotations) is the producer. `commandNode` turns each unbacked field into an `env "NAME" help="<description>"` node, which usage 7.5.0 consumes (`generate markdown`, `generate json`'s `envs`, `lint`). The command library's program-shape checks guarantee every such field has a description before any command runs.

### Test strategy

- the conformance program's open block holds env nodes for TOOL_EDITOR and TOOL_PAGER with their descriptions, both blocks keep the TOOL_SHELL-backed flag, launch holds no env node, and neither holds an after_long_help note — small · example · expected KDL lines · in-phase · ac-library-env-node
- a command whose env declares an undescribed unbacked variable stops the program before any command runs, naming the command and the variable — small · example · defect exit and message, no handler run · in-phase · ac-undescribed-refused
- run's generated block declares CLAUDE_CONFIG_DIR, CODEX_HOME and VIBE_HOME env nodes in order, help equal to each ProviderVariables description, and no after_long_help — medium · example · ProviderVariables description annotations · in-phase · ac-run-env-nodes
- no generated cmd block holds an after_long_help starting Environment:, and every ProviderVariables command holds the three env nodes — medium · table · the list of commands taking ProviderVariables · in-phase · ac-no-note-anywhere
- shell keeps flag --shell with env SHELL and no env node, and the root config holds only home for PHAX_HOME — medium · example · expected declarations · in-phase · ac-shell-unchanged
- usage lint -W phax.usage.kdl exits 0 with no warning or info on the pinned usage — medium · smoke · usage lint exit and output · in-phase · ac-spec-lints-clean
- usage generate json gives run envs naming the three variables with their help, and shell none — medium · smoke · usage generate json output · in-phase · ac-json-envs
- the regenerated reference lists the three variables with their help under an Environment heading on phax run and phax enter-phase, and keeps no bare Environment: line — medium · example · docs/cli/reference.md text · in-phase · ac-reference-environment
- usage on PATH under the worktree's mise pin is 7.5.0 — medium · smoke · usage --version as run by the existing usage tests · in-phase · ac-usage-pinned

### Implementation order

1. Add the undescribed-variable shape check in run.ts with its conformance case.
2. Change unbackedVariables and commandNode in usage.ts; rewrite usage.command-env.
3. Regenerate phax.usage.kdl with pnpm gen:usage-spec and docs/cli/reference.md with pnpm docs:cli.
4. Update usageSpecEnvironment and usageParity tests, add the reference test.
5. Mark the upstream draft shipped and tick NEXT_STEPS.md.

### Excluded scope

- mise.toml and mise.lock (moved by the operator before the run).
- default_note, long_help, deprecated or hide on env nodes; usage's unknown_env node.
- phax --help's environment line, root help's Environment block and the catalogue's env.
- Changing which variables a command reads or their descriptions.
- SHELL as an env node; PHAX_HOME's config prop.
- docs/upgrading.md.

### Verification

`grep -c 'after_long_help "Environment:' phax.usage.kdl` is 0, and `grep -c '^ *env "CLAUDE_CONFIG_DIR"' phax.usage.kdl` equals the number of commands taking ProviderVariables. phax.usage.kdl and docs/cli/reference.md came only from `pnpm gen:usage-spec` and `pnpm docs:cli`, so the drift tests pass. `usage lint -W phax.usage.kdl` reports nothing.

### Expected handoff content

Report the `usage --version` the gate ran. Paste the exact Markdown usage 7.5.0 rendered for `phax run`'s Environment section in docs/cli/reference.md, and the field name and shape `usage generate json` uses for envs. Give the defect message and the name of the new shape check in run.ts, and the id of the new conformance case. List the commands now carrying env nodes. Say whether README.md's generated block changed. Explain any deviation from the planned file lists, or say that usage on PATH was older than 7.5.0.

### Commit subject

`feat(usage): declare command variables as usage env nodes`

### Commit body

usage 7.5.0 has a per-command env node, so the usage spec now declares each variable a command reads beside its flags as `env "NAME" help="<description>"`. The prose `after_long_help "Environment: …"` note is gone. The reference lists CLAUDE_CONFIG_DIR, CODEX_HOME and VIBE_HOME with their descriptions under each command's Environment heading, `usage generate json` carries them as envs, and `usage lint` checks them. A command variable without a description now stops the program before any command runs. SHELL stays the backing of `phax shell --shell`, and PHAX_HOME stays a root config prop. phax.usage.kdl and docs/cli/reference.md are regenerated.
