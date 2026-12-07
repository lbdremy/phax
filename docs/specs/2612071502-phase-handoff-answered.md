---
status: Draft
date: 2026-12-07
audience: implementation planning with Claude Code
scope: functional behavior and consumption surface
---
# The phase handoff is an answer

## 1. Context

At the end of every headless phase, after the gates pass and phax commits, phax reconciles the phase commit against the phase's planned files and writes file-reconciliation.json and .md (format phase-file-reconciliation, stamp 0.26.0). It then resumes the phase session for the handoff turn, whose prompt lists the deviations (unplanned created, unplanned edited, planned-but-not-created, planned-but-not-edited) and asks the agent to write `.phax-context/phase-handoff.md` with four headings: `## What was delivered`, `## Key decisions and why`, `## Exact locations (file paths and exported names)`, `## What the next phase needs to know`, justifying each deviation under the last.

phax then checks two things. A missing heading (substring test, `validateHandoffSections`) stops the phase in `handoff_failed` through `HandoffMissing`, and `phax run` fails with the generic exit 1. A deviation path that does not appear literally in the text (`findUnexplainedDeviations`) only logs a warning. The Markdown is copied to the phase folder as `phase-handoff.md`, and every later reader reads that text: the next phase's prompt, the stop seeds, the review handoff, the compliance review (asked whether deviations were justified in it), and the PR body, whose "Unexplained deviations" list and per-phase "N deviations, M unexplained" count come from the same literal match run-wide (`findUnexplainedGlobalDeviations`, now in `src/domain/reconciliation/explained.ts`). `phax records explain` only says whether the file is present.

Renames and deletions are already detected: the reconciliation carries `renames` and `deletions`, and both set `hasDeviations`. But the deviation list the handoff is asked about leaves them out, so an unplanned deletion is never asked for. Meanwhile a planned path that was renamed away or deleted is also reported as planned-but-not-edited, and a run-wide rename keeps its old planned path `missing`.

