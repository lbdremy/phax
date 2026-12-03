---
status: Completed
date: 2026-12-03
audience: implementation planning with Claude Code
scope: functional behavior and consumption surface
approved:
  date: 2026-12-03
  baseline: 2d8b4d4
---
# Gate tolerances: steps before the gate, and the tightening

## 1. Context

A gate profile in phax.json is a named array of steps, and a plan declares the one that gates its run. `phax.local.json` and `~/.phax/config.json` may add a profile or replace one under the same id. A step's command runs in the phase worktree. Nothing stops a step from writing there: this repository's `standard` profile starts with `pnpm format`, which rewrites files, and keeps `pnpm format:check` later in the same list.

`protectedPaths` is a top-level key that only phax.json may carry. It lists the files whose change is the operator's decision. When it is declared, the loaded phax.json is protected too. In secure mode Claude Code and Vibe get native deny rules for the literal globs. The guarantee is the check: after every gate attempt, whatever the steps did, phax compares the worktree with the phase base. A protected change fails the attempt into the fix loop. A refused gate step pauses the phase for the operator, with no fix attempt counted.

Order of a phase today: agent turn, then gate attempts with fix turns, then one phase commit holding the whole worktree. A commit-only resume checks protected paths against the phase base before it commits. The handoff check and a held phase's re-entry check judge against the phase commit. `phax reset-phase` discards the phase's work.

Where a run reads its config: `phax run` and `phax resume` load phax.json from the directory they are invoked from. A resume invoked inside a phase worktree therefore reads that worktree's phax.json and phax.local.json. `phax brief` and the review entry already load from the main checkout.

This repository protects `lint-baseline.json` and `knip-baseline.json`, the baselines of tolerated lint and knip findings. It does not protect the scripts that write and check them. `pnpm lint --prune` and `pnpm knip --prune` are the operator's commands: they lower or drop entries and add none.

Ground read:

- `docs/briefs/gate-tolerances.md` — The brief: why, the direction, and the operator's decisions of 2026-11-30 and 2026-12-03 (the shape by profile) that this spec does not reopen.
- `docs/briefs/gate-tolerances-loosening.md` — The second spec's brief; the loosening hands its input to the command through a placeholder in the command line.
- `phax.json` — This repository's config: `standard` is an array whose first step is `pnpm format`; both baselines sit in the global `protectedPaths`.
- `src/schemas/phaxConfig.ts` — `GateProfilesSchema` is a record of non-empty step arrays; `protectedPaths` is top-level only and accepted in phax.json alone.
- `src/domain/gate/gateProfile.ts` — How a run resolves its profile; a workspace entry replaces the top-level one under the same id.
- `src/domain/gate/partialCommand.ts` — Gate steps' `<files>` placeholder in a command line, the form the loosening's input to a before-gate command will take.
- `src/domain/config/mergeLayers.ts` — User overlays replace a gate profile per id.
- `src/app/loadConfig.ts` — Config is found from the directory given; the loaded phax.json's path is appended to the protected list when `protectedPaths` is declared.
- `src/cli/definitions/run.ts` — `phax run` loads config from `process.cwd()`.
- `src/cli/definitions/resume.ts` — `phax resume` loads config from `process.cwd()`, so a resume invoked inside a phase worktree reads that worktree's phax.json and phax.local.json.
- `src/app/reviewEntry.ts` — The review entry already loads config from the main checkout (`tree.mainRoot`), as `phax brief` does.
- `src/domain/security/protectedPaths.ts` — The protected list, the change kinds, native deny rules and enforcement levels.
- `src/app/protectedPathsCheck.ts` — The check judges the worktree against the phase base, never HEAD.
- `src/app/fixLoop.ts` — Each attempt runs the gate steps, then the protected-paths check whatever the steps did; a refused step pauses the phase with no fix attempt counted.
- `src/app/executePlan.ts` — Order today: gate (fix loop) then one phase commit; a commit-only resume checks protected paths against the phase base before committing.
- `src/app/commit.ts` — The phase commit's trailers, and the held-review commit, which carries no Phase-Id.
- `src/schemas/securityPosture.ts` — `security.json` records the protected globs and their enforcement, with no origin.
- `docs/security.md` — Protected paths as documented: the key, native rules, the check after every gate attempt, the checks after the commit, the residuals.
- `docs/gate-profiles.md` — The operator's page on gate profiles, the page this change extends; it says a run takes the steps phax.json holds when it runs.
- `docs/upgrading.md` — Where a release's required migration is written; `phax schema upgrade` only regenerates editor schemas today.
- `scripts/lint-baseline.ts` — `pnpm lint --prune` lowers or drops entries and adds none; the scripts that write and check the baselines are not protected today.
- `scripts/knip-baseline.ts` — `pnpm knip --prune` drops entries and adds none; with `scripts/knipBaseline.ts` it is what the `prune-knip` step runs from.

## 2. Problem

When a phase pays a tolerated debt, the baseline that tolerated it goes stale, and a gate that requires the baseline to be exact fails. Only the operator may change that file, so the run cannot finish without them. This happened twice: #278 (`lint-baseline.json` in `e2e-phax-home`) and #284 (two `knip-baseline.json` entries in `env-at-the-boundary`). Each time the operator lifted the protection on main for the run and pruned by hand in the phase worktree. That opened the boundary for the whole run, to fix one file.

Simply letting a prune command run would not be safe. Its scripts are not protected, so a phase could make the prune add entries, and the protection would accept them. Nothing in a run tells "the operator's command wrote this" apart from "the agent wrote this". Config from a phase worktree could drop whatever declares the command protected. And gate steps that write (`pnpm format`) blur what the gate judged with what it changed.

## 3. Product goal

A run can tighten a protected tolerance file by itself. The operator's phax.json names a step that runs before the gate. That step is the only thing in the run allowed to write those files. It runs from files that are protected because the step declares them. Everything it writes lands in a commit of its own, judged by the same gate as the phase's work. Writing the worktree before the gate becomes a declared moment, `beforeGate`, global or per profile. phax reads nothing the step produces except the worktree's files. It checks one thing: that no protected path outside the step's own `protectedWrites` changed. A run keeps the configuration it started with unless the operator explicitly reloads it.

> A protected file changes in a run only by the hand of a step the operator declared, running from files no phase can change, and every change it makes is its own commit judged by the gate.

## 4. Terminology

