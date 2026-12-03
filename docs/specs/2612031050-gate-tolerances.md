---
status: Draft
date: 2026-12-03
audience: implementation planning with Claude Code
scope: functional behavior and consumption surface
---
# Gate tolerances: steps before the gate, and the tightening

## 1. Context

A gate profile in phax.json is a named array of steps, and a plan declares the one that gates its run. `phax.local.json` and `~/.phax/config.json` may add a profile or replace one under the same id. A step's command runs in the phase worktree. Nothing stops a step from writing there: this repository's `standard` profile starts with `pnpm format`, which rewrites files, and keeps `pnpm format:check` later in the same list.

`protectedPaths` is a top-level key that only phax.json may carry. It lists the files whose change is the operator's decision. When it is declared, the loaded phax.json is protected too. In secure mode Claude Code and Vibe get native deny rules for the literal globs. The guarantee is the check: after every gate attempt, whatever the steps did, phax compares the worktree with the phase base. A protected change fails the attempt into the fix loop. A refused gate step pauses the phase for the operator, with no fix attempt counted.

Order of a phase today: agent turn, then gate attempts with fix turns, then one phase commit holding the whole worktree. A commit-only resume checks protected paths against the phase base before it commits. The handoff check and a held phase's re-entry check judge against the phase commit. `phax reset-phase` discards the phase's work.

Where a run reads its config: `phax run` and `phax resume` load phax.json from the directory they are invoked from. A resume invoked inside a phase worktree therefore reads that worktree's phax.json and phax.local.json. `phax brief` and the review entry already load from the main checkout.

This repository protects `lint-baseline.json` and `knip-baseline.json`, the baselines of tolerated lint and knip findings. It does not protect the scripts that write and check them. `pnpm lint --prune` and `pnpm knip --prune` are the operator's commands: they lower or drop entries and add none.

Ground read:

- `docs/briefs/gate-tolerances.md` — The brief: why, the direction, and the operator's decisions of 2026-11-30 and 2026-12-03 (the shape by profile, the report shipped now) that this spec does not reopen.
- `docs/briefs/gate-tolerances-loosening.md` — The second spec's brief, read only to keep the report and the one-invocation-per-move contract compatible with it.
- `phax.json` — This repository's config: `standard` is an array whose first step is `pnpm format`; both baselines sit in the global `protectedPaths`.
- `src/schemas/phaxConfig.ts` — `GateProfilesSchema` is a record of non-empty step arrays; `protectedPaths` is top-level only and accepted in phax.json alone.
- `src/domain/gate/gateProfile.ts` — How a run resolves its profile; a workspace entry replaces the top-level one under the same id.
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
- `docs/gate-profiles.md` — The operator's page on gate profiles, the page this change extends.
- `docs/upgrading.md` — Where a release's required migration is written; `phax schema upgrade` only regenerates editor schemas today.
- `scripts/lint-baseline.ts` — `pnpm lint --prune` lowers or drops entries and adds none; the scripts that write and check the baselines are not protected today.

## 2. Problem

When a phase pays a tolerated debt, the baseline that tolerated it goes stale, and a gate that requires the baseline to be exact fails. Only the operator may change that file, so the run cannot finish without them. This happened twice: #278 (`lint-baseline.json` in `e2e-phax-home`) and #284 (two `knip-baseline.json` entries in `env-at-the-boundary`). Each time the operator lifted the protection on main for the run and pruned by hand in the phase worktree. That opened the boundary for the whole run, to fix one file.

Simply letting a prune command run would not be safe. Its scripts are not protected, so a phase could make the prune add entries, and the protection would accept them. Nothing in a run tells "the operator's command wrote this" apart from "the agent wrote this". Config from a phase worktree could drop whatever declares the command protected. And gate steps that write (`pnpm format`) blur what the gate judged with what it changed.

## 3. Product goal

A run can tighten a protected tolerance file by itself. The operator's phax.json names a step that runs before the gate. That step is the only thing in the run allowed to write those files. It runs from files that are protected because the step declares them. Its writes land in a commit of their own, judged by the same gate as the phase's work. Writing the worktree before the gate becomes a declared moment, `beforeGate`, global or per profile. The step already returns the report that the loosening spec will build on, and phax refuses any acceptance in it.

