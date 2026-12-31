Write the phax spec `protected-path-exceptions`: the operator can let one phase of a run change a protected path,
by name, when that change is wanted. The exception is the operator's act, scoped to one phase and the paths it names,
and recorded with the phase; the run goes on from that phase without being restarted.

## Why

`protected-paths` made every path of `phax.json`'s `protectedPaths` the operator's: no phase may create, change,
delete or rename one, and a phase that does fails its gate. It names one route for a change the operator wants: make
it on the base branch and start a new run. Its out-of-scope list left "a route to change a protected file while a
phase is paused" for later.

A held run of 2026-11-11, fourteen phases with holds, hit that gap at its eighth phase. The plan moved a test helper
into a folder of its own and split a place of the project's standard in two. A conformance script, protected, checks
that every test file sits in that place and reads only the folder's top level, so it refused the new layout. The
phase's agent fixed the script, which was the right change, and the gate refused the phase: protected paths changed.
The operator agreed with the change. What phax offered:

- **Start a new run** from a base branch carrying the change: redo seven committed and reviewed phases, their holds'
  corrections included.
- **Keep the run**: land the change on the base branch in a pull request, rebase the phase's branch onto it, then
  rewrite the phase's `base` in `status.json` by hand, since the check compares the worktree with the base recorded
  when the phase started (`readPhaseBase`, `src/app/phaseStatusUpdates.ts`; `checkProtectedPaths`,
  `src/app/protectedPathsCheck.ts`), never with the branch. The records of the earlier phases then name commits that
  the run's pull request no longer contains.

The operator took the second, with a hand edit of a run file. Neither route is one phax names or records.

A second run, `bounded-test-spawns` (2026-11-21, twelve phases), needed the same hand edit at its tenth phase. The
phase moved the last test that spawned `vibe` onto the bounded spawn. knip finds the binaries a test runs only in
`spawnSync`-style calls, so `knip.json`'s `"ignoreBinaries": ["vibe"]` became an unused entry, and with
`treatConfigHintsAsErrors` on, `pnpm knip` failed the gate. The fix is one line removed from `knip.json`, which is
protected. The gate ran out of attempts; the operator committed that line on the phase's branch as their own change,
rewrote the phase's `base` in `status.json` to that commit, and resumed. The exception would have taken one resume.
The case also shows a change a phase cannot foresee: no plan names `knip.json`, so the lint finding below would not
have seen it.

