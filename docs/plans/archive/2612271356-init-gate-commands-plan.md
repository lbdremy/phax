---
status: Completed
source-spec: null
approved:
  date: 2026-12-27
  baseline: 70aa739
---
# Init gate commands

`phax init` writes gate commands that the project's package manager cannot run. `suggestGateCommands` in `src/domain/init/detect.ts` writes `<manager> <script>` for every manager, and npm has no shorthand for a script: `npm lint` answers `Unknown command: "lint"`. `detectPackageManager` reads only the `packageManager` field of package.json and answers pnpm without it, so an npm project with a `package-lock.json` gets `pnpm typecheck`. The first gate of such a project is red whatever the agent does (brief: `docs/briefs/init-gate-commands.md`).

This plan fixes both causes in one phase. Without a `packageManager` field that names a manager phax knows, phax init reads the lock files in the directory it runs in. It writes `npm run <script>` for npm and `bun run <script>` for bun, and keeps `pnpm <script>` and `yarn <script>`. When nothing names a single manager, it assumes npm and says so. The wizard and `--yes` take their answers from the same detection, and the tests prove both. One integration test runs every command of the gate that `phax init --yes` writes in a temporary npm project and expects each one to exit 0. The upgrade guide gains an entry under 0.52.0 for projects set up before the fix.

The plan can run beside `customizable-authoring-skills`. The only file both plans touch is `docs/upgrading.md`, and this plan adds one bullet there. The help string of `phax init` does not change, so `phax.usage.kdl` and `docs/cli/reference.md` are not regenerated.

No guard lift is needed, as checked against the `guard-lifts` skill. The plan adds no `src/schemas/` module, freezes no shape under `src/schemas/history/`, registers no format id and touches no protected path. The new field in the answer of `phax init --json` belongs to the command's output contract in `src/cli/definitions/init.ts`, which is not a persisted format. The lock files are looked for through the existing `FileSystem` port, so no module gains direct I/O.

## Gate profile

`standard`

## Required commands

- (none)

The plan introduces no new command. The integration test starts `npm` (the copy that ships with Node) from inside vitest, through `tests/helpers/boundedSpawn.ts`, so the agent never calls it directly. The phase runs only `pnpm test:unit`, `pnpm test:integration` and the commands of the `standard` gate profile.

## Technical arbitrations

- Bun is added. A `packageManager` field that starts with `bun` names bun, and so does `bun.lock` or `bun.lockb`. The commands are `bun run <script>`, because `bun test` runs bun's own test runner and not the project's script. Loss accepted: one more manager in the table to keep true. Without bun, a bun project keeps getting pnpm commands, which is the defect this plan fixes.
- `phax validate` gives no new warning. A project set up before the fix is covered by an entry under 0.52.0 in `docs/upgrading.md`: what to look for in phax.json (`npm <script>` for a script other than `test`, or a manager the project does not use) and what to write instead (`npm run <script>`). Loss accepted: an npm project that never reads the guide keeps a gate that fails, and finds out at its first run.
- Reading the lock files. The use case `runInitWizard` (`src/app/initWizard.ts`) looks for each name in the domain's lock-file list (`package-lock.json`, `npm-shrinkwrap.json`, `yarn.lock`, `pnpm-lock.yaml`, `bun.lock`, `bun.lockb`) with `FileSystem.exists` on `join(cwd, name)`. `cwd` is the directory where phax init reads package.json and writes phax.json, which phax treats as the root of the repository. The pure `detectPackageManager(pkg, lockFiles)` in `src/domain/init/detect.ts` receives the decoded package.json and the names found, and does no I/O. The `packageManager` field wins over the lock files. A field that names no manager phax knows counts as no field. Loss accepted: no subdirectory and no parent is searched, so phax init run below the directory that holds the lock file does not see it. phax then assumes npm and says so.
- What is assumed. When neither the field nor the lock files name a manager, or when lock files of several managers are present, phax init takes npm, in the wizard and with `--yes` alike. npm ships with Node, and `npm run` runs a script whichever manager installed the dependencies, so the gate still starts. Two lock files of one manager (`package-lock.json` with `npm-shrinkwrap.json`, or `bun.lock` with `bun.lockb`) name that manager and are not a conflict. When phax assumes npm and suggests at least one gate command, it says so in one sentence. The wizard shows the sentence as a note before the gate selection. Without the wizard, it is a note on stderr, a note line under `--json`. Loss accepted: a pnpm, yarn or bun project that has never installed its dependencies, or that keeps a stale lock file of another manager, gets npm commands. They run, and the note names the fix.
- The answer of `phax init --json` gains `packageManager: { name, from, lockFiles, note }` on its `created` value. The runner computes notes from the encoded answer, so the sentence must be in it. Loss accepted: a script that refuses unknown keys in that answer sees a new one. The upgrade entry says so.
- `npm test` becomes `npm run test`. Every npm command takes the `run` form, so one rule covers every script. Loss accepted: an npm project's `test` command reads differently from before, though it runs the same script.
- The integration test proves the commands of npm only. It spawns the CLI and every written command through `boundedSpawn`, using the `npm` installed beside `process.execPath`, with no install and no network. When that npm is missing, the test fails loudly and is never skipped. pnpm, yarn and bun may be missing on a machine or in CI, so the unit tests prove their commands by table. Loss accepted: for those three managers, the proof is that the strings are right, not that the commands run.
- `runInitWizard` gets its own result type, a `created` value that also carries `packageManager`. `InitResult` in `src/app/initProject.ts` and the older `initProject` function stay unchanged. Loss accepted: two result shapes for one command family until `initProject` is retired.