> A protected file changes in a run only by the hand of a step the operator declared, running from files no phase can change, and every change it makes is its own commit judged by the gate.

## 4. Terminology

- **gate** — The `steps` of the run's gate profile, run on the phase worktree to judge it. By doctrine a gate only reads. This spec states that and does not enforce it.
- **before-gate step** — An entry of the global `beforeGate` or of a profile's `beforeGate`: an `id` and a `command`, run in the phase worktree after an agent turn and before the gate.
- **protected writer** — A before-gate step that declares `protectedWrites` (the literal file paths it alone may change in a run) and `runsFrom` (the globs of the files its command runs from).
- **effective protected list** — The paths a run protects: the global `protectedPaths`, the run's profile's `protectedPaths`, every `runsFrom` and `protectedWrites` of the global and profile before-gate steps, and the loaded phax.json's path.
- **origin** — Where an entry of the effective protected list was declared: `global`, `profile`, `beforeGate:<id>`, or `config` for the loaded phax.json.
- **tightening** — A change to a tolerance file that can only make the gate stricter, such as dropping a baseline entry nothing needs any more. The only move this spec ships.
- **before-gate report** — The versioned JSON file a protected writer writes to a path phax gives it, listing the files it wrote, the failures it accepted and what it refused.
- **step commit** — A commit after the phase commit holding exactly one protected writer's changes to its `protectedWrites`, with a `Phax-Before-Gate: <id>` trailer.
- **main checkout** — The repository's primary working tree, where the operator works and phax is installed. It is never a phase worktree. This spec calls it the run's base for configuration.
- **agent's changes / step's changes** — What differs in the phase worktree after an agent turn compared with the phase base; and what one before-gate step changed compared with the worktree as it was just before that step.

## 5. Functional requirements

### 5.1 A gate only reads, stated not enforced

The system shall run every gate step of a profile, including one that writes to the worktree, without refusing the profile or failing the attempt for that write.

### 5.2 A gate profile is an object

The system shall read each gate profile, in phax.json, in a workspace entry and in a user overlay, as an object with exactly the required keys `protectedPaths`, `beforeGate` and `steps`, where `steps` holds what the profile's array held before.

### 5.3 The old shape is refused

IF a gate profile is an array of steps or lacks `protectedPaths`, `beforeGate` or `steps` THEN the system SHALL refuse the configuration with exit 2, naming the profile and `docs/upgrading.md`.

### 5.4 Before-gate steps, global and per profile

The system shall read a required top-level `beforeGate` in phax.json and each profile's `beforeGate` as lists of steps, each with a required `id` and `command`, and with `protectedWrites` and `runsFrom` either both present or both absent.

### 5.5 Global steps first, then the profile's, then the gate

WHEN an attempt reaches its before-gate steps THE system SHALL run the global `beforeGate` steps in order, then the run's profile's in order, each to its end before the next starts, and only then the gate.

### 5.6 No step shadows another

IF a before-gate `id` is declared twice, within one list or in both the global list and a profile's, THEN the system SHALL refuse the configuration with exit 2, naming the id and both places.

### 5.7 One writer per file, never its own code

IF a `protectedWrites` entry is not a literal file path, is named by two steps, or is matched by a `runsFrom` glob or by the loaded phax.json's path THEN the system SHALL refuse the configuration with exit 2, naming the entry.

### 5.8 Protection comes from phax.json alone

IF phax.local.json or ~/.phax/config.json carries a top-level `beforeGate`, a profile `protectedPaths` that is not empty, or a step with `protectedWrites` or `runsFrom` THEN the system SHALL refuse the configuration with exit 2, naming the overlay and the key.

### 5.9 The declaration protects

The system shall protect for a run the union of phax.json's global `protectedPaths`, its `protectedPaths` for the run's profile, every `runsFrom` and `protectedWrites` of phax.json's global steps and of its steps for that profile, and the loaded phax.json's path, whether or not an overlay replaced the profile.

### 5.10 Each protected path keeps its origin

The system shall record a phase's effective protected list in its `security.json`, each entry with its glob and its origin.

### 5.11 Validate shows the origins

