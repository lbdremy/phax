---
status: Completed
date: 2026-12-04
audience: implementation planning with Claude Code
scope: functional behavior and consumption surface
approved:
  date: 2026-12-04
  baseline: 4db951b
---
# Piped writers: phax connects one command's output to another's input, without a shell

## 1. Context

phax runs every gate step and every before-gate step itself, with no shell. A command string is split on runs of whitespace and the words are spawned as they are (`pnpm  test` → `pnpm`, `test`). No quoting, globbing, redirection or `|` is read. A before-gate step's command is one string or a non-empty list of strings run in order, stopping at the first one that exits non-zero, with stdin not connected:

  { "id": "prune-debt", "command": ["other-tool prune", "oxfmt other-baseline.json"], "protectedWrites": ["debt-baseline.json"], "runsFrom": ["tools/prune-debt.mjs"] }

A gate step's command is one string. Its stdin is the gate request when the step declares `input: "gate-request"`, and nothing otherwise.

A before-gate step becomes a protected writer by declaring `protectedWrites` and `runsFrom`, both accepted in phax.json only. Each `runsFrom` glob must match a tracked file at the run's base. When the gate passes, each writer that changed something gets a step commit whose trailers name the step's id (`Phax-Before-Gate: <id>`) and its log, and never its command. gate-attribution.json (stamp 0.45.0) records each before-gate step's `command` as phax.json wrote it, along with each gate step's `command`.

holdline is the planned writer of phax's own `oxlint-baseline.json` and `knip-baseline.json`. It is a pipe. It never runs Oxlint or Knip itself: it reads their JSON report on stdin (`oxlint -f json . | holdline oxlint prune`), so a project keeps its own tool flags and holdline only has to follow the report's format. `holdline oxlint prune` lowers the baseline from the phase base (`git show HEAD:<path>`) and always exits 0. Oxlint exits 1 whenever it reports something.

Nothing in phax protects what runs from `node_modules` today. No gate command and no before-gate command has its tool protected: `node_modules` is untracked, and `runsFrom` protects only tracked files.

Ground read:

- `docs/briefs/piped-writers.md` — The brief: holdline reads a tool's JSON report on stdin, phax runs step commands with no shell and no stdin, and the three routes around it (package script, wrapper script, holdline spawning the tool) each cost a protection.
- `docs/gate-profiles.md` — As shipped in 0.45.0: beforeGate, protectedWrites, runsFrom, command as a string or a list run in order, the writer-last rule, step commits and their trailers, overlay rules for writer keys.
- `src/app/beforeGate.ts` — Each command of a before-gate step is split on whitespace and run through the Shell port with no shell and stdin not connected; the step's log is `$ <command>`, stdout, stderr, `exit N`; a command that cannot be spawned is a fault of the run.
- `src/domain/gate/commandWords.ts` — How a command string becomes words: split on runs of whitespace, nothing else parsed.
- `src/app/gates.ts` — A gate step's stdin is the gate request when it declares `input: "gate-request"`, and nothing otherwise.
- `src/schemas/phaxConfig.ts` — A gate step's `command` is a non-empty string; a before-gate step's is a string or a non-empty list of strings.
- `src/schemas/gateAttribution.ts` — gate-attribution.json records each before-gate entry's `command` as phax.json wrote it, each gate step result's `command`, and the gate-writes failure's `command`; current stamp 0.45.0.
- `src/domain/gate/stepCommit.ts` — A step commit's trailers are Run-Id, Short-Name, Phase-Title, Phax-Before-Gate (the step id) and Gate-Log; no command.
- `src/domain/config/mergeLayers.ts` — Overlays replace a whole gate profile by id, its plain before-gate steps and gate steps included; writer keys stay phax.json-only.
- `src/domain/security/agentCommands.ts` — The agent is granted each gate command and each plain before-gate command.

## 2. Problem

With no shell and no stdin, phax cannot run `oxlint -f json . | holdline oxlint prune` as a step. Every way around this costs something:

- A package script (`"prune-lint": "oxlint -f json . | holdline oxlint prune"`) gets its shell from pnpm. But the writer's `runsFrom` must then name `package.json`, which protects every script and every dependency, so the agent can no longer add one.
- A tracked wrapper script (`tools/prune-lint.sh` in `runsFrom`) protects the script but not the tools it starts. Every project has to write and maintain one.
- Making holdline spawn the tool itself turns it into the wrapper its own design rules out, and it still lives in `node_modules`.

A gate step that only reads (`holdline oxlint check`) has the same limit. It is cheaper there, because a gate step declares no `runsFrom`, but it still needs a package script to exist. So the one design that keeps holdline's release cycle tied to the report format rather than the tools' command lines is the one design phax cannot run.

## 3. Product goal

A project can write `oxlint -f json . | holdline oxlint prune` directly in phax.json, as a before-gate step (a protected writer included) or as a gate step, without a shell, a package script or a wrapper script. phax spawns both commands exactly as it spawns any step command today, connects the first one's standard output to the second one's standard input, and adds nothing else. The step's result, log and records say plainly which command produced the report and which one decided the outcome.

> A pipe phax builds is two step commands joined by one connection, never a shell.

## 4. Terminology

- **pipe** — A step command written as `{ "pipe": [<producer>, <consumer>], "exit": "last" | "first-failure" }`: two command strings that phax spawns together, with the producer's standard output connected to the consumer's standard input, and the rule that gives the pipe its exit.
- **producer** — The first command of a pipe. Its standard output goes to the consumer, and the step's log keeps a copy of it.
- **consumer** — The second command of a pipe. It reads the producer's standard output on its standard input.
- **exit rule** — The pipe's required `exit` value. `last`: the consumer's exit decides, as a shell pipe without `pipefail`. `first-failure`: as `pipefail`, the first command to exit non-zero gives the step its exit.
- **command string** — A string phax splits on runs of whitespace into words and spawns with no shell, as `commandWords` does today.
- **shell operator word** — A word that only means something to a shell: `|`, `||`, `&&`, `;`, `&`, `<`, `>`, `>>`, `2>`, `2>&1`.
- **placeholder word** — A word of the form `<name>` (letters, digits, hyphens between angle brackets), as partial commands use.

## 5. Functional requirements

### 5.1 The pipe form

The system shall accept as a step command an object with exactly the two required keys `pipe`, holding exactly two command strings (the producer, then the consumer), and `exit`, holding `"last"` or `"first-failure"` with no default.

### 5.2 A pipe in a before-gate step

The system shall accept a pipe as a before-gate step's `command` and as an element of a before-gate step's `command` list, where it runs in its place in the sequence and stops the list when it fails, as a string element does.

### 5.3 A pipe in a gate step

The system shall accept a pipe as a gate step's `command`.

### 5.4 No shell

The system shall split each command string of a pipe into words and spawn it with no shell, connecting the producer's standard output to the consumer's standard input and leaving the producer's standard input unconnected.

### 5.5 `last`: the consumer's exit decides

WHERE a pipe's `exit` is `last` THE system SHALL take the consumer's exit code as the pipe's exit code, whatever exit code the producer returned.

### 5.6 The producer's output always reaches the consumer

The system shall give the consumer everything the producer wrote to its standard output, even when that is nothing, whatever the producer's exit code.

### 5.7 `first-failure`: the first non-zero exit decides

WHERE a pipe's `exit` is `first-failure` THE system SHALL give the step the exit code of the first command to exit non-zero, and 0 when both exit 0.

### 5.8 `first-failure` names the failing command

IF a pipe whose `exit` is `first-failure` fails THEN the system SHALL name, in the step's log and in the fix prompt, the command that gave the step its exit.

### 5.9 A producer killed by a signal

IF the producer is ended by a signal other than SIGPIPE THEN the system SHALL fail the step, under either exit rule, and name the signal in the step's log.

### 5.10 SIGPIPE is not a failure

WHEN the producer is ended by SIGPIPE THE system SHALL not count it as a failure of the pipe, under either exit rule.

### 5.11 A command that cannot be spawned

IF either command of a pipe cannot be spawned THEN the system SHALL fail the step, under either exit rule, naming that command.

### 5.12 The pipe in the step's log

WHEN a pipe runs THE system SHALL write to the step's log one line naming both commands joined by ` | `, a copy of the producer's standard output, the standard error and exit of both commands, and the consumer's standard output, whichever command failed.

