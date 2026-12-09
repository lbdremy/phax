---
status: Completed
date: 2026-12-07
audience: implementation planning with Claude Code
scope: functional behavior and consumption surface
approved:
  date: 2026-12-07
  baseline: bcfc6e2
---
# The phase handoff is an answer

## 1. Context

At the end of every headless phase, after the gates pass and phax commits, phax reconciles the phase commit against the phase's planned files and writes file-reconciliation.json and .md (format phase-file-reconciliation, stamp 0.26.0). It then resumes the phase session for the handoff turn, whose prompt lists the deviations (unplanned created, unplanned edited, planned-but-not-created, planned-but-not-edited) and asks the agent to write `.phax-context/phase-handoff.md` with four headings: `## What was delivered`, `## Key decisions and why`, `## Exact locations (file paths and exported names)`, `## What the next phase needs to know`, justifying each deviation under the last.

phax then checks two things. A missing heading (substring test, `validateHandoffSections`) stops the phase in `handoff_failed` through `HandoffMissing`, and `phax run` fails with the generic exit 1. A deviation path that does not appear literally in the text (`findUnexplainedDeviations`) only logs a warning. The Markdown is copied to the phase folder as `phase-handoff.md`, and every later reader reads that text: the next phase's prompt, the stop seeds, the review handoff, the compliance review (asked whether deviations were justified in it), and the PR body, whose "Unexplained deviations" list and per-phase "N deviations, M unexplained" count come from the same literal match run-wide (`findUnexplainedGlobalDeviations`, now in `src/domain/reconciliation/explained.ts`). `phax records explain` only says whether the file is present.

Renames and deletions are already detected: the reconciliation carries `renames` and `deletions`, and both set `hasDeviations`. But the deviation list the handoff is asked about leaves them out, so an unplanned deletion is never asked for. Meanwhile a planned path that was renamed away or deleted is also reported as planned-but-not-edited, and a run-wide rename keeps its old planned path `missing`.