The system shall print, in `phax validate`, the global protected paths and each profile's added protected paths, each with its origin.

### 5.12 A runsFrom glob must name a file

IF a `runsFrom` glob of a step the run would execute matches no tracked file at the run's base commit THEN `phax run` and `phax resume` SHALL refuse to start with exit 2, naming the entry, before any agent turn.

### 5.13 A run reads its config from the main checkout

The system shall load a run's configuration for `phax run` and `phax resume` from the phax.json and phax.local.json of the repository's main checkout, never from a phase worktree's, whatever directory the command is invoked from.

### 5.14 The agent's changes are checked first

WHEN an agent turn of a phase ends THE system SHALL check the agent's changes against the phase base, as strictly as today, before any before-gate step runs, and on a protected change SHALL fail the attempt as today without running a before-gate or gate step.

### 5.15 A plain step writes no protected path

WHEN a before-gate step without `protectedWrites` ends having changed a protected path THE system SHALL fail the attempt as a protected-paths failure that names the step.

### 5.16 A failing step fails the attempt

IF a before-gate step exits non-zero THEN the system SHALL fail the attempt into the fix loop, naming the step and its log, and run no later before-gate or gate step in that attempt.

### 5.17 A writer writes only its own paths

IF a protected writer changes a path outside its `protectedWrites` THEN the system SHALL refuse the step.

### 5.18 A writer must report

IF a protected writer exits 0 without leaving, at the path phax gave it, a report that decodes against the before-gate report schema and whose `written` names every path phax saw it change THEN the system SHALL refuse the step.

### 5.19 No acceptance without a declaration

IF a protected writer's report lists any entry under `accepted` THEN the system SHALL refuse the step, naming each accepted file and identifier and stating that no declaration allows an acceptance.

### 5.20 A refused step goes to the operator

WHEN a before-gate step is refused THE system SHALL put the worktree back as it was before that step, record the gate as rejected and pause the phase with no fix prompt and no fix attempt counted, so that `phax resume <run> --yes` re-enters at the agent check, the before-gate steps and the gate.

### 5.21 A failed attempt's tightening is not kept

WHEN an attempt fails THE system SHALL put every `protectedWrites` path back to its content at the phase base before the next agent turn or pause.

### 5.22 The writer's changes are a commit of their own

WHEN the gate passes THE system SHALL commit every change outside the steps' `protectedWrites` as the phase commit, then each protected writer's changes as one step commit per step that changed any, in the order the steps ran.

### 5.23 The step commit names its step

The system shall end each step commit's message with the trailer `Phax-Before-Gate: <id>` naming the step.

### 5.24 Every step run is recorded

The system shall record, per attempt, each before-gate step's id, command, exit code, time and changed paths, and for a protected writer its saved report and the blob id of each path it wrote.

### 5.25 A commit-only resume admits only the recorded writes

WHEN a commit-only resume checks the worktree THE system SHALL admit a change to a `protectedWrites` path only where its content is the blob the step's record holds for the passing attempt, and pause as a failed commit otherwise.

### 5.26 A commit-only resume makes only the missing commits

WHEN a commit-only resume commits a phase THE system SHALL make only those of the phase commit and its step commits that do not exist yet, in their order.

### 5.27 Later checks judge against the last commit

WHEN the handoff check or a held phase's re-entry check runs after a phase's commits THE system SHALL judge against the phase's last commit, its step commits included.

### 5.28 Reset discards the step commits

WHEN `phax reset-phase` resets a phase THE system SHALL discard its step commits with its phase commit and name them in its preview.

### 5.29 What the agent may run

WHERE the security mode is secure THE system SHALL allow the agent to run the before-gate steps without `protectedWrites` as it allows gate steps, and SHALL never allow it a protected writer's command.

### 5.30 No native rule is loosened

The system shall give the agent's provider native deny rules for the whole effective protected list, `protectedWrites` and `runsFrom` included, and lift none for a protected writer, which phax runs itself outside any agent session.

### 5.31 This repository's first use

This repository's phax.json shall run `pnpm format` as the global before-gate step `format`, keep `pnpm format:check` in the `standard` profile's steps, declare the protected writer `tighten-baselines` in `standard` writing `lint-baseline.json` and `knip-baseline.json`, and keep neither baseline in the global `protectedPaths`.