### 5.13 Refuse a malformed pipe

IF a pipe lacks `pipe` or `exit`, has any other key, holds other than exactly two command strings, holds a command string that is empty or only whitespace, or has an `exit` other than `last` or `first-failure` THEN the system SHALL refuse the configuration at load time, naming the step and the pipe.

### 5.14 Refuse shell syntax in a pipe

IF a command string of a pipe holds a shell operator word or a placeholder word THEN the system SHALL refuse the configuration at load time, naming the step and the word.

### 5.15 A pipe takes no gate request

IF a gate step whose command is a pipe declares `input: "gate-request"` THEN the system SHALL refuse the configuration at load time, naming the step.

### 5.16 Layers follow the step

The system shall accept a pipe in exactly the configuration layers where the step that holds it is accepted, adding no layer rule of its own.

### 5.17 runsFrom is unchanged

The system shall apply the same `runsFrom` rules to a protected writer whose command holds a pipe as to any other writer, with no further requirement on what `runsFrom` names.

### 5.18 The pipe in the gate attribution

The system shall record a pipe in gate-attribution.json as the `{ "pipe": [...], "exit": ... }` object phax.json writes, wherever that file records a step's command, under a new stamp of the gate-attribution format.

### 5.19 The pipe as printed

The system shall print a pipe as its producer, ` | `, and its consumer wherever it prints a step's command (fix prompt, `phax records explain`, dry run, plan lint findings).

### 5.20 The agent's grant

WHERE a pipe is the command of a gate step or of a plain before-gate step THE system SHALL grant the agent each of the pipe's two command strings, as it grants a string command of that step.

### 5.21 Step commit trailers unchanged

The system shall write a protected writer's step commit with the same trailers whether or not its command holds a pipe, naming the step's id and never its commands.

## 6. Surface

### config: beforeGate[].command — normative

Summary: A before-gate step, a protected writer included, can pipe one tool's report into another and say whose exit decides, alone or as an element of its command list.

before:

    {
      "id": "prune-lint",
      "command": ["pnpm prune-lint", "pnpm exec oxfmt oxlint-baseline.json"],
      "protectedWrites": ["oxlint-baseline.json"],
      "runsFrom": ["package.json"]
    }

after:

    {
      "id": "prune-lint",
      "command": [
        { "pipe": ["oxlint -f json .", "holdline oxlint prune --from HEAD"], "exit": "last" },
        "pnpm exec oxfmt oxlint-baseline.json"
      ],
      "protectedWrites": ["oxlint-baseline.json"],
      "runsFrom": [".oxlintrc.json"]
    }

### config: gateProfiles.<id>.steps[].command — normative

Summary: A gate step can check a piped report directly, with no package script.

before:

    { "command": "pnpm lint:check", "surface": "local", "firing": "every-phase" }

after:

    {
      "command": { "pipe": ["oxlint -f json .", "holdline oxlint check"], "exit": "last" },
      "surface": "local",
      "firing": "every-phase"
    }

### cli: phax run (configuration refused at load time) — indicative

Summary: A pipe that is malformed, omits its exit rule, holds shell syntax or a placeholder, or takes a gate request is refused before the run starts, naming the step and what is wrong.

    phax run --plan docs/plans/2612041200-lint-plan.md
    phax.json: before-gate step "prune-lint": a pipe holds exactly two commands (found 3)
    phax.json: before-gate step "prune-lint": a pipe needs "exit": "last" or "first-failure"
    phax.json: before-gate step "prune-lint": "2>&1" is shell syntax; phax runs a pipe with no shell
    phax.json: gate step 2 of profile "standard": a pipe takes no gate request (input: "gate-request")

### file: phases/<phase>/checks-attempt-NN.before-gate-<step>.log — indicative

Summary: The step's log shows the pipe on one line, what each command printed and how each ended, including a copy of the report the producer sent.

before:

    $ pnpm prune-lint
    > oxlint -f json . | holdline oxlint prune
    lowered oxlint-baseline.json: 3 entries removed
    exit 0

