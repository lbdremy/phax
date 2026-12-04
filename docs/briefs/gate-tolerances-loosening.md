Write the phax spec `gate-tolerances-loosening`, the second half of `docs/briefs/archive/gate-tolerances.md`: a phase
of an approved plan declares what a protected writer may accept, and the writer loosens its tolerance file by that
declaration and no further. It builds on what the tightening spec shipped (0.45.0).

## Read first

- `docs/briefs/archive/gate-tolerances.md`, whole. Its "Why" (the second case: a phase introduces what makes existing
  code fail), "The direction" (two moves, the plan carries the declaration, bounded by what the run touched) and "What
  the spec must cover" (refusals, the limit to state, the relation to `protected-path-exceptions`) are this spec's.
  Its "shape" section is what the tightening spec decided and this one does not reopen.
- The tightening spec, `docs/specs/archive/2612031050-gate-tolerances.md`, and `docs/gate-profiles.md` as shipped:
  `beforeGate` global and per profile, protected writers (`protectedWrites`, `runsFrom`, `command` as a string or a
  list), the per-step judgement, the step commits with `Phax-Before-Gate`, the configuration snapshot.
- `docs/briefs/protected-path-exceptions.md`.

## Settled (the operator, 2026-12-03)

- **phax knows only files.** It never reads what a writer produced and never judges whether a command tightens or
  loosens. It checks, as it does today, that a step changed no protected path outside its `protectedWrites`. Whether
  a change accepts more or less is the command's to decide and to refuse.
- **No report, no request file.** The tightening spec decided a writer speaks no report (q-report-path), and this
  spec adds none. The plan's declaration reaches the command on its command line, through a placeholder phax
  substitutes, as a gate step's partial command gets `<files>` (`src/domain/gate/partialCommand.ts`). A writer whose
  command has no placeholder is a tightening writer and is never given a declaration.
- **Only the plan can bound it.** The plan's phase carries the declaration, addressed to a protected writer by its
  `id`; phax hands it over unread. In practice the command's own identifiers (rule ids, entry kinds); what they mean
  is the command's. `phax plans lint` checks that each declaration names a writer of the plan's run order (global or
  its profile's) and that the writer's command takes the placeholder.
- **No new `phax.json` key** beyond what the placeholder needs.
- **Two moves, one commit each.** The writer runs as today (tighten); when the phase declares something for it, phax
  runs it again with the declaration (loosen). Each run with writes is its own step commit; the loosening's trailer
  names the declaration it applied.

## Open, for the spec's questions

- The placeholder's name and form: one token holding the declaration (a JSON string, a list), or the path of a file
  phax writes; quoting rules for a shell-free command.
- The plan's entry and its place in the plan document's schema; how `phax plans lint` shows which phases carry one.
- Whether a declaration is a list of identifiers or free JSON.
- A declaration given at `phax resume`, when a run meets a failure no plan foresaw, or always
  `protected-path-exceptions`.
- The limit to state: a failure reaching a file the run did not change through one it did, and what the record shows.