### 5.32 The tightening command only prunes

This repository's tightening command shall only drop or lower baseline entries, as `pnpm lint --prune` and `pnpm knip --prune` do, write files that `pnpm format:check` accepts, and report with an empty `accepted`.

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
          }
        ],
        "steps": [
          { "command": "npm run fmt:check", "surface": "local", "firing": "every-phase" },
          { "command": "npm run lint", "surface": "local", "firing": "every-phase" }
        ]
      }
    }

### config: refusals of the new keys — indicative

Summary: An operator whose phax.json uses the old profile shape or breaks a before-gate rule gets exit 2 with the entry at fault named.

    Invalid phax.json at "/work/shop/phax.json":
      gateProfiles.standard is a list of steps; a profile is now { "protectedPaths", "beforeGate", "steps" } (see docs/upgrading.md)
      beforeGate id "fmt" is declared twice: beforeGate[0] and gateProfiles.standard.beforeGate[1]
      gateProfiles.standard.beforeGate[0].protectedWrites[0]: "baselines/*.json" is a glob; name each file
      gateProfiles.standard.beforeGate[0].protectedWrites: declared without runsFrom
    phax.local.json: gateProfiles.standard.beforeGate[0].protectedWrites is accepted only in phax.json
    $? = 2

    phax run --plan docs/plans/2612031200-totals-plan.md
    gateProfiles.standard.beforeGate[0].runsFrom[1]: "tools/debt/**" matches no file at the run's base
    $? = 2

### api: protected writer invocation — indicative

Summary: A tightening command learns where to write its report from its environment, and runs in the phase worktree with no input on stdin.

    cwd:    <phase worktree>
    stdin:  not connected
    env:    PHAX_BEFORE_GATE_REPORT=<run folder>/phases/p2/before-gate-attempt-02.prune-debt.report.json
    exit 0: ran (the report is then required)
    exit ≠ 0: failed (the attempt fails into the fix loop)

### file: before-gate report — normative

Summary: A protected writer tells phax which files it wrote, what it accepted and what it refused, in a versioned file phax checks and keeps.

    {
      "$schema": "https://docs.phax.run/schemas/before-gate-report/0.46.0.json",
      "written": ["debt-baseline.json"],
      "accepted": [],
      "refused": [
        { "file": "src/totals.ts", "id": "no-console", "reason": "a new failure; tightening accepts none" }
      ]
    }

### file: step commit — indicative

Summary: A reviewer sees a tightened baseline as its own commit after the phase's, naming the step that wrote it.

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
      Tolerance files written by the before-gate step prune-debt.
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

Summary: Anyone reading a phase's gate records sees, per attempt, each before-gate step's outcome, the paths it changed and the report it returned.

    "beforeGate": [
      { "id": "fmt", "command": "npm run fmt", "exitCode": 0, "changed": ["src/totals.ts"], "time": { "kind": "measured", "startedAt": "2026-12-03T12:04:10Z", "durationMs": 812 } },
      { "id": "prune-debt", "command": "node tools/prune-debt.mjs", "exitCode": 0,
        "changed": ["debt-baseline.json"], "written": [{ "path": "debt-baseline.json", "blob": "9f2c41e" }],
        "report": "before-gate-attempt-02.prune-debt.report.json", "outcome": "accepted",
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

    ✗ p2: before-gate step "prune-debt" refused: its report accepts 1 failure (src/totals.ts no-console), and no declaration allows an acceptance
      the worktree is back as it was before the step; no fix attempt was counted
      phax resume totals --yes runs the agent check, the before-gate steps and the gate again

### file: this repository's phax.json — normative

Summary: Contributors see formatting run before the gate and the baselines pruned by a protected step instead of by hand.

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
            "id": "tighten-baselines",
            "command": "tsx scripts/tighten-tolerances.ts",
            "protectedWrites": ["lint-baseline.json", "knip-baseline.json"],
            "runsFrom": ["scripts/tighten-tolerances.ts", "scripts/lintBaseline.ts", "scripts/knipBaseline.ts"]
          }
        ],
        "steps": [{ "command": "pnpm format:check", "surface": "local", "firing": "every-phase" }, "…"]
      }
    }