The brief (measured 2026-11-13 on phax's own records) counts 345 phases with both files, 42 warned, and 3,623 of 4,003 deviation paths not named literally. Read by hand, the warned handoffs mostly do justify their deviations, by folder or by kind (renames, deletions). Another project's run the same day warned on 4 of its first 5 phases (88 paths), each justified in one or two lines.

Structured answers already exist for nine calls (`docs/structured-answers.md`): one strict schema published in `@lbdremy/phax-schemas`, handed natively to Claude Code (`--json-schema`) and Codex (`--output-schema`) and in the prompt to Vibe, the decoder as the only judge, and one corrective resume on refusal. The interactive handoff (`interactive-handoff`) is one of them. Inside a phase worktree, the phase guard lets only `phax brief`, `phax architecture`, `phax schema upgrade` and read-only commands run.

Ground read:

- `docs/briefs/phase-handoff-answered.md` — The brief: its Settled list (structured document, two-step validation, resume on refusal, check command, every reader on the document, provider-agnostic) is the operator's; its measures (2026-11-13) are cited as the brief's, not re-measured.
- `src/app/handoffGeneration.ts` — The handoff turn today: buildHandoffPrompt and buildDeviationBlock ask for `.phax-context/phase-handoff.md`; validateHandoffSections checks the four headings by substring; findUnexplainedDeviations only logs a warning; the Markdown is copied to the phase folder as phase-handoff.md.
- `src/app/handoffGuidance.ts` — REQUIRED_HANDOFF_SECTIONS (the four headings) and HANDOFF_GUIDANCE_LINES, also injected into every phase prompt by src/app/promptGeneration.ts, which asks the phase turn itself to write phase-handoff.md.
- `src/domain/reconciliation/reconcile.ts` — Renames and deletions are already collected (`renames`, `deletions`) and set hasDeviations, but a planned path that was renamed away or deleted is also listed in missingPlannedEdit/missingPlannedCreate.
- `src/domain/reconciliation/explained.ts` — deviationPaths covers only unplanned and missing lists (renames and deletions are never asked for); findUnexplainedDeviations and findUnexplainedGlobalDeviations are the literal substring match; the latter now lives here and is imported by prBody.ts.
- `src/domain/reconciliation/global.ts` — The run-wide reconciliation; a rename accumulates on its new path only, so a planned old path stays `missing` run-wide.
- `src/domain/reconciliation/render.ts` — file-reconciliation.md tells the agent to explain deviations under the Markdown heading.
- `src/schemas/reconciliation.ts` — file-reconciliation.json, format phase-file-reconciliation, current stamp 0.26.0; history holds pre-schema and 0.17.0.
- `src/schemas/interactiveHandoff.ts` — The strict-answer pattern: answerSchemaUrlField, every key required, onExcessProperty error.
- `src/domain/session/structuredCalls.ts` — The nine structured calls and how each provider is handed the schema; closing-turn is a native resume on Claude Code.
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
- `tests/behaviourCorpus/cases/formats/phase-file-reconciliation.json` — The format corpus; interactive-handoff.json is the model for an answer format.
- `docs/briefs/phax-do.md` — The next spec in the queue: one phase, no plan file, planned files on the command line, hands back that phase's handoff.

## 2. Problem

The handoff is the one place where an agent says why its phase did not do what the plan said, and phax cannot read it. Matching paths against free text calls a justification by folder or by kind ("the case sources under `app/src/`", "these are git renames") unexplained. The measures show most warnings are false. The warning never goes back to the agent, so even a real unexplained deviation is never asked about again. The same false matches fill the PR body's "Needs your review", so the operator and the reviewer learn to ignore the list, real gaps included. The reconciliation adds false deviations of its own: a rename or a `git rm` of a planned file reads as a missing planned file, while an unplanned deletion is never asked about at all. The format is free Markdown, so a heading typo stops a phase while a handoff that skips every deviation passes, and no reader can tell which deviation a sentence covers.

## 3. Product goal

A phase's handoff becomes a structured answer with a published schema. phax accepts it only when every deviation the reconciliation found is covered by exactly one justification that names the deviation's path. The agent can run phax's own check before it answers. A refused handoff goes back to the same session with the reasons, and stops the phase when the asks run out. Every reader of a handoff, and the PR body's deviation list, read that document, so a deviation listed for review is one that was really left unexplained. The document asks nothing of a plan beyond the phase's own reconciliation, so a single phase run without a plan (`phax-do`) hands back the same document.

> A deviation is justified only by an entry that names it; phax decides coverage by comparing paths, never by searching text.

## 4. Terminology

- **phase handoff document** — The `phase-handoff` format: what a headless phase hands to its readers (what was delivered, its key decisions, the exact locations, what the reader must know) plus its deviation justifications. Strict: every key required, an unknown key refused.
- **deviation** — One entry of the phase's reconciliation that the handoff must justify, identified by one path and one kind: `unplanned-created`, `unplanned-edited`, `missing-create`, `missing-edit`, `renamed` (identified by its new path, carrying its old one) or `deleted`. Optional files, action mismatches and review corrections are not deviations.
- **justification** — One entry of the document's `deviationJustifications`: an explicit list of deviation paths and one reason that covers all of them.
- **coverage check** — The second validation step, after the decoder: every deviation is named by exactly one justification, and every path a justification names is a deviation of this phase.
- **finding** — One reason the decoder or the coverage check refuses a handoff, naming the field and, for coverage, the path and its deviation kind.
- **corrective resume** — phax resuming the same agent session with a refused handoff's findings and asking for the document again.
- **legacy handoff** — A phase-handoff.md with no phase-handoff.json beside it, written by a phax before this change.

## 5. Functional requirements

### 5.1 The handoff is a structured document

The system shall accept a headless phase's handoff only as a `phase-handoff` document carrying what was delivered, the key decisions with their reasons, the exact locations, what the reader must know, and the deviation justifications.

### 5.2 Strict decoding

IF the handoff document is not JSON, lacks a key, carries an unknown key or has a value of the wrong shape THEN the system SHALL refuse it with a decoder finding naming the field.

### 5.3 Renames and deletions are deviation kinds

The system shall report each deviation of a phase as exactly one of `unplanned-created`, `unplanned-edited`, `missing-create`, `missing-edit`, `renamed` or `deleted`, with one entry per path.

### 5.4 A moved planned file is not missing

IF a planned file was renamed or deleted in the phase commit THEN the system SHALL report it as a `renamed` or `deleted` deviation and not as a missing planned file.

### 5.5 Every deviation is covered

IF a deviation of the phase is named by no justification THEN the system SHALL refuse the handoff with a finding naming the deviation's path and kind.

### 5.6 Each deviation is covered once

IF a deviation path is named by more than one justification, or twice in one THEN the system SHALL refuse the handoff with a finding naming the path and the justifications that name it.

### 5.7 No unknown path

IF a justification names a path that is not a deviation of the phase THEN the system SHALL refuse the handoff with a finding naming that path, and, when the path is the old path of a rename, the new path to name instead.

### 5.8 No text matching

The system shall decide whether a deviation is justified only from the paths the justifications list, never from the presence of a path in any text of the handoff.

### 5.9 A refused handoff is asked again

WHEN the decoder or the coverage check refuses a handoff and a corrective resume remains THE system SHALL resume the same session with every finding and ask for the document again.

### 5.10 Asks run out into handoff_failed

IF the handoff is still refused after the last corrective resume THEN the system SHALL stop the phase in `handoff_failed`, print the findings, and end `phax run` or `phax resume` with exit 1 and a `paused` outcome whose reason is `handoff-refused`.

### 5.11 The agent's check command

WHEN `phax handoff check <file|->` runs inside a phase worktree THE system SHALL print every finding the decoder and the coverage check would give for that document against the phase's reconciliation, and exit 0 when there is none and 1 otherwise.

### 5.12 One check, never two copies

The system shall give the same findings from `phax handoff check` as from its own check after the handoff turn, for the same document and the same reconciliation.

### 5.13 The deviation list, ready to paste

WHEN `phax handoff deviations` runs inside a phase worktree THE system SHALL print each deviation of the phase with its kind, then the deviation paths as one JSON array ready to paste into a justification.

### 5.14 Allowed inside a phase worktree

WHILE the working directory is a phase worktree THE phase guard SHALL let `phax handoff check` and `phax handoff deviations` run, as read-only commands.

### 5.15 Refused outside a phase

IF `phax handoff check` or `phax handoff deviations` runs outside a phase worktree, or the worktree holds no reconciliation for its phase THEN the system SHALL refuse with exit 1 and a sentence saying it reads a phase worktree's reconciliation.

### 5.16 The handoff prompt names the tools

The system shall state, in the handoff turn's prompt, the phase's deviations, the document's schema and the `phax handoff check` and `phax handoff deviations` commands, naming no provider.

### 5.17 Provider-agnostic answer

The system shall ask Claude Code, Codex and Mistral Vibe for the same `phase-handoff` document and judge every answer with the same decoder and coverage check.

### 5.18 Recorded as document and rendering

WHEN a handoff is accepted THE system SHALL write the document as phase-handoff.json and its Markdown rendering as phase-handoff.md in the phase folder, and the phase record SHALL carry both.

### 5.19 Every reader reads the document

The system shall give the next phase's prompt, the stop seeds, the review handoff and the compliance review the Markdown rendered from the phase's handoff document, deviation justifications included.

### 5.20 PR body from justifications

The system shall build the PR body's per-phase deviation counts and its review list of deviations from the handoff documents' justifications, listing each justification with its phase, its path count and its reason.

### 5.21 records explain reads the document

WHEN `phax records explain` shows a phase record THE system SHALL report whether its handoff is structured or legacy, and for a structured one its deviation and justification counts.

### 5.22 Usable without a plan

The system shall validate, render and check a handoff document from the phase's own reconciliation alone, requiring no plan file, no other phase and no next phase.

### 5.23 Runs started before the upgrade

WHILE a run holds legacy handoffs THE system SHALL read each one as it was written, count it as a valid handoff for resume, and report its phase's deviations as not checked instead of matching paths in its text.

## 6. Surface

### file: phase-handoff document — indicative

Summary: The phase handoff is a JSON document with a published schema, and each deviation is justified by an entry that lists the paths it covers.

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
      "deviationJustifications": [
        { "paths": ["tests/fixtures/invoices/a.csv", "tests/fixtures/invoices/b.csv"],
          "why": "fixtures the plan named by folder" },
        { "paths": ["src/app/csv.ts"], "why": "moved from src/legacy/ so the export owns it" }
      ]
    }

