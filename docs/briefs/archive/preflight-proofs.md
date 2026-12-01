# Brief — a use case's preflight returns the proof its execution requires

Status: landed 2026-12-01 (#289); spec and plan completed. Owner: roadmap session.

## Why

Checks that touch the world (the disk, git, the registry, the provider catalog) run in several
shapes today, and nothing makes a caller run them:

- the command library's per-command `check` (`src/cli/commandLibrary/contract/command.ts`): an
  Effect over the decoded input, with the command's services, run after decoding and before
  `run`, refusing as a `refused` line. One command uses it: `phax artifact decide`;
- the program's `guard` (`src/cli/definitions/program.ts`): synchronous and pure, before any
  decode, so it cannot use a port; the PHAX_HOME directory check reads the disk there;
- app-level preflights: `src/app/runPreflight.ts` (models, security, assignments, hold,
  acceptance, records sync), run by `phax run` before naming the run and again by `executePlan`
  on resume;
- checks at the top of a use case's `run` ("Run … not found", a missing worktree).

A use case called from another client (the planned desktop app, a test calling it directly) can
skip any of them. The CLI is the only thing that orders them, and only by convention.

## The idea

Split by layer:

- **The CLI decides when and how.** The command library gives a preflight slot (the per-command
  `check`, and a program-level one, see env-at-the-boundary), fixes the order (decode, program
  preflight, command preflight, run) and renders a refusal.
- **App decides what.** Each use case exposes its preflight as an app function over ports. The
  CLI slot only calls it.
- **The preflight returns a proof, and the use case requires it.** `checkPhaxHome(home)` returns a
  `UsableHome`; every use case that needs the home takes a `UsableHome`, not a path. Calling the
  use case without running its preflight does not compile, for the CLI, the desktop app and
  tests alike.

## Conditions

1. **A proof cannot be forged.** A branded type falls to an `as`. The proof is built only in its
   preflight's module (a module-private constructor), and an architectural guard forbids building
   it anywhere else; the lint baseline already refuses unsafe assertions.
2. **A proof lives for one process and is never persisted.** It is an observation at an instant.
   A resumed run is another process, so it runs the preflight again: what `executePlan` does by
   convention today becomes what the types require.
3. **Tests get a proof through the real preflight with fake adapters**, never through a test
   factory, so they exercise the check.

## What to settle

- The inventory: every world-touching check phax runs today, its use case, and the proof it
  would return (`UsableHome`, a located run, a resolved plan's models, a clean git state, …).
- The proof's shape: a class with a private constructor, an Effect `Brand` behind a module-private
  `make`, or a schema-decoded value; how the guard names where each proof may be built.
- Whether a use case may also re-run its own preflight (defence in depth) or trusts the proof.
- How `run`/`resume`'s preflight set (`runPreflight.ts`) splits: what is checked before the run is
  named, what only on resume, and which proofs carry from one to the other inside one process.
- The order: one migration per use case, starting with the home (env-at-the-boundary), then the
  run preflight set.

## Constraints

- No back-compat shims: a use case that takes a proof stops taking the raw value.
- Proofs never reach a persisted schema.
- The command library's slots stay library gains with their conformance cases; the library knows
  nothing of the proofs' meaning.
- The architectural guards are the operator's to write; the spec names the rules they need.
