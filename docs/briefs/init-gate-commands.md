Plan `init-gate-commands`, straight to a plan with no spec: `phax init` writes gate commands that the project's package
manager can run.

## Why

Found on 2026-12-27 by replaying the first steps of a new user on phax 0.51.0: a blank repository, `phax init --yes`,
then `phax do --dry-run`. The project uses npm and has `typecheck`, `lint` and `test` scripts. `phax init` wrote this
gate:

```text
npm typecheck
npm lint
npm test
```

npm has no shorthand for a script: `npm lint` answers `Unknown command: "lint"`. So the first gate of an npm project is
red whatever the agent does, the fix loop spends a session on it, and nothing says that the command itself is wrong.
This is the first thing a new user meets.

Two causes, both in `src/domain/init/detect.ts`:

1. **The command.** `suggestGateCommands` writes `<manager> <script>` for every manager. That runs under pnpm and yarn.
   Under npm, only `test` (and `start`, `stop`, `restart`) has a shorthand. `tests/unit/initDetect.test.ts` expects
   `npm typecheck`, so the test holds the defect in place.
2. **The manager.** `detectPackageManager` reads only the `packageManager` field and answers pnpm without it. Many
   projects have no such field, so an npm project with a `package-lock.json` gets `pnpm typecheck`, which fails where
   pnpm is not installed.

## What to change

1. Write `<manager> run <script>` for npm. It runs any script, `test` included. pnpm and yarn keep the short form, so
   the files that `phax init` writes for them do not change.
2. Without a `packageManager` field, read the lock file at the root of the repository: `package-lock.json` or
   `npm-shrinkwrap.json` is npm, `yarn.lock` is yarn, `pnpm-lock.yaml` is pnpm. The field wins over the lock file.
   With neither, or with lock files of several managers, the plan says what is assumed and `phax init` prints it.
3. The answers of the wizard and of `--yes` come from the same function, so both are fixed at once. Prove it through
   both.

## How to prove it

Unit tests on the two functions hold the table of managers. One integration test closes the gap that let this through:
in a temporary npm project whose scripts are `true`, `phax init --yes` writes a gate, and each command of that gate
exits 0 when it is run. A test that only compares strings would have accepted `npm typecheck`.

## To decide in the plan

- **Bun.** `bun.lock` is not read today, and a bun project gets pnpm. If bun is added, it needs `bun run <script>`:
  `bun test` runs bun's own test runner and not the project's script.
- **Files already written.** An npm project set up before the fix keeps its broken gate, and `phax validate` accepts it.
  Is a line in the upgrade guide enough, or should `phax validate` warn about a gate command that npm does not know?

## Limits

- `phax init` proposes commands and does not run them. A gate that is red on a clean checkout, before any agent has
  worked, is a wider subject and not this brief's.
- Nothing here touches the skills or the authoring commands, so it does not overlap `customizable-authoring-skills`.
