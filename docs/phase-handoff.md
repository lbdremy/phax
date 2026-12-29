# The phase handoff

A headless phase ends by handing back what it did. The handoff says what the phase delivered, what it decided and why, and where its work lives. It also says what a reader must know, and why the phase deviated from its planned files. This page is for an operator who reads a pull request's justified deviations and handoff gaps, or who has a run paused on `handoff-refused`. It is also for an agent author who wants to know what a phase must hand back.

The handoff is a structured document, `phase-handoff.json`, and not free Markdown. phax prepares a draft, and the agent fills it through four `phax handoff` commands. phax then judges the file with one decoder and one exact coverage check. Gaps are recorded, but they never stop a run.

## The draft phax prepares

Before the handoff turn, phax writes two files into the `.phax-context/` folder of the phase worktree:

- `handoff.json` is the draft. It has the document's keys, with `$schema` first, then `delivered`, `decisions`, `locations`, `mustKnow`, `deviations` and `deviationJustifications`. Every deviation of the phase's file reconciliation is already listed in `deviations`, and the other lists are empty.
- `file-reconciliation.json` is a copy of the phase's reconciliation. The commands read only this copy and the draft, and never `plan.md` or another phase.

phax refuses the draft as it is written, because `delivered` needs at least one entry and each deviation needs a justification. The agent edits the draft only through the commands below. phax judges coverage against the reconciliation in the run folder, never against the draft's own list. So a hand-edited `deviations` list is still a finding:

- An entry that was left out is `dropped`.
- An entry whose kind or old path differs is `changed`.
- An entry that is not a deviation, or that names a path again, is `added`.

`phax handoff check` then exits 1, and phax's judgment after the turn sends these findings to the corrective resumes. After the last resume, they are not recorded as gaps, because the recorded document carries the reconciliation's `deviations`, whatever the draft listed.

When `phax resume` goes into a handoff turn, phax keeps an existing draft if it decodes and its `deviations` equal those of the reconciliation. Otherwise phax writes a fresh draft.

## The four commands