after:

    $ oxlint -f json . | holdline oxlint prune --from HEAD
    [producer] oxlint -f json .
    [producer stdout] {"diagnostics": [ ... ]}
    [producer] exit 1
    [consumer] holdline oxlint prune --from HEAD
    lowered oxlint-baseline.json: 3 entries removed
    exit 0

    $ pnpm exec oxfmt oxlint-baseline.json
    exit 0

### file: phases/<phase>/gate-attribution.json — normative

Summary: A reader of the gate attribution sees a pipe recorded as the same object phax.json holds, exit rule included, under the new format stamp.

before:

    {
      "$schema": "https://docs.phax.run/schemas/gate-attribution/0.45.0.json",
      "beforeGate": [
        { "id": "prune-lint", "command": ["pnpm prune-lint", "pnpm exec oxfmt oxlint-baseline.json"], "exitCode": 0, "outcome": "accepted", "...": "..." }
      ],
      "steps": [{ "command": "pnpm lint:check", "surface": "local", "result": "pass", "...": "..." }]
    }

after:

    {
      "$schema": "https://docs.phax.run/schemas/gate-attribution/0.46.0.json",
      "beforeGate": [
        {
          "id": "prune-lint",
          "command": [
            { "pipe": ["oxlint -f json .", "holdline oxlint prune --from HEAD"], "exit": "last" },
            "pnpm exec oxfmt oxlint-baseline.json"
          ],
          "exitCode": 0,
          "outcome": "accepted",
          "...": "..."
        }
      ],
      "steps": [
        { "command": { "pipe": ["oxlint -f json .", "holdline oxlint check"], "exit": "last" }, "surface": "local", "result": "pass", "...": "..." }
      ]
    }

### cli: phax records explain — indicative

Summary: The gate and before-gate lines print a pipe as the producer and consumer joined by ` | `.

before:

      before-gate  prune-lint  accepted  pnpm prune-lint; pnpm exec oxfmt oxlint-baseline.json
      gates        pass  pnpm lint:check

after:

      before-gate  prune-lint  accepted  oxlint -f json . | holdline oxlint prune --from HEAD; pnpm exec oxfmt oxlint-baseline.json
      gates        pass  oxlint -f json . | holdline oxlint check

## 7. Non-goals

- Any shell syntax beyond the one connection: no quoting, escaping, globbing, redirection, `&&`, `||`, environment assignments or subshells, in a pipe or anywhere else.
- Pipes of three or more commands.
- Lists of commands in a gate step: a gate step still holds one command, a string or a pipe.
- Feeding the gate request, or any file, to a pipe's producer.
- Checking what the producer printed. Under `last`, guarding against an empty or truncated report is the consumer's job (holdline's), not phax's: a producer that exits non-zero after printing half a report does not fail the step by itself.
- Protecting what runs from `node_modules`. No gate or before-gate command has its tool protected today, and a pipe does not change that: its protection belongs to whatever tracked file the project names in `runsFrom` (a tool config such as `.oxlintrc.json`, or the lockfile if the project chooses it), or to nobody.
- Changing how a plain command string is read: a string that happens to contain `|` is still split into words and spawned as it is today.
- holdline's own command line (whether it spawns the tool, a `--report <file>` flag): holdline's `phax-protected-writer` spec.
- Loosening a baseline from a plan's declaration: `gate-tolerances-loosening`.
- Running every red gate step: `gate-every-red`.
- Changing the configuration snapshot: it keeps each layer's JSON as read, so a pipe passes through it unchanged.

## 8. Acceptance criteria

### A protected writer prunes from a piped report

Given a phax.json whose before-gate step `prune-lint` has `command` `[{ "pipe": ["<fixture producer printing a JSON report and exiting 1>", "<fixture consumer that writes the report to lint-baseline.json and exits 0>"], "exit": "last" }, "<fixture formatter>"]`, `protectedWrites` `["lint-baseline.json"]` and `runsFrom` naming a tracked config file, when `phax run` reaches the phase's gate, then lint-baseline.json holds exactly what the producer printed, the step's outcome is `accepted` with exit code 0 even though the producer exited 1, the formatter ran after the pipe, and the writer's step commit holds the change. (refs §5.1, §5.2, §5.5, §5.6, §5.17)

### An empty output still reaches the consumer

