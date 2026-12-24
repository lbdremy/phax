Write the phax plan "Security small fixes" for the approved spec `docs/specs/2612221342-security-small-fixes.md`. It
is the spec's only plan, so it carries `completes-spec: true`.

Read the whole spec, including its sidecar, and its brief `docs/briefs/security-small-fixes.md`. The following
points are settled, so do not reopen them:

- **The operator's four verdicts of 2026-12-22 in §9b.** q-lock-identity is `start-time`, and a probe that fails
  counts the lock as active. q-vibe-prompt is `in-scope-if-supported`, and the installed Vibe 3.2.7 accepts both
  `--prompt-file <PATH>` and a prompt on stdin, so the prompt leaves argv in this run; no phase runs the real Vibe
  to find this out again. q-state-upgrade is `on-open`, and q-mcp-claude-relative is `always-absolute`.
- **Everything §10 lists as settled**, **§10's constraints**, and **the non-goals of §7**. In particular, no phase
  edits `NEXT_STEPS.md`, and `--json` output is never stripped.

This plan takes every requirement of §5, every surface of §6 and every criterion of §8, together with the §11 docs
page. Read the code that §1 names on today's main before you decide anything, because `small-fixes-0-52` and
`run-robustness` merged after the spec was written, and lines have moved. Then settle the following points, and
record each one in `## Technical arbitrations`:

1. **The process start-time probe.** Say which port gains the operation, how the macOS and Linux readings are
   taken, what the lock file's new field names are, and how a probe that fails reaches the "active" answer. The
   tests use a fake probe and never read a real process table beyond the test's own pid.
2. **How the skill-edit hook reads its input and compares paths.** The hook must not depend on a tool that a
   default macOS or Linux install lacks, such as `jq`. Name what runs the check, and say how a granted path that is
   a directory is refused.
3. **How files and directories get their modes.** Say whether the fs port gains a mode argument or an operation,
   and where the on-open tightening of §5.12 runs, so that no fs call lands in `app/`, `domain/` or `cli/`. Check
   whether the test pool lets a test set the umask, and if it does not, say how the 0700 and 0600 test is made
   independent of the umask.
4. **The maximum length of each agent text field** that §5.18 caps, and which persisted formats change as a
   result. A format whose schema changes gets its `next` snapshot updated in the phase that changes it, because the
   coverage test that `small-fixes-0-52` added checks it at the gate. Say whether any published JSON schema changes.
5. **Whether `npm-pack.json` is read by a check or no longer written.**
6. **How the linear-time tests stay reliable on a loaded machine.** §8 asks for a 100 ms ceiling at 200k and a
   ratio of about three. The gates of the last run timed out while the machine had a load average of about 55, so
   say how each test keeps to §8's numbers without failing under load, for example by taking the best of several
   runs.
7. **The named unfiltered choice of §5.27.** Say what it is called, and list each `resolveModel` call site with
   the filter it passes after the change.

## Order and phases

Split the work by the surface it ships, and keep each phase small enough for one agent turn. Group the fifteen
fixes so that each acceptance phase freezes the criteria of one surface, and each passing phase makes them pass:
for example the lock, the skill-edit hook, the state modes and Vibe's prompt, the text output and the regexes,
the audit toolkit, publish and the rooted git layer, and the routing, MCP and Vibe-profile residuals. Put the
documentation of §5.31 and §5.32, the §11 page and the `docs/upgrading.md` entry under 0.52.0 in the phase that
ships the last of their changes, or in a closing docs phase. Every help string or refusal that changes follows the
write-docs skill.

Each acceptance phase must apply what `run-robustness` taught:

- A frozen acceptance test can be fixed only by restarting the run, so before the commit the phase removes its
  markers locally, confirms that each test fails for the reason its criterion names, and then restores the
  markers. The handoff records each observed failure.
- A frozen test drives phax the way phax drives itself. A test that resumes a run passes the start index that
  `inspectResumeOnDisk` gives, and a test whose oracle depends on the disk reads the disk after the action.
- Tests start child processes only through `tests/helpers/boundedSpawn.ts`, never `execFileSync`.
- Under `noUncheckedIndexedAccess`, use an explicit `if (x === undefined) throw` guard rather than `!`, which
  oxlint reports.

## Constraints

- **Phase models.** Run the phases on models that phax 0.51.0's catalog knows, which are `claude-sonnet-5-5` and
  `claude-opus-5-5`. The run-start preflight checks phases against the installed binary, and 0.51.0 does not know
  `claude-sonnet-5-6`, although the repository's planning skill now recommends it. Write an
  `**Assignment reason:**` line on each phase that says so, so that the dev binary's `plans lint` does not warn.
- **Guard lifts.** Follow the `guard-lifts` skill. If no phase adds a format id or brings a new `src/` module into
  the schemas package closure, say so in a `## Guard lifts` section of the preamble. Otherwise list there the
  exact entries that the operator merges on main before `phax run`, and the restore that follows the merge. Prefer
  a design that needs no lift. No phase edits a protected path.
- **Audit toolkit.** Changes stay in `scripts/security/`. The tests put stub tools on `PATH` in a temporary
  directory and give the script an explicit environment, so that no test runs the real semgrep, gitleaks,
  osv-scanner or npm audit, reads a token, or reaches the network. No phase runs `run-audit.sh` outside a test.
- **Commands.** Every command a phase's instructions name must be allowed by the plan's Required commands,
  `security.agentCommands` or the `standard` gate profile, because the run grants nothing else. In particular,
  no phase runs `git rm` or `git mv` unless Required commands lists it.
- **Tests.** No test reads a real `~/.phax`, `~/.claude`, `~/.codex` or `~/.vibe`, or the global git config. The
  Vibe tests use a fake Vibe home, and the lock, mode, publish and `finding post` tests build their state in a
  temporary directory.
- **Gate.** The plan must pass `phax plans lint`. The `standard` gate profile verifies every phase, and
  `phax.json` must allow every command that a phase names. Run `pnpm gen:usage-spec` and `pnpm docs:cli` in each
  phase that changes a help string.
