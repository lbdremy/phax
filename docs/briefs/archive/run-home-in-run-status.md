# Brief — pin the phax home to the run, in run-status.json

Follow-up to `e2e-phax-home` (#279). Status: **dropped 2026-11-29**. A `phax resume` under another
home does not find the run (the state root follows the home), so no record is needed; a state root
shared across homes is the operator's explicit choice (docs/phax-home.md). The phase-worktree route
(`PHAX_HOME=<planted dir> phax brief`) moves to SEC-01, with `phax.local.json`'s protection.

## Why

`e2e-phax-home` makes PHAX_HOME move phax's own home (config.json, providers.json, routing, telemetry,
journal, default state root). The operator decided (q-phase-worktree-home, 2026-11-27) that a run keeps
the home it started with for its whole life. The run built a pin (its phase-07) that the review found
wrong in shape, so the pin was taken out of #279 before merge (2026-11-29) and is specified again here,
with the right requirements from the start. Until it lands, a run's sessions inherit the PHAX_HOME of
the `phax run` or `phax resume` that starts them, and a phax command an agent runs with its own
PHAX_HOME honours it. No release ships between #279 and this follow-up.

## What the operator decided (2026-11-28)

- The run's home is a required field of the run status (`run-status.json`), written when `phax run`
  creates the run. No separate record file. `run-status.json` gets a new format version; a run status
  stamped below it is read with an explicit "not recorded" home, the way `hold` was lifted to
  `{ selection: "none" }` — never a guessed home.
- Only two places read the recorded home:
  - a phax command run inside one of the run's phase worktrees uses it, and refuses a PHAX_HOME that
    differs from it (and refuses a run whose home is not recorded);
  - `phax resume` refuses a current home that differs from the recorded one, naming it (and refuses a
    run whose home is not recorded).
- No other command reads it. `enter`, `enter-phase`, `shell`, `review-code`, `review-compliance` and
  `adjust-plan` open sessions in the run's worktrees, where the pin already applies; they must keep
  working on runs started by an older phax.
- The record must sit outside every phase sandbox's write set; a `security.filesystem.allowWrite` entry
  covering the run folder is refused by `run` and `resume`.

## Lessons from the removed attempt (#279's phase-07, commit 610f7948, reverted)

- It recognised a phase worktree from its location (`<stateRoot>/worktrees/<key>/<phase>` beside
  `<stateRoot>/runs/<key>/`), not from `.phax-context/`, which a session can delete. Keep that.
- It read the record in six session commands, which refused every run started before it (F1, C21, C28).
- Test isolation (F2): once the pin exists, a CLI child spawned by a test with its cwd in the checkout,
  inside a phase worktree, reads the run's recorded home — the operator's real one. The static spawn
  check in tests/unit/phaxHomeGuard.test.ts must require an explicit `cwd` that is not the checkout
  (`process.cwd()`, a repository-root constant) for every CLI spawn, in the same change as the pin.
- A refusal's `expected` text must match the refusal (F5): "an absolute path to a directory" is wrong
  for a home that differs from the run's or is not recorded.
- Test the PHAX_HOME the run's sessions get through `phax run`, and the allowWrite refusal through
  `phax run`, not only the preflight function (C24).

## Constraints

- No back-compat shim beyond the lift of older run-status versions; "not recorded" is an explicit
  variant, refused only where the pin applies.
- A format move needs next-shaped release-rehearsal corpus cases and a docs/upgrading.md entry.
- docs/phax-home.md (section "Inside a run") says exactly what the pin does and which commands refuse.
- Tests never read the real ~/.phax.
