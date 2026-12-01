---
status: Completed
date: 2026-11-30
audience: implementation planning with Claude Code
scope: functional behavior and consumption surface
approved:
  date: 2026-12-01
  baseline: 14fc40e
---
# A use case's preflight returns the proof its execution requires

## 1. Context

phax checks the world (the disk, git, the registry, the provider catalog) before a use case acts, in four shapes. None of them is required by the use case it protects: the CLI orders them by convention.

Inventory, by shape, with the use case each guards and the proof it would return:

1. The program guard (src/cli/definitions/program.ts): synchronous, before any decode. Today it holds only the phase guard (refuses state-changing commands inside a phase worktree, from the call's words and cwd). It guards no use case's input and yields nothing a use case consumes. No proof.

2. The program preflight (added by env-at-the-boundary): calls checkPhaxHome(phaxHomeOf(env)) through the FileSystem port and refuses an existing non-directory PHAX_HOME with exit 2. It returns void. Each command's run then recomputes the home from programEnv (phaxHomeOfRun, in 34 definition files) and hands a plain PhaxHome { path, from } to some twenty app functions that read or write under the home: loadConfig's overlay, loadModelRouting, loadProviderConfig, the telemetry config, effectiveStateRoot, executePlan, publishRun, the finding use cases, lintPlan, estimatePlan, reviewEntry, initWizard, providerSetup, assignmentBoundFindings. Proof: UsableHome.

3. The per-command check: one use, `phax artifact decide`, which binds a verdicts document to the artifact's questions and returns void. Proof: a verdicts document bound to its artifact.

4. App preflights and top-of-run checks, for run and resume:
- The shared run preflight set (runPreflights): gate profile, required commands, skill-edit consent (phases still to run), mcp.allow files, records destination, phase models, phase sections, assignment bounds, acceptance phases, interactive phases. It needs no run state. It yields the gate steps and the located plan sections.
- Before a fresh run is named (`phax run`), in this order: plan staleness against its approval, short-name match and validity, declared gate profile (all three inline in the run definition), then freshRunPreflight: skill-edit consent over every phase, the routing table and provider catalog load (a failure refuses with exit 2), the shared set from phase 0, the hold from --hold, the clean working tree unless --allow-dirty. A refusal leaves no run folder, registry entry, branch, lock or telemetry file.
- Only on resume (`phax resume <run> --yes`): the run located (resolveRunRef: not found, ambiguous outside a project, unresolvable), run-status.json readable, the recorded gate profile present and still defined, the resume decision from the phases on disk (including 'already in review'), the plan reread from the run folder, the --skip-acceptance refusal, the recorded hold and skill-edit consent read. The routing load does not refuse on resume: a failure falls back to the default routing and provider catalog.
- Both: executePlan runs the shared set at its own top, from the start index it is given. On a fresh run the set therefore runs twice in one process (once in freshRunPreflight, once in executePlan); on resume it runs once, in a new process, by convention.
- Inside executePlan, prepareRunBranch runs the clean-tree check again before creating the run branch.
Proofs: a cleared plan (the shared set's), a fresh-run clearance (cleared plan, resolved hold, clean or allowed-dirty tree), a located run, a resumable run (located run, its status, its recorded gate profile, its resume decision).

Other use cases open their run with a 'Run … not found' or 'Phase … not found' check (reset-phase, enter-phase, the session commands) through resolveRunRef or resolveRun; they would take a located run.

The command library's two slots return void, so nothing a slot checked reaches the command's run except by recomputing it. Brands already exist in phax (src/domain/branded.ts), and a brand is still forged by assertion in places; the lint rule typescript/no-unsafe-type-assertion is active.

Ground read:

- `docs/briefs/preflight-proofs.md` — The brief: the four shapes checks take today, the CLI/app split, the three conditions (unforgeable, one process, tests through the real preflight) and what to settle.
- `docs/specs/archive/2611301010-env-at-the-boundary.md` — Gave the program preflight slot and checkPhaxHome; its non-goals defer this brief; its order is env decode, sources decode, program preflight, command check, run.
- `src/app/phaxHome.ts` — checkPhaxHome(home) returns Effect<void, ConfigValidationError, FileSystem>: absent or a directory passes, the default home is not checked. phaxHomeOf builds the PhaxHome.
- `src/domain/phaxHome.ts` — PhaxHome is a plain { path, from } record; phaxHomeFile, the notice and the refusal sentence.
- `src/cli/commandLibrary/contract/define.ts` — defineProgram's preflight returns Effect<void, PreflightRefused, R>; PreflightRefused carries source, path, expected, text and its own exit; Refused (a command check's) exits the program's refused code.
- `src/cli/commandLibrary/contract/command.ts` — The per-command check returns Effect<void, Refused, R>; RunContext hands run the input, program options and programEnv, nothing a preflight produced.
- `src/cli/definitions/program.ts` — The phase guard (sync, cwd-based) and the preflight that calls checkPhaxHome through the injected FileSystem layer and maps its failure to exit 2, source env.
- `src/cli/definitions/shared.ts` — phaxHomeOfRun recomputes the home from programEnv at the top of each run; 34 definition files call it or configured(home), so the checked home is not what reaches the use cases.
- `src/app/runPreflight.ts` — runPreflights (the shared set of ten checks, startIndex-aware) yields gate steps and plan sections; freshRunPreflight adds skill-edit consent over all phases, the routing load, the hold and the clean-tree check, and yields routing, provider config and hold.
- `src/app/executePlan.ts` — Runs runPreflights again at its top, for a fresh run and a resume alike, then prepares the branch; takes plan, routing, providerConfig and gateProfileId as raw values.
- `src/app/worktree.ts` — prepareRunBranch calls checkCleanWorkingTree again 'even after a preflight': today's one deliberate defence in depth.
- `src/cli/definitions/run.ts` — Inline checks before freshRunPreflight (plan staleness, short-name match and validity, declared gate profile); preflight refusals exit through exitCodeForError as declared error lines.
- `src/cli/definitions/resume.ts` — Locates the run, reads run-status.json, inspects the phases, checks the recorded gate profile and --skip-acceptance, then loads routing and falls back to the default routing and provider catalog when the load fails.
- `src/app/resolveRunRef.ts` — The 'Run … not found' / ambiguous / unresolvable refusals that locate a run; used by resume, reset-phase and the session commands.
- `src/cli/definitions/artifactDecide.ts` — The only per-command check: checkVerdicts binds a verdicts document to the artifact's questions and returns void.
- `src/domain/branded.ts` — The existing Effect Brand idiom (Schema.brand + decode); elsewhere a brand is still forged with `as` (shortName as unknown as RunId in run.ts).
- `src/cli/commands/runLayers.ts` — exitCodeForError: the run preflight refusals exit 2 (config, gate profile), 3 (unsafe git state) or 11 (security, model, sections, assignment, interactive, acceptance, hold, records).
- `tests/unit/architecturalGuards.test.ts` — The operator's guards: each names a rule and an allowed list kept honest; the spec names the new rules, it does not write them.
- `lint-baseline.json` — typescript/no-unsafe-type-assertion is active; existing assertions are baselined by the operator.

## 2. Problem

A use case can be called without its preflight, and nothing notices. The CLI is the only caller that orders the checks, and only by convention: a test that calls executePlan directly, or the planned desktop app, can skip the home check, the run preflight set or the run lookup, and the use case runs on a world nobody checked.

The convention already leaks. The program preflight checks the home, then every command recomputes the home from its variables and hands an unchecked value on; the check and the value used are two different things that happen to agree. A fresh run runs the shared preflight set twice in one process, because executePlan cannot know it already ran. A resume falls back to the default routing when the operator's routing file does not load, where a fresh run refuses: the same execution starts from two differently checked worlds. And the run definition holds checks (staleness, short name, declared gate profile) that belong to the use case, so another client would have to copy them.

The types say nothing of any of this. A function that takes a PhaxHome cannot tell a checked home from one built by hand, and a function that takes a plan cannot tell a cleared plan from a raw one.

## 3. Product goal

Each use case exposes its preflight as an app function over ports, and that preflight returns a proof: a value only it can build, stating what it observed. The use case takes the proof instead of the raw value, so calling it without running its preflight does not compile, for the CLI, the desktop app and tests alike. The CLI keeps deciding when a preflight runs and how its refusal is written; the command library's slots carry a preflight's value to the command's run without knowing what it means. The first migrations are the home (UsableHome) and then the run/resume preflight set; the refusals operators and agents see keep their text and exit codes.

> A use case runs only on a world its own preflight observed in this process, and the type of its input is the evidence.

## 4. Terminology

- **preflight** — An app function over ports that checks the part of the world a use case needs and either returns that use case's proof or refuses. It writes nothing.
- **proof** — A brand over the checked value (a usable home is a PhaxHome & Brand<"UsableHome">), minted only by definePreflight after the preflight's check succeeded, carrying what that preflight observed (the checked value and what it derived). It lives in one process and is never written to disk or held by a persisted schema.
- **definePreflight** — The one library function, in src/app/proof.ts, that mints proofs: it takes a check returning the unbranded value and returns the preflight, which runs the check first and brands its result only afterwards.
- **input validation** — The check of what a person or script gives at the system's boundary (arguments, flags, a terminal or --yes, a decoded variable). The interface makes it (the CLI's decode, guard and command check slots) and refuses with a refused line. The caller is bound by no contract of code, so the boundary always checks (Design by Contract, Meyer 1992).
- **precondition** — What a use case requires of its client, written in its signature as a proof type. The client (the CLI, the desktop app, a test) establishes it by calling the application's preflight, and the use case never tests it again (non-redundancy, Meyer 1992).
- **postcondition** — What a preflight's proof states, observed at one instant in one process.
- **invariant** — A property of phax's own state that every operation keeps (state transitions go through src/domain/state.ts; no proof is persisted). A preflight does not check it.
- **migrated use case** — A use case whose input takes a proof in place of the raw value its preflight checks. It no longer accepts the raw value.
- **usable home** — The proof the home check returns: the home's path and where it came from, after the check found nothing there or a directory (the default home is not read, as today).
- **shared run preflight set** — The ten checks a run needs that read no run state (gate profile, required commands, skill-edit consent, mcp.allow, records destination, phase models, phase sections, assignment bounds, acceptance phases, interactive phases), run from a given first phase.
- **cleared plan** — The proof the shared run preflight set returns: the plan, the first phase still to run, the resolved gate steps, the located plan sections, and the routing table and provider catalog the plan was checked against.
- **fresh-run clearance** — The proof the fresh-run preflight returns before a run is named: a cleared plan from the first phase, the resolved hold, and the clean (or explicitly allowed dirty) working tree.
- **located run** — The proof that a run reference resolved to one run of the registry whose files load.
- **resumable run** — The proof the resume preflight returns: a located run, its run status, its recorded gate profile still defined, and the resume decision (the next phase and the step it owes).
- **proof's module** — The one source module that declares a proof's type and calls definePreflight for that proof, once.