### cli: tsx scripts/tighten-tolerances.ts — indicative

Summary: Contributors get one command that prunes both baselines, writes them already formatted and reports what it wrote.

    $ PHAX_BEFORE_GATE_REPORT=/tmp/report.json tsx scripts/tighten-tolerances.ts
    lint-baseline.json: 2 entries lowered or dropped
    knip-baseline.json: nothing to prune
    $ cat /tmp/report.json
    { "$schema": "https://docs.phax.run/schemas/before-gate-report/0.46.0.json",
      "written": ["lint-baseline.json"], "accepted": [], "refused": [] }

## 7. Non-goals

- Enforcing a read-only gate, for example by checking that the worktree did not change across the gate. That is a follow-up with its own migration; this spec only states the rule.
- Loosening: a plan's declaration addressed to a step, the request file carrying it to the command, and the checks of an acceptance. All of that is `gate-tolerances-loosening`. A command written for this spec does not need to read a request.
- Any plan entry for the tightening. It runs in every phase whose profile holds the step, with no declaration.
- phax reading a tolerance file's format, or knowing what a baseline, a debt or a ratchet is.
- Protecting what a command reaches outside its `runsFrom`: `node_modules`, the lockfile, `package.json`, the interpreter. A phase can change these. This is a stated limit, not a protection.
- `firing`, `surface`, `output` or `input` on before-gate steps, and any change to `commands.setup` or `commands.cleanup`.
- A before-gate step or protected writer declared in a user overlay, or a global `beforeGate` in a workspace entry.
- Changes to `protected-path-exceptions` or to what the operator may correct at a stop.

## 8. Acceptance criteria

### A writing gate step still runs

Given a profile whose `steps` hold a command that rewrites a non-protected file, when a phase runs and its gate passes, then the attempt is not failed for the write, and the rewritten file is in the phase commit. (refs §5.1)

### An object profile gates a run

Given a phax.json whose `standard` profile is `{ "protectedPaths": [], "beforeGate": [], "steps": [...] }` and a top-level `"beforeGate": []`, when `phax run` runs a plan declaring `standard`, then every phase is gated by the `steps` as the array gated it before. (refs §5.2, §5.4)

### An array profile is refused

Given a phax.json whose `standard` profile is still an array of steps, when `phax validate` or `phax run` loads it, then it exits 2, naming `gateProfiles.standard` and `docs/upgrading.md`. (refs §5.3)

### A profile without its keys is refused

Given a profile object without `beforeGate`, and separately a step with `protectedWrites` but no `runsFrom`, when phax.json is loaded, then each is refused with exit 2, naming the missing key. (refs §5.3, §5.4)

### Global steps run before the profile's, before the gate

Given a global step `fmt` and a profile step `prune-debt`, each appending its id to a log file outside the worktree, when an attempt runs, then the log reads `fmt` then `prune-debt`, and the first gate step starts after both ended. (refs §5.5)

### A doubled id is refused

Given `fmt` declared in the global `beforeGate` and again in `gateProfiles.standard.beforeGate`, when phax.json is loaded, then it exits 2, naming `fmt`, `beforeGate[0]` and `gateProfiles.standard.beforeGate[0]`. (refs §5.6)

### Writer paths are literal, single-owned and apart from the code

Given in turn: a `protectedWrites` entry `baselines/*.json`; `debt-baseline.json` in two steps' `protectedWrites`; a `protectedWrites` path matched by a `runsFrom` glob; `phax.json` in `protectedWrites`, when phax.json is loaded, then each is refused with exit 2, naming the entry. (refs §5.7)

### An overlay cannot declare protection

Given a phax.local.json whose `standard` profile has a step with `protectedWrites`, and separately one with a non-empty profile `protectedPaths` or a top-level `beforeGate`, when the config is loaded, then each exits 2, naming `phax.local.json` and the key. (refs §5.8)

### A runsFrom file is protected without being listed

Given `tools/prune-debt.mjs` is named only in a step's `runsFrom`, and a phax.local.json replaces `standard` with a profile without that step, when a phase's agent edits `tools/prune-debt.mjs`, then the attempt fails as a protected-paths failure naming the path with origin `beforeGate:prune-debt`. (refs §5.9, §5.14)

