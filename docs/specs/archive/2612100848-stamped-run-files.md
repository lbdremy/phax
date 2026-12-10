---
status: Completed
date: 2026-12-10
audience: implementation planning with Claude Code
scope: functional behavior and consumption surface
approved:
  date: 2026-12-10
  baseline: ac259bc
---
# Stamped run files

## 1. Context

phax stamps most of what it writes in a run folder with a `$schema` URL that names a format and the release that last changed its shape. Each of those formats is registered (`FORMAT_IDS`), published in `@lbdremy/phax-schemas` with a JSON Schema per shape, covered by the format-stability promise (a snapshot per release, frozen history modules, behaviour-corpus cases), and read by phax only through the bridge, `src/schemas/persisted.ts`.

Seven JSON files phax writes in a run folder have none of that. The code, read on 2026-12-10, says this:

- `security.json` (a phase folder): `"version": 5`. It is written at a fresh phase entry, when a resume rewrites the posture of the session it starts, at the handoff turn, and when a stop closes. It is read by `phax enter-phase` and continued sessions (to rebuild the posture), by stop closes and resumes (to keep its stop section), and by the final report. Versions 1 to 4 are lifted to version 5 in code. The protected-glob origin `unrecorded` exists only for that version 3 lift.
- `config-snapshot.json` (run folder): `"version": 1`, since 0.45.0. It is written when the run folder is created and by `phax resume --reload-config`, and read only by `phax resume`. The layers are kept as any JSON.
- `publication.json` (run folder): `"version": 1`, written by publishing. It is read for the pull request URL by `phax session-info`/`phax ls` (live and archived runs), by the finding commands and by resume preflight.
- `code-review-session.json` (run folder): `"version": 1`, written and read by `phax review-code`.
- `agent-binding.json` (a phase folder): `"version": 1`. It is written at phase launch and patched as the phase moves on, including by `phax archive`. It is read by resume, `phax enter-phase`, `phax sessions`, `phax session-info`, `phax adjust-plan`, `phax review-code` and publishing.
- `global-file-reconciliation.json` (run folder): no version. It has two unversioned shapes, and the older one (before review corrections) is lifted with `reviewCorrectedInPhases: []`. It is written by `phax review-handoff` and run completion, and read by `phax plans overlap --landed` and `phax adjust-plan` (live or archived runs) and by `phax review-code`.
- `model-resolution.json` (a phase folder): no version, written only at a fresh phase entry as `JSON.stringify` of the resolution, with no schema at all. Files from before 0.45.0 have no `route`. It is read by the phase entry, `phax enter-phase` and stop closes (each through its own partial decoder), and printed raw by `phax session-info --debug`.

What is already true:

- No reader of these files goes through the bridge. Every one decodes the file itself, from `src/app/` or `src/cli/`.
- A phase record on `phax/records/v1` carries `security.json`, `model-resolution.json` and `agent-binding.json` byte for byte. `phax records explain` decodes none of them, and no record carries the four run-level files.
- `phax security status` reads no `security.json`: it reports provider capabilities.
- The review and compliance loaders read `code-review.json` and `compliance-review.json`, which are already stamped, and none of the seven.
- 0.47.0 already refuses to resume, reset or archive a run whose run-status is stamped below current (`LegacyRunRefusedError`, exit 2), before any lock or write. `phax ls`, `phax session-info` and the other reading commands still show such a run. `phax enter-phase` is not among the refused commands.

The operator decided on 2026-12-10, and these decisions are not reopened here:

- The stamps ride 0.47.0's existing refusal of runs started by 0.46: no second refusal, and no lift of an older `security.json` or `config-snapshot.json` in a live run.
- `config-snapshot.json` is its own format, and its layers stay any JSON.
- The seven files go in one run, before the 0.47.0 cut.

Ground read:

