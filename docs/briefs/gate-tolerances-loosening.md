Write the phax spec `gate-tolerances-loosening`, the second half of `docs/briefs/gate-tolerances.md`: a phase of an
approved plan declares what a `beforeGate` step may accept, and the step loosens a protected tolerance file by that
declaration and no further. It comes after the tightening spec and builds on what it shipped.

## Read first

- `docs/briefs/gate-tolerances.md`, whole. Its "Why" (the second case: a phase introduces what makes existing code
  fail), "The direction" (2 to 4: two moves, the plan carries the declaration, bounded by what the run touched),
  "What the spec must cover" (refusals, the limit to state, the relation to `protected-path-exceptions`) are this
  spec's. Its "shape" section is what the tightening spec decided and this one does not reopen.
- The tightening spec and what its run shipped: `beforeGate` global and per profile, `protectedWrites`, `runsFrom`,
  the report and its refusal of any acceptance.
- `docs/briefs/protected-path-exceptions.md`.

## Thought through on 2026-12-03, so the first spec's contract holds

- **Only the plan can bound it.** The command must know what it may accept, or it accepts too much. The plan's phase
  carries that, as data addressed to a `beforeGate` step by its `id`, which phax hands over unread. In practice the
  step's identifiers (rule ids, entry kinds); what they mean is the command's. `phax plans lint` checks that each
  declaration names a step the plan's profile has (global or its own) and that the step holds `protectedWrites`.
- **No new `phax.json` key.** A declaration addressed to a step is all the loosening needs from the config.
- **The request, added by this spec.** A step is given the path of a request file; one that does not care ignores
  it. The request is versioned (`$schema`) and holds the phase, the move (`tighten` or `loosen`), the declaration and
  the files the run changed since its base. A tightening command written before it keeps working.
- **The report, already shipped.** This spec turns its refusal of any acceptance into the checks of an acceptance:
  it was declared for the phase, by the step it was addressed to, and none of its files is one the run changed.
- **One invocation per move, one commit per invocation.** phax calls the step for `tighten`, then for `loosen` when
  the phase declares something for it. Each call with writes is its own commit; the loosening's trailer names the
  declaration it applied.

## Open, for the spec's questions

- The plan's entry and its place in the plan document's schema; how `phax plans lint` shows which phases carry one.
- Whether a declaration is a list of identifiers or free JSON.
- A declaration given at `phax resume`, when a run meets a failure no plan foresaw, or always
  `protected-path-exceptions`.
- The limit to state: a failure reaching a file the run did not change through one it did, and what the record shows.
