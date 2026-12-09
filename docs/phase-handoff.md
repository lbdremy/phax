# The phase handoff

A headless phase ends by handing back what it did: what it delivered, what it decided and why, where its work lives, what a reader must know, and why it deviated from its planned files. This page is for an operator who reads a pull request's justified deviations and handoff gaps, or a run paused on `handoff-refused`, and for an agent author who wants to know what a phase must hand back.

The handoff is a structured document, `phase-handoff.json`, not free Markdown. phax prepares a draft, the agent fills it through four `phax handoff` commands, and phax judges the file with one decoder and one exact coverage check. Gaps are recorded; they never stop a run.

## The draft phax prepares

Before the handoff turn, phax writes two files into the phase worktree's `.phax-context/`:

- `handoff.json`, the draft. It has the document's keys, `$schema` first: `delivered`, `decisions`, `locations`, `mustKnow`, `deviations` and `deviationJustifications`. Every deviation of the phase's file reconciliation is already listed in `deviations`; the other lists are empty.
- `file-reconciliation.json`, a copy of the phase's reconciliation. The commands read only this copy and the draft, never `plan.md` or another phase.

The draft as written is refused: `delivered` needs at least one entry, and each deviation needs a justification. The agent edits the draft only through the commands below. phax judges coverage against the run folder's reconciliation, never against the draft's own list. A hand-edited `deviations` list is still a finding: an entry left out is `dropped`, one whose kind or old path differs is `changed`, and one that is no deviation, or names a path again, is `added`. `phax handoff check` then exits 1, and phax's judgment after the turn sends these findings to the corrective resumes. After the last resume they are not recorded as gaps: the recorded document carries the reconciliation's `deviations`, whatever the draft listed.

On `phax resume` into a handoff turn, phax keeps an existing draft when it decodes and its `deviations` equal the reconciliation's, and writes a fresh one otherwise.

## The four commands