### Origins are recorded and shown

Given the config of the phax.json surface example, when a phase runs and `phax validate` runs, then the phase's `security.json` lists each glob with its origin (`global`, `beforeGate:prune-debt`, `config`), and `phax validate` prints the global list and the `standard` profile's additions with their origins. (refs §5.10, §5.11)

### A runsFrom glob that names nothing stops the run

Given a `runsFrom` entry `tools/debt/**` and no tracked file under `tools/debt/` at the base, when `phax run` starts, then it exits 2 naming `runsFrom[1]`, before any agent turn. (refs §5.12)

### A resume inside a worktree reads the main checkout's config

Given a paused run, and a phase worktree whose phax.json drops a `runsFrom` entry, when `phax resume <run> --yes` is invoked from inside that worktree, then the run uses the main checkout's phax.json and the dropped path is still protected. (refs §5.13)

### An agent's protected change stops the attempt before any step

Given an agent turn that edits `debt-baseline.json`, when the attempt runs, then it fails as a protected-paths failure, no before-gate step and no gate step runs, and the fix prompt names the path as today. (refs §5.14)

### A plain step that writes a protected file fails the attempt

Given the global step `fmt` rewrites `.ruleset.json`, when the attempt runs, then it fails as a protected-paths failure naming the step `fmt` and the path. (refs §5.15)

### A failing step fails the attempt

Given the step `fmt` exits 1, when the attempt runs, then no later before-gate step and no gate step runs, and the fix prompt names `fmt` and its log. (refs §5.16)

### A writer that writes elsewhere is refused

Given `prune-debt` also changes `src/totals.ts`, when the step ends, then the step is refused, the worktree is as it was before the step, the phase pauses with no fix attempt counted, and the output names `prune-debt`. (refs §5.17, §5.20)

### A writer without a valid report is refused

Given `prune-debt` exits 0 and, in turn, writes no report, writes one that does not decode, or writes one whose `written` omits `debt-baseline.json`, which it changed, when the step ends, then the step is refused and the phase pauses. (refs §5.18, §5.20)

### An acceptance is refused

Given `prune-debt` reports `accepted: [{ "file": "src/totals.ts", "id": "no-console" }]`, when the step ends, then the step is refused, the output names `src/totals.ts no-console` and says no declaration allows an acceptance, and `debt-baseline.json` is back as it was before the step. (refs §5.19, §5.20)

### Resume re-runs the gate

Given a phase paused on a refused step, when `phax resume <run> --yes` runs, then the agent check, the before-gate steps and the gate run again, with a fresh fix budget. (refs §5.20)

### A failed attempt's tightening is discarded

Given attempt 1, in which `prune-debt` drops an entry from `debt-baseline.json`, and a gate step that then fails, when the agent's fix turn starts, then `debt-baseline.json` holds its phase-base content, and attempt 2 runs the agent check, `fmt`, `prune-debt`, then the gate. (refs §5.21, §5.5, §5.14)

### The tightening is its own commit

Given `fmt` reformats `src/totals.ts` and `prune-debt` drops an entry from `debt-baseline.json`, when the gate passes, then the phase commit holds `src/totals.ts` and not `debt-baseline.json`, and the next commit holds only `debt-baseline.json` and ends with `Phax-Before-Gate: prune-debt`. (refs §5.22, §5.23)

### No write, no step commit

Given `prune-debt` changes nothing, when the gate passes, then the phase has its phase commit only. (refs §5.22)

### Steps are recorded per attempt

Given a phase whose gate passes on attempt 2, when its records are read, then each attempt lists `fmt` and `prune-debt` with exit code, time and changed paths, and `prune-debt` with its saved report and the blob id of `debt-baseline.json`. (refs §5.24)

### A commit-only resume admits only the recorded write

Given a phase paused as a failed commit after its gate passed with `prune-debt`'s write, when `debt-baseline.json` is edited by hand and `phax resume <run> --yes` runs, then it is restored and resume runs again, then the first resume pauses as a failed commit naming the path, and the second makes the phase commit and the step commit. (refs §5.25, §5.26)

