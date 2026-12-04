---
status: Completed
source-spec: docs/specs/2612041035-piped-writers.md
completes-spec: true
approved:
  date: 2026-12-04
  baseline: 0fdeb61
---
# Piped writers

phax runs `{ "pipe": [producer, consumer], "exit": "last" | "first-failure" }` as a step command, with no shell: as a before-gate step's command (a protected writer included), as an element of a before-gate command list, and as a gate step's command. It spawns both command strings exactly as it spawns any step command today and streams the producer's standard output into the consumer's standard input. The step's log, the fix prompt, `phax records explain` and gate-attribution.json say which command produced the report and which one decided the outcome.

The phases go from the core outward. Phase-01 freezes gate-attribution 0.45.0 and gives the current shape the pipe variant, adding a small domain module that prints a step command. Phase-02 connects a pipe in the Shell port's Node adapter, streaming and with a copy of the producer's output kept on disk. Phase-03 has both step runners run a pipe, apply its exit rule and write its log. Those runners take a domain-level command type, so the config's narrower type still compiles. Phase-04 is the acceptance phase: it writes the spec's criteria as acceptance tests against phax.json and a real run. Phase-05 widens the config schema with its load-time refusals and teaches every remaining command reader the pipe (agent grant, plan lint, dry run, duplicate check, phase prompt, `phax validate`), passing phase-04's tests. Phase-06 documents pipes in docs/gate-profiles.md.

This plan runs beside `agent-cli-ergonomics`. Its footprint in `src/cli/definitions/` is limited to `recordsExplain.ts` (phase-01, whose answer types a step command as a string) and, only if its text prints a step command, `validate.ts` (phase-05, optional).

Operator lift before the run: `tests/unit/architecturalGuards.test.ts` must carry a `CLOSURE_SRC_PENDING` list naming `src/schemas/history/gate-attribution/0.45.0.ts`. Restore it after the merge.

## Gate profile

`standard`

## Required commands

- (none)

No new command. Phase-01 refreshes the schemas package's derived files with `pnpm exec tsx scripts/schemas-check.ts --write`. Phase-05 regenerates `phax.schema.json` and `phax.user.schema.json` with `pnpm dev schema upgrade` and, if the config's descriptions reach it, the CLI reference with `pnpm gen:usage-spec` and `pnpm docs:cli`. All of these already run under `pnpm`, which `security.agentCommands` allows, so phax.json needs no security change.

## Technical arbitrations