All four run inside a phase worktree and read only the draft and the reconciliation copy. Outside one, or with no reconciliation, each exits 1. Each takes `--json` (see [Machine answers](json-output.md#the-phax-handoff-commands)).

| Command                                           | What it does                                                                                                      |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `phax handoff justify <path>… --why <text>`       | Adds one justification covering exactly the named deviation paths. `--replace` moves paths from earlier reasons.  |
| `phax handoff add <field> <value>`                | Appends to `delivered`, `decision` (with `--why`), `location` (with `--names a,b`) or `must-know`.                |
| `phax handoff check [file\|-]`                    | Judges the draft (or a file, or stdin) as phax will after the turn, and prints every finding.                     |
| `phax handoff deviations`                         | Lists each deviation by kind and path, then the paths as one JSON array ready to paste.                           |

Exit codes:

- **0**: done, or the document is accepted.
- **1**: refused. A path that is not a deviation, a path another justification already covers, findings from `check`, or not a phase worktree. `justify` and `add` write the draft only when they exit 0.
- **64**: a refused call. No path, an empty `--why`, an unknown field, a decision without `--why`, a location without `--names`, or a terminal read as stdin.

One reason may cover several paths, and each path is covered once. A renamed file is named by its **new** path; its old path is not a deviation of its own.

## Exact coverage by path

The justifications' `paths` must name every deviation's path exactly once. A path written only in a text field (a decision, a reason) covers nothing. The judge reports, in this order:

1. decoder findings alone, when the draft does not decode;
2. otherwise, findings on the `deviations` list (`dropped`, `changed`, `added`), then `uncovered` (a deviation no justification names), then `unknown` (a justified path that is no deviation) and `twice` (a path named again after its first occurrence).

`phax handoff check` and phax's judgment after the turn print the same lines in the same order, so a draft that passes `check` passes the turn.

## The two corrective resumes, then gaps

After the handoff turn, phax judges the draft. A refused draft goes back to the **same session**, at most twice, with the findings. Each resume streams to `handoff-correction-01.jsonl` or `handoff-correction-02.jsonl` and is costed under the role `handoff`.

- A draft that decodes but still has gaps is **accepted with gaps**. phax records the document with the reconciliation's `deviations`, writes the remaining gaps (`uncovered`, `unknown`, `twice`) to `phase-handoff-findings.json`, and the run goes on. A gap never stops a run.
- A draft that still does not decode after the second resume leaves the phase in `handoff_failed` and pauses the run.

## `handoff-refused` and `phax resume`

An undecodable draft pauses the run with reason `handoff-refused` and exit 1. The output prints the draft's findings. The phase's commit stays; only its handoff is owed.

```bash
phax resume garden-sync --yes
```

Resume runs the phase's handoff turn again in its session, with two corrective resumes again, and keeps the draft when it still decodes. It judges the draft against the phase's `file-reconciliation.json` in the run folder: when that file is missing, not JSON or does not decode, resume refuses with exit 10, naming the file, and leaves the run paused as it was. When the worktree or session id is gone, resume refuses with exit 1 and names the remedy; you can also write `<run folder>/<phase>/phase-handoff.json` by hand as a `phase-handoff` document, then resume. The resume judges that file against the run folder's reconciliation as it judges a draft, with no agent turn: it renders `phase-handoff.md`, records the gaps in `phase-handoff-findings.json`, and a file that does not decode pauses the run on `handoff-refused`. See [`phax resume`](../README.md#when-a-run-stops).

A run started by 0.46 or earlier does not resume: 0.47.0 refuses it with exit 2, and you finish it with 0.46. A Markdown handoff is read as written only in the records earlier releases wrote and in a run a 0.47.0 pre-release build started: there a committed phase whose `phase-handoff.md` holds the four sections that build asked for, and no `phase-handoff.json`, owes nothing, and the next prompt carries that Markdown as written. See [Upgrading](upgrading.md).

## Files in the phase folder and the record

| File                           | Holds                                                                                        |
| ------------------------------ | -------------------------------------------------------------------------------------------- |
| `phase-handoff.json`           | The accepted document (`phase-handoff` format).                                              |
| `phase-handoff.md`             | phax's rendering of it, which the next phase's prompt carries. Rendered, never hand-written. |
| `phase-handoff-findings.json`  | The gaps, when any remain (`handoff-findings` format). Absent when there are none.           |
| `handoff-generation.jsonl`     | The handoff turn's transcript.                                                               |
| `handoff-correction-0N.jsonl`  | A corrective resume's transcript.                                                            |

The record carries the same files. `phax records explain` shows the phase's handoff as `structured` (it carries `phase-handoff.json`), `interactive` (a declared stop's files, no `phase-handoff.json`), `legacy` (Markdown only) or `unreadable` (a `phase-handoff.json` that is not JSON or does not decode, whatever Markdown sits beside it).

The rendering has five sections: `## What was delivered`, `## Key decisions and why`, `## Exact locations (file paths and exported names)`, `## What a reader needs to know` and `## Deviations and their justifications`. An empty section reads `- (none)`.

The readers read the document or this rendering: the next phase's prompt, a stop's seeds, the review handoff, the compliance review, the PR body and `phax records explain`. The PR body's phase lines read `N deviations, J justifications, G gaps`, and its **Needs your review** section lists `### Handoff gaps` and `### Justified deviations`. A phase with a Markdown handoff alone reads `N deviations, not checked`. A phase whose `phase-handoff.json` does not read reads `handoff unreadable`, and **Handoff gaps** lists it as not checked.

## Renamed and deleted deviations

The reconciliation reports two kinds beside the unplanned and missing ones:

- **`renamed`**: git reports a rename. It is named by its new path and carries the old one in `from`.
- **`deleted`**: a file the phase removed.

A planned file that was moved away or deleted no longer counts as missing: it leaves the missing lists and shows as `renamed` or `deleted`. When a rename lands on a planned path, the new path counts as planned (created as planned, `createdButPlannedEdit`, or optional touched), and the old path becomes a `deleted` deviation.

Deviations list `renamed`, `deleted`, `unplanned-created`, `unplanned-edited`, `missing-create` and `missing-edit`, in that kind order, one entry per path.

## A worked example

A phase planned to edit `src/export/index.ts`. The agent moved `src/export/writer.ts` to `src/export/csv.ts` and added two fixtures that the plan did not name.

```
$ phax handoff deviations
renamed            src/export/csv.ts  (from src/export/writer.ts)
unplanned-created  tests/fixtures/export/empty.csv
unplanned-created  tests/fixtures/export/quoted.csv

["src/export/csv.ts", "tests/fixtures/export/empty.csv", "tests/fixtures/export/quoted.csv"]
```

The agent fills the sections, then justifies the three paths with two reasons:

```bash
phax handoff add delivered "src/export/csv.ts exports writeCsv, the CSV writer."
phax handoff add decision "Quote every field" --why "Readers of the file differ on bare commas."
phax handoff add location src/export/csv.ts --names writeCsv
phax handoff justify src/export/csv.ts --why "The writer is CSV only now, so the file took its format's name."
phax handoff justify tests/fixtures/export/empty.csv tests/fixtures/export/quoted.csv \
  --why "The two edge cases the writer's tests read."
phax handoff check
```

```
✓ handoff accepted: 3 deviations, 2 justifications
```

`check` exits 0. Had the second `justify` named only `empty.csv`, `check` would exit 1 and print the `quoted.csv` deviation as `uncovered`. After two refused corrective resumes with only that gap left, phax would accept the document, record the gap in `phase-handoff-findings.json`, and list it in the PR body:

```
### Handoff gaps
- `tests/fixtures/export/quoted.csv` — unplanned-created in phase-02: <message>
### Justified deviations
- … one line per justification, with its paths
```

A reviewer reads the gaps first: each is a deviation nobody explained.