## 5. Functional requirements

### 5.1 A migrated use case takes its proof, not the raw value

A migrated use case SHALL take its proof in place of the raw value its preflight checks, so that a call passing the raw value, or a value built by hand, does not typecheck.

### 5.2 A proof is minted only after its check succeeds

WHEN a preflight made by definePreflight is called THE system SHALL run its check first and SHALL return a proof branding the check's result only if the check succeeded, failing otherwise with the check's own error.

### 5.3 Checks on the world are application preflights

Every check on the world that a migrated use case needs SHALL be an application preflight returning a proof, and no CLI definition SHALL contain such a check.

### 5.4 The command check slot holds input validation only

The check slot of a command whose use case is migrated SHALL hold input validation only.

### 5.5 The home check returns a usable home

WHEN the home check passes THE system SHALL return a usable-home proof for the home it checked, without reading the disk for the default home.

### 5.6 Everything that reads or writes under the home requires the proof

Every app function that reads or writes a file under phax's home SHALL require a usable-home proof.

### 5.7 The program preflight's value reaches the command's run

WHEN the program preflight passes THE command runner SHALL hand the value the preflight returned to the command's run unchanged, without reading it.

### 5.8 A home-free call gets no proof

WHEN a home-free call runs THE command runner SHALL run no program preflight and SHALL hand the command's run no preflight value.