- Exit rule when both commands exit non-zero under `first-failure` (decided by the operator on 2026-12-04): the producer's exit wins (first in pipe order, not the rightmost as in a shell's `pipefail`, not the first in time), and the log and fix prompt name the producer. Loss accepted: a reader used to `pipefail` expects the consumer's code.
- Exit code recorded when the failing command has no exit code: 128 + the signal number for a producer killed by a signal other than SIGPIPE, and 127 for a command that cannot be spawned, as a POSIX shell reports them. The Shell port reports the signal's name and number, so the domain needs no signal table. Under `first-failure`, a producer ended by SIGPIPE counts as exit 0. Loss accepted: 127 and 128+n can collide with a tool that really exits with those codes; the log line, which says `could not be spawned` or `killed by SIG…`, tells them apart.
- Streaming: the Node adapter connects the producer's stdout to the consumer's stdin with Node streams, so a slow consumer backpressures the producer. It also tees every chunk into a copy file whose path the caller gives, so the report is never held whole in memory and never depends on a pipe buffer. When the consumer closes its stdin early, the adapter stops reading the producer's stdout so the producer sees a closed pipe (SIGPIPE). The runner splices the copy into the step's log through a new streaming `FileSystem.appendFrom(target, source)` and removes the copy file afterwards. Loss accepted: a second port method, one temporary file per pipe run beside the step's log, and a step log written in pieces rather than in one atomic write, so a crash mid-step can leave a partial log.
- Spawn order: the adapter spawns the consumer first and starts the producer only once the consumer is running. A consumer that cannot be spawned leaves the producer not run, and its side is reported as `not-run`. A producer that cannot be spawned closes the consumer's stdin, so the consumer sees an empty input and ends on its own; the step still fails, naming the producer. Loss accepted: in that case the consumer runs on an empty input it would never otherwise see. Under either rule the step fails, so nothing it does counts.
- Log layout (spec §10 left it open; this follows §6): `$ <producer> | <consumer>`, then `[producer] <producer>`, `[producer stdout]` followed by the spliced copy, `[producer stderr]` followed by its stderr when there is any, then `[producer] exit N` (or `[producer] killed by SIGKILL`, `[producer] ended by SIGPIPE (not a failure)`, `[producer] could not be spawned: <message>`, `[producer] not run`). Then `[consumer] <consumer>`, its stdout and stderr unprefixed as a plain command's, and `exit N` or the same end lines. When the pipe fails, a last line `failed: <command that gave the step its exit>`. Loss accepted: the copy makes a log as large as the report.
- Duplicate gate steps: two pipes whose producer and consumer split into the same words are duplicates whatever their `exit` rule, since phax would spawn the same commands. A plain string that contains `|` is never a duplicate of a pipe, since phax spawns it differently. Loss accepted: a profile cannot run the same pipe under both rules.
- Where the pipe's shape is defined: `src/schemas/gateAttribution.ts` keeps its own structural pipe schema inside the module, so no new `src/` module enters the schemas package's closure. `src/schemas/phaxConfig.ts` declares its own annotated pipe schema for the editor schemas. `src/domain/gate/stepCommand.ts` holds the plain TypeScript types that domain and app code use. Loss accepted: the pipe's shape is written three times, and the corpus and the type tests keep them in step.
- Runners before config: phase-03 widens the before-gate and gate runners' inputs to the domain `StepCommand` type before phase-05 widens the config schema. The pipe branch is complete and tested in phase-03 but unreachable from phax.json until phase-05. Loss accepted: two phases where the runners accept a shape config cannot produce yet.
- Gate attribution: the current 0.45.0 shape is frozen into `src/schemas/history/gate-attribution/0.45.0.ts` before the current shape gains the pipe variant (in a before-gate entry's command and list elements, a configured gate step result's command and the gateWrites failure's command), stamped with this release (0.46.0) through the format's next snapshot. A 0.45.0 file lifts as it is. Loss accepted: one more frozen module and an operator-managed guard lift for the run.

---

## phase-01 — Gate attribution records a pipe under a new stamp {#phase-01-attribution-pipe}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases. This phase changes a persisted, published shape under a guarded package closure, where a miss surfaces only in the release rehearsal.

gate-attribution.json records a pipe as the `{ "pipe": [...], "exit": ... }` object phax.json writes, wherever it records a step's command, under this release's new stamp. Files stamped 0.45.0 still read, and `phax records explain` prints a pipe as `<producer> | <consumer>`.

### Detailed instructions

- Create `src/domain/gate/stepCommand.ts`, a pure module with no I/O. It exports the types `PipeExit = "last" | "first-failure"`, `PipeCommand = { readonly pipe: readonly [string, string]; readonly exit: PipeExit }` and `StepCommand = string | PipeCommand`, plus `isPipe(command)` and `displayStepCommand(command: StepCommand | readonly StepCommand[]): string`. A string prints as is, a pipe as `<producer> | <consumer>` (each command string as written), and a list as its elements' displays joined by `; `, as the spec's `phax records explain` example shows. Later phases add to this module.
- Freeze today's shape before changing it. Create `src/schemas/history/gate-attribution/0.45.0.ts` in the style of `src/schemas/history/gate-attribution/0.43.0.ts`. It holds a header comment naming the release that wrote it and the rule that it is never edited and that only `src/schemas/persisted.ts` imports it in phax, then a copy of the current shape from `src/schemas/gateAttribution.ts` that imports nothing but `effect`. It exports `GateAttributionV0_45_0Schema`, the type `GateAttributionV0_45_0` and `decodeGateAttributionV0_45_0`.
- Register the frozen module the way 0.43.0 was: import it in `packages/schemas/src/formats/recordTimeline.ts` as the `0.45.0` release (the shape map, the decoder list and the union types), export its schema and type from `packages/schemas/src/index.ts`, and add its `packages/schemas/history.lock.json` line, its behaviour-corpus and format-registry lines (`tests/behaviourCorpus/cases/formats/gate-attribution.json`, `tests/helpers/property/formatRegistry.ts`, plus `tests/behaviourCorpus/subjects.ts` or the digests if they need it) and the schemas package's export and type tests. Refresh the package's derived files with `pnpm exec tsx scripts/schemas-check.ts --write`. It writes the lock line, the format's `packages/schemas/snapshots/gate-attribution/next.schema.json` and the generated current-shape names, and it moves gate-attribution's current stamp to the running release (0.46.0) through `src/schemas/release.ts`. Never hand-edit a generated file.
- Never edit `tests/unit/architecturalGuards.test.ts`. The operator's pre-run lift adds a `CLOSURE_SRC_PENDING` list naming `src/schemas/history/gate-attribution/0.45.0.ts`. If that list is missing, or if the package's closure brings in any `src/` module other than the frozen one, stop and say so in the handoff rather than working around the guard. For this reason, do not make `src/schemas/gateAttribution.ts` import `src/domain/gate/stepCommand.ts` or any new module.
- Grow the current shape in `src/schemas/gateAttribution.ts`. Declare a structural pipe schema inside the module: a struct with exactly the keys `pipe`, a tuple of two non-empty strings, and `exit`, the literals `last` or `first-failure`, both required and with no extra key. The before-gate entry's `command` becomes a step command (a non-empty string or a pipe) or a non-empty list of step commands. A configured gate step result's `command` becomes a string or a pipe, and so does the `gateWrites` failure's `command`. A pipe is a required variant of each union, with no optional field and no shim. Leave the acceptance step's command a string.
- In `src/schemas/persisted.ts`, read a 0.45.0-stamped gate-attribution through the frozen decoder and lift it as it is (a string is still a valid command). Keep the existing chain for older stamps.
- Behaviour corpus for the new current shape, as the release rehearsal checks it (`tests/unit/behaviourCorpus/coverage.test.ts` against the format's next snapshot). Add accepted current cases in `tests/behaviourCorpus/cases/formats/gate-attribution.json` that together set every property path: a before-gate entry whose command is a pipe, one whose command list holds a pipe element, a gate step result with a pipe command, a gateWrites failure with a pipe command, and both exit values. Add one refused current case per constraint: a pipe of one command, a pipe of three, an empty command string, a missing `exit`, an `exit` of `any`, and an extra key. Update `tests/behaviourCorpus/cases/encode/gate-attribution.json` to match. Run the coverage test and confirm it passes before committing.
- Every reader of an attribution's command now gets the union, so adapt each one to print it through `displayStepCommand`. Readers include `src/app/recordsExplain.ts` (the acceptance step lookup and any step line), `src/cli/definitions/recordsExplain.ts` (the step rows and the before-gate line; its answer keeps `command` a string, now the printed form), `src/app/fixLoop.ts` (the `stopped.entry.command` fallback that joins a list with ` && `, which now uses `displayStepCommand`, and any lookup by a gate result's command), and `src/app/gateAttribution.ts` if it reads `command`. Where code matches a gate result to a configured step by command (the still-failing and previous-findings lookups), compare printed forms for now; phase-05 replaces this with a word-level key. Change no behaviour for string commands: today's records-explain output and fix prompts must stay byte-identical.
- The edit to `src/cli/definitions/recordsExplain.ts` overlaps the parallel `agent-cli-ergonomics` plan's area. Keep it to the type change and the call to `displayStepCommand`, and say so in the handoff.
- In-phase tests: `tests/unit/stepCommand.test.ts` (display of a string, a pipe, a list mixing both) and new cases in `tests/unit/gateAttribution.reader.test.ts` covering a 0.45.0 file with string commands and a current file with a pipe. Both must read, the current one stamped with the current gate-attribution stamp. Add an integration case in `tests/integration/recordsExplain.test.ts` where `phax records explain` prints a pipe from a hand-written current attribution as `<producer> | <consumer>`.

### Planned files to create

- `src/domain/gate/stepCommand.ts`
- `src/schemas/history/gate-attribution/0.45.0.ts`
- `packages/schemas/snapshots/gate-attribution/next.schema.json`
- `tests/unit/stepCommand.test.ts`

### Planned files to edit

- `src/schemas/gateAttribution.ts`
- `src/schemas/persisted.ts`
- `src/app/recordsExplain.ts`
- `src/cli/definitions/recordsExplain.ts`
- `src/app/fixLoop.ts`
- `packages/schemas/history.lock.json`
- `packages/schemas/src/formats/recordTimeline.ts`
- `packages/schemas/src/index.ts`
- `tests/helpers/property/formatRegistry.ts`
- `tests/behaviourCorpus/cases/formats/gate-attribution.json`
- `tests/behaviourCorpus/cases/encode/gate-attribution.json`
- `tests/unit/gateAttribution.reader.test.ts`
- `tests/integration/recordsExplain.test.ts`

### Optional files that may be edited

- `src/schemas/release.ts`
- `src/schemas/schemaUrl.ts`
- `src/schemas/gateTimeLift.ts`
- `src/app/gateAttribution.ts`
- `src/app/gates.ts`
- `src/app/beforeGate.ts`
- `src/app/closeStop.ts`
- `src/app/loadReviewHandoffInputs.ts`
- `packages/schemas/src/generated/index.ts`
- `packages/schemas/shipped-json.json`
- `tests/type/schemasPackage.ts`
- `tests/behaviourCorpus/subjects.ts`
- `tests/behaviourCorpus/baseline/snapshot-digests.json`
- `tests/unit/gateAttribution.test.ts`
- `tests/unit/persisted.test.ts`
- `tests/unit/schemasPackage/exports.test.ts`
- `tests/unit/schemasPackage/currentShapes.test.ts`
- `tests/unit/schemasPackage/documents.ts`
- `tests/unit/schemasPackage/recordTimeline.test.ts`
- `tests/unit/schemas/acceptanceRecordLiftCases.ts`

### Boundary contracts

gate-attribution.json (producer: the runners through `persistAttempt`) → `src/schemas/persisted.ts`, `phax records explain` and the schemas package (consumers): a step's command is a string, a pipe object or, for a before-gate entry, a non-empty list of those; a 0.45.0 file lifts unchanged. `src/domain/gate/stepCommand.ts` (producer) → every printer of a step command (consumers): `displayStepCommand` is the one printed form, `<producer> | <consumer>` for a pipe and `; ` between list elements.

### Test strategy

- a 0.45.0 attribution with string commands and a current one with a pipe both read, the current one under the current stamp — small · example · readGateAttributionFile result and its stamp · in-phase · ac-attribution-stamp
- records explain prints a recorded pipe as producer | consumer and a before-gate list with ; between elements — medium · example · expected explain lines · in-phase · ac-attribution-stamp
- the current gate-attribution shape accepts a pipe at every command path and refuses each malformed pipe — small · table · behaviour corpus accepted and refused cases against the next snapshot · in-phase
- a string, a pipe and a mixed list print exactly as the spec's explain example shows — small · example · expected strings · in-phase

### Implementation order

1. `src/domain/gate/stepCommand.ts` and its unit test
2. Freeze `gate-attribution/0.45.0.ts` with its lock line, package import and export, corpus and registry lines
3. Grow the current shape and the persisted reader; `pnpm exec tsx scripts/schemas-check.ts --write`
4. Behaviour corpus cases for the new shape; run the coverage test
5. Adapt the attribution's readers (records explain app and CLI, fix loop) through `displayStepCommand`
6. Reader and records-explain tests

### Excluded scope

- The config schema and any load-time refusal (phase-05).
- Running a pipe (phases 02 and 03).
- Editing `tests/unit/architecturalGuards.test.ts`: the `CLOSURE_SRC_PENDING` lift and its restore are the operator's.
- Editing this repository's `phax.json`.

### Verification

`pnpm exec tsx scripts/schemas-check.ts` passes, and the behaviour-corpus coverage test passes against `packages/schemas/snapshots/gate-attribution/next.schema.json`. A current attribution written by hand with a pipe in each of the three command places reads and prints `<producer> | <consumer>` in `pnpm dev records explain`, and an existing 0.45.0 attribution still reads with unchanged output. The closure guard passes with the operator's `CLOSURE_SRC_PENDING` entry.

### Expected handoff content

The exports of `src/domain/gate/stepCommand.ts`; the frozen module's path and exports and every lock, package, corpus and registry line added for it; the current gate-attribution stamp; the exact TypeScript types of the three command fields; which readers now call `displayStepCommand` and how the still-failing lookup compares commands for now (phase-05 replaces it). Say whether `CLOSURE_SRC_PENDING` was present and whether any `src/` module other than the frozen one entered the closure (expected: none). Name the `src/cli/definitions/recordsExplain.ts` change for the overlap with agent-cli-ergonomics, and remind the operator of the guard restore after the merge. Explain any deviation from the planned files.

### Commit subject

`feat(records): record a pipe command in the gate attribution under a new stamp`

### Commit body

gate-attribution.json now accepts the pipe object { pipe: [producer, consumer], exit } wherever it records a step's command: a before-gate entry's command or list element, a configured gate step result and the gateWrites failure. The 0.45.0 shape is frozen as a history module and still reads as is. A new domain module prints a step command once for every reader, as `<producer> | <consumer>` for a pipe, and records explain and the fix loop print through it.

---

## phase-02 — Shell port connects a pipe without a shell {#phase-02-shell-pipe}

**Recommended model:** claude-opus-5-5
**Recommended effort:** xhigh
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases. This phase designs an adapter shape the code does not have yet: two processes connected by streams with backpressure, early close and signals.

The Shell port can run two commands as a pipe: the consumer is spawned first, then the producer, with the producer's stdout streamed into the consumer's stdin and teed into a copy file, and with no shell. It reports how each command ended: exit code, signal (SIGPIPE included), could not be spawned, or not run. A new streaming FileSystem method can splice that copy into a log without loading it.

### Detailed instructions

- Extend `src/ports/shell.ts`. Add `ShellPipeOptions { producer: readonly [string, ...string[]]; consumer: readonly [string, ...string[]]; cwd: string; producerCopyPath: string }`, the words already split by the caller. Add `PipeEnd`, a tagged union: `{ kind: "exited", exitCode }`, `{ kind: "signaled", signal: string, signalNumber: number }`, `{ kind: "unspawnable", message: string }` and `{ kind: "not-run" }`. Add `ShellPipeResult { producer: { end: PipeEnd; stderr: string }; consumer: { end: PipeEnd; stdout: string; stderr: string; stdoutEncoding } }` and `ShellOps.runPipe(options): Effect<ShellPipeResult, ShellError>`. A command that cannot be spawned is data in the result, never a ShellError. ShellError is kept for phax's own faults, such as the copy file failing to open.
- Implement `runPipe` in `src/infra/shell.ts` with `node:child_process` `spawn`, never `shell: true`. Spawn the consumer with stdin piped. Wait for its `spawn` or `error` event; on `error`, report it `unspawnable` and the producer `not-run`. Then spawn the producer with stdin `ignore` and stdout and stderr piped. If the producer cannot be spawned, end the consumer's stdin so it sees EOF, report the producer `unspawnable`, and wait for the consumer to close.
- Stream the producer's stdout chunk by chunk into both the consumer's stdin and a write stream on `producerCopyPath`, honouring backpressure: pause the producer's stdout while either sink is full and resume on `drain`. Never accumulate the report in memory. When the consumer's stdin errors (EPIPE) or closes before the producer has finished, swallow the error and destroy the producer's stdout read side, so a producer that keeps writing is ended by SIGPIPE. When the producer's stdout ends, end the consumer's stdin and the copy stream. Collect stderr for both and stdout for the consumer as the existing `run` does: raw chunks decoded once, with the stdout UTF-8 check.
- Report a command's end from its `close`/`exit` event: a code gives `exited`, and a signal gives `signaled` with the signal name and its number from `os.constants.signals`. Resolve only when both commands have closed (or are `not-run`) and the copy stream has finished writing. Children spawned by libuv start with default signal dispositions, so a producer such as `yes` really is ended by SIGPIPE; check this in the tests rather than assuming it.
- Extend the fake in `src/infra/fakes/shell.ts` with a scripted `runPipe`. It records its calls, returns a configured `ShellPipeResult` keyed by the two commands' joined words (with a default and a queue as `run` has), and writes a configured producer output to `producerCopyPath` through node fs, since the fake's job is to stand in for the adapter's file side effect too. Keep `run` unchanged.
- Add `appendFrom(target: string, source: string): Effect<void, FsError>` to `src/ports/fs.ts`. It appends the bytes of `source` to `target`, creating `target` if absent, by streaming (`createReadStream` piped into `createWriteStream` with flag `a`), never reading the whole file. Implement it in `src/infra/fs.ts`, including the repo-rooted variant `rootedAt` returns (both paths resolved and confined the same way the other methods are), and in `src/infra/fakes/fs.ts`.
- Contract suites, each run against the fake and the real adapter. `tests/integration/shellPipeContract.test.ts` covers the result's shape and ends for a scripted pass, a consumer failure, an unspawnable consumer and a producer copy. `tests/integration/fsAppendFromContract.test.ts` covers append to an existing and an absent file, an empty source, and refusal outside the root for the rooted variant.
- Real-adapter tests in `tests/integration/nodeShellPipe.test.ts`, using node scripts written into a temporary directory and POSIX tools present on macOS and Linux. Cover: a producer printing its argv, run as `printf %s $HOME *` split into words, whose consumer copies stdin to a file, which then holds `%s$HOME*` unexpanded; a producer whose stdin is not connected (it reports stdin closed or not a TTY/pipe); a producer printing nothing and exiting 1 while the consumer still runs and records an empty input; a producer writing 8 MiB, whose consumer receives every byte and whose copy file is byte-identical; `yes` as producer with a consumer that reads one line and exits 0, giving the producer `signaled` SIGPIPE and the consumer `exited` 0; a producer that kills itself with SIGKILL, giving `signaled` SIGKILL 9; an executable that does not exist as producer, then as consumer, giving `unspawnable` and `not-run` as specified.

### Planned files to create

- `tests/integration/shellPipeContract.test.ts`
- `tests/integration/fsAppendFromContract.test.ts`
- `tests/integration/nodeShellPipe.test.ts`

### Planned files to edit

- `src/ports/shell.ts`
- `src/infra/shell.ts`
- `src/infra/fakes/shell.ts`
- `src/ports/fs.ts`
- `src/infra/fs.ts`
- `src/infra/fakes/fs.ts`

### Optional files that may be edited

- `tests/integration/nodeShell.test.ts`
- `tests/integration/fsEntryKindContract.test.ts`

### Boundary contracts

Before-gate and gate runners (consumers, phase-03) → Shell port (producer): `runPipe` takes two word lists, a cwd and a copy path, and answers each command's end (exited, signaled with name and number, unspawnable with a message, or not run), both stderrs and the consumer's stdout. A spawn failure is data, and only phax's own faults are a ShellError. Step-log writer (consumer, phase-03) → FileSystem port (producer): `appendFrom(target, source)` streams a file's bytes onto another's end.

### Test strategy

- the producer receives $HOME, * and %s as literal words and its stdin is not connected — medium · example · the consumer's output file and the producer's stdin report · in-phase · ac-no-shell
- an empty producer output that exits 1 still reaches a consumer that runs and records an empty input — medium · example · the consumer's recorded byte count and both ends · in-phase · ac-empty-report
- a producer ended by SIGPIPE when the consumer stops reading is reported signaled SIGPIPE and the consumer exited 0 — medium · example · the two reported ends · in-phase · ac-producer-sigpipe
- a producer that kills itself with SIGKILL is reported signaled with name and number — medium · example · reported end SIGKILL 9 · in-phase · ac-producer-signal
- a missing executable on either side is reported unspawnable and the other side ends or is not run, never a ShellError — medium · example · reported ends per side · in-phase · ac-spawn-failure
- an 8 MiB report reaches the consumer whole and the copy file is byte-identical, beyond any pipe buffer — medium · boundary · byte counts and sha256 of consumer input, copy and source · in-phase
- the fake and the Node adapter agree on runPipe's result shape and ends — medium · contract · shared suite · in-phase
- the fake and real FileSystem agree on appendFrom, rooted refusal included — medium · contract · shared suite · in-phase

### Implementation order

1. Port types for `runPipe` and `appendFrom`
2. Node FileSystem `appendFrom` and its contract suite
3. Node Shell `runPipe`: spawn order, tee with backpressure, early-close handling, end reporting
4. Fake Shell `runPipe` and the shell contract suite
5. Real-adapter pipe tests

### Excluded scope

- Exit rules, step outcomes and the step's log (phase-03).
- Any change to `ShellOps.run` or to how a plain command string is read.
- Pipes of three or more commands, and feeding any stdin to the producer.

### Verification

In a scratch directory, `runPipe` with `yes` and `head -n 1` ends at once with the producer signaled SIGPIPE. An 8 MiB producer's copy file matches its source by sha256, and memory stays flat (no whole-report buffer in the adapter, checked by reading the code path). A missing executable answers `unspawnable` rather than failing the Effect.

### Expected handoff content

The exact `ShellPipeOptions`, `PipeEnd` and `ShellPipeResult` types and the `runPipe` and `appendFrom` signatures, as phase-03 consumes them; the spawn order and what each side reports when the other cannot be spawned; how the fake is scripted (key format, copy writing); confirmation from a test that a libuv-spawned `yes` is ended by SIGPIPE on both macOS and Linux CI, or what differed. Explain any deviation from the planned files.

### Commit subject

`feat(shell): connect a producer's stdout to a consumer's stdin without a shell`

### Commit body

The Shell port gains runPipe: phax spawns the consumer, then the producer with no stdin, and streams the producer's stdout into the consumer's stdin with backpressure while teeing it into a copy file. Each command's end is reported as an exit code, a signal (SIGPIPE included), a spawn failure or not run, and a spawn failure is data rather than a fault. The FileSystem port gains a streaming appendFrom to splice that copy into a log. Both have a contract suite run against the fake and the real adapter.

---

## phase-03 — Step runners run a pipe with its exit rule and log {#phase-03-pipe-runners}

**Recommended model:** claude-opus-5-5
**Recommended effort:** xhigh
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases. This phase adds a new failure model to both runners and the fix loop, and it must leave every string command's records unchanged.

The before-gate runner and the gate runner run a pipe through the Shell port, as a command or as an element of a before-gate list. The pipe's exit rule decides its exit, a signal, a spawn failure or a failing command fails the step naming that command, and the step's log shows both commands, a copy of the report, and how each ended. The runners take a domain-level step command, so the config's narrower type still compiles until phase-05 widens it.

### Detailed instructions

- Create `src/domain/gate/pipeOutcome.ts`, pure. `pipeOutcome(exit: PipeExit, producer: PipeEnd, consumer: PipeEnd): { exitCode: number; failed: "producer" | "consumer" | null }` follows the plan's Technical arbitrations. A producer that cannot be spawned fails with 127 naming the producer, under either rule. A consumer that cannot be spawned fails with 127 naming the consumer. A producer killed by a signal other than SIGPIPE fails with 128 + its number, naming the producer, under either rule. A producer ended by SIGPIPE counts as exit 0. Under `last`, the consumer's exit (or 128 + its signal number) decides, naming the consumer when non-zero. Under `first-failure`, the producer's non-zero exit wins over the consumer's (pipe order, decided by the operator), otherwise the consumer's, and 0 when both succeed. `PipeEnd` is imported as a type from `src/ports/shell.ts` or mirrored in the domain module, whichever the boundaries skill allows. Domain must not import a port's runtime.
- Add the pipe's log lines to the domain in `src/domain/gate/pipeOutcome.ts` (or a sibling the phase names in its handoff): a pure function building the log's entries from the two command strings, the result and the outcome. The layout follows the plan's Technical arbitrations: `$ <producer> | <consumer>`, `[producer] <producer>`, `[producer stdout]` then the copy, `[producer stderr]` then stderr when present, the producer's end line, `[consumer] <consumer>`, the consumer's stdout and stderr unprefixed, its end line (`exit N`, `killed by SIG…`, `could not be spawned: …`, `not run`), and when the pipe fails, `failed: <command>`. Entries are either text or a marker that stands for the copy file, so the caller splices the copy without reading it.
- Widen the runners' inputs to the domain types from `src/domain/gate/stepCommand.ts`. In `src/app/beforeGate.ts`, `RunBeforeGateInput.steps` takes steps whose `command` is a `StepCommand` or a non-empty list of them (define a local runner step type that the config's `BeforeGateStep` is assignable to). In `src/app/gates.ts`, `RunGatesOptions.steps` takes gate steps whose `command` is a `StepCommand`. The config schema is not changed in this phase.
- Before-gate runner: for each element of a step's command list, a string runs as today (a string that cannot be spawned stays a fault of the run). A pipe splits both strings with `commandWords`, runs `shell.runPipe` with a copy path beside the step's log (for example `<step log>.producer-<n>.tmp`), applies `pipeOutcome`, and appends its log entries. A pipe that fails stops the list, as a failing string does: the step's exit code is the pipe's, `failedCommand` is the command `pipeOutcome` names, and a spawn failure in a pipe is a `fail` outcome (spec §5.11), not a fault. Write the step's log progressively: start it with `writeAtomic`, append text with `appendLine`, splice the copy with `appendFrom`, then remove the copy file. Keep the existing worktree-tree, judgement, writer-entry and refusal logic unchanged, and record `command` in the entry as the step declares it (the pipe object included).
- Gate runner (`src/app/gates.ts`): a gate step whose command is a pipe runs through `runPipe` the same way, with no stdin to the producer (a pipe never takes the gate request; phase-05 refuses that combination at load). The consumer's stdout is the step's output, so a `gate-report` step reads its report from the consumer. Its result is `fail` when the pipe's exit is non-zero, and a spawn failure in a pipe is a `fail`, not a fault. The attempt log gets the pipe's entries. Extend `persistAttempt` (or the attempt-log writer it uses) so log entries may be copy markers spliced with `appendFrom`, leaving the bytes written for string-only logs unchanged. The attribution records the step's `command` as the pipe object. When a writer runs in the profile, the gate-only-reads check applies to a pipe step unchanged.
- Fix prompt (spec §5.8): when a before-gate pipe fails, the prompt's failed command is `failedCommand`, the command that gave the step its exit, and names the step and its log as today. For a failing gate pipe, keep the step's command printed with `displayStepCommand` for matching, and add a line naming the command of the pipe that gave the exit. Edit `src/domain/gate/fixPrompt.ts` and the call in `src/app/fixLoop.ts`. A string command's prompt stays byte-identical.
- The fix loop already puts the worktree back to the tree before the first protected writer when an attempt fails after a writer ran. Check that a before-gate `fail` caused by a pipe spawn failure takes that path, and add a test for it.
- In-phase tests: `tests/unit/pipeOutcome.test.ts`, a table over (exit rule × producer end × consumer end) covering each end kind, SIGPIPE and both-non-zero, plus the log entries for each case. `tests/integration/beforeGatePipe.test.ts` calls `runBeforeGateSteps` directly with a constructed step on a temporary git repository with the real shell and fs, covering the spec's writer pipe, first-failure on each side, a failing consumer stopping the list, signal, SIGPIPE, spawn failure (an outcome of `fail`, not a fault) and the log layout. `tests/integration/gatePipe.test.ts` calls `runGates` directly with a pipe step whose checker passes, then fails, and checks the attribution's command object.

