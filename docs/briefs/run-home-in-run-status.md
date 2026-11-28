# Brief — the run's phax home lives in run-status.json

Follow-up to `e2e-phax-home` (#279). Status: to specify after #279 merges. Owner: roadmap session.

## Why

`e2e-phax-home` pinned the phax home to the run (operator's verdict on q-phase-worktree-home): `phax run`
records the home it started with, a phax command inside one of the run's phase worktrees uses it and
refuses a differing PHAX_HOME, and `phax resume` refuses a differing current home. The review of #279
found the record in the wrong place and read in too many places:

- The home is a separate file, `<stateRoot>/runs/<run key>/phax-home.json`, with no `$schema`
  (src/schemas/runHome.ts). The run already has one document written at its start, read by `resume`
  and moved with the run at archive: `run-status.json`. The operator asked for the home to live there.
- Six more commands read the record and refuse a run without one, from any directory: `phax enter`,
  `enter-phase`, `shell`, `review-code`, `review-compliance` and `adjust-plan`
  (`recordedHomeOf` in src/cli/definitions/sessions.ts, `readRunHome` in review.ts and adjustPlan.ts).
  So every run started by an older phax, finished ones included, is refused by them (finding F1,
  compliance C21, C28). They need no record: their sessions work in the run's worktrees, where the
  pin already applies.

## What the operator decided (2026-11-28)

- The home is a required field of the run status, written when `phax run` creates the run.
  `phax-home.json` and its schema module go away.
- `run-status.json` gets a new format version. A run status stamped below it is read with an explicit
  "not recorded" home, the way `hold` was lifted to `{ selection: "none" }` — never a guessed home.
  Only the two places that need the pin act on it: a phax command inside one of the run's phase
  worktrees, and `phax resume`. Both refuse a run whose home is not recorded, naming the run and why.
- The six commands above stop reading the home. A PHAX_HOME they hand a session is still checked by
  the pin inside the worktree.

## Other review findings to carry

- F2 (test isolation): `phaxHomeEnv()` moves HOME only. Inside a phase worktree of a run started by a
  phax with the pin, a spawned CLI child whose cwd is the checkout reads the run's recorded home — the
  operator's real one — and appends to its telemetry journal. The static spawn check in
  tests/unit/phaxHomeGuard.test.ts must also require an explicit `cwd` that is not the checkout
  (`process.cwd()`, a repository-root constant) for every CLI spawn.
- F4: user-facing texts that still say `~/.phax` where the home is meant: the summary and
  `--with-routing` help of `phax agent setup providers` (src/cli/definitions/agent.ts), and the remedy of
  src/cli/commands/reportConfigError.ts, which names `~/.phax/config.json` for a faulty global layer.
  A reworded summary needs its allowlist entry in tests/integration/usageSpecDeclarations.test.ts.
- F5: `homeGuard` (src/cli/definitions/program.ts) attaches "PHAX_HOME: an absolute path to a
  directory" to every refusal from the resolution point, including a home that differs from the run's
  and an unrecorded home; the `expected` text must match the refusal.
- F6: stale comments naming removed constants (src/infra/fs.ts near PHAX_HOME_DIR, the header of
  tests/helpers/isolatePhaxHome.ts).
- C24: no test asserts the PHAX_HOME the provider adapters hand a run's sessions through `phax run`, and
  the allowWrite refusal is tested through the preflight function and resume only.

Dismissed: F3 (direct node:fs in the new src/app modules) — src/app/ is outside the direct-I/O guard by
the operator's design, as src/app/loadConfig.ts already is.

## Constraints

- No back-compat shim beyond the lift of older run-status versions; the "not recorded" variant is
  explicit, per-variant, and refused where the pin applies.
- A format move needs next-shaped release-rehearsal corpus cases and a docs/upgrading.md entry.
- docs/phax-home.md says exactly which commands refuse a run with no recorded home.
- Tests never read the real ~/.phax.