---

## phase-01 — Gate commands the package manager runs {#phase-01-init-gate-commands}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium
**Assignment reason:** The installed phax 0.51.0 checks phase models at run start and does not know claude-sonnet-5-6, the default on main. claude-sonnet-5-5 at medium is the same tier and runs today.

`phax init`, in the wizard and with `--yes`, writes gate commands that the project's package manager runs: `npm run <script>` and `bun run <script>`, or `pnpm <script>` and `yarn <script>`. The manager comes from the `packageManager` field, then from the lock files in the directory phax init runs in. When nothing names one manager, phax init takes npm and says so. An integration test runs every written command in a temporary npm project and expects each one to exit 0.

### Detailed instructions

- Read `docs/briefs/init-gate-commands.md` whole, then the plan's Technical arbitrations: they settle every choice this phase makes.
- Domain, `src/domain/init/detect.ts` (pure, no I/O). Add `type PackageManager = "npm" | "pnpm" | "yarn" | "bun"`, and an exported read-only list of lock files, each with its manager: `package-lock.json` → npm, `npm-shrinkwrap.json` → npm, `yarn.lock` → yarn, `pnpm-lock.yaml` → pnpm, `bun.lock` → bun, `bun.lockb` → bun. The app reads this list, so knip does not report it.
- Domain: replace `detectPackageManager(pkg)` with `detectPackageManager(pkg, lockFiles: ReadonlyArray<string>)`. `lockFiles` holds the names of the list that exist. It returns a detection `{ name: PackageManager; from: "field" | "lock-file" | "assumed"; lockFiles: ReadonlyArray<string> }`. First the field: a value that starts with `pnpm`, `yarn`, `npm` or `bun` gives that manager with `from: "field"`. Any other value, or none, counts as no field. Then the lock files: when all the names found belong to one manager, that manager with `from: "lock-file"`. Otherwise npm with `from: "assumed"`, which covers no lock file and lock files of several managers. `lockFiles` echoes the names found, in the order of the list, in every case.
- Domain: `suggestGateCommands(pkg, pm: PackageManager)` writes `npm run <script>` and `bun run <script>` for npm and bun, and `<pm> <script>` for pnpm and yarn. `test` follows the same rule (`npm run test`). The scripts, their order and the `recommended` flags do not change.
- Domain: add `packageManagerNote(detection): string | null`, which gives the sentence phax init shows. It returns null unless `from` is `"assumed"`. With no lock file, write it like this: `phax init found no packageManager field it knows in package.json and no lock file, so it wrote npm commands. If the project uses pnpm, yarn or bun, set packageManager in package.json and run phax init --force, or edit the commands in phax.json.` With lock files of several managers, name them in place of the field clause: `phax init found lock files of several package managers (pnpm-lock.yaml, yarn.lock), so it wrote npm commands, which run the scripts whichever manager installed the dependencies. ...` Follow the write-docs skill for the exact wording, and keep one sentence per idea, with no jargon.
- App, `src/app/initWizard.ts`. After decoding package.json, look for each name of the lock-file list with `fs.exists(join(cwd, name))` through the `FileSystem` port. Never call `node:fs`. Pass the names found to `detectPackageManager`. The note is `packageManagerNote(detection)` when at least one gate command was suggested (`suggestions.length > 0`), and null otherwise.
- App: in the interactive path, when the note is not null, call `prompt.note(note, "Package manager")` before the gate-command multiselect. In the no-suggestion text prompt, replace the hard-coded `pnpm test` in the message and the placeholder with the command `suggestGateCommands` would write for a `test` script under the detected manager (for example `npm run test`). The `--yes` path keeps `suggestions.filter(recommended)`, so the wizard and `--yes` draw on one detection.
- App: give `runInitWizard` its own result type in `src/app/initWizard.ts`. It is `already_initialized` as today, or `created` with `configPath`, `schemaReference` and `packageManager: { name, from, lockFiles, note }`. Leave `InitResult` and `initProject` in `src/app/initProject.ts` unchanged.
- CLI, `src/cli/definitions/init.ts`. The `created` variant of `InitOutput` gains `packageManager`: `name` (the four literals), `from` (the three literals), `lockFiles` (an array of strings) and `note` (a string or null). Use explicit per-variant literals, not a free string. Pass it through from the wizard's result. Add a `notes` function that returns `value.packageManager.note` when `value.kind === "created"`, `value.interactive` is false and the note is not null, and "" otherwise. The wizard has already shown the note on a terminal. Leave `render`, the help string and the flag descriptions unchanged, so `phax.usage.kdl` and `docs/cli/reference.md` stay as they are. If you do change a help string, run `pnpm gen:usage-spec` and `pnpm docs:cli`.
- Unit tests, `tests/unit/initDetect.test.ts`. Replace the cases that hold the defect (`npm typecheck`, and pnpm returned for a missing field or for `bun@1.0.0`). Add one table for `detectPackageManager`, with one row each for: each field prefix (`pnpm@10`, `yarn@4`, `npm@10`, `bun@1.2`); the field winning over a lock file of another manager; an unknown field (`deno@2`) falling back to the lock file; each of the six lock files alone; `package-lock.json` with `npm-shrinkwrap.json`; `bun.lock` with `bun.lockb`; `pnpm-lock.yaml` with `yarn.lock` (assumed npm, both names echoed); and nothing at all (assumed npm). Add one table for `suggestGateCommands` over the four managers and the scripts `typecheck`, `lint`, `test`, `test:unit`. Add examples for `packageManagerNote`: null for `field` and `lock-file`, a sentence naming npm with no lock file, and a sentence naming both files with several managers.
- Wizard tests, `tests/integration/initWizard.test.ts` (fake ports). Keep the existing pnpm-field cases green, since their commands do not change. Add these cases. With `--yes` and `package-lock.json` set in the fake file system and no field, phax.json holds `npm run typecheck`, `npm run lint` and `npm run test:unit`, and the note is null. With `--yes` and no field and no lock file, the commands are `npm run ...` and the note is the assumption sentence. With `bun.lock`, the commands are `bun run ...`. Interactively, with no field and no lock file, the fake prompt's asks hold the note before the multiselect question, and the multiselect offers `npm run` commands.
- Integration test, `tests/integration/initGateCommands.test.ts` (new). Start every process through `tests/helpers/boundedSpawn.ts` and never import `node:child_process`. Make a temporary directory with a `package.json` whose `name` is set and whose scripts `typecheck`, `lint` and `test` are each `true`. Run one case with an empty `package-lock.json` (`{"lockfileVersion": 3, "requires": true, "packages": {}}`) and one with no lock file. In each case, run the CLI as `boundedSpawn(CLI_LAUNCHER, cliArgs("init", "--yes"), { boundMs: CLI_BOUND_MS, cwd, env: phaxHomeEnv() })`, as `tests/integration/lifecycleCommandsJson.test.ts` does, and expect status 0. Read phax.json, collect the `command` of every step of every gate profile, and expect at least three, each a string starting with `npm run `. Split each one with `commandWords` from `src/domain/gate/commandWords.ts`, which splits the way phax's gate runs a step. Spawn each through `boundedSpawn` with `boundMs: SCRIPT_BOUND_MS`, `cwd` set to the directory, and an env whose `PATH` starts with `dirname(process.execPath)`. In that env, `npm_config_cache` points to a folder inside the temporary directory, `npm_config_userconfig` to an empty file there, and `npm_config_update_notifier`, `npm_config_fund` and `npm_config_audit` are `false`. Expect status 0 for each, with the command and its stderr in the assertion message. Before any spawn, assert that `npm` exists beside `process.execPath`: the test fails with a message naming the path, and is never skipped. In the case with no lock file, also assert that stderr holds the assumption note. In the lock-file case, assert that it holds no note. Remove the temporary directory in `afterEach`.
- Docs, `docs/upgrading.md`. Under `### 0.52.0`, add one bullet following the write-docs skill: **`phax init` writes gate commands the package manager runs.** It says what phax init now reads (the field, then the lock files at the root, with bun added) and what it assumes (npm, with a note). Then what a project set up before should look for in phax.json: an `npm <script>` step for a script other than `test`, or steps for a manager the project does not use. Then what to write instead: `npm run <script>`, or the project's manager. It also says that `phax validate` does not report these steps, and that the answer of `phax init --json` gains `packageManager`. Edit no other bullet, because another running plan edits this file too.
- Do not edit `NEXT_STEPS.md`, any file under `src/schemas/`, `tests/unit/architecturalGuards*.test.ts`, `oxlint-baseline.json` or `knip-baseline.json`. Add no disable directive, no `!` and no narrowing `as`.

