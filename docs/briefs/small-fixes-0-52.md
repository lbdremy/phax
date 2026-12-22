Write the phax spec `small-fixes-0-52`: five small fixes to phax's schemas, its refusals and its generated
command-line spec. The first one stops a run's pull request from failing only at the release rehearsal. Each fix
already has a direction in NEXT_STEPS. The spec turns each one into requirements and acceptance criteria. It asks a
question in §9 only when two directions are both viable.

## Why

The operator plans to run a series of runs over the 2026-12-23 to 2027-01-04 holidays without watching them. Three
times now (`plan-gate-profile` #271, `finding-fix-identity` #275, `phax-do` #343), a run's pull request passed every
gate and then failed in CI at the release rehearsal, and each time the fix needed a person. Before writing a
requirement, check each item against the current code, because some may have changed since they were found. Drop
an item that is already fixed and say so in the spec.

## The fixes

1. **The corpus coverage test misses a moved format's new shape.** `tests/unit/behaviourCorpus/coverage.test.ts`
   checks that the accepted current cases set every property path of a format's latest released JSON Schema. When
   a run moves a format, the new shape exists only as the `next` snapshot, so the test still checks the previous
   release's paths and passes. At the rehearsal the `next` snapshot is renamed to the release, and the test then
   finds paths that no case sets. It found a nested `by.grant`, `acceptance` and `stop` for #271 and #275, and
   `records.destination.acknowledgedUnknownVisibility` for #343, whose `parseDocument` suite also assumed that every
   format accepts its package's version. The phase's own gate should catch this, either because the coverage test
   also checks the `next` snapshot when one exists, or because the rehearsal's checks run in the gate. NEXT_STEPS
   also names a third way, where the planning skill asks for those cases in the phase that moves the format, but a
   skill cannot stop a gate. The test itself is not a protected file.
2. **A nullable identifier refuses as `Expected null`.** Found in `small-fixes-wave-2`'s review (F4, #277). When a
   current cost ledger has a bad `entries[].phase`, the refusal reads `entries.0.phase: Expected null, actual ""`,
   because the refusal adapter labels a failed nullable union by its null member. The leaf's
   `refusalLabel("PhaseId")` therefore never shows. When the value is not null, the adapter should name the non-null
   member's label (`Expected PhaseId | null`, or `Expected PhaseId`). The corpus cases in
   `tests/behaviourCorpus/cases/formats/cost-ledger.json` change with it, and so do those of any other format the
   same rule reaches.
3. **The usage spec shows a group's subcommand as optional.** The generated reference and the README write
   `phax agent [SUBCOMMAND]`, while phax refuses a group called alone. usage 7 has `subcommand_required=#true` on
   `cmd`, so the generator should write it on every group, and the generated files change with it.
4. **The plan auditor's request and answer carry no `$schema`.** The author decided on 2026-10-06 that every JSON
   document crossing a provider boundary is versioned, requests and answers alike, and that an answer without one
   is refused. The plan auditor (`planAuditor`, the advisory check of `phax plans lint`) still receives `{phases}`
   and answers without one. Version both, the way the other provider answers are versioned.
5. **`do.maxFiles` may be lost when a user overlay is loaded.** The `phax-do` run's phase-01 handoff notes that
   `mergeLayers` drops `do` when a user overlay is loaded, and that `config.raw` reads `do` off the project layer
   only. Check whether `do.maxFiles` set in `phax.json` still holds when `phax.local.json` is loaded, and whether
   the overlay may set it. Then fix the code or the documentation, whichever is wrong.

## What the spec must cover

- For fix 1, the direction it takes. The rest of this spec does not depend on it.
- For fix 4, the new format ids or stamps, their snapshots and corpus cases, and the guard lifts that the plan
  names, which follow the `guard-lifts` skill.
- For each fix, the surface where it shows (a refusal's text, `phax plans lint`, the generated reference, a gate
  step), so that the plan can write the tests first.

## Out of scope

- Moving any other format or changing what the rehearsal does.
- The behaviour corpus's refused `"NaN"` and `null` documents (another NEXT_STEPS item).