### 5.9 The shared set returns a cleared plan

WHEN the shared run preflight set passes THE system SHALL return a cleared-plan proof carrying the plan, its first phase still to run, the resolved gate steps, the located plan sections, and the routing table and provider catalog it checked against.

### 5.10 The run's execution requires a cleared plan

The run's execution SHALL require a cleared-plan proof and SHALL take the gate steps, plan sections, routing table and provider catalog it runs with only from that proof.

### 5.11 A fresh run clears its plan once

WHEN `phax run` starts a fresh run THE system SHALL run the fresh-run preflight, the shared run preflight set included, exactly once before the run is named, and SHALL hand its cleared plan to the run's execution without running the shared set again.

### 5.12 A refused fresh run leaves nothing

IF the fresh-run preflight refuses THEN the system SHALL leave no run folder, registry entry, run branch, lock or telemetry file behind.

### 5.13 The application decides where a run would resume

WHEN `phax resume <run>` runs without --yes THE system SHALL print the resume decision the application's resume preflight returned and stop, the interface deciding nothing about where the run would resume.

### 5.14 A resume builds its proofs again

WHEN `phax resume <run> --yes` resumes a run THE system SHALL build the resumable-run proof and then the cleared plan from the run's next phase, in that process, before any branch, worktree or agent work.

### 5.15 A resume refuses an unloadable routing configuration

IF the routing table or the provider catalog under the home cannot be loaded when `phax resume <run> --yes` runs THEN the system SHALL refuse the resume with `Failed to load routing config: <reason>` and exit 2, as `phax run` does, instead of falling back to the defaults.

### 5.16 A use case trusts its proof

A use case that takes a proof SHALL NOT run again a check that its proof states.

### 5.17 Refusals keep their contract

WHEN a migrated preflight refuses THE system SHALL write the same text, the same exit code and, under --json, the same kind of line as before its migration.

### 5.18 A preflight never waits on a person

IF a preflight cannot build its proof THEN the system SHALL refuse the call with a refusal line and an exit code and SHALL NOT prompt or wait for input.

### 5.19 A proof is minted in one place only

IF a source or test file applies Brand.nominal, Brand.make or Brand.check to a proof type outside src/app/proof.ts, or calls definePreflight for a proof outside that proof's registered module or more than once in it, THEN the architecture audit SHALL fail, naming the file and the proof.

### 5.20 An assertion to a proof type is refused

IF a file asserts a value to a proof's type THEN `pnpm lint` SHALL fail on that line, with no lint-baseline entry accepting such an assertion.

### 5.21 No persisted schema holds a proof

IF a module that declares a persisted schema refers to a proof's type THEN the architecture audit SHALL fail, naming the module and the proof.

## 6. Surface

### internal: definePreflight, the one place a proof is minted — indicative

Summary: A phax developer declares a proof type and gets its preflight from one library call, with no way to mint the proof without its check.

    // src/app/proof.ts
    definePreflight<P>()(check: (input) => Effect<Unbranded<P>, E, R>)
      : (input) => Effect<P, E, R>     // runs check, then Brand.nominal<P>()

    // the proof's module
    export type UsableHome = PhaxHome & Brand.Brand<"UsableHome">
    export const checkPhaxHome = definePreflight<UsableHome>()((home: PhaxHome) => …)

### internal: the home check and the functions that read the home — indicative