### Planned files to create

- `tests/integration/initGateCommands.test.ts`

### Planned files to edit

- `src/domain/init/detect.ts`
- `src/app/initWizard.ts`
- `src/cli/definitions/init.ts`
- `tests/unit/initDetect.test.ts`
- `tests/integration/initWizard.test.ts`
- `docs/upgrading.md`

### Optional files that may be edited

- `tests/integration/initCommand.test.ts`
- `tests/integration/lifecycleCommandsJson.test.ts`
- `tests/unit/cli/init.test.ts`

### Boundary contracts

cli → app: `src/cli/definitions/init.ts` needs, from `runInitWizard`, a `created` result that also carries the package-manager detection and the note to show (or null). The app produces `packageManager: { name, from, lockFiles, note }` and leaves `already_initialized` unchanged. app → port: the wizard asks the `FileSystem` port `exists` for each lock-file name at `join(cwd, name)`. app → domain: the domain provides the lock-file list, `detectPackageManager(pkg, lockFilesFound)`, `suggestGateCommands(pkg, manager)` and `packageManagerNote(detection)`, all pure. cli → person: under `--json`, the `created` answer gains `packageManager`, and the note goes to stderr as a note line, only without the wizard.

### Test strategy

- every combination of packageManager field and lock files found gives the manager and source the table states: the field wins, an unknown field counts as none, two lock files of one manager are no conflict, and nothing or several managers assume npm — small · table · expected detection per row · in-phase
- each manager writes the command form it runs: npm run and bun run for npm and bun, the short form for pnpm and yarn, with scripts, order and recommended flags unchanged — small · table · expected command string per manager and script · in-phase
- the note is null unless npm was assumed, and names the lock files found when several managers were seen — small · example · expected sentence or null · in-phase
- the wizard with --yes and with prompts draws on one detection: a package-lock.json gives npm run commands, a bun.lock bun run commands, and with no field and no lock file the wizard shows the note before the gate selection — small · example · phax.json written to the fake file system and the fake prompt's recorded asks · in-phase
- in a temporary npm project whose scripts are true, every command of the gate that phax init --yes writes exits 0, with and without a package-lock.json — medium · smoke · exit status 0 of each command spawned as phax's gate splits it · in-phase
- phax init --yes prints the assumption note on stderr when it assumed npm, and prints none when a lock file named the manager — medium · example · stderr of the CLI process · in-phase

