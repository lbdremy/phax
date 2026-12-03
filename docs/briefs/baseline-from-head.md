Write the phax spec `baseline-from-head`: this repository's baseline scripts (`scripts/lint-baseline.ts`,
`scripts/knip-baseline.ts`) take a flag that reads the baseline from a git revision (by default `HEAD`) instead of the
file on disk. A prune with it starts from the committed baseline and rewrites the file with authority, whatever the
working tree holds; a check with it judges the code against the committed baseline. This is repository tooling, not a
phax feature: phax only knows files.

## Why

Raised by the operator on 2026-12-03, while planning `gate-tolerances`. In that spec a `beforeGate` step
(`prune-lint`, `prune-knip`) is the only thing in a run that may write the baselines, and an agent's change to them
fails the attempt. The operator wants the tool itself to be authoritative too: if something touched the baseline on
disk, a prune that starts from the last committed version puts back a baseline derived from it alone, so what lands
never inherits an edit nobody judged.

During `beforeGate` the phase's work is not committed yet, so `HEAD` in the phase worktree is the phase base: `git show
HEAD:lint-baseline.json` is the baseline as the run received it. phax hands nothing over for this; the script reads
git itself.

## What the spec must cover

- **The flag**: its name and value (`--from <rev>`, `--from-head`, or a default in the prune mode), for both scripts,
  and how a revision is read (`git show <rev>:<file>`, the file missing at that revision).
- **Prune**: starts from the committed baseline, drops or lowers what the code no longer has, adds nothing, and writes
  the file whatever it held, formatted as today (byte for byte as `pnpm format` leaves it).
- **Check**: the tension to settle. In a run the gate checks after the `beforeGate` writer has pruned the file on disk;
  a check from `HEAD` would then judge against the unpruned baseline and fail on the stale entries the writer just
  dropped. So the check from a revision fits outside a run (CI on a merged commit, where disk and `HEAD` agree, or a
  pull request judged against its base) more than the gate. Say where each mode is used, and whether the gate keeps
  reading the file on disk.
- **Init**: whether `--init` takes the flag at all (it refuses when the file exists).
- **The `gate-tolerances` first use**: whether the `standard` profile's `prune-lint` and `prune-knip` call the scripts
  with the flag once it exists, and what the operator changes in phax.json for that.

## Out of scope

- phax reading or comparing a baseline: phax checks which protected files changed, never their content.
- Other tools' baselines: each tool decides how it reads its own.