### No commit is made twice

Given a phase whose phase commit exists and whose step commit failed, when a commit-only resume runs, then only the step commit is made. (refs §5.26)

### The handoff check sees the step commit as committed

Given a phase with a step commit, when the handoff check runs, then `debt-baseline.json` is not reported as a protected change. (refs §5.27)

### Reset discards the step commit

Given a held phase with a phase commit and a step commit, when `phax reset-phase` previews and then runs with `--yes`, then the preview names both commits and neither remains on the run's branch. (refs §5.28)

### The agent may run the formatter, never the writer

Given secure mode with the phax.json surface example, when the agent's session starts, then `npm run fmt` is allowed to the agent and `node tools/prune-debt.mjs` is not. (refs §5.29)

### Native rules cover the writer's paths

Given secure mode on Claude Code, when a phase starts, then the session's deny rules include `debt-baseline.json` and `tools/prune-debt.mjs`, and the step runs outside the session. (refs §5.30)

### This repository runs the shape

Given this repository's phax.json after the change, when `phax validate` runs, then `format` is the global before-gate step, `pnpm format:check` is in `standard`'s steps, `tighten-baselines` writes `lint-baseline.json` and `knip-baseline.json`, and neither baseline is in the global `protectedPaths`. (refs §5.31)

### The tightening prunes only, formatted

Given a lint baseline holding one entry no diagnostic matches and one count above the code's, and a new diagnostic absent from the baseline, when `tsx scripts/tighten-tolerances.ts` runs, then the stale entry is gone and the count is lowered, no entry is added, `pnpm format:check` passes on both baselines, and the report's `accepted` is empty. (refs §5.32)

## 9. Open questions

### q-config-source — What does "a run reads its configuration from the base" read: the main checkout's phax.json as it is on disk, or the file committed at the run's base commit? (§5 requirement config-main-checkout is written to the recommendation.)

- main-checkout — The main checkout's phax.json and phax.local.json on disk, wherever the command is invoked from — abandons: a config pinned to a commit: an uncommitted edit in the main checkout applies to the run
- base-commit — phax.json as committed at the run's base commit — abandons: fixing a run's config at a resume: the base commit never changes, so a fix made after the start is never read

Recommendation: main-checkout — The threat is a phase worktree, and the main checkout is the operator's own tree. Reading it closes the gap and keeps the documented rule that a run uses the steps phax.json holds when it runs. An uncommitted edit there is the operator's act.

### q-report-path — How does a protected writer receive the path of its report?

- env — An environment variable, `PHAX_BEFORE_GATE_REPORT` — abandons: a contract visible in the command line: a reader of phax.json does not see where the report goes
- argument — An argument phax appends to the command — abandons: commands that take arguments of their own: phax would rewrite the operator's command line, and the loosening's request would append a second one

Recommendation: env — The loosening adds a request path. A second variable reaches a command written for this spec without changing its command line, and a command that ignores it keeps working.

### q-failed-tightening — Is a tightening made in an attempt whose gate then failed kept into the next attempt? (§5 requirement failed-tightening-discarded is written to the recommendation.)

- discard — Put the `protectedWrites` paths back to the phase base after a failed attempt, so each attempt tightens from the base — abandons: the agent seeing the tightened baseline during its fix turn
- keep — Keep the tightening and judge the agent's next changes against the base plus the step's last writes — abandons: the simple rule that the agent's changes are judged against the phase base alone, as today

Recommendation: discard — The step reruns on every attempt anyway. Discarding keeps the agent's check exactly as strict as today, and keeps a formatter on a later attempt from ever meeting a tightened file.

### q-green-history — The phase commit, taken alone, holds the paid debt without the pruned baseline, so its tree is red. Must every commit be green?

- accept-red — Accept it: the gate judges the pair, and the step commit is the tree it passed — abandons: a green tree at every commit: a bisect that stops on a phase commit can see a stale-baseline failure
- step-first — Commit the step's writes before the phase's — abandons: a green tree too: the pruned baseline without the paid code fails the same check the other way round
- one-commit — Fold the step's writes into the phase commit — abandons: the step's writes as a reviewable commit of their own, which the operator decided

