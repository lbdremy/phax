# Machine answers: --json, message lines and --json-schema

This page is for an agent author or a script writer who drives phax. They need to read its answers and act on its failures without parsing text. Every phax command takes `--json`. With it, stdout carries the command's answer as one JSON value, and stderr carries only message lines, which are one JSON object each. Without it, a command prints the text that a person reads. Its arguments, options, codes and error sentences are the same in both modes.

```bash
phax artifact status docs/specs/2611011200-garden-sync.md --json | jq '.questions.open'
phax resume garden-sync --yes --json 2> >(jq -c 'select(.kind == "error")')
phax plans lint --json-schema
```

## Answers on stdout

A successful command writes its answer on stdout as one JSON value. The value is indented by two spaces and ends with one trailing newline. The answer carries the facts, not the text that a person reads. There are two exceptions, where the text is the fact. The first is a `paused` outcome's `lines`, which are the lines that phax prints on stderr at that pause. The second is an `already-in-review` outcome's `message`.

- Some answers are published documents: `artifact-status`, `plan-overview`, `plan-lint`, `run-list` and `finding-list`. In such an answer, `$schema` is the first key, and it names the format and the release that shapes it. `@lbdremy/phax-schemas` reads these documents. All of them except `run-list` carry [next steps](#next-steps) in `next`, their last key. See [Read phax files from code](../README.md#read-phax-files-from-code).
- Any other answer is an object that the command's contract describes. See [Contracts](#contracts). The object has no `$schema`, and every key is required, so an absent value is `null`.

`phax run` and `phax resume` answer `{ qualifiedName, crossProject, outcome }`. The outcome is tagged by `kind`, which is one of `dry-run`, `preview`, `already-in-review`, `review_open`, `stopped` or `paused`. A `paused` outcome carries its `reason` and its `phase`, and `resumeInstructions`, which is the path of the resume instructions or `null` when the pause writes none. It also carries `resetAt`, which is the time that the limit resets, or `null` when phax does not know it. Every outcome carries `next`, which lists what to do from there. See [Next steps](#next-steps).

`phax do` answers the same shape, with two additions. The first is its own dry run: `phax do --dry-run` answers the outcome kind `do-dry-run`, whose `report` holds the run name in `qualifiedName`, how the task came in in `input`, and the task's `title`. It then holds the `gateProfile` with its steps, the `files` to create, to edit and optional, and `bound`, which is the file count against the bound and where the bound is set. Next come `model` and `effort`, and the source of each one, `task` or `catalog`, in `modelSource` and `effortSource`. Then come `security`, `providerPriority` and `requester`, and the report ends with `finish`, which is described below. Beside `report`, the outcome carries `next`, which holds the call that starts the task. The second addition is in a `review_open` outcome of a do run, and of `phax resume` on a do run. Beside `phaseCount`, `pullRequest`, `completions` and `finalReport`, that outcome carries `handoff`, which is the phase's accepted `phase-handoff` document, and `handoffGaps`, which lists its recorded gaps and is `[]` when there are none. A plan's run never carries either key. See [phax do: one task, no plan](phax-do.md).

The settings that a run applies after its last gate are in a `finish` key. This key is in the `report` of the `dry-run` outcome of `phax run` and of the `do-dry-run` outcome of `phax do`. It is also in every `review_open` outcome, whether a plan's run, a do run or `phax resume` reached review. `finish` holds the same value that the run records in its run-status.json:

```json
"finish": {
  "id": "light",
  "complianceReview": { "value": false, "source": "finish" },
  "codeReview": { "value": true, "source": "project" },
  "publish": { "value": "none", "source": "finish" },
  "leftOut": ["compliance-review", "pull-request"]
}
```

`id` is the finish that the call named with `--finish`, or `null` when it named none. `complianceReview` and `codeReview` each hold a boolean `value`, and `publish` holds the publication level, which is `none`, `push` or `pull-request`. Each `source` is `finish` when the finish sets the value and `project` when phax.json does. `leftOut` lists the steps that the project settings turn on and the finish turns off, in the order `compliance-review`, `code-review`, then `push` or `pull-request`. It is `[]` without a finish. See [Finishes](finishes.md).

`phax reset-phase` answers `preview` or `reset` in the same way, and both outcomes carry `next`. `resume` and `reset-phase` answer `preview` only with `--dry-run`, while `run` answers `dry-run` to its own `--dry-run`. The `preview` outcome of `resume` carries three more fields:

- `security` is `{ mode, source }`. `mode` is the mode that the run resumes with, and `source` says where it was recorded from, either `flag` or `config`.
- `providerPriority` is `{ providers, source }`, where `source` is `flag` or `model-routing`.
- `next` holds the resume that was previewed, with the options that the preview was given. See [Next steps](#next-steps).

```
{"kind":"preview","fromState":"rate_limited","nextPhaseId":"phase-03","nextPhaseIndex":2,"skippedPhaseIds":[],"owedStep":"none","skipAcceptance":false,"security":{"mode":"secure","source":"flag"},"providerPriority":{"providers":["claude-code","codex-cli"],"source":"flag"},"next":[{"argv":["phax","resume","garden-sync","--yes"],"why":"Resume the run.","approval":"none"}]}
```

The `reason` of a `paused` outcome can be `handoff-refused`. It means that a phase's handoff draft still did not decode after its two corrective resumes, and the command exits 1. See [The phase handoff](phase-handoff.md#handoff-refused-and-phax-resume).

`phax records explain <commit> --json` answers a `handoff` field, which replaces the earlier `handoffPresent` boolean. The field takes one of these values:

- `{"kind":"structured","deviations":3,"justifications":2,"gaps":0}` for a phase that carries `phase-handoff.json`.
- `{"kind":"interactive"}` for the handoff of a declared stop.
- `{"kind":"legacy"}` for a handoff in Markdown only.
- `{"kind":"unreadable"}` for a `phase-handoff.json` that is not JSON or does not decode, whatever Markdown sits beside it.
- `null` when the record has no handoff.

`phax records explain <commit> --json` also answers `origin`, read from the record's do-task.json and do-request.json, never from its manifest:

- `{"kind":"do","title":"…","files":4,"input":"task-file","requester":{"kind":"machine","grant":"orchestrator"}}` for a phax do task's record, `input` one of `task-file`, `task-stdin` or `arguments`.
- `{"kind":"plan"}` for a plan's run, which carries neither file.
- `{"kind":"unreadable"}` for a record that carries only one of the two files, or one that does not decode.

`phax records explain <commit> --json` also answers `finish`, read from the record's manifest. It is `{"id":"light"}` for a phase whose run applied the `light` finish, and `{"id":null}` for a run without `--finish`. It is `null` for a record that an earlier release wrote, because that release did not record the finish.

### The `phax handoff` commands

Inside a phase worktree, `phax handoff justify`, `add`, `check` and `deviations` answer with `--json` as follows:

- `justify` answers `{ justifications, covered, remaining, next }`. They are the draft's count of justifications, the paths that the call just covered, and the deviation paths that are still uncovered.
- `add` answers `{ field, draft, next }`. `field` is the section that the call appended to, and `draft` is the draft after the call, without `$schema`.
- `check` answers `{ accepted, deviations, justifications, findings, next }`. Each finding is `{ kind, field, path, message }`. Its `kind` is `file`, `field`, `dropped`, `changed`, `added`, `uncovered`, `unknown` or `twice`. Its `field` and `path` are `null` when the finding names none. `check` exits 0 when the draft is `accepted` and 1 otherwise, and it writes the answer either way.
- `deviations` answers `{ deviations, paths, next }`. Each deviation is `{ kind, path, from }`, where `from` is the old path of a rename and `null` for every other kind. `paths` is an array of the paths.

In each answer, `next` holds the steps that follow: the `justify` call for the paths that are still uncovered, the `add` call for an empty `delivered` section, or `phax handoff check`. It is `[]` when nothing follows.

A refused call exits 64, and a refusal outside a phase worktree exits 1. Both are `refused` or `error` lines, as described below.

The other commands that run or review a run are `review-handoff`, `publish-pr`, `review-compliance` and `review-code --headless`. Each answers an object that starts with `qualifiedName` and `crossProject`. The answers of `publish-pr`, `review-compliance` and `review-code --headless` also carry `next`. For `review-code --headless`, it has one step for each finding and then a step for the review session, and it is `[]` when the review has no finding. `review-handoff` suggests nothing, so its answer has no `next`.

### The `phax ls` answer

`phax ls --json` prints one versioned `run-list` document. Each run in it embeds its `review-stop` document as `stop`, which is `null` for a run that is not waiting at a stop. Each run also carries the URL of the pull request that phax opened for it as `pullRequest`, which is `null` when phax opened none. A review UI reads this document together with `review-stop.json`:

```json
{
  "$schema": "https://…/run-list/…",
  "runs": [
    {
      "qualifiedName": "example.invoice-export",
      "namespace": "example",
      "shortName": "invoice-export",
      "state": "awaiting_review",
      "branch": "phax/invoice-export",
      "currentPhase": "2/6",
      "gateProfile": "standard",
      "updatedAt": "2026-10-24 09:30",
      "lockState": "none",
      "recordsPending": null,
      "archivePath": null,
      "stop": { "$schema": "https://…/review-stop/…", "…": "…" },
      "pullRequest": "https://github.com/example/invoices/pull/12"
    }
  ]
}
```

A script that read the old bare array now reads `.runs[]`. See [upgrading](upgrading.md). A run that is being closed is listed as `running`, with `stop: null`.

## Message lines on stderr

Under `--json`, stderr carries only message lines. Each line is one compact JSON object, tagged by `kind`. Its first key is `$schema`, which names the `message-line` format and the release that shapes it, such as `https://docs.phax.run/schemas/message-line/0.53.0.json`. The five kinds share this one format, so a reader tells them apart by `kind` and not by `$schema`.

| Kind      | Fields after `$schema` and `kind`            | Written when                                                       |
| --------- | -------------------------------------------- | ------------------------------------------------------------------ |
| `note`    | `text`                                       | The command has something to tell a person: progress, a warning.   |
| `written` | `path`, `format`, `digest`                   | The command wrote a file; one line per file of a document answer.  |
| `error`   | `error`, `exit`, `fields`, `next`, `written` | A declared failure, named by its tag.                              |
| `refused` | `source`, `path`, `expected`, `text`, `exit` | The call was refused before any command ran.                       |
| `defect`  | `text`, `exit`                               | Something no command declared failed: a bug in phax.               |

Here are the first note of a resume, a held lock and an unknown option:

```
{"$schema":"https://docs.phax.run/schemas/message-line/0.53.0.json","kind":"note","text":"Run \"example.garden-sync\" (state: interrupted) — would resume from phase 3: phase-03"}
{"$schema":"https://docs.phax.run/schemas/message-line/0.53.0.json","kind":"error","error":"LockConflictError","exit":7,"fields":{"run":"garden-sync","pid":41207},"next":[],"written":[]}
{"$schema":"https://docs.phax.run/schemas/message-line/0.53.0.json","kind":"refused","source":"flags","path":["colour"],"expected":"a declared option","text":"error: unknown option '--colour'","exit":64}
```

- An `error` line names a failure by its tag. Its `fields` hold the data that the failure carries, and its `written` lists the files that the command left behind before it failed. Its `next` lists the commands that follow from the failure, and it is `[]` when phax suggests none. See [Next steps](#next-steps). Most failures carry the sentence that a person reads as `fields.message`. `LockConflictError` is an exception, because it carries only the run and the pid of the holder. The `--json-schema` entry of a command lists the fields of each of its failures.
- A `refused` line names the `source` of the field that failed, which is `args`, `flags`, `env`, `stdin` or `command`. It also names the field's `path`. When the `source` is `env`, the `path` names the environment variable that failed to decode, for example `["PHAX_HOME"]`.
- A refused call is always `refused` and never `error`, because it ran nothing.

Without `--json`, a failure is text on stderr, with the same code. When the failure has next steps, the text gives each one on a `help:` line. Those lines replace the sentence that named the command, so the text can differ from `fields.message`.

## Next steps

A next step is one thing that phax suggests you do after an answer or a failure. phax gives the steps as data under the key `next`, so an agent does not have to read a command out of a sentence.

Every `error` line has `next`. An answer has it too when its command suggests a step in at least one state, where a state is a situation that the command can report, such as a paused run or an Approved plan. Such an answer always has the key. When it is `[]`, phax suggests no command in the state that the answer reports.

Some commands suggest nothing in any state, and their answers have no `next`. `phax validate` and `phax artifact complete` are two of them. `phax --json-schema` lists all of them in `withoutNext`, each with the reason (see [Contracts](#contracts)).

A state gives the same steps whichever command reports it. For example, `phax resume` and `phax session-info` suggest the same steps for a run that a rate limit paused.

One answer can report several states at once. Its `next` then holds the steps of each state, one state after the other, and the order of the states is the same on every call. For example, `phax finding list` gives the steps for the open code-review findings before the steps for the open compliance findings. In the same way, `phax plans estimate` gives the steps for the plan before `phax cost backfill`.

A run in review whose [finish](finishes.md) left a review out reports the state `review_open/left-out` beside its other state. That state adds one step for each review that the finish left out and that has not run since, after the steps of the run in review. The step's `argv` is `["phax","review-compliance","<run>"]` or `["phax","review-code","<run>","--headless"]`, and its `approval` is `none`. A publication that the finish left out adds no step of its own, because a run with no pull request already has the step `["phax","publish-pr","<run>"]`. A review that the project settings turn off is never in this state.

Four published documents, `artifact-status`, `plan-overview`, `plan-lint` and `finding-list`, carry `next` as a required last key from 0.53.0. An older document did not say what follows it. So when `@lbdremy/phax-schemas` lifts one to the latest shape, its `next` is `{ "kind": "unknown" }` and not `[]`.

The steps are in order, and the one that phax recommends comes first. Each step has these three keys:

| Key        | Value                                                                                                                                     |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `argv`     | The command, one argument per element, starting with `phax`, or `null` when there is no command to run as is.                             |
| `why`      | What the step is for. When `argv` is `null`, it says what to do.                                                                          |
| `approval` | `operator` when a person must agree before the step is run, or `none`.                                                                    |

Run `argv` as it is, without a shell, from the directory where you made the call. Its words are not quoted, and a path in it resolves from that directory.

`argv` is often `null` because the command needs a value that phax does not know, such as the paths that fix a finding. In that case, `why` writes the command with each missing value as `<name>`, and then names the missing values.

`approval` is `operator` when you should ask the person first. It is a request to the caller and it locks nothing, so phax does not check that anyone agreed. A command's `terminal` key in the [contracts](#contracts) is a separate matter, because it says whether the command can take the terminal.

Some steps cannot run from the directory of your call, and each of them has a `null` `argv`. Inside a phase worktree, phax refuses some commands, so the `why` of such a step ends by saying to run the command from the main checkout. This applies to the steps of an answer and of a failure alike. In the same way, a step about a plan that lives in a [process repository](code-repository.md) has a `why` that gives the path of that repository and the command to run there.

This call tries to approve a spec that still has an open question, and reads the recommended step from the failure:

```bash
phax artifact approve docs/specs/2611011200-garden-sync.md --by operator --json 2> >(jq -c 'select(.kind == "error") | .next[0] | {argv, approval}')
```

```
{"argv":["phax","artifact","decide","docs/specs/2611011200-garden-sync.md"],"approval":"operator"}
```

The step is to decide the open question, and a person must agree to it first.

An answer gives its steps in the same shape. This call lints an Approved plan and reads the steps from the answer:

```bash
phax plans lint docs/plans/2610240900-widget-plan.md --json | jq -c '.next'
```

```
[{"argv":["phax","run","--plan","docs/plans/2610240900-widget-plan.md"],"why":"Run the approved plan.","approval":"none"}]
```

## Exit codes

A command's documented codes stay the same in both modes. See [Exit codes](../README.md#exit-codes) for the full table.

- A verdict code is written together with its answer. `phax plans lint` exits 1 when a finding is an error, and it still prints its document. `phax run` and `phax resume` exit 13 at a stop, with the `stopped` outcome on stdout.
- A run that pauses answers with its `paused` outcome on stdout, and it exits with the pause's code:
  - 8 for a rate or usage limit.
  - 14 for a network failure.
  - 5 for a failed handoff turn.
  - 1 for a handoff draft that still does not decode after its two corrective resumes, which is `handoff-refused`.
  - 4 for gates that are exhausted or a gate step that was refused.
  - 9 for a phase with no changes.
  - On `resume`, 1, 4, 5, 8 or 14 for a refused close.

  These codes are also the codes of declared failures of the same commands. For example, an agent invocation failure is 5. So read stdout to tell a pause from a failure, because a pause writes an answer, while a failure writes an `error` line and nothing on stdout. Both stops with exit 4 leave the phase `gates_exhausted`. The `stoppedReason` of `phax session-info --json` tells them apart, since it is `gate_refused` for a refused gate stop and `gates_exhausted` for exhaustion.
- **15** means that a confirmation is required, because the command would act. Pass `--yes` to proceed, or `--dry-run` to preview. `phax resume`, `phax reset-phase`, `phax prune` and `phax agent setup providers` exit 15 only for a call that would act. Their own refusals come first and keep their own codes. Under `--json`, exit 15 is one `error` line and nothing on stdout. The line's error is `ConfirmationRequiredError`, and its sentence is in `fields.message`.
- **2** is also the refusal of a run that an earlier phax release started. `phax resume`, `phax reset-phase` and `phax archive` each write one `error` line and nothing on stdout. The line's error is `LegacyRunRefusedError`, and its sentence in `fields.message` names the run and the release to finish it with. The refusal comes before any lock or write, and ahead of exit 15. `phax ls` and the other reading commands still answer for that run, and `phax prune` still deletes it. See [Upgrading](upgrading.md#release-by-release). `phax do` also exits 2 for a gate profile phax.json does not define, or an invalid security mode, before any run is named.
- **11** is `phax do`'s own refusal, before any run is named: a task whose planned and optional files, counted together, exceed phax.json's `do.maxFiles` bound, a planned or optional file that is protected, or an assignment bound the model or effort departs from.
- **64** means `refused`. phax refuses an unknown command, an undeclared argument or option, a source or a document that does not decode, and a terminal read as stdin. phax exits with 64 before any command runs. `phax do` exits 64 the same way for a do-task document that does not decode, `--task` given together with the shorthand's own flags, no task at all, a malformed `--files`, `--gate`, `--model` or `--effort`, a blank intent, or `--by` missing without a terminal.
- **70** means `defect`. A command died with something that it did not declare, or its output did not encode.
- The phase guard is the exception. A call made inside a phase worktree is refused with exit 1, and under `--json` it is one `refused` line.
- **130** means that `phax run` or `phax resume` was interrupted by SIGINT or SIGTERM. The run's state is saved. Under `--json`, its `note` lines name the `phax resume` command that continues the run, first with a blank line and then with the sentence. These notes are text and carry no next step, because an interrupted call writes neither an answer nor an `error` line.

## Contracts

`phax --json-schema` prints the contracts catalogue, and `phax <command> --json-schema` prints one command's entry. Nothing runs. Both are JSON Schema 2020-12. An agent or tool author learns a command's full contract here, including the environment variables that it reads, without reading phax's source or its help text.

The catalogue holds `program`, `version`, `exits`, `commands`, `withoutNext`, `messages` and `$defs`. `exits` holds the `refused` and `defect` codes, and `messages` holds the shapes of the five lines above. In `messages.error`, `next` is an array whose items are `$defs.NextStep`, which is the shape of a next step.

`withoutNext` lists the commands that suggest nothing, in the order of the catalogue. Each entry is `{ command, reason }`, where `command` is the words of the command's name and `reason` is a sentence. A command is in this list exactly when its answer has no `next`:

```
$ phax --json-schema | jq -c '.withoutNext[0]'
{"command":["validate"],"reason":"The configuration is valid."}
```

A command's entry holds its name words, `input`, `stdin`, `env`, `output`, `errors` and `terminal`. `terminal` is `true` when some call of the command takes the terminal, so look it up before you run a command that you read from a next step. It is `true` for `enter`, `enter-phase`, `shell`, `open`, `adjust-plan`, `review-code` and `artifact decide`. Some of these commands also have calls that do not take the terminal, such as `review-code --headless` or `artifact decide --verdicts`. A command's entry is equal to its entry in the catalogue:

```
$ phax plans lint --json-schema
{
  "name": ["plans", "lint"],
  "input": { "type": "object", "properties": { "plan": { "type": "string" } } },
  "stdin": null,
  "env": { "type": "object", "properties": { "PHAX_HOME": { "type": "string" } } },
  "output": { "$ref": "https://docs.phax.run/schemas/plan-lint/0.53.0.json" },
  "errors": [ { "tag": "ConfigValidationError", "exit": 2, "fields": { "type": "object" } }, … ],
  "verdicts": [1],
  "terminal": false
}

$ phax --json-schema
{
  "program": "phax",
  "version": "0.53.0",
  "exits": { "refused": 64, "defect": 70 },
  "commands": [ … ],
  "withoutNext": [ … ],
  "messages": { … },
  "$defs": { "NextStep": { … } }
}
```

`env` is the JSON Schema of every variable that the command reads, or `null` when it reads none. Those are the program's own variables, such as `PHAX_HOME`, and the command's own. `env` never lists the program's options, such as `--verbose` and `--trace`, because they are not environment input. A command that builds a provider backend also reads `CLAUDE_CONFIG_DIR`, `CODEX_HOME` and `VIBE_HOME`:

```
$ phax run --json-schema | jq '.env.properties | keys'
["CLAUDE_CONFIG_DIR", "CODEX_HOME", "PHAX_HOME", "VIBE_HOME"]
```

An output that is a published document references its schema by URL. Every other output is described in place. Those answers carry no `$schema`, so the catalogue is the only contract to validate them against.

An invalid environment variable is refused the same way as any other input. The refusal is a `refused` message line that names the variable:

```
$ PHAX_HOME=relative phax validate --json
{"$schema":"https://docs.phax.run/schemas/message-line/0.53.0.json","kind":"refused","source":"env","path":["PHAX_HOME"],"expected":"an absolute path to a directory","text":"PHAX_HOME must be an absolute path to a directory, got \"relative\"","exit":2}
```

## Documents read from a file or stdin

Three options hand a command a document. `--verdicts <file|->` on `phax artifact decide` takes JSON, `--brief <file|->` on `phax artifact new spec|plan` takes Markdown text, and `--task <file|->` on `phax do` takes a do-task document as JSON. The value is a path, or `-` for stdin. When the option is absent, stdin is not opened. `phax do --json-schema` prints the do-task document's own JSON Schema as its task input, before anything is written; see [phax do: one task, no plan](phax-do.md#the-do-task-document).

- A terminal on stdin is refused at once, without waiting for input, and the refusal names the option.
- Some documents are refused before anything runs: a file that cannot be read, a document that does not decode, and one that does not fit the artifact. A document that does not fit names another artifact's path, or an unknown question or option. Under `--json`, the `refused` line names the file or stdin, and the field.

```
$ phax artifact decide docs/specs/2611011200-garden-sync.md --verdicts - --by operator
error: --verdicts - reads stdin, which is a terminal: pipe the verdicts in or name a file
$? = 64

$ phax artifact decide docs/specs/2611011200-garden-sync.md --verdicts verdicts.json --by operator --json
{"$schema":"https://docs.phax.run/schemas/message-line/0.53.0.json","kind":"refused","source":"stdin","path":["verdicts",0,"chosen"],"expected":"an option id of q-cadence","text":"error: verdicts.json: verdicts[0].chosen is not an option of q-cadence","exit":64}
```

A successful decide answers with `next`, which says what follows now that the artifact is still a Draft. While a question is open, its steps decide again. Otherwise, they approve the artifact, and for a plan they first lint it and read it.

## Written files

A command reports each file that it wrote on this call as a written-file record, `{ path, format, digest }`.

- `path` is relative to the repository root. A file under `~/.phax` gets an absolute path.
- `format` is the document's `$schema`, or `null` when the file names none.
- `digest` is `sha256:` followed by 64 lowercase hex digits. phax computes it from the file that it reads back after the write.

Every JSON file that a run writes names its format, so the `format` of its record is that document's `$schema`. That includes `code-review-session.json` and `global-file-reconciliation.json`. A Markdown file names no format.

```
$ phax review-code garden-sync --headless --json | jq '.written[] | select(.path | endswith("code-review-session.json")) | .format'
"https://docs.phax.run/schemas/code-review-session/0.47.0.json"
$ phax review-handoff garden-sync --json | jq '.written[] | select(.path | endswith("global-file-reconciliation.json")) | .format'
"https://docs.phax.run/schemas/global-file-reconciliation/0.47.0.json"
```

On success, the records are in the answer. When the command fails part way, they are in the `written` field of the `error` line. Under `--json`, a document answer also gets one `written` line per file. `run`, `resume`, `publish-pr` and `reset-phase` report no records, because their work is commits and phax's own state. Their answers name the paths that matter instead: `finalReport`, `pullRequest` and `archivedPath`.

## Commands that never answer --json

A command that hands the terminal to a session, or that prompts a person, cannot answer `--json`. Each such command is refused with exit 64 before anything is read or started. Its `refused` line names what lifts the refusal.

| Command                                  | Instead                                         |
| ---------------------------------------- | ----------------------------------------------- |
| `phax enter`, `phax enter-phase`         | `phax session-info <run> --json`                |
| `phax shell`, `phax open`                | `phax path <run> --json`                        |
| `phax review-code` (without `--headless`) | `phax review-code --headless --json`            |
| `phax adjust-plan`                       | Run it from a terminal, without `--json`        |

A few commands refuse `--json` only in the mode that prompts, and they name the flag that avoids it:

- `phax artifact decide` without `--verdicts` and `--by`.
- `phax artifact approve` and `reopen` without `--by`.
- `phax init` without `--yes`.
- `phax records init`.

`phax resume`, `phax reset-phase`, `phax prune` and `phax agent setup providers` never wait on a person. They answer their preview only with `--dry-run`. Without `--yes` or `--dry-run`, a call that would act exits 15, and under `--json` it writes one `error` line and nothing on stdout. `phax open --json` is refused, even though the system opener that it starts returns at once.

The commands that hand over the terminal exit with the code of the process that they handed it to, whatever that code is, 64 and 70 included. That is seen only without `--json`.

## Progress on long commands

`phax run`, `phax resume` and `phax do` take a long time, and they write their lines as they go. Without `--json`, each line stays on the stream that it always used. Under `--json`, each line becomes a `note` line at the moment that it happens. So an agent follows the run on stderr, while stdout stays empty until the answer.

- The lines that `phax run` and `phax resume` print before their outcome are notes. They are `Run: <name>`, `using cached extraction`, and the `Skipping …` and `would resume …` lines. The `Run: <name>` note is not part of the answer, which carries `qualifiedName` instead.
- `phax do`'s overlap warning, naming an open run of the project that plans one of the task's files and the shared paths, is a `note` line too, written before `Run: <name>` and before the task runs.
- A resume of an `unsafe` run writes the unsafe banner as one `note` line per line of the banner. Its drift warning is a `note` line too, such as `Warning: phax.json now says security.profile "unsafe"; this run keeps "secure", …`. So is its priority override line, such as `provider priority: codex-cli → claude-code (from --provider-priority, replaces …)`. The `security:` and `provider priority:` lines of a resume are also notes.
- `--verbose` event lines, `phax·error` lines and warnings are notes. The warnings include the unsafe-mode box and `already exists; using …`.
- The what's-next lines after a run reaches review are notes. The answer holds the phase count, the pull request, the completions and the path of the final report.
- Under `--json`, the order of stdout against stderr is not a contract. Within stderr, the lines come in the order that they happened.

`phax security status --json` answers each provider's `mcp` as an object keyed by MCP mode, `{ "disabled", "local-only", "allowlist" }`. The value of each mode is `enforced`, `narrowed` or `unsupported`. The object replaces the `mcpAllowlist` key, which releases before 0.47.0 answered as `"supported"` or `"unsupported"`:

```
{"provider":"codex-cli","available":true,"filesystemJail":"strong","mcp":{"disabled":"enforced","local-only":"narrowed","allowlist":"enforced"},"defaultSecureSupported":true}
```

## Examples

Read the open questions of a spec:

```bash
phax artifact status docs/specs/2611011200-garden-sync.md --json | jq '.questions.open'
```

This prints the `open` list of the versioned `artifact-status` document, and nothing else.

Follow only the failure of a resume:

```bash
phax resume garden-sync --yes --json 2> >(jq -c 'select(.kind == "error")')
```

On a held lock, this prints the `LockConflictError` line, with the run and the pid in `fields`, and the call exits 7.

Print one command's contracts:

```bash
phax plans lint --json-schema
```

This prints the entry for `plans lint` without reading a plan.