All four commands run inside a phase worktree, and they read only the draft and the copy of the reconciliation. Outside a phase worktree, or when there is no reconciliation, each one exits 1. Each takes `--json` (see [Machine answers](json-output.md#the-phax-handoff-commands)).

| Command                                           | What it does                                                                                                      |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `phax handoff justify <path>… --why <text>`       | Adds one justification covering exactly the named deviation paths. `--replace` moves paths from earlier reasons.  |
| `phax handoff add <field> <value>`                | Appends to `delivered`, `decision` (with `--why`), `location` (with `--names a,b`) or `must-know`.                |
| `phax handoff check [file\|-]`                    | Judges the draft (or a file, or stdin) as phax will after the turn, and prints every finding.                     |
| `phax handoff deviations`                         | Lists each deviation by kind and path, then the paths as one JSON array ready to paste.                           |

Exit codes:

- **0**: the command is done, or the document is accepted.
- **1**: the command is refused. That happens when a path is not a deviation, when another justification already covers a path, when `check` has findings, or when the command does not run in a phase worktree. `justify` and `add` write the draft only when they exit 0.
- **64**: the call is refused. That happens when no path is given, when `--why` is empty, when the field is unknown, when a decision has no `--why`, when a location has no `--names`, or when stdin is a terminal.

One reason may cover several paths, and each path is covered once. A renamed file is named by its **new** path, and its old path is not a deviation of its own.

## Exact coverage by path

The `paths` of the justifications must name the path of every deviation exactly once. A path written only in a text field, such as a decision or a reason, covers nothing. The judge reports its findings in this order:

1. When the draft does not decode, it reports the decoder's findings alone.
2. Otherwise, it reports the findings on the `deviations` list (`dropped`, `changed`, `added`). Then it reports `uncovered`, which is a deviation that no justification names. Last come `unknown`, which is a justified path that is not a deviation, and `twice`, which is a path named again after its first occurrence.

`phax handoff check` and phax's judgment after the turn print the same lines in the same order, so a draft that passes `check` passes the turn.

## The two corrective resumes, then gaps

After the handoff turn, phax judges the draft. When it refuses the draft, it sends the findings back to the **same session**, at most twice. Each resume streams to `handoff-correction-01.jsonl` or `handoff-correction-02.jsonl`, and its cost is counted under the role `handoff`.

- A draft that decodes but still has gaps is **accepted with gaps**. phax records the document with the reconciliation's `deviations`, and writes the gaps that remain (`uncovered`, `unknown`, `twice`) to `phase-handoff-findings.json`. The run then goes on, because a gap never stops a run.
- When a draft still does not decode after the second resume, phax leaves the phase in `handoff_failed` and pauses the run.

## `handoff-refused` and `phax resume`

A draft that does not decode pauses the run with the reason `handoff-refused` and exit 1. The output prints the draft's findings. The phase's commit stays, and only its handoff is still owed.

```bash
phax resume garden-sync --yes
```

Resume runs the phase's handoff turn again in its session, again with up to two corrective resumes. It keeps the draft when the draft still decodes. Resume judges the draft against the phase's `file-reconciliation.json` in the run folder. When that file is missing, is not JSON or does not decode, resume refuses with exit 10 and names the file, and it leaves the run paused as it was.

When the worktree or the session id is gone, resume refuses with exit 1 and names the remedy. You can also write `<run folder>/<phase>/phase-handoff.json` by hand as a `phase-handoff` document, then resume. Resume then judges that file against the run folder's reconciliation as it judges a draft, with no agent turn. It renders `phase-handoff.md` and records the gaps in `phase-handoff-findings.json`. When the file does not decode, the run pauses on `handoff-refused`. See [`phax resume`](../README.md#when-a-run-stops).

A run that 0.46 or earlier started does not resume, because 0.47.0 refuses it with exit 2. You finish such a run with 0.46. phax reads a Markdown handoff as written in only two places, which are the records that earlier releases wrote and a run that a 0.47.0 pre-release build started. In such a run, a committed phase whose `phase-handoff.md` holds the four sections that the build asked for, and which has no `phase-handoff.json`, owes nothing. The next prompt then carries that Markdown as written. See [Upgrading](upgrading.md).

## Files in the phase folder and the record

| File                           | Holds                                                                                        |
| ------------------------------ | -------------------------------------------------------------------------------------------- |
| `phase-handoff.json`           | The accepted document (`phase-handoff` format).                                              |
| `phase-handoff.md`             | phax's rendering of it, which the next phase's prompt carries. Rendered, never hand-written. |
| `phase-handoff-findings.json`  | The gaps, when any remain (`handoff-findings` format). Absent when there are none.           |
| `handoff-generation.jsonl`     | The handoff turn's transcript.                                                               |
| `handoff-correction-0N.jsonl`  | A corrective resume's transcript.                                                            |

The record carries the same files. `phax records explain` shows the phase's handoff in one of four states:

- `structured` when the phase carries `phase-handoff.json`.
- `interactive` when it carries a declared stop's files and no `phase-handoff.json`.
- `legacy` when it carries Markdown only.
- `unreadable` when its `phase-handoff.json` is not JSON or does not decode, whatever Markdown sits beside it.

The rendering has five sections, which are `## What was delivered`, `## Key decisions and why`, `## Exact locations (file paths and exported names)`, `## What a reader needs to know` and `## Deviations and their justifications`. An empty section reads `- (none)`.

The readers read either the document or this rendering. They are the next phase's prompt, a stop's seeds, the review handoff, the compliance review, the PR body and `phax records explain`. In the PR body, the phase lines read `N deviations, J justifications, G gaps`, and the **Needs your review** section lists `### Handoff gaps` and `### Justified deviations`. A phase that has a Markdown handoff alone reads `N deviations, not checked`. A phase whose `phase-handoff.json` cannot be read reads `handoff unreadable`, and **Handoff gaps** lists it as not checked.

## Renamed and deleted deviations

The reconciliation reports two kinds of deviation beside the unplanned and the missing ones:

- **`renamed`** is a file that git reports as renamed. It is named by its new path, and it carries the old path in `from`.
- **`deleted`** is a file that the phase removed.

A planned file that was moved away or deleted no longer counts as missing. It leaves the missing lists and shows as `renamed` or `deleted` instead. When a rename lands on a planned path, the new path counts as planned, whether created as planned, as `createdButPlannedEdit`, or as an optional file touched. The old path then becomes a `deleted` deviation.

The deviations list `renamed`, `deleted`, `unplanned-created`, `unplanned-edited`, `missing-create` and `missing-edit`, in that order of kind, with one entry per path.

## A worked example

A phase planned to edit `src/export/index.ts`. The agent moved `src/export/writer.ts` to `src/export/csv.ts`, and it added two fixtures that the plan did not name.

```
$ phax handoff deviations
renamed            src/export/csv.ts  (from src/export/writer.ts)
unplanned-created  tests/fixtures/export/empty.csv
unplanned-created  tests/fixtures/export/quoted.csv
  • Say why these files differ from the plan with `phax handoff justify src/export/csv.ts tests/fixtures/export/empty.csv tests/fixtures/export/quoted.csv --why <reason>`: the reason.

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

`check` exits 0. If the second `justify` had named only `empty.csv`, `check` would exit 1 and print the `quoted.csv` deviation as `uncovered`. Suppose two corrective resumes were then refused with only that gap left. phax would accept the document, record the gap in `phase-handoff-findings.json`, and list it in the PR body:

```
### Handoff gaps
- `tests/fixtures/export/quoted.csv` — unplanned-created in phase-02: <message>
### Justified deviations
- … one line per justification, with its paths
```

A reviewer reads the gaps first, because each one is a deviation that nobody explained.