Given a pipe with `"exit": "last"` whose producer prints nothing and exits 1, and whose consumer records the bytes it read and exits 0, when the step runs, then the consumer runs, records an empty input, and the step passes. (refs §5.5, §5.6)

### `first-failure` takes the failing command's exit

Given a before-gate pipe with `"exit": "first-failure"` whose producer exits 3 and whose consumer exits 0, when the step runs and the fix prompt is built, then the step fails with exit code 3, and both the step's log and the fix prompt name the producer as the command that failed. (refs §5.7, §5.8)

### `first-failure` with a failing consumer, and with none

Given a pipe with `"exit": "first-failure"` whose producer exits 0, with in turn a consumer exiting 2 and a consumer exiting 0, when the step runs, then the first fails with exit code 2 and its log and fix prompt name the consumer, and the second passes with exit code 0. (refs §5.7, §5.8)

### No shell between the commands

Given a before-gate pipe with `"exit": "last"` whose producer prints its own arguments and whose consumer copies its stdin to a file, with the producer written as `printf %s $HOME *`, when the step runs, then the file holds the literal words `%s`, `$HOME` and `*` as the producer received them, unexpanded, and the producer's standard input was not connected. (refs §5.4)

### A gate step checks a piped report

Given a gate profile whose step has `command` `{ "pipe": ["<producer>", "<checker>"], "exit": "last" }`, where the checker exits 1 when the report holds a new finding, when the gate runs on a worktree whose report holds a new finding, and then on one that does not, then the step's result is `fail` the first time and `pass` the second time, and gate-attribution.json records the step's `command` as the same object. (refs §5.3, §5.5, §5.18)

### A failing consumer fails the step

Given a before-gate step `[{ "pipe": ["<producer exiting 0>", "<consumer exiting 2>"], "exit": "last" }, "<second command>"]`, when the step runs, then the step's outcome is `fail` with exit code 2, the second command does not run, and the attempt goes to the fix loop naming the step and its log. (refs §5.5, §5.2)

### A producer killed by a signal fails the step

Given a before-gate pipe, once with each `exit` value, whose producer kills itself with SIGKILL and whose consumer exits 0, when the step runs, then the step fails, and its log names the signal on the producer's line. (refs §5.9)

### A consumer that stops reading early does not fail the step

Given a before-gate pipe, once with each `exit` value, whose producer is ended by SIGPIPE while writing more than a pipe buffer holds and whose consumer reads one line and exits 0, when the step runs, then the step passes with exit code 0. (refs §5.10)

### An unspawnable command fails the step

Given a before-gate pipe, once with each `exit` value, one of whose commands names an executable that does not exist, after a protected writer has already run in the attempt, when the step runs, then the step's outcome is `fail`, its log names the command that could not be spawned, the attempt goes to the fix loop, and the worktree is put back to the tree it held just before the first protected writer ran. (refs §5.11)

### The pipe in the step's log

Given a before-gate pipe whose producer prints `REPORT` to stdout and `warn` to stderr and exits 1, and whose consumer prints `done` to stdout and `note` to stderr and exits 0 under `last`, or exits 2, when the step runs, then the step's log holds one line naming both commands joined by ` | `, the copy `REPORT`, `warn` and the producer's exit 1, then `done`, `note` and the consumer's exit. (refs §5.12)

### A malformed pipe is refused at load time

Given a phax.json with, in turn, a pipe of three commands, a pipe holding `"  "`, a pipe object with a third key `from`, a pipe object without `exit`, and one with `"exit": "any"`, when `phax run --plan <plan> --dry-run` loads the configuration, then each one is refused before any worktree exists, and each message names the step and the pipe. (refs §5.13, §5.1)

### Shell syntax and placeholders in a pipe are refused

Given a phax.json with, in turn, a pipe producer `oxlint -f json . 2>&1` and a pipe producer `<report>`, when the configuration loads, then each one is refused, and each message names the step and the word `2>&1` or `<report>`. (refs §5.14)

### A piped gate step takes no gate request

Given a gate step whose `command` is a pipe and which declares `input: "gate-request"`, when the configuration loads, then it is refused, naming the step. (refs §5.15)

### A pipe follows its step's layer

