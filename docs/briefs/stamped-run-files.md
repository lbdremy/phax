Write the phax spec `stamped-run-files`: every JSON file phax writes in a run folder carries a `$schema` stamp, has
its schema published in `@lbdremy/phax-schemas`, and is covered by the behaviour corpus, like every other format
phax persists. One run, before the 0.47.0 cut.

## Why

The operator, 2026-12-09, reading the `phase-handoff-answered` plan (which adds a `handoff` source to
`security.json` "without a version bump"): `security.json` should get a JSON schema and a stamp like the other files.

Checked the same day on an archived run folder: most of what phax writes is stamped (`run-status.json`,
`phase-status.json`, `file-reconciliation.json`, `cost-ledger.json`, `code-review.json`, `compliance-review.json`,
`gate-attribution.json`, the gate reports, `interactive-session.json`). Seven files are not:

| File | Today | Written by (indicatively) |
| --- | --- | --- |
| `security.json` | integer `version: 5`, lifts from 1–4 in `src/schemas/securityPosture.ts` | phase entry, resume, interactive stops |
| `config-snapshot.json` | `version: 1` | `src/app/configSnapshot.ts` |
| `publication.json` | `version: 1` | `src/app/publishRun.ts` |
| `code-review-session.json` | `version: 1` | `src/app/reviewCode.ts` |
| `agent-binding.json` | `version: 1` | `src/app/executePlan.ts`, `publishRun.ts`, `reviewCode.ts` |
| `global-file-reconciliation.json` | no version at all | `src/app/reviewHandoff.ts` |
| `model-resolution.json` | no version at all | interactive stops, `enterPhase.ts` |

What that costs:

- **No published contract.** A records reader (steme, a compliance tool, an auditor) cannot validate these files
  against a schema, and `security.json` is exactly the file an auditor reads first.
- **No stability promise.** `format-stability-promise` covers the stamped formats: snapshot per release, frozen
  history shapes, corpus cases per constraint. These seven change without the release rehearsal noticing; a new
  literal (`partial`, now `handoff`) is added "without a version bump" because nothing forces one.
- **Two versioning schemes.** An integer version and its in-code lifts beside the release stamp and its frozen
  shapes: two ways to do the same thing, the second outside every check.

## The direction (the operator's, 2026-12-09)

1. **Every JSON file phax writes in a run folder is a stamped format**: `$schema` first, naming the release, its schema
   published in `@lbdremy/phax-schemas` with its snapshot, registered like the others, and behaviour-corpus cases
   (accepted cases setting every property path, a refused current case per constraint named
   `constraint <path> <keyword>`).
2. **The integer `version` goes** from the current shapes. The old shapes are frozen under `src/schemas/history/` and
   read by their own shape; no shim in the new shape.
3. **Persisted records keep reading** (archived runs, `phax/records/v1`): `phax records explain`, `phax security
   status` and every reader read an old file by its frozen shape.

## What exists (read it first)

- `docs/format-stability.md` (or the format-stability promise's page), `packages/schemas/` (snapshots, `releases.json`,
  `history.lock.json`), `src/schemas/schemaUrl.ts`, `scripts/schemas-check.ts`, `tests/unit/behaviourCorpus/`.
- The seven writers and readers above; `src/schemas/securityPosture.ts` and its lifts;
  `src/domain/records/phaseRecordFiles.ts` (which of these files the records carry).
- A recent stamping of a format that had none, for the pattern: `gate-attribution` or `cost-ledger`.
- The rule that a run finishes with the release that started it (`run-state-truth`, #307): `config-snapshot.json` is
  live run state that resume reads.

## Decided (the operator, 2026-12-10)

1. **Live runs: rides 0.47.0's refusal.** 0.47.0 is held until this run lands, so the stamps ship in the release
   that already refuses to resume, reset or archive a run started by 0.46 (`run-state-truth`). No second refusal, no
   lift of an older `security.json` or `config-snapshot.json` in a live run; persisted records still read every older
   file by its frozen shape. Lost: shipping the three landed changes now.
2. **`config-snapshot.json` is its own format with opaque layers.** Its schema covers `takenAt`, `sources`, `reloads`;
   each layer stays any JSON, as read. Once phax.json is stamped (brief `stamped-phax-json`), each layer names its own
   shape through its own `$schema`, so the snapshot never moves with a config field. Lost: a snapshot schema that
   validates the layers' content.
3. **One run** for the seven files. Lost: a smaller review; 0.47.0 waits for one run, not two.

## Persisted shapes

Every file in the table moves: name each new format id, each frozen history module, and the corpus cases. The
operator's guard `tests/unit/architecturalGuards.test.ts` must be lifted before the run in two places, and the spec
names what goes in each:

- the schemas package closure (`CLOSURE_SRC_PENDING`): every `src/` module the new and frozen shapes bring in;
- `BRIDGE_ONLY_DECODERS`, typed over every `FormatId`: each new format id is listed as pending, or the phase that
  registers it cannot typecheck (the `phase-handoff-answered` run stopped on this on 2026-12-09, #311).

## Out of scope

- Files phax does not write (provider transcripts, `*.jsonl` streams), Markdown files, and files under
  `.phax-context/`.
- What the files record: no field is added or removed beyond the stamp and the version.
- The records branch's manifests, already stamped.