### cli: phax handoff check — normative

Summary: Inside a phase worktree, an agent can check a handoff draft against the phase's deviations before answering, and gets exactly the findings phax would refuse it with.

    $ phax handoff check .phax-context/handoff-draft.json
    ✗ handoff refused: 3 findings
      deviation "src/app/csv.ts" (renamed from src/legacy/csv.ts) is covered by no justification
      deviationJustifications[1].paths[0]: "src/legacy/csv.ts" is not a deviation of this phase; it is the old path of the rename to src/app/csv.ts, name src/app/csv.ts
      deviationJustifications[2].paths[0]: "tests/fixtures/invoices/a.csv" is also named by deviationJustifications[0]
    $? = 1

    $ phax handoff check - < .phax-context/handoff-draft.json
    ✓ handoff accepted: 5 deviations, 2 justifications
    $? = 0

    $ phax handoff check draft.json      # outside a phase worktree
    ✗ phax handoff check reads a phase worktree's reconciliation; run it inside the phase worktree
    $? = 1

### cli: phax handoff deviations — indicative

Summary: Inside a phase worktree, an agent can list the phase's deviations with their kinds and copy the paths straight into a justification.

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

### cli: phax run / phax resume, refused handoff — indicative

Summary: When a phase's handoff is still refused after its corrective resumes, the run pauses with the findings and `phax resume` asks for the handoff again.

