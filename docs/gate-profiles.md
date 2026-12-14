# Gate profiles

A gate profile is an object in `phax.json`, named by its id. A project can define several, and each plan names the one that verifies its whole run. This page is for the operator whose project defines more than one profile and wants a plan to run under another than the first, and for the operator whose gate reads a baseline or a ratchet the phases may pay down.

## Define the profiles

`gateProfiles` maps an id to `{ "protectedPaths", "beforeGate", "steps" }`. `steps` is the gate itself; `protectedPaths` and `beforeGate` are covered in [Before-gate steps and protected writers](#before-gate-steps-and-protected-writers) below and are empty when a profile declares neither. Here `standard` is the full gate and `light` is for changes to the docs:

```json
{
  "$schema": "https://docs.phax.run/schemas/phax-config/0.48.0.json",
  "gateProfiles": {
    "standard": {
      "protectedPaths": [],
      "beforeGate": [],
      "steps": [
        { "command": "pnpm typecheck", "surface": "local", "firing": "every-phase" },
        { "command": "pnpm test", "surface": "local", "firing": "every-phase" },
        { "command": "pnpm build", "surface": "product", "firing": "terminal" }
      ]
    },
    "light": {
      "protectedPaths": [],
      "beforeGate": [],
      "steps": [
        { "command": "pnpm format:check", "surface": "local", "firing": "every-phase" },
        { "command": "pnpm site:build", "surface": "product", "firing": "terminal" }
      ]
    }
  }
}
```

A profile is defined when it has at least one entry in `steps`. All three keys are required; a profile written as a bare array is refused with exit 2 (see [Upgrading](upgrading.md#0450)). A plan writes the id as one word, so an id it can declare holds no space and no backtick. The order of the entries chooses nothing.

`phax.local.json` and `~/.phax/config.json` can add profiles, and replace one under the same id. A `workspaces` entry can also hold its own `gateProfiles`, which replace the top-level list under the same id for that workspace. `phax run`, `phax plans lint` and `phax resume` select no workspace, so they read the top-level `gateProfiles`. Since no command selects a workspace, a workspace entry's profile holds gate steps only: a `protectedPaths` or `beforeGate` that is not empty there is refused at load time, in phax.json and in an overlay alike.

## Declare the profile in the plan

Every plan declares exactly one profile before its first phase, in a `## Gate profile` section:

```markdown
## Gate profile

`light`

## Required commands

- (none)
```

The id is written as a code span or a bare word. phax reads the section itself and never asks a model for it. There is no default, and a phase cannot have a profile of its own. A phase's `### Verification` says what proves the phase beyond the profile. A headless planning session is given the defined profiles with their steps, and phax renders the one it chose into the section.

The declaration is part of the approved plan. Changing it makes the plan edited since its approval, and `phax run` refuses it until you approve it again. Editing the steps of a profile in `phax.json` does not: a run takes the steps `phax.json` holds when it starts, or at the last `--reload-config` (see [Resume keeps the configuration](#resume-keeps-the-configuration)).

## Check and run

`phax plans lint` checks the declaration, and checks the plan's required commands against `security.agentCommands` and the declared profile's steps alone. A missing or doubled declaration is a `structure` error:

```text
error    structure     -  the plan declares no gate profile (## Gate profile)
error    structure     -  the plan declares more than one gate profile (## Gate profile)
```

`phax run` refuses such a plan before it calls any model, and names `phax plans lint`.

The dry run names the profile that would gate the run:

```bash
phax run --plan <plan> --dry-run
#   Gate profile: light
```

`phax run --plan <plan>` then gates every phase with `light`'s steps.

## Before-gate steps and protected writers

A gate step is meant to read, not write: `oxlint --max-warnings 0` fails until the code is clean, and the baseline that excuses today's debt is a file an operator edits by hand. `beforeGate` gives a project a place for a step that is allowed to write, run before the gate, so the gate can go back to only reading.

A gate profile is an object: `{ "protectedPaths": [], "beforeGate": [], "steps": [...] }`. `protectedPaths` adds to the global list for this profile alone; `beforeGate` is this profile's own before-gate steps; `steps` is what the profile's array held before. phax.json also gets a required top-level `beforeGate`, for steps every profile runs. An attempt runs the global `beforeGate` steps in order, then the profile's own, each to its end before the next starts, and only then the gate.

```json
{
  "$schema": "https://docs.phax.run/schemas/phax-config/0.48.0.json",
  "beforeGate": [{ "id": "fmt", "command": "npm run fmt" }],
  "gateProfiles": {
    "standard": {
      "protectedPaths": [],
      "beforeGate": [
        {
          "id": "prune-debt",
          "command": "node tools/prune-debt.mjs",
          "protectedWrites": ["debt-baseline.json"],
          "runsFrom": ["tools/prune-debt.mjs"]
        }
      ],
      "steps": [{ "command": "npm run lint", "surface": "local", "firing": "every-phase" }]
    }
  }
}
```

A before-gate step has an `id` and a `command`. The command may be one string or one [pipe](#pipes), or a non-empty list of them run in order, within the one step and with that step's rights; a list stops at its first failing command, and an empty list is refused at load time. A step without `protectedWrites` is a plain step: it may rewrite ordinary files (a formatter, for instance), but not a protected path, or the attempt fails naming the step.

**Protected writers.** A before-gate step becomes a protected writer by declaring both `protectedWrites` (the literal file paths it alone may change) and `runsFrom` (the globs of the files its own command runs from — the script, its config, its tool). Both are accepted in phax.json only, never in `phax.local.json` or `~/.phax/config.json`. A `protectedWrites` entry must be a literal path, named by one step only, and not matched by any `runsFrom` glob or by phax.json's own path; a `runsFrom` glob that matches no tracked file at the run's base stops `phax run` or `phax resume` before any agent turn, exit 2. The writer may also change any path that is not protected — ordinary code the agent left half-formatted, for instance.

**The writer-last rule.** A plain step may never come after a protected writer in the run's order (global steps, then the profile's): that configuration is refused at load time, naming both steps. A protected writer owns the format of what it writes, so a tool followed by its own formatter is written as one step's `command` list (`["other-tool prune", "oxfmt other-baseline.json"]`), not as two steps.

**Step commits.** When the gate passes, the phase commit holds the tree the worktree held just before the first protected writer ran (the whole worktree when none ran). Each protected writer that changed anything then gets a commit of its own, in the order the writers ran, holding everything that writer changed — the protected file and any ordinary file alongside it — on top of the tree it ran on. The subject is `chore(phax): <step id> after <phase id>`; the body names the paths; the trailers are `Run-Id`, `Short-Name`, `Phase-Title`, `Phax-Before-Gate: <id>` and `Gate-Log`, and never `Phase-Id`, so a reader does not take it for the phase's own commit:

```
e4f5a6b chore(phax): prune-debt after p2
  Files written by the before-gate step prune-debt: debt-baseline.json, src/totals.ts
  ---
  Run-Id: 2612031200-totals
  Short-Name: totals
  Phase-Title: Print order totals
  Phax-Before-Gate: prune-debt
  Gate-Log: phases/p2/checks-attempt-02.log
```

**A failed commit resumes from the recorded trees.** When the gate passed beside a protected writer and a commit then failed (a pre-commit hook that refuses it, for instance), `phax resume` makes the missing commits from the trees the passing attempt recorded, without running the before-gate steps or the gate again. So the worktree must still hold what the gate checked: a resume after any edit since the pause, to an ordinary file as well as a protected one, pauses again as a failed commit, naming each path that differs. Put the paths back, or run `phax reset-phase <run> <phase> --yes` to run the phase again. A hook that refuses the agent's own files fails the same way at every resume, so it, too, needs `phax reset-phase`, or a fix to the hook. Without a writer, a resume commits the worktree as it stands.

**A refused writer pauses for the operator.** When a writer changes a protected path outside its own `protectedWrites`, the step is refused: the worktree goes back to what it was just before the step ran, and the phase pauses with no fix prompt and no fix attempt counted. A resume re-enters at the agent check, the before-gate steps and the gate, with a fresh fix budget. A plain resume reads the run's configuration snapshot, not phax.json: when the fix is to the step's declaration in phax.json (naming the path in its `protectedWrites`), resume with `phax resume <run> --yes --reload-config`. A fix to the step's own script (a `runsFrom` path) must reach the run's base, or be followed by `phax reset-phase <run> <phase> --yes`: made in the phase worktree, the next attempt's agent check takes it for a protected change.

**A failed attempt's tightening is discarded.** When a before-gate step fails (a plain step that writes a protected path, any step that exits non-zero) the attempt fails into the fix loop as a gate failure does, naming the step and its log, and the worktree is put back to the tree it held just before the first protected writer ran. The same holds when the attempt ends in a fault of the run rather than a failure (a before-gate or gate command that cannot be spawned, a git or file error) or a refused gate step. The next attempt reruns every before-gate step from the base, so the agent's fix turn never sees an already-tightened file.

**A gate only reads, beside a writer.** In a profile whose run order holds no protected writer, a gate step that writes to the worktree keeps working as before: the write lands in the phase commit as today. Once a profile declares a protected writer, global or its own, a gate step that then changes the worktree fails the attempt, naming the step and the paths it changed, and says to move it to `beforeGate`.

**Closing a stop runs the gate steps only.** Closing a declared interactive phase or a held one (`phax resume <run> --yes` on a run awaiting review) runs the profile's `steps` alone: no before-gate step runs, so nothing formats the corrections or prunes a baseline. Run the formatter (and any prune) yourself in the phase worktree before you close.

**Advice for a writer's command.** A protected writer's command is the operator's; it is not told which paths it may read as authoritative. A command that wants to start from the committed content of a path it protects, rather than whatever the worktree already holds, can read it with `git show HEAD:<path>`: `HEAD` is the phase base while the before-gate steps run.

### Pipes

Some tools read another tool's report on stdin: `oxlint -f json . | holdline oxlint prune`. phax runs step commands with no shell, so it takes the pipe as an object:

```text
{ "pipe": [producer, consumer], "exit": "last" | "first-failure" }
```

Both keys are required, `exit` has no default, and no other key is accepted. `pipe` holds exactly two command strings. phax spawns both and streams the producer's standard output into the consumer's standard input.

**Where a pipe is accepted.** As a gate step's `command`, as a before-gate step's `command` (a protected writer's included), and as an element of a before-gate `command` list, where it runs in its place and stops the list when it fails. A gate step still holds one command, a string or a pipe, never a list. A pipe takes no gate request: a gate step whose command is a pipe and declares `input: "gate-request"` is refused at load time.

A protected writer that prunes a baseline from a piped report, then formats it:

```json
{
  "id": "prune-lint",
  "command": [
    { "pipe": ["oxlint -f json .", "holdline oxlint prune --base HEAD"], "exit": "last" },
    "pnpm exec oxfmt oxlint-baseline.json"
  ],
  "protectedWrites": ["oxlint-baseline.json"],
  "runsFrom": [".oxlintrc.json"]
}
```

A gate step that checks a piped report:

```json
{
  "command": { "pipe": ["oxlint -f json .", "holdline oxlint check --base origin/main"], "exit": "last" },
  "surface": "local",
  "firing": "every-phase"
}
```

A pipe follows its step's layer and adds no rule of its own. It is accepted in `phax.local.json` and `~/.phax/config.json` wherever its step is. A protected writer's pipe is phax.json only, because `protectedWrites` and `runsFrom` are.

**There is no shell.** Each command string is split on whitespace into words, with no quoting, expansion or globbing, and the producer's standard input is not connected. In a pipe, a word that is shell syntax (`|`, `||`, `&&`, `;`, `&`, `<`, `>`, `>>`, `2>`, `2>&1`) or a placeholder (`<name>`) is refused at load time, naming the step and the word:

```text
phax.json: before-gate step "prune-lint": "2>&1" is shell syntax; phax runs a pipe with no shell
```

A plain string command is not checked this way: one that holds `|` is still split into words and spawned as it is, with `|` as an ordinary argument.

**Whose exit decides.**

- `last`: the consumer's exit code is the pipe's, whatever the producer returned, as in a shell pipe without `pipefail`. Use it when the producer exits non-zero whenever it has something to report.
- `first-failure`: the first command in pipe order that exits non-zero gives the pipe its exit, and the pipe passes when both exit 0. When both fail, the producer's exit wins. This differs from a shell's `pipefail`, which takes the rightmost failure.

Under either rule:

- A producer ended by SIGPIPE, because the consumer stopped reading, is not a failure. Many producers never die that way, though: a Node program, or a Rust binary that ignores SIGPIPE, may instead get an EPIPE write error and exit non-zero. Under `first-failure`, a consumer that stops reading early can then fail the step through the producer's exit; under `last` it cannot.
- A producer ended by any other signal fails the step with exit code 128 + the signal's number.
- A consumer ended by a signal gives the pipe 128 + the signal's number, unless the producer's own exit decides first.
- A command that cannot be spawned fails the step with exit code 127. A consumer that cannot be spawned leaves the producer not run. A producer that cannot be spawned leaves the consumer to run on an empty input. Unlike a string command that cannot be spawned, this is a step failure that goes to the fix loop, not a fault of the run.

127 and 128 + n can also be a tool's own exit codes; the log tells them apart.

**The step's log.** A pipe's entry names both commands on one line, holds a copy of the producer's standard output, and says how each command ended, whichever failed. The `prune-lint` writer above logs:

```text
$ oxlint -f json . | holdline oxlint prune --base HEAD
[producer] oxlint -f json .
[producer stdout]
{"diagnostics": [ ... ]}

[producer] exit 1
[consumer] holdline oxlint prune --base HEAD
✓ pruned oxlint-baseline.json from HEAD: 3 lowered, 0 dropped
exit 0

$ pnpm exec oxfmt oxlint-baseline.json
exit 0
```

The copy is the producer's bytes as they are, followed by a line break, so a report that ends with one is followed by a blank line. The log is therefore as large as the report. A fix prompt quotes no more than the first 8 KiB and the last 24 KiB of a failed step's log, any step's, with a line naming the full log in place of what it leaves out. The producer's standard error, when there is any, follows a `[producer stderr]` line. The consumer's output is not prefixed, as a plain command's is not. A command ends with `exit N`, `killed by SIGKILL` (the signal's name) or `could not be spawned: <message>`; the producer's line can also read `ended by SIGPIPE (not a failure)` or `not run`. A failed pipe adds a last line, `failed: <command>`, naming the command that gave the step its exit, and the fix prompt names it too.

**The agent's allowed commands.** Both command strings of a gate step's pipe, or of a plain before-gate step's pipe, are allowed to the agent, as a string command is. A protected writer's commands are not (see [Shell command execution](security.md#shell-command-execution)).

**What stays unprotected.**

- What runs from `node_modules` is protected by nobody, as for every gate and before-gate command.
- A writer's `runsFrom` names the tracked files the project chooses, such as a tool config (`.oxlintrc.json` above), or the lockfile if it chooses. phax requires nothing more of a writer because its command is a pipe.
- phax does not check what the producer printed. Under `last`, a producer can exit non-zero after printing half a report, or none, without failing the step: refusing an empty or truncated report is the consumer's job.

## A profile phax.json does not define

Rename `light` to `docs` in `phax.json`, and the plan that declares `light` no longer lints. The finding has the `gate-profile` check, names the profiles that exist, and lint exits 1. The required commands are not checked until the profile is fixed.

```text
error    gate-profile  -  gate profile "light" is not defined in phax.json (defined: standard, docs)
```

`phax run`, with or without `--dry-run`, exits 2 before any worktree, run branch or run folder exists:

```text
gate profile "light" is not defined in phax.json (defined: standard, docs)
  the plan declares it under ## Gate profile; no worktree was created
```

Restore the id in `phax.json`, or change the declaration and approve the plan again.

## Resume keeps the configuration

`phax run` never reads phax.json from the directory it is invoked from: it reads phax.json and phax.local.json from the repository's **main checkout** — the tree the operator works in, never a phase worktree — and saves the resolved result as a **configuration snapshot**, `config-snapshot.json` in the run's folder. Only where the configuration is read moves: invoked in a linked worktree, the run still acts on that worktree — its plan, and its HEAD as the run's base. The before-gate steps, the effective protected list and the gate profile's steps all come from that snapshot, not from a file on disk.

Every `phax resume` reads the run's snapshot and resolves the run's configuration from it; it reads no phax.json, whatever directory it is invoked from, and whatever a phax.json on disk — in the main checkout or in a phase worktree — now says. A run records its gate profile when it starts, too: resume gates the remaining phases with that profile, even if the plan now declares another or phax.json lists another first.

```text
phax resume totals --yes
  configuration: the run's snapshot of 2026-12-03T12:00:41Z
```

**`--reload-config` takes an edit explicitly.** `phax resume <run> --yes --reload-config` reads phax.json and phax.local.json from the main checkout again, replaces the snapshot with the result, and records the reload (its time and whether the configuration changed) in the run's records:

```text
phax resume totals --yes --reload-config
  configuration reloaded from /work/shop/phax.json and /work/shop/phax.local.json (changed)
  the reload is recorded in the run's records; protected paths and before-gate steps now come from it
```

A main checkout whose configuration does not load is refused with exit 1. A reloaded configuration that no longer defines the run's gate profile is refused the same way resume refuses it without `--reload-config`, with exit 2. Either way the snapshot stays as it was.

**A run started before the snapshot existed** has none to read: its first resume under this release takes one from the main checkout, saves it, and says so, before gating the remaining phases.

A run started by 0.42.0 or earlier cannot be resumed: finish it with that release, or archive it with `phax archive <run> --force` and run its plan again.

## Records

The review handoff and the pull request description name the run's profile. So does each phase record: `phax records explain` prints it on a `profile` line above `gates`, and `--json` holds it as `gateProfile`. A record written before shows `(not recorded)`.

`gate-attribution.json` records a [pipe](#pipes) as the `{ "pipe": [...], "exit": ... }` object phax.json writes, wherever it records a step's command, under the format's 0.46.0 stamp. `phax records explain` lists each attempt's before-gate steps (`before-gate`, the step's id, its outcome and its command, a list joined by `; `) above its gate steps, and prints a pipe in either as `<producer> | <consumer>`. `--json` gives each command as the record holds it, a pipe as its object, exit rule included:

```text
gates    committed after 1 attempt(s)   surfaces  local
  attempt 01   4.1 s
    before-gate  prune-lint  accepted  oxlint -f json . | holdline oxlint prune --base HEAD; pnpm exec oxfmt oxlint-baseline.json
    oxlint -f json . | holdline oxlint check --base origin/main    local        pass      4.1 s
```

## Older plans

A hand-written plan with no declaration gains one by editing it: add the section, then approve it again.

A plan with a JSON sidecar stamped 0.38.0 or earlier is migrated instead:

```bash
phax artifact migrate-documents --gate-profile standard
```

This writes the id into the sidecar and renders `## Gate profile` into the plan's body, so approve an Approved plan again afterwards. One call applies the one id to every plan it migrates. Without the flag such a plan is refused, naming the flag, and an id `phax.json` does not define is refused with exit 2.