Summary: phax code that reads or writes under the home can only be handed a home the home check has passed.

before:

    checkPhaxHome(home: PhaxHome): Effect<void, ConfigValidationError, FileSystem>
    loadModelRouting(home: PhaxHome, …)
    loadProviderConfig(home: PhaxHome)
    const home = phaxHomeOfRun(programEnv)   // in each command's run

after:

    checkPhaxHome(home: PhaxHome): Effect<UsableHome, ConfigValidationError, FileSystem>
    loadModelRouting(home: UsableHome, …)
    loadProviderConfig(home: UsableHome)
    const home = preflight            // the value the program preflight returned

    loadModelRouting({ path: "/tmp/h", from: "PHAX_HOME" })
    //                ^ error: PhaxHome is not assignable to UsableHome

### internal: the command library's program preflight slot — indicative

Summary: A program's preflight can return a value, and every command's run is handed that value as the runner received it.

before:

    preflight?: (call) => Effect<void, PreflightRefused, R>

    run: ({ input, programEnv, … }) => …

after:

    preflight?: (call) => Effect<P, PreflightRefused, R>

    run: ({ input, programEnv, preflight, … }) => …
    //                        ^ P, as the program preflight returned it;
    //                          absent for a home-free command

### internal: the run and resume preflights and the run's execution — indicative

Summary: The run's execution can only start from a plan its preflight cleared in the same process, and a fresh run hands that cleared plan on instead of clearing it again.

before:

    runPreflights(input): Effect<{ gateSteps, planSections }, …>
    freshRunPreflight(input): Effect<{ routing, providerConfig, hold }, …>
    executePlan({ plan, planMd, routing, providerConfig, gateProfileId, startIndex, home, … })
    // executePlan runs runPreflights again at its top

after:

    runPreflights(input): Effect<ClearedPlan, …>
    freshRunPreflight(input): Effect<FreshRunClearance, …>   // { cleared: ClearedPlan, hold, … }
    resumePreflight(input): Effect<ResumableRun, …>         // carries the resume decision
    // without --yes the CLI prints the decision and stops;
    // with --yes: runPreflights from the next phase
    executePlan({ cleared: ClearedPlan, home: UsableHome, runPath, runId, … })
    // executePlan runs no preflight

### internal: architecture audit rules on proofs — indicative

Summary: The architecture audit fails when a proof is minted anywhere but through its own preflight or is named by a persisted schema.

    $ pnpm audit:architecture
    ✗ architectural guard: only src/app/proof.ts brands a proof type
      tests/unit/runFoo.test.ts applies Brand.nominal to UsableHome
    ✗ architectural guard: definePreflight is called once, in the proof's registered module
      src/app/other.ts calls definePreflight<ClearedPlan> (registered: src/app/runPreflight.ts)
    ✗ architectural guard: no persisted schema names a proof
      src/schemas/status.ts names ClearedPlan

### cli: phax resume with an unreadable routing configuration — normative

Summary: `phax resume <run> --yes` now refuses when the home's routing table or provider catalog does not load, as `phax run` does, instead of resuming on the default routing.

before:

    $ phax resume usage-cli --yes        # model-routing.json does not decode
    Run "acme.usage-cli" (state: interrupted) — would resume from phase 2: phase-02
    …                                   # resumes with the default routing
    $? = 0

after:

    $ phax resume usage-cli --yes        # model-routing.json does not decode
    Run "acme.usage-cli" (state: interrupted) — would resume from phase 2: phase-02
    Failed to load routing config: <reason>
    $? = 2

### cli: phax run and phax resume preflight refusals — normative

Summary: Every preflight refusal of `phax run` and `phax resume` reads, exits and appears under --json exactly as it does today.

before:

    $ phax run --plan docs/plans/2611301200-foo-plan.md
    phax run failed: Model preflight failed: 1 phase(s) have invalid model configuration.

      phase-02 (gpt-9/high):
        - …
    $? = 11

after:

    $ phax run --plan docs/plans/2611301200-foo-plan.md
    phax run failed: Model preflight failed: 1 phase(s) have invalid model configuration.

      phase-02 (gpt-9/high):
        - …
    $? = 11

## 7. Non-goals

- The phase guard stays a synchronous program guard; it yields no proof.
- A proof is not a transaction. It states nothing about the world at the instant of an act: an act that must hold its precondition at that instant does so with its own atomic primitive (the run lock, a git operation that refuses), and a race is reported in the act's words. Re-running a check just before an act does not close that window either. The phax acts that would need atomicity are outside this spec.
- `phax artifact decide`'s check, the located-run proof on the other commands that take a run reference (reset-phase, enter-phase, the session commands, archive, review, publish, finding) and every other use case's top-of-run checks are later migrations, one per use case, not this spec. The located run is built here only inside the resume preflight.
- No check on the world is added, removed or reordered, and no refusal changes text or exit code, except that a resume now refuses an unloadable routing configuration and a second run of a check a proof already states is dropped.
- The resume preview (`phax resume <run>` without --yes) keeps today's checks; it does not run the shared run preflight set.
- No proof reaches run-status.json, the registry, a record or any persisted schema; a resumed run rebuilds its proofs rather than reading them back.
- No runtime re-validation of a proof at a use case's entry (no instanceof or re-decode): the type is the evidence.
- A lying type predicate (`x is UsableHome`) is the one escape left from the type; closing it belongs to the type-escapes brief (docs/briefs/type-escapes.md), not this spec.
- The architectural guards and lint-baseline entries are not written by this spec or its plan; they are the operator's.
- The desktop app is not built; it is named only as another caller the types must hold for.