Given a phax.local.json whose gate profile has a gate step whose command is a pipe, and a phax.local.json whose before-gate step has a pipe together with `protectedWrites`, when the configuration loads, then the first loads and its gate step runs the pipe, and the second is refused for `protectedWrites`, as it would be without the pipe. (refs §5.16)

### A pipe is printed as `producer | consumer`

Given a run whose before-gate pipe step failed, when the fix prompt is built and `phax records explain <run> <phase>` runs, then both print the step's command as `<producer> | <consumer>`. (refs §5.19)

### The agent is granted each command of a gate pipe

Given a gate step whose command is `{ "pipe": ["oxlint -f json .", "holdline oxlint check"], "exit": "last" }` and no `security.agentCommands` entry for either tool, when the run's agent grant is resolved, then it holds `oxlint -f json .` and `holdline oxlint check` as gate entries, and a plan requiring `holdline oxlint check` passes `phax plans lint`. (refs §5.20)

### Step commit trailers do not change

Given a protected writer whose command holds a pipe and which changed its baseline, when the gate passes and the step commit is made, then the commit's trailers are exactly `Run-Id`, `Short-Name`, `Phase-Title`, `Phax-Before-Gate: <step id>` and `Gate-Log`, and its message names neither command of the pipe. (refs §5.21)

### Older attributions still read

Given a gate-attribution.json stamped 0.45.0 with string commands, and one written by this release with a pipe, when `phax records explain` reads each, then both read, the new one is stamped with this release's gate-attribution stamp, and the pipe prints as `<producer> | <consumer>`. (refs §5.18, §5.19)

## 9. Open questions

None.

## 9b. Arbitrated questions

### q-shape — How does phax.json spell a pipe?

- pipe-object — An object element `{ "pipe": [producer, consumer] }`, accepted wherever a command string is — abandons: brevity: a one-pipe step needs an object where a nested list would be shorter
- nested-list — A list element that is itself a list of command strings (`[["oxlint -f json .", "holdline oxlint prune"]]`) — abandons: unambiguous reading: a list of strings already means "in sequence", so a list inside a list reads as a sequence of sequences, and nothing in the shape says "connected"
- stdin-from — A `stdinFrom` key on the step naming the producer — abandons: position: a step could not pipe and then format in one command list, and a gate step would have two stdin keys (`input` and `stdinFrom`)

Recommendation: pipe-object — The object names what it does, needs one variant per form (a string, a pipe, or a list of those), and fits a gate step's single command without a list. A few extra characters is a small price for a shape no reader can confuse with a sequence.

Decision: other — by operator (Rémy Loubradou), 2026-12-04
Why: Decided by the operator on 2026-12-04: the pipe-object, carrying its exit rule. A pipe is an object `{ "pipe": [producer, consumer], "exit": "last" | "first-failure" }`, accepted wherever a command string is (a gate step's command, a before-gate step's command, an element of a before-gate command list). Both keys are required; `exit` has no default. It names what it does and leaves room for later options, added to the accepted set without a shim. Advocate: The strongest case for pipe-object as listed: a single key is the shortest unambiguous spelling, and one fixed exit behaviour leaves the operator nothing to choose or get wrong. Principles: E0, S2. Reversibility: costly. Revised: terminology, requirements, surface, acceptanceCriteria, planningNote, docsPage.

### q-exit — Whose exit decides a pipe?

- last-decides — The consumer's, as a shell pipe without `pipefail`; a producer that cannot be spawned, or is killed by a signal other than SIGPIPE, fails the step — abandons: phax's own check on the producer: a producer that crashes with a non-zero exit after printing half a report goes unnoticed by phax, and only the consumer can catch it
- pipefail — Any non-zero exit fails the step — abandons: the main use: Oxlint exits 1 whenever it reports something, so every prune would fail, and the usual workaround (`|| true`) needs a shell
- producer-exits — A per-pipe list of producer exits to accept (`"producerExits": [0, 1]`) — abandons: a small surface: a new key on every pipe, and the operator has to know each tool's exit codes

Recommendation: last-decides — The tool already exits non-zero when it finds something, and only the consumer knows whether the report it read is whole. holdline treats an empty or unparseable report as an error, and the spec says that guard is the consumer's job. SIGPIPE is excepted because a consumer that stops reading early is not a producer failure.