### Planned files to create

- `src/domain/gate/pipeOutcome.ts`
- `tests/unit/pipeOutcome.test.ts`
- `tests/integration/beforeGatePipe.test.ts`
- `tests/integration/gatePipe.test.ts`

### Planned files to edit

- `src/app/beforeGate.ts`
- `src/app/gates.ts`
- `src/app/fixLoop.ts`
- `src/domain/gate/fixPrompt.ts`
- `src/domain/gate/stepCommand.ts`

### Optional files that may be edited

- `src/domain/gate/attemptFiles.ts`
- `src/domain/errors.ts`
- `src/app/executePlan.ts`
- `src/app/resumeInstructions.ts`
- `src/domain/reducer.ts`
- `src/domain/events.ts`
- `tests/integration/fixLoop.test.ts`
- `tests/integration/gates.test.ts`
- `tests/integration/beforeGateRunner.test.ts`
- `tests/unit/fixPrompt.test.ts`

### Boundary contracts

Runners (consumers) → Shell port (producer, phase-02): `runPipe` with split words and a copy path beside the step's log. Runners → `src/domain/gate/pipeOutcome.ts` (producer): the step's exit code, which command failed, and the log entries with a copy marker. Config (producer, phase-05) → runners (consumers): steps whose command is a `StepCommand` or a list of them; the runners accept that domain type now. Runners (producers) → fix loop and fix prompt (consumers): `failedCommand` names the command that gave a pipe its exit.