## 8. Acceptance criteria

### A hand-built home does not typecheck

Given the source tree after the home migration and a type test under tests/type/, when `pnpm test:type` runs on calls to the routing load, the provider catalog load and loadConfig passing an object literal { path, from } and then the value checkPhaxHome returned, then each object-literal call is a type error (its `@ts-expect-error` holds) and each call with the returned value typechecks. (refs §5.1, §5.6)

### definePreflight checks, then mints

Given definePreflight applied, in its own unit test with a test-only brand, to a check that records its calls, when the returned preflight is called with an input the check accepts, then with one it refuses, then the first call runs the check once and returns the check's result as the branded value; the second fails with the check's own error and returns no value. (refs §5.2)

### The application refuses without the CLI

Given a stale plan, a short-name argument that does not match the plan, and a plan declaring an undefined gate profile, when the app's fresh-run preflight is called directly on each, with fake adapters, then each call refuses with the sentence `phax run` writes for it today and returns no proof. (refs §5.3)

### Run and resume check nothing of the world in their slot

Given the command definitions of `phax run` and `phax resume` after their migration, when their command check slots are inspected, then each is absent or holds input validation only. (refs §5.4)

### The home check yields a usable home

Given a fake FileSystem that records entryKind calls, when checkPhaxHome runs on the default home, on PHAX_HOME naming an existing directory D, on PHAX_HOME naming an absent path A, and on PHAX_HOME naming an existing file F, then the first three succeed with a usable home of path `<user home>/.phax`, D and A respectively, the first with no entryKind call; the fourth fails with `PHAX_HOME must be an absolute path to a directory, got "F"`. (refs §5.5)

### The program preflight's value reaches run

Given a library conformance program whose preflight returns a value V and a command whose run answers what it is handed as its preflight value, plus a home-free command, when each command is called through the runner, then the first answers V, and the home-free command's preflight is never asked and its run is handed no preflight value. (refs §5.7, §5.8)

### The home is checked once per call

Given PHAX_HOME naming a temporary directory B and an injected FileSystem layer that counts entryKind calls on B, when `phax validate --json` runs through the runner, then the answer's home is { "path": B, "from": "PHAX_HOME" } and entryKind was called on B exactly once. (refs §5.7, §5.16, §5.6)

### The run's execution needs a cleared plan

Given a type test under tests/type/, when `pnpm test:type` runs on a call to the run's execution passing a plan, routing and provider config without a cleared plan, and on one passing the cleared plan runPreflights returned, then the first is a type error (its `@ts-expect-error` holds) and the second typechecks. (refs §5.10, §5.9, §5.1)

### A fresh run clears its plan once

Given a plan with one mcp.allow entry, a clean repository, fake provider and Git adapters, and a FileSystem layer that counts exists calls on the mcp.allow entry and isClean calls, when `phax run --plan <plan>` runs through its first phase, then the mcp.allow entry was probed exactly once, isClean was called exactly once, and the phase ran with the gate steps of the plan's gate profile. (refs §5.11, §5.9, §5.16)

### A refused fresh run leaves nothing and asks nothing

Given a plan whose phase-02 names a model absent from the provider catalog, and stdin closed, when `phax run --plan <plan>` runs, then it exits 11, stderr starts `phax run failed: Model preflight failed: 1 phase(s) have invalid model configuration.`, no prompt is written, and no run folder, registry entry, branch `phax/<slug>`, lock or semantic.jsonl exists. (refs §5.12, §5.18, §5.17)

### Every run and resume refusal keeps its contract

Given the recorded pre-migration stderr, exit code and --json line of each refusal of the shared set, the fresh-run preflight (staleness, short name, declared gate profile, routing load, hold, clean tree) and the resume preflight (run not found, unreadable run status, recorded gate profile missing or undefined, --skip-acceptance), when each refusing call runs again with and without --json, then its text, exit code and line kind equal the recorded ones. (refs §5.17)

### The preview prints the application's decision

Given a run interrupted after phase-01, when the app's resume preflight is called directly, then `phax resume <run>` runs without --yes, then the preflight returns a resumable run whose next phase is phase-02; the command prints `would resume from phase 2: phase-02` and `Pass --yes to proceed.`, exits 0, and creates no branch, worktree or agent session. (refs §5.13)

### A resume clears the plan again before any work

Given a run interrupted after phase-01 whose phase-02 model has since been removed from the provider catalog, and fake Git and provider adapters, when `phax resume <run> --yes` runs, then it exits 11 with the model preflight's text, no branch or worktree for phase-02 is created and no agent session starts. (refs §5.14, §5.18)

### A resume refuses an unloadable routing configuration

Given a run interrupted after phase-01 and a model-routing.json in the home that does not decode, when `phax resume <run> --yes` runs, then it exits 2, stderr holds `Failed to load routing config: <reason>`, and no phase resumes. (refs §5.15)

### The audit catches a proof minted elsewhere

