Write the phax plan "Run robustness" for the approved spec `docs/specs/2612221336-run-robustness.md`. It is the
spec's only plan, so it carries `completes-spec: true`.

Read the whole spec, including its sidecar, and its brief `docs/briefs/run-robustness.md`. The following points
are settled, so do not reopen them:

- **The operator's verdicts of 2026-12-22 in §9b.** The first is q-approve-scope `intrinsic`: approval refuses
  only the plan-intrinsic lint errors that §4 defines. The second is q-dirty-after-commit `name-and-stop`: cleanup
  stops on a dirty worktree, naming each path and the restore-then-resume recovery. The third is q-sed-backups
  `prompt-rule`: one line in the phase prompt's execution rules, and no refusal at commit.
- **Everything §10 lists as settled**, **§10's constraints**, and **the non-goals of §7**. Fix 5 is already done
  and gets no phase.

This plan takes every requirement of §5, every surface of §6 and every criterion of §8, together with the §11 docs
page. Read the code that §1 names on today's main before you decide anything, because `small-fixes-0-52` merged
after the spec was written. Then settle the following points, and record each one in `## Technical arbitrations`:

1. **How the new failure enters the state machine.** Either a new event and reducer case, or an existing failure
   event with a new reason. Say whether the run-status or phase-status format changes. If it does, the phase that
   changes it updates the format's `next` snapshot, which the coverage test that `small-fixes-0-52` added checks
   at the gate.
2. **The exit code of the new failure.** §8 asks for a code other than 0 and 9, and the §6 sample shows 1. Reuse
   an existing code unless a new one is needed, and say why.
3. **Where the plan-intrinsic subset is computed.** Approval must not read phax.json beyond its `code` key, the
   phax home or the working tree, and it must never spawn the plan auditor. Name the function that approval and
   `phax plans lint` share, so that the two cannot word an error differently.
4. **How the commands warning finds a command span** in a phase's Detailed instructions, and how it reuses the run
   preflight's coverage rule rather than copying it.
5. **How the cleanup failure reads the dirty paths and their kinds** through the git port. Say whether the port
   gains an operation.

## Order and phases

Split the work by the surface it ships, and keep each phase small enough for one agent turn. Put the state-machine
change of fixes 1 and 5.5–5.6 ahead of the CLI and resume wording that depends on it. Write the acceptance tests of
§8 first in each phase. The `docs/upgrading.md` entry under 0.52.0 lands in the phase that ships the last of its
three changes, or in a closing docs phase. Every help string that changes (`phax plans lint`,
`phax artifact approve`, `phax reset-phase`) follows the write-docs skill.

## Constraints

- **Phase models.** Run the phases on models that phax 0.51.0's catalog knows, which are `claude-sonnet-5-5` and
  `claude-opus-5-5`. The run-start preflight checks phases against the installed binary, and 0.51.0 does not know
  `claude-sonnet-5-6`, although the repository's planning skill now recommends it. Write an
  `**Assignment reason:**` line on each phase that says so, so that the dev binary's `plans lint` does not warn.
- **Guard lifts.** Follow the `guard-lifts` skill. If no phase adds a format id or brings a new `src/` module into
  the schemas package closure, say so in a `## Guard lifts` section of the preamble. Otherwise list there the
  exact entries that the operator merges on main before `phax run`, and the restore that follows the merge. No
  phase edits a protected path.
- **Commands.** Every command a phase's instructions name must be allowed by the plan's Required commands,
  `security.agentCommands` or the `standard` gate profile, because the run grants nothing else. In particular,
  no phase runs `git rm` or `git mv` unless Required commands lists it.
- **Tests.** No test reads a real `~/.phax`, `~/.claude`, `~/.codex` or `~/.vibe`, or the global git config. The
  cleanup and no-change tests build their git repositories in a temporary directory.
- **Gate.** The plan must pass `phax plans lint`. The `standard` gate profile verifies every phase, and
  `phax.json` must allow every command that a phase names. Run `pnpm gen:usage-spec` and `pnpm docs:cli` in each
  phase that changes a help string.