- **gate** — The `steps` of the run's gate profile, run on the phase worktree to judge it. By doctrine a gate only reads. phax enforces this only in a run whose order holds a protected writer. In any other run, a gate step that writes keeps working as today.
- **before-gate step** — An entry of the global `beforeGate` or of a profile's `beforeGate`: an `id` and a `command`, run in the phase worktree after an agent turn and before the gate. The `command` is one command, or a list of commands run in order within the one step.
- **protected writer** — A before-gate step that declares `protectedWrites` (the literal file paths it alone may change in a run) and `runsFrom` (the globs of the files its command runs from). It may also write any path that is not protected.
- **effective protected list** — The paths a run protects: the global `protectedPaths`, the run's profile's `protectedPaths`, every `runsFrom` and `protectedWrites` of the global and profile before-gate steps, and the loaded phax.json's path.
- **origin** — Where an entry of the effective protected list was declared: `global`, `profile`, `beforeGate:<id>`, or `config` for the loaded phax.json.
- **tightening** — A change to a tolerance file that can only make the gate stricter, such as dropping a baseline entry nothing needs any more. This is what this repository's first use does. phax does not tell a tightening from a loosening.
- **step commit** — A commit after the phase commit holding everything one protected writer changed, ordinary files included, on top of the tree the worktree held just before it ran, with a `Phax-Before-Gate: <id>` trailer.
- **main checkout** — The repository's primary working tree, where the operator works and phax is installed. It is never a phase worktree. `phax run` and `phax resume --reload-config` read a run's configuration from it.
- **configuration snapshot** — The resolved configuration `phax run` saves in the run's folder under the state root. Every `phax resume` reads it, and only `phax resume --reload-config` replaces it.
- **agent's changes / step's changes** — What differs in the phase worktree after an agent turn compared with the phase base; and what one before-gate step changed compared with the worktree as it was just before that step.

## 5. Functional requirements

### 5.1 A gate only reads, enforced only with a protected writer

WHILE a run's order (the global before-gate steps, then the profile's) holds no protected writer THE system SHALL run every gate step of the profile, including one that writes to the worktree, without refusing the profile or failing the attempt for that write.

### 5.2 A writing gate step fails beside a protected writer

IF a gate step changes the worktree in a run whose order holds a protected writer, global or the profile's, THEN the system SHALL fail the attempt, naming the gate step and the paths it changed, and saying to move it to `beforeGate`.

### 5.3 A gate profile is an object

The system shall read each gate profile, in phax.json, in a workspace entry and in a user overlay, as an object with exactly the required keys `protectedPaths`, `beforeGate` and `steps`, where `steps` holds what the profile's array held before.

### 5.4 The old shape is refused

IF a gate profile is an array of steps or lacks `protectedPaths`, `beforeGate` or `steps` THEN the system SHALL refuse the configuration with exit 2, naming the profile and `docs/upgrading.md`.

### 5.5 Before-gate steps, global and per profile

The system shall read a required top-level `beforeGate` in phax.json and each profile's `beforeGate` as lists of steps, each with a required `id` and `command`, and with `protectedWrites` and `runsFrom` either both present or both absent.

### 5.6 A step's command may be a list

The system shall accept a before-gate step's `command` as a string or a non-empty list of strings. A list's commands run in order in the phase worktree, within the one step and with that step's rights (its `protectedWrites`). The protected-path check runs once, after the last command.

### 5.7 A list stops at its first failing command

IF a command of a step's `command` list exits non-zero THEN the system SHALL run no later command of the list and fail the step there, as a failing before-gate step fails.

### 5.8 An empty list is refused

IF a before-gate step's `command` is an empty list THEN the system SHALL refuse the configuration with exit 2, naming the step.

### 5.9 Global steps first, then the profile's, then the gate

WHEN an attempt reaches its before-gate steps THE system SHALL run the global `beforeGate` steps in order, then the run's profile's in order, each to its end before the next starts, and only then the gate.

### 5.10 No step shadows another

IF a before-gate `id` is declared twice, within one list or in both the global list and a profile's, THEN the system SHALL refuse the configuration with exit 2, naming the id and both places.

### 5.11 One writer per file, never its own code

IF a `protectedWrites` entry is not a literal file path, is named by two steps, or is matched by a `runsFrom` glob or by the loaded phax.json's path THEN the system SHALL refuse the configuration with exit 2, naming the entry.

### 5.12 Protected writers run after every plain step

IF a before-gate step without `protectedWrites` comes after a protected writer in the run's order (the global steps, then the profile's) THEN the system SHALL refuse the configuration with exit 2, naming both steps.

### 5.13 Protection comes from phax.json alone

IF phax.local.json or ~/.phax/config.json carries a top-level `beforeGate`, a profile `protectedPaths` that is not empty, or a step with `protectedWrites` or `runsFrom` THEN the system SHALL refuse the configuration with exit 2, naming the overlay and the key.

### 5.14 The declaration protects

The system shall protect for a run the union of phax.json's global `protectedPaths`, its `protectedPaths` for the run's profile, every `runsFrom` and `protectedWrites` of phax.json's global steps and of its steps for that profile, and the loaded phax.json's path, whether or not an overlay replaced the profile.

### 5.15 Each protected path keeps its origin

The system shall record a phase's effective protected list in its `security.json`, each entry with its glob and its origin.

### 5.16 Validate shows the origins

The system shall print, in `phax validate`, the global protected paths and each profile's added protected paths, each with its origin.

### 5.17 A runsFrom glob must name a file

IF a `runsFrom` glob of a step the run would execute matches no tracked file at the run's base commit THEN `phax run` and `phax resume` SHALL refuse to start with exit 2, naming the entry, before any agent turn.

### 5.18 A run snapshots its config from the main checkout

WHEN `phax run` starts a run THE system SHALL read phax.json and phax.local.json from the repository's main checkout, whatever directory it is invoked from, and save the resolved configuration as a snapshot in the run's folder under the state root.

### 5.19 A resume reads the run's snapshot

WHEN `phax resume` resumes a run without `--reload-config` THE system SHALL read the run's configuration snapshot, never a phax.json, whatever directory it is invoked from.

### 5.20 An explicit reload replaces the snapshot

WHEN `phax resume --reload-config` runs THE system SHALL read phax.json and phax.local.json from the main checkout again, replace the run's snapshot with the result, record in the run's records when the reload happened and whether the configuration changed, and take the effective protected list and the before-gate steps from the new snapshot.

### 5.21 The agent's changes are checked first

WHEN an agent turn of a phase ends THE system SHALL check the agent's changes against the phase base, as strictly as today, before any before-gate step runs, and on a protected change SHALL fail the attempt as today without running a before-gate or gate step.

### 5.22 A plain step writes no protected path

WHEN a before-gate step without `protectedWrites` ends having changed a protected path THE system SHALL fail the attempt as a protected-paths failure that names the step.

### 5.23 A failing step fails the attempt

IF a before-gate step exits non-zero THEN the system SHALL fail the attempt into the fix loop, naming the step and its log, and run no later before-gate or gate step in that attempt.

### 5.24 A writer writes no other protected path