before:

    ✗ Phase "phase-02" handoff generation failed: missing sections [## Key decisions and why]
    $? = 1

after:

    ⏸ phase-02: handoff refused after 2 corrective resumes
      deviation "docs/export.md" (missing-edit) is covered by no justification
      Resume: phax resume invoice-export --yes   (runs the handoff turn again)
    $? = 1

    --json, stdout:
    {"qualifiedName":"acme.invoice-export","crossProject":false,"outcome":{"kind":"paused","reason":"handoff-refused","phase":"phase-02","resumeCommand":"phax resume invoice-export --yes","resumeInstructions":null,"resetAt":null,"exit":1,"lines":["…"]}}

### file: pull request body — indicative

Summary: The PR body lists each phase's justifications with their reasons, and flags as unchecked only the deviations of phases whose handoff predates this change.

before:

    - `phase-02` Invoice export — pass · 5 deviations, 4 unexplained

    ### Unexplained deviations
    - `tests/fixtures/invoices/a.csv` — unplanned, touched in phase-02
    - `tests/fixtures/invoices/b.csv` — unplanned, touched in phase-02
    - `src/legacy/csv.ts` — missing, planned in phase-02
    - `src/legacy/format.ts` — missing, planned in phase-02

after:

    - `phase-02` Invoice export — pass · 5 deviations, 3 justifications

    ### Justified deviations
    - phase-02 · 2 paths — fixtures the plan named by folder
    - phase-02 · 1 path — moved from src/legacy/ so the export owns it
    - phase-02 · 2 paths — format.ts deleted with git rm; docs/export.md had nothing to change
    - phase-01 · 3 paths — not checked: handoff written before phax 0.47.0

### cli: phax records explain — indicative

Summary: Explaining a phase commit shows whether its handoff is structured and how many deviations and justifications it has.

before:

    prompt   4.1 KB   diff  +120 −8   handoff  present

    --json: "handoffPresent": true

after:

    prompt   4.1 KB   diff  +120 −8   handoff  structured · 5 deviations, 3 justifications

    --json: "handoff": { "kind": "structured", "deviations": 5, "justifications": 3 }
            (or { "kind": "legacy" }, or null)

### internal: handoff turn prompt — indicative

Summary: The agent's handoff turn names the phase's deviations, the document's schema and the two commands to check its draft before answering.

before:

    Gates have passed. Now write `.phax-context/phase-handoff.md` …
    The file must include these four sections in order: …
    File-plan deviation report:
    Unplanned files created: tests/fixtures/invoices/a.csv, …
    Justify each one under `## What the next phase needs to know`

after:

    Gates have passed. Answer with your phase handoff: one `phase-handoff` document (schema below).
    This phase has 5 deviations (`phax handoff deviations` lists them):
      renamed src/app/csv.ts (from src/legacy/csv.ts) · deleted src/legacy/format.ts · …
    Cover each deviation path in exactly one `deviationJustifications` entry; name a rename by its new path.
    Before you answer, write your draft to a file and run `phax handoff check <file>`; answer once it exits 0.
    <the phase-handoff JSON Schema>

### internal: structured call phase-handoff — indicative

Summary: The handoff turn joins the structured calls, so each provider is handed the handoff schema the way it is handed every other answer schema.

before:

    | `closing-turn`     | `--json-schema` | `--output-schema` | schema in prompt |

after:

    | `closing-turn`     | `--json-schema` | `--output-schema` | schema in prompt |
    | `phase-handoff`    | `--json-schema` | `--output-schema` | schema in prompt |

## 7. Non-goals

- How the plan names its files: globs or folders in the planned-file lists (a plan-format change, its own spec).
- The interactive handoff (`interactive-handoff`) and a held stop's `correction-handoff.md`, already structured or the person's; their files and readers are unchanged.
- The guidance on what makes a good handoff, beyond moving today's section guidance into the schema's field descriptions.
- `phax-do` itself; this spec only keeps the handoff document usable by it.
- `next-steps-as-data`: the refusal and pause sentences stay text; their suggested commands are not turned into `{ argv, why }`.
- `summary.md`, which the phase turn still writes as today.
- `fileReconciliation.mode`: it keeps only deciding whether deviations are also logged; coverage applies in both modes.
- A way for the operator to accept a refused handoff without the agent (e.g. writing phase-handoff.json by hand to pass `handoff_failed`); `phax resume` runs the handoff turn again.
- Re-measuring phax's records or rewriting the handoffs of runs already finished.

## 8. Acceptance criteria

### A covering handoff is accepted and recorded

Given a headless phase whose reconciliation has five deviations and a handoff turn answering a `phase-handoff` document whose two justifications name all five paths, each once, when the handoff turn ends, then the phase moves on without a corrective resume, and its phase folder holds phase-handoff.json (the document) and phase-handoff.md rendered from it, both carried by the phase record. (refs §5.1, §5.18)

### An unknown or missing key is refused

Given a handoff answer that lacks `mustKnow` and carries an extra key `notes`, when phax decodes it, then it is refused with one decoder finding naming `mustKnow` as missing and one naming `notes` as unknown. (refs §5.2)

### A justification by folder in the text does not cover

Given a phase with unplanned files `app/src/a.rs` and `app/src/b.rs` and a handoff whose `mustKnow` says "the case sources under app/src/ were named by folder" and whose `deviationJustifications` is empty, when phax checks the handoff, then it is refused with a finding naming `app/src/a.rs` (unplanned-created) and one naming `app/src/b.rs` (unplanned-created), and a handoff that lists both paths in one justification is accepted. (refs §5.5, §5.8)

### A path quoted in text is still uncovered

Given a phase with the deviation `docs/export.md` (missing-edit) and a handoff that writes `docs/export.md` in a decision's `why` but in no justification, when phax checks the handoff, then it is refused with a finding naming `docs/export.md` (missing-edit). (refs §5.8, §5.5)

### A deviation named twice is refused

Given a handoff whose first and third justifications both name `tests/fixtures/invoices/a.csv`, when phax checks it, then it is refused with a finding naming that path and both justifications. (refs §5.6)

### A path that is not a deviation is refused

Given a phase where `src/legacy/csv.ts` was renamed to `src/app/csv.ts`, and a handoff whose justification names `src/legacy/csv.ts` and `src/app/extra.ts`, which was planned and created, when phax checks it, then it is refused with a finding for `src/legacy/csv.ts` that names `src/app/csv.ts` as the path to name instead, a finding that `src/app/extra.ts` is not a deviation of this phase, and a finding that `src/app/csv.ts` (renamed) is uncovered. (refs §5.7, §5.5)

### Renames and deletions are their own deviations

Given a phase that planned to edit `src/legacy/csv.ts` and `src/legacy/format.ts`, renamed the first to `src/app/csv.ts` (git detects the rename) and deleted the second with `git rm`, when phax reconciles the phase commit, then file-reconciliation.json lists `{ kind: renamed, path: src/app/csv.ts, from: src/legacy/csv.ts }` and `{ kind: deleted, path: src/legacy/format.ts }` among its deviations, and neither old path appears in `missingPlannedEdit` or as a `missing-edit` deviation. (refs §5.3, §5.4)

### An unplanned deletion must be justified

Given a phase that deleted `src/unused.ts`, a file no list of the phase names, when phax checks a handoff with no justification for it, then it is refused with a finding naming `src/unused.ts` (deleted). (refs §5.3, §5.5)

### A refused handoff is asked again with its findings

Given a handoff turn whose first answer leaves `docs/export.md` uncovered, when phax refuses it, then phax resumes the same session id with a prompt that contains the finding naming `docs/export.md` (missing-edit), and a second answer that covers it is the one written to the phase folder. (refs §5.9)

### Asks that run out stop the phase

Given a handoff turn whose answer and every corrective resume's answer leave `docs/export.md` uncovered, when the last corrective resume is refused, then the phase is in `handoff_failed`, no phase-handoff.json or phase-handoff.md is written, `phax run` exits 1, and under `--json` stdout holds a `paused` outcome with reason `handoff-refused` and the phase id; a later `phax resume --yes` runs the handoff turn again. (refs §5.10)

### phax handoff check refuses a draft

Given a phase worktree during its handoff turn and a draft that leaves one deviation uncovered, when `phax handoff check <file>` runs on it, and again with the draft on stdin as `phax handoff check -`, then both print the finding naming the uncovered path and its kind and exit 1. (refs §5.11)

### phax handoff check accepts a covering draft

Given a phase worktree and a draft that covers every deviation once, when `phax handoff check <file>` runs, then it prints that the handoff is accepted with its deviation and justification counts and exits 0. (refs §5.11)

### The command and phax agree

Given a table of handoff documents (accepted, uncovered path, twice-named path, unknown path, old rename path, missing key) and one reconciliation, when each is checked by `phax handoff check` and by phax's own check after the handoff turn, then both give the same findings in the same order for every document. (refs §5.12)

### phax handoff deviations lists kinds and a paste-ready array

Given a phase worktree whose reconciliation has a rename, a deletion and an unplanned file, when `phax handoff deviations` runs, then it prints one line per deviation with its kind (the rename with its old path) and a JSON array of the deviation paths, and exits 0. (refs §5.13)

### The phase guard lets both commands run

Given the working directory is a phase worktree, when `phax handoff check <file>` and `phax handoff deviations` run, then neither is refused by the phase guard, and both are classified allowed. (refs §5.14)

### Outside a phase worktree they refuse

Given the main checkout, which is not a phase worktree, when `phax handoff check draft.json` runs, then it exits 1 with a sentence saying it reads a phase worktree's reconciliation, and checks nothing. (refs §5.15)

### The prompt names the deviations, the schema and the commands

Given a phase with deviations, run once with each of Claude Code, Codex and Mistral Vibe, when the handoff turn's prompt is saved, then it lists each deviation with its kind, states the `phase-handoff` schema, names `phax handoff check` and `phax handoff deviations`, and names no provider. (refs §5.16, §5.17)

### Same document on all providers

Given the same covering handoff document answered by Claude Code (handed `--json-schema`), Codex (handed `--output-schema`) and Mistral Vibe (schema in the prompt), when phax judges each answer, then each is accepted and the three phase-handoff.json files are identical but for nothing. (refs §5.17)

### Readers get the rendering

Given an accepted handoff for phase-01 of a two-phase run, phase-02 declared interactive-free, when phase-02's prompt, the review handoff and the compliance review prompt are built, then each contains phase-01's phase-handoff.md as rendered from its document, its justifications included, and none contains text the document does not hold. (refs §5.19)

### The PR body lists justifications, never a literal match

Given a run whose phase-02 document justifies five deviations in three entries, one of which writes no deviation path in any text field, when `phax publish-pr` builds the body, then phase-02's line reads `5 deviations, 3 justifications`, its three justifications are listed with their path counts and reasons, and no phase-02 deviation is listed as unexplained or unchecked. (refs §5.20, §5.8)

### records explain reads the document

Given a phase record with a structured handoff of 5 deviations and 3 justifications, and one with a legacy handoff, when `phax records explain <commit>` runs on each, with and without `--json`, then the first shows `structured · 5 deviations, 3 justifications` and `"handoff": { "kind": "structured", "deviations": 5, "justifications": 3 }`, the second `legacy` and `{ "kind": "legacy" }`. (refs §5.21)

### No plan needed

Given a phase worktree whose `.phax-context/` holds a reconciliation and no plan.md and no other phase's files, when `phax handoff check <file>` runs, and phax renders the accepted document, then the check gives its usual findings and the rendering is complete, reading nothing but the document and the reconciliation. (refs §5.22)

### A run started before the upgrade resumes

Given a run whose phase-01 committed under phax 0.46.0 with a four-section phase-handoff.md and no phase-handoff.json, and whose phase-02 had not started, when `phax resume --yes` runs under the new release, then phase-01 is not asked for a handoff again, phase-02's prompt carries phase-01's Markdown as it was written, phase-02 answers a structured handoff, and the PR body lists phase-01's deviations as not checked. (refs §5.23)

## 9. Open questions

### q-naming — How does a justification name the paths it covers?

- explicit — An explicit list of deviation paths, possibly long — abandons: brevity: a justification of a 40-file folder lists 40 paths, though `phax handoff deviations` prints them ready to paste
- globs — Folder prefixes or globs, expanded by phax against the deviations — abandons: exactness: a glob covers whatever matches, including deviations the agent never looked at, which is the loose match this spec removes
- both — Either, per entry — abandons: one rule: two coverage semantics for the agent, the decoder and every reader, and the glob's over-coverage stays available

Recommendation: explicit — The length costs nothing a paste does not fix, while a glob reintroduces a match that covers more than the agent meant. Globs belong at the source, in the plan's file lists (the separate plan-format spec).

### q-renames — Should the reconciliation report renames and deletions as deviation kinds of their own in this spec?

- kinds-now — Yes: `renamed` (by its new path) and `deleted` become kinds, and a moved planned file is no longer missing — abandons: a stable reconciliation shape: phase-file-reconciliation moves (0.26.0 frozen), and global counts change for runs after the upgrade
- later — No: keep today's lists and let the handoff justify the old and new paths separately — abandons: the brief's most common false deviation: each rename stays two deviations, and an unplanned deletion is still never asked for

Recommendation: kinds-now — Both are already detected in reconcile.ts, and they are the most common false deviation in the brief's reading of the records. Moving the shape once, in the same change that makes coverage strict, is cheaper than making agents justify artefacts of the report.

### q-asks — How many corrective resumes, and what when they run out?

- two-then-failed — Two corrective resumes, then the phase stops in `handoff_failed` — abandons: the one-resume rule every other structured call follows (docs/structured-answers.md), and one more turn's cost on a stubborn session
- one-then-failed — One corrective resume, then `handoff_failed` — abandons: a second chance on long deviation lists, where one missed path after a long correction would stop the run for the operator
- one-then-warn — One corrective resume, then a warning, as today — abandons: the guarantee itself: an unjustified deviation still reaches the PR, which is the problem this spec solves

Recommendation: two-then-failed — A warning nobody acts on is the problem; `handoff_failed` is already resumable by `phax resume`. A handoff has many more items to get exactly right than other answers, and the check command makes a second refusal rare, so the extra turn is cheap insurance against stopping a run.

### q-turn-form — What form does the handoff turn's answer take?

- structured-answer — The turn's final message, as a structured answer (`--json-schema` / `--output-schema` / schema in prompt), with the command to check a draft first — abandons: one place for the draft and the answer: the agent writes a draft file to check, then answers the same JSON again
- file — A file the agent writes under `.phax-context/`, checked with the command and read by phax — abandons: provider-held shape: no provider enforces the schema on a file, so every shape error costs a corrective resume, and the guarded `.phax-context` read stays on the path

Recommendation: structured-answer — The provider then holds the shape and phax holds coverage, as for the closing turn; the draft file is a scratch the agent may skip.

### q-records — Which handoff files does the phase folder keep?

- both — phase-handoff.json as the record and phase-handoff.md rendered from it — abandons: a single source on disk: the Markdown is a derived copy a hand edit could make disagree with the JSON
- json-only — Only phase-handoff.json; every reader renders on the fly — abandons: a readable file in the run folder and the record for a person browsing them, and the file name every reader and the review handoff link to today

Recommendation: both — Readers, `records explain` and a person keep a readable file, and phax always rewrites the Markdown from the JSON, which stays the one judged.

### q-legacy — How does a run started before the upgrade resume?

- read-as-is — Earlier phases' legacy Markdown is read as written and counts as valid; their deviations show as not checked; later phases answer the document — abandons: uniformity inside one run: a mixed run carries two handoff kinds, and its PR body has a not-checked list
- require-reset — Refuse to resume a run with legacy handoffs until `phax reset-phase` reruns them — abandons: finished work: phases already committed and reviewed would run again, at their full cost, to change a report

Recommendation: read-as-is — Records of older releases are read by their own shape elsewhere in phax; reading a legacy handoff as text keeps the run going and is honest about what was not checked, without bringing back the literal match.

## 9b. Arbitrated questions

None.

## 10. Implementation-planning note

Settled:

- The brief's Settled list (structured document in `@lbdremy/phax-schemas`, decoder then coverage check, refusal resumes the session, a phax check command running the same code, every reader on the document, provider-agnostic) is the operator's and is not reopened.
- Code facts re-checked at 0.47.0-dev: `validateHandoffSections`, `buildDeviationBlock`, `buildHandoffPrompt` and `HandoffValidationError` are in src/app/handoffGeneration.ts; `findUnexplainedDeviations`, `findUnexplainedGlobalDeviations` and `deviationPaths` are in src/domain/reconciliation/explained.ts (prBody.ts imports them); `validateHandoffSections` is also used by `committedHandoffIsValid` (src/app/handoffInjection.ts), which drives resume's owed-handoff predicate. The phase prompt (src/app/promptGeneration.ts) also asks the phase turn to write phase-handoff.md; that request goes: the handoff turn alone produces the handoff.
- Persisted shapes that move: (1) new format `phase-handoff` (the answer and the record are the same document, as `interactive-handoff`; strict, `answerSchemaUrlField`, strictString patterns), with a corpus case tests/behaviourCorpus/cases/formats/phase-handoff.json; (2) `phase-file-reconciliation` gains the required `deviations` list and stops listing renamed or deleted planned paths as missing: its 0.26.0 shape is frozen as src/schemas/history/phase-file-reconciliation/0.26.0.ts, the reader lifts 0.26.0 files (deriving `deviations`), and the existing corpus case gains the new shape and a 0.26.0 case. Shapes that do not move: phase-status and run-status (`handoff_failed` exists; the substate's `missing` is not persisted), phase-record-manifest (it does not enumerate artifact names), global-file-reconciliation (unstamped; its statuses already include renamed and deleted).
- The schemas package closure grows by the new handoff schema module and the frozen reconciliation module; the operator lifts tests/unit/architecturalGuards.test.ts with a `CLOSURE_SRC_PENDING` list naming, indicatively, `src/schemas/phaseHandoff.ts` and `src/schemas/history/phase-file-reconciliation/0.26.0.ts` (plus any module the new schema imports that is not yet in `CLOSURE_SRC_ALLOWLIST`).
- The refusal path uses the existing `handoff_failed` phase state and the existing `HandoffMissing` event: no new state. The event's payload and the substate's `missing` carry findings instead of section names; transitions live in src/domain/reducer.ts and src/domain/matrix.ts (through the state module's functions), and docs/state-machine.md's `HandoffRequested`, `HandoffValidated`, `HandoffMissing` rows and the `handoff_failed { missing }` line are reworded to findings.
- `phax handoff check` and `phax handoff deviations` are read-only: they read a document (file or stdin) and the reconciliation phax writes into the worktree's `.phax-context/` before the handoff turn, and write nothing. They are classified `allowed` in the phase guard's table (src/domain/security/phaseGuard.ts) and its refusal sentence names them. Exit codes: 0 accepted (or listed), 1 refused, or run outside a phase worktree, or no reconciliation in it; 64 for a refused call (unknown option, terminal read as stdin), per the README table. Under `--json` the check answers a contract object (no `$schema`) with its findings.
- phax's own post-turn check reads the run folder's reconciliation, never the worktree copy: an agent editing `.phax-context/` changes what its own command says, not phax's verdict.
- What `phax-do` reuses: the `phase-handoff` document and its rendering, the coverage check, the handoff turn with its corrective resumes and `handoff_failed` stop, both `phax handoff` commands, the reconciliation's deviation kinds, and the phase-folder pair phase-handoff.json/.md. None of them reads plan.md, another phase or a next phase; the next-phase prompt is the one reader that adds a "previous phase" frame around the rendering.

Left open:

- The field names of the document (`delivered`, `decisions`, `locations`, `mustKnow`, `deviationJustifications`) and the rendered Markdown headings are indicative; the rendering must not say "next phase" in a way that needs one (phax-do).
- Whether a rename into a planned path (old path unplanned, new path planned for create) is a deviation is the planner's to settle with a test; the spec requires only one deviation per path and that a moved planned file is never `missing`.
- The exact wording of findings and of the paused lines is indicative; each finding naming the field, and for coverage the path and kind, is not.
- The PR body's section title and order inside "Needs your review" are indicative; the cut order (deviations first) stays.

Constraints:

- Answers to §9 change requirements r-kinds, r-moved-not-missing, r-exhausted, r-records and r-legacy and their criteria; the requirements are written with each recommendation.
- Secure mode: the handoff turn is granted `phax handoff check` and `phax handoff deviations` the way the in-phase agent is granted `phax brief` (a source in security.json), on every provider.
- A new structured call `phase-handoff` joins STRUCTURED_CALLS (native on Claude Code until the real-CLI smoke test says otherwise, as for `closing-turn`, which is also a `--resume` with tools).
- docs/upgrading.md gets a release entry: the handoff is now a structured answer and phase-handoff.json appears beside phase-handoff.md; file-reconciliation.json is stamped with the new release and gains `deviations`, renamed and deleted planned files leaving the missing lists; an `@lbdremy/phax-schemas` before it cannot read the new shapes; `phax records explain --json` replaces `handoffPresent` with `handoff`; a refused handoff now pauses with reason `handoff-refused` (exit 1, as before); a run started earlier resumes, its earlier phases' Markdown handoffs read as written and shown as not checked.
- docs/json-output.md: the `paused` reasons gain `handoff-refused` (exit 1) in the run/resume paragraph and the exit-code list; `phax records explain --json`'s `handoff` field; the `phax handoff check --json` answer. docs/structured-answers.md: the opening list and the per-provider table gain the phase handoff, the coherence-check list gains the coverage check, and the corrective-resume section states the handoff's own count from q-asks.
- The phase record allowlist (src/domain/records/phaseRecordFiles.ts) gains phase-handoff.json, not transcript-class.
- No literal path matching survives anywhere: `findUnexplainedDeviations` and `findUnexplainedGlobalDeviations` go, and the compliance prompt's handoff and files questions read the rendered justifications.
- Every new or changed persisted shape is versioned with its `$schema` stamp, frozen when its shape moves, and covered by behaviour-corpus cases in the same change.

## 11. Docs page

Page: docs/phase-handoff.md

Reader: An operator whose run paused on a refused handoff, or who reads a PR's justified deviations, and an agent author who wants to know what a phase must answer.

Example: A phase renamed src/legacy/csv.ts to src/app/csv.ts and added two fixtures. `phax handoff deviations` lists three deviations; the draft names the old path; `phax handoff check` refuses it, naming src/app/csv.ts to use instead; the corrected draft passes with exit 0, and the PR lists the two justifications with their reasons.