- `docs/briefs/stamped-run-files.md` — The brief: the seven unstamped files, the operator's direction and the three decisions of 2026-12-10.
- `src/schemas/persisted.ts` — The bridge: readPersisted / readSchemaBornPersisted, the newer-stamp refusal, withSchemaUrl and currentSchemaUrl. It names none of the seven files today.
- `src/schemas/schemaUrl.ts` — FORMAT_IDS, SCHEMA_BORN_FORMAT_IDS and PreSchemaFormatId: none of the seven is registered.
- `src/schemas/securityPosture.ts` — security.json: version 5 strictly, versions 1 to 4 lifted in code; imports modelRouting.ts and securityConfig.ts; the protected-glob origin `unrecorded` exists only for the version 3 lift.
- `src/schemas/configSnapshot.ts` — config-snapshot.json: version 1, layers decoded as any JSON; declared 'not a published format'.
- `src/schemas/publication.ts` — publication.json: version 1, optional baseBranch, pullRequestUrl, failureReason; a compile-time check against a domain type.
- `src/schemas/codeReviewSession.ts` — code-review-session.json: version 1.
- `src/schemas/phaseAgentBinding.ts` — agent-binding.json: version 1; its schema is also the `binding` of `phax session-info --json`.
- `src/schemas/globalReconciliation.ts` — global-file-reconciliation.json: no version, two unversioned shapes, the older lifted with reviewCorrectedInPhases: [].
- `src/app/executePlan.ts` — The only writer of model-resolution.json (JSON.stringify of the resolution, no schema), the writer of agent-binding.json and of security.json at phase entry and on resume.
- `src/app/interactiveFiles.ts` — readSecurityFile / writeSecurityFile / readPhasePosture, and a partial model-resolution decoder of its own.
- `src/app/agentBinding.ts` — Reads, writes and patches agent-binding.json with node:fs and the schema module's decoder.
- `src/app/configSnapshot.ts` — Writes the snapshot at run start and on --reload-config; resume reads it.
- `src/app/finalReport.ts` — Reads security.json with readSecurityPosture for the Security section.
- `src/app/resolveRunInfo.ts` — Reads publication.json for a live or archived run's pull request URL.
- `src/app/reviewCode.ts` — Writes and reads code-review-session.json; reads agent-binding.json and global-file-reconciliation.json.
- `src/app/generateGlobalReconciliation.ts` — Writes global-file-reconciliation.json with JSON.stringify, no schema.
- `src/app/enterPhase.ts` — Refuses a phase whose model-resolution.json or security.json cannot be read: 'phax will not open its session unconfined'. Not covered by the legacy-run refusal.
- `src/app/runStatusStore.ts` — The 0.47.0 refusal (LegacyRunRefusedError) of runs whose run-status is stamped below current.
- `src/app/securityStatus.ts` — `phax security status` probes providers and reads no security.json.
- `src/app/recordsExplain.ts` — `phax records explain` decodes gate attribution and handoff files, not security, model-resolution or agent-binding.
- `src/domain/records/phaseRecordFiles.ts` — A phase record carries security.json, model-resolution.json and agent-binding.json; no run-level file of the seven is carried.
- `src/cli/definitions/sessionInfo.ts` — `phax session-info --json` answers the decoded binding (with `version`) and, under --debug, the raw model-resolution.json text.
- `src/cli/definitions/review.ts` — `phax review-code` and `phax review-handoff` report code-review-session.json and global-file-reconciliation.json as written files, format null today.
- `src/cli/definitions/agent.ts` — `phax agent resolve --json` declares the resolution's shape from the routing config's literal sets.
- `packages/schemas/src/formats/runDirectory.ts` — The pattern of a run-folder format with a pre-schema shape: defineFormat with preSchema, releases, current.
- `packages/schemas/src/shapes.ts` — The pre-schema refusal wording: 'older than the first release that writes $schema' until a release-named snapshot exists.
- `tests/unit/architecturalGuards.test.ts` — CLOSURE_SRC_ALLOWLIST (exact), the frozen-modules-import-only-effect guard, and BRIDGE_ONLY_DECODERS typed over every FormatId: the only map keyed by format id.
- `.claude/skills/guard-lifts/SKILL.md` — How the two lifts are written before the run and restored after the merge.
- `tests/unit/behaviourCorpus/coverage.test.ts` — Per-format coverage: every path, a refused case per constraint named `constraint <path> <keyword>`, frozen modules, encode cases for WRITTEN_FORMATS; the `$schema required` reading accepts only 'older than phax 0.17.0'.
- `README.md` — 'Persisted formats': the table of stamped formats, and the claim that every file phax writes starts with $schema.
- `docs/upgrading.md` — The 0.47.0 entry: the 0.46 refusal, security.json version 5 and its `handoff` source.
- `docs/security.md` — 'Security Artifacts': a security.json example at version 5 that no longer matches the schema.
- `docs/json-output.md` — Written-file records: `format` is the document's $schema or null.

## 2. Problem

An auditor, a compliance tool or steme cannot validate any of the seven files against a published schema, and `security.json` is the file an auditor reads first. Nothing in the release rehearsal watches them. They change without a snapshot, a frozen shape or a corpus case: the agent-command source `partial`, and now `handoff`, was added to `security.json` "without a version bump" because nothing forced one. Two ways of versioning live side by side: an integer `version` with in-code lifts, and the release stamp with frozen shapes. The first is outside every check. The README says every file phax writes starts with `$schema`, and seven files make that false. Every reader of the seven also decodes the file itself, outside the bridge, so the rule that each persisted file is read in one place, by one decoder per shape, does not hold for them. One of them, `model-resolution.json`, is written with no schema at all.

## 3. Product goal

Every JSON file phax writes in a run folder becomes a stamped format, held to the same contract as every other persisted format. Each starts with `$schema` naming the release that shapes it. Each is published with its JSON Schema in `@lbdremy/phax-schemas`. Each is read by phax only through the bridge, keeps its older shapes in frozen modules, and is covered by the behaviour corpus. The integer `version` is gone from all of them, and the records phax already wrote keep reading. This ships in 0.47.0, which already finishes runs started by 0.46 with 0.46.

> A file phax writes in a run folder has one versioning scheme, the release stamp, and its older shapes are read only by their frozen modules.

## 4. Terminology

- **the seven files** — `security.json`, `config-snapshot.json`, `publication.json`, `code-review-session.json`, `agent-binding.json`, `global-file-reconciliation.json` and `model-resolution.json`, wherever phax writes them in a run folder or a phase folder.
- **stamped format** — A persisted format registered in phax's format ids. Its documents start with `$schema` (`https://docs.phax.run/schemas/<format id>/<X.Y.Z>.json`), and it is published in `@lbdremy/phax-schemas` with a JSON Schema per shape, a snapshot per release and behaviour-corpus cases.
- **current shape** — The shape phax writes now. For the seven formats it is stamped 0.47.0, recorded as the `next` snapshot until 0.47.0 is cut.
- **pre-schema shape** — Every shape of a format that phax wrote before it wrote `$schema`. For the seven formats this is every shape written so far, the integer-`version` shapes included, read by one frozen module named `pre-schema`.
- **frozen module** — A module under `src/schemas/history/<format id>/` whose bytes `packages/schemas/history.lock.json` pins. It imports only effect, and in phax only the bridge imports it.
- **the bridge** — `src/schemas/persisted.ts`: the one module that reads a persisted document by its shape and the only phax module besides each format's declaring module that names that format's file decoder.
- **live-run reader** — A reader whose answer opens, resumes or rewrites a phase session, or rewrites the file it read: phase entry, `phax enter-phase`, a continued session, a stop close, a resume and its preflight, and the final report of a run being finished.
- **reading command** — A command that shows a run or a record without writing its state: `phax ls`, `phax session-info`, `phax sessions`, `phax plans overlap --landed`, `phax adjust-plan`, `phax records explain` and the finding commands' lookup of a run's pull request.
- **constraint case** — A refused behaviour-corpus case named `constraint <path> <keyword>` (for example `constraint mode enum`). It is refused at the path it names, for one constraint of a format's snapshot.