Decision: other — by operator (Rémy Loubradou), 2026-12-04
Why: Decided by the operator on 2026-12-04: the pipe declares it, in its required `exit` key. `last`: the consumer's exit decides, as a shell pipe without `pipefail`; the producer's stdout always reaches the consumer, even empty, whatever the producer's exit (Oxlint and Knip exit 1 when they report something); guarding against an empty or truncated report is the consumer's job, and the spec says so. `first-failure`: as `pipefail`, the first command to exit non-zero gives the step its exit, and the step's log and fix prompt name that command. In both, a command that cannot be spawned fails the step, naming it; a producer killed by SIGPIPE is not a failure. The step's log keeps what the fix turn needs whichever command failed: the stderr of both commands, the consumer's stdout, and a copy of the producer's stdout (which otherwise goes only into the pipe). Advocate: The strongest case for last-decides: one behaviour for every pipe covers the only known use with nothing to declare, and keeps the log free of a possibly large copy of the report. Principles: E0, S2, S5. Reversibility: costly. Revised: terminology, requirements, surface, nonGoals, acceptanceCriteria, planningNote, docsPage.

### q-runs-from — What must a protected writer's `runsFrom` name when both commands of its pipe come from `node_modules`?

- no-change — No change: one tracked glob is still enough; a tool config such as `.oxlintrc.json` protects what the tools are told — abandons: protection of the tools' code itself, which stays nobody's, as it is for every gate command today
- require-lockfile — Require the lockfile in `runsFrom` whenever a writer's command runs a package binary — abandons: the agent's ability to change dependencies: every dependency change in a phase becomes a protected change that pauses the run
- pinned-dlx — Require a pinned package command (`pnpm dlx holdline@<exact>`) and accept an empty `runsFrom` — abandons: offline, fast gates and a single version source: each attempt fetches or resolves the package outside the lockfile

Recommendation: no-change — A pipe adds no new way to run untracked code: it only spawns commands the way phax already does. Requiring the lockfile would push a cost onto projects that phax demands of no other gate command. The spec states the limit plainly instead.

Decision: no-change — by operator (Rémy Loubradou), 2026-12-04
Why: Decided by the operator on 2026-12-04. Advocate: The strongest case for require-lockfile: a protected writer's guarantee is hollow if a phase can swap the code that writes the protected file. Principles: S1, C1. Reversibility: cheap. Revised: none.

### q-gate-steps — Do gate steps (`steps`) accept the pipe form too?

- gate-too — Yes: a gate step's command is a string or a pipe — abandons: the smaller change: every reader of a gate step's command (lint, the agent grant, the fix prompt, the duplicate check, the attribution) has to learn the object
- before-gate-only — No: only before-gate steps pipe — abandons: a script-free reading check: `holdline oxlint check` still needs a package script, which is the route this spec exists to remove

Recommendation: gate-too — The reading half of holdline is the gate's job. Leaving it behind a package script would keep exactly the indirection the operator asked to remove, and the readers that change are known and limited.

Decision: gate-too — by operator (Rémy Loubradou), 2026-12-04
Why: Decided by the operator on 2026-12-04. Advocate: The strongest case for before-gate-only: a package script costs a reading step no protection, so the gate's command can stay a plain string for every reader. Principles: S1, C5. Reversibility: costly. Revised: none.

### q-pipe-length — How many commands may a pipe hold?

- exactly-two — Exactly two: a producer and a consumer — abandons: `a | b | c`: a filter between the tool and the reader needs a later change
- two-or-more — Two or more, with the last one's exit deciding — abandons: a small, fully specified failure model: middle commands raise questions about signals, logging and stderr that no current use needs

Recommendation: exactly-two — The only known use has two commands. Accepting longer pipes later is a purely additive change to the accepted set, with no shim to keep.

Decision: exactly-two — by operator (Rémy Loubradou), 2026-12-04
Why: Decided by the operator on 2026-12-04. Advocate: The strongest case for two-or-more: a project that needs a filter between the tool and the reader would otherwise be back to a script. Principles: S1. Reversibility: cheap. Revised: none.

### q-overlay — Is a pipe accepted in phax.local.json and ~/.phax/config.json?

