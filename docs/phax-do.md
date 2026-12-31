# phax do: one task, no plan

`phax do` runs one small task, whose files you can name, with the same guarantees as a plan's final phase: its own worktree, a gate that must exit green, the same-session fix loop, the reconciliation of what was touched against what was stated, the structured handoff, the records, and a review kept open for `phax publish-pr`. It skips the ceremony that only pays for a larger change: no spec, no plan file, no lint, no artifact approval. This page is for an orchestrating agent that wants those guarantees for a short task, and for a person who wants the same thing typed in one line.

## The do-task document

An agent gives phax do a task as a versioned document, read with `--task <file|->`: a file's path, or `-` for stdin. phax decodes the document before anything else runs, exactly as `phax artifact decide --verdicts <file|->` reads a decide-verdicts document, so a document that does not fit is refused at its field and nothing is created.

```json
{
  "$schema": "https://docs.phax.run/schemas/do-task/0.51.0.json",
  "title": "Export invoices as CSV from the billing page",
  "intent": "Add a CSV export of invoices to the billing page.\nUse the ledger's minor units.",
  "gateProfile": "standard",
  "model": null,
  "effort": null,
  "plannedFilesToCreate": ["src/app/exportInvoices.ts", "src/app/exportInvoices.test.ts"],
  "plannedFilesToEdit": ["docs/export.md"],
  "optionalFilesToEdit": ["src/app/index.ts"],
  "commit": { "subject": "feat(billing): export invoices as CSV", "body": "Adds the CSV export use case and documents it." }
}
```

Every key is required, and an unknown key is refused. `title` is the run's and the phase's title, one line; `intent` is the instructions the phase's agent reads, and may span lines; `gateProfile` names a profile phax.json defines. `model` is a catalogued model id or `null` for the routing catalog's default; `effort` is one of the plan efforts (`none`, `off`, `low`, `medium`, `high`, `xhigh`, `max`, `ultracode`, `ultra`) or `null`. `plannedFilesToCreate`, `plannedFilesToEdit` and `optionalFilesToEdit` are the reconciliation's contract: the files the agent is expected to create, to edit, and may touch without that counting as a deviation. A path named twice, in one list or across two, is refused. `commit.subject` and `commit.body` are the phase commit's message.

Before writing a document by hand, read its contract from phax itself:

```bash
phax do --json-schema | jq '.input.task.properties | keys'
["$schema", "commit", "effort", "gateProfile", "intent", "model", "optionalFilesToEdit", "plannedFilesToCreate", "plannedFilesToEdit", "title"]
```

`--json-schema` prints the full JSON Schema of the document and runs nothing.

## Running a task from an agent

An agent that drives phax pipes a do-task document on stdin and names itself:

```bash
$ phax do --task - --by machine:orchestrator --json < task.json
```