### Implementation order

1. `src/domain/init/detect.ts` with `tests/unit/initDetect.test.ts` (the tables first, then the code).
2. `src/app/initWizard.ts` with `tests/integration/initWizard.test.ts`.
3. `src/cli/definitions/init.ts`: the output variant and the notes.
4. `tests/integration/initGateCommands.test.ts`.
5. The `docs/upgrading.md` entry.

### Excluded scope

- A `phax validate` warning about gate commands npm does not know (decided against; the upgrade guide covers it).
- Running the gate commands during `phax init`, or detecting a gate that is red on a clean checkout.
- Searching lock files in subdirectories or parent directories, or handling workspaces and monorepos.
- Changing the help string of `phax init`, `phax.usage.kdl` or `docs/cli/reference.md`.
- `src/app/initProject.ts` and its `InitResult`.
- Any file the `customizable-authoring-skills` plan creates or edits, and `NEXT_STEPS.md`.

### Verification

In a temporary directory whose package.json has `typecheck`, `lint` and `test` scripts set to `true` and no `packageManager` field, `phax init --yes` writes `npm run typecheck`, `npm run lint` and `npm run test`, and each command exits 0 when spawned beside the running Node's npm. Before the fix, the same project got `pnpm typecheck`, and with an npm field `npm typecheck`, which exits 1. The same directory with no lock file shows the assumption note on stderr, and with a `package-lock.json` shows none. The unit tables hold every manager's command form, including pnpm, yarn and bun, which the integration test does not run.