The brief (measured 2026-11-13 on phax's own records) counts 345 phases with both files, 42 warned, and 3,623 of 4,003 deviation paths not named literally. Read by hand, the warned handoffs mostly do justify their deviations, by folder or by kind (renames, deletions). Another project's run the same day warned on 4 of its first 5 phases (88 paths), each justified in one or two lines.

Structured documents already exist (`docs/structured-answers.md`): one strict schema published in `@lbdremy/phax-schemas`, the decoder as the only judge, and a corrective resume on refusal. The interactive handoff (`interactive-handoff`) is one of them. Inside a phase worktree, the phase guard lets only `phax brief`, `phax architecture`, `phax schema upgrade` and read-only commands run; phax runs stay autonomous and never stop to ask.

Ground read:

- `docs/briefs/phase-handoff-answered.md` — The brief: its Settled list (structured document, two-step validation, resume on refusal, check command, every reader on the document, provider-agnostic) is the operator's; its measures (2026-11-13) are cited as the brief's, not re-measured.
- `src/app/handoffGeneration.ts` — The handoff turn today: buildHandoffPrompt and buildDeviationBlock ask for `.phax-context/phase-handoff.md`; validateHandoffSections checks the four headings by substring; findUnexplainedDeviations only logs a warning; the Markdown is copied to the phase folder as phase-handoff.md.
- `src/app/handoffGuidance.ts` — REQUIRED_HANDOFF_SECTIONS (the four headings) and HANDOFF_GUIDANCE_LINES, also injected into every phase prompt by src/app/promptGeneration.ts, which asks the phase turn itself to write phase-handoff.md.
- `src/domain/reconciliation/reconcile.ts` — Renames and deletions are already collected (`renames`, `deletions`) and set hasDeviations, but a planned path that was renamed away or deleted is also listed in missingPlannedEdit/missingPlannedCreate.
- `src/domain/reconciliation/explained.ts` — deviationPaths covers only unplanned and missing lists (renames and deletions are never asked for); findUnexplainedDeviations and findUnexplainedGlobalDeviations are the literal substring match; the latter now lives here and is imported by prBody.ts.
- `src/domain/reconciliation/global.ts` — The run-wide reconciliation; a rename accumulates on its new path only, so a planned old path stays `missing` run-wide.
- `src/domain/reconciliation/render.ts` — file-reconciliation.md tells the agent to explain deviations under the Markdown heading.
- `src/schemas/reconciliation.ts` — file-reconciliation.json, format phase-file-reconciliation, current stamp 0.26.0; history holds pre-schema and 0.17.0.
- `src/schemas/interactiveHandoff.ts` — The strict-document pattern: answerSchemaUrlField, every key required, onExcessProperty error.
- `src/domain/session/structuredCalls.ts` — The nine structured calls and how each provider is handed the schema; the handoff is not added to them, as its document is a file written through phax commands.
- `docs/structured-answers.md` — One schema handed three ways, the decoder as the only judge, the one corrective resume.
- `src/app/handoffInjection.ts` — Next-phase prompt reads phase-handoff.md as text; committedHandoffIsValid re-runs validateHandoffSections and drives resume's owed-handoff predicate (src/app/resume.ts readOwedHandoffs).
- `src/domain/publish/prBody.ts` — Needs your review → Unexplained deviations and the per-phase `N deviations, M unexplained` count come from the literal match.
- `src/app/loadReviewHandoffInputs.ts` — The review handoff inlines each phase-handoff.md.
- `src/app/reviewCompliance.ts` — The compliance review inlines phase-handoff.md; src/domain/review/compliancePrompt.ts asks whether deviations were justified in it.
- `src/app/recordsExplain.ts` — records explain reports only `handoffPresent` (phase-handoff.md present or not); src/domain/records/phaseRecordFiles.ts allowlists phase-handoff.md.
- `src/domain/interactive/seed.ts` — Stop seeds carry earlier phases' handoffs and a held phase's validated handoff; src/app/interactiveFiles.ts reads them.
- `src/domain/reducer.ts` — HandoffMissing moves a phase to handoff_failed { missing } (passed → running/handoff_failed, committed → interrupted/handoff_failed); `missing` is not persisted (src/schemas/status.ts stores the state literal only).
- `docs/state-machine.md` — HandoffRequested, HandoffValidated, HandoffMissing (missingSections), HandoffTurnFailed, handoff_failed.
- `src/domain/security/phaseGuard.ts` — Inside a phase worktree only `brief`, `architecture`, `schema upgrade` and read-only commands are allowed; every command must be classified.
- `src/cli/definitions/runOutcome.ts` — The `paused` outcome's reasons (limit, network, handoff-turn, gates-exhausted, …); an incomplete handoff today is not a paused outcome but a generic failure, exit 1.
- `README.md` — Exit codes table (0, 1, 2, …, 64, 70, 130) and `fileReconciliation.mode` (report_only | warn), which only logs.
- `docs/json-output.md` — run/resume `paused` outcome and its exit codes; records explain JSON.
- `docs/upgrading.md` — Release-by-release entries for anything that asks something of the user.
- `tests/unit/architecturalGuards.test.ts` — CLOSURE_SRC_ALLOWLIST lists every src/ module of the schemas package closure exactly.
- `tests/behaviourCorpus/cases/formats/phase-file-reconciliation.json` — The format corpus; interactive-handoff.json is the model for a strict document format.
- `docs/briefs/phax-do.md` — The next spec in the queue: one phase, no plan file, planned files on the command line, hands back that phase's handoff.

## 2. Problem

The handoff is the one place where an agent says why its phase did not do what the plan said, and phax cannot read it. Matching paths against free text calls a justification by folder or by kind ("the case sources under `app/src/`", "these are git renames") unexplained. The measures show most warnings are false. The warning never goes back to the agent, so even a real unexplained deviation is never asked about again. The same false matches fill the PR body's "Needs your review", so the operator and the reviewer learn to ignore the list, real gaps included. The reconciliation adds false deviations of its own: a rename or a `git rm` of a planned file reads as a missing planned file, while an unplanned deletion is never asked about at all. The format is free Markdown, so a heading typo stops a phase while a handoff that skips every deviation passes, and no reader can tell which deviation a sentence covers.

## 3. Product goal

A phase's handoff becomes a structured document with a published schema, which the agent fills through phax commands from a file phax prepares with every deviation of the reconciliation already listed. phax judges it by exact coverage: every deviation is covered by exactly one justification that names its path. The agent can run phax's own check before it ends its turn. A refused handoff goes back to the same session with the reasons, twice at most; if gaps remain, the run goes on and the exact uncovered or unknown paths are recorded and shown in the PR body and the review handoff. Every reader of a handoff reads that document, so a deviation listed for review is one that was really left unexplained. The document asks nothing of a plan beyond the phase's own reconciliation, so a single phase run without a plan (`phax-do`) hands back the same document.

> A deviation is justified only by an entry that names it; phax decides coverage by comparing paths, never by searching text.

## 4. Terminology

- **phase handoff document** — The `phase-handoff` format: what a headless phase hands to its readers (what was delivered, its key decisions, the exact locations, what the reader must know), the phase's deviations by kind and path, and its deviation justifications. Strict: every key required, an unknown key refused.
- **handoff draft** — The file `.phax-context/handoff.json` that phax writes before the handoff turn, listing every deviation of the phase and no justification yet, and that the agent fills only through `phax handoff` commands; it is the document the turn leaves behind.
- **deviation** — One entry of the phase's reconciliation that the handoff must justify, identified by one path and one kind: `unplanned-created`, `unplanned-edited`, `missing-create`, `missing-edit`, `renamed` (identified by its new path, carrying its old one) or `deleted`. Optional files, action mismatches and review corrections are not deviations.
- **justification** — One entry of the document's `deviationJustifications`: an explicit list of deviation paths and one reason that covers all of them.
- **coverage check** — The second validation step, after the decoder: the draft lists exactly the phase's deviations, every deviation is named by exactly one justification, and every path a justification names is a deviation of this phase.
- **finding** — One reason the decoder or the coverage check refuses a handoff, naming the field and, for coverage, the path and its deviation kind.
- **gap** — A coverage finding that remains after the last corrective resume: an uncovered, unknown or twice-named path.
- **corrective resume** — phax resuming the same agent session with a refused handoff's findings and asking the agent to fix its draft.
- **legacy handoff** — A phase-handoff.md with no phase-handoff.json beside it, written by a phax before this change.

## 5. Functional requirements

### 5.1 The handoff is a structured document

The system shall accept a headless phase's handoff only as a `phase-handoff` document carrying what was delivered, the key decisions with their reasons, the exact locations, what the reader must know, the phase's deviations by kind and path, and the deviation justifications.

### 5.2 Strict decoding

IF the handoff draft is missing, is a symbolic link, is not JSON, lacks a key, carries an unknown key, has a value of the wrong shape, leaves `delivered` empty or leaves a justification's reason empty THEN the system SHALL refuse it with a decoder finding naming the file or the field.

### 5.3 Renames and deletions are deviation kinds

The system shall report each deviation of a phase as exactly one of `unplanned-created`, `unplanned-edited`, `missing-create`, `missing-edit`, `renamed` or `deleted`, with one entry per path.

### 5.4 A moved planned file is not missing

IF a planned file was renamed or deleted in the phase commit THEN the system SHALL report it as a `renamed` or `deleted` deviation and not as a missing planned file.

### 5.5 Every deviation is covered

IF a deviation of the phase is named by no justification THEN the system SHALL give a finding naming the deviation's path and kind.

### 5.6 Each deviation is covered once

IF a deviation path is named by more than one justification, or twice in one THEN the system SHALL give a finding naming the path and the justifications that name it.

### 5.7 No unknown path

IF a justification names a path that is not a deviation of the phase THEN the system SHALL give a finding naming that path, and, when the path is the old path of a rename, the new path to name instead.

### 5.8 The draft lists exactly the phase's deviations

IF the draft's `deviations` list differs from the phase's reconciliation THEN the system SHALL give a finding naming each deviation added, dropped or changed.

### 5.9 No text matching

The system shall decide whether a deviation is justified only from the paths the justifications list, never from the presence of a path in any text of the handoff.

### 5.10 The draft starts with every deviation listed

WHEN the handoff turn starts THE system SHALL write `.phax-context/handoff.json` as a `phase-handoff` document listing every deviation of the phase's reconciliation by kind and path, `renamed` and `deleted` included, with no justification yet and every section field empty.

### 5.11 The agent justifies deviations through a command

WHEN `phax handoff justify <path>... --why <text>` runs inside a phase worktree THE system SHALL add to the draft one justification naming exactly those paths with that reason, and exit 0.

### 5.12 justify refuses unknown and covered paths

IF a path given to `phax handoff justify` is not a deviation of the phase or is already covered by another justification THEN the system SHALL refuse with exit 1, naming the path, and leave the draft unchanged.

### 5.13 Malformed handoff calls are refused

IF `phax handoff justify` gets no path or an empty `--why`, or `phax handoff add` gets an unknown field, an empty value or a missing required flag THEN the system SHALL refuse the call with exit 64 and leave the draft unchanged.

### 5.14 The agent fills the sections through a command

WHEN `phax handoff add <field> <value>` runs inside a phase worktree THE system SHALL append the value to the named section field of the draft (`delivered`, `decision` with `--why`, `location` with `--names`, `must-know`) and exit 0.

### 5.15 phax judges the file the turn leaves

WHEN the handoff turn ends THE system SHALL read `.phax-context/handoff.json` and judge it with the decoder and the coverage check, whatever wrote it.

### 5.16 A refused handoff is asked again

WHEN the decoder or the coverage check refuses the draft and fewer than two corrective resumes have been made THE system SHALL resume the same session with every finding, each naming its uncovered or unknown path, and ask the agent to fix the draft.

### 5.17 Asks that run out leave a warning, not a stop

IF the draft decodes but the coverage check still gives findings after the second corrective resume THEN the system SHALL accept the handoff as it stands, let the phase and the run go on without entering `handoff_failed`, and record each remaining gap with its exact path.

### 5.18 No handoff at all stops the phase

IF the draft is still refused by the decoder after the second corrective resume, so the phase has no handoff at all THEN the system SHALL stop the phase in `handoff_failed`, print the findings, and end `phax run` or `phax resume` with exit 1 and a `paused` outcome whose reason is `handoff-refused`.

### 5.19 Gaps are recorded

WHEN a handoff is accepted with gaps THE system SHALL write them to phase-handoff-findings.json in the phase folder, and the phase record SHALL carry it.

### 5.20 The agent's check command

WHEN `phax handoff check [file|-]` runs inside a phase worktree THE system SHALL print every finding the decoder and the coverage check would give for that document, the draft by default, against the phase's reconciliation, and exit 0 when there is none and 1 otherwise.

### 5.21 One check, never two copies

The system shall give the same findings from `phax handoff check` as from its own check after the handoff turn, for the same document and the same reconciliation.

### 5.22 The deviation list, ready to paste

WHEN `phax handoff deviations` runs inside a phase worktree THE system SHALL print each deviation of the phase with its kind, then the deviation paths as one JSON array ready to paste into a command.

### 5.23 Allowed inside a phase worktree

WHILE the working directory is a phase worktree THE phase guard SHALL let `phax handoff check`, `phax handoff deviations`, `phax handoff justify` and `phax handoff add` run, as commands that write nothing but the draft under `.phax-context/`, as `phax schema upgrade` writes only the working tree's local schemas.

### 5.24 Granted on every provider

The system shall grant the handoff turn's agent `phax handoff justify`, `phax handoff add`, `phax handoff check` and `phax handoff deviations` on Claude Code, Codex and Mistral Vibe, as it grants `phax brief`.

### 5.25 Refused outside a phase

IF a `phax handoff` command runs outside a phase worktree, or the worktree holds no reconciliation for its phase THEN the system SHALL refuse with exit 1 and a sentence saying it works on a phase worktree's handoff draft and reconciliation.

### 5.26 The handoff prompt names the draft and the tools

The system shall state, in the handoff turn's prompt, the draft's path, the phase's deviations, the document's schema and the `phax handoff` commands, naming no provider.

### 5.27 Provider-agnostic document

The system shall ask Claude Code, Codex and Mistral Vibe for the same `phase-handoff` document through the same commands, hand no provider an answer schema for the handoff turn, and judge every draft with the same decoder and coverage check.

### 5.28 Recorded as document and rendering

WHEN a handoff is accepted, with or without gaps, THE system SHALL write the document as phase-handoff.json and its Markdown rendering as phase-handoff.md in the phase folder, and the phase record SHALL carry both.

### 5.29 Every reader reads the document

The system shall give the next phase's prompt, the stop seeds, the review handoff and the compliance review the Markdown rendered from the phase's handoff document, deviation justifications included, and the review handoff the phase's gaps.

### 5.30 PR body from justifications and gaps

The system shall build the PR body's per-phase deviation counts from the handoff documents' justifications, list each justification with its phase, its path count and its reason, and list under "Needs your review" each recorded gap with its exact path, its phase and its kind.

### 5.31 records explain reads the document

WHEN `phax records explain` shows a phase record THE system SHALL report whether its handoff is structured or legacy, and for a structured one its deviation, justification and gap counts.

### 5.32 Usable without a plan

The system shall prepare, fill, validate, render and check a handoff document from the phase's own reconciliation alone, requiring no plan file, no other phase and no next phase.

### 5.33 Runs started before the upgrade

WHILE a run holds legacy handoffs THE system SHALL read each one as it was written, count it as a valid handoff for resume, and report its phase's deviations as not checked instead of matching paths in its text.

## 6. Surface

### file: phase-handoff document — indicative

Summary: The phase handoff is a JSON document with a published schema that lists the phase's deviations, and each deviation is justified by an entry that lists the paths it covers.

before:

    .phax-context/phase-handoff.md

    ## What was delivered
    - src/app/exportInvoices.ts: the CSV export use case
    ## Key decisions and why
    - Amounts in minor units: the ledger stores cents
    ## Exact locations (file paths and exported names)
    - src/app/exportInvoices.ts — exportInvoices, ExportError
    ## What the next phase needs to know
    - The fixtures under tests/fixtures/invoices/ were named by folder in the plan.
    - csv.ts moved to src/app/; it is a git rename.

after:

    {
      "$schema": "https://docs.phax.run/schemas/phase-handoff/0.47.0.json",
      "delivered": ["src/app/exportInvoices.ts: the CSV export use case"],
      "decisions": [{ "decision": "Amounts in minor units", "why": "the ledger stores cents" }],
      "locations": [{ "path": "src/app/exportInvoices.ts", "names": ["exportInvoices", "ExportError"] }],
      "mustKnow": ["An export reads at most 10 000 invoices per call"],
      "deviations": [
        { "kind": "renamed", "path": "src/app/csv.ts", "from": "src/legacy/csv.ts" },
        { "kind": "unplanned-created", "path": "tests/fixtures/invoices/a.csv" },
        { "kind": "unplanned-created", "path": "tests/fixtures/invoices/b.csv" }
      ],
      "deviationJustifications": [
        { "paths": ["tests/fixtures/invoices/a.csv", "tests/fixtures/invoices/b.csv"],
          "why": "fixtures the plan named by folder" },
        { "paths": ["src/app/csv.ts"], "why": "moved from src/legacy/ so the export owns it" }
      ]
    }

### file: handoff draft — indicative

Summary: Before the handoff turn, the worktree holds a draft handoff with every deviation of the phase already listed by kind and path and none justified yet.

    .phax-context/handoff.json
    {
      "$schema": "https://docs.phax.run/schemas/phase-handoff/0.47.0.json",
      "delivered": [],
      "decisions": [],
      "locations": [],
      "mustKnow": [],
      "deviations": [
        { "kind": "renamed", "path": "src/app/csv.ts", "from": "src/legacy/csv.ts" },
        { "kind": "deleted", "path": "src/legacy/format.ts" },
        { "kind": "unplanned-created", "path": "tests/fixtures/invoices/a.csv" },
        { "kind": "unplanned-created", "path": "tests/fixtures/invoices/b.csv" },
        { "kind": "missing-edit", "path": "docs/export.md" }
      ],
      "deviationJustifications": []
    }

### cli: phax handoff justify / phax handoff add — normative

Summary: Inside a phase worktree, an agent fills its handoff draft with commands, one justification for several paths at once, and phax refuses a path that is not a deviation or is already covered.

    $ phax handoff justify tests/fixtures/invoices/a.csv tests/fixtures/invoices/b.csv --why "fixtures the plan named by folder"
    ✓ 1 justification covers 2 deviations (3 deviations still need a reason)
    $? = 0

    $ phax handoff justify tests/fixtures/invoices/a.csv docs/export.md --why "kept as planned"
    ✗ tests/fixtures/invoices/a.csv is already covered by deviationJustifications[0]; the draft is unchanged
    $? = 1

    $ phax handoff justify src/legacy/csv.ts --why "moved"
    ✗ src/legacy/csv.ts is not a deviation of this phase; it is the old path of the rename to src/app/csv.ts, name src/app/csv.ts
    $? = 1

    $ phax handoff justify docs/export.md --why ""
    ✗ --why must not be empty
    $? = 64

    $ phax handoff add delivered "src/app/exportInvoices.ts: the CSV export use case"
    $ phax handoff add decision "Amounts in minor units" --why "the ledger stores cents"
    $ phax handoff add location src/app/exportInvoices.ts --names exportInvoices,ExportError
    $ phax handoff add must-know "An export reads at most 10 000 invoices per call"
    ✓ added to .phax-context/handoff.json
    $? = 0

### cli: phax help handoff — indicative

Summary: An agent or a person can read, in phax's help, what each handoff command does, its flags and its exit codes.

    $ phax help handoff
    phax handoff — fill and check a phase's handoff draft (.phax-context/handoff.json), inside a phase worktree

      justify <path>... --why <text>   one justification covering the named deviation paths
      add <field> <value> [--why <text>] [--names <a,b>]
                                       append to a section: delivered | decision (--why) | location (--names) | must-know
      check [file|-]                   print what phax would refuse; the draft by default
      deviations                       list the phase's deviations with their kinds, then the paths as a JSON array

    Exit codes: 0 done or accepted · 1 refused (a path that is not a deviation, a path already covered, findings, or not a phase worktree) · 64 refused call (no path, empty --why, unknown field)

### cli: phax handoff check — normative

Summary: Inside a phase worktree, an agent can check its handoff draft against the phase's deviations before ending its turn, and gets exactly the findings phax would refuse it with.

    $ phax handoff check
    ✗ handoff refused: 3 findings
      deviation "src/app/csv.ts" (renamed from src/legacy/csv.ts) is covered by no justification
      deviationJustifications[1].paths[0]: "src/legacy/csv.ts" is not a deviation of this phase; it is the old path of the rename to src/app/csv.ts, name src/app/csv.ts
      deviationJustifications[2].paths[0]: "tests/fixtures/invoices/a.csv" is also named by deviationJustifications[0]
    $? = 1

    $ phax handoff check - < other-draft.json
    ✓ handoff accepted: 5 deviations, 2 justifications
    $? = 0

    $ phax handoff check      # outside a phase worktree
    ✗ phax handoff check works on a phase worktree's handoff draft and reconciliation; run it inside the phase worktree
    $? = 1

### cli: phax handoff deviations — indicative

Summary: Inside a phase worktree, an agent can list the phase's deviations with their kinds and copy the paths straight into a command.

    $ phax handoff deviations
    renamed            src/app/csv.ts  (from src/legacy/csv.ts)
    deleted            src/legacy/format.ts
    unplanned-created  tests/fixtures/invoices/a.csv
    unplanned-created  tests/fixtures/invoices/b.csv
    missing-edit       docs/export.md

    ["src/app/csv.ts", "src/legacy/format.ts", "tests/fixtures/invoices/a.csv", "tests/fixtures/invoices/b.csv", "docs/export.md"]
    $? = 0

### file: file-reconciliation.json — indicative

Summary: A phase's reconciliation lists its deviations by kind, and a renamed or deleted planned file is a rename or a deletion rather than a missing file.

before:

    {
      "$schema": "https://docs.phax.run/schemas/phase-file-reconciliation/0.26.0.json",
      "phaseId": "phase-02",
      "missingPlannedEdit": ["src/legacy/csv.ts", "src/legacy/format.ts", "docs/export.md"],
      "unplannedCreated": ["tests/fixtures/invoices/a.csv", "tests/fixtures/invoices/b.csv"],
      "deletions": ["src/legacy/format.ts"],
      "renames": [{ "from": "src/legacy/csv.ts", "to": "src/app/csv.ts" }],
      "hasDeviations": true
    }

after:

    {
      "$schema": "https://docs.phax.run/schemas/phase-file-reconciliation/0.47.0.json",
      "phaseId": "phase-02",
      "missingPlannedEdit": ["docs/export.md"],
      "unplannedCreated": ["tests/fixtures/invoices/a.csv", "tests/fixtures/invoices/b.csv"],
      "deletions": ["src/legacy/format.ts"],
      "renames": [{ "from": "src/legacy/csv.ts", "to": "src/app/csv.ts" }],
      "deviations": [
        { "kind": "renamed", "path": "src/app/csv.ts", "from": "src/legacy/csv.ts" },
        { "kind": "deleted", "path": "src/legacy/format.ts" },
        { "kind": "unplanned-created", "path": "tests/fixtures/invoices/a.csv" },
        { "kind": "unplanned-created", "path": "tests/fixtures/invoices/b.csv" },
        { "kind": "missing-edit", "path": "docs/export.md" }
      ],
      "hasDeviations": true
    }

### file: phase folder handoff files — normative

Summary: Each headless phase folder, and its record, holds the accepted handoff as phase-handoff.json beside the phase-handoff.md rendered from it.

before:

    ~/.phax/runs/<namespace>.<name>/phase-02/phase-handoff.md      copied from the agent's Markdown

after:

    ~/.phax/runs/<namespace>.<name>/phase-02/phase-handoff.json    the accepted document
    ~/.phax/runs/<namespace>.<name>/phase-02/phase-handoff.md      rendered from it by phax

### file: phase-handoff-findings.json — indicative

Summary: A phase whose handoff was accepted with gaps keeps the exact uncovered, unknown or twice-named paths in its record, where the review handoff and records explain can show them.

    ~/.phax/runs/<namespace>.<name>/phase-02/phase-handoff-findings.json
    {
      "$schema": "https://docs.phax.run/schemas/handoff-findings/0.47.0.json",
      "phaseId": "phase-02",
      "findings": [
        { "kind": "uncovered", "path": "docs/export.md", "deviation": "missing-edit", "message": "covered by no justification" },
        { "kind": "unknown", "path": "src/legacy/csv.ts", "deviation": null, "message": "old path of the rename to src/app/csv.ts" }
      ]
    }

### cli: phax run / phax resume, undecodable handoff — indicative

Summary: When a phase is left with no readable handoff after its corrective resumes, the run pauses with the findings and `phax resume` runs the handoff turn again.

before:

    ✗ Phase "phase-02" handoff generation failed: missing sections [## Key decisions and why]
    $? = 1

after:

    ⏸ phase-02: handoff refused after 2 corrective resumes
      delivered: must not be empty
      Resume: phax resume invoice-export --yes   (runs the handoff turn again)
    $? = 1

    --json, stdout:
    {"qualifiedName":"acme.invoice-export","crossProject":false,"outcome":{"kind":"paused","reason":"handoff-refused","phase":"phase-02","resumeCommand":"phax resume invoice-export --yes","resumeInstructions":null,"resetAt":null,"exit":1,"lines":["…"]}}

### file: pull request body — indicative

Summary: The PR body lists each phase's justifications with their reasons, lists the exact paths left uncovered, and flags as unchecked only the deviations of phases whose handoff predates this change.

before:

    - `phase-02` Invoice export — pass · 5 deviations, 4 unexplained

    ### Unexplained deviations
    - `tests/fixtures/invoices/a.csv` — unplanned, touched in phase-02
    - `tests/fixtures/invoices/b.csv` — unplanned, touched in phase-02
    - `src/legacy/csv.ts` — missing, planned in phase-02
    - `src/legacy/format.ts` — missing, planned in phase-02

after:

    - `phase-02` Invoice export — pass · 5 deviations, 3 justifications, 1 gap

    ### Handoff gaps
    - `docs/export.md` — missing-edit in phase-02: covered by no justification

    ### Justified deviations
    - phase-02 · 2 paths — fixtures the plan named by folder
    - phase-02 · 1 path — moved from src/legacy/ so the export owns it
    - phase-02 · 1 path — format.ts deleted with git rm
    - phase-01 · 3 paths — not checked: handoff written before phax 0.47.0

### cli: phax records explain — indicative

Summary: Explaining a phase commit shows whether its handoff is structured, how many deviations and justifications it has, and how many gaps were left.

before:

    prompt   4.1 KB   diff  +120 −8   handoff  present

    --json: "handoffPresent": true

after:

    prompt   4.1 KB   diff  +120 −8   handoff  structured · 5 deviations, 3 justifications, 1 gap

    --json: "handoff": { "kind": "structured", "deviations": 5, "justifications": 3, "gaps": 1 }
            (or { "kind": "legacy" }, or null)

### internal: handoff turn prompt — indicative

Summary: The agent's handoff turn names its draft, the phase's deviations, the document's schema and the commands to fill and check the draft before ending its turn.

before:

    Gates have passed. Now write `.phax-context/phase-handoff.md` …
    The file must include these four sections in order: …
    File-plan deviation report:
    Unplanned files created: tests/fixtures/invoices/a.csv, …
    Justify each one under `## What the next phase needs to know`

after:

    Gates have passed. Fill your phase handoff draft, `.phax-context/handoff.json` (schema below), only through `phax handoff` commands.
    This phase has 5 deviations, already listed in the draft (`phax handoff deviations` shows their kinds):
      renamed src/app/csv.ts (from src/legacy/csv.ts) · deleted src/legacy/format.ts · …
    Give each a reason with `phax handoff justify <path>... --why "…"`; one reason may cover several paths, and each path is covered once. A rename is named by its new path.
    Fill the sections with `phax handoff add`. Before you end your turn, run `phax handoff check` and fix what it prints.
    <the phase-handoff JSON Schema>

## 7. Non-goals

- How the plan names its files: globs or folders in the planned-file lists (a plan-format change, its own spec).
- The interactive handoff (`interactive-handoff`) and a held stop's `correction-handoff.md`, already structured or the person's; their files and readers are unchanged.
- The guidance on what makes a good handoff, beyond moving today's section guidance into the schema's field descriptions.
- `phax-do` itself; this spec only keeps the handoff document usable by it.
- `next-steps-as-data`: the refusal and pause sentences stay text; their suggested commands are not turned into `{ argv, why }`.
- `summary.md`, which the phase turn still writes as today.
- `fileReconciliation.mode`: it keeps only deciding whether deviations are also logged; coverage applies in both modes.
- Making the handoff a provider-held structured call (`--json-schema` / `--output-schema`): the document is a file written through phax commands, so its shape is held by phax.
- Stopping a phase for coverage gaps: they are recorded and shown, never a stop.
- A way for the operator to accept an undecodable handoff without the agent; `phax resume` runs the handoff turn again.
- Re-measuring phax's records or rewriting the handoffs of runs already finished.

## 8. Acceptance criteria

### A covering handoff is accepted and recorded

Given a headless phase whose reconciliation has five deviations and a draft whose two justifications name all five paths, each once, with every section filled, when the handoff turn ends, then the phase moves on without a corrective resume, and its phase folder holds phase-handoff.json (the document) and phase-handoff.md rendered from it, both carried by the phase record, and no phase-handoff-findings.json. (refs §5.1, §5.28)

### The draft starts with every deviation listed

Given a phase whose reconciliation has a rename, a deletion and two unplanned files, when the handoff turn starts, then .phax-context/handoff.json exists, decodes as a `phase-handoff` document shape, lists the four deviations in `deviations` with their kinds and paths (the rename with its old path), and has an empty `deviationJustifications` and empty section fields. (refs §5.10)

### justify adds one justification covering the named paths

Given a draft listing five deviations, none justified, when `phax handoff justify tests/fixtures/invoices/a.csv tests/fixtures/invoices/b.csv --why "fixtures the plan named by folder"` runs in the phase worktree, then it exits 0, the draft holds one justification naming both fixture paths with that reason, the three other deviations are still uncovered, and nothing outside `.phax-context/` changed. (refs §5.11)

### justify refuses unknown and already-covered paths

Given a draft where `tests/fixtures/invoices/a.csv` is covered and `src/legacy/csv.ts` was renamed to `src/app/csv.ts`, when `phax handoff justify tests/fixtures/invoices/a.csv docs/export.md --why "kept"` and `phax handoff justify src/legacy/csv.ts --why "moved"` run, then each exits 1 naming the refused path (the second naming `src/app/csv.ts` to use instead), and the draft is byte-identical to before, `docs/export.md` included. (refs §5.12)

### Malformed calls are refused

Given a draft in a phase worktree, when `phax handoff justify docs/export.md --why ""`, `phax handoff justify --why "x"` and `phax handoff add colour "x"` run, then each exits 64 and the draft is byte-identical to before. (refs §5.13)

### add fills the sections

Given a draft with empty section fields, when `phax handoff add delivered "the CSV export use case"`, `phax handoff add decision "Amounts in minor units" --why "the ledger stores cents"` and `phax handoff add location src/app/exportInvoices.ts --names exportInvoices,ExportError` run, then each exits 0 and the draft's `delivered`, `decisions` and `locations` hold exactly those items. (refs §5.14)

### An unknown or missing key is refused

Given a draft that lacks `mustKnow` and carries an extra key `notes`, when phax decodes it, then it is refused with one decoder finding naming `mustKnow` as missing and one naming `notes` as unknown. (refs §5.2)

### A missing or hand-edited draft is judged like any other

Given a handoff turn that ends with `.phax-context/handoff.json` deleted, and another that ends with the draft edited by hand to drop `docs/export.md` from `deviations` and add `src/extra.ts`, when phax reads the draft after each turn, then the first is refused with a decoder finding naming the file, the second with findings naming `docs/export.md` as dropped and `src/extra.ts` as added, and each takes a corrective resume. (refs §5.15, §5.2, §5.8)

### An unfilled draft is refused

Given the draft exactly as phax wrote it before the turn, when `phax handoff check` runs, then it exits 1 with a finding that `delivered` is empty and one uncovered finding per deviation. (refs §5.2, §5.5)

### A justification by folder in the text does not cover

Given a phase with unplanned files `app/src/a.rs` and `app/src/b.rs` and a draft whose `mustKnow` says "the case sources under app/src/ were named by folder" and which has no justification naming them, when phax checks the handoff, then it gives a finding naming `app/src/a.rs` (unplanned-created) and one naming `app/src/b.rs` (unplanned-created), and a draft that lists both paths in one justification is accepted. (refs §5.5, §5.9)

### A path quoted in text is still uncovered

Given a phase with the deviation `docs/export.md` (missing-edit) and a draft that writes `docs/export.md` in a decision's `why` but in no justification, when phax checks the handoff, then it gives a finding naming `docs/export.md` (missing-edit). (refs §5.9, §5.5)

### A deviation named twice is flagged

Given a draft edited by hand so that its first and third justifications both name `tests/fixtures/invoices/a.csv`, when phax checks it, then it gives a finding naming that path and both justifications. (refs §5.6)

### A path that is not a deviation is flagged

Given a phase where `src/legacy/csv.ts` was renamed to `src/app/csv.ts`, and a draft edited by hand whose justification names `src/legacy/csv.ts` and `src/app/extra.ts`, which was planned and created, when phax checks it, then it gives a finding for `src/legacy/csv.ts` that names `src/app/csv.ts` as the path to name instead, a finding that `src/app/extra.ts` is not a deviation of this phase, and a finding that `src/app/csv.ts` (renamed) is uncovered. (refs §5.7, §5.5)

### Renames and deletions are their own deviations

Given a phase that planned to edit `src/legacy/csv.ts` and `src/legacy/format.ts`, renamed the first to `src/app/csv.ts` (git detects the rename) and deleted the second with `git rm`, when phax reconciles the phase commit, then file-reconciliation.json lists `{ kind: renamed, path: src/app/csv.ts, from: src/legacy/csv.ts }` and `{ kind: deleted, path: src/legacy/format.ts }` among its deviations, and neither old path appears in `missingPlannedEdit` or as a `missing-edit` deviation. (refs §5.3, §5.4)

### An unplanned deletion must be justified

Given a phase that deleted `src/unused.ts`, a file no list of the phase names, when phax checks a draft with no justification for it, then it gives a finding naming `src/unused.ts` (deleted). (refs §5.3, §5.5)

### A refused handoff is asked again with its findings

Given a handoff turn that ends with `docs/export.md` uncovered in the draft, when phax refuses it, then phax resumes the same session id with a prompt that contains the finding naming `docs/export.md` (missing-edit), and a draft the agent then fixes is the one judged next, up to two corrective resumes. (refs §5.16)

### Two asks, then a recorded warning

Given a handoff turn whose draft and the drafts after both corrective resumes decode but leave `docs/export.md` uncovered, when the second corrective resume ends, then no further resume is made, the phase is not in `handoff_failed`, the phase and the run go on, the phase folder holds phase-handoff.json, phase-handoff.md and a phase-handoff-findings.json whose findings name `docs/export.md` (missing-edit), and the phase record carries all three. (refs §5.17, §5.19)

### No handoff at all stops the phase

Given a handoff turn whose draft, after both corrective resumes, still lacks a `delivered` entry, when the second corrective resume ends, then the phase is in `handoff_failed`, no phase-handoff.json or phase-handoff.md is written, `phax run` exits 1, and under `--json` stdout holds a `paused` outcome with reason `handoff-refused` and the phase id; a later `phax resume --yes` runs the handoff turn again. (refs §5.18)

### phax handoff check refuses a draft

Given a phase worktree during its handoff turn and a draft that leaves one deviation uncovered, when `phax handoff check` runs on it, and again with another document on stdin as `phax handoff check -`, then both print the finding naming the uncovered path and its kind and exit 1. (refs §5.20)

### phax handoff check accepts a covering draft

Given a phase worktree and a draft that covers every deviation once with every section filled, when `phax handoff check` runs, then it prints that the handoff is accepted with its deviation and justification counts and exits 0. (refs §5.20)

### The command and phax agree

Given a table of drafts (accepted, uncovered path, twice-named path, unknown path, old rename path, altered deviations list, missing key) and one reconciliation, when each is checked by `phax handoff check` and by phax's own check after the handoff turn, then both give the same findings in the same order for every draft. (refs §5.21)

### phax handoff deviations lists kinds and a paste-ready array

Given a phase worktree whose reconciliation has a rename, a deletion and an unplanned file, when `phax handoff deviations` runs, then it prints one line per deviation with its kind (the rename with its old path) and a JSON array of the deviation paths, and exits 0. (refs §5.22)

### The phase guard lets the four commands run

Given the working directory is a phase worktree, when `phax handoff check`, `phax handoff deviations`, `phax handoff justify <path>... --why <text>` and `phax handoff add` run, then none is refused by the phase guard, all are classified allowed, and the only file any of them changes is the draft under `.phax-context/`. (refs §5.23)

### The commands are granted on each provider

Given a phase run in secure mode, once with each of Claude Code, Codex and Mistral Vibe, when the handoff turn's agent runs `phax handoff justify`, `phax handoff add`, `phax handoff check` and `phax handoff deviations`, then each runs without a refusal or a permission request on every provider, and the phase's security.json lists the four commands as granted to the handoff turn. (refs §5.24)

### Outside a phase worktree they refuse

Given the main checkout, which is not a phase worktree, when `phax handoff check`, `phax handoff justify src/a.ts --why x` or `phax handoff deviations` runs, then each exits 1 with a sentence saying it works on a phase worktree's handoff draft and reconciliation, and changes and checks nothing. (refs §5.25)

### The prompt names the draft, the deviations, the schema and the commands

Given a phase with deviations, run once with each of Claude Code, Codex and Mistral Vibe, when the handoff turn's prompt is saved, then it names `.phax-context/handoff.json`, lists each deviation with its kind, states the `phase-handoff` schema, names `phax handoff justify`, `phax handoff add`, `phax handoff check` and `phax handoff deviations`, and names no provider. (refs §5.26, §5.27)

### Same document on all providers

Given the same covering draft produced by Claude Code, Codex and Mistral Vibe through the `phax handoff` commands, when phax judges each draft, then no handoff turn was handed `--json-schema` or `--output-schema`, each draft is accepted by the same decoder and coverage check, and the three phase-handoff.json files are byte-identical. (refs §5.27)

### Readers get the rendering

Given an accepted handoff for phase-01 of a two-phase run, with one gap recorded, when phase-02's prompt, the review handoff and the compliance review prompt are built, then each contains phase-01's phase-handoff.md as rendered from its document, its justifications included, none contains text the document does not hold, and the review handoff also lists the gap's path. (refs §5.29)

### The PR body lists justifications and exact gaps, never a literal match

Given a run whose phase-02 document justifies five deviations in three entries, one of which writes no deviation path in any text field, and whose findings file names `docs/export.md` uncovered, when `phax publish-pr` builds the body, then phase-02's line reads `5 deviations, 3 justifications, 1 gap`, its three justifications are listed with their path counts and reasons, `docs/export.md` is listed under Needs your review with its kind and phase, and no other phase-02 deviation is listed as unexplained or unchecked. (refs §5.30, §5.9)

### records explain reads the document

Given a phase record with a structured handoff of 5 deviations, 3 justifications and 1 gap, and one with a legacy handoff, when `phax records explain <commit>` runs on each, with and without `--json`, then the first shows `structured · 5 deviations, 3 justifications, 1 gap` and `"handoff": { "kind": "structured", "deviations": 5, "justifications": 3, "gaps": 1 }`, the second `legacy` and `{ "kind": "legacy" }`. (refs §5.31)

### No plan needed

Given a phase worktree whose `.phax-context/` holds a reconciliation and no plan.md and no other phase's files, when phax writes the draft, `phax handoff check` runs, and phax renders the accepted document, then the draft, the check's findings and the rendering are complete, reading nothing but the document and the reconciliation. (refs §5.32)

### A run started before the upgrade resumes

Given a run whose phase-01 committed under phax 0.46.0 with a four-section phase-handoff.md and no phase-handoff.json, and whose phase-02 had not started, when `phax resume --yes` runs under the new release, then phase-01 is not asked for a handoff again, phase-02's prompt carries phase-01's Markdown as it was written, phase-02 gets a draft and hands back a structured handoff, and the PR body lists phase-01's deviations as not checked. (refs §5.33)

## 9. Open questions

None.

## 9b. Arbitrated questions

### q-naming — How does a justification name the paths it covers?

- explicit — An explicit list of deviation paths, possibly long — abandons: brevity: a justification of a 40-file folder lists 40 paths, though `phax handoff deviations` prints them ready to paste
- globs — Folder prefixes or globs, expanded by phax against the deviations — abandons: exactness: a glob covers whatever matches, including deviations the agent never looked at, which is the loose match this spec removes
- both — Either, per entry — abandons: one rule: two coverage semantics for the agent, the decoder and every reader, and the glob's over-coverage stays available

Recommendation: explicit — The length costs nothing a paste does not fix, while a glob reintroduces a match that covers more than the agent meant. Globs belong at the source, in the plan's file lists (the separate plan-format spec).

Decision: explicit — by operator (Rémy Loubradou), 2026-12-07
Why: Decided by the operator on 2026-12-07. Advocate: The strongest case for globs: agents already justify a 40-file fixture folder in one line by folder, and a glob keeps the document as short as the sentence they would write. Principles: S1, S2. Reversibility: cheap. Revised: none.

### q-renames — Should the reconciliation report renames and deletions as deviation kinds of their own in this spec?

- kinds-now — Yes: `renamed` (by its new path) and `deleted` become kinds, and a moved planned file is no longer missing — abandons: a stable reconciliation shape: phase-file-reconciliation moves (0.26.0 frozen), and global counts change for runs after the upgrade
- later — No: keep today's lists and let the handoff justify the old and new paths separately — abandons: the brief's most common false deviation: each rename stays two deviations, and an unplanned deletion is still never asked for

Recommendation: kinds-now — Both are already detected in reconcile.ts, and they are the most common false deviation in the brief's reading of the records. Moving the shape once, in the same change that makes coverage strict, is cheaper than making agents justify artefacts of the report.

Decision: kinds-now — by operator (Rémy Loubradou), 2026-12-07
Why: Decided by the operator on 2026-12-07. Advocate: The strongest case for later: the reconciliation shape stays stable, no module is frozen and no global count changes, so this spec ships a smaller persisted change. Principles: S1, S5. Reversibility: costly. Revised: none.

### q-asks — How many corrective resumes, and what when they run out?

- two-then-failed — Two corrective resumes, then the phase stops in `handoff_failed` — abandons: the one-resume rule every other structured call follows (docs/structured-answers.md), and one more turn's cost on a stubborn session
- one-then-failed — One corrective resume, then `handoff_failed` — abandons: a second chance on long deviation lists, where one missed path after a long correction would stop the run for the operator
- one-then-warn — One corrective resume, then a warning, as today — abandons: the guarantee itself: an unjustified deviation still reaches the PR, which is the problem this spec solves

Recommendation: two-then-failed — A warning nobody acts on is the problem; `handoff_failed` is already resumable by `phax resume`. A handoff has many more items to get exactly right than other answers, and the check command makes a second refusal rare, so the extra turn is cheap insurance against stopping a run.

Decision: other — by operator (Rémy Loubradou), 2026-12-07
Why: Decided by the operator on 2026-12-07: two corrective resumes, then a warning, not a stop (phax runs stay autonomous). The warning is not a log line: it lists the exact uncovered or unknown paths in the PR body's "needs your review" section and is persisted in the phase's records, so `records explain` and the review handoff show it. With exact coverage it fires only on real gaps. Advocate: The strongest case for two-then-failed: a warning nobody acts on is the very problem this spec solves, and a stop is the only way to be sure no unjustified deviation reaches the PR. Principles: S5, S10. Reversibility: cheap. Revised: §3 Product goal, §5 Functional requirements, §6 Surface, §7 Non-goals, §8 Acceptance criteria, §10 Implementation-planning note.

### q-turn-form — What form does the handoff turn's answer take?

- structured-answer — The turn's final message, as a structured answer (`--json-schema` / `--output-schema` / schema in prompt), with the command to check a draft first — abandons: one place for the draft and the answer: the agent writes a draft file to check, then answers the same JSON again
- file — A file the agent writes under `.phax-context/`, checked with the command and read by phax — abandons: provider-held shape: no provider enforces the schema on a file, so every shape error costs a corrective resume, and the guarded `.phax-context` read stays on the path

Recommendation: structured-answer — The provider then holds the shape and phax holds coverage, as for the closing turn; the draft file is a scratch the agent may skip.

Decision: other — by operator (Rémy Loubradou), 2026-12-07
Why: Decided by the operator on 2026-12-07: the handoff is a file, written through phax commands. Before the handoff turn, phax writes `.phax-context/handoff.json`: the document with every deviation of the reconciliation already listed (by kind and path) and its justification empty, and the four sections' fields empty. The agent fills it with phax commands, for example `phax handoff justify <paths...> --why "..."` (one justification covering the paths it names) and a command to set each section field, and checks it with the check command; the commands write the document, so its shape is held by phax, not by the provider. phax reads the file after the turn and judges it with the same decoder and coverage check. These commands run inside a phase worktree (they write only under `.phax-context/`) and are granted to the agent on every provider. Advocate: The strongest case for structured-answer: the provider enforces the schema natively and the final message is the single place of the answer, with no draft file to prepare, fill and read back. Principles: S2, S4. Reversibility: costly. Revised: §3 Product goal, §4 Terminology, §5 Functional requirements, §6 Surface, §7 Non-goals, §8 Acceptance criteria, §10 Implementation-planning note.

### q-records — Which handoff files does the phase folder keep?

- both — phase-handoff.json as the record and phase-handoff.md rendered from it — abandons: a single source on disk: the Markdown is a derived copy a hand edit could make disagree with the JSON
- json-only — Only phase-handoff.json; every reader renders on the fly — abandons: a readable file in the run folder and the record for a person browsing them, and the file name every reader and the review handoff link to today

Recommendation: both — Readers, `records explain` and a person keep a readable file, and phax always rewrites the Markdown from the JSON, which stays the one judged.

Decision: both — by operator (Rémy Loubradou), 2026-12-07
Why: Decided by the operator on 2026-12-07. Advocate: The strongest case for json-only: one source on disk, so a hand edit of a derived Markdown copy can never disagree with the judged document. Principles: S1, S10. Reversibility: cheap. Revised: none.

### q-legacy — How does a run started before the upgrade resume?

- read-as-is — Earlier phases' legacy Markdown is read as written and counts as valid; their deviations show as not checked; later phases answer the document — abandons: uniformity inside one run: a mixed run carries two handoff kinds, and its PR body has a not-checked list
- require-reset — Refuse to resume a run with legacy handoffs until `phax reset-phase` reruns them — abandons: finished work: phases already committed and reviewed would run again, at their full cost, to change a report

Recommendation: read-as-is — Records of older releases are read by their own shape elsewhere in phax; reading a legacy handoff as text keeps the run going and is honest about what was not checked, without bringing back the literal match.

Decision: read-as-is — by operator (Rémy Loubradou), 2026-12-07
Why: Decided by the operator on 2026-12-07. Advocate: The strongest case for require-reset: every phase of a run then carries the same handoff kind, so the PR body has no not-checked list and no reader needs a legacy path. Principles: S1, S7. Reversibility: cheap. Revised: none.

### q-rejustify — How does an agent correct a justification it already added, now that `phax handoff justify` refuses a path that is already covered?

- replace-flag — `phax handoff justify --replace <path>... --why <text>` takes the named paths out of their current justifications (dropping one left empty) before adding the new one — abandons: the double-cover refusal as the only rule: with the flag, a careless call silently rewrites an earlier reason
- unjustify — A fifth command, `phax handoff unjustify <path>...`, removes the named paths from their justifications — abandons: a four-command surface: one more command to document, classify in the phase guard and grant on every provider
- hand-edit — No command: the agent edits the draft by hand, and the decoder and the coverage check catch mistakes — abandons: phax holding the shape: a hand edit can break the document, and each break costs a corrective resume

Recommendation: replace-flag — It keeps the four commands and makes the correction one explicit gesture that restates the reason meant; the refusal still guards every call without the flag, and a hand edit stays possible but never needed.

Decision: replace-flag — by operator (Rémy Loubradou), 2026-12-07
Why: Decided by the operator on 2026-12-07. Advocate: The strongest case for unjustify: a separate command keeps `justify` strictly additive, so no call can silently rewrite an earlier reason, and removal is its own explicit gesture. Principles: S1, S4. Reversibility: cheap. Revised: none.

## 10. Implementation-planning note

Settled:

- The brief's Settled list (structured document in `@lbdremy/phax-schemas`, decoder then coverage check, refusal resumes the session, a phax check command running the same code, every reader on the document, provider-agnostic) is the operator's and is not reopened.
- Operator decisions of 2026-12-07 on §9, all settled: justifications name explicit path lists (q-naming); renames and deletions are deviation kinds and a moved planned file is never missing (q-renames); two corrective resumes, then a recorded warning that lists exact paths, never a stop for coverage gaps (q-asks); the handoff is the file `.phax-context/handoff.json`, prepared by phax with every deviation listed and filled by the agent only through `phax handoff` commands, with no provider-held schema (q-turn-form); both phase-handoff.json and .md are kept (q-records); legacy handoffs are read as written (q-legacy).
- `handoff_failed` keeps its current meaning, no handoff at all: it is entered only when, after the second corrective resume, the draft still fails the decoder (missing, linked, not JSON, wrong shape, empty `delivered` or reason), so nothing can be recorded or rendered. A draft that decodes but leaves gaps never enters it.
- Code facts re-checked at 0.47.0-dev: `validateHandoffSections`, `buildDeviationBlock`, `buildHandoffPrompt` and `HandoffValidationError` are in src/app/handoffGeneration.ts; `findUnexplainedDeviations`, `findUnexplainedGlobalDeviations` and `deviationPaths` are in src/domain/reconciliation/explained.ts (prBody.ts imports them); `validateHandoffSections` is also used by `committedHandoffIsValid` (src/app/handoffInjection.ts), which drives resume's owed-handoff predicate. The phase prompt (src/app/promptGeneration.ts) also asks the phase turn to write phase-handoff.md; that request goes: the handoff turn alone produces the handoff.
- Persisted shapes that move or appear: (1) new format `phase-handoff` (the draft, the record and the document phax judges are the same shape, `deviations` list included; strict, `answerSchemaUrlField`, strictString patterns), with a corpus case tests/behaviourCorpus/cases/formats/phase-handoff.json; (2) new format `handoff-findings` for phase-handoff-findings.json, the persisted carrier of the gaps the warning lists, with a corpus case tests/behaviourCorpus/cases/formats/handoff-findings.json; (3) `phase-file-reconciliation` gains the required `deviations` list and stops listing renamed or deleted planned paths as missing: its 0.26.0 shape is frozen as src/schemas/history/phase-file-reconciliation/0.26.0.ts, the reader lifts 0.26.0 files (deriving `deviations`), and the existing corpus case gains the new shape and a 0.26.0 case. Shapes that do not move: phase-status and run-status (`handoff_failed` exists; the substate's `missing` is not persisted), phase-record-manifest (it does not enumerate artifact names), global-file-reconciliation (unstamped; its statuses already include renamed and deleted).
- The schemas package closure grows by the two new schema modules and the frozen reconciliation module; the operator lifts tests/unit/architecturalGuards.test.ts with a `CLOSURE_SRC_PENDING` list naming, indicatively, `src/schemas/phaseHandoff.ts`, `src/schemas/handoffFindings.ts` and `src/schemas/history/phase-file-reconciliation/0.26.0.ts` (plus any module they import that is not yet in `CLOSURE_SRC_ALLOWLIST`).
- The refusal path uses the existing `handoff_failed` phase state and the existing `HandoffMissing` event: no new state. `HandoffMissing` now fires only for an undecodable draft after the second corrective resume, its payload and the substate's `missing` carrying decoder findings instead of section names; a handoff accepted with gaps takes `HandoffValidated`, which carries the gap count. Transitions live in src/domain/reducer.ts and src/domain/matrix.ts (through the state module's functions), and docs/state-machine.md's `HandoffRequested`, `HandoffValidated`, `HandoffMissing` rows and the `handoff_failed { missing }` line are reworded accordingly.
- How the commands fit the phase-worktree rule: today only `phax brief`, `phax architecture`, `phax schema upgrade` and read-only commands run there. `check` and `deviations` are read-only; `justify` and `add` write only `.phax-context/handoff.json`, as `schema upgrade` writes only the working tree's local schemas, and never touch phax state, a run or an artifact's lifecycle. All four are classified `allowed` in the phase guard's table (src/domain/security/phaseGuard.ts), whose comment and refusal sentence name `phax handoff`.
- Exit codes, from the README table: 0 accepted, listed or written; 1 refused: a `justify` path that is not a deviation or is already covered, findings from `check`, a run outside a phase worktree or with no reconciliation in it; 64 refused call: `justify` with no path or an empty `--why`, `add` with an unknown field, an empty value or a missing `--why`/`--names`, an unknown option, a terminal read as stdin. A refused `justify` or `add` leaves the draft unchanged. Under `--json` each answers a contract object (no `$schema`), `check` with its findings.
- phax's own post-turn check reads the run folder's reconciliation and the draft's text through the guarded `.phax-context` read: an agent editing the worktree's copies changes what its own command says, not phax's verdict; a linked draft reads as a missing one, and a draft whose `deviations` differs from the reconciliation gives findings.
- What `phax-do` reuses: the `phase-handoff` document and its rendering, the draft phax prepares from the reconciliation, the four `phax handoff` commands and their grants, the coverage check, the handoff turn with its two corrective resumes, the warning and the findings file, the `handoff_failed` stop for a phase with no handoff at all, the reconciliation's deviation kinds, and the phase-folder files phase-handoff.json/.md and phase-handoff-findings.json. None of them reads plan.md, another phase or a next phase; the next-phase prompt is the one reader that adds a "previous phase" frame around the rendering.

Left open:

- The field names of the document (`delivered`, `decisions`, `locations`, `mustKnow`, `deviations`, `deviationJustifications`), the `phax handoff add` field names and the rendered Markdown headings are indicative; the rendering must not say "next phase" in a way that needs one (phax-do).
- How a justification already added is corrected is §9's q-rejustify.
- Whether a rename into a planned path (old path unplanned, new path planned for create) is a deviation is the planner's to settle with a test; the spec requires only one deviation per path and that a moved planned file is never `missing`.
- The exact wording of findings, refusals and the paused lines is indicative; each finding naming the field, and for coverage the path and kind, is not.
- The PR body's section titles and order inside "Needs your review" are indicative; the cut order (deviations first) stays.

Constraints:

- Grants: the handoff turn's agent is granted the four `phax handoff` commands on Claude Code, Codex and Mistral Vibe, the way the in-phase agent is granted `phax brief` (a source in security.json, e.g. `handoff`), in secure mode as in the others; the commands name no provider and write only under `.phax-context/`.
- The handoff is not a structured call: STRUCTURED_CALLS and the per-provider table in docs/structured-answers.md gain no row, and no `--json-schema` / `--output-schema` is handed for the handoff turn. That page instead states that the handoff follows the file-and-commands route: phax prepares the draft, the agent fills it through `phax handoff` commands, phax judges the file with the same decoder plus a coverage check, two corrective resumes, then a recorded warning when gaps remain.
- docs/upgrading.md gets a release entry: the handoff is now a structured document, prepared by phax as `.phax-context/handoff.json` and filled by the agent through `phax handoff justify`, `add`, `check` and `deviations`; phase-handoff.json appears beside phase-handoff.md (and phase-handoff-findings.json when gaps remain); file-reconciliation.json is stamped with the new release and gains `deviations`, renamed and deleted planned files leaving the missing lists; an `@lbdremy/phax-schemas` before it cannot read the new shapes; `phax records explain --json` replaces `handoffPresent` with `handoff`; a coverage gap no longer only logs, it is listed in the PR body and the review handoff; a phase with no readable handoff pauses with reason `handoff-refused` (exit 1, as before); a run started earlier resumes: earlier phases' Markdown handoffs read as written and shown as not checked, and a phase committed under the old release that still owes its handoff gets a draft prepared from its persisted reconciliation (lifted from 0.26.0).
- docs/json-output.md: the `paused` reasons gain `handoff-refused` (exit 1) in the run/resume paragraph and the exit-code list; `phax records explain --json`'s `handoff` field; the `phax handoff` commands' `--json` answers.
- The phase record allowlist (src/domain/records/phaseRecordFiles.ts) gains phase-handoff.json and phase-handoff-findings.json, neither transcript-class. `committedHandoffIsValid` and resume's owed-handoff predicate accept a decodable phase-handoff.json or a legacy phase-handoff.md with its four sections.
- No literal path matching survives anywhere: `findUnexplainedDeviations` and `findUnexplainedGlobalDeviations` go, and the compliance prompt's handoff and files questions read the rendered justifications.
- Every new or changed persisted shape is versioned with its `$schema` stamp, frozen when its shape moves, and covered by behaviour-corpus cases in the same change.

## 11. Docs page

Page: docs/phase-handoff.md

Reader: An operator who reads a PR's justified deviations and handoff gaps or whose run paused on an undecodable handoff, and an agent author who wants to know what a phase must hand back.

Example: A phase renamed src/legacy/csv.ts to src/app/csv.ts and added two fixtures. The draft already lists three deviations; `phax handoff justify` gives the two fixtures one reason and the rename another; `phax handoff check` exits 0; the PR lists the justifications with their reasons, and a deviation left uncovered would show under Handoff gaps with its exact path.

## 12. Decision log

- 2026-12-07 q-naming decided explicit — operator (Rémy Loubradou)
- 2026-12-07 q-renames decided kinds-now — operator (Rémy Loubradou)
- 2026-12-07 q-asks decided other — operator (Rémy Loubradou) — revised 6 sections
- 2026-12-07 q-turn-form decided other — operator (Rémy Loubradou) — revised 7 sections
- 2026-12-07 q-records decided both — operator (Rémy Loubradou)
- 2026-12-07 q-legacy decided read-as-is — operator (Rémy Loubradou)
- 2026-12-07 q-rejustify decided replace-flag — operator (Rémy Loubradou)