Recommendation: accept-red — No order of two commits is green at both. Folding loses the separation the operator asked for. A pull request is merged whole, so a red intermediate commit only costs a bisect step.

### q-direction-check — Beyond protecting `runsFrom`, does phax also check that a tightening only tightens, for example that a written file only loses entries?

- trust-protection — No: the guarantee is that no phase can change the command — abandons: a check of the outcome: a command that is wrong as the operator committed it can loosen unseen
- report-counts — Require counts before and after in the report and refuse any increase — abandons: the rule that phax does not read the file's format: the counts come from the same command they would check, so they prove nothing a wrong command could not also misreport

Recommendation: trust-protection — A report written by the command cannot check the command. The protected `runsFrom` is what keeps the command the operator's, and its tests are where its direction is proved.

### q-schema-upgrade — Does `phax schema upgrade` rewrite the gate profiles of phax.json from arrays to objects?

- docs-only — No: docs/upgrading.md gives the new shape, and the refusal names the profile and the page — abandons: a one-command migration: every project edits each profile by hand
- rewrite — Yes: it wraps each array as `{ "protectedPaths": [], "beforeGate": [], "steps": [...] }` in phax.json and the overlays — abandons: `phax schema upgrade` as a command that only writes phax's own schema files: it would start editing the operator's config, overlays included

Recommendation: docs-only — The wrap is three keys per profile. The real migration, which writing steps to move and which paths to declare, is a judgment no rewrite can make.

### q-writer-exit — When a protected writer exits non-zero, does the attempt go to the agent's fix loop or pause for the operator? (§5 requirement step-exit is written to the recommendation.)

- fix-loop — Fail the attempt into the fix loop, naming the step and its log — abandons: pausing on a broken tightening command: the agent spends fix attempts on a failure it may not be able to fix
- pause — Pause the phase for the operator, as a refusal — abandons: the agent fixing what made the command fail, such as code the linter cannot parse: every such case stops the run

Recommendation: fix-loop — A tightening command fails mostly on the code it reads, which is the agent's to fix. A broken contract (writing elsewhere, a bad report, an acceptance) still pauses.

## 9b. Arbitrated questions

None.

## 10. Implementation-planning note

Settled:

- The shape is the operator's (2026-12-03). A gate profile is an object `{ protectedPaths, beforeGate, steps }`. A top-level `beforeGate` exists. The global steps run first. A doubled id is refused. A protected writer declares `protectedWrites` and `runsFrom`. The declaration protects. Origins are recorded. Each step commit carries `Phax-Before-Gate: <id>`.
- The tightening needs no plan entry: a protected writer runs on every attempt of every phase whose profile holds it, once per attempt.
- The before-gate report ships in this spec, and any acceptance in it is refused. The loosening spec adds a request input and per-move invocations without changing this contract.
- Config for `phax run` and `phax resume` comes from the main checkout. Today both read from the invocation directory, so a resume inside a phase worktree reads that worktree's phax.json. This change fixes that.

Left open:

- The subject line of a step commit and its trailers other than `Phax-Before-Gate`.
- The report's file name and its place in the phase folder, and the exact shape of the before-gate entries in the gate attribution.
- Whether the phase prompt and the fix prompt list the before-gate steps for the agent.
- The wording of every refusal and pause message.

Constraints:

- No back-compat shim: an array profile is refused, never read. `security.json` and the gate attribution move to new stamped shapes. Older files still read and are never rewritten. `@lbdremy/phax-schemas` exports the before-gate report schema.
- docs/upgrading.md states the migration: each profile becomes an object with all three keys, a top-level `beforeGate` is added, writing steps move out of the gate, and tolerance files move from the global list to a writer's `protectedWrites`. `phax init` emits the new shape.
- `phax records explain` must not count a step commit as the phase's own commit, and the phase's `diff.patch` stays the phase commit's.
- This repository's phax.json is protected, so no run can land the change to it: the plan leaves it to the operator, on main, after the code that reads the new shape has merged. `scripts/tighten-tolerances.ts` lands in the run, and it becomes protected only from then on.
- The tightening command reuses the prune logic `pnpm lint --prune` and `pnpm knip --prune` use, so their results cannot diverge, and writes the files exactly as `pnpm format` would.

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