## 5. Functional requirements

### 5.1 Each of the seven files is stamped

THE system SHALL write each of the seven files with `$schema` as its first key, naming its format id at that format's current stamp. The ids are `security-posture` for security.json, `config-snapshot` for config-snapshot.json, `publication` for publication.json, `code-review-session` for code-review-session.json, `agent-binding` for agent-binding.json, `global-file-reconciliation` for global-file-reconciliation.json and `model-resolution` for model-resolution.json.

### 5.2 The integer version goes

THE current shape of each of the seven formats SHALL have no `version` key and SHALL refuse a stamped document that carries one.

### 5.3 Nothing else the files record changes

THE system SHALL write each of the seven files with the same keys and values it wrote for the same event before this change, apart from `$schema` and `version`.

### 5.4 Seven formats with a pre-schema shape

THE system SHALL register each of the seven format ids as a format with a pre-schema shape. Its current shape is stamped 0.47.0, and its pre-schema shape is one frozen module that reads every document of the file that phax wrote without `$schema`.

### 5.5 Published in the schemas package

`@lbdremy/phax-schemas` SHALL publish, for each of the seven formats, the JSON Schema of each of its shapes and a parse function whose success names the shape it read.

### 5.6 The package's upgrade invents nothing

THE package's upgrade of a pre-schema security posture SHALL give `Unknown` for each fact its version did not record: `stop` before version 2, `protectedPaths` before version 3, and each protected glob's origin before version 4. It SHALL never give a value phax did not write.

### 5.7 The snapshot's layers stay any JSON

THE config-snapshot format SHALL constrain `takenAt`, `sources` and `reloads`, and SHALL accept any JSON value in the project layer and any JSON value or null in each overlay layer.

### 5.8 No lift value in the current security shape

THE current security-posture shape SHALL refuse a protected glob whose origin is `unrecorded`.

### 5.9 Read through the bridge only

THE system SHALL read each of the seven files only through bridge readers, and each format's file decoder SHALL be named only by the bridge and by the src/schemas module that declares it.

### 5.10 A file without $schema is read by its frozen shape

WHEN the system reads one of the seven files without `$schema` THE system SHALL decode it only by that format's frozen pre-schema module and report the shape it read as `pre-schema`.

### 5.11 A newer stamp is refused

IF one of the seven files names its format at a release newer than the running phax THEN the system SHALL refuse it, naming the file and saying to upgrade phax.

### 5.12 Live-run readers take only the current shape

IF a live-run reader reads a security.json or a config-snapshot.json in its pre-schema shape THEN the system SHALL treat the file as unreadable, naming the file and its shape, and SHALL NOT lift it to the current shape.

### 5.13 Reading commands keep reading older files

WHEN a reading command reads a publication.json, agent-binding.json, code-review-session.json, global-file-reconciliation.json or model-resolution.json written before `$schema` THE system SHALL read it by its frozen shape and answer with the facts the file records.

### 5.14 Older reconciliation entries keep their lift

WHEN the system reads a global-file-reconciliation.json written before review corrections THE system SHALL read each of its entries with `reviewCorrectedInPhases: []`.

### 5.15 session-info answers the binding without its version

WHEN `phax session-info --json` answers a phase's agent binding THE system SHALL put the binding's recorded facts in `binding` and in `debug.agentBinding`, without `version` or `$schema`, whatever shape the file was read in.

### 5.16 Written-file records name the stamp

WHEN `phax review-code` or `phax review-handoff` reports code-review-session.json or global-file-reconciliation.json as a written file THE system SHALL give that file's `$schema` as the record's `format`.

### 5.17 Covered by the behaviour corpus

THE behaviour corpus SHALL hold, for each of the seven formats: accepted current cases that together set every property path of its current snapshot; one refused current case per constraint of that snapshot, named `constraint <path> <keyword>` and refused at that path; for its pre-schema module, an accepted case, a refused case and one refused case per constraint of the pre-schema snapshot; and encode cases that set every property path of its current snapshot.

### 5.18 The docs name the seven formats

THE system's documentation SHALL list each of the seven formats with its id, its location and its parse function in the README's persisted formats table, and SHALL describe the change in the 0.47.0 entry of docs/upgrading.md, in docs/security.md and in docs/json-output.md.

## 6. Surface

### file: <run folder>/<phase-id>/security.json — normative

Summary: A phase's security posture names its published format and release, so an auditor can validate it against the security-posture JSON Schema.

before:

    {
      "version": 5,
      "mode": "secure",
      "provider": "claude-code",
      "sandboxEnabled": true,
      "filesystem": { "allowRead": ["/work/garden"], "allowWrite": ["/work/garden"] },
      "network": { "profile": "provider-only" },
      "mcp": { "mode": "disabled", "allow": [] },
      "downgraded": false,
      "marks": [],
      "agentCommands": [{ "command": "pnpm test", "source": "gate", "explicit": true, "requiredByPlan": false, "enforcement": "exact", "degraded": false }],
      "skillEditGrants": [],
      "protectedPaths": { "globs": [{ "glob": "phax.json", "origin": "config" }], "enforcement": "enforced" },
      "providerSkippedForSecurity": [],
      "stop": null
    }