- follow-step — Wherever its step is accepted; writer keys stay phax.json-only on their own, so a writer's pipe is phax.json-only anyway — abandons: the rule that every pipe phax builds is visible in tracked configuration
- refuse-in-overlays — Refused in both overlays, like the writer's keys — abandons: a script-free pipe in a local or global profile: the operator falls back to `sh -c "..."`, a real shell, which this spec exists to avoid

Recommendation: follow-step — A pipe gives a plain step or a gate step no right that a string command doesn't already have, since an overlay can already run any command. Refusing it would push local profiles toward a shell. A writer's pipe is already phax.json-only through `protectedWrites` and `runsFrom`.

Decision: follow-step — by operator (Rémy Loubradou), 2026-12-04
Why: Decided by the operator on 2026-12-04. Advocate: The strongest case for refuse-in-overlays: every pipe phax builds would be reviewable in tracked configuration. Principles: S1, C1. Reversibility: costly. Revised: none.

## 10. Implementation-planning note

Settled:

- No shell, ever: each command string of a pipe is split as `commandWords` splits it and spawned as today; no quoting, redirection or other shell syntax comes with the pipe.
- All §9 questions are decided. A pipe is `{ "pipe": [producer, consumer], "exit": "last" | "first-failure" }`, both keys required and `exit` without a default; later options are added to the accepted set without a shim.
- A command of a pipe that cannot be spawned fails the step. This differs from a string command that cannot be spawned, which stays a fault of the run.
- Persisted shapes: gate-attribution.json gets a new stamp at this release. Its before-gate entry `command`, its configured gate step result `command` and its `gateWrites` failure `command` accept the pipe object as a required variant of the union, with no back-compat shim. Readers of older stamps lift them as they are, since a string is still a valid command.
- Unchanged persisted shapes: step commit trailers (they name the step id only), the before-gate log path, and config-snapshot.json (it keeps layers as raw JSON).

Left open:

- Exactly how the step's log marks each command's output and exit, and how it names a signal.
- The exit code recorded when a step fails with no non-zero exit to take: a producer killed by a signal, or a command that cannot be spawned (any non-zero value works, as long as the outcome is `fail`).
- Under `first-failure`, when both commands exit non-zero: the verdict says "the first command to exit non-zero" without saying whether first means pipe order (the producer) or time. Confirm with the operator; pipe order is the deterministic reading, and differs from a shell's `pipefail`, which takes the rightmost.
- Whether the producer's output streams to the consumer or is collected first, and how the log's copy of it is written. The behavior must not depend on the report fitting in memory or in a pipe buffer.

Constraints:

- All spawning goes through the Shell port; the pipe is connected in the infra adapter, never in app or domain code.
- Two gate steps of one profile whose pipes split into the same words are duplicates, as two equal strings are today.
- A pipe in a before-gate list keeps the list's rule: the list stops at the first element that fails, and the step's recorded exit code is that element's.
- The guiding rule binds every reader of a command: no place in phax may turn a pipe back into a string and hand it to a shell.

## 11. Docs page

Page: docs/gate-profiles.md, section "Before-gate steps and protected writers" (a new "Pipes" subsection)

Reader: An operator wiring a report-reading tool such as holdline as a protected writer or a gate check, who wants to know what phax pipes, which `exit` to declare, and what stays unprotected.

Example: "beforeGate": [{
  "id": "prune-lint",
  "command": [
    { "pipe": ["oxlint -f json .", "holdline oxlint prune --from HEAD"], "exit": "last" },
    "pnpm exec oxfmt oxlint-baseline.json"
  ],
  "protectedWrites": ["oxlint-baseline.json"],
  "runsFrom": [".oxlintrc.json"]
}]

## 12. Decision log

- 2026-12-04 q-shape decided other — operator (Rémy Loubradou) — revised 6 sections
- 2026-12-04 q-exit decided other — operator (Rémy Loubradou) — revised 7 sections
- 2026-12-04 q-runs-from decided no-change — operator (Rémy Loubradou)
- 2026-12-04 q-gate-steps decided gate-too — operator (Rémy Loubradou)
- 2026-12-04 q-pipe-length decided exactly-two — operator (Rémy Loubradou)
- 2026-12-04 q-overlay decided follow-step — operator (Rémy Loubradou)