Given the shipped tree, then that tree with a test file that applies Brand.nominal to UsableHome, then with an app file other than ClearedPlan's registered module that calls definePreflight<ClearedPlan>, then with a second definePreflight<ClearedPlan> call in the registered module, when `pnpm audit:architecture` runs, then it passes on the shipped tree and fails on each of the other three, naming the file and the proof. (refs §5.19)

### Lint refuses an assertion to a proof type

Given the shipped tree, whose lint-baseline.json accepts no assertion to a proof type, with one file added that holds `const home = raw as UsableHome`, when `pnpm lint` runs, then it fails on that line. (refs §5.20)

### The audit catches a proof in a persisted schema

Given the shipped tree, then that tree with a persisted schema module that imports the ClearedPlan type, when `pnpm audit:architecture` runs, then it passes on the shipped tree and fails on the other, naming the module and ClearedPlan. (refs §5.21)

## 9. Open questions

None.

## 9b. Arbitrated questions

### q-proof-shape — What shape does a proof take?

- brand-make — An Effect Brand over the checked value (UsableHome is a PhaxHome & Brand<"UsableHome">), its constructor a module-private make in the preflight's module — abandons: type-level unforgeability: an `as` still forges one, caught only by lint and the guard
- private-class — A class with a private constructor, built by a static preflight method on the class — abandons: the proof as the plain checked value: every reader unwraps it, the check must live inside the class body, and an `as` from an object with the same fields still forges it
- schema-decoded — A branded Schema the preflight decodes into after its check — abandons: unforgeability itself: the decoder checks shape, not the world, so anyone who can reach it builds a proof without the check, and a schema invites a persisted use

Recommendation: brand-make — All three fall to an assertion; only the brief's lint rule and guard close that gap, for every shape alike. Given that, the brand keeps the proof the checked value itself (existing pure functions over PhaxHome keep working on a UsableHome), follows the idiom phax already uses, and its constructor is a single module-private binding the guard can point at.

Decision: other — by operator (Rémy Loubradou), 2026-12-01
Why: A brand over the checked value (UsableHome = PhaxHome & Brand<"UsableHome">), minted in one place only: a library function definePreflight<P>() in src/app/proof.ts that takes the check (input -> Effect of the unbranded value, E, R) and returns the preflight (input -> Effect<P, E, R>), running the check first and branding its result with Brand.nominal<P>() afterwards. No module holds a proof constructor: a proof's module declares its type and calls definePreflight once (`export const checkPhaxHome = definePreflight<UsableHome>()((home) => ...)`). The order check-then-mint is written once, in definePreflight, and tested once. Abandons the per-module private make: a proof's module cannot mint outside its check even by mistake. The lint (typescript/no-unsafe-type-assertion) already refuses any `as` to a proof type, and no baseline entry may accept one; a lying type predicate (`x is UsableHome`) is the one escape left, closed by the type-escapes brief (docs/briefs/type-escapes.md). Advocate: The strongest case for brand-make: each proof's constructor stays private to its own module, so no shared minting function exists that another module could call with a check that checks nothing. Principles: C4, S2, S4, E0. Reversibility: costly. Revised: §4 Terminology, §5 Functional requirements, §6 Surface, §7 Non-goals, §8 Acceptance criteria, §10 Implementation-planning note.

### q-defence — May a use case run again the check its proof states (defence in depth), or does it trust the proof?

- trust — Trust the proof: a use case never re-runs a check its proof states; prepareRunBranch's clean-tree check goes — abandons: catching a world change between the preflight and the act: a tree dirtied in that window, inside one process, meets the act's own failure instead of the preflight's sentence
- rerun — Re-run: every use case re-runs its preflight on entry — abandons: one check per process: every check runs twice (as the shared set does today on a fresh run), and the proof becomes decoration the use case ignores
- act-precondition — Trust the proof, but keep a check that guards an irreversible act at the instant of acting (the clean tree before branch creation) — abandons: a rule the guard can hold mechanically: each kept re-check is a case-by-case judgement of what counts as part of the act

Recommendation: trust — A proof is an observation at an instant in this process, and the window between the fresh-run preflight and branch creation is that same process, before the run is named. Re-checking there is what made the shared set run twice; a resume, the case where the world really changed, is another process and rebuilds every proof. The loss is a rare race reported in the act's words rather than the preflight's.

Decision: trust — by operator (Rémy Loubradou), 2026-12-01
Why: Add a non-goal: a proof is not a transaction. It states nothing about the world at the instant of an act; an act that must hold its precondition at that instant does it with its own atomic primitive (the run lock, a git operation that refuses), and a race is reported in the act's words. Re-running a check just before an act does not close that window either. The phax acts that would need atomicity are outside this spec. Cite the non-redundancy principle (Meyer 1992, Applying Design by Contract: a condition is in the precondition or tested in the body, never both) as the ground of `trust`. Advocate: The strongest case for act-precondition: creating a branch from a dirty tree is the one moment where a cheap second look could spare the operator a confusing failure. Principles: S1, S4. Reversibility: cheap. Revised: none.

### q-guard-naming — How does the architectural guard name where each proof may be built?

- registry — A table in the guard: each proof's name and the one module allowed to build it, kept honest by checking that module still builds it — abandons: a migration that lands alone: each new proof waits on an operator edit to a protected file
- convention — A convention: proofs are declared in preflight modules under one folder, and a proof's constructor may be referenced only in the module that declares it — abandons: an explicit, reviewed list: any file placed in the folder may mint a new proof without the operator seeing it