A third run, `plan-gate-profile` (2026-11-26, eight phases), hit it twice at its sixth phase, each time because the
phase removed debt. It deleted a function and its tests, as its plan said: `lint-baseline.json` then accepted more
`no-unsafe-type-assertion` diagnostics than the code had, and `knip-baseline.json` an unused export that no longer
existed. Both checks fail when the baseline accepts more than the code has ("the baseline only shrinks"), and the
prune that fixes it (`pnpm lint --prune`, `pnpm knip --prune`) is the operator's, on a protected file. The operator
lifted each file from `protectedPaths` in a pull request of its own (#267, #270), pruned in the phase's worktree,
resumed, checked before the merge that each diff only lowered or dropped entries, and restored the protection
afterwards (#272): three pull requests on `main` for two lines of debt that went away. Unlike the first two cases, the
change is mechanical and its direction is checkable, so the spec may weigh a narrower answer for baselines (a prune
that only lowers counts is let through and shown at review) beside the exception.

A fourth case, on a private project (measured 2026-12-31), gives the cost of the first route. A phase needed a change
to a protected file, the change was made on the base branch, and the run restarted: six finished phases were redone,
which took 1 h 46.

## What phax has today, to read first

- `docs/security.md`, "Protected paths"; the archived brief `docs/briefs/archive/protected-paths.md`.
- The check and where it runs: each gate attempt (`src/app/fixLoop.ts`), the commit-only resume and a held phase's
  re-entry (`src/app/executePlan.ts`), after the handoff turn (`src/app/handoffGeneration.ts`). A stop's close is not
  checked: at a hold or an interactive stop, a person's correction may already change a protected path. The gap is a
  phase whose gate needs the change before it can reach its stop.
- The phase's posture in `security.json` (`protectedPaths`, per provider `enforced`, `partial`, `commit-check-only`)
  and the native rules each provider receives.
- `phax resume`'s per-invocation flags scoped to the phase it restarts at, `--skip-acceptance` the model: it applies
  only to that phase and only in that invocation, and is recorded in the phase's `gate-attribution.json`.
- The skill edit grants (`--allow-skill-edits`): a path opened file by file, refused on a protected path before the
  run is named.

## The direction (the operator's, 2026-11-12)

1. **An exception, not a looser list.** `protectedPaths` stays in `phax.json` only, unchanged. What changes is that
   the operator can grant, for one phase, the change of paths it names.
2. **Granted when the phase is resumed**: the operator re-runs the phase saying which protected paths it may change.
   A plan cannot grant itself one, and neither can an agent: the phase guard already refuses phax's state commands
   inside a phase.
3. **Recorded.** The phase's records say which paths were excepted, by whom and when, and the change shows in the
   run's pull request like any other.
4. **Seen before the run.** `phax plans lint` already reads `phax.json` (the assignment bounds) and probes the paths
   each phase names, yet says nothing when a phase plans to create, change, delete or rename a protected path: the
   phase is planned to fail its gate, and that shows only once the run reaches it. Lint says so before the run starts,
   naming the phase, the path and the glob that protects it. The operator then knows which phase will need an
   exception at its resume, or makes the change on the base branch first. The lint grants nothing.

## What the spec must cover

- **The surface**: the resume flag (or its alternative), what it names (exact paths or globs from the list), and its
  refusals: a path not protected, a phase that is not the one resumed, a run not paused on a protected-path failure.
- **What the exception lifts**: the check at the gate, at the commit and after the handoff turn, for those paths in
  that phase; whether the providers' native deny rules are dropped for them in that phase's sessions or the fix loop
  only is told the change is allowed.
- **Later phases**: whether a later phase may change the excepted path again (recommended: no, the exception is the
  phase's).
- **Recording**: where it lives (`security.json`, `gate-attribution.json`), its version bump, and how the final report
  and the pull request body show it.
- **The lint finding**: what it matches (each phase's file entries against the globs, the loaded `phax.json`
  included), its level, and its wording, which names the two routes (an exception at that phase's resume, or the
  change on the base branch first).
- **The documentation to touch when it ships**: `docs/security.md`, "Protected paths"; and
  https://phax.run/compare/agentic-practices/, a page of the marketing site that is edited outside this repository,
  whose row "Files only a person may change" gains the exception and the lint finding, and whose
  row "The agent never edits what judges its work" says what the finding covers (a phase planning
  a protected file) and what stays an idea (a phase planning both a file and its own test), with its "last checked"
  line moved to the version that ships it.
- **The lint finding's level, to weigh in §9**: an error refuses a plan whose change the operator wants, so the plan
  must be rewritten or the change made on the base branch first; a warning lets the run start, the phase fail at its
  gate and the operator grant the exception at its resume. Recommended: a warning, since the exception is granted at
  the resume and a plan cannot grant one.
- **The alternative to weigh in §9**: `phax rebase <run>` moving the run's remaining phases onto a base branch that now
  carries the change, rewriting the recorded bases. It keeps the change off the run's branch, at the cost of records
  that name commits the pull request no longer holds.

## Out of scope

- An exception declared in the plan or in any configuration file.
- Changing `protectedPaths` itself, or what a protected file means.
- Exceptions for paths outside the worktree.

## Constraints

- Additive: a run that grants no exception sees no change in behaviour, argv, prompts or output, and a plan that
  names no protected path gets no new finding.
- Keep the spec short, with only genuine §9 questions, each with its options, what each abandons and a recommended
  default.

Output: your final message is the spec document JSON and nothing else — no sentence before or after it, no code fence.
