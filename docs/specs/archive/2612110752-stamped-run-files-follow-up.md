---
status: Completed
date: 2026-12-11
audience: implementation planning with Claude Code
scope: functional behavior and consumption surface
approved:
  date: 2026-12-11
  baseline: 1853fee
---
# Stamped run files: the follow-up before the 0.47.0 cut

## 1. Context

`stamped-run-files` (#319) stamped seven run-folder files (security-posture, config-snapshot, publication, code-review-session, agent-binding, global-file-reconciliation, model-resolution). It registered each as a format with a pre-schema shape, published them in `@lbdremy/phax-schemas` with a `next` snapshot that becomes 0.47.0 at the cut, and made the bridge their only reader. A bridge read of a file stamped by a newer phax fails with reason `newer-release` and the message `<file>: <label> <X.Y.Z> is newer than this phax (0.47.0) — upgrade phax to read it`. 0.47.0 is unreleased and held. The review of #319 left five items. Each was re-checked on main on 2026-12-11.

Writers of the seven formats, and whether they read the existing file first.

These already read through the bridge first, and write nothing over a newer stamp:
- code-review-session.json: every path of `phax review-code` (interactive, `--headless`, `--new-session`) reads it and refuses a newer stamp (F1).
- config-snapshot.json: `phax resume` and `phax resume --reload-config` read it, current shape only, before the CLI rewrites it. A newer stamp is a config-snapshot-unreadable error (exit 2). Run start writes it into the run folder it has just created.
- security.json: a resume into a fix session or the handoff turn reads the kept posture first, and the handoff turn's two rewrites reuse that read (or the entry's own write). A stop close reads the file before setting `stop`.
- agent-binding.json: every patch (session id, status, and `phax archive`'s `archived`) reads the binding and writes nothing when the read fails, a newer stamp included.

These do not read first:
- publication.json: publishing writes it after pushing the branch, without reading it. This happens in `phax publish-pr` and at run completion with `publish.auto`.
- global-file-reconciliation.json: generating the review handoff writes it, with its `.md`, without reading it. This happens in `phax review-handoff` and at run completion.
- model-resolution.json, security.json and agent-binding.json: a fresh phase entry writes all three without reading what the phase folder already holds.

The published schemas. In the current and pre-schema shapes of the seven formats, NonEmptyString renders as `minLength: 1`, the phase-id and timestamp checks as patterns, NonEmptyArray as `minItems: 1`, a stop turn's empty `agentCommands` tuple as `items: false`, literal sets as enums, and the two-member unions of model-resolution and global-file-reconciliation with each member's own excess policy (F4). One construct renders looser than its decoder: security-posture's protected-glob origin, `Schema.TemplateLiteral(["beforeGate:", Schema.NonEmptyString])`. It appears once in the current shape and once in the frozen pre-schema module, where its version 4 and 5 members use it. It renders as `"^beforeGate:[\s\S]*?$"` in next.schema.json and twice in pre-schema.schema.json, so a document with origin `"beforeGate:"` passes the JSON Schema and is refused by the package. Among the seven formats' corpus cases, one refusal is beyond JSON Schema by nature: security-posture's 'refuses a security posture stamped by a newer release' compares the stamp with the package's own version. No test compares a snapshot with its decoder case by case. The parity test added in review checks only unknown keys, and only in pre-schema snapshots.

`adjust-plan-sessions/<plan slug>/session.json`, in the landed run's folder, still carries `version: 1`. `phax adjust-plan` decodes it itself, outside the bridge. With `--new-session` it replaces the file without reading it. The README and docs/json-output.md name it as one of two unstamped run-folder JSON files. The other is the run's copy of phax.json, which goes with `stamped-phax-json`.

`phax ls --help` says `pullRequest` is null 'when it opened none'. Since #319 it is also null when publication.json is stamped by a newer phax or cannot be read; the run-list schema's description already says so. `phax session-info --json` has no pull request field, although the stamped-run-files criteria expected one; the tests read the URL from `phax ls --json`.

There is no docs/format-stability.md on main. The README's 'Persisted formats' section is the list of formats, and a unit test checks its table.

The operator's direction (2026-12-11, not reopened): one run, before the 0.47.0 cut, which stays held until it merges. Every writer of a stamped run file reads the existing file through the bridge first and refuses a newer stamp, writing nothing. A published snapshot agrees with its decoder wherever JSON Schema can say it, and the spec names the check that keeps it so. The rules of stamped-run-files hold: no back-compat shims, new fields required, explicit enums, regenerated files only through the repo's scripts, and docs/upgrading.md amends the 0.47.0 entry without adding one.

Ground read:

- `docs/briefs/stamped-run-files-follow-up.md` — The brief: five gaps left by #319, the operator's direction of 2026-12-11 (not reopened), and three questions for §9.
- `docs/specs/archive/2612100848-stamped-run-files.md` — The archived spec: seven formats, the bridge's run-file readers, live-run readers (current shape only), corpus rules (`constraint <path> <keyword>`), the guard lifts, and a §10 saying there is no docs/format-stability.md.
- `src/schemas/persisted.ts` — The bridge: readRunFile / RunFileRead, the seven read<Format>File readers, currentShapeOnly, and the newer-stamp failure (reason `newer-release`, '<label> <X.Y.Z> is newer than this phax (0.47.0) — upgrade phax to read it').
- `src/app/publishRun.ts` — writeRecordAndReport (line 309) writes publication.json after the push, without reading the existing file. Called by `phax publish-pr` and by run completion with publish.auto (src/app/executePlan.ts:3409).
- `src/app/generateGlobalReconciliation.ts` — Writes global-file-reconciliation.json and .md (line 117) without reading the existing file. Called from generateReviewHandoff (src/app/reviewHandoff.ts:164): `phax review-handoff` and run completion.
- `src/app/executePlan.ts` — A fresh phase entry writes model-resolution.json (995), security.json (1032) and agent-binding.json (2635) without reading the phase folder. A resume reads the kept posture first (readKeptPosture, 1749), and the handoff turn's rewrites (2979, 2992) reuse that read.
- `src/app/interactiveFiles.ts` — writeModelResolution and writeSecurityFile write without reading. readSecurityFile reads through the bridge, current shape only.
- `src/app/phasePosture.ts` — readKeptPosture: reads security.json through readSecurityFile before a resume rewrites it.
- `src/app/closeStop.ts` — writeStopPosture (1187) reads security.json through readSecurityFile before setting `stop`.
- `src/app/agentBinding.ts` — writeAgentBinding writes without reading. patchAgentBindingSession and patchAgentBindingStatus (`phax archive` included) read through readAgentBindingFile and write nothing when the read fails, including a newer stamp.
- `src/app/configSnapshot.ts` — writeConfigSnapshot. readConfigSnapshot reads through the bridge, current shape only; `phax resume` reads before writing (src/app/resume.ts:546). Run start writes into the run folder it just created (src/app/runFolder.ts:71).
- `src/app/reviewCode.ts` — F1 (ca34bc0e): every path reads code-review-session.json through the bridge first and refuses a newer stamp (182, 653).
- `src/schemas/securityPosture.ts` — Current shape: protected-glob origin is a literal set or `Schema.TemplateLiteral(["beforeGate:", Schema.NonEmptyString])` (line 39).
- `src/schemas/history/security-posture/pre-schema.ts` — Frozen module, pinned by history.lock.json: the same template literal (line 178), used by its version 4 and 5 members.
- `packages/schemas/snapshots/security-posture/next.schema.json` — Renders the origin as `"^beforeGate:[\\s\\S]*?$"` (line 196). pre-schema.schema.json renders it twice (lines 997, 1346).
- `src/schemas/history/model-resolution/pre-schema.ts` — Two members (with route / before route) with different family sets, and excess refused per member. Their corpus cases 'refuses a tier beside a route' and 'refuses the mistral-large family without a route' are cross-member rules.
- `src/schemas/history/global-file-reconciliation/pre-schema.ts` — Two members (after / before review corrections), extra keys ignored. The 'review-corrected' status exists only in the newer member.
- `tests/unit/schemasPackage/preSchemaModules.test.ts` — The parity test added in review: compares only unknown-key treatment, and only for pre-schema snapshots. The equivalence judge compares the rendered snapshot with the committed one, not either with the decoder.
- `tests/behaviourCorpus/cases/formats/security-posture.json` — Corpus cases: current and pre-schema groups, `constraint <path> <keyword>` cases, and 'refuses a security posture stamped by a newer release' (the package compares the stamp with its own version: beyond JSON Schema).
- `src/schemas/adjustPlanSession.ts` — session.json: `version: 1`, planPath, landedRunKey, provider, sessionId, cwd, createdAt, updatedAt. Excess refused. Not a registered format.
- `src/app/adjustPlan.ts` — The only reader and writer of session.json. It decodes the file itself, outside the bridge. Without --new-session an unreadable record is no record; with --new-session the file is never read before being replaced.
- `src/cli/definitions/ls.ts` — Line 369, help: pullRequest is 'null when it opened none'. readPullRequestUrl (src/app/resolveRunInfo.ts:59) also answers null for a newer or unreadable publication.json.
- `src/schemas/runList.ts` — pullRequest's description already says 'or null when it opened none or its publication record cannot be read'.
- `src/cli/definitions/sessionInfo.ts` — `phax session-info --json` has no pull request field.
- `tests/unit/architecturalGuards.test.ts` — Restored after #319 (6a1f91de): CLOSURE_SRC_ALLOWLIST is exact, and BRIDGE_ONLY_DECODERS is typed over every FormatId. It is the only structure keyed by format id.
- `.claude/skills/guard-lifts/SKILL.md` — A new format id needs CLOSURE_SRC_PENDING and a BridgePendingFormat lift merged before `phax run`, and a restore after the merge.
- `README.md` — 'Persisted formats' (line 1034): 'every JSON file phax writes starts with $schema except two … the run's copy of phax.json, and adjust-plan-sessions/<plan>/session.json'. The table is checked by tests/unit/readmePersistedFormats.test.ts.
- `docs/json-output.md` — Line 147 names the same two exceptions, whose written-file `format` is null.
- `docs/upgrading.md` — The 0.47.0 entry: 'Seven run files are stamped', 'An older @lbdremy/phax-schemas cannot read these seven files'.

## 2. Problem

0.47.0 is the release that tells readers what a run file is. As main stands, it would ship three known defects, and each costs more after the cut than before it.

A phax 0.47.0 that publishes a run, regenerates its review handoff or enters a phase fresh overwrites a file a newer phax stamped. It drops whatever that release recorded, which loses records in the very release that introduced the newer-stamp refusal. `review-code` was fixed in review; three other writers were not.

The published security-posture JSON Schema accepts a document the package refuses. Once 0.47.0 is cut, its snapshot can never change, so the gap becomes permanent. Nothing would catch the next gap of this kind: no test holds a snapshot to its decoder over the corpus, so a reader finds it, not a test.

One run-folder JSON file, session.json, keeps an integer `version` and its own decoder outside the bridge. Its writer replaces it without reading it. If it is stamped later, a later release changes a run-folder file's contract again.

The `phax ls` help also describes `pullRequest` wrongly since #319.

## 3. Product goal

0.47.0 ships its stamped run files without a known gap. No writer of a stamped run file overwrites a newer phax's file. Every published snapshot refuses what its decoder refuses, wherever JSON Schema can say so, and a corpus-wide check keeps it that way. Every run-folder JSON file except the run's phax.json copy is stamped and read through the bridge. The help and the docs say what phax does.

> A run file phax cannot fully read is never rewritten, and a published schema never promises more than the package accepts.

## 4. Terminology

- **the seven formats** — security-posture, config-snapshot, publication, code-review-session, agent-binding, global-file-reconciliation and model-resolution, the run-file formats stamped-run-files registered.
- **newer stamp** — A `$schema` naming the file's own format at a release newer than the running phax. The bridge answers it with reason `newer-release`.
- **read-first writer** — A writer that reads the existing file through the bridge before it writes, and writes nothing when the read answers a newer stamp.
- **snapshot** — A JSON Schema committed under packages/schemas/snapshots/<format id>/: `next` (the current shape before its release), `<X.Y.Z>` (a released shape) or `pre-schema`.
- **unreleased snapshot** — A snapshot no cut release has published yet: every `next` snapshot, and the pre-schema snapshots of formats first registered for 0.47.0. It can still change.
- **beyond-JSON-Schema case** — A refused corpus case whose rule JSON Schema cannot express, such as a stamp compared with the package's own version, a cross-field rule or a refinement. The corpus marks it as such, with the rule.
- **released gap** — A refused corpus case that a released snapshot accepts, although JSON Schema could express the rule. It is listed by case name, because a released snapshot cannot change.
- **parity check** — The test that runs the behaviour corpus against the snapshots: each accepted case must validate, and each refused case must be rejected unless it is a beyond-JSON-Schema case or a released gap.

## 5. Functional requirements

### 5.1 Publishing reads publication.json first

WHEN phax publishes a run, from `phax publish-pr` or from run completion with `publish.auto`, THE system SHALL read the run's existing publication.json through the bridge before it pushes the branch.

### 5.2 A newer publication.json stops the publication

IF the run's publication.json carries a newer stamp THEN the system SHALL refuse the publication with the bridge's message (it names the file and says to upgrade phax), and SHALL push nothing, open or update no pull request, and write neither publication.json nor final-report.md.

### 5.3 The review handoff reads global-file-reconciliation.json first

WHEN phax generates a run's review handoff, from `phax review-handoff` or at run completion, THE system SHALL read the run's existing global-file-reconciliation.json through the bridge before it writes any handoff file.

### 5.4 A newer reconciliation stops the handoff

IF the run's global-file-reconciliation.json carries a newer stamp THEN the system SHALL refuse with the bridge's message, and SHALL write none of global-file-reconciliation.json, global-file-reconciliation.md, review-handoff.md and final-report.md.

### 5.5 A fresh phase entry reads the phase folder first

WHEN phax enters a phase fresh and the phase folder already holds a model-resolution.json, security.json or agent-binding.json THE system SHALL read each of them through the bridge before it writes any of the three.

### 5.6 A newer phase file stops the entry

IF a model-resolution.json, security.json or agent-binding.json in the phase folder carries a newer stamp THEN the system SHALL start no agent session for the phase, SHALL write none of the three files, and SHALL fail with the bridge's message naming that file.

### 5.7 Only a newer stamp changes what a writer does

A writer named in §5.1 to §5.6 whose read finds the file absent, not JSON, undecodable or in its pre-schema shape SHALL write the file exactly as it does today.

### 5.8 The security-posture schemas refuse an empty beforeGate origin

The JSON Schema of security-posture's current shape and of its pre-schema shape SHALL reject a protected glob whose origin is `beforeGate:` with nothing after the colon, and SHALL accept `beforeGate:<step id>` for any non-empty step id.

### 5.9 Accepted cases validate against their snapshot

The parity check SHALL validate every accepted behaviour-corpus case of every registered format against the snapshot of the shape the package reads it as, current or pre-schema, and SHALL fail naming the format, the shape and the case when one does not validate.

### 5.10 Refused cases are rejected by their snapshot

IF a refused behaviour-corpus case of a format's current or pre-schema shape validates against that shape's snapshot, and is neither a beyond-JSON-Schema case nor a released gap, THEN the parity check SHALL fail, naming the format, the shape and the case.

### 5.11 A beyond-JSON-Schema case states its rule and stays accurate

IF a case marked beyond JSON Schema states no rule, or is rejected by its snapshot, THEN the parity check SHALL fail naming the case.

### 5.12 Released snapshots carry only listed gaps

WHERE a refused case is accepted by a snapshot that a cut release published THE parity check SHALL pass only if the case is listed as a released gap of that snapshot, and SHALL fail when a listed released gap belongs to an unreleased snapshot or is rejected by its snapshot.

### 5.13 session.json is stamped

THE system SHALL write `adjust-plan-sessions/<plan slug>/session.json` with `$schema` as its first key, naming `adjust-plan-session` at its current stamp, with no `version` key, and with every other key and value it writes today for the same event.

### 5.14 adjust-plan-session is a published format with a pre-schema shape

THE system SHALL register `adjust-plan-session` as a format with a pre-schema shape: its current shape stamped 0.47.0, its pre-schema shape one frozen module that reads the version 1 file. `@lbdremy/phax-schemas` SHALL publish the JSON Schema of each shape and a parse function whose success names the shape it read.

### 5.15 session.json is read through the bridge in either shape

WHEN `phax adjust-plan` reads a session.json THE system SHALL read it only through the bridge, in either shape, and SHALL read a pre-schema file as the same session without its `version`.

### 5.16 A newer session.json is refused on every path

IF session.json carries a newer stamp THEN `phax adjust-plan` SHALL refuse with the bridge's message, with or without `--new-session`, starting no session and writing neither session.json nor the adjust-plan prompt.

### 5.17 session.json is covered by the behaviour corpus

The behaviour corpus SHALL hold, for `adjust-plan-session`, accepted current cases that together set every property path of its current snapshot, one refused current case per constraint named `constraint <path> <keyword>`, an accepted and a refused pre-schema case with one refused case per constraint of the pre-schema snapshot, and encode cases that set every property path of its current snapshot.

### 5.18 phax ls help says when pullRequest is null

`phax ls --help` SHALL say that pullRequest is null when phax opened no pull request for the run or the run's publication record cannot be read.

### 5.19 The docs say what 0.47.0 does

THE documentation SHALL list `adjust-plan-session` in the README's persisted formats table and drop session.json from the unstamped exceptions there and in docs/json-output.md. It SHALL say in the README that each published JSON Schema refuses what the package refuses, except the named beyond-JSON-Schema rules. In the existing 0.47.0 entry of docs/upgrading.md it SHALL say that session.json is stamped and that phax refuses to rewrite a run file stamped by a newer phax.

## 6. Surface

### cli: phax publish-pr — indicative

Summary: Publishing a run whose publication.json was written by a newer phax is refused before anything is pushed, and the record is left as that phax wrote it.

before:

    $ phax publish-pr garden-sync
    (the branch is pushed, the pull request created or reused, and publication.json overwritten in 0.47.0's shape)

after:

    $ phax publish-pr garden-sync
    /work/garden/.phax/runs/example.garden-sync/publication.json: publication record 0.48.0 is newer than this phax (0.47.0) — upgrade phax to read it
    $? = 1

### cli: phax review-handoff — indicative

Summary: Regenerating the review handoff of a run whose global-file-reconciliation.json was written by a newer phax is refused, and no handoff file is rewritten.

before:

    $ phax review-handoff garden-sync
    (global-file-reconciliation.json and .md, review-handoff.md and final-report.md rewritten)

after:

    $ phax review-handoff garden-sync
    /work/garden/.phax/runs/example.garden-sync/global-file-reconciliation.json: global file reconciliation 0.48.0 is newer than this phax (0.47.0) — upgrade phax to read it
    $? = 1

### cli: phax adjust-plan — indicative

Summary: Adjusting a plan whose session.json was written by a newer phax is refused, with or without --new-session, and no session starts.

before:

    $ phax adjust-plan docs/plans/2612110930-garden-beds-plan.md --landed garden-sync --new-session
    (a new session starts and session.json is replaced unread)

after:

    $ phax adjust-plan docs/plans/2612110930-garden-beds-plan.md --landed garden-sync --new-session
    /work/garden/.phax/runs/example.garden-sync/adjust-plan-sessions/work-garden-docs-plans-2612110930-garden-beds-plan-md/session.json: adjust-plan session 0.48.0 is newer than this phax (0.47.0) — upgrade phax to read it
    $? = 1

### file: <run folder>/adjust-plan-sessions/<plan slug>/session.json — normative

Summary: An adjust-plan session record names its published format, so a tool can validate which provider session adjusts which plan.

before:

    {
      "version": 1,
      "planPath": "/work/garden/docs/plans/2612110930-garden-beds-plan.md",
      "landedRunKey": "example.garden-sync",
      "provider": "claude-code",
      "sessionId": "5c8e1d72-0a4b-4f39-b6e2-9d17c3a0f845",
      "cwd": "/work/garden",
      "createdAt": "2026-12-11T10:05:00.000Z",
      "updatedAt": "2026-12-11T10:05:00.000Z"
    }

after:

    {
      "$schema": "https://docs.phax.run/schemas/adjust-plan-session/0.47.0.json",
      "planPath": "/work/garden/docs/plans/2612110930-garden-beds-plan.md",
      "landedRunKey": "example.garden-sync",
      "provider": "claude-code",
      "sessionId": "5c8e1d72-0a4b-4f39-b6e2-9d17c3a0f845",
      "cwd": "/work/garden",
      "createdAt": "2026-12-11T10:05:00.000Z",
      "updatedAt": "2026-12-11T10:05:00.000Z"
    }

### package: @lbdremy/phax-schemas — indicative

Summary: A records reader can parse and validate an adjust-plan session record in either shape phax wrote.

    import { parseAdjustPlanSession } from "@lbdremy/phax-schemas";

    const parsed = parseAdjustPlanSession(JSON.parse(text));
    if (parsed.ok) parsed.shape;   // "0.47.0" or "pre-schema"

    // json/adjust-plan-session.schema.json

### file: json/security-posture.schema.json (protected glob origin) — indicative

Summary: The security-posture JSON Schema now rejects a protected glob origin of `beforeGate:` with no step id, as the package does.

before:

    { "type": "string", "pattern": "^beforeGate:[\\s\\S]*?$" }

after:

    { "type": "string", "pattern": "^beforeGate:[\\s\\S]+$" }

### cli: phax ls --help — normative

Summary: The help of `phax ls` says that pullRequest is also null when the run's publication record cannot be read.

before:

    … and pullRequest is the URL of the pull request phax opened for the run, or null when it opened none.

after:

    … and pullRequest is the URL of the pull request phax opened for the run, or null when it opened none or its publication record cannot be read.

### file: README.md (Persisted formats) — indicative

Summary: The persisted formats list names the adjust-plan session record, and the only unstamped run-folder JSON file left is the run's copy of phax.json.

before:

    In a run folder, every JSON file phax writes starts with `$schema` except two, which carry an integer `version` instead: the run's copy of `phax.json`, and `adjust-plan-sessions/<plan>/session.json`.

after:

    In a run folder, every JSON file phax writes starts with `$schema` except the run's copy of `phax.json`, which carries an integer `version`. Each format's JSON Schema refuses what the package refuses, except the rules JSON Schema cannot express (a stamp newer than the package, for one).

    | Adjust-plan session | `adjust-plan-session` | `<run folder>/adjust-plan-sessions/<plan>/session.json` | `parseAdjustPlanSession` | `json/adjust-plan-session.schema.json` |

### file: docs/upgrading.md (0.47.0 entry) — indicative

Summary: The 0.47.0 upgrade notes say that eight run files are stamped and that phax refuses to rewrite a run file a newer phax wrote.

before:

    - **Seven run files are stamped.** … `global-file-reconciliation.json` (`global-file-reconciliation`) and `model-resolution.json` (`model-resolution`).
    - **An older `@lbdremy/phax-schemas` cannot read these seven files.**

after:

    - **Eight run files are stamped.** … `model-resolution.json` (`model-resolution`) and `adjust-plan-sessions/<plan>/session.json` (`adjust-plan-session`).
    - **An older `@lbdremy/phax-schemas` cannot read these eight files.**
    - **phax never rewrites a run file a newer phax wrote.** `phax publish-pr`, `phax review-handoff`, `phax adjust-plan` and a phase entry refuse it, naming the file.

### internal: behaviour corpus case marking — indicative

Summary: A corpus author marks a refused case whose rule JSON Schema cannot express, with the rule, and the parity check holds every other case to its snapshot.

before:

    { "name": "refuses a security posture stamped by a newer release", "input": { … }, "expected": { "ok": false, "refusal": "$schema: security-posture 99.0.0 is newer than @lbdremy/phax-schemas {package-version} — upgrade the package" } }

after:

    { "name": "refuses a security posture stamped by a newer release", "input": { … }, "expected": { "ok": false, "refusal": "$schema: security-posture 99.0.0 is newer than @lbdremy/phax-schemas {package-version} — upgrade the package" }, "jsonSchema": { "kind": "beyond", "rule": "the package refuses a stamp newer than its own version" } }

### internal: tests/unit/architecturalGuards.test.ts lifts — normative

Summary: Before the run starts, the operator lifts the schemas closure for these two modules and the bridge-only decoder map for this one format id.

    const CLOSURE_SRC_PENDING = [
      "src/schemas/adjustPlanSession.ts",
      "src/schemas/history/adjust-plan-session/pre-schema.ts",
    ];
    type BridgePendingFormat = "adjust-plan-session";

## 7. Non-goals

- phax.json and its overlays, including the run's copy of phax.json (`stamped-phax-json`).
- Changing writers that already read first: an agent-binding patch still writes nothing, silently, over a binding it cannot read; config-snapshot, code-review-session and security.json rewrites keep their current refusals.
- Editing a released snapshot. A disagreement found in one is listed as a released gap and fixed in that format's next shape, outside this run.
- Editing a frozen module that history.lock.json pins.
- A pull request field in `phax session-info --json` (see q-session-info-pr): `phax ls --json` answers the URL.
- How reading commands show a newer publication.json: `phax ls` keeps the row with pullRequest null.
- Changing what session.json records beyond `$schema` and `version`, which provider `phax adjust-plan` resumes with, or carrying session.json on the records branch.
- A lock between two phax releases writing the same run at once.

## 8. Acceptance criteria

### Publishing refuses a newer publication.json

Given a review_open run whose publication.json is stamped `https://docs.phax.run/schemas/publication/0.48.0.json`, with a fake git remote and a fake GitHub, when `phax publish-pr garden-sync` runs, then it exits non-zero with a message naming publication.json and saying to upgrade phax. The fake remote received no push, no pull request was created or updated, and publication.json and final-report.md are byte for byte as before. (refs §5.1, §5.2)

### The review handoff refuses a newer reconciliation

Given a run in review whose global-file-reconciliation.json is stamped `https://docs.phax.run/schemas/global-file-reconciliation/0.48.0.json`, when `phax review-handoff garden-sync` runs, then it exits non-zero with a message naming global-file-reconciliation.json and saying to upgrade phax. global-file-reconciliation.json, global-file-reconciliation.md, review-handoff.md and final-report.md are byte for byte as before. (refs §5.3, §5.4)

### A fresh phase entry refuses a newer phase file

Given a run about to enter phase-02 fresh, whose phase-02 folder already holds an agent-binding.json stamped `https://docs.phax.run/schemas/agent-binding/0.48.0.json`, with a fake provider, when the run enters phase-02, then the fake provider starts no session. phase-02's agent-binding.json is byte for byte as before, no model-resolution.json or security.json is written there, and the run fails with a message naming phase-02/agent-binding.json and saying to upgrade phax. (refs §5.5, §5.6)

### An older or unreadable file is still replaced

Given a review_open run whose publication.json holds `"version": 1` and no `$schema`, and another whose global-file-reconciliation.json is not JSON, when `phax publish-pr` runs on the first and `phax review-handoff` on the second, then the first run's publication.json is rewritten starting with the publication `$schema` at 0.47.0, and the second run's global-file-reconciliation.json is rewritten starting with its `$schema` at 0.47.0, as each command writes them today. (refs §5.7)

### Both security-posture schemas refuse `beforeGate:`

Given the security-posture `next` and `pre-schema` snapshots, a current document and a version 5 document whose first protected glob has origin `beforeGate:`, and copies with origin `beforeGate:lint`, when each document is validated against its snapshot with Ajv, then each `beforeGate:` document is rejected at `protectedPaths.globs.0.origin` and each `beforeGate:lint` copy validates. The corpus holds a refused current case and a refused pre-schema case with origin `beforeGate:`, which the parity check holds to their snapshots. (refs §5.8)

### The parity check passes on the corpus

Given every registered format's snapshots and behaviour-corpus cases, with security-posture's 'refuses a security posture stamped by a newer release' marked as beyond JSON Schema with its rule, when `pnpm test` runs the parity check, then it passes. Every accepted case validates against the snapshot of the shape the package reads it as, and every refused case is rejected by its snapshot, or is marked beyond JSON Schema with a rule, or is listed as a released gap of a released snapshot. (refs §5.9, §5.10, §5.11)

### The parity check names a gap and a stale mark

Given the corpus with the beyond-JSON-Schema mark removed from 'refuses a security posture stamped by a newer release', and separately a mark added to 'constraint mode enum', when the parity check runs on each, then the first fails naming security-posture, its current shape and 'refuses a security posture stamped by a newer release'. The second fails naming 'constraint mode enum' as rejected by its snapshot although it is marked. (refs §5.10, §5.11)

### A released gap is listed only for a released snapshot

Given a refused case listed as a released gap of a security-posture `next` snapshot, when the parity check runs, then it fails, naming the case and saying the snapshot is unreleased. Every released gap the check accepts names a snapshot a cut release published. (refs §5.12)

### session.json is stamped

Given a landed run with a global-file-reconciliation.json and a fake provider, when `phax adjust-plan <plan> --landed garden-sync` starts a new session, then the session.json under the run's adjust-plan-sessions folder has `$schema` `https://docs.phax.run/schemas/adjust-plan-session/0.47.0.json` as its first key and no `version` key. With `$schema` dropped, it is deep-equal to the file the same event wrote before this change with `version` dropped. (refs §5.13, §5.14)

### A pre-schema session.json is resumed

Given a landed run whose session.json holds `"version": 1`, no `$schema`, and sessionId `5c8e1d72-0a4b-4f39-b6e2-9d17c3a0f845`, when `phax adjust-plan <plan> --landed garden-sync` runs without `--new-session`, then the provider invocation resumes session `5c8e1d72-0a4b-4f39-b6e2-9d17c3a0f845`. session.json is rewritten with the adjust-plan-session `$schema` first, no `version`, a new `updatedAt`, and every other key unchanged. (refs §5.15)

### A newer session.json is refused with and without --new-session

Given a landed run whose session.json is stamped `https://docs.phax.run/schemas/adjust-plan-session/0.48.0.json`, when `phax adjust-plan <plan> --landed garden-sync` runs, once without and once with `--new-session`, then each run refuses with a message naming session.json and saying to upgrade phax. No provider session starts, and session.json and the adjust-plan prompt are byte for byte as before (the prompt absent if it was). (refs §5.16)

### The package reads both shapes of session.json

Given the built `@lbdremy/phax-schemas`, a session.json stamped 0.47.0, and one holding `"version": 1` without `$schema`, when `parseAdjustPlanSession` reads each and `parseDocument` reads the stamped one, then the first parses as shape `0.47.0` (`next` before the cut) and the second as `pre-schema`. parseDocument identifies `adjust-plan-session`, and the package holds `json/adjust-plan-session.schema.json`. (refs §5.14)

### session.json is covered and read only through the bridge

Given the `adjust-plan-session` format registered, its case file, and the restored guard with `decodeAdjustPlanSessionFile` in BRIDGE_ONLY_DECODERS and the two modules in CLOSURE_SRC_ALLOWLIST, when `pnpm check:full` runs, then tests/unit/behaviourCorpus/coverage.test.ts passes for `adjust-plan-session`, with each refused current case named `constraint <path> <keyword>` (for example `constraint provider enum`), the pre-schema cases and encode cases. `pnpm audit:architecture` passes, and no src/ module outside src/schemas/ decodes session.json with a schema of its own. (refs §5.17, §5.15, §5.14)

### phax ls help names both null cases

Given the built CLI, when `phax ls --help` runs, then its text contains `pullRequest is the URL of the pull request phax opened for the run, or null when it opened none or its publication record cannot be read.`. (refs §5.18)

### The docs say what 0.47.0 does

Given the change merged, when the README's 'Persisted formats' section, docs/json-output.md and docs/upgrading.md's 0.47.0 entry are read, then the README table lists `adjust-plan-session` with its location, `parseAdjustPlanSession` and `json/adjust-plan-session.schema.json`, and names the run's copy of phax.json as the only unstamped run-folder JSON file. The README says each JSON Schema refuses what the package refuses except the rules JSON Schema cannot express. docs/json-output.md names only the phax.json copy as unstamped. The 0.47.0 entry (no new entry) says eight run files are stamped, session.json among them, and that phax refuses to rewrite a run file a newer phax wrote. (refs §5.19)

## 9. Open questions

None.

## 9b. Arbitrated questions

### q-session-json — Is session.json stamped in this run, or later with `stamped-phax-json`?

- in-this-run — In this run: `adjust-plan-session` is a new format with a pre-schema shape, read through the bridge — abandons: a smaller run. It needs a guard lift, a frozen pre-schema module and corpus cases, and holds 0.47.0 a little longer
- with-stamped-phax-json — Later, with `stamped-phax-json` — abandons: one release for the run-folder contract: a later release changes a run-folder file's contract again, and refuses or lifts an older session.json

Recommendation: in-this-run — Recommended: in this run. 0.47.0 is already the release that changes the run-folder contract, so stamping session.json now costs one lift and one format. It also fixes a real defect: `--new-session` replaces the file unread. The §5 requirements on session.json, the guard lift in §6 and the session.json criteria assume this option. Choosing the other drops them, and the docs keep session.json as an exception.

Decision: in-this-run — by operator (Rémy Loubradou), 2026-12-11
Why: Decided by the operator on 2026-12-11. Advocate: The strongest case for with-stamped-phax-json: it keeps this run to closing known gaps, with no new format, frozen module or guard lift, so the held 0.47.0 can be cut sooner. Principles: S1, C1, C3. Reversibility: irreversible. Revised: none.

### q-parity-reach — How far does the schema-decoder parity check reach?

- every-format — Every registered format's current and pre-schema snapshots, checked against the behaviour corpus, with beyond-JSON-Schema cases marked and released gaps listed — abandons: some upfront work: listing every case JSON Schema cannot express across all formats, and any released gap the check finds
- security-posture-only — Only security-posture's template literals — abandons: the next gap of the same class, found by a reader, not a test

Recommendation: every-format — Recommended: every format. The direction asks the spec to name the check that keeps each snapshot in agreement with its decoder. A check limited to one construct keeps nothing, because the next refinement or cross-field rule in another format repeats the defect. The upfront listing is bounded by the corpus, which already exists. A released gap cannot be fixed, but listing it is honest and costs nothing more.

Decision: every-format — by operator (Rémy Loubradou), 2026-12-11
Why: Decided by the operator on 2026-12-11. Advocate: The strongest case for security-posture-only: it fixes the one known gap before the cut without holding the release on markings and released gaps in formats this follow-up does not otherwise touch. Principles: S1, C3, C4. Reversibility: cheap. Revised: none.

### q-session-info-pr — Does `phax session-info --json` answer the run's pull request URL, as the stamped-run-files criteria expected?

- leave-to-ls — No: `phax ls --json` answers it, as today — abandons: one command that answers everything about a run
- add-field — Add a `pullRequest` field to `phax session-info --json` — abandons: a smaller JSON contract change in 0.47.0: another field in a published answer, with its own null cases to document

Recommendation: leave-to-ls — Recommended: leave it to `phax ls --json`. `phax ls --json` already answers the URL, documents its null cases, and the tests read it there. The criterion that expected it from session-info was a slip in the spec, not a need a reader has raised. Adding a field to a published answer the week of the cut widens the contract for no reported use.

Decision: leave-to-ls — by operator (Rémy Loubradou), 2026-12-11
Why: Decided by the operator on 2026-12-11. Advocate: The strongest case for add-field: someone inspecting one run with `phax session-info --json` would get its pull request URL there, without a second command and a search through the run list. Principles: S1, S4, S5. Reversibility: cheap. Revised: none.

## 10. Implementation-planning note

Settled:

- Read-first scope is exactly the writers that do not read today: publishing (`phax publish-pr` and run completion's auto-publish), review-handoff generation (`phax review-handoff` and run completion), the fresh phase entry's three files, and `phax adjust-plan` (every path). The other writers named in §1 already read first and are not changed.
- Every refusal over a newer stamp is the bridge's own message. Absent, not-JSON, undecodable and pre-schema reads keep each writer's current outcome.
- Publishing reads publication.json before the push: nothing leaves the machine when it is refused. At run completion the refusal follows auto-publish's existing non-fatal path: the run stays review_open and the message is shown.
- `adjust-plan-session` is a format with a pre-schema shape (not schema-born). Its current shape is stamped 0.47.0 through a `next` snapshot, declared in src/schemas/adjustPlanSession.ts with `decodeAdjustPlanSessionFile`. Its pre-schema shape is the version 1 file in src/schemas/history/adjust-plan-session/pre-schema.ts. A pre-schema read is lifted by dropping `version`, as code-review-session is.
- The parity check runs in `pnpm test`, so in `pnpm check:full`. It covers every registered format's current and pre-schema snapshots. Released snapshots are never edited.
- Docs: there is no docs/format-stability.md on main, and the README's 'Persisted formats' section is the formats page. The README gains the `adjust-plan-session` row and the agreement sentence, and drops session.json from the exceptions. docs/json-output.md names only the phax.json copy as unstamped (adjust-plan writes no written-file record). docs/upgrading.md amends its 0.47.0 entry: 'seven' becomes 'eight' with session.json, and one line says phax refuses to rewrite a run file a newer phax wrote. The `beforeGate:` fix needs no upgrading line, because no release published that snapshot.

Left open:

- How the `beforeGate:` gap is closed: the current schema, the JSON Schema renderer (packages/schemas/build/jsonSchemas.ts), or both. The pre-schema snapshot must stay the render of its frozen module.
- The corpus marking's spelling (`jsonSchema: { kind, rule }` is indicative), where released gaps are listed, and where the parity check lives (beside or replacing the unknown-key test in preSchemaModules.test.ts).
- Which beyond-JSON-Schema cases and released gaps the check finds outside the seven formats. Each is marked or listed in the run. Each one JSON Schema can express in an unreleased snapshot is fixed instead.
- Whether a fresh phase entry can find the three files already present (a re-entry after a failed setup, a reset). The requirement holds either way, and the plan's tests build the folder by hand.
- The exact exit codes and wording of the refusals (indicative in §6), within each command's existing error families.

Constraints:

- Guard lifts, merged before `phax run` as the guard-lifts skill writes them: CLOSURE_SRC_PENDING lists exactly src/schemas/adjustPlanSession.ts and src/schemas/history/adjust-plan-session/pre-schema.ts, and BridgePendingFormat is exactly "adjust-plan-session". adjustPlanSession.ts imports only effect and modules already in CLOSURE_SRC_ALLOWLIST (providerId.ts, schemaUrl.ts). A plan that needs another closure module amends this spec and the lift before the run. Both are restored after the merge.
- Frozen modules import only effect, and once landed are never edited: history.lock.json pins them. The security-posture pre-schema module is not edited.
- 0.47.0 is unreleased and held: new and changed current shapes are stamped 0.47.0 through a `next` snapshot. Snapshots, history.lock.json, the README table's generated parts, phax.usage.kdl and help fixtures are regenerated only through the repo's scripts.
- tests/unit/behaviourCorpus/coverage.test.ts is not protected. `adjust-plan-session` joins WRITTEN_FORMATS, and its `constraint $schema required` reading accepts the pre-schema refusal wording, as the seven formats' readings do.
- No back-compat shims: `version` is absent from the current adjust-plan-session shape, never optional. New fields are required, and enums are explicit.
- Fixtures and examples use made-up names (garden-sync, example.garden-sync, /work/garden, example.com hosts).
- One run, ordered so every phase is green: the `beforeGate:` fix lands before, or with, the parity check that would fail on it.

## 11. Docs page

None — No new page: the README's 'Persisted formats' section (the formats page; docs/format-stability.md does not exist) and the existing 0.47.0 entry of docs/upgrading.md carry every reader-facing change.

## 12. Decision log

- 2026-12-11 q-session-json decided in-this-run — operator (Rémy Loubradou)
- 2026-12-11 q-parity-reach decided every-format — operator (Rémy Loubradou)
- 2026-12-11 q-session-info-pr decided leave-to-ls — operator (Rémy Loubradou)