### Test strategy

- every combination of exit rule and the two commands' ends gives the exit code and failing command the table states — small · table · outcome table over exit rule × producer end × consumer end · in-phase · ac-first-failure
- under first-failure a failing consumer gives its exit and is named, and two zero exits pass — small · table · outcome table rows · in-phase · ac-first-failure-consumer
- a before-gate list stops at a failing pipe with the consumer's exit under last and the next command not run — medium · example · step entry and the second command's marker file absent · in-phase · ac-consumer-fails
- the step's log holds the joined line, the copy, both stderrs and both ends in order — medium · example · expected log text · in-phase · ac-log
- a pipe spawn failure is a step fail and not a fault of the run — medium · example · step outcome fail with exit 127 and no ShellError · in-phase · ac-spawn-failure
- a gate pipe passes and fails with its checker and records the pipe object — medium · example · step results and the attribution's command · in-phase · ac-gate-pipe
- a string command's step log, attribution and fix prompt stay byte-identical — medium · example · existing runner and fix-loop tests unchanged · in-phase

### Implementation order

1. `pipeOutcome` and the log-entry builder with their table test
2. Runner input types widened to `StepCommand`
3. Before-gate runner pipe branch with the progressive log and copy splice
4. Gate runner pipe branch and the attempt-log splice
5. Fix prompt naming the failing command
6. Integration tests

