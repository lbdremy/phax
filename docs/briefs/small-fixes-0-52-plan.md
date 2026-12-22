Write the phax plan "Small fixes 0.52" for the approved spec `docs/specs/2612221329-small-fixes-0-52.md`. It is the
spec's only plan, so it carries `completes-spec: true`.

Read the whole spec, including its sidecar, and its brief `docs/briefs/small-fixes-0-52.md`. The following points
are settled, so do not reopen them:

- **The operator's verdicts of 2026-12-22 in §9b.** The first is q-coverage-direction `next-snapshot`: the coverage
  test also holds the cases to each format's `next` snapshot, in the gate's existing `pnpm test` step. The second
  is q-null-label `label-or-null`: the refusal line reads `Expected PhaseId | null`.
- **Everything §10 lists as settled.** Fix 5 is dropped. The two new format ids are `plan-audit-request` and
  `plan-audit-report`, and both are born with `$schema` at 0.52.0. The auditor's answer is read the way the
  architecture provider's report is. The usage generator's `groups: "plain"` opt-out goes away. The generated
  files are regenerated and never edited by hand. The coverage test is not protected.
- **§10's constraints**, and **the non-goals of §7**.

This plan takes every requirement of §5, every surface of §6 and every criterion of §8, together with the §11 docs
page. It also settles §10's three open points, and records each one in `## Technical arbitrations`:

1. **Where the null-tag rule sits in the refusal adapter.** The corpus replay is the oracle that the other
   refusals stay unchanged.
2. **Whether the coverage check runs under the `standard` profile's partial form** on a phase that changes only
   snapshots and case files. If it does not, the plan makes it run there without editing `phax.json`. If that
   cannot be done, the plan names the operator's `phax.json` change as a guard lift.
3. **Whether `plan-audit-request` has encode cases.**

## Order and gates

Land fix 1 first, in its own phase. Every later phase that adds or moves a format is then held to its `next`
snapshot by its own gate, which is the point of fix 1. The two new formats come in the phase of fix 4, and that
phase's gate must pass the new check on them.

## Constraints

- **Phase models.** Run the phases on models that phax 0.51.0's catalog knows, which are `claude-sonnet-5-5` and
  `claude-opus-5-5`. The run-start preflight checks phases against the installed binary, and 0.51.0 does not know
  `claude-sonnet-5-6`, although the repository's planning skill now recommends it. Write an
  `**Assignment reason:**` line on each phase that says so, so that the dev binary's `plans lint` does not warn.
- **Guard lifts.** Follow the `guard-lifts` skill and §10's constraints, which name `BRIDGE_ONLY_DECODERS` and
  `CLOSURE_SRC_PENDING` in `tests/unit/architecturalGuards.test.ts`. The plan lists, in a `## Guard lifts` section
  of its preamble, the exact entries that the operator merges on main before `phax run`, and the restore that
  follows the merge. No phase edits a protected path.
- **Tests.** No test reads a real `~/.phax`, `~/.claude`, `~/.codex` or `~/.vibe`, or the global git config.
- **Gate.** The plan must pass `phax plans lint`. The `standard` gate profile verifies every phase, and
  `phax.json` must allow every command that a phase names. Run `pnpm gen:usage-spec` and `pnpm docs:cli` in the
  phase that changes the usage spec, and in any phase that changes a help string.