### Expected handoff content

Record the final signatures in `src/domain/init/detect.ts`: `PackageManager`, the lock-file list's exported name, `detectPackageManager(pkg, lockFiles)`, `suggestGateCommands(pkg, pm)` and `packageManagerNote(detection)`. Record the shape of the wizard's `created` result and of the `packageManager` field in the `phax init --json` answer. Give the exact note sentences as written, and say whether npm was found beside `process.execPath` on the machine the gate ran on. Explain any deviation from the planned files, in particular an edit to `tests/integration/initCommand.test.ts`, `tests/integration/lifecycleCommandsJson.test.ts` or `tests/unit/cli/init.test.ts`, and why it was needed.

### Commit subject

`fix(init): write gate commands the package manager runs`

### Commit body

phax init wrote `<manager> <script>` for every manager and assumed pnpm without a packageManager field. npm has no shorthand for a script, so an npm project's first gate was red whatever the agent did.

The manager now comes from the packageManager field, then from the lock files in the directory phax init runs in (npm, pnpm, yarn and bun). The FileSystem port looks for them, and the detection stays pure in src/domain/init/detect.ts. npm and bun get `<manager> run <script>`, while pnpm and yarn keep the short form. When nothing names a single manager, phax init takes npm and says so: in the wizard as a note before the gate selection, and without the wizard as a note on stderr. The answer of `phax init --json` gains `packageManager`.

An integration test runs every command of the gate that `phax init --yes` writes in a temporary npm project and expects each one to exit 0. Unit tables hold the detection and the command form of every manager. The upgrade guide tells a project set up before the fix what to change in phax.json.