### Excluded scope

- The config schema, its load-time refusals and the duplicate check (phase-05).
- The agent grant, plan lint, dry run, phase prompt and validate (phase-05).
- Any change to how a plain command string runs or is logged.

### Verification

Run directly against a temporary repository: a before-gate step `[pipe(producer printing a report and exiting 1, consumer writing it to a baseline), formatter]` under `last` passes, and its log matches the layout in the Technical arbitrations with the copy spliced in. The same pipe under `first-failure` fails with exit 1, and the fix prompt names the producer.

### Expected handoff content

The exports of `src/domain/gate/pipeOutcome.ts` and the exact log layout; the runner step types the config must be assignable to in phase-05; the copy file's name and when it is removed; how `persistAttempt` splices copies; the new fix-prompt line for a gate pipe; confirmation that string-command logs and prompts are unchanged. Explain any deviation from the planned files.

### Commit subject

`feat(gate): run a pipe in before-gate and gate steps with its exit rule`

### Commit body

The before-gate and gate runners run a step command that is a pipe through the Shell port, as a command or as an element of a before-gate list. Its exit rule decides: last takes the consumer's exit, and first-failure takes the first command in pipe order to exit non-zero. A spawn failure or a signal other than SIGPIPE fails the step. The step's log names both commands, splices in a streamed copy of the producer's output and records how each ended, and the fix prompt names the command that gave the step its exit.

---

## phase-04 — Acceptance tests for pipes in phax.json {#phase-04-pipe-acceptance}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases. These tests are frozen once committed, so each must fail for the right reason, judge only the operator-visible surface, and stay deterministic around real signals.
**Acceptance phase:** passed by phase-05
**Acceptance test files:** `tests/helpers/pipeScripts.ts`, `tests/helpers/beforeGateRun.ts`, `tests/integration/pipeConfig.test.ts`, `tests/integration/pipeRun.test.ts`

The spec's acceptance criteria are written as acceptance tests against the surface an operator uses: a phax.json (and phax.local.json) holding pipes, loaded and run end to end through `loadConfig` and the run harness with the real shell, git and fs. Each is marked as an expected failure until phase-05 widens the config.

### Detailed instructions