With `task.json` naming the two files to create, the one to edit and the one optional above, under the `standard` profile and its commit, the run goes through its one phase and reaches review. The answer's `outcome` is `review_open`, carrying the phase's accepted `handoff` document (the `phase-handoff` the phase's agent filled, whose justification covers the one fixture it added outside the stated files) and `handoffGaps`, empty because every deviation was justified:

```json
{
  "qualifiedName": "acme.export-invoices-as-csv",
  "crossProject": false,
  "outcome": {
    "kind": "review_open",
    "phaseCount": 1,
    "pullRequest": null,
    "completions": [],
    "finalReport": "/home/ada/.phax/runs/acme.export-invoices-as-csv/final-report.md",
    "handoff": {
      "$schema": "https://docs.phax.run/schemas/phase-handoff/0.47.0.json",
      "delivered": ["src/app/exportInvoices.ts: the CSV export use case"],
      "decisions": [], "locations": [], "mustKnow": [],
      "deviations": [{ "kind": "unplanned-created", "path": "tests/fixtures/invoices/a.csv" }],
      "deviationJustifications": [{ "paths": ["tests/fixtures/invoices/a.csv"], "why": "fixture for the export test" }]
    },
    "handoffGaps": []
  }
}
```

A dry run is the one outcome with a shape of its own. `phax do --dry-run --json` answers the outcome kind `do-dry-run`, not `phax run`'s `dry-run`, and its report holds what the task's dry run prints. [Answers on stdout](json-output.md#answers-on-stdout) lists its keys. The other outcomes are `paused`, `stopped` and a refusal's `error` line, and each has the shape that `phax run` answers, which [Machine answers](json-output.md) describes. Once the run is in review, open its pull request as for any run:

```bash
phax publish-pr export-invoices-as-csv
```

## The shorthand

A person typing writes the task in one line instead of a file. The shorthand builds the same do-task document, then validates, records and runs it exactly as one given with `--task`:

```bash
phax do "Export invoices as CSV" --files src/app/exportInvoices.ts,docs/export.md --gate standard
```

The intent's first non-blank line becomes the title and the commit subject; the whole intent becomes the commit body. `--files` takes the comma-separated paths the task touches, with no optional files; `--gate` names the profile and is required, because a plan always declares one and a task says as much. `--model` and `--effort` are the shorthand's own flags, read the same way the document's `model` and `effort` are. `-` as the intent reads it from stdin, as `--task -` does for the document.

### The create/edit split

The shorthand does not ask which of its `--files` are new: phax reads the run's start commit once, before the run is named, and plans a path for edit when that commit already holds it, for create otherwise, whatever the working tree holds. A do-task document given with `--task` is never checked this way: its three lists are taken as given, and a wrong split shows up as a deviation in the reconciliation and the handoff, not as a refusal.

## Who asked: `--by`

Every task names its requester, as `phax artifact approve --by` names an approver: `--by operator` or `--by machine:<grant>`, the grant in kebab case. With a terminal attached and no `--by`, the requester is the operator, read from the checkout's git identity. Without a terminal and no `--by`, the call is refused with exit 64, saying `--by operator` or `--by machine:<grant>` is required: a run with no terminal and no requester would record nobody.

## The gate profile

A task always names a profile phax.json defines: the document's `gateProfile`, or the shorthand's `--gate`. The shorthand refuses a missing `--gate` with exit 64, naming the profiles defined; a name phax.json does not define, from either input, is refused with exit 2 before any worktree exists, naming the profile and the profiles defined. The named profile gates the phase's every-phase and terminal steps with the same-session fix loop, and it is recorded in the run's one-phase plan, its run-status.json, its do-task.json and its phase record.

## The finish

A task runs the steps that follow a green gate as phax.json sets them for every run, which are the compliance review, the code review and the publication. `--finish <id>` names a finish that phax.json defines under `finishes`, and that finish turns some of those steps on or off for this call alone. So a small task can skip a costly review or publish nothing, while the project's runs keep their settings. A call without `--finish` follows phax.json exactly as `phax run` does, because `phax do` has no default of its own. The finish is the call's alone, so the do-task document has no key for it, and do-request.json does not record it. The run's run-status.json records it instead, as it does for `phax run`. A finish that phax.json does not define is refused with exit 2 before any worktree exists, and the refusal names the finishes that are defined. [Finishes](finishes.md) explains how to name them, what a run under one prints, and how to run by hand a step that a finish left out.

## Model and effort

A task runs with the model and effort it names. The document names them in `model` and `effort`, and the shorthand takes them from `--model` and `--effort`. A `null` value takes the routing catalog's default for the providers in priority order. Either way, the phase is held to phax.json's assignment bounds exactly as a plan's phase is, and a model or effort outside them is refused with exit 11 before any run is named. do-request.json records the model and the effort that ran. It also records where each one came from, `task` or `catalog`, in `modelSource` and `effortSource`, so a task that names its model and leaves its effort `null` records `task` for the model and `catalog` for the effort.

## The task bound and protected paths

When a task lists many files, the change is a plan's job rather than a one-phase run's. So `phax do` counts the planned and optional files of a task together, and it refuses the task with exit 11 when the count is above the bound. phax.json's `do.maxFiles` sets the bound, which is 8 when the key is absent. The refusal names the count and the bound, and it names `phax.json do.maxFiles` as the key that sets the bound, even when the bound is the default. Its help line points to `phax artifact new plan`:

```bash
$ phax do --task task.json --by operator    # 12 files listed, no do key in phax.json
phax do refused: the task lists 12 files, more than the 8 allowed (the default bound, as phax.json do.maxFiles is unset)
help: a change this wide is a plan: write one with `phax artifact new plan`, or split the task
$? = 11
```

phax.json takes the `do` key only at the `phax-config` stamp 0.51.0. A phax.json that is still stamped 0.48.0 and carries `do` is refused with exit 2 by every command, and the refusal names `phax schema upgrade`. That command restamps phax.json and changes nothing else, so run it before you add `do`, then commit phax.json.

A planned or optional file that matches a protected path, phax.json's own `protectedPaths`, the gate profile's own, or phax.json itself, is refused the same way, with exit 11, naming the path: no task may change a file a person's decision protects.

## The dry run

`--dry-run` works with `--task` and with the shorthand. It resolves everything a run would, and it creates nothing, so no run folder, registry entry, branch or worktree appears. It prints the run name, then the gate profile and its steps. Next comes the finish, which is `none` without `--finish`, followed by two lines that give the compliance review, the code review and the publication level the run would apply. Each of these values names its source, which is either the finish or the phax.json key it comes from. Then come the files to create, to edit and optional, counted against the bound, with the key that sets the bound. The last lines give the model and the effort, each with where it came from, then the security mode, the provider priority and the requester:

```
$ phax do "Export invoices as CSV" --files src/app/exportInvoices.ts,docs/export.md --gate standard --dry-run
Would run: acme.export-invoices-as-csv (phax do, 1 phase, from the arguments)
gate standard: typecheck, test, lint (every phase) · check:full (terminal)
finish: none
  compliance review: on (phax.json review.compliance.enabled) · code review: on (phax.json review.code.enabled)
  publish: pull-request (phax.json publish)
files: create src/app/exportInvoices.ts · edit docs/export.md · optional none (2 of 8 allowed, the default bound, as phax.json do.maxFiles is unset)
model: claude-sonnet-5-6 (routing catalog default) · effort: medium (routing catalog default)
security: secure (from phax.json security.profile)
provider priority: claude-code → codex-cli (from model-routing.json)
requester: operator (Ada Lovelace)
```

With `--finish light`, where `light` turns the compliance review off and publishes nothing, the finish lines name it as the source of the values it sets:

```
finish: light
  compliance review: off (finish light) · code review: on (phax.json review.code.enabled)
  publish: none (finish light)
```

When the requester cannot be resolved (no terminal and no `--by`), a dry run reports it as unresolved and still exits 0, saying that `--by` is required without a terminal: a dry run run without `--by` in a script does not prove the real call would pass the requester check, but it says so.

## What the run keeps

Before the phase starts, phax writes do-task.json (the document exactly as given, byte for byte, or exactly as the shorthand built it) and do-request.json (how the task came in, the requester, and the resolved model and effort with the source of each) into the run folder, with byte-identical copies in `phase-01/`:

```json
~/.phax/runs/acme.export-invoices-as-csv/do-task.json      the document as received
~/.phax/runs/acme.export-invoices-as-csv/do-request.json
{
  "$schema": "https://docs.phax.run/schemas/do-request/0.51.0.json",
  "input": "task-file",
  "requester": { "kind": "machine", "grant": "orchestrator" },
  "model": "claude-sonnet-5-6",
  "effort": "medium",
  "modelSource": "catalog",
  "effortSource": "catalog"
}
```

`input` is `task-file`, `task-stdin` or `arguments`. The phase record carries both files, so `phax records explain` can read them back. Everything else about the run is ordinary: the document projects to a one-phase plan kept in the run folder as phax-plan.json and plan.md, so `phax resume`, `phax ls`, the review commands, `phax records explain` and `phax publish-pr` read a task's run exactly as they read a plan's.

## The commit's trailer

A task's phase commit carries the same trailers a plan's phase commit does, and one more, last: `Run-Kind: do`. A plan's run carries no such trailer.

```
Run-Id: export-invoices-as-csv-1765100000000
Short-Name: export-invoices-as-csv
Phase-Id: phase-01
Phase-Title: Export invoices as CSV from the billing page
Model: claude-sonnet-5-6
Effort: medium
Gate-Log: phase-01/checks-attempt-01.log
Run-Kind: do
```

## `phax records explain`'s origin

Reading a task's phase commit with `phax records explain` shows an `origin` line before the usual `prompt` line, read from the record's do-task.json and do-request.json:

```
origin   phax do · "Export invoices as CSV from the billing page" · 4 files · from a task file · by machine:orchestrator
prompt   4.1 KB   diff  +120 −8   handoff  structured · 1 deviation, 1 justification, 0 gaps
```

`--json` carries the same facts as `origin`: `{ "kind": "do", "title": …, "files": 4, "input": "task-file", "requester": { "kind": "machine", "grant": "orchestrator" } }`. A plan's run answers `{ "kind": "plan" }` and prints no origin line.

## The release notes

The release notes list every do run once, by its short name and its commit subject, under a `### Tasks` section of their own, and raise no warning that the run completes no plan:

```
### Tasks
- export-invoices-as-csv — feat(billing): export invoices as CSV
```

## The overlap warning

When another run of the project is neither archived nor completed and plans one of the task's files, `phax do` prints a warning naming that run and the shared paths, and runs the task anyway: two runs sharing a file are a conflict discovered at merge, as for two plans today, not a reason to refuse a quick task.

## Fixing a run's findings

`--fixes <run>` turns a task into a fix of code-review findings, which the operands name by id, as in `phax do --fixes gate-retry F2 F5`. The run must be in review, or be a fix run that has landed. The fix run starts from that run's final branch, and the agent reads each finding as the review recorded it. When the gate is green and the fix's own code review reports no `bug`, phax lands the commits on that branch by fast-forward and records each finding `fixed`. It then pushes the branch and comments on the run's pull request as the publication level allows, and it never opens a pull request of its own. With `--fixes`, no intent operand is accepted, while `--task` adds intent, files or commit text to what the findings give. [Fix a run's findings with phax do --fixes](fixing-findings.md) shows the dry run and the landing, and says what a moved tip, a conflict, a held landing and a merged pull request each do.

## Resuming a paused task

A task never stops to ask: it takes no `--hold`, and its one phase is never interactive. Only a pause (a rate or usage limit, a lost network, exhausted gates, a refused handoff) or the review it reaches ends it. `phax resume <run> --yes` continues it from the run folder's one-phase plan, under its recorded gate profile, finish, mode and provider priority, and answers exactly as `phax do` would, the handoff document and its gaps included. Resume takes no `--finish`, so a task started under a finish keeps it, as [Finishes](finishes.md#resume-keeps-the-recorded-finish) explains.

## Exit codes

- **0** — the run reached review, or a dry run printed its report.
- **2** — an unknown gate profile, a `--finish` that phax.json does not define, an invalid security mode, or the configuration did not load, all before any worktree exists.
- **11** — the task lists more files than the bound, a planned or optional file is protected, or the run's model, effort or other preflight checks fail an assignment bound.
- **64** — the call is refused before anything is read or checked against the project: a do-task document that does not decode, `--task` given together with the shorthand's own flags, no task given at all, a malformed `--files`, `--gate` or `--model`/`--effort`, a blank intent, or `--by` missing without a terminal.

A pause or a stop during the run answers and exits exactly as `phax run` does; see [Exit codes](../README.md#exit-codes).
