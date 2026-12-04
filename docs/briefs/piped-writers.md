Write the phax spec `piped-writers` when the operator asks for it: a protected writer whose tool reads another tool's
report on stdin. phax runs every gate and before-gate command without a shell, so `oxlint -f json . | holdline oxlint
prune` cannot be a step today, and the routes around it each cost a protection. Raised on 2026-12-04, while planning
holdline as phax's baseline writer (holdline's ROADMAP: "phax uses holdline").

## Read first

- `docs/gate-profiles.md`, "Before-gate steps and protected writers": `beforeGate`, `protectedWrites`, `runsFrom`,
  `command` as a string or a list, the step commits.
- `src/app/beforeGate.ts` (header) and `src/domain/gate/commandWords.ts`: a step's command is split on whitespace and
  run through the Shell port with no shell, stdin not connected; a gate step's stdin is the gate request or nothing
  (`src/app/gates.ts`).
- holdline's brief `phax-protected-writer` (`lbdremy/holdline`, `docs/briefs/phax-protected-writer.md`): the same
  problem from holdline's side, with its `runsFrom` question.

## Why

holdline is a pipe: it never runs Oxlint or Knip, it reads their JSON report on stdin
(`{ oxlint -f json . || true; } | holdline oxlint prune`), so a project keeps its own flags and holdline follows the
tool's format, not its command line. Its `prune` is meant to be the protected writer of `oxlint-baseline.json` in a
phax run: it lowers the baseline from the phase base (`git show HEAD:<path>`, as `gate-profiles.md` advises) and
always exits 0.

phax cannot run it. A before-gate command has no shell, so no `|`, and no stdin. The routes that work today:

- **A package script** (`"prune-lint": "oxlint -f json . | holdline oxlint prune"`, the step running
  `pnpm prune-lint`): pnpm runs scripts in a shell. But `runsFrom` must then name `package.json`, which protects
  every script and every dependency: the agent may not add one.
- **A tracked wrapper script** (`tools/prune-lint.sh`, named in `runsFrom`): it protects the script, not the tools it
  starts, which live in `node_modules`, untracked. Every project writes and keeps one.
- **holdline spawns the tool itself** (`holdline oxlint prune -- oxlint -f json .`): no pipe needed, but holdline
  becomes the wrapper its product brief refuses, and still lives in `node_modules`.

A gate step that only reads (`holdline oxlint check`) has the same limit, but a package script costs it nothing: a
gate step declares no `runsFrom`.

## The direction (to settle in the spec)

- **phax pipes, without a shell.** A step may name the command whose standard output phax connects to its command's
  standard input, both split and spawned as today, no shell in between: a `stdinFrom` key, or a list element that is
  itself a list of commands (`[["oxlint", "-f", "json", "."], ["holdline", "oxlint", "prune"]]`). No quoting, no
  redirection, no other shell syntax comes with it.
- **Whose exit decides.** The consumer's, as a pipe without `pipefail` does: the producer exits 1 when it finds
  something (Oxlint does), which is not a failure of the step. A producer that cannot be spawned, or dies by a signal,
  fails the step. Its stderr goes to the step's log.
- **What `runsFrom` names** when both commands come from `node_modules`: the lockfile (it pins their versions and
  integrity, at the cost of every dependency change), nothing (a writer whose code is outside the worktree, declared
  as such), or a pinned package command (`pnpm dlx holdline@<exact>`). holdline's brief raises the same question;
  phax decides what it accepts.

## What the spec must cover

- The configuration key or shape, at load time: refused in `phax.local.json` and `~/.phax/config.json` as the
  writer's keys are, a producer spelled like a placeholder or empty refused.
- The producer's place in the step's log and in the step commit's trailers.
- Whether a gate step (`steps`) gets the same key, so a project needs no package script to check either.
- The limit to state: a pipe phax builds opens no shell; the protection of what runs from `node_modules` is the
  lockfile's or nobody's, as for every gate command today.

## Out of scope

- holdline's own command line (whether it spawns the tool, a `--report <file>` flag): holdline's
  `phax-protected-writer` spec.
- Loosening a baseline from a plan's declaration: `gate-tolerances-loosening`.