IF a protected writer changes a protected path outside its own `protectedWrites` THEN the system SHALL refuse the step.

### 5.25 A writer may write any unprotected path

The system shall let a protected writer change any path that is not protected, as well as its own `protectedWrites`, without failing the attempt or refusing the step.

### 5.26 A refused step goes to the operator

WHEN a before-gate step is refused THE system SHALL put the worktree back as it was before that step, record the gate as rejected and pause the phase with no fix prompt and no fix attempt counted, so that `phax resume <run> --yes` re-enters at the agent check, the before-gate steps and the gate.

### 5.27 A failed attempt's tightening is not kept

WHEN an attempt in which a protected writer ran fails THE system SHALL put the worktree back to the tree it held just before the first protected writer ran, before the next agent turn or pause.

### 5.28 The writer's changes are a commit of their own

WHEN the gate passes THE system SHALL commit as the phase commit the tree the worktree held just before the first protected writer ran (the whole worktree when none ran), then one step commit per protected writer that changed anything, in the order they ran. Each step commit holds everything that writer changed on top of the tree it ran on, including ordinary files and files the agent also changed.

### 5.29 The step commit names its step

The system shall end each step commit's message with the trailer `Phax-Before-Gate: <id>` naming the step.

### 5.30 Every step run is recorded

The system shall record, per attempt, each before-gate step's id, command, exit code, time and changed paths, and for a protected writer the tree it ran on and the blob id of each path it changed.

### 5.31 A commit-only resume admits only the recorded writes

WHEN a commit-only resume checks the worktree THE system SHALL admit a change made by a protected writer only where the path's content is what the passing attempt recorded for that writer, and pause as a failed commit otherwise.

### 5.32 A commit-only resume makes only the missing commits

WHEN a commit-only resume commits a phase THE system SHALL make only those of the phase commit and its step commits that do not exist yet, in their order.

### 5.33 Later checks judge against the last commit

WHEN the handoff check or a held phase's re-entry check runs after a phase's commits THE system SHALL judge against the phase's last commit, its step commits included.

### 5.34 Reset discards the step commits

WHEN `phax reset-phase` resets a phase THE system SHALL discard its step commits with its phase commit and name them in its preview.

### 5.35 What the agent may run

WHERE the security mode is secure THE system SHALL allow the agent to run the before-gate steps without `protectedWrites` as it allows gate steps, and SHALL never allow it a protected writer's command.

### 5.36 No native rule is loosened

The system shall give the agent's provider native deny rules for the whole effective protected list, `protectedWrites` and `runsFrom` included, and lift none for a protected writer, which phax runs itself outside any agent session.

### 5.37 This repository's first use

This repository's phax.json shall run `pnpm format` as the global before-gate step `format` and keep `pnpm format:check` in the `standard` profile's steps. It shall declare two protected writers in `standard`: `prune-lint` (`tsx scripts/lint-baseline.ts --prune`, writing `lint-baseline.json`, running from `scripts/lint-baseline.ts` and `scripts/lintBaseline.ts`) and `prune-knip` (`tsx scripts/knip-baseline.ts --prune`, writing `knip-baseline.json`, running from `scripts/knip-baseline.ts` and `scripts/knipBaseline.ts`). Neither baseline stays in the global `protectedPaths`.

### 5.38 The prune steps only prune, formatted

This repository's `tsx scripts/lint-baseline.ts --prune` and `tsx scripts/knip-baseline.ts --prune` shall only drop or lower baseline entries, add none, and write files that `pnpm format` leaves unchanged.

## 6. Surface

### config: phax.json beforeGate and gate profile object — normative

Summary: Operators declare commands that run before the gate, globally or per profile, and give one of them the sole right to write a protected tolerance file.

before:

    "protectedPaths": [".ruleset.json", "debt-baseline.json"],
    "gateProfiles": {
      "standard": [
        { "command": "npm run fmt", "surface": "local", "firing": "every-phase" },
        { "command": "npm run lint", "surface": "local", "firing": "every-phase" }
      ]
    }

after:

    "protectedPaths": [".ruleset.json"],
    "beforeGate": [{ "id": "fmt", "command": "npm run fmt" }],
    "gateProfiles": {
      "standard": {
        "protectedPaths": [],
        "beforeGate": [
          {
            "id": "prune-debt",
            "command": "node tools/prune-debt.mjs",
            "protectedWrites": ["debt-baseline.json"],
            "runsFrom": ["tools/prune-debt.mjs", "tools/debt/**"]
          },
          {
            "id": "prune-other",
            "command": ["other-tool prune", "oxfmt other-baseline.json"],
            "protectedWrites": ["other-baseline.json"],
            "runsFrom": ["tools/other-tool.config.json"]
          }
        ],
        "steps": [
          { "command": "npm run fmt:check", "surface": "local", "firing": "every-phase" },
          { "command": "npm run lint", "surface": "local", "firing": "every-phase" }
        ]
      }
    }

### config: refusals of the new keys — indicative

Summary: An operator whose phax.json breaks a before-gate rule gets exit 2 with the entry at fault named, and a gate step that writes beside a protected writer fails the attempt, naming that step.

    Invalid phax.json at "/work/shop/phax.json":
      gateProfiles.standard is a list of steps; a profile is now { "protectedPaths", "beforeGate", "steps" } (see docs/upgrading.md)
      beforeGate id "fmt" is declared twice: beforeGate[0] and gateProfiles.standard.beforeGate[1]
      gateProfiles.standard.beforeGate[0].protectedWrites[0]: "baselines/*.json" is a glob; name each file
      gateProfiles.standard.beforeGate[0].protectedWrites: declared without runsFrom
      gateProfiles.standard.beforeGate[1] "fmt-again" runs after the protected writer "prune-debt"; move it before every protected writer
      gateProfiles.standard.beforeGate[1] "prune-other": command is an empty list; give at least one command
    phax.local.json: gateProfiles.standard.beforeGate[0].protectedWrites is accepted only in phax.json
    $? = 2

    phax run --plan docs/plans/2612031200-totals-plan.md
    gateProfiles.standard.beforeGate[0].runsFrom[1]: "tools/debt/**" matches no file at the run's base
    $? = 2

    ✗ p2 attempt 1: gate step "npm run gen:check" changed src/generated.ts
      a gate only reads in a profile with a protected writer; move this step to beforeGate

### api: protected writer invocation — indicative

Summary: A protected writer runs exactly as phax.json writes it, in the phase worktree, and phax reads back only its exit code and the worktree's files.

    cwd:      <phase worktree>
    stdin:    not connected
    command:  run as phax.json writes it; no argument or variable added
              a list: each command in order, with the step's rights; stops at the first non-zero
    exit 0:   ran (every command of a list); phax checks once that no protected path outside its protectedWrites changed
    exit ≠ 0: failed (the attempt fails into the fix loop)
    read back: nothing but the worktree's files

