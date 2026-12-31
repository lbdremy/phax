# agent-checks

Let an agent check its own work before the gate does, and say so when a project does not allow it. Asked by the
operator on 2026-12-31, from a measure of phax against direct work. Small: a plan with no spec, or a `phax do` task.

## Why

Measured on 2026-12-31 on one private project (TypeScript and Rust, strict lints, `secure` mode, Claude Code): 13
`phax do` runs, one 11-phase run and the first phases of a second one, against an agent working directly with the
operator. The tasks differ, so these are orders of magnitude.

- On large phases phax is as fast as direct work: 139 changed lines a minute over six phases, setup, gate and handoff
  included, against 134 and 143 for two comparable direct changes. Setup and handoff take about 5% of the time.
- `phax do` runs are slower, at 53 lines a minute. Of their 79 minutes, the agent's first turn took 44, the gates 14.5
  and the fix turns 14.
- **260 of 1,040 shell commands were refused.** Of 287 attempted checks, 146 were refused: `pnpm nx run <target>`,
  `pnpm lint`, `tsc`, or an allowed command behind a `cd`, a pipe or `mise exec --`.
- **9 of the 13 `phax do` runs failed their first gate, all on lint**, and 4 of them on knip too. The agents that ran
  the exact gate command themselves usually passed the first time.
- The project had declared no partial command, and phax said nothing about it.

The same thing happened here on the same day: `fix-runs-that-land` stopped at phase-03 on five needless exports,
because the agent had no way to run `knip` and met it at the gate, after a full test suite.

The time that the refusals cost is not known. They were counted, not timed.

## What phax does today

- `renderGateSection` (`src/domain/gate/gateSection.ts`) writes the prompt's `## Gate` section. It always says "check
  each change with the narrowest command that covers it" and "You need not run a whole gate step before finishing: the
  gate runs it", even when no step has a partial command. The agent then looks for a narrower command, and every one it
  tries is refused.
- `phax validate` and `phax run --dry-run` list the prefixes that partial commands allow. Neither says which steps have
  none.
- The prompt does not say which forms of an allowed command are refused.
- phax does not count the commands that a provider refused.

## What to change

1. **Say what is missing.** `phax validate` and `phax run --dry-run` warn for each gate step with no partial command,
   naming the profile and the step. `phax do --dry-run` says the same.
2. **A prompt that matches what is allowed.** It lists the exact commands the agent may run, and the forms that are
   refused: the command behind a `cd`, a pipe into another command, a launcher in front of it. When a step has no
   partial command, it tells the agent to run the step itself before finishing.
3. **Count the refusals.** The run reports how many commands were refused and which, where the provider's stream says
   so. A provider that does not say so is reported as unknown, never as zero.

## Settle before the plan

- **Which steps the agent runs whole before finishing.** The measure of this repository (`test-suite-time`) pulls the
  other way: here the agents run the full suite too often, and their tests take 34% of a run's time. Running `lint`,
  the types or `knip` before finishing takes seconds, and a full suite takes minutes. Recommended: the agent runs every
  step that has no partial command, and a project gives its long steps a partial command, which the warning asks for.
- **A step that only phax can run**, such as this repository's `knip` step, a pipe that reads a report: how the agent
  gets the same answer.
- **Where the refusals show**: the final report and the records, or the final report alone. A new field in a record is
  a format change.
- **Whether a warning fails `phax validate`.** Recommended: no, the project may have chosen it.

## Constraints

- The gate stays independent and complete: the agent's own checks replace no step.
- phax widens no allowlist by itself. What an agent may run stays the project's choice, in `phax.json`.
- The prompt's fixed wording names no tool and no package manager.

## Then measure

The same project will widen its allowed checks, and its next run will be compared with these figures: the share of
refused commands, and the share of runs whose first gate passes.
