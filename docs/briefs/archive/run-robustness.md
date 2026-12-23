Write the phax spec `run-robustness`: seven small fixes to what a phase agent meets during a run, so that a run
stops where it should, says why, and is not lost to a mistake that phax could have caught before the turn. Each fix
already has a direction in NEXT_STEPS §"Small follow-ups", where it was found. The spec turns each one into
requirements and acceptance criteria. It asks a question in §9 only when two directions are both viable.

## Why

The operator plans to run a series of runs over the 2026-12-23 to 2027-01-04 holidays without watching them. Each
fix below cost a past run a restart, a manual recovery or a false deviation. Before writing a requirement, check
each item against the current code, because some may have changed since they were found. Drop an item that is
already fixed and say so in the spec.

## The fixes

1. **A blocked phase is skipped.** On `remove-the-effect-4-migration-tooling` (2026-11-10), the phase-02 agent could
   not run `git rm`, which was not a granted command, so it stopped and asked for approval. phax paused the run as
   "produced no changes", and `phax resume --yes` then skipped the phase and started the next one. Because
   `phax reset-phase` refuses a skipped phase, the only way back was to archive, prune and start the run again. A
   phase that planned file changes and made none should fail instead of being skipped, and `reset-phase` should
   accept a skipped phase.
2. **`plans lint` misses commands named only in a phase's instructions.** The same plan told phase-02 to run
   `git rm -r` and phase-03 to run `git mv`, but it listed only `pnpm exec tsx` under Required commands, and the
   lint's commands check reads that section alone. The lint should warn about a backticked command in Detailed
   instructions that neither Required commands, `security.agentCommands` nor the gate profile allows.
3. **`plans lint` does not warn about a planned edit of a protected path.** A plan that lists a protected file
   under "Planned files to edit" is caught only at the gate or by the provider's own refusal, after the agent has
   spent its turn. The lint should warn when a planned file matches `protectedPaths`. The spec of `protected-paths`
   left this out on purpose, and `docs/briefs/protected-path-exceptions.md` (item 4) asks for the same check.
4. **`phax artifact approve` approves a plan that `plans lint` refuses.** A plan whose slug differs from its spec's
   slug is approved, and since #164 so is a plan with a malformed test line, which `phax run` and
   `phax plans status` then refuse. Approval should refuse what the lint reports as an error.
5. **A phase agent commits phax's own `.gitignore` line.** In a fresh repository phax appends `.phax-context/` to
   the worktree's `.gitignore`. When the phase-01 agent committed that edit, the PR body counted it as an unplanned
   deviation. phax should write the rule where it is not part of the phase's diff, such as `.git/info/exclude`, or
   leave it out of the reconciliation.
6. **A worktree left dirty after the phase commit blocks cleanup.** In `headless-code-review`, phase-01's agent
   deleted a file after its commit without committing the deletion. The cleanup then refused the dirty worktree and
   the phase failed. The failure should name the dirty paths and the way to recover (`git checkout`, then
   `phax resume`), or phax should commit or restore after the handoff turn.
7. **Phase agents on macOS leave `-E` backups from `sed -i -E`.** BSD `sed` reads `-E` as the backup suffix, so
   `sed -i -E …` writes `<file>-E` beside each edited file, and one was committed in `headless-code-review`
   phase-01. Either the phase prompt tells agents to edit with their file tools, or the reconciliation refuses
   `*-E` files.

## What the spec must cover

- For fix 1, which states a phase that planned changes and made none reaches, how `phax resume` and
  `phax reset-phase` treat it, and what `docs/upgrading.md` says about the change.
- For fixes 2 and 3, the lint's finding kind and severity. Both are warnings unless the spec argues otherwise,
  because a lint error stops approval once fix 4 lands.
- For fix 4, the refusal's text and remedy, and which lint errors approval checks.
- The surfaces each fix shows at (`phax plans lint`, `phax artifact approve`, `phax resume`, the PR body), so that
  the plan can write acceptance tests first.

## Out of scope

- `protected-path-exceptions` and `watched-paths`. Fix 3 only warns, and it grants nothing.
- Any change to what the gate runs.
