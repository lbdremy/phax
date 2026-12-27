Write the phax plan "Init gate commands". It has no source spec (`source-spec: null`). The brief
`docs/briefs/archive/init-gate-commands.md` says what is wrong, what to change and how to prove it: read it whole, then the
code it names on today's main. It is a small fix, so aim for one or two phases, with the tests in the phase that
writes the code and no acceptance pair.

The brief leaves two points to decide. Take these answers, and record each in `## Technical arbitrations` with its
loss:

- **Bun is added.** `bun.lock` and `bun.lockb` are bun, so is a `packageManager` field that starts with `bun`, and
  the commands are `bun run <script>`. Without it, a bun project keeps getting pnpm commands, which is the defect this
  plan fixes.
- **`phax validate` gives no new warning.** A project set up before the fix is covered by an entry under 0.52.0 in
  `docs/upgrading.md`: what to look for in `phax.json`, and what to write instead. The loss is that an npm project
  that never reads the guide keeps a gate that fails, and finds out at its first run.

Settle these yourself:

- **Reading the lock files.** `detect.ts` is in `src/domain/` and does no I/O, so say who looks for the files, through
  which port, and what the function receives. A lock file is looked for at the root of the repository only.
- **What `phax init` prints** when it assumes a manager, with neither a field nor a lock file, or with lock files of
  several managers. Say which one it takes in each case, in the wizard and with `--yes`. An unknown `packageManager`
  value counts as no field.
- **The integration test.** The brief asks that each command of the written gate runs and exits 0 in a temporary npm
  project. Use the `npm` that ships with Node, with no install and no network. Start processes only through
  `tests/helpers/boundedSpawn.ts`. The other managers may be missing on a machine or in CI, so prove their commands
  by the table in the unit tests, and never skip a test silently.

## Constraints

- **It must be able to run beside `customizable-authoring-skills`**, which is running now
  (`docs/plans/2612271054-customizable-authoring-skills-plan.md`). Plan no file that its phases plan to create, edit or
  optionally edit. Only `docs/upgrading.md` and the regenerated `phax.usage.kdl` and `docs/cli/reference.md` may be in
  both, and only if this plan needs them.
- **Phase models.** The installed phax 0.51.0 checks the models at run start and does not know `claude-sonnet-5-6`. Use
  `claude-sonnet-5-5`, with an `**Assignment reason:**` line where `plans lint` would warn.
- **No guard lift**: no format id, no persisted format, no protected path. Confirm it with the `guard-lifts` skill and
  say so in the preamble.
- No new disable directive, no `!`, no `as` that narrows. An export that only a test uses is reported by knip.
- Every command a phase names is allowed by the Required commands, `security.agentCommands` or the `standard` gate
  profile, which verifies every phase. If a help string changes, run `pnpm gen:usage-spec` and `pnpm docs:cli`.
- Messages and docs follow the write-docs skill. No phase edits `NEXT_STEPS.md`.