Recommendation: registry — The guards are the operator's, and a new proof is exactly the moment the operator should see: one row per proof, one proof per migration, so the cost is one edit per plan, named in its planning note.

Decision: registry — by operator (Rémy Loubradou), 2026-12-01
Why: The registry names, for each proof type, the one module allowed to call definePreflight<ThatProof>, which calls it exactly once. The rules the spec names for the operator's guard: (1) Brand.nominal, Brand.make and Brand.check applied to a proof type appear only in src/app/proof.ts; (2) definePreflight<P> is called only in P's registered module, once; (3) no persisted schema names a proof type. The lint already refuses an `as` to a proof type. Advocate: The strongest case for convention: each migration lands alone, with no wait on an operator edit to a protected file. Principles: S1, E0. Reversibility: cheap. Revised: none.

### q-slot-value — How does the usable home reach the command's run?

- run-context — The program preflight slot returns a value the runner hands to run as it received it (a library gain with its conformance case) — abandons: the library's simplicity: a type parameter threads through Program, Command and RunContext
- rerun-in-run — The slot stays void and each command's run calls checkPhaxHome again to get its proof — abandons: one home check per call: the home is read twice, and the slot's check proves nothing the run uses
- drop-slot — Remove the program preflight; each command's run starts with the home check — abandons: the runner's order and rendering: the refusal no longer comes before the command's check and the notice, nor as one uniform env refusal line

Recommendation: run-context — It is the only option where the value checked is the value used, which is the defect this spec closes. The library stays ignorant of meaning: it carries an opaque value, as it already carries programEnv.

Decision: run-context — by operator (Rémy Loubradou), 2026-12-01
Why: It is the only option where the value checked is the value used, which is the defect this spec closes. The library stays ignorant of meaning: it carries an opaque value, as it already carries programEnv. Advocate: The strongest case for rerun-in-run: the command library stays as it is, with no type parameter threaded through Program, Command and RunContext, for the price of a second stat. Principles: S1, S4, C4. Reversibility: costly. Revised: none.

### q-run-placement — Where does the CLI call the run and resume preflights?

- in-run — At the top of the command's run, as today, now returning the proof the use case requires — abandons: the runner's ordering: check-before-run is held by the types, not by the library's slot
- check-slot — In the command's check slot, with a gain letting a check's refusal carry its own exit and its value reach run — abandons: the --json contract of run and resume: their preflight refusals move from declared error lines to refused lines, and the resume preview and 'already in review' answers, which are not refusals, cannot come from a check

Recommendation: in-run — The proof already makes skipping the preflight impossible, which is what the slot's ordering was for. Keeping the call in run keeps every refusal's line kind and lets resume answer a preview or 'already in review' before it clears the plan.