### cli: phax resume --reload-config — normative

Summary: Operators resume a run on the configuration it started with, and take an edit of phax.json mid-run only by asking for it with `--reload-config`.

before:

    phax resume totals --yes
      (reads phax.json from the directory it is invoked from)

after:

    phax resume totals --yes
      configuration: the run's snapshot of 2026-12-03T12:00:41Z

    phax resume totals --yes --reload-config
      configuration reloaded from /work/shop/phax.json and /work/shop/phax.local.json (changed)
      the reload is recorded in the run's records; protected paths and before-gate steps now come from it

### file: step commit — indicative

Summary: A reviewer sees everything a protected writer changed as its own commit after the phase's, naming the step that wrote it.

before:

    a1b2c3d feat(totals): print order totals
      Run-Id: 2612031200-totals
      Phase-Id: p2
      Gate-Log: phases/p2/checks-attempt-02.log

after:

    a1b2c3d feat(totals): print order totals
      Run-Id: 2612031200-totals
      Phase-Id: p2
      Gate-Log: phases/p2/checks-attempt-02.log
    e4f5a6b chore(phax): prune-debt after p2
      Files written by the before-gate step prune-debt: debt-baseline.json, src/totals.ts
      ---
      Run-Id: 2612031200-totals
      Short-Name: totals
      Phase-Title: Print order totals
      Phax-Before-Gate: prune-debt
      Gate-Log: phases/p2/checks-attempt-02.log

### file: security.json protectedPaths — indicative

Summary: Anyone reading a phase's security record sees each protected path with where it was declared.

before:

    "protectedPaths": {
      "globs": [".ruleset.json", "debt-baseline.json", "phax.json"],
      "enforcement": "enforced"
    }

after:

    "protectedPaths": {
      "globs": [
        { "glob": ".ruleset.json", "origin": "global" },
        { "glob": "tools/prune-debt.mjs", "origin": "beforeGate:prune-debt" },
        { "glob": "tools/debt/**", "origin": "beforeGate:prune-debt" },
        { "glob": "debt-baseline.json", "origin": "beforeGate:prune-debt" },
        { "glob": "phax.json", "origin": "config" }
      ],
      "enforcement": "partial"
    }

### file: gate attribution before-gate steps — indicative

Summary: Anyone reading a phase's gate records sees, per attempt, each before-gate step's outcome and the paths it changed.

    "beforeGate": [
      { "id": "fmt", "command": "npm run fmt", "exitCode": 0, "changed": ["src/totals.ts"], "time": { "kind": "measured", "startedAt": "2026-12-03T12:04:10Z", "durationMs": 812 } },
      { "id": "prune-debt", "command": "node tools/prune-debt.mjs", "exitCode": 0,
        "treeBefore": "4c1d0e2",
        "changed": ["debt-baseline.json", "src/totals.ts"],
        "written": [{ "path": "debt-baseline.json", "blob": "9f2c41e" }, { "path": "src/totals.ts", "blob": "07ab3d1" }],
        "outcome": "accepted",
        "time": { "kind": "measured", "startedAt": "2026-12-03T12:04:11Z", "durationMs": 2301 } }
    ]

### cli: phax validate — indicative

Summary: Running `phax validate` shows each protected path with its origin, and what each profile adds to the global list.

before:

      protected paths: .ruleset.json, debt-baseline.json, phax.json