- Every test you add carries the test runner's expected-failure marker (`it.fails` in vitest, as the repository's earlier acceptance tests used), so the test command stays green. Before committing, check that each test fails on its assertion, here because the config refuses a pipe at load or because the reader does not know one yet, and never because a module, export or type is missing. Run each test unmarked once to confirm, then mark it.
- Create `tests/helpers/pipeScripts.ts`: fixture writers that put small node scripts into a temporary repository and return their command strings. Include: a producer that prints a given JSON report and exits with a given code; a producer that prints `REPORT` to stdout and `warn` to stderr and exits 1; a producer that prints its own argv; a producer that prints nothing and exits with a given code; a producer that kills itself with SIGKILL; a consumer that writes its stdin to a given file and exits with a given code; a consumer that records the byte count it read; a consumer that prints `done` and `note` and exits with a given code; a consumer that reads one line and exits 0; a checker that exits 1 when its stdin report holds a finding; and a formatter that appends a marker line to a log. The SIGPIPE producer is the POSIX `yes` tool, because a node producer is not ended by SIGPIPE. This file is frozen with the tests.
- Edit `tests/helpers/beforeGateRun.ts` so its phax.json builder accepts a pipe object, alone or as a list element, as a before-gate step's command and as a gate step's command, and can write a phax.local.json. Keep every existing caller working unchanged, since existing tests use it, and run the existing before-gate suites to confirm. This file is frozen with the tests.
- Create `tests/integration/pipeConfig.test.ts`. It covers the load-time refusals through `loadConfig` (or the dry-run use case) on a temporary repository with a made-up config, checking that no worktree is created. Cases: `ac-malformed` (three commands, `"  "`, an extra key `from`, a missing `exit`, `"exit": "any"`, each message naming the step and the pipe); `ac-shell-syntax` (producer `oxlint -f json . 2>&1`, producer `<report>`, each message naming the step and the word); `ac-gate-request` (a pipe gate step with `input: "gate-request"`, refused naming the step); and the load half of `ac-layers` (a phax.local.json gate profile with a pipe gate step loads; a phax.local.json before-gate step with a pipe and `protectedWrites` is refused for `protectedWrites` exactly as without the pipe). It also covers `ac-grant`: a gate pipe `{ pipe: ["oxlint -f json .", "holdline oxlint check"], exit: "last" }` with no `security.agentCommands` entry for either tool gives a resolved grant holding both strings as gate entries, and a plan requiring `holdline oxlint check` passes `phax plans lint`'s commands check. Assert on messages by the step and the offending word or key, not on whole sentences, so the wording stays the implementer's.
- Create `tests/integration/pipeRun.test.ts`, running one phase end to end through the harness for each criterion: `ac-writer-pipe` (the spec's writer pipe then a formatter: the baseline holds exactly the producer's report, the outcome is `accepted` with exit 0 although the producer exited 1, the formatter ran after the pipe, and the writer's step commit holds the change); `ac-empty-report`; `ac-first-failure` (the producer exits 3: the step fails with 3, and the step's log and the fix prompt the fake provider CLI received name the producer); `ac-first-failure-consumer` (consumer exits 2 then 0); `ac-no-shell` (`printf %s $HOME *` written as the producer through the argv-printing script, giving the literal words, and stdin not connected); `ac-gate-pipe` (a checker failing then passing, and gate-attribution.json recording the same object); `ac-consumer-fails`; `ac-producer-signal` (under each exit value, the log naming the signal on the producer's line); `ac-producer-sigpipe` (under each exit value); `ac-spawn-failure` (under each exit value, after a protected writer already ran in the attempt: the outcome is `fail`, the log names the command, the attempt goes to the fix loop, and the worktree is back to the tree before the first writer); `ac-log` (`REPORT`, `warn`, producer exit 1, then `done`, `note` and the consumer's exit, under `last` and with exit 2, in that order, with one line joining both commands with ` | `); the run half of `ac-layers` (the phax.local.json pipe gate step runs); `ac-display` (after a failed before-gate pipe, the fix prompt and `phax records explain <run> <phase>` print `<producer> | <consumer>`); and `ac-trailers` (the step commit's trailers are exactly Run-Id, Short-Name, Phase-Title, `Phax-Before-Gate: <id>` and Gate-Log, and its message names neither command). Assert on order and content of log lines, never on exact prefixes other than those the spec shows.
- Each test runs in its own temporary repository, never this checkout, and uses no real provider. Do not cover `ac-attribution-stamp` here: phase-01 already proved it, so an acceptance test of it would pass before its passing phase.
- Change no `src/` file.

### Planned files to create

- `tests/helpers/pipeScripts.ts`
- `tests/integration/pipeConfig.test.ts`
- `tests/integration/pipeRun.test.ts`

### Planned files to edit

- `tests/helpers/beforeGateRun.ts`

### Optional files that may be edited

- (none)

### Boundary contracts

phax.json and phax.local.json (producer: the operator) → `loadConfig`, the run and the records (consumers): the acceptance tests judge only what an operator sees: load refusals by step and word, step outcomes and exit codes, the step's log, the fix prompt, the step commit, gate-attribution.json, `phax records explain`, the agent grant and plan lint.

### Test strategy

- a protected writer's piped report lands in its baseline, accepted with exit 0 although the producer exited 1, then the formatter runs and the step commit holds it — medium · example · baseline bytes, step entry, formatter log, step commit diff · acceptance · ac-writer-pipe
- an empty producer output reaches a consumer that records zero bytes and the step passes — medium · example · recorded byte count and step outcome · acceptance · ac-empty-report
- first-failure with a producer exiting 3 fails with 3 and names the producer in log and fix prompt — medium · example · step exit code, log line, fix prompt text · acceptance · ac-first-failure
- first-failure fails with the consumer's 2 naming it, and passes with 0 when both exit 0 — medium · example · step exit codes, log and fix prompt · acceptance · ac-first-failure-consumer
- the producer receives %s, $HOME and * unexpanded with stdin not connected — medium · example · the consumer's output file · acceptance · ac-no-shell
- a gate pipe fails then passes with its checker and the attribution records the same object — medium · example · step results and gate-attribution.json command · acceptance · ac-gate-pipe
- a failing consumer under last fails the step with 2, skips the next command and reaches the fix loop — medium · example · step entry, absent marker, fix prompt naming step and log · acceptance · ac-consumer-fails
- a producer killed by SIGKILL fails the step under each exit rule and the log names the signal — medium · example · step outcome and producer log line · acceptance · ac-producer-signal
- a producer ended by SIGPIPE does not fail the step under either exit rule — medium · example · step outcome pass with exit 0 · acceptance · ac-producer-sigpipe
- an unspawnable pipe command fails the step, names it, goes to the fix loop and restores the tree before the first writer — medium · example · step outcome, log line, worktree tree id · acceptance · ac-spawn-failure
- the step's log shows the joined line, REPORT, warn, exit 1, then done, note and the consumer's exit in order — medium · example · ordered log lines · acceptance · ac-log
- each malformed pipe is refused at load naming the step and the pipe, before any worktree — medium · table · refusal messages per malformed case and no worktree · acceptance · ac-malformed
- 2>&1 and <report> in a pipe are refused naming the step and the word — medium · example · refusal messages · acceptance · ac-shell-syntax
- a piped gate step with input gate-request is refused naming the step — medium · example · refusal message · acceptance · ac-gate-request
- a pipe gate step in phax.local.json loads and runs, and a local writer pipe is refused for protectedWrites — medium · example · load result, step run and refusal message · acceptance · ac-layers
- the fix prompt and records explain print a failed pipe as producer | consumer — medium · example · prompt text and explain output · acceptance · ac-display
- a gate pipe's two commands are granted as gate entries and a plan requiring the consumer passes lint — medium · example · frozen grant records and lint findings · acceptance · ac-grant
- a pipe writer's step commit has exactly the five trailers and names neither command — medium · example · commit message trailers · acceptance · ac-trailers

### Implementation order

1. Fixture scripts in `tests/helpers/pipeScripts.ts`
2. Harness support for pipe entries and phax.local.json in `tests/helpers/beforeGateRun.ts`, existing suites still green
3. `tests/integration/pipeConfig.test.ts`
4. `tests/integration/pipeRun.test.ts`
5. Run each test unmarked to confirm it fails on its assertion, then mark it

### Excluded scope

- Any `src/` change.
- `ac-attribution-stamp`, proved in-phase by phase-01.
- Unit tests of pipe internals (phases 02, 03 and 05 own them).

### Verification

With every marker in place the test command is green. With the markers removed locally, each test fails at an assertion about a load refusal, an outcome, a log line, a prompt or a record, never on an import or type error, and `pnpm test:type` passes with the markers in place.

### Expected handoff content

The list of tests per criterion with the file and test name; the harness additions in `tests/helpers/beforeGateRun.ts` (signatures); each fixture script's command shape; for each test, the assertion it fails on today; anything in the spec the tests could not reach through a stable entry, and how they reached it instead. Explain any deviation from the planned files.

### Commit subject

`test(gate): acceptance tests for piped step commands`

### Commit body

Write the piped-writers acceptance criteria as acceptance tests against phax.json and a real run: load-time refusals of malformed pipes, shell syntax and gate requests; layers; the agent grant; the writer pipe; both exit rules; signals, SIGPIPE and spawn failures; the step's log; the printed form; and the step commit's trailers. Each is marked as an expected failure until the config accepts a pipe.

---

## phase-05 — phax.json accepts a pipe and every command reader knows it {#phase-05-pipe-config}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief assigns claude-opus-5-5 to this run's code phases. This phase widens a type that ripples through every command reader, the security grant included, and it must pass frozen end-to-end acceptance tests.

phax.json and the user overlays accept a pipe as a gate step's command, a before-gate step's command and an element of a before-gate list, in exactly the layers where the step is accepted, and refuse a malformed pipe, shell syntax, a placeholder or a gate request at load, naming the step. Every reader of a step command (agent grant, plan lint, dry run, duplicate check, phase prompt, authoring prompt, validate) handles the pipe, which passes phase-04's acceptance tests.

### Detailed instructions

- Remove the expected-failure markers from `tests/integration/pipeConfig.test.ts` and `tests/integration/pipeRun.test.ts`. That is the only change to them, and `tests/helpers/pipeScripts.ts` and `tests/helpers/beforeGateRun.ts` are not changed at all. If an acceptance test disagrees with the spec, stop and say so in the handoff rather than changing it.
- Config schema (`src/schemas/phaxConfig.ts`): declare an annotated pipe schema, a struct with exactly the required keys `pipe` (a tuple of two non-empty strings) and `exit` (`last` | `first-failure`, with no default), with editor descriptions. These say that phax spawns both commands with no shell and connects the producer's stdout to the consumer's stdin; that `last` lets the consumer's exit decide; that `first-failure` lets the first command in pipe order to exit non-zero decide; and that a pipe takes no gate request. A gate step's `command` becomes a non-empty string or a pipe. A before-gate step's `command` becomes a step command or a non-empty list of step commands. The overlay schema reuses the same step schemas, so a pipe is accepted wherever its step is (spec §5.16) and adds no layer rule. Writer keys stay phax.json-only through the existing check. Update the descriptions of `command` that say "a non-empty list of words passed as is".
- Create `src/domain/gate/pipeRefusals.ts`, pure, which checks the raw config's step commands (every gate profile's steps and before-gate lists, top-level and per workspace, and phax.json's top-level `beforeGate`) before the full decode, so each refusal names the step. Gate steps are named as `gate step N of profile "<id>"` and before-gate steps as `before-gate step "<id>"`, following the spec's §6 lines. It refuses a pipe object lacking `pipe` or `exit`, with another key, with other than exactly two command strings, with an empty or whitespace-only command string, or with an `exit` other than `last` or `first-failure` (naming the step and the pipe). It refuses a word of a pipe's command string that is a shell operator word (`|`, `||`, `&&`, `;`, `&`, `<`, `>`, `>>`, `2>`, `2>&1`) or a placeholder word (`<name>`: letters, digits and hyphens between angle brackets), naming the step and the word. It refuses a pipe gate step declaring `input: "gate-request"`, naming the step. A plain string command is not checked for these words (spec non-goal). Call it from `src/app/loadConfig.ts` for phax.json and for each overlay, prefixing the refusal with the file's name, before the decode. Reuse `commandWords` for splitting.
- Duplicate check (`src/domain/gate/commandWords.ts` and `src/domain/gate/stepCommand.ts`): add `stepCommandKey(command)`, the words of a string, or a distinct pipe form built from the producer's and the consumer's words whatever the exit rule. `findDuplicateCommand` and `sameCommand` compare keys, so two pipes with the same words are duplicates and a string containing `|` never duplicates a pipe. Use the key wherever the fix loop matches a gate result to its configured step (the still-failing and previous-findings lookups that phase-01 left on printed forms). The duplicate's message prints the command with `displayStepCommand`.
- Agent grant (spec §5.20): add `stepCommandStrings(command)` to `src/domain/gate/stepCommand.ts` (a string gives itself, a pipe gives its two strings, a list flattens). Use it in `plainBeforeGateCommands` (`src/domain/security/agentCommands.ts`) and wherever gate commands feed `computeFrozenAgentCommands`: `src/app/executePlan.ts`, `src/app/runPreflight.ts`, `src/app/dryRun.ts` and the commands check of `src/app/lintPlan.ts`. A protected writer's commands stay ungranted.
- Printers (spec §5.19): print a step's command with `displayStepCommand` in the phase prompt's gate section (`src/domain/gate/gateSection.ts`), the authoring prompt's profile listing (`src/domain/authoring/prompt.ts`), the dry run, plan lint findings, `src/domain/gate/partialCommand.ts`, `src/app/resumeInstructions.ts` and `src/domain/whatsNext.ts` where they print a configured step's command. A string's printed form is unchanged.
- `phax validate`: if `src/cli/definitions/validate.ts` prints a step's command or reads it as a string, print it through `displayStepCommand` and change nothing else there. This file is shared with the parallel agent-cli-ergonomics plan, so name any change in the handoff. If it only shows partial-command prefixes, leave it alone.
- `src/domain/gate/beforeGate.ts`'s existing step refusals (an empty command list, duplicate ids) keep working with list elements that are pipes.
- Regenerate the editor schemas `phax.schema.json` and `phax.user.schema.json` with `pnpm dev schema upgrade`, and if the config's descriptions reach it, the CLI reference with `pnpm gen:usage-spec` and `pnpm docs:cli`. Never edit this repository's `phax.json`.
- Remove the runners' local step types from phase-03 if the config's types now cover them, or keep them if the config types are assignable to them, whichever is simpler.
- In-phase tests: `tests/unit/pipeRefusals.test.ts` (a boundary table of the malformed shapes and each operator and placeholder word, plus a seeded fuzz over arbitrary JSON values in a pipe slot that never throws and either passes or names the step); duplicate-key cases in the existing commandWords tests; grant cases for a before-gate pipe in a plain step and in a writer; and the editor-schema test (`tests/unit/phaxConfigJsonSchema.test.ts`) passing against the regenerated files.

### Planned files to create

- `src/domain/gate/pipeRefusals.ts`
- `tests/unit/pipeRefusals.test.ts`

### Planned files to edit

- `tests/integration/pipeConfig.test.ts`
- `tests/integration/pipeRun.test.ts`
- `src/schemas/phaxConfig.ts`
- `src/app/loadConfig.ts`
- `src/domain/gate/stepCommand.ts`
- `src/domain/gate/commandWords.ts`
- `src/domain/security/agentCommands.ts`
- `src/app/executePlan.ts`
- `src/app/runPreflight.ts`
- `src/app/dryRun.ts`
- `src/app/lintPlan.ts`
- `src/domain/gate/gateSection.ts`
- `src/domain/authoring/prompt.ts`
- `src/app/fixLoop.ts`
- `phax.schema.json`
- `phax.user.schema.json`

### Optional files that may be edited

- `src/cli/definitions/validate.ts`
- `src/domain/gate/beforeGate.ts`
- `src/domain/gate/partialCommand.ts`
- `src/domain/gate/fixPrompt.ts`
- `src/domain/config/mergeLayers.ts`
- `src/domain/whatsNext.ts`
- `src/app/resumeInstructions.ts`
- `src/app/beforeGate.ts`
- `src/app/gates.ts`
- `src/app/initWizard.ts`
- `src/app/recordsExplain.ts`
- `src/domain/init/buildConfig.ts`
- `docs/cli/reference.md`
- `phax.usage.kdl`
- `tests/unit/phaxConfigJsonSchema.test.ts`
- `tests/unit/phaxUserOverlaySchema.test.ts`
- `tests/integration/beforeGateConfig.test.ts`
- `tests/integration/gateProfileObject.test.ts`

### Boundary contracts

phax.json and overlays (producer: the operator) → `loadConfig` (consumer): a pipe is accepted where its step is, and refused before decode with the file, the step and the offending key or word. Config (producer) → runners (consumers, phase-03): steps whose command is a `StepCommand` or a list of them. Config (producer) → agent grant, plan lint, dry run, prompts, validate (consumers): `stepCommandStrings` for what is granted and checked, `displayStepCommand` for what is printed, `stepCommandKey` for what is the same command.

### Test strategy

- every phase-04 acceptance test passes with its marker removed — medium · example · the frozen acceptance tests · in-phase
- each malformed shape, operator word and placeholder word is refused naming the step and the key or word — small · boundary · refusal table · in-phase · ac-shell-syntax
- arbitrary JSON in a pipe slot is refused with a step-named message or accepted, never a crash — small · fuzz · the refusal function's typed result on a fixed seed · in-phase · ac-malformed
- two pipes with the same words are duplicates whatever their exit rule, and a string holding | never duplicates a pipe — small · example · findDuplicateCommand result · in-phase
- a plain before-gate pipe grants both strings and a writer's pipe grants none — small · example · plainBeforeGateCommands output · in-phase · ac-grant
- the committed editor schemas match the generated ones — small · example · phaxConfigJsonSchema test · in-phase

### Implementation order

1. Config schema with the pipe variant
2. `pipeRefusals` and its call from `loadConfig` for each layer
3. `stepCommandKey`, `stepCommandStrings` and the duplicate check
4. Grant, lint, dry run and preflight readers
5. Printers: gate section, authoring prompt, partials, resume and what's-next text, validate if needed
6. Regenerate the editor schemas and CLI reference
7. Remove the acceptance markers; in-phase tests

### Excluded scope

- Any change to the acceptance test files beyond removing markers, and any change to `tests/helpers/pipeScripts.ts` or `tests/helpers/beforeGateRun.ts`.
- Editing this repository's `phax.json`.
- Shell syntax in plain string commands (spec non-goal).
- The docs page (phase-06).

### Verification

A made-up phax.json with the spec's §6 writer pipe and gate pipe loads in `pnpm dev run --plan <plan> --dry-run` in a scratch repository, and the dry run prints both pipes as `<producer> | <consumer>`. Each of the spec's §6 refusal cases is refused before any worktree with the step named. All phase-04 acceptance tests pass.

### Expected handoff content

The config's pipe schema and its descriptions; the refusal messages as implemented; the exports `stepCommandKey` and `stepCommandStrings`; every reader changed; whether `src/cli/definitions/validate.ts` changed (and how, for the overlap with agent-cli-ergonomics); the regenerated files; confirmation that the acceptance tests passed with only their markers removed. Explain any deviation from the planned files.

### Commit subject

`feat(config): accept a pipe as a gate or before-gate step command`

### Commit body

phax.json and the user overlays accept { pipe: [producer, consumer], exit: last | first-failure } as a gate step's command, a before-gate step's command and an element of its list, wherever the step itself is accepted. A malformed pipe, a shell operator or placeholder word in a pipe, or a piped gate step taking the gate request is refused at load, naming the step. The agent is granted both commands of a plain pipe, plan lint and the dry run read them, duplicates compare words, and every printer shows `<producer> | <consumer>`.

---

## phase-06 — Document pipes in gate profiles {#phase-06-pipe-docs}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium

An operator wiring a report-reading tool such as holdline as a protected writer or a gate check can read, in docs/gate-profiles.md, what phax pipes, which `exit` rule to declare, what the step's log shows, and what stays unprotected.

### Detailed instructions

- Add a "Pipes" subsection under "Before-gate steps and protected writers" in `docs/gate-profiles.md`. Cover: the shape `{ "pipe": [producer, consumer], "exit": "last" | "first-failure" }`, both keys required; where it is accepted (a gate step's command, a before-gate step's command, an element of a before-gate list) and that a gate step still holds one command; that there is no shell (each command string is split on whitespace, the producer's stdin is not connected, and shell operator and placeholder words are refused in a pipe while a plain string containing `|` is spawned as it is); `last` versus `first-failure`, with the rule that under `first-failure` the producer's exit wins when both fail; that a producer ended by SIGPIPE is not a failure, while another signal or a command that cannot be spawned fails the step (exit 128 + the signal number, or 127); and that a pipe takes no gate request.
- Use the spec's §11 example (the `prune-lint` writer with the oxlint pipe and the oxfmt formatter) and the §6 gate-step example. Show the step's log layout as phase-03 implemented it, reading it from `src/domain/gate/pipeOutcome.ts` or a phase-03/05 test rather than inventing it.
- Say plainly what stays unprotected: what runs from `node_modules` is protected by nobody, as for every gate command; a writer's `runsFrom` names the tracked files the project chooses (a tool config such as `.oxlintrc.json`, or the lockfile if it chooses); and under `last`, guarding against an empty or truncated report is the consumer's job. Mention that layers follow the step: a pipe is accepted wherever its step is, and a writer's pipe is phax.json-only through `protectedWrites` and `runsFrom`.
- Mention the agent grant: both commands of a plain step's or a gate step's pipe are granted, and a writer's are not. Touch `docs/security.md` only if it lists what the agent is granted from steps.
- In the Records section of `docs/gate-profiles.md`, note that gate-attribution.json records a pipe as the object phax.json writes, under the new stamp, and that `phax records explain` prints it as `<producer> | <consumer>`. Touch `docs/upgrading.md` only if it lists per-release record changes.

### Planned files to create

- (none)

### Planned files to edit

- `docs/gate-profiles.md`

### Optional files that may be edited

- `docs/security.md`
- `docs/upgrading.md`
- `README.md`

### Test strategy

- (none)

### Implementation order

1. Read the implemented log layout, refusal messages and exit codes from the code and tests
2. Write the Pipes subsection with the two examples
3. Records and security notes

### Excluded scope

- Any code or test change.
- holdline's own command line and spec.
- Release notes.

### Verification

The page's examples match the shapes the config accepts (copy them into a scratch phax.json and load it with `pnpm dev run --plan <plan> --dry-run` in a scratch repository), and the log excerpt matches what a phase-03 or phase-05 test asserts. The site build in the gate renders the page.

### Expected handoff content

The new section's headings and anchors, the examples used, and any page beyond docs/gate-profiles.md that changed and why. Explain any deviation from the planned files.

### Commit subject

`docs(gate-profiles): document piped step commands`

### Commit body

Add a Pipes subsection to the before-gate steps and protected writers section: the pipe object and its required exit rule, where it is accepted, that no shell is involved, how signals and spawn failures end a step, what the step's log shows, the agent grant, and what stays unprotected, with the prune-lint writer and a gate check as examples.