after:

    {
      "$schema": "https://docs.phax.run/schemas/security-posture/0.47.0.json",
      "mode": "secure",
      "provider": "claude-code",
      "sandboxEnabled": true,
      "filesystem": { "allowRead": ["/work/garden"], "allowWrite": ["/work/garden"] },
      "network": { "profile": "provider-only" },
      "mcp": { "mode": "disabled", "allow": [] },
      "downgraded": false,
      "marks": [],
      "agentCommands": [{ "command": "pnpm test", "source": "gate", "explicit": true, "requiredByPlan": false, "enforcement": "exact", "degraded": false }],
      "skillEditGrants": [],
      "protectedPaths": { "globs": [{ "glob": "phax.json", "origin": "config" }], "enforcement": "enforced" },
      "providerSkippedForSecurity": [],
      "stop": null
    }

### file: <run folder>/config-snapshot.json — normative

Summary: A run's configuration snapshot names its published format, and its layers stay exactly the JSON phax read.

before:

    {
      "version": 1,
      "takenAt": "2026-12-10T09:14:03.000Z",
      "sources": { "project": "phax.json", "localOverlay": null, "globalOverlay": null },
      "layers": {
        "project": { "version": 1, "protectedPaths": ["phax.json"] },
        "localOverlay": null,
        "globalOverlay": null
      },
      "reloads": []
    }

after:

    {
      "$schema": "https://docs.phax.run/schemas/config-snapshot/0.47.0.json",
      "takenAt": "2026-12-10T09:14:03.000Z",
      "sources": { "project": "phax.json", "localOverlay": null, "globalOverlay": null },
      "layers": {
        "project": { "version": 1, "protectedPaths": ["phax.json"] },
        "localOverlay": null,
        "globalOverlay": null
      },
      "reloads": []
    }

### file: <run folder>/publication.json — normative

Summary: A run's publication record names its published format, so a tool can validate the push and pull request it records.

before:

    {
      "version": 1,
      "enabled": true,
      "provider": "github",
      "remote": "origin",
      "branch": "phax/garden-sync",
      "baseBranch": "main",
      "pushStatus": "pushed",
      "prStatus": "created",
      "pullRequestUrl": "https://github.com/example/garden/pull/42",
      "createdAt": "2026-12-10T10:02:11.000Z"
    }

after:

    {
      "$schema": "https://docs.phax.run/schemas/publication/0.47.0.json",
      "enabled": true,
      "provider": "github",
      "remote": "origin",
      "branch": "phax/garden-sync",
      "baseBranch": "main",
      "pushStatus": "pushed",
      "prStatus": "created",
      "pullRequestUrl": "https://github.com/example/garden/pull/42",
      "createdAt": "2026-12-10T10:02:11.000Z"
    }

### file: <run folder>/code-review-session.json — normative

Summary: A run's code review session record names its published format.

before:

    {
      "version": 1,
      "shortName": "garden-sync",
      "runId": "20261210-0912-garden",
      "provider": "claude-code",
      "sessionId": "0b6f3c2e-5d41-4e7a-9c11-2f8a7d3e9b10",
      "worktreePath": "/work/garden/.phax/worktrees/garden-sync/review",
      "createdAt": "2026-12-10T11:20:00.000Z",
      "updatedAt": "2026-12-10T11:41:37.000Z"
    }

after:

    {
      "$schema": "https://docs.phax.run/schemas/code-review-session/0.47.0.json",
      "shortName": "garden-sync",
      "runId": "20261210-0912-garden",
      "provider": "claude-code",
      "sessionId": "0b6f3c2e-5d41-4e7a-9c11-2f8a7d3e9b10",
      "worktreePath": "/work/garden/.phax/worktrees/garden-sync/review",
      "createdAt": "2026-12-10T11:20:00.000Z",
      "updatedAt": "2026-12-10T11:41:37.000Z"
    }

### file: <run folder>/<phase-id>/agent-binding.json — normative

Summary: A phase's agent binding names its published format, so a tool can validate which provider, model and session ran the phase.

before:

    {
      "version": 1,
      "shortName": "garden-sync", "runId": "20261210-0912-garden",
      "phaseId": "phase-02", "phaseIndex": 1, "phaseName": "Water the beds",
      "provider": "claude-code", "adapter": "claude",
      "model": "claude-sonnet-5-5", "effort": "high",
      "sessionId": "7d2e9a40-1c3b-4f6e-8a5d-0e4b2c9f1a77", "sessionHandle": null,
      "worktreePath": "/work/garden/.phax/worktrees/garden-sync/phase-02",
      "cwd": "/work/garden/.phax/worktrees/garden-sync/phase-02",
      "launchedAt": "2026-12-10T09:30:12.000Z",
      "status": "running"
    }

after:

    {
      "$schema": "https://docs.phax.run/schemas/agent-binding/0.47.0.json",
      "shortName": "garden-sync", "runId": "20261210-0912-garden",
      "phaseId": "phase-02", "phaseIndex": 1, "phaseName": "Water the beds",
      "provider": "claude-code", "adapter": "claude",
      "model": "claude-sonnet-5-5", "effort": "high",
      "sessionId": "7d2e9a40-1c3b-4f6e-8a5d-0e4b2c9f1a77", "sessionHandle": null,
      "worktreePath": "/work/garden/.phax/worktrees/garden-sync/phase-02",
      "cwd": "/work/garden/.phax/worktrees/garden-sync/phase-02",
      "launchedAt": "2026-12-10T09:30:12.000Z",
      "status": "running"
    }

