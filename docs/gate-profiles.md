# Gate profiles

A gate profile is an object in `phax.json`, named by its id. A project can define several, and each plan names the one that verifies its whole run. This page is for the operator whose project defines more than one profile and wants a plan to run under another than the first, and for the operator whose gate reads a baseline or a ratchet the phases may pay down.

## Define the profiles

`gateProfiles` maps an id to `{ "protectedPaths", "beforeGate", "steps" }`. `steps` is the gate itself; `protectedPaths` and `beforeGate` are covered in [Before-gate steps and protected writers](#before-gate-steps-and-protected-writers) below and are empty when a profile declares neither. Here `standard` is the full gate and `light` is for changes to the docs:

```json
{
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

A before-gate step has an `id` and a `command`. The command may be one string, or a non-empty list of strings run in order, within the one step and with that step's rights; a list stops at its first failing command, and an empty list is refused at load time. A step without `protectedWrites` is a plain step: it may rewrite ordinary files (a formatter, for instance), but not a protected path, or the attempt fails naming the step.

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

**A failed commit resumes from the recorded trees.** When the gate passed beside a protected writer and a commit then failed (a pre-commit hook that refuses it, for instance), `phax resume` makes the missing commits from the trees the passing attempt recorded, without running the before-gate steps or the gate again. So the worktree must still hold what the gate checked: a resume after any edit since the pause, to an ordinary file as well as a protected one, pauses again as a failed commit, naming each path that differs. Put the paths back, or run `phax reset-phase <run> <phase>` to run the phase again. A hook that refuses the agent's own files fails the same way at every resume, so it, too, needs `phax reset-phase`, or a fix to the hook. Without a writer, a resume commits the worktree as it stands.

**A refused writer pauses for the operator.** When a writer changes a protected path outside its own `protectedWrites`, the step is refused: the worktree goes back to what it was just before the step ran, and the phase pauses with no fix prompt and no fix attempt counted. A resume re-enters at the agent check, the before-gate steps and the gate, with a fresh fix budget. A plain resume reads the run's configuration snapshot, not phax.json: when the fix is to the step's declaration in phax.json (naming the path in its `protectedWrites`), resume with `phax resume <run> --yes --reload-config`. A fix to the step's own script (a `runsFrom` path) must reach the run's base, or be followed by `phax reset-phase <run> <phase>`: made in the phase worktree, the next attempt's agent check takes it for a protected change.

**A failed attempt's tightening is discarded.** When a before-gate step fails (a plain step that writes a protected path, any step that exits non-zero) the attempt fails into the fix loop as a gate failure does, naming the step and its log, and the worktree is put back to the tree it held just before the first protected writer ran. The same holds when the attempt ends in a fault of the run rather than a failure (a before-gate or gate command that cannot be spawned, a git or file error) or a refused gate step. The next attempt reruns every before-gate step from the base, so the agent's fix turn never sees an already-tightened file.

**A gate only reads, beside a writer.** In a profile whose run order holds no protected writer, a gate step that writes to the worktree keeps working as before: the write lands in the phase commit as today. Once a profile declares a protected writer, global or its own, a gate step that then changes the worktree fails the attempt, naming the step and the paths it changed, and says to move it to `beforeGate`.

**Closing a stop runs the gate steps only.** Closing a declared interactive phase or a held one (`phax resume <run> --yes` on a run awaiting review) runs the profile's `steps` alone: no before-gate step runs, so nothing formats the corrections or prunes a baseline. Run the formatter (and any prune) yourself in the phase worktree before you close.

**Advice for a writer's command.** A protected writer's command is the operator's; it is not told which paths it may read as authoritative. A command that wants to start from the committed content of a path it protects, rather than whatever the worktree already holds, can read it with `git show HEAD:<path>`: `HEAD` is the phase base while the before-gate steps run.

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

## Older plans

A hand-written plan with no declaration gains one by editing it: add the section, then approve it again.

A plan with a JSON sidecar stamped 0.38.0 or earlier is migrated instead:

```bash
phax artifact migrate-documents --gate-profile standard
```

This writes the id into the sidecar and renders `## Gate profile` into the plan's body, so approve an Approved plan again afterwards. One call applies the one id to every plan it migrates. Without the flag such a plan is refused, naming the flag, and an id `phax.json` does not define is refused with exit 2.
