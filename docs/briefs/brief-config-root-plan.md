Write the phax plan "Brief config root" for the approved spec `docs/specs/2612221345-brief-config-root.md`. It is
the spec's only plan, so it carries `completes-spec: true`.

Read the whole spec, including its sidecar, and its brief `docs/briefs/brief-config-root.md`. The following points
are settled, so do not reopen them:

- **The operator's three verdicts of 2026-12-22 in §9b.** q-root-source is `run-record`: inside a phase worktree,
  the trusted main checkout is the one the run recorded when it started, reached through the worktree's location
  under the state root, and never through git discovery, `.phax-context` or the environment. q-older-runs is
  `refuse`, and q-bare-fallback is `keep-fallback`.
- **Everything §10 lists as settled**, **§10's constraints**, and **the non-goals of §7**. F3 and F6 are in scope.
  SEC-01 and `PHAX_HOME` are not. No phase edits `NEXT_STEPS.md`.

This plan takes every requirement of §5, every surface of §6 and every criterion of §8, together with the §11 docs
page. Read the code that §1 names on today's main before you decide anything, because `small-fixes-0-52`,
`run-robustness` and `security-small-fixes` merged after the spec was written. In particular,
`security-small-fixes` added a rooted git layer and `makeStateRootedFileSystemLayer`, and gave the state root
private modes, so reuse what is there. Then settle the following points, and record each one in
`## Technical arbitrations`:

1. **The recorded field.** Say what it is called, which persisted file holds it (the run's status, its config
   snapshot, or another file under the state root), and who writes it at run start. Say which persisted formats
   change as a result. A format whose schema changes gets its `next` snapshot and its behaviour-corpus cases
   updated in the phase that changes it, because the coverage test checks them at the gate. Say whether any
   published JSON schema changes, and whether `phax ls --json` or `phax status --json` shows the field.
2. **How a run without the field is refused.** The field is required, so a run state written by 0.51.x no longer
   decodes. Say how `phax brief` and `phax architecture` still reach the refusal of §5.8 that names the run and
   its remedy, and how this fits the refusals that `src/app/resume.ts` and `src/app/resolveRunInfo.ts` already
   give for runs of an earlier release. Say what every other command does with such a run.
3. **The location check.** Say which port and which module decide that a directory lies inside a phase worktree,
   and how they get the run key and the phase id from the path. The check must resolve symbolic links on both the
   invocation directory and the state root, because on macOS a temporary directory under `/var` resolves to
   `/private/var`. Say how it treats a case-insensitive file system, and how it handles a path that only looks
   like a phase worktree, such as `<state root>/worktrees/<key>` itself or a key with no run.
4. **Where `brief` and `architecture` take their roots.** Say which use case now returns the configuration root
   and the provider root, so that `src/cli/definitions/brief.ts` and `architecture.ts` stay thin, and how §5.10
   leaves today's discovery untouched outside the worktrees directory. Say how §5.9 checks that the recorded path
   is still a main checkout without running git in a directory the agent wrote.
5. **enter-phase and the phase guard.** Say how `phax enter-phase` on another project's run gets the rooted git
   layer from the recorded checkout (§5.11), and which commands the location-based phase guard of §5.12 refuses.
   It should refuse the same set as today.
6. **`reviewEntry`.** §10 leaves open whether the review entry's project lookup also moves to the run record.
   Check whether a rewritten `.git` pointer reaches it, and fold it in only if the change is small. Say which you
   chose and why.

## Order and phases

Split the work by the surface it ships, and keep each phase small enough for one agent turn. For example: the run
record and the location check, then `phax brief` and `phax architecture` with their three refusals, then
`enter-phase` and the phase guard. Put `docs/security.md` (§11), the `docs/architecture-provider.md` paragraph and
the `docs/upgrading.md` entry under 0.52.0 in the phase that ships the last of their changes, or in a closing docs
phase. Every help string or refusal that changes follows the write-docs skill.

Each acceptance phase must apply what the last two runs taught:

- A frozen acceptance test can be fixed only by restarting the run, so before the commit the phase removes its
  markers locally, confirms that each test fails for the reason its criterion names, and then restores the
  markers. The handoff records each observed failure.
- A frozen test drives phax the way phax drives itself. The audit replay writes its fake repository with file
  writes only and asserts on the payload's marker file. A test that needs a run builds the run's state the way
  `phax run` writes it, and a test whose oracle depends on the disk reads the disk after the action.
- Tests start child processes only through `tests/helpers/boundedSpawn.ts`, never `execFileSync`, and every
  refusal test checks the exit code as well as the text.
- A message that names a path names it as phax resolved it, so a golden test builds the expected path from the
  test's resolved roots instead of a literal.
- Under `noUncheckedIndexedAccess`, use an explicit `if (x === undefined) throw` guard rather than `!`, which
  oxlint reports.
- A type or export that only a fake or a test uses is reported by knip's production mode. Put it where its user
  is, or let the port own it from the start.

## Constraints

- **Phase models.** Run the phases on models that phax 0.51.0's catalog knows, which are `claude-sonnet-5-5` and
  `claude-opus-5-5`. The run-start preflight checks phases against the installed binary, and 0.51.0 does not know
  `claude-sonnet-5-6`, although the repository's planning skill now recommends it. Write an
  `**Assignment reason:**` line on each phase that says so, so that the dev binary's `plans lint` does not warn.
- **Guard lifts.** Follow the `guard-lifts` skill. If no phase adds a format id, brings a new `src/` module into
  the schemas package closure, or adds a module that `USER_HOME_ALLOWLIST`, `IDENTITY_FS_LAYER_ALLOWLIST` or
  another exact allowlist of `tests/unit/architecturalGuards*.test.ts` would refuse, say so in a `## Guard lifts`
  section of the preamble. Otherwise list there the exact entries that the operator merges on main before
  `phax run`, and the restore that follows the merge. Prefer a design that needs no lift. No phase edits a
  protected path.
- **Commands.** Every command a phase's instructions name must be allowed by the plan's Required commands,
  `security.agentCommands` or the `standard` gate profile, because the run grants nothing else. In particular, no
  phase runs `git rm` or `git mv` unless Required commands lists it, and no phase runs the real `phax brief` or
  `phax architecture` outside a test.
- **Tests.** Every acceptance test is hermetic: HOME, the phax home, `GIT_CONFIG_GLOBAL` and `GIT_CONFIG_NOSYSTEM`
  point into a temporary directory, and no test reads a real `~/.phax`, `~/.claude`, `~/.codex` or `~/.vibe`, or
  the global git config. The brief and architecture providers are stub scripts in the temporary directory.
- **Gate.** The plan must pass `phax plans lint`. The `standard` gate profile verifies every phase, and
  `phax.json` must allow every command that a phase names. Run `pnpm gen:usage-spec` and `pnpm docs:cli` in each
  phase that changes a help string.
