# test-suite-time

Make this repository's test suite faster, and run it less often. Asked by the operator on 2026-12-31, after
measuring why runs take hours. Measure first: the first deliverable is where the time of the slowest files goes, and
the fixes are chosen from that.

## Why

The time of the four latest big runs was measured from their records on 2026-12-31 (`finishes`,
`next-steps-in-every-answer`, `next-steps-shape-and-refusals`, `customizable-authoring-skills`: 48 phases, 21 hours).

| Where the time goes | Share |
| --- | --- |
| Tests the agent runs while it works | 34% |
| The model, thinking and writing | 33% |
| Tests the gate runs | 25% |
| Everything else: lint, types, knip, worktrees, commits | 8% |

- **One full suite takes 5 to 7 minutes** on the maintainer's machine, for 1,039 files and 33,000 tests. The gates
  ran it 58 times and the agents about 66 times, so nearly three times per phase.
- **A few files hold most of it.** In the CI run of #385, 50 of 1,038 files take 60% of the summed test time and 100
  take 77%. The 444 integration files take 31 of the 38 minutes. Of the 50 slowest files, 38 start processes through
  `tests/helpers/boundedSpawn.ts` or name the CLI launcher.
- **CI pays for it too.** `pnpm test` takes 17 of the `ci` job's 26 minutes. The release rehearsal takes 6.6 more,
  and it runs the 594 unit files a second time.
- **The suite is getting slower.** It took about 5 minutes on 2026-12-26 and 6 to 7 on 2026-12-30. It gained 10% more
  tests in between, and other sessions were loading the same machine. How much each one counts is not known.

## What the agents do with the partial commands

A gate step's partial commands (`gate-step-partial-commands`, #191) are in every phase prompt, with "You need not run a
whole gate step before finishing: the gate runs it." In the same 48 phases:

- 373 of the agents' 449 test calls were targeted, so the `files` form does its job.
- 24 phases never ran the full suite. Six phases made 37 of the 66 full runs, up to 8 in one phase.
- 17 of the 66 full runs showed failing files, so some of them found something before the gate did.
- **`pnpm test --changed` is not a partial command here.** Of its 10 calls, most selected 300 to 670 files and took 4
  to 6 minutes, nearly as long as the full suite. A likely cause is that many tests import the whole command program,
  so a change to a shared module selects them all. This is to be checked.

## What to work on

1. **The slowest files.** Take the 50 slowest and say what each one's time is made of: starting the CLI through `tsx`,
   git, building a fixture repository, property runs, or waiting. Then fix the shared cause before any single file.
   Leads, none of them measured on the suite:
   - Start the built CLI instead of `tsx` on the sources. On a loaded machine `--version` took about 0.3 s built
     against 0.5 s through `tsx`. A stale build must then be impossible.
   - Run the command in the test's own process when the test is about the answer and not about the process.
   - Build a fixture repository once per file, or copy it, when each test builds its own.
   - Split a file whose tests run one after the other, when it holds a worker to the end of the suite.
2. **A real "on your changes" command**, in `phax.json`: a form that stays short on a change to a shared module (the
   unit project alone, for example), or no `diff` form at all when none does.
3. **Fewer full runs by the agent.** Read the six heavy phases first: why did they run the whole suite again? The
   prompt's wording is phax's own, so a change there reaches every project and stays free of this repository's tools.
4. **`knip` before the tests** in the gate profile. It failed 5 gates after a full suite had passed, which cost about
   25 minutes. It then stopped `fix-runs-that-land` at phase-03 on 2026-12-31, for five needless exports in a test
   fixture. The agent said that `pnpm knip` needed an approval it did not have, so the gate was its first run. Say
   also how the agent can check `knip` by itself, because the gate's step reads a report that only phax writes.
5. **CI's second run of the unit files** in the release rehearsal: is it needed there?

## Constraints

- No test is dropped, skipped or weakened to save time. A test that moves in-process keeps what it proves, and the
  process behaviour (exit codes, streams, signals) stays proven by tests that start the real CLI.
- The full suite stays in the gate at every phase. Moving it to the end of the run is not on the table here.
- `phax.json`, the vitest configs and `.github/workflows/**` are protected: those changes are the operator's to merge.
- Tests never read the real `~/.phax`, a credential store or the global git config.
- Measure with nothing else running on the machine, three times, and give the spread.

## Settle before writing a plan

- The target: a duration for the full suite, or a share of a run.
- Whether item 3 belongs here or in a small task of its own, since it is the only one that changes phax itself.

## Out of scope

- Running phases in parallel (`phase-graph`) and sharing the machine between runs (`machine-slots`).
- Sending back every failing step at once (`gate-every-red`).