### file: <run folder>/global-file-reconciliation.json — normative

Summary: A run's file reconciliation across phases names its published format, so `plans overlap --landed` footprints can be validated outside phax.

before:

    {
      "files": [{
        "path": "src/beds.ts",
        "plannedInPhases": ["phase-01"], "touchedInPhases": ["phase-01"], "optionalInPhases": [],
        "expectedActions": ["edit"], "actualActions": ["modified"],
        "planned": true, "unplanned": false, "missing": false, "extraTouch": false,
        "attention": "ok", "reviewCorrectedInPhases": [], "status": "matched"
      }],
      "unplanned": [],
      "missing": [],
      "attentionPoints": []
    }

after:

    {
      "$schema": "https://docs.phax.run/schemas/global-file-reconciliation/0.47.0.json",
      "files": [{
        "path": "src/beds.ts",
        "plannedInPhases": ["phase-01"], "touchedInPhases": ["phase-01"], "optionalInPhases": [],
        "expectedActions": ["edit"], "actualActions": ["modified"],
        "planned": true, "unplanned": false, "missing": false, "extraTouch": false,
        "attention": "ok", "reviewCorrectedInPhases": [], "status": "matched"
      }],
      "unplanned": [],
      "missing": [],
      "attentionPoints": []
    }

### file: <run folder>/<phase-id>/model-resolution.json — normative

Summary: A phase's model resolution names its published format, so a tool can validate how the phase's model request was routed.

before:

    {
      "requested": { "model": "claude-sonnet-5-5", "family": "claude-sonnet", "effort": "high" },
      "selected": { "provider": "claude-code", "family": "claude-sonnet", "thinking": "high", "concreteModel": "claude-sonnet-5-5" },
      "relationship": "exact",
      "route": { "kind": "direct" },
      "reason": "claude-code serves claude-sonnet at high"
    }

after:

    {
      "$schema": "https://docs.phax.run/schemas/model-resolution/0.47.0.json",
      "requested": { "model": "claude-sonnet-5-5", "family": "claude-sonnet", "effort": "high" },
      "selected": { "provider": "claude-code", "family": "claude-sonnet", "thinking": "high", "concreteModel": "claude-sonnet-5-5" },
      "relationship": "exact",
      "route": { "kind": "direct" },
      "reason": "claude-code serves claude-sonnet at high"
    }

### package: @lbdremy/phax-schemas — indicative

Summary: A records reader can parse and validate each of the seven run files, any shape phax wrote, with a parse function and a JSON Schema per format.

    import { parseSecurityPosture, toLatestSecurityPosture } from "@lbdremy/phax-schemas";

    const parsed = parseSecurityPosture(JSON.parse(text));
    if (parsed.ok) {
      parsed.shape;                              // "0.47.0" or "pre-schema"
      toLatestSecurityPosture(parsed.value);     // a version 3 file: each glob's origin is Unknown
    }

    // also: parseConfigSnapshot, parsePublication, parseCodeReviewSession,
    //       parseAgentBinding, parseGlobalFileReconciliation, parseModelResolution
    // json/security-posture.schema.json, json/config-snapshot.schema.json, json/publication.schema.json,
    // json/code-review-session.schema.json, json/agent-binding.schema.json,
    // json/global-file-reconciliation.schema.json, json/model-resolution.schema.json

### cli: phax session-info --json — normative

Summary: The agent binding in `phax session-info --json` no longer carries `version`; its other keys are unchanged.

before:

    $ phax session-info garden-sync --json --debug | jq '.binding | keys[0:3]'
    ["adapter", "cwd", "effort"]
    $ phax session-info garden-sync --json --debug | jq '.binding.version, .debug.agentBinding.version'
    1
    1

after:

    $ phax session-info garden-sync --json --debug | jq '.binding | keys[0:3]'
    ["adapter", "cwd", "effort"]
    $ phax session-info garden-sync --json --debug | jq '.binding.version, .debug.agentBinding.version'
    null
    null

### cli: phax review-code --json and phax review-handoff --json — normative

Summary: The written-file records of a review name the format of code-review-session.json and global-file-reconciliation.json instead of null.

before:

    $ phax review-code garden-sync --json | jq '.written[] | select(.path | endswith("code-review-session.json")) | .format'
    null
    $ phax review-handoff garden-sync --json | jq '.written[] | select(.path | endswith("global-file-reconciliation.json")) | .format'
    null

after:

    $ phax review-code garden-sync --json | jq '.written[] | select(.path | endswith("code-review-session.json")) | .format'
    "https://docs.phax.run/schemas/code-review-session/0.47.0.json"
    $ phax review-handoff garden-sync --json | jq '.written[] | select(.path | endswith("global-file-reconciliation.json")) | .format'
    "https://docs.phax.run/schemas/global-file-reconciliation/0.47.0.json"

### cli: phax enter-phase — indicative

Summary: Entering a phase whose security.json was written before `$schema` is refused, naming the file and its shape, instead of lifting it.

before:

    $ phax enter-phase example.garden-sync phase-02
    (a version 4 security.json was lifted to version 5 and the session opened)

after:

    $ phax enter-phase example.garden-sync phase-02
    Cannot rebuild the posture of phase "phase-02": /work/garden/.phax/runs/example.garden-sync/phase-02/security.json: a security posture written before $schema (pre-schema, version 4) is read only as a record — finish this run with the phax that started it. phax will not open its session unconfined.