Decision: in-run — by operator (Rémy Loubradou), 2026-12-01
Why: Add the partition between the client and the supplier, in Design by Contract's words (Meyer 1992), to the terminology and as a requirement. Input validation: what the person or script gives at the system's boundary (arguments, flags, a terminal or --yes, a decoded variable), checked by the interface (the CLI's decode, guard and command check slots), refused as a refused line; the caller is not bound by a contract of code, so the boundary always checks. A use case's precondition: what the use case requires of its client, written in its signature as a proof type; the client (the CLI, the desktop app, a test) establishes it by calling the application's preflight, and the use case never tests it again (non-redundancy). A preflight's postcondition: what its proof states, observed at one instant in one process. An invariant: a property of phax's own state that every operation keeps (state transitions through src/domain/state.ts, no proof persisted), not something a preflight checks. Requirement: every check on the world is an application preflight returning a proof; no CLI definition contains one; the command's check slot holds input validation only. The inventory of §10 marks each check as input validation or a use case's precondition. The resume preview (the decision of where it would resume is the application's; printing it and stopping without --yes is the interface's) is split accordingly. Advocate: The strongest case for check-slot: the runner itself would order every check before run, so the ordering would be visible in one place for every command. Principles: S1, C1. Reversibility: cheap. Revised: none.

### q-resume-routing — When the routing table or provider catalog does not load on resume, does the resume refuse or fall back to the defaults?

- refuse — Refuse with the fresh run's text and exit 2 — abandons: resuming a run whose home routing file broke since it started without first repairing that file
- default-fallback — Keep falling back to the default routing and provider catalog — abandons: one checked world for the run's execution: a resumed phase may run on models the operator never configured, and the cleared plan states a routing nobody loaded

Recommendation: refuse — The cleared plan carries the routing it was checked against; a silent default makes that statement false. Repairing the file is the operator's one-line fix, and the refusal names it.

Decision: refuse — by operator (Rémy Loubradou), 2026-12-01
Why: The cleared plan carries the routing it was checked against; a silent default makes that statement false. Repairing the file is the operator's one-line fix, and the refusal names it. Advocate: The strongest case for default-fallback: an interrupted run can always be finished, even when a home file the run did not depend on much has broken since it started. Principles: S1, S3. Reversibility: cheap. Revised: none.

## 10. Implementation-planning note

Settled:

- Migration order, one per use case: (1) definePreflight and the usable home: checkPhaxHome returns it, the program preflight slot carries it to run, every home-reading app function requires it, and phaxHomeOfRun disappears; (2) the shared run preflight set returns a cleared plan and the run's execution requires it, running no preflight itself; (3) the fresh-run clearance and the resume preflight (resumable run, then the cleared plan from the next phase).
- A proof is a brand over the checked value, and definePreflight<P>() in src/app/proof.ts is the only mint: it takes the check (input to Effect of the unbranded value) and returns the preflight (input to Effect of P), running the check first and branding with Brand.nominal<P>() afterwards. No module holds a proof constructor: a proof's module declares its type and calls definePreflight once, as `export const checkPhaxHome = definePreflight<UsableHome>()((home) => ...)`. The order check-then-mint is written once and tested once.
- Inventory, input validation (the interface's): the decode of arguments, flags, stdin and variables, including an empty or relative PHAX_HOME and the form of --provider-priority and --hold; the phase guard; the terminal or --yes.
- Inventory, use case's preconditions (the application's preflights): the usable home; the configuration load; the ten checks of the shared set; before a fresh run, plan staleness, short-name match and validity, the declared gate profile, skill-edit consent over every phase, the routing load, the hold resolved against the plan, the clean tree; on resume, the run located, its status read, the resume decision, the recorded gate profile, the plan reread, --skip-acceptance against the run's state, the recorded hold and consent, the routing load. Later migrations: the 'Run … not found' and 'Phase … not found' checks of other use cases, and `phax artifact decide`'s binding of a verdicts document to its artifact, which stays in the check slot until then.
- Neither input validation nor a precondition: prepareRunBranch's second clean-tree check, which goes. Invariants (state transitions through src/domain/state.ts, no proof persisted) are kept by every operation and checked by no preflight.
- The ground of trusting a proof is Design by Contract's non-redundancy principle (Meyer 1992, Applying Design by Contract): a condition is in the precondition or tested in the body, never both.
- Resume preview: the decision of where the run would resume, 'already in review' included, is the application's; printing it and stopping without --yes is the interface's.
- What is checked only before a fresh run is named: plan staleness, short-name match and validity, the declared gate profile, skill-edit consent over every phase, the routing load, the hold from --hold, the clean tree. Only on resume: the run located, its status read, its recorded gate profile present and defined, the resume decision, the plan reread from the run folder, --skip-acceptance, the recorded hold and consent. Both: the shared set, from phase 0 or the next phase.
- What carries inside one process: the usable home from the program preflight to every preflight and use case of the call; on a fresh run, the cleared plan inside the fresh-run clearance to the run's execution; on resume, the resumable run's next phase into the shared set, whose cleared plan goes to the execution. Nothing carries across processes.
- The additions asked for in the notes on q-defence (a proof is not a transaction, the non-redundancy principle), q-guard-naming (the three guard rules) and q-run-placement (input validation, preconditions, the inventory's marks, the preview's split) are in this body; those verdicts follow the recommendation and so list no revised section of their own.

Left open:

- Proof names (UsableHome, ClearedPlan, FreshRunClearance, ResumableRun, LocatedRun) are indicative.
- Whether the slot's value appears on the run context under its own key or beside programEnv, and how a home-free command's run sees its absence.
- Whether the resume preflight is one app function or the located run and the resumable run are two, provided the resumable run is built only from a located run.

Constraints:

- No back-compat shims: a migrated use case stops taking the raw value; no overload or optional raw parameter remains.
- Proofs never reach a persisted schema; run-status.json, the registry and records are unchanged.
- The command library's slot change is a library gain with its conformance case and knows nothing of what the value means.
- Tests get a proof only by calling the real preflight with fake adapters; no test factory builds one.
- The checks the run and resume definitions make inline today move into the app's fresh-run and resume preflights; CLI definitions keep no business logic.
- Preflights never prompt: a refusal is a line and an exit code.
- The architectural guards are the operator's: each plan names the rules it needs and leaves the guard's code to the operator. The rules: (1) Brand.nominal, Brand.make and Brand.check applied to a proof type appear only in src/app/proof.ts; (2) definePreflight<P> is called only in P's registered module, once, the registry naming that module for each proof type; (3) no persisted schema names a proof type. Each plan names the module for each proof it adds.
- The lint (typescript/no-unsafe-type-assertion) already refuses an `as` to a proof type; no lint-baseline entry may accept one.
- docs/model-routing.md (or the resume documentation it links) gains the sentence that a resume refuses an unloadable routing configuration.

## 11. Docs page

None — The change is an internal contract between phax's CLI, app and tests; the one operator-visible change, a resume refusing an unloadable routing configuration, is a sentence in the existing routing documentation, named in the planning note's constraints.

## 12. Decision log

- 2026-12-01 q-proof-shape decided other — operator (Rémy Loubradou) — revised 6 sections
- 2026-12-01 q-defence decided trust — operator (Rémy Loubradou)
- 2026-12-01 q-guard-naming decided registry — operator (Rémy Loubradou)
- 2026-12-01 q-slot-value decided run-context — operator (Rémy Loubradou)
- 2026-12-01 q-run-placement decided in-run — operator (Rémy Loubradou)
- 2026-12-01 q-resume-routing decided refuse — operator (Rémy Loubradou)
