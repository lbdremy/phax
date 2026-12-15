# Machine answers: --json, message lines and --json-schema

This page is for an agent author or script writer who drives phax and needs to read its answers and act on its failures without parsing text. Every phax command takes `--json`. With it, stdout carries the command's answer as one JSON value and stderr carries only message lines, one JSON object each. Without it, a command prints the text a person reads, with the same arguments, options, codes and error sentences.

```bash
phax artifact status docs/specs/2611011200-garden-sync.md --json | jq '.questions.open'
phax resume garden-sync --yes --json 2> >(jq -c 'select(.kind == "error")')
phax plans lint --json-schema
```

## Answers on stdout

A successful command writes its answer on stdout: one JSON value, indented by two spaces, with one trailing newline. It carries the facts, not the text a person reads, with two exceptions where the text is the fact: a `paused` outcome's `lines` (the lines phax prints on stderr at that pause) and an `already-in-review` outcome's `message`.

- When the answer is a published document (`artifact-status`, `plan-overview`, `plan-lint`, `run-list`, `finding-list`), `$schema` is its first key and names the format and the release that shapes it. `@lbdremy/phax-schemas` reads these. See [Read phax files from code](../README.md#read-phax-files-from-code).
- Any other answer is an object described by the command's contract (see [Contracts](#contracts)). It has no `$schema`, every key is required, and an absent value is `null`.

`phax run` and `phax resume` answer `{ qualifiedName, crossProject, outcome }`. The outcome is tagged by `kind`: `dry-run`, `preview`, `already-in-review`, `review_open`, `stopped`, or `paused` with its reason, phase, resume command, resume-instructions path and, when known, the time the limit resets. `phax reset-phase` answers `preview` or `reset` the same way. `resume` and `reset-phase` answer `preview` only with `--dry-run`; `run`'s `--dry-run` answers `dry-run`. The `preview` outcome carries `security` (`{ mode, source }`: the mode the run resumes with and where it was recorded from, `flag` or `config`) and `providerPriority` (`{ providers, source }`, source `flag` or `model-routing`):

```
{"kind":"preview","fromState":"rate_limited","nextPhaseId":"phase-03","nextPhaseIndex":2,"skippedPhaseIds":[],"owedStep":"none","skipAcceptance":false,"security":{"mode":"secure","source":"flag"},"providerPriority":{"providers":["claude-code","codex-cli"],"source":"flag"}}
```

A `paused` outcome's `reason` includes `handoff-refused`: a phase's handoff draft still did not decode after its two corrective resumes (exit 1; see [The phase handoff](phase-handoff.md#handoff-refused-and-phax-resume)).

`phax records explain <commit> --json` answers a `handoff` field in place of the earlier `handoffPresent` boolean: `{"kind":"structured","deviations":3,"justifications":2,"gaps":0}` for a phase that carries `phase-handoff.json`, `{"kind":"interactive"}` for a declared stop's handoff, `{"kind":"legacy"}` for a Markdown-only one, `{"kind":"unreadable"}` for a `phase-handoff.json` that is not JSON or does not decode (whatever Markdown sits beside it), or `null` when the record has none.

### The `phax handoff` commands

Inside a phase worktree, `phax handoff justify`, `add`, `check` and `deviations` answer with `--json` as follows:

- `justify`: `{ justifications, covered, remaining }`: the draft's justification count, the paths just covered and the deviation paths still uncovered.
- `add`: `{ field, draft }`: the section appended to and the draft after the call, without `$schema`.
- `check`: `{ accepted, deviations, justifications, findings }`, where each finding is `{ kind, field, path, message }` (`kind` is `file`, `field`, `dropped`, `changed`, `added`, `uncovered`, `unknown` or `twice`; `field` and `path` are `null` when the finding names none). It exits 0 when `accepted` and 1 otherwise; the answer is written either way.
- `deviations`: `{ deviations, paths }`: each deviation as `{ kind, path, from }` (`from` is a rename's old path, `null` for every other kind), and the paths as an array.

A refused call (exit 64) and a refusal outside a phase worktree (exit 1) are `refused` or `error` lines as described below.

The other commands that run or review a run (`review-handoff`, `publish-pr`, `review-compliance`, `review-code --headless`) answer an object that starts with `qualifiedName` and `crossProject`.

### The `phax ls` answer

`phax ls --json` prints one versioned `run-list` document, and each run embeds its `review-stop` document as `stop` (`null` for a run not waiting at a stop) and the URL of the pull request phax opened for it as `pullRequest` (`null` when it opened none). Together with `review-stop.json`, it is what a review UI reads:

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

A script that read the old bare array now reads `.runs[]`; see [upgrading](upgrading.md). A run being closed lists `running` with `stop: null`.

## Message lines on stderr

Under `--json`, stderr carries only message lines. Each is one compact JSON object on one line, tagged by `kind`, and none has a `$schema`.

| Kind      | Fields                                      | Written when                                                       |
| --------- | ------------------------------------------- | ------------------------------------------------------------------ |
| `note`    | `text`                                      | The command has something to tell a person: progress, a warning.   |
| `written` | `path`, `format`, `digest`                  | The command wrote a file; one line per file of a document answer.  |
| `error`   | `error`, `exit`, `fields`, `written`        | A declared failure, named by its tag.                              |
| `refused` | `source`, `path`, `expected`, `text`, `exit` | The call was refused before any command ran.                       |
| `defect`  | `text`, `exit`                              | Something no command declared failed: a bug in phax.               |

For example, the first note of a resume, a held lock and an unknown option:

```
{"kind":"note","text":"Run \"example.garden-sync\" (state: interrupted) — would resume from phase 3: phase-03"}
{"kind":"error","error":"LockConflictError","exit":7,"fields":{"run":"garden-sync","pid":41207},"written":[]}
{"kind":"refused","source":"flags","path":["colour"],"expected":"no such option","text":"error: unknown option '--colour'","exit":64}
```

- `error` names a failure by its tag. `fields` holds the data the failure carries, and `written` lists the files the command left behind before failing. Most failures carry the sentence a person reads as `fields.message`; `LockConflictError` carries only the run and the holder's pid. The command's `--json-schema` entry lists each failure's fields.
- `refused` names the `source` of the field that failed (`args`, `flags`, `env`, `stdin` or `command`) and its `path`. A `source` of `env` names the environment variable that failed to decode as `path`, for example `["PHAX_HOME"]`.
- A refused call is `refused`, never `error`: it ran nothing.

Without `--json`, the same failure is the sentence phax has always written, on stderr, with the same code.

## Exit codes

A command's documented codes stay, in both modes. See [Exit codes](../README.md#exit-codes) for the full table.

- A verdict code is written with its answer. `phax plans lint` exits 1 when a finding is an error and still prints its document. `phax run` and `phax resume` exit 13 at a stop, with the `stopped` outcome on stdout.
- A run that pauses answers with its `paused` outcome on stdout and exits with the pause's code: 8 for a rate or usage limit, 14 for a network failure, 5 for a failed handoff turn, 1 for a handoff draft still undecodable after its two corrective resumes (`handoff-refused`), 4 for gates exhausted or a gate step refused, 9 for a phase with no changes, and on `resume` a refused close with 1, 4, 5, 8 or 14. These codes are also the codes of declared failures of the same commands (an agent invocation failure is 5), so read stdout to tell a pause from a failure: a pause writes an answer, a failure writes an `error` line and nothing on stdout. Both exit-4 stops leave the phase `gates_exhausted`; `phax session-info --json`'s `stoppedReason` is `gate_refused` for a refused gate stop and `gates_exhausted` for exhaustion.
- **15** is 'confirmation required': the command would act; pass `--yes` to proceed or `--dry-run` to preview. `phax resume`, `phax reset-phase`, `phax prune` and `phax agent setup providers` exit 15 only for a call that would act; their own refusals come first and keep their codes. Under `--json` it is one `error` line (`ConfirmationRequiredError`, its sentence in `fields.message`) and nothing on stdout.
- **2** is also the refusal of a run started by an earlier phax release. `phax resume`, `phax reset-phase` and `phax archive` each write one `error` line (`LegacyRunRefusedError`, its sentence naming the run and the release to finish it with in `fields.message`) and nothing on stdout, before any lock or write and ahead of exit 15. `phax ls` and the other reading commands still answer for that run, and `phax prune` still deletes it. See [Upgrading](upgrading.md#release-by-release).
- **64** is `refused`: an unknown command, an undeclared argument or option, a source or document that does not decode, or a terminal read as stdin. It exits before any command runs.
- **70** is `defect`: a command died with something it did not declare, or its output did not encode.
- The phase guard is the exception: a call made inside a phase worktree is refused with exit 1, as one `refused` line under `--json`.
- **130**: `phax run` or `phax resume` was interrupted (SIGINT or SIGTERM). The run's state is saved, and under `--json` its `note` lines (a blank one, then the sentence) name the `phax resume` command that continues it; nothing is written on stdout.

## Contracts

`phax --json-schema` prints the contracts catalogue, and `phax <command> --json-schema` prints one command's entry. Nothing runs. Both are JSON Schema 2020-12. This is where an agent or tool author learns a command's full contract, including which environment variables it reads, without reading phax's source or its help text.

The catalogue holds `program`, `version`, `exits` (the `refused` and `defect` codes), `commands` and `messages` (the shapes of the five lines above). A command's entry holds its name words, `input`, `stdin`, `env`, `output` and `errors`, and equals the entry in the catalogue:

```
$ phax plans lint --json-schema
{
  "name": ["plans", "lint"],
  "input": { "type": "object", "properties": { "plan": { "type": "string" } } },
  "stdin": null,
  "env": { "type": "object", "properties": { "PHAX_HOME": { "type": "string" } } },
  "output": { "$ref": "https://docs.phax.run/schemas/plan-lint/0.34.0.json" },
  "errors": [ { "tag": "ConfigValidationError", "exit": 2, "fields": { "type": "object" } } ]
}

$ phax --json-schema
{
  "program": "phax",
  "version": "0.34.0",
  "exits": { "refused": 64, "defect": 70 },
  "commands": [ … ],
  "messages": { … }
}
```

`env` is the JSON Schema of every variable the command reads — the program's own variables (`PHAX_HOME`) and the command's own — or `null` when it reads none. It never lists the program's options (`--verbose`, `--trace`): those are not environment input. A command that builds a provider backend also reads `CLAUDE_CONFIG_DIR`, `CODEX_HOME` and `VIBE_HOME`:

```
$ phax run --json-schema | jq '.env.properties | keys'
["CLAUDE_CONFIG_DIR", "CODEX_HOME", "PHAX_HOME", "VIBE_HOME"]
```

An output that is a published document references its schema by URL. Every other output is described in place: those answers carry no `$schema`, so the catalogue is the only contract to validate them against.

An invalid environment variable is refused the same way any other input is, as a `refused` message line naming the variable:

```
$ PHAX_HOME=relative phax validate --json
{"kind":"refused","source":"env","path":["PHAX_HOME"],"expected":"an absolute path to a directory","text":"PHAX_HOME must be an absolute path to a directory, got \"relative\"","exit":2}
```

## Documents read from a file or stdin

Two options hand a command a document: `--verdicts <file|->` on `phax artifact decide` (JSON) and `--brief <file|->` on `phax artifact new spec|plan` (Markdown text). The value is a path, or `-` for stdin. Stdin is not opened when the option is absent.

- A terminal on stdin is refused at once, naming the option, without waiting for input.
- A file that cannot be read, a document that does not decode, or one that does not fit the artifact (another artifact's path, an unknown question or option) is refused before anything runs. Under `--json` the `refused` line names the file or stdin and the field.

```
$ phax artifact decide docs/specs/2611011200-garden-sync.md --verdicts - --by operator
error: --verdicts - reads stdin, which is a terminal: pipe the verdicts in or name a file
$? = 64

$ phax artifact decide docs/specs/2611011200-garden-sync.md --verdicts verdicts.json --by operator --json
{"kind":"refused","source":"stdin","path":["verdicts",0,"chosen"],"expected":"an option id of q-cadence","text":"error: verdicts.json: verdicts[0].chosen is not an option of q-cadence","exit":64}
```

## Written files

A command reports each file it wrote on this call as a written-file record: `{ path, format, digest }`.

- `path` is from the repository root. A file under `~/.phax` is an absolute path.
- `format` is the document's `$schema`, or `null` when the file names none.
- `digest` is `sha256:` followed by 64 lowercase hex digits, taken from the file read back after the write.

Every JSON file a run writes names its format, so its record's `format` is that document's `$schema`, `code-review-session.json` and `global-file-reconciliation.json` included. A Markdown file names none.

```
$ phax review-code garden-sync --headless --json | jq '.written[] | select(.path | endswith("code-review-session.json")) | .format'
"https://docs.phax.run/schemas/code-review-session/0.47.0.json"
$ phax review-handoff garden-sync --json | jq '.written[] | select(.path | endswith("global-file-reconciliation.json")) | .format'
"https://docs.phax.run/schemas/global-file-reconciliation/0.47.0.json"
```

The records are in the answer on success, and in the `written` field of the `error` line when the command fails part way. Under `--json`, a document answer also gets one `written` line per file. `run`, `resume`, `publish-pr` and `reset-phase` report none: their work is commits and phax's own state, and their answers name the paths that matter (`finalReport`, `pullRequest`, `archivedPath`).

## Commands that never answer --json

A command that hands the terminal to a session or prompts a person cannot answer `--json`. Each is refused with exit 64 before anything is read or started, and its `refused` line names what lifts the refusal.

| Command                                  | Instead                                         |
| ---------------------------------------- | ----------------------------------------------- |
| `phax enter`, `phax enter-phase`         | `phax session-info <run> --json`                |
| `phax shell`, `phax open`                | `phax path <run> --json`                        |
| `phax review-code` (without `--headless`) | `phax review-code --headless --json`            |
| `phax adjust-plan`                       | Run it from a terminal, without `--json`        |

A few commands refuse `--json` only in the mode that prompts, and name the flag that avoids it: `phax artifact decide` without `--verdicts` and `--by`, `phax artifact approve` and `reopen` without `--by`, `phax init` without `--yes`, and `phax records init`. `phax resume`, `phax reset-phase`, `phax prune` and `phax agent setup providers` never wait on a person, and answer their preview only with `--dry-run`. Without `--yes` or `--dry-run`, a call that would act exits 15; under `--json` it writes one `error` line and nothing on stdout. `phax open --json` is refused even though the system opener it starts returns at once.

These commands exit with the code of the process they handed the terminal to, whatever it is, 64 and 70 included. That is only seen without `--json`.

## Progress on long commands

`phax run` and `phax resume` take a long time, and write their lines as they go. Without `--json`, each stays on the stream it always used. Under `--json`, each becomes a `note` line at the moment it happens, so an agent follows the run on stderr while stdout stays empty until the answer.

- The lines `phax run` and `phax resume` print before their outcome (`Run: <name>`, `using cached extraction`, the `Skipping …` and `would resume …` lines) are notes. The `Run: <name>` note is not part of the answer, which carries `qualifiedName`.
- A resume of an `unsafe` run writes the unsafe banner as one `note` line per banner line. Its drift warning (`Warning: phax.json now says security.profile "unsafe"; this run keeps "secure", …`) and its priority override line (`provider priority: codex-cli → claude-code (from --provider-priority, replaces …)`) are `note` lines too, as are the `security:` and `provider priority:` lines of a resume.
- `--verbose` event lines, `phax·error` lines and warnings (the unsafe-mode box, `already exists; using …`) are notes.
- The what's-next lines after a run reaches review are notes. The answer holds the phase count, the pull request, the completions and the final report's path.
- Under `--json`, the order of stdout against stderr is not a contract. Within stderr, the order is the order they happened.

`phax security status --json` answers each provider's `mcp` as an object keyed by MCP mode, `{ "disabled", "local-only", "allowlist" }`, each `enforced`, `narrowed` or `unsupported`. It replaces the `mcpAllowlist` key (`"supported"` or `"unsupported"`) releases before 0.47.0 answered:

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

On a held lock this prints the `LockConflictError` line, with the run and the pid in `fields`, and the call exits 7.

Print one command's contracts:

```bash
phax plans lint --json-schema
```

This prints the entry for `plans lint` without reading a plan.