### internal: tests/unit/architecturalGuards.test.ts lifts — normative

Summary: Before the run starts, the operator lifts the schemas closure for exactly these fourteen modules and the bridge-only decoder map for these seven format ids.

    const CLOSURE_SRC_PENDING = [
      "src/schemas/codeReviewSession.ts",
      "src/schemas/configSnapshot.ts",
      "src/schemas/globalReconciliation.ts",
      "src/schemas/history/agent-binding/pre-schema.ts",
      "src/schemas/history/code-review-session/pre-schema.ts",
      "src/schemas/history/config-snapshot/pre-schema.ts",
      "src/schemas/history/global-file-reconciliation/pre-schema.ts",
      "src/schemas/history/model-resolution/pre-schema.ts",
      "src/schemas/history/publication/pre-schema.ts",
      "src/schemas/history/security-posture/pre-schema.ts",
      "src/schemas/modelResolution.ts",
      "src/schemas/phaseAgentBinding.ts",
      "src/schemas/publication.ts",
      "src/schemas/securityPosture.ts",
    ];
    type BridgePendingFormat = "security-posture" | "config-snapshot" | "publication"
      | "code-review-session" | "agent-binding" | "global-file-reconciliation" | "model-resolution";

## 7. Non-goals

- Files phax does not write (provider transcripts, `*.jsonl` streams), Markdown files, and files under `.phax-context/`.
- Changing what the seven files record: no field is added or removed beyond `$schema` and `version`. Dropping `unrecorded` from the current security-posture origins removes a value phax never wrote.
- The record branch's manifests, which are already stamped.
- A second refusal for runs started by 0.46, or a lift of an older security.json or config-snapshot.json in a live run. A run started by a 0.47.0 pre-release build before this change lands meets its unstamped security.json and config-snapshot.json as unreadable. Finish it with that build, or start its plan again.
- Validating the content of a config snapshot's layers. That waits for `stamped-phax-json`, when each layer names its own shape.
- `phax agent resolve --json`: its answer keeps its current shape, without `$schema`.
- `phax security status`: it reads no security.json, and its answer does not change.
- `phax records explain` decoding the security.json, model-resolution.json and agent-binding.json a record carries: it keeps carrying them as bytes.
- `phax session-info --debug`'s raw model-resolution.json text: it prints the file as written, now with its `$schema`.
- Moving agent-binding.json's file I/O onto the FileSystem port. Only its decoding moves to the bridge.

## 8. Acceptance criteria

### A phase's security.json is stamped

Given a plan with one headless phase and a fake provider, when `phax run` enters phase-01, then phase-01/security.json's first key is `$schema` with the value `https://docs.phax.run/schemas/security-posture/0.47.0.json`, and the file has no `version` key. (refs §5.1, §5.2, §5.4)

### Every run file of the seven is stamped

Given a run that completed, was published to a fake remote and was code-reviewed with a fake provider, when its run folder is read, then config-snapshot.json, publication.json, code-review-session.json, global-file-reconciliation.json, and each phase's agent-binding.json and model-resolution.json start with `$schema` naming `config-snapshot`, `publication`, `code-review-session`, `global-file-reconciliation`, `agent-binding` and `model-resolution` at 0.47.0, and none has a `version` key. (refs §5.1, §5.2)

### Only the stamp and the version change

Given each of the seven files written for the same fixture event before and after this change, when `$schema` is dropped from the new file and `version` from the old one, then the two documents are deep-equal. (refs §5.3)

### A stamped file with a version is refused

Given a publication.json stamped 0.47.0 that also holds `"version": 1`, when the bridge reads it, then the read fails, naming the file and `version`. (refs §5.2, §5.9)

### The package reads both shapes of security.json

Given a security.json stamped 0.47.0 and a version 3 security.json without `$schema`, when `parseSecurityPosture` reads each and `toLatestSecurityPosture` upgrades the second, then the first parses as shape `0.47.0` (or `next` before the cut), the second as `pre-schema`, and each protected glob of the upgraded second has an `Unknown` origin. (refs §5.5, §5.6, §5.10)

### Each format ships a JSON Schema and is identified by its stamp

Given the built `@lbdremy/phax-schemas` package, when `parseDocument` reads one stamped file of each of the seven formats, then each is identified by its format id, and the package holds `json/<format id>.schema.json` for each of the seven ids. (refs §5.5, §5.4)

### The snapshot's layers are any JSON

Given a config-snapshot.json stamped 0.47.0 whose project layer holds a key no phax.json defines, and a copy whose `reloads[0].changed` is the string "yes", when the bridge reads each, then the first reads, and the second is refused at `reloads.0.changed`. (refs §5.7)

### The current security shape refuses `unrecorded`

Given a security.json stamped 0.47.0 whose first protected glob has origin `unrecorded`, when the bridge reads it, then it is refused at `protectedPaths.globs.0.origin`. (refs §5.8)

### Only the bridge names the seven decoders

Given the restored guard, with `decodeSecurityPostureFile`, `decodeConfigSnapshotFile`, `decodePublicationFile`, `decodeCodeReviewSessionFile`, `decodeAgentBindingFile`, `decodeGlobalFileReconciliationFile` and `decodeModelResolutionFile` in BRIDGE_ONLY_DECODERS and the fourteen modules in CLOSURE_SRC_ALLOWLIST, when `pnpm audit:architecture` runs, then it passes, and no src/ module outside src/schemas/ decodes one of the seven files with a schema of its own. (refs §5.9)

### A newer stamp is refused

