Write the phax spec `stamped-run-files-follow-up`: close what the review of `stamped-run-files` (#319) left open, so
that 0.47.0, the release that stamps the run-folder files, ships them without a known gap. One run, before the 0.47.0
cut.

## Why

The operator, 2026-12-11, after #319 merged: the left-overs listed in NEXT_STEPS under `stamped-run-files` go through a
brief, a spec that settles their questions, a plan and a run, not a hand-made pull request.

0.47.0 is still held. Two of the left-overs are cheap before the cut and costly after it: a published schema snapshot
cannot change once its release is cut, and a writer that overwrites a newer file is a records loss in the release that
introduced the refusal.

## The gaps (checked on main, 2026-12-11)

1. **A writer that does not read first.** `src/app/publishRun.ts` (around line 310) writes `publication.json` without
   reading the existing file through the bridge, so a phax 0.47.0 can overwrite a `publication.json` stamped by a newer
   phax. `review-code --new-session` and `--headless` had the same defect and were fixed in review (F1, `ca34bc0e`):
   they read the file through the bridge first and refuse a newer stamp. The spec re-checks every writer of the seven
   run-file formats, not only this one.
2. **A published schema looser than its decoder.** `security-posture`'s glob origin is
   `Schema.TemplateLiteral(["beforeGate:", Schema.NonEmptyString])` in both `src/schemas/securityPosture.ts` and
   `src/schemas/history/security-posture/pre-schema.ts`; the rendered JSON Schema says `"^beforeGate:[\s\S]*?$"` in
   `packages/schemas/snapshots/security-posture/next.schema.json` and `pre-schema.schema.json`. A document with
   `"beforeGate:"` passes the JSON Schema and is refused by the package. The `next` snapshot becomes the published
   0.47.0 shape at the cut. The parity test added in review (`tests/unit/schemasPackage/preSchemaModules.test.ts`)
   compares only unknown keys, and only for pre-schema snapshots, so nothing catches this class of gap.
3. **One run-folder JSON file left unstamped.** `adjust-plan-sessions/<plan>/session.json` (`src/app/adjustPlan.ts`,
   `src/schemas/adjustPlanSession.ts`) still carries `version: 1`; `docs/json-output.md` and the README name it as an
   exception. The run's copy of `phax.json` is the other exception and goes with `stamped-phax-json`.
4. **`phax ls`'s help on `pullRequest`.** `src/cli/definitions/ls.ts` (around line 369) says null "when it opened
   none". Since #319, `pullRequest` is null also when the run's `publication.json` is stamped by a newer phax (the row
   is kept, as for a newer `run-status.json`). `src/schemas/runList.ts` already says "or its publication record cannot
   be read".
5. **The pull request URL the spec expected from `session-info`.** `stamped-run-files`' acceptance criteria said
   `phax session-info --json` answers the run's pull request URL (compliance notes C9, C22); it has no such field, and
   the tests read it from `phax ls --json`.

## The direction (the operator's, 2026-12-11)

1. One run, before the 0.47.0 cut; 0.47.0 stays held until it merges.
2. Every writer of a stamped run file reads the existing file through the bridge first and refuses a newer stamp,
   writing nothing, as `review-code` does since F1.
3. A published snapshot agrees with its decoder: what the package refuses, the JSON Schema does not accept, wherever
   JSON Schema can say it. The spec names the check that keeps it so.
4. Same rules as `stamped-run-files`: no back-compat shims, new fields required, explicit enums, regenerated files only
   through the repo's scripts, docs/upgrading.md amends the 0.47.0 entry and adds none.

## What exists (read it first)

- `docs/briefs/archive/stamped-run-files.md`, the archived spec `docs/specs/archive/2612100848-stamped-run-files.md` and
  plan `docs/plans/archive/2612100942-stamped-run-files-plan.md`: the stamping pattern, the bridge's `reason`
  (`newer-release` | `unreadable`), the corpus rules (`constraint <path> <keyword>`, `{package-version}`,
  `{older-than-release:<X.Y.Z>}`).
- The review fixes on #319: F1 `ca34bc0e` (read before write), F2 `3d05aefc` (newer binding refused, not absent),
  F4 `98e0794b` (per-member excess in `packages/schemas/build/jsonSchemas.ts`, the Ajv parity test).
- The `guard-lifts` skill: a new format id needs `CLOSURE_SRC_PENDING` and `BRIDGE_ONLY_DECODERS` lifted before the
  run.

## Questions for the spec's §9

Recommendation first, each option framed by what it abandons.

1. **`session.json` in this run, or later.**
   - In this run (recommended) — abandons: a smaller run; it needs a guard lift, a pre-schema module and corpus cases,
     and holds 0.47.0 a little longer. In exchange 0.47.0 stamps every run-folder JSON file but the `phax.json` copy,
     and no later release changes a run-folder file's contract again.
   - With `stamped-phax-json` — abandons: one release for the run-folder contract; a later release refuses or lifts an
     older `session.json`.
2. **How far the schema-decoder parity check reaches.**
   - Every format's current and pre-schema snapshots, checked against the behaviour corpus (recommended): each
     accepted case validates against its snapshot, each refused case is rejected by it unless the case is named as
     beyond JSON Schema (a cross-field rule, a refinement) — abandons: some upfront work to list the cases JSON Schema
     cannot express.
   - Only `security-posture`'s template literals — abandons: the next gap of the same class, found by a reader, not a
     test.
3. **The pull request URL in `session-info`.**
   - Leave it to `phax ls --json`, which answers it today (recommended) — abandons: one command answering everything
     about a run.
   - Add a `pullRequest` field to `session-info --json` — abandons: a smaller JSON contract change in 0.47.0.

## Out of scope

- phax.json and its overlays, including the run's copy of phax.json (`stamped-phax-json`).