after:

      protected paths: .ruleset.json (global), phax.json (config)
      protected paths, profile standard: tools/prune-debt.mjs, tools/debt/**, debt-baseline.json (beforeGate:prune-debt)

### cli: phax run, a refused before-gate step — indicative

Summary: An operator whose before-gate step broke its contract sees the phase paused with the step and the reason named, and how to go on.

    ✗ p2: before-gate step "prune-debt" refused: it changed .ruleset.json, a protected path outside its protectedWrites
      the worktree is back as it was before the step; no fix attempt was counted
      phax resume totals --yes runs the agent check, the before-gate steps and the gate again

### file: this repository's phax.json — normative

Summary: Contributors see formatting run before the gate and the baselines pruned by protected steps instead of by hand.

before:

    "protectedPaths": [".oxlintrc.json", ".oxfmtrc.json", "knip.json", "knip-baseline.json", "lint-baseline.json", "…"],
    "gateProfiles": {
      "standard": [
        { "command": "pnpm format", "surface": "local", "firing": "every-phase" },
        { "command": "pnpm format:check", "surface": "local", "firing": "every-phase" },
        "…"
      ]
    }

after:

    "protectedPaths": [".oxlintrc.json", ".oxfmtrc.json", "knip.json", "…"],
    "beforeGate": [{ "id": "format", "command": "pnpm format" }],
    "gateProfiles": {
      "standard": {
        "protectedPaths": [],
        "beforeGate": [
          {
            "id": "prune-lint",
            "command": "tsx scripts/lint-baseline.ts --prune",
            "protectedWrites": ["lint-baseline.json"],
            "runsFrom": ["scripts/lint-baseline.ts", "scripts/lintBaseline.ts"]
          },
          {
            "id": "prune-knip",
            "command": "tsx scripts/knip-baseline.ts --prune",
            "protectedWrites": ["knip-baseline.json"],
            "runsFrom": ["scripts/knip-baseline.ts", "scripts/knipBaseline.ts"]
          }
        ],
        "steps": [{ "command": "pnpm format:check", "surface": "local", "firing": "every-phase" }, "…"]
      }
    }

## 7. Non-goals

- Enforcing a read-only gate in a run whose order holds no protected writer, for example by checking that the worktree did not change across the gate. That is a follow-up with its own migration. Here a gate step that writes keeps working as today. Only a run with a protected writer fails the attempt when a gate step writes.
- Loosening: a plan's declaration addressed to a step, handed to its command, and what the step does with it. All of that is `gate-tolerances-loosening`.
- phax reading anything a before-gate step produces other than the worktree's files. There is no report and no output phax parses, in this spec or the loosening one. The loosening's input will be a placeholder in the command line, as gate steps already use `<files>`, which phax will not read.
- Any plan entry for the tightening. It runs in every phase whose profile holds the step, with no declaration.
- phax reading a tolerance file's format, knowing what a baseline, a debt or a ratchet is, or telling a tightening from a loosening.
- Protecting what a command reaches outside its `runsFrom`: `node_modules`, the lockfile, `package.json`, the interpreter. A phase can change these. This is a stated limit, not a protection.
- `firing`, `surface`, `output` or `input` on before-gate steps, and any change to `commands.setup` or `commands.cleanup`.
- A before-gate step or protected writer declared in a user overlay, or a global `beforeGate` in a workspace entry.
- Changes to `protected-path-exceptions` or to what the operator may correct at a stop.

## 8. Acceptance criteria

### A writing gate step still runs without a protected writer

Given a profile with no protected writer, global or its own, whose `steps` hold a command that rewrites a non-protected file, when a phase runs and its gate passes, then the attempt is not failed for the write, and the rewritten file is in the phase commit. (refs §5.1)

### A writing gate step fails beside a protected writer

Given the gate step `npm run gen:check`, which rewrites `src/generated.ts`, in a profile whose `beforeGate` holds the protected writer `prune-debt`, and the same step in a profile with no protected writer, when an attempt runs in each, then with `prune-debt`, the attempt fails, naming `npm run gen:check` and `src/generated.ts` and saying to move the step to `beforeGate`; without a protected writer, the attempt passes as today. (refs §5.2, §5.1)

### An object profile gates a run

Given a phax.json whose `standard` profile is `{ "protectedPaths": [], "beforeGate": [], "steps": [...] }` and a top-level `"beforeGate": []`, when `phax run` runs a plan declaring `standard`, then every phase is gated by the `steps` as the array gated it before. (refs §5.3, §5.5)

### An array profile is refused

Given a phax.json whose `standard` profile is still an array of steps, when `phax validate` or `phax run` loads it, then it exits 2, naming `gateProfiles.standard` and `docs/upgrading.md`. (refs §5.4)

### A profile without its keys is refused

Given a profile object without `beforeGate`, and separately a step with `protectedWrites` but no `runsFrom`, when phax.json is loaded, then each is refused with exit 2, naming the missing key. (refs §5.4, §5.5)

### A command list runs in order with the step's rights

Given the protected writer `prune-other` whose `command` is `["other-tool prune", "oxfmt other-baseline.json"]`, both of which change `other-baseline.json` and append their name to a log outside the worktree, when an attempt runs and the gate passes, then the log reads `other-tool prune` then `oxfmt other-baseline.json`, the attempt is not failed for either command's write to `other-baseline.json`, the protected-path check runs once after the second command, and the step commit of `prune-other` holds `other-baseline.json` as the second command left it. (refs §5.6)

### A command list stops at its first failing command

Given a step whose `command` list's first command exits 1, when the attempt runs, then the second command does not run, no later before-gate or gate step runs, and the attempt fails into the fix loop naming the step and its log. (refs §5.7, §5.23)

### An empty command list is refused

Given a before-gate step `prune-other` whose `command` is `[]`, when phax.json is loaded, then it exits 2, naming the step `prune-other`. (refs §5.8)

### Global steps run before the profile's, before the gate

Given a global step `fmt` and a profile step `prune-debt`, each appending its id to a log file outside the worktree, when an attempt runs, then the log reads `fmt` then `prune-debt`, and the first gate step starts after both ended. (refs §5.9)

### A doubled id is refused

Given `fmt` declared in the global `beforeGate` and again in `gateProfiles.standard.beforeGate`, when phax.json is loaded, then it exits 2, naming `fmt`, `beforeGate[0]` and `gateProfiles.standard.beforeGate[0]`. (refs §5.10)

### Writer paths are literal, single-owned and apart from the code

Given in turn: a `protectedWrites` entry `baselines/*.json`; `debt-baseline.json` in two steps' `protectedWrites`; a `protectedWrites` path matched by a `runsFrom` glob; `phax.json` in `protectedWrites`, when phax.json is loaded, then each is refused with exit 2, naming the entry. (refs §5.11)

### A plain step after a writer is refused

Given a profile whose `beforeGate` lists the protected writer `prune-debt` and then the plain step `fmt-again`, when phax.json is loaded, then it exits 2, naming `fmt-again` and `prune-debt`. (refs §5.12)

### An overlay cannot declare protection

Given a phax.local.json whose `standard` profile has a step with `protectedWrites`, and separately one with a non-empty profile `protectedPaths` or a top-level `beforeGate`, when the config is loaded, then each exits 2, naming `phax.local.json` and the key. (refs §5.13)

### A runsFrom file is protected without being listed

Given `tools/prune-debt.mjs` is named only in a step's `runsFrom`, and a phax.local.json replaces `standard` with a profile without that step, when a phase's agent edits `tools/prune-debt.mjs`, then the attempt fails as a protected-paths failure naming the path with origin `beforeGate:prune-debt`. (refs §5.14, §5.21)

### Origins are recorded and shown

Given the config of the phax.json surface example, when a phase runs and `phax validate` runs, then the phase's `security.json` lists each glob with its origin (`global`, `beforeGate:prune-debt`, `config`), and `phax validate` prints the global list and the `standard` profile's additions with their origins. (refs §5.15, §5.16)

### A runsFrom glob that names nothing stops the run

Given a `runsFrom` entry `tools/debt/**` and no tracked file under `tools/debt/` at the base, when `phax run` starts, then it exits 2 naming `runsFrom[1]`, before any agent turn. (refs §5.17)

### A run snapshots the main checkout's config

Given a repository whose main checkout's phax.json differs from the phax.json in another of its worktrees, when `phax run` is invoked from inside that other worktree, then the run's folder holds a snapshot of the main checkout's resolved configuration, and the run is gated by it. (refs §5.18)

### A resume keeps the run's snapshot

Given a paused run, the main checkout's phax.json edited since the run started to drop a `runsFrom` entry, and a phase worktree whose phax.json drops another, when `phax resume <run> --yes` is invoked from inside that worktree, then the run uses its snapshot, and both dropped paths are still protected. (refs §5.19)

### A reload takes the edit and records it

Given a paused run, and the main checkout's phax.json edited since the run started to add a global protected path, when `phax resume <run> --yes --reload-config` runs, then the run's snapshot holds the edit, the resumed phases' `security.json` lists the new path, and the run's records hold the reload with its time and that the configuration changed. (refs §5.20)

### An agent's protected change stops the attempt before any step

Given an agent turn that edits `debt-baseline.json`, when the attempt runs, then it fails as a protected-paths failure, no before-gate step and no gate step runs, and the fix prompt names the path as today. (refs §5.21)

### A plain step that writes a protected file fails the attempt

Given the global step `fmt` rewrites `.ruleset.json`, when the attempt runs, then it fails as a protected-paths failure naming the step `fmt` and the path. (refs §5.22)

### A failing step fails the attempt

Given the step `fmt` exits 1, when the attempt runs, then no later before-gate step and no gate step runs, and the fix prompt names `fmt` and its log. (refs §5.23)

### A writer that writes another protected path is refused

Given `prune-debt` also changes `.ruleset.json`, a protected path outside its `protectedWrites`, when the step ends, then the step is refused, the worktree is as it was before the step, the phase pauses with no fix attempt counted, and the output names `prune-debt` and `.ruleset.json`. (refs §5.24, §5.26)

### Resume re-runs the gate

Given a phase paused on a refused step, when `phax resume <run> --yes` runs, then the agent check, the before-gate steps and the gate run again, with a fresh fix budget. (refs §5.26)

### A failed attempt's tightening is discarded

Given attempt 1, in which `prune-debt` drops an entry from `debt-baseline.json` and rewrites `src/totals.ts`, and a gate step that then fails, when the agent's fix turn starts, then `debt-baseline.json` holds its phase-base content, `src/totals.ts` is as it was just before `prune-debt` ran, and attempt 2 runs the agent check, `fmt`, `prune-debt`, then the gate. (refs §5.27, §5.9, §5.21)

### Everything the writer changed is its own commit

Given the agent changes `src/totals.ts`, `fmt` reformats it, and `prune-debt` drops an entry from `debt-baseline.json` and also rewrites `src/totals.ts`, when the gate passes, then the phase commit holds `src/totals.ts` as it was just before `prune-debt` ran and not `debt-baseline.json`. The next commit holds only `prune-debt`'s changes to `debt-baseline.json` and `src/totals.ts`, and ends with `Phax-Before-Gate: prune-debt`. (refs §5.28, §5.29, §5.25)

### No write, no step commit

Given `prune-debt` changes nothing, when the gate passes, then the phase has its phase commit only. (refs §5.28)

### Steps are recorded per attempt

Given a phase whose gate passes on attempt 2, when its records are read, then each attempt lists `fmt` and `prune-debt` with exit code, time and changed paths, and `prune-debt` with the tree it ran on and the blob id of each path it changed. (refs §5.30)

### A commit-only resume admits only the recorded write

Given a phase paused as a failed commit after its gate passed with `prune-debt`'s write, when `debt-baseline.json` is edited by hand and `phax resume <run> --yes` runs, then it is restored and resume runs again, then the first resume pauses as a failed commit naming the path, and the second makes the phase commit and the step commit. (refs §5.31, §5.32)

### No commit is made twice

Given a phase whose phase commit exists and whose step commit failed, when a commit-only resume runs, then only the step commit is made. (refs §5.32)

### The handoff check sees the step commit as committed

Given a phase with a step commit, when the handoff check runs, then `debt-baseline.json` is not reported as a protected change. (refs §5.33)

### Reset discards the step commit

Given a held phase with a phase commit and a step commit, when `phax reset-phase` previews and then runs with `--yes`, then the preview names both commits and neither remains on the run's branch. (refs §5.34)

### The agent may run the formatter, never the writer

Given secure mode with the phax.json surface example, when the agent's session starts, then `npm run fmt` is allowed to the agent and `node tools/prune-debt.mjs` is not. (refs §5.35)

### Native rules cover the writer's paths

Given secure mode on Claude Code, when a phase starts, then the session's deny rules include `debt-baseline.json` and `tools/prune-debt.mjs`, and the step runs outside the session. (refs §5.36)

### This repository runs the shape

Given this repository's phax.json after the change, when `phax validate` runs, then `format` is the global before-gate step and `pnpm format:check` is in `standard`'s steps. `prune-lint` runs `tsx scripts/lint-baseline.ts --prune` and writes `lint-baseline.json`; `prune-knip` runs `tsx scripts/knip-baseline.ts --prune` and writes `knip-baseline.json`. Neither baseline is in the global `protectedPaths`. (refs §5.37)

### The prune steps prune only, formatted

Given a lint baseline holding one entry no diagnostic matches and one count above the code's, a knip baseline holding one entry no finding matches, and a new diagnostic absent from the lint baseline, when `tsx scripts/lint-baseline.ts --prune` and `tsx scripts/knip-baseline.ts --prune` run, then the stale entries are gone and the count is lowered, no entry is added, and `pnpm format` leaves both baselines unchanged. (refs §5.38)

## 9. Open questions

None.

## 9b. Arbitrated questions

### q-config-source — What does "a run reads its configuration from the base" read: the main checkout's phax.json as it is on disk, or the file committed at the run's base commit? (§5 requirement config-main-checkout is written to the recommendation.)

- main-checkout — The main checkout's phax.json and phax.local.json on disk, wherever the command is invoked from — abandons: a config pinned to a commit: an uncommitted edit in the main checkout applies to the run
- base-commit — phax.json as committed at the run's base commit — abandons: fixing a run's config at a resume: the base commit never changes, so a fix made after the start is never read

Recommendation: main-checkout — The threat is a phase worktree, and the main checkout is the operator's own tree. Reading it closes the gap and keeps the documented rule that a run uses the steps phax.json holds when it runs. An uncommitted edit there is the operator's act.

Decision: other — by operator (Rémy Loubradou), 2026-12-03
Why: Decided by the operator on 2026-12-03, as the amendment of the same day writes it: `phax run` reads phax.json and phax.local.json from the main checkout and saves the resolved configuration as a snapshot in the run's folder under the state root; every `phax resume` reads that snapshot and never a phax.json, wherever it is invoked from. `phax resume --reload-config` reads the main checkout again, replaces the snapshot and records the reload. A problem met mid-run is fixed with that flag, explicitly. Advocate: Reading the main checkout at every resume lets a fix to phax.json take effect with no extra flag and no snapshot to keep. Principles: E0, S2. Reversibility: costly. Revised: requirements, surface, acceptanceCriteria, terminology, productGoal, planningNote.

### q-report-path — How does a protected writer receive the path of its report?

- env — An environment variable, `PHAX_BEFORE_GATE_REPORT` — abandons: a contract visible in the command line: a reader of phax.json does not see where the report goes
- argument — An argument phax appends to the command — abandons: commands that take arguments of their own: phax would rewrite the operator's command line, and the loosening's request would append a second one

Recommendation: env — The loosening adds a request path. A second variable reaches a command written for this spec without changing its command line, and a command that ignores it keeps working.

Decision: other — by operator (Rémy Loubradou), 2026-12-03
Why: Decided by the operator on 2026-12-03: no report, in this spec or the loosening one. phax only knows files: it tells a step which protected paths it may write and checks that no other protected path changed. Whether a command tightens or loosens is the command's matter. A report would force a wrapper around every existing tool and prove nothing a command could not misreport. The loosening's input will be a placeholder in the command line, like `<files>`. Also correct the leftovers of the report: §1's line on docs/briefs/gate-tolerances.md ("the report shipped now") and on the loosening brief ("keep the report ... compatible") now say the shape by profile and that the loosening hands its input through a placeholder. Advocate: An environment variable gives phax a record of what a step accepted or refused without touching the operator's command line, which the loosening could build on. Principles: S5, S4. Reversibility: costly. Revised: ground, requirements, surface, acceptanceCriteria, terminology, productGoal, nonGoals, planningNote.

### q-failed-tightening — Is a tightening made in an attempt whose gate then failed kept into the next attempt? (§5 requirement failed-tightening-discarded is written to the recommendation.)

- discard — Put the `protectedWrites` paths back to the phase base after a failed attempt, so each attempt tightens from the base — abandons: the agent seeing the tightened baseline during its fix turn
- keep — Keep the tightening and judge the agent's next changes against the base plus the step's last writes — abandons: the simple rule that the agent's changes are judged against the phase base alone, as today

Recommendation: discard — The step reruns on every attempt anyway. Discarding keeps the agent's check exactly as strict as today, and keeps a formatter on a later attempt from ever meeting a tightened file.

Decision: discard — by operator (Rémy Loubradou), 2026-12-03
Why: Decided by the operator on 2026-12-03: the step reruns on every attempt, and the agent's changes stay judged against the phase base alone. Advocate: Keeping the tightening lets the agent fix against the same files the gate just judged. Principles: S1, C1. Reversibility: cheap. Revised: none.

### q-green-history — The phase commit, taken alone, holds the paid debt without the pruned baseline, so its tree is red. Must every commit be green?

- accept-red — Accept it: the gate judges the pair, and the step commit is the tree it passed — abandons: a green tree at every commit: a bisect that stops on a phase commit can see a stale-baseline failure
- step-first — Commit the step's writes before the phase's — abandons: a green tree too: the pruned baseline without the paid code fails the same check the other way round
- one-commit — Fold the step's writes into the phase commit — abandons: the step's writes as a reviewable commit of their own, which the operator decided

Recommendation: accept-red — No order of two commits is green at both. Folding loses the separation the operator asked for. A pull request is merged whole, so a red intermediate commit only costs a bisect step.

Decision: accept-red — by operator (Rémy Loubradou), 2026-12-03
Why: Decided by the operator on 2026-12-03: no order of two commits is green at both, and the separate step commit is wanted. The red phase commit is recognisable by the step commit's `Phax-Before-Gate` trailer that follows it. Advocate: One commit keeps every tree on the branch green, so a bisect never stops on a stale baseline. Principles: S1. Reversibility: cheap. Revised: none.

### q-direction-check — Beyond protecting `runsFrom`, does phax also check that a tightening only tightens, for example that a written file only loses entries?

- trust-protection — No: the guarantee is that no phase can change the command — abandons: a check of the outcome: a command that is wrong as the operator committed it can loosen unseen
- report-counts — Require counts before and after in the report and refuse any increase — abandons: the rule that phax does not read the file's format: the counts come from the same command they would check, so they prove nothing a wrong command could not also misreport

Recommendation: trust-protection — A report written by the command cannot check the command. The protected `runsFrom` is what keeps the command the operator's, and its tests are where its direction is proved.

Decision: trust-protection — by operator (Rémy Loubradou), 2026-12-03
Why: Decided by the operator on 2026-12-03, with q-report-path: phax never reads what a step writes, only which files changed. Advocate: Counts would catch an honest bug in a prune command before it loosens a baseline unseen. Principles: S1, S5. Reversibility: cheap. Revised: none.

### q-schema-upgrade — Does `phax schema upgrade` rewrite the gate profiles of phax.json from arrays to objects?

- docs-only — No: docs/upgrading.md gives the new shape, and the refusal names the profile and the page — abandons: a one-command migration: every project edits each profile by hand
- rewrite — Yes: it wraps each array as `{ "protectedPaths": [], "beforeGate": [], "steps": [...] }` in phax.json and the overlays — abandons: `phax schema upgrade` as a command that only writes phax's own schema files: it would start editing the operator's config, overlays included

Recommendation: docs-only — The wrap is three keys per profile. The real migration, which writing steps to move and which paths to declare, is a judgment no rewrite can make.

Decision: docs-only — by operator (Rémy Loubradou), 2026-12-03
Why: Decided by the operator on 2026-12-03: docs/upgrading.md gives the new shape and the refusal names the profile and the page; phax has no migration machinery. Advocate: A rewrite would upgrade every project in one command with no hand edits to get wrong. Principles: S1, C1. Reversibility: cheap. Revised: none.

### q-writer-exit — When a protected writer exits non-zero, does the attempt go to the agent's fix loop or pause for the operator? (§5 requirement step-exit is written to the recommendation.)

- fix-loop — Fail the attempt into the fix loop, naming the step and its log — abandons: pausing on a broken tightening command: the agent spends fix attempts on a failure it may not be able to fix
- pause — Pause the phase for the operator, as a refusal — abandons: the agent fixing what made the command fail, such as code the linter cannot parse: every such case stops the run

Recommendation: fix-loop — A tightening command fails mostly on the code it reads, which is the agent's to fix. A broken contract (writing elsewhere, a bad report, an acceptance) still pauses.

Decision: fix-loop — by operator (Rémy Loubradou), 2026-12-03
Why: Decided by the operator on 2026-12-03: a before-gate step behaves as a gate step does. Today a gate stops at its first failing step and the fix turn gets that one; a failing before-gate step ends the attempt the same way and goes to the fix loop. A refused step (a protected path outside its `protectedWrites`) still pauses for the operator. Remove "a bad report, an acceptance" from the recommendation's wording: there is no report. Whether a gate runs every step and sends back every red is docs/briefs/gate-every-red.md, out of this spec; before-gate steps will follow the gate's rule when it changes. Advocate: A protected writer's command is the operator's, so its failure should reach the operator before the agent spends fix attempts on it. Principles: S1, C1. Reversibility: cheap. Revised: none.

### q-plain-after-writer — The phase commit holds the tree as it stood just before the first protected writer ran, and a plain step's writes belong in the phase commit. Where do the writes of a before-gate step without `protectedWrites` go when it runs after a protected writer? (§5 requirement writer-last is written to the recommendation.)

- refuse-order — Refuse a configuration in which a plain step comes after a protected writer, global steps then the profile's — abandons: a profile-level plain step after a global protected writer: such a project has to move the writer into each profile, or the plain step into the global list
- fold-into-step-commit — Allow it, and put the plain step's writes into the preceding writer's step commit — abandons: a step commit that holds only what its own step wrote: a plain step's writes would land under another step's trailer

Recommendation: refuse-order — Refusing keeps both rules exact: a plain step's writes are always in the phase commit, and a step commit holds only its writer's changes. Moving a step to fix the order is a one-line edit in phax.json.

Decision: refuse-order — by operator (Rémy Loubradou), 2026-12-03
Why: Decided by the operator on 2026-12-03: plain steps run before protected writers, and a configuration in another order is refused. A protected writer owns the format of what it writes: a formatter after it would have to write a protected path it does not declare, and `pnpm format` runs through package.json, which a phase can change. So `command` may be a list of commands run in order within the one step, with that step's rights (for example a tool then `oxfmt <its file>`), so an existing tool needs no wrapper; a list is refused when empty. This repository's prune scripts already write their baselines byte for byte as committed (checked 2026-12-03: `pnpm lint --prune` and `pnpm knip --prune` on main leave no diff). Advocate: Folding lets a formatter run after a writer, so a writer need not own the format of what it writes. Principles: S1, S3. Reversibility: cheap. Revised: none.

### q-gate-write-after-writer — In a profile with a protected writer, where does the change of a gate step that writes to the worktree go, since it is made after the tree the phase commit holds?

- fail-attempt — Fail the attempt, naming the gate step, when a gate step changes the worktree after a protected writer ran — abandons: running a writing gate step in a profile with a protected writer: the non-goal of not enforcing a read-only gate gives way for those profiles
- own-commit — Commit the gate's writes as one more commit after the step commits — abandons: a gate that judged the tree it commits: those writes were never judged by the gate that made them
- fold-into-last — Put the gate's writes into the last step commit — abandons: a step commit that holds only what its own step wrote

Recommendation: fail-attempt — A gate that writes in a profile whose writes are attributed commit by commit has no right place to land. Failing names the step to move into `beforeGate`, which this repository already does for `pnpm format`. A profile without a protected writer keeps today's behaviour.

Decision: fail-attempt — by operator (Rémy Loubradou), 2026-12-03
Why: Decided by the operator on 2026-12-03: a gate only reads, and in a profile with a protected writer that is enforced now. The failure names the gate step and says to move it to `beforeGate`. A profile without a protected writer keeps today's behaviour. Advocate: A commit of the gate's own writes keeps existing writing gate steps working in every profile. Principles: S1, S3. Reversibility: cheap. Revised: none.

## 10. Implementation-planning note

Settled:

- The shape is the operator's (2026-12-03). A gate profile is an object `{ protectedPaths, beforeGate, steps }`. A top-level `beforeGate` exists. The global steps run first. A doubled id is refused. A protected writer declares `protectedWrites` and `runsFrom`. The declaration protects. Origins are recorded. Each step commit carries `Phax-Before-Gate: <id>`.
- The tightening needs no plan entry: a protected writer runs on every attempt of every phase whose profile holds it, once per attempt.
- No before-gate report. phax reads nothing a step produces except the worktree's files. It checks only that no protected path outside the step's `protectedWrites` changed. A protected writer may write any unprotected path, and everything it writes is its own step commit on top of the tree taken just before it ran. The loosening will hand the plan's declaration through a command-line placeholder.
- A run's configuration is a snapshot. `phax run` reads the main checkout's phax.json and phax.local.json, whatever directory it is invoked from, and saves the resolved configuration in the run's folder under the state root. Every `phax resume` reads the snapshot. `phax resume --reload-config` replaces it and records the reload. Today both commands read from the invocation directory; this change fixes that.
- A before-gate step's `command` is a string or a non-empty list of strings, run in order within the one step with its rights. The protected-path check runs once, after the last command. A protected writer owns the format of what it writes, and the list is how an existing tool is followed by its formatter without a wrapper.
- A gate only reads. phax enforces it only in a run whose order holds a protected writer, where a gate step that changes the worktree fails the attempt and is named with the paths it changed.

Left open:

- The subject line of a step commit and its trailers other than `Phax-Before-Gate`.
- The snapshot's file name and shape in the run folder, the shape of the reload record, and the exact shape of the before-gate entries in the gate attribution.
- Whether the phase prompt and the fix prompt list the before-gate steps for the agent.
- The wording of every refusal and pause message.

Constraints:

- No back-compat shim: an array profile is refused, never read. `security.json`, the gate attribution and the configuration snapshot use stamped shapes. Older files still read and are never rewritten.
- docs/upgrading.md states the migration: each profile becomes an object with all three keys, a top-level `beforeGate` is added, writing steps move out of the gate, and tolerance files move from the global list to a writer's `protectedWrites`. `phax init` emits the new shape.
- docs/gate-profiles.md says a run takes the steps phax.json holds "when it runs". That becomes "when it starts, or at the last `--reload-config`", and its "Resume keeps the profile" section is rewritten for the snapshot. A `--reload-config` whose configuration does not load, or no longer defines the run's gate profile, is refused as resume refuses today, and the snapshot stays.
- The tree a protected writer runs on is taken from the worktree just before the step (`git write-tree` of the worktree state). The phase commit holds the tree taken before the first writer, and each step commit holds what its writer changed on top of the tree it ran on.
- `phax records explain` must not count a step commit as the phase's own commit, and the phase's `diff.patch` stays the phase commit's.
- This repository's phax.json is protected, so no run can land the change to it: the plan leaves it to the operator, on main, after the code that reads the new shape has merged. Any change `scripts/lint-baseline.ts`, `scripts/knip-baseline.ts` or their modules need lands in the run, and they become protected only from then on.
- The prune steps call the existing scripts directly, with no wrapper. If either script needs a change so that its output is already formatted as `pnpm format` leaves it, that change is part of this spec.

## 11. Docs page

Page: docs/gate-profiles.md

Reader: an operator whose gate reads a baseline or a ratchet the phases may pay down, and who wants a run to prune it without lifting the protection

Example: "beforeGate": [{ "id": "fmt", "command": "npm run fmt" }],
"gateProfiles": {
  "standard": {
    "protectedPaths": [],
    "beforeGate": [{ "id": "prune-debt", "command": "node tools/prune-debt.mjs", "protectedWrites": ["debt-baseline.json"], "runsFrom": ["tools/prune-debt.mjs"] }],
    "steps": [{ "command": "npm run lint", "surface": "local", "firing": "every-phase" }]
  }
}

## 12. Decision log

- 2026-12-03 q-config-source decided other — operator (Rémy Loubradou) — revised 6 sections
- 2026-12-03 q-report-path decided other — operator (Rémy Loubradou) — revised 8 sections
- 2026-12-03 q-failed-tightening decided discard — operator (Rémy Loubradou)
- 2026-12-03 q-green-history decided accept-red — operator (Rémy Loubradou)
- 2026-12-03 q-direction-check decided trust-protection — operator (Rémy Loubradou)
- 2026-12-03 q-schema-upgrade decided docs-only — operator (Rémy Loubradou)
- 2026-12-03 q-writer-exit decided fix-loop — operator (Rémy Loubradou)
- 2026-12-03 q-plain-after-writer decided refuse-order — operator (Rémy Loubradou)
- 2026-12-03 q-gate-write-after-writer decided fail-attempt — operator (Rémy Loubradou)