Given an agent-binding.json stamped `https://docs.phax.run/schemas/agent-binding/0.48.0.json`, when the bridge reads it under phax 0.47.0, then the read fails, naming the file and saying it is newer than this phax (0.47.0) and to upgrade phax. (refs §5.11)

### Entering a phase with a pre-schema security.json is refused

Given a run whose phase-02/security.json holds `"version": 4` and no `$schema`, when `phax enter-phase <run> phase-02` runs, then it refuses with `Cannot rebuild the posture of phase "phase-02"`, naming the file and its pre-schema shape, and opens no session. (refs §5.12)

### Resuming on a pre-schema snapshot is refused

Given a run at the current run-status stamp whose config-snapshot.json holds `"version": 1` and no `$schema`, when `phax resume <run> --yes` runs, then it exits 2 with the config snapshot unreadable error, naming the file and its pre-schema shape, and writes nothing. (refs §5.12)

### Reading commands still read a 0.46 run's files

Given a live run started by phax 0.46 (run-status stamped 0.33.0) whose publication.json and agent-binding.json hold `"version": 1`, whose model-resolution.json has no `route`, and whose global-file-reconciliation.json entries have no `reviewCorrectedInPhases`, when `phax session-info <run> --json` and `phax plans overlap --landed <run> <plan>` run, then session-info answers the run's pull request URL and the phase's provider and model from the binding, and plans overlap answers the run's landed footprint, each entry read with `reviewCorrectedInPhases: []`. (refs §5.13, §5.10, §5.14)

### session-info's binding has no version

Given a phase whose agent-binding.json is stamped 0.47.0, and another run's phase whose agent-binding.json holds `"version": 1`, when `phax session-info <run> --json --debug` runs for each, then neither answer's `binding` nor its `debug.agentBinding` has a `version` or `$schema` key, and both hold the binding's other recorded keys. (refs §5.15)

### Review written-file records name the stamp

Given a run in review, when `phax review-code <run> --json` and `phax review-handoff <run> --json` run, then the written record of code-review-session.json has `format` `https://docs.phax.run/schemas/code-review-session/0.47.0.json`, and that of global-file-reconciliation.json has `format` `https://docs.phax.run/schemas/global-file-reconciliation/0.47.0.json`. (refs §5.16)

### The corpus covers the seven formats

Given the seven format ids registered, with their snapshots and case files, when `pnpm test` runs tests/unit/behaviourCorpus/coverage.test.ts, then it passes for each of the seven. Each refused current case is named `constraint <path> <keyword>` (for example `constraint mode enum` and `constraint agentCommands[].source enum` for security-posture), each pre-schema module has an accepted and a refused case and one per constraint of its snapshot, and each format has encode cases. (refs §5.17, §5.4)

### The docs name the seven formats

Given the change merged, when the README's persisted formats table, docs/upgrading.md's 0.47.0 entry, docs/security.md's security artifacts section and docs/json-output.md are read, then the table lists each of the seven ids with its location and parse function. The 0.47.0 entry says the seven files are stamped, their `version` is gone, an older `@lbdremy/phax-schemas` cannot read them, and `phax session-info --json`'s binding has no `version`. docs/security.md's example starts with the security-posture `$schema`. docs/json-output.md says every file a run writes names its format in a written-file record. (refs §5.18)

## 9. Open questions

None.

## 9b. Arbitrated questions

### q-enter-pre-schema — `phax enter-phase` is not among the commands 0.47.0 refuses for a run started by 0.46, and it rebuilds the phase's posture from security.json. What does it do with that run's unstamped security.json?

- refuse-unreadable — Refuse through today's 'Cannot rebuild the posture' error, naming the file and its pre-schema shape — abandons: entering a 0.46 run's phase with 0.47.0: the operator enters it with 0.46, which started the run
- lift-for-enter — Read the pre-schema posture through its frozen module and rebuild the policy from it for this one command — abandons: the rule that no older security.json is lifted in a live run, which keeps a lift path in phax for one command

Recommendation: refuse-unreadable — It follows the operator's decision as it stands: the run is finished with the release that started it, and the refusal already exists and already says phax will not open the session unconfined. The loss only touches runs started by 0.46, which have to be finished with 0.46 anyway.

Decision: refuse-unreadable — by operator (Rémy Loubradou), 2026-12-10
Why: Decided by the operator on 2026-12-10. Advocate: The strongest case for lift-for-enter: entering a phase is how an operator inspects a paused 0.46 run, and reading its posture through the frozen module would let them do so with the installed phax, under the same confinement the run had, without reinstalling an older release. Principles: S1, C1, C2. Reversibility: cheap. Revised: none.

### q-security-id — Which format id does security.json take? The id becomes part of a permanent published URL.

- security-posture — `security-posture`, the name the code and telemetry give the file's content — abandons: the file-name rule most ids follow (security.json → `security`)
- security — `security`, the file's name — abandons: an id that says what the document holds: `security` reads as the config key or the command group, not a phase's posture

Recommendation: security-posture — Ids already depart from file names when the name is too vague (`status.json` is `phase-status`, `file-reconciliation.json` is `phase-file-reconciliation`), and a URL that names the posture is clearer to an auditor.

Decision: security-posture — by operator (Rémy Loubradou), 2026-12-10
Why: Decided by the operator on 2026-12-10. Advocate: The strongest case for security: someone holding a security.json finds its schema by the file's own name, with no second name to learn, as for publication.json and agent-binding.json. Principles: S1, S10. Reversibility: irreversible. Revised: none.

## 10. Implementation-planning note

Settled:

- The seven format ids are `security-posture`, `config-snapshot`, `publication`, `code-review-session`, `agent-binding`, `global-file-reconciliation` and `model-resolution`. Each is a format with a pre-schema shape (not schema-born), and its current shape is stamped 0.47.0 through a `next` snapshot.
- Each format's pre-schema shape is one frozen module, `src/schemas/history/<format id>/pre-schema.ts`. The shape names the corpus, the package and history.lock.json accept are `pre-schema` and releases, and every shape written so far was written without `$schema`. security-posture: versions 1 to 5 as a union keyed by `version`. config-snapshot, publication, code-review-session and agent-binding: their version 1 shape. global-file-reconciliation: both unversioned shapes, before and after review corrections. model-resolution: the shape with `route` and the shape before 0.45.0 without it.
- Each current shape is declared in its src/schemas module, which declares `decode<Format>File` (`decodeSecurityPostureFile`, `decodeConfigSnapshotFile`, `decodePublicationFile`, `decodeCodeReviewSessionFile`, `decodeAgentBindingFile`, `decodeGlobalFileReconciliationFile`, `decodeModelResolutionFile`). The bridge is the only other module that names it. Every reader in app/ and cli/ goes through a bridge reader, including interactiveFiles' partial model-resolution decoder and the direct decodes in finalReport, adjustPlan, analyzePlanOverlap, reviewCode, findingPullRequest, resolveRunInfo, resumePreflight and agentBinding.
- A bridge reader reports the shape it read. Live-run readers of security.json and config-snapshot.json accept only the current shape (no lift). The other five formats' readers take any shape. The global reconciliation's pre-schema read keeps today's `reviewCorrectedInPhases: []` lift.
- The in-code version 1 to 4 lifts of security.json leave phax's current reader, and `unrecorded` leaves the current origin set. The package's upgrade gives `Unknown` where an older version recorded nothing.
- Docs: the README's 'Persisted formats' table (the page that lists the stamped formats; there is no docs/format-stability.md) gains the seven rows. The 0.47.0 entry of docs/upgrading.md (not a new entry) replaces its two 'security.json is version 5' / 'new agent-command source' lines with the stamped format, and adds the stamps, the dropped `version`, the package upgrade and `phax session-info --json`'s binding. docs/security.md's 'Security Artifacts' example becomes a stamped, current security.json, and 'is version 5' becomes the security-posture format. docs/json-output.md says that the files a run writes all name their format in written-file records.

Left open:

- The package's export names (`parseSecurityPosture`, `toLatestSecurityPosture`, …) follow the existing `parse<Format>` / `toLatest<Format>` pattern; their final spelling is the planner's.
- The bridge readers' names and return types, and how a live-run reader words its refusal of a pre-schema file (indicative above).
- Whether model-resolution.json readers that need only `selected` take the pre-schema shape as is, or through a view the bridge builds.
- Option ids of the two open questions are decided by the operator before approval; the plan follows `refuse-unreadable` and `security-posture` unless told otherwise.

Constraints:

- Guard lifts, merged before `phax run`, as the guard-lifts skill writes them. CLOSURE_SRC_PENDING lists exactly the fourteen modules of the internal surface element above, and BRIDGE_ONLY_DECODERS excludes exactly the seven new ids as pending. No other src/ module may join the schemas package closure. The seven current-shape modules import only effect, their own frozen module, and modules already in CLOSURE_SRC_ALLOWLIST (providerId.ts, questions.ts, strictString.ts, refusal/*). They import no config schema: securityPosture.ts stops importing modelRouting.ts and securityConfig.ts, and modelResolution.ts takes its literal sets from neither. publication.ts's compile-time check against the domain's PublicationRecord moves out of the format module. A plan that needs another module amends this spec and the lift before the run.
- Frozen modules import only effect: each pre-schema module declares its own literal sets. Once a frozen module lands it is never edited, because history.lock.json pins it.
- tests/unit/behaviourCorpus/coverage.test.ts is not protected, and the run changes it. The seven ids join WRITTEN_FORMATS, each written through its format's Schema encoder (model-resolution.json and global-file-reconciliation.json gain one). The `constraint $schema required` reading accepts the package's pre-schema refusal for a format with no release-named snapshot yet ('older than the first release that writes $schema') and, after the cut, 'older than phax 0.47.0'. The reading must not accept only 0.17.0.
- No back-compat shim: `version` is absent from every current shape, never optional. Older shapes are read only by their frozen module.
- Fixtures and examples use made-up names (garden-sync, /work/garden, example.com hosts).
- One run, ordered so that every phase is green. First, the shared work: the bridge's pattern for a format whose live readers take only the current shape, and the corpus coverage change. Then one format per phase, each registered complete in its phase (id, snapshots, frozen module, history lock, package format, bridge reader, readers moved, corpus and encode cases), from fewest readers to most: code-review-session, publication, agent-binding (with `phax session-info --json`), model-resolution, global-file-reconciliation, config-snapshot, security-posture. Docs come last.

## 11. Docs page

Page: docs/security.md

Reader: An auditor or compliance tool reading a phase's security.json from a run folder or a record. They want to validate it against a published schema and know which phax release shaped it.

Example: A phase's security.json starting with `"$schema": "https://docs.phax.run/schemas/security-posture/0.47.0.json"`, validated with `parseSecurityPosture` from `@lbdremy/phax-schemas`. A version 4 file from an older record parses as `pre-schema`, and `toLatestSecurityPosture` upgrades it, never inventing a fact.

## 12. Decision log

- 2026-12-10 q-enter-pre-schema decided refuse-unreadable — operator (Rémy Loubradou)
- 2026-12-10 q-security-id decided security-posture — operator (Rémy Loubradou)
