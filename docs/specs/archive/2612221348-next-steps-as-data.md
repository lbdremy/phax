---
status: Completed
date: 2026-12-22
audience: implementation planning with Claude Code
scope: functional behavior and consumption surface
approved:
  date: 2026-12-29
  baseline: 1c8d2a2
---
# Next steps as data

## 1. Context

phax is good at saying what to do next. A refusal names its remedy, a paused run names its resume command and writes resume-instructions.md, a review stop names the worktree and the close command, and a run that reaches review lists `phax publish-pr`, `phax open` and `phax archive`. All of this is said in sentences.

Under `--json`, stdout carries the answer and stderr carries message lines (`note`, `written`, `error`, `refused`, `defect`), none of which has a `$schema`. A declared failure is one error line:

{"kind":"error","error":"ArtifactOpenQuestionsError","exit":12,"fields":{"message":"Approval refused: `docs/specs/2611011200-garden-sync.md` has open questions: q-cadence\nhelp: answer them with `phax artifact decide docs/specs/2611011200-garden-sync.md`"},"written":[]}

The remedy sits inside `fields.message`. Follow-ups handed over by `failWithFollowUps` are strings too (record warnings such as "run `phax records sync`"). The one structured command on a run answer is the paused outcome's `resumeCommand`, a shell string such as "phax resume garden-sync --yes". Internally, the pause and review texts come from a step builder whose steps are { title, detail, command } with `command` a shell string; some commands hold the placeholder `<phase-id>`, and some steps have no command at all. The review-stop document is the exception: its commands are already { cwd, argv, env }.

Code review findings follow the same pattern. `phax review-code <run> --headless` answers `findings` (a count and a summary), `findingsPath` and `fixHint`, a sentence that holds a shell string ("Fix them in the session: phax review-code <run>"). The code review that phax runs at the end of a run prints the same hint, and the `review_open` outcome says nothing of the findings. Neither names `phax finding fix`, the command that commits a fix with its trailers, records the finding as fixed and comments on the pull request. Separately, `phax finding fix <run> <id>… --commit <sha>` records a commit that already exists. phax finds a recorded commit again after a rebase by its `Finding-Run` and `Finding` trailers, else by its patch id. A commit made with git has no such trailers, so a rebase that changes its diff, for example by resolving a conflict, loses it, and nothing says so when the commit is recorded.

The 65 commands that `phax --json-schema` lists on 0.52.0 are walked through in tests/fixtures/nextSteps/coverage.json, one entry per command. Each entry lists the states the command can answer in and the steps of each state, or the reason the state has none. Many commands have a state that leaves something to do, such as `plans lint` on an Approved plan, a `prune` dry run, `handoff add` inside a phase, or a records command while records are not configured. The others suggest nothing, each for a stated reason. Some suggested steps need a person's agreement and others do not, for example `publish-pr`, `reset-phase` and `resume --skip-acceptance` against a plain `resume`.

Ground read:

- `docs/json-output.md` — Answers on stdout, the five message lines on stderr, the run/resume/reset-phase outcomes; a paused outcome carries resumeCommand as a shell string; message lines carry no $schema.
- `src/domain/errors.ts` — FailureWithFollowUpsError and failWithFollowUps carry followUps as strings; many refusals end their message with a `help:` line naming a phax command (e.g. ArtifactOpenQuestionsError: "help: answer them with `phax artifact decide <path>`").
- `src/app/authorArtifact.ts` — The follow-ups handed to failWithFollowUps are record warnings; one of them names a command in prose: "(run `phax records sync`)".
- `src/domain/whatsNext.ts` — buildWhatsNext already builds steps per pause/review scenario as { title, detail?, command?: string }; commands are shell strings, some hold the placeholder `<phase-id>`, and some steps have no command ("make it on the base branch yourself").
- `src/app/resumeInstructions.ts` — resume-instructions.md renders whatsNext steps plus hand-written phax commands in bash blocks, and shell-only remedies (git checkout of protected paths, the caffeinate/systemd-inhibit wait).
- `src/cli/commands/sessionFailureOutput.ts` — Retry and resume commands are built as word lists and joined into shell strings (retryCommandLine), then embedded in `help:` sentences.
- `src/cli/definitions/runOutcome.ts` — The paused outcome is { kind, reason, phase, resumeCommand: string, resumeInstructions, resetAt, exit, lines }; stopped and review_open outcomes carry no command.
- `src/schemas/reviewStop.ts` — The review-stop document already carries its commands (continue, freshStart, enterPhase, close, reset) as { cwd, argv, env }: the precedent for commands as argument vectors.
- `src/cli/definitions/artifactDecide.ts` — After decide, the text names `phax artifact approve <path> --by operator` as the next step, in a sentence.
- `src/domain/review/codeReviewFindings.ts` — codeReviewFixHint builds the code review's fix hint, a sentence that holds the shell string `phax review-code <run>`; the run-end code review prints the same hint.
- `src/cli/definitions/review.ts` — The `review-code --headless` answer carries `findings`, `findingsPath` and `fixHint` (a nullable string); the text renders `fixHint` as a line.
- `src/cli/definitions/finding.ts` — The `phax finding fix` command family: `phax finding fix <run> <id>… -- <paths>` commits a fix with its trailers, and `--commit <sha>` records an existing commit; `--by` is required without a terminal.
- `src/app/findingFix.ts` — A recorded fix is followed on the base branch by the findings' fate keys (the `Finding-Run` and `Finding` trailers), else by its patch id.
- `docs/findings.md` — How a finding is fixed and recorded, and how a recorded commit is found again after a rebase.
- `docs/briefs/next-steps-coverage.md` — Walks through all 65 commands that `phax --json-schema` lists on 0.52.0, the steps marked `operator`, the machine and operator variants, no `--force`, one owner per state and the coverage check; it now points at the coverage file as the source.
- `tests/fixtures/nextSteps/coverage.json` — The coverage file for `cli` 0.52.0: one entry per command, with its answers (`id`, `when`, and `next` with `because`, or `sameAs`), `suggestedByRefusals` and `neverSuggested`; each step is { argv with `{value}` slots, missing, approval, why }. An approved plan suggests `plans lint`, `run --plan`, `plans overview` and `plans estimate`, and a clean Draft plan suggests `plans overview` before its approval.

## 2. Problem

An agent that drives phax has to parse English to find the command it should run next. The command is a backtick span inside a `help:` sentence, a line among the paused outcome's `lines`, or a shell string it must split itself, with quoting rules it has to guess. A reworded sentence breaks the agent without notice, and an agent cannot reliably tell a runnable command from one that holds a placeholder such as `<phase-id>`. There are two further gaps. Text and data are built separately in places (the paused outcome's `resumeCommand` beside its `lines`, resume-instructions.md's hand-written bash blocks), so they can drift. And nothing that waits can carry its next command as data, which `docs/briefs/inbox.md` needs.

Sometimes phax prints no command at all. In a review whose findings were fixed by hand on 2026-12-28, the right command existed but nothing phax printed named it, so the agent had to remember it. A code review with findings never names `phax finding fix`, and recording a commit without trailers never says that a rebase can lose it. Giving steps to a handful of answers leaves the other answers that have something to do silent, and nothing would stop the next command from being forgotten. A coverage written out once in the spec and again in the code would drift apart. And a bare argument vector does not tell an agent whether it may run a step itself. A step written `phax artifact approve <path> --by operator` and run as is approves in the operator's name, and `phax reset-phase --yes` discards a phase's work.

## 3. Product goal

Wherever phax tells its caller what to do next (a refusal with a remedy, a pause, a stop, the end of a run, a code review with findings, any answer that leaves something to do), it also says it as data. It gives an ordered list of next steps. Each step is an exact argument vector with one sentence of why and a mark that says whether a person must agree before it runs, so an agent can take the next step without reading English and knows when to ask first. The text a person reads is rendered from the same steps. One data file states, for every command and every state it answers in, the steps it suggests or the reason it suggests none, and acceptance tests hold phax to that file.

> A command phax suggests exists once, as data; the sentence a person reads is rendered from it, and nothing an agent might run holds a guess.

## 4. Terminology

- **next step** — One thing phax suggests the caller do next: `argv`, the exact phax command as an array with one element per argument, or null when the step is not a command phax can write in full or that runs from the caller's directory; `why`, one sentence for a person; and `approval`, `operator` or `none`.
- **approval** — A next step's mark. `operator` means that the caller asks the person before it runs the step. `none` means that the caller may run it. The mark instructs the caller but locks nothing: phax cannot check that the person agreed.
- **next** — The ordered list of next steps that an error line or an answer carries. It is `[]` when phax suggests nothing.
- **remedy** — The way out of a refusal or failure. It is a next step when it is a phax command, and text alone when it is not (edit a file, fix the network).
- **hole** — A value a next step needs that phax does not know at the moment it speaks: a phase id it could not read, the paths of a fix that is not written yet, who fixes it, a verdicts file or a machine grant.
- **rendered text** — The `help:` line, the what's-next list, the paused outcome's `lines`, the code review's fix lines and the resume-instructions.md commands that a person reads, produced from the next steps with their marks.
- **finding step** — The next step for one code review finding: `argv` null, `approval` none, and a `why` that names the finding by its id and gives `phax finding fix <run> <id> --by <who> -- <paths>` with who fixes it and the paths named as the missing values.
- **fix trailers** — The `Finding-Run` trailer of the run and the `Finding` trailer of each finding, which phax writes on a fix commit and uses to find a recorded commit again after a rebase.
- **the two variants** — The pair of steps phax gives whenever it suggests `phax artifact approve` or `phax artifact reopen`. The operator's variant, `--by operator`, comes first and is marked `operator`. The machine's variant, `--by machine:<grant>`, follows and is marked `none`. It has `argv` null, and its `why` names the grant as the missing value. When the call was itself given `--by machine:<grant>`, that grant fills the machine's variant, which then comes first.
- **the two ways to decide** — The pair of steps phax gives whenever it suggests `phax artifact decide`. Both are the operator's, because phax refuses a decide by a machine whatever the grant. First comes `phax artifact decide <path>`, with a runnable `argv` and marked `operator`, to answer the questions in a session. Then comes `phax artifact decide <path> --verdicts <verdicts> --by operator`, marked `operator`, with `argv` null and the verdicts as the only missing value, to record answers the operator has already given.
- **coverage file** — tests/fixtures/nextSteps/coverage.json: one entry per command of the catalogue of the release named by its `cli` key. Each entry lists the command's answers by state, with each state's steps or the `because` of having none (or a `sameAs` that points at another command's state), the refusals that suggest the command (`suggestedByRefusals`), and the reason no answer and no refusal suggests it (`neverSuggested`), or null. It is the reference for every command, and the spec does not copy it.
- **refusals file** — tests/fixtures/nextSteps/refusals.json, which the plan writes: one entry per command and declared error of the catalogue, with its steps or an explicit reason for having none. It replaces the coverage file's `suggestedByRefusals`.
- **commands that suggest nothing** — The commands of which no answer in the coverage file has a step. Their answer carries no `next`, and the contracts catalogue lists them once, each with its reason.

## 5. Functional requirements

### 5.1 A next step is an argument vector, a why and an approval

The system shall express every next step as an `argv` that is either null or a non-empty array of strings whose first element is `phax`, with each element exactly one argument, unquoted and unescaped, plus a `why` that is one non-empty sentence and an `approval` that is `operator` or `none`.

### 5.2 A step runs where it was given

The system shall write every non-null `argv` so that it runs as is, with no shell, from the directory where the command that emitted it ran; a step that cannot run there has a null `argv`, as the last requirement of this section says.

### 5.3 No guessed value

IF a next step needs a value phax does not know when it emits the step THEN the system SHALL emit that step with `argv` null and a `why` naming the missing value, and SHALL NOT write a placeholder into any `argv`.

### 5.4 Failures carry their remedy as data

WHEN a command fails with a declared failure whose remedy is a phax command THE system SHALL carry that command as a next step in the failure's `next`.

### 5.5 next is always present

The system shall include `next` on every error line, and on every answer of a command that has a state with a step in the coverage file or that this spec names, as `[]` when phax suggests nothing.

### 5.6 Follow-ups that name a command

WHEN a failure carries a follow-up warning that names a phax command (such as `phax records sync`) THE system SHALL carry that command as a next step after the cause's own steps.

### 5.7 A pause carries its ways on

WHEN `phax run`, `phax resume` or `phax do` answers a `paused` outcome THE system SHALL carry in its `next` every step the pause suggests, with the recommended resume first, in place of the removed `resumeCommand` key.

### 5.8 A stop carries its commands

WHEN a run answers a `stopped` outcome THE system SHALL carry in its `next` the stop's close, enter-phase and reset commands, each with the same argv as the run's review-stop document.

### 5.9 The end of a run carries its next steps

WHEN a run answers a `review_open` outcome THE system SHALL carry in its `next` the review steps it lists today, `phax publish-pr <run>` included when no pull request is open.

### 5.10 decide points at approve

WHEN `phax artifact decide` leaves the artifact with no open question THE system SHALL carry the two variants of `phax artifact approve` in its answer's `next`.

### 5.11 The text says the same

The system shall render every command that its text names as a next step (in `help:` lines, the what's-next list, the paused outcome's `lines`, the code review's fix lines and resume-instructions.md) from the same steps that `next` carries, in the same order, shell-quoted only where a shell needs it.

### 5.12 Several ways on are ordered

WHILE more than one next step applies THE system SHALL list them in `next` in the order a person should consider them, with the step phax recommends first.

### 5.13 The shape is in the contract

The system shall publish the next-step shape, the `next` key of the error line and the `next` key of each answer that carries one in `phax --json-schema` and in each affected command's `--json-schema` entry. Those answers include the `review-code --headless` answer, the `finding fix` answer and the answer of every command that has a state with a step in the coverage file.

### 5.14 A code review with findings names how to fix each one

WHEN `phax review-code <run> --headless` answers with at least one finding THE system SHALL carry in the answer's `next` one finding step per finding of that review, in the review's order, followed by the step that opens the review session, `phax review-code <run>`.

### 5.15 A finding step names the fix command without guessing

The system shall emit each finding step with `argv` null and a `why` that names the finding by its id, says to fix it, and gives `phax finding fix <run> <id> --by <who> -- <paths>` with the run and the id filled in, naming who fixes it (`--by`) and the paths as the missing values, one step per finding.

### 5.16 A session that cannot be reopened

IF the provider's review session cannot be reopened THEN the system SHALL emit the session step with `argv` null and a `why` that says why the session cannot be reopened.

### 5.17 The end of a run carries its review findings

WHEN a run answers a `review_open` outcome and the code review at the run's end reported findings THE system SHALL carry the same finding steps and session step in the outcome's `next`, before the review steps of `phax publish-pr`, `phax open` and `phax archive`.

### 5.18 fixHint is removed

The system shall answer `phax review-code --headless` without a `fixHint` key, and shall render the code review's fix lines from the steps in `next`.

### 5.19 A review without findings suggests nothing

WHEN `phax review-code <run> --headless` answers with no finding THE system SHALL answer `next` as `[]`.

### 5.20 Recording a commit a rebase could lose warns

WHEN `phax finding fix --commit` records a commit that is not on the base branch and that lacks the `Finding-Run` trailer of the run or the `Finding` trailer of a named finding THE system SHALL write a warning on stderr that names the commit and the findings whose trailer is missing, and says that a rebase that changes the commit's diff will make phax lose it.

### 5.21 The finding fix answer carries next

WHEN `phax finding fix` answers THE system SHALL carry in its `next`, in this order: the missing-trailer step when it warned, with `argv` null and a `why` that says to record the new commit after such a rebase with `phax finding fix <run> <ids> --commit` and names the new commit's sha as the missing value; then `phax finding list <run>` while code review findings of the run are still open, or `phax publish-pr <run>` when none is open and the run has no pull request. It is `[]` when none of these applies.

### 5.22 The warning refuses nothing

The system shall record the finding as fixed, comment on the pull request as it does today, and exit 0 when `phax finding fix --commit` warns about missing trailers.

### 5.23 No warning for a commit that cannot be lost

IF the recorded commit is already on the base branch, or carries the `Finding-Run` trailer of the run and the `Finding` trailer of every named finding, THEN the system SHALL NOT warn about missing trailers.

### 5.24 A step says when a person must agree first

The system shall mark `operator` exactly these steps: `artifact approve <path> --by operator`, `artifact decide <path>`, `artifact decide <path> --verdicts <verdicts> --by operator`, `artifact reopen <path> --by operator`, `finding dismiss`, `finding defer`, `publish-pr <run>`, a `resume <run> --yes` that closes a review stop, `resume <run> --yes --skip-acceptance`, `reset-phase <run> <phase> --yes`, `prune <runs> --yes` and `agent setup providers --yes`. It shall mark every other step `none`, including a `run --plan <path>` of an approved plan and a plain `resume`.

### 5.25 The text shows the mark

The system shall say, in the rendered text of every step marked `operator`, that a person must agree before it runs, and shall give the text and `--json` the same steps in the same order with the same marks.

### 5.26 Both the operator's and a machine's variant are offered

WHEN the system suggests `phax artifact approve` or `phax artifact reopen` THE system SHALL give the two variants, the operator's first, unless the call was itself given `--by machine:<grant>`, in which case the grant fills the machine's variant, which comes first and carries a runnable `argv` when no other value is missing.

### 5.27 No step loses work

IF a step's command takes `--force` THEN the system SHALL NOT include `--force` in that step's `argv`.

### 5.28 One state, one set of steps

The system shall suggest the same steps, in the same order and with the same marks, wherever several commands report the same state, as the coverage file's `sameAs` records, such as a run in review reported by `run`, `resume` and `session-info`.

### 5.29 Each answer carries the steps the coverage file gives its state

WHEN a command answers in a state that the coverage file lists THE system SHALL carry in its `next` the steps of that state, resolved through `sameAs`, in the file's order, with the file's `argv` with its values filled in and the file's `approval`. A step whose `missing` is not empty has `argv` null and a `why` that names the missing values. The file's `why` gives the meaning of the system's `why`, not its exact wording, and a state with a `because` has `[]`.

### 5.30 Commands that suggest nothing say so

The system shall answer each command of which no answer in the coverage file has a step without a `next` key, and shall name every such command, with its reason, in one list that `phax --json-schema` publishes.

### 5.31 The coverage file is exhaustive in both directions

The coverage file shall hold exactly one entry per command of the catalogue of its `cli` release. Every answer shall have either steps, a `because` or a `sameAs` that resolves, and never two of them. Every command shall have a `neverSuggested` reason exactly when no answer of the file and no refusal suggests it.

### 5.32 No command is forgotten

IF a command carries `next` in its published answer while none of its entry's answers has a step, or carries none while one does, or is in neither or both of the published answers with `next` and the list of commands that suggest nothing, THEN the coverage acceptance test SHALL fail and name the command.

### 5.33 The built steps equal the file's

IF the steps that phax builds for a state of the coverage file differ from the file's, resolved through `sameAs`, in order, in `argv` once the values are filled in, in missing values or in `approval`, THEN the coverage acceptance test SHALL fail and name the command and the state.

### 5.34 No dead suggestion

IF a suggested `argv` names a command or an option that the CLI does not have THEN the coverage acceptance test SHALL fail and name the step.

### 5.35 The refusals get their own file

The refusals file shall hold one entry per command and declared error of the catalogue, with its steps or an explicit reason for having none, and shall replace the coverage file's `suggestedByRefusals`. Until it exists, the `neverSuggested` check reads `suggestedByRefusals`.

### 5.36 Published answers gain next in their format

The system shall carry `next` in the published `artifact-status`, `finding-list`, `plan-lint` and `plan-overview` documents as a change of their published format, under a `$schema` that names the release that ships it.

### 5.37 Both ways to decide are the operator's

WHEN the system suggests `phax artifact decide` THE system SHALL give the two ways to decide, whoever made the call, and SHALL NOT suggest a decide by a machine.

### 5.38 A step that runs elsewhere says where

IF a step's command cannot run from the directory where the command that emitted it ran (a command that phax refuses inside the phase worktree the call was made in, or a step about the plan of a linked run, which lives in its process repository) THEN the system SHALL emit that step with `argv` null and a `why` that gives the command and where to run it: the main checkout, or the process repository's path.

## 6. Surface

### api: next step — normative

Summary: An agent reads each suggested command as an exact argument vector with one sentence of why and a mark saying whether a person must agree first, and never has to parse a sentence or split a shell string.

    { "argv": ["phax", "resume", "garden-sync", "--yes"], "why": "Retry the phase once the network is back.", "approval": "none" }

    { "argv": ["phax", "resume", "garden-sync", "--yes", "--skip-acceptance"], "why": "Then resume without the acceptance step.", "approval": "operator" }

    # a step phax cannot write in full
    { "argv": null, "why": "Reset the phase with `phax reset-phase garden-sync <phase> --yes`: the run's status did not name its phase.", "approval": "operator" }

### file: tests/fixtures/nextSteps/coverage.json — normative

Summary: A reader finds, for each command and each state it answers in, the steps phax suggests or the reason it suggests none, in one file that the acceptance tests hold phax to.

    # One reading of the file's shape; where this example and the file differ, the file is right.
    {
      "cli": "0.52.0",
      "commands": [
        { "command": ["plans", "lint"],
          "answers": [
            { "id": "clean/draft", "when": "no error, on a Draft",
              "next": [
                { "argv": ["phax", "plans", "overview", "{path}"], "missing": [], "approval": "none", "why": "Read it phase by phase, with its tests and the criteria they cover, before it is approved." },
                { "argv": ["phax", "artifact", "approve", "{path}", "--by", "operator"], "missing": [], "approval": "operator", "why": "Approve it, once the operator has read it and agrees." },
                { "argv": ["phax", "artifact", "approve", "{path}", "--by", "machine:{grant}"], "missing": ["grant"], "approval": "none", "why": "Or approve it as a machine that was granted approvals." } ],
              "because": null },
            { "id": "clean/approved", "when": "no error, on an Approved plan",
              "next": [ { "argv": ["phax", "run", "--plan", "{path}"], "missing": [], "approval": "none", "why": "Run the approved plan." } ],
              "because": null },
            … ],
          "suggestedByRefusals": ["run: the plan does not parse", "artifact approve: the plan has lint errors"], "neverSuggested": null },
        { "command": ["validate"],
          "answers": [ { "id": "done", "when": "always", "next": [], "because": "The configuration is valid." } ],
          "suggestedByRefusals": ["every command: the configuration is invalid"], "neverSuggested": null },
        { "command": ["session-info"],
          "answers": [ { "id": "stopped", "when": "the run waits for a person at a phase", "sameAs": "run#stopped" }, … ],
          … },
        … one entry per command of the catalogue
      ]
    }

### cli: the error line under --json — indicative

Summary: A failure's error line names its remedy commands in `next`, so an agent runs the remedy instead of reading it out of `fields.message`.

before:

    {"kind":"error","error":"ArtifactOpenQuestionsError","exit":12,"fields":{"message":"Approval refused: `docs/specs/2611011200-garden-sync.md` has open questions: q-cadence\nhelp: answer them with `phax artifact decide docs/specs/2611011200-garden-sync.md`"},"written":[]}

after:

    {"kind":"error","error":"ArtifactOpenQuestionsError","exit":12,"fields":{"message":"…"},"next":[
      {"argv":["phax","artifact","decide","docs/specs/2611011200-garden-sync.md"],"why":"Answer the open questions with the operator, then approve again.","approval":"operator"},
      {"argv":null,"why":"Or, once the operator has answered, record their answers with `phax artifact decide docs/specs/2611011200-garden-sync.md --verdicts <verdicts> --by operator`: the verdicts.","approval":"operator"}
    ],"written":[]}

    {"kind":"error","error":"RunFailedError","exit":1,"fields":{"message":"Run \"phax.nonexistent-run\" not found."},"next":[],"written":[]}

### cli: phax resume --json, paused outcome — normative

Summary: A paused run's answer lists every way on as steps, the recommended resume first, instead of one shell string in `resumeCommand`.

before:

    {"kind":"paused","reason":"gates-exhausted","phase":"phase-03","resumeCommand":"phax resume garden-sync --yes","resumeInstructions":"~/.phax/runs/garden-sync/resume-instructions.md","resetAt":null,"exit":4,"lines":["…"]}

after:

    {"kind":"paused","reason":"gates-exhausted","phase":"phase-03","next":[
      {"argv":["phax","resume","garden-sync","--yes"],"why":"Let the fix loop try again: the gate, acceptance step included, is re-run first.","approval":"none"},
      {"argv":["phax","enter-phase","garden-sync","phase-03"],"why":"Or, if the acceptance test itself is wrong, correct it in the phase worktree.","approval":"none"},
      {"argv":["phax","resume","garden-sync","--yes","--skip-acceptance"],"why":"Then resume without the acceptance step.","approval":"operator"}
    ],"resumeInstructions":"~/.phax/runs/garden-sync/resume-instructions.md","resetAt":null,"exit":4,"lines":["…"]}

### cli: phax run --plan <plan> --json, stopped and review_open outcomes — indicative

Summary: A run that stops for review, or reaches review, says its next commands in `next`: close, enter or reset the stop, fix the end review's findings, or publish and archive the run.

before:

    {"kind":"review_open","phaseCount":4,"pullRequest":null,"completions":null,"finalReport":"…/final-report.md"}

after:

    {"kind":"review_open","phaseCount":4,"pullRequest":null,"completions":null,"finalReport":"…/final-report.md","next":[
      {"argv":null,"why":"Fix F1, then commit and record it with `phax finding fix garden-sync F1 --by <who> -- <paths>`: who fixes it and the paths of your fix.","approval":"none"},
      {"argv":["phax","review-code","garden-sync"],"why":"Or fix the findings in the review session.","approval":"none"},
      {"argv":["phax","publish-pr","garden-sync"],"why":"Publish a pull request for review.","approval":"operator"},
      {"argv":["phax","open","garden-sync"],"why":"Open the review worktree in your editor.","approval":"none"},
      {"argv":["phax","archive","garden-sync"],"why":"Archive the run.","approval":"none"}
    ]}

    {"kind":"stopped","report":{…},"next":[{"argv":["phax","resume","garden-sync","--yes"],"why":"Close the stop from the main checkout: the gate runs first.","approval":"operator"}, …]}

### cli: phax artifact decide --json — indicative

Summary: After the last question is decided, the answer offers both approvals: the operator's, which a person must agree to, and a machine's, with its grant to fill in.

before:

    status     Draft — read the verdicts and the diff above, then `phax artifact approve docs/specs/2611011200-garden-sync.md --by operator`

after:

    $ phax artifact decide docs/specs/2611011200-garden-sync.md --verdicts v.json --by operator --json
    { …, "next": [
      { "argv": ["phax","artifact","approve","docs/specs/2611011200-garden-sync.md","--by","operator"], "why": "Read the verdicts and the diff, then approve the spec as the operator.", "approval": "operator" },
      { "argv": null, "why": "Or approve it as a machine with `phax artifact approve docs/specs/2611011200-garden-sync.md --by machine:<grant>`: the grant.", "approval": "none" }
    ] }

### cli: phax review-code --headless --json — indicative

Summary: A code review with findings names, for each finding, the `phax finding fix` command that commits and records its fix, instead of one hint sentence.

before:

    {"kind":"headless",…,"findings":{"count":2,"summary":"1 bug, 1 concern"},"findingsPath":"…/code-review.json","fixHint":"Fix them in the session: phax review-code garden-sync",…}

after:

    {"kind":"headless",…,"findings":{"count":2,"summary":"1 bug, 1 concern"},"findingsPath":"…/code-review.json","next":[
      {"argv":null,"why":"Fix F1, then commit and record it with `phax finding fix garden-sync F1 --by <who> -- <paths>`: who fixes it and the paths of your fix.","approval":"none"},
      {"argv":null,"why":"Fix F2, then commit and record it with `phax finding fix garden-sync F2 --by <who> -- <paths>`: who fixes it and the paths of your fix.","approval":"none"},
      {"argv":["phax","review-code","garden-sync"],"why":"Or fix them in the review session.","approval":"none"}
    ],…}

### cli: phax finding fix --commit — indicative

Summary: Recording a commit without fix trailers warns that a rebase changing its diff would lose it, and the answer says what follows: record the new commit after such a rebase, list the open findings, or publish the run.

before:

    $ phax finding fix garden-sync F1 --commit 3f2a1c9
    (records F1 as fixed by 3f2a1c9 and comments on the pull request; nothing is said of the missing trailers)
    $? = 0

after:

    $ phax finding fix garden-sync F1 --commit 3f2a1c9 --by operator --json
    {"kind":"note","text":"warning: commit 3f2a1c9 lacks the Finding-Run and Finding trailers of F1: a rebase that changes its diff will make phax lose it"}
    { …, "next": [
      { "argv": null, "why": "After a rebase that changes this commit's diff, record the new commit with `phax finding fix garden-sync F1 --commit <sha>`: the sha is the new commit's.", "approval": "none" },
      { "argv": ["phax","finding","list","garden-sync"], "why": "Code review findings are still open.", "approval": "none" }
    ] }
    $? = 0

### cli: text rendering of a next step — indicative

Summary: A person reads the same commands as before, now always written from the steps an agent reads, and sees which ones need their agreement first.

before:

    help: `phax resume garden-sync --yes` runs the handoff turn again

after:

    help: phax resume garden-sync --yes
          Run the handoff turn again.

    help: phax artifact decide 'docs/specs/my spec.md'
          Answer the open questions with the operator, then approve again. A person must agree first.

    help: phax publish-pr garden-sync
          Publish a pull request for review. A person must agree first.

### cli: phax --json-schema — indicative

Summary: An agent author finds the next-step shape, where `next` appears, and which commands suggest nothing and why, in the contracts catalogue, without reading phax's source.

before:

    "messages": { "error": { "properties": { "kind": …, "error": …, "exit": …, "fields": …, "written": … } } }

after:

    "messages": { "error": { "properties": { "kind": …, "error": …, "exit": …, "fields": …, "next": { "type": "array", "items": { "$ref": "#/$defs/NextStep" } }, "written": … } } },
    "$defs": { "NextStep": { "required": ["argv", "why", "approval"], "properties": { "approval": { "enum": ["operator", "none"] }, … } } },
    "withoutNext": [
      { "command": ["validate"], "reason": "the configuration is valid" },
      { "command": ["completions"], "reason": "prints a script" },
      …
    ]

## 7. Non-goals

- A command that gathers everything waiting across runs and artifacts (`docs/briefs/inbox.md`).
- Running a next step for the caller: phax suggests, the caller runs.
- Enforcing `approval`: phax cannot check that a person agreed. The mark tells an honest caller when to ask, and locks nothing.
- Reading the coverage file at run time: it is a test fixture that the code is held to, not a source the code loads.
- Copying the coverage file's entries into this spec: two copies would drift.
- Shell remedies that are not phax commands, such as the `git checkout`/`rm` lines that put protected paths back or the `caffeinate`/`systemd-inhibit` wait wrapper. They stay text in resume-instructions.md. The wrapper's inner `phax resume` is rendered from the step.
- A phax command that pushes the records: the step for records not pushed stays `argv` null.
- Changing the review-stop document: its `commands` already are argument vectors, and the stopped outcome reuses them.
- Changing exit codes, failure tags or the content of `fields`. A remedy sentence stays in `fields.message` as text.
- Remedies that are not a command (edit phax.json, wait for the network). They stay in `why` or in the message, never as an `argv`.
- Keeping `resumeCommand` beside `next` for older readers. It is removed, with a note in the upgrading page.
- Keeping `fixHint` beside `next` on the `review-code --headless` answer. It is removed, with a note in the upgrading page.
- Writing a regression test before a fix, and running a fix as a phax run: `docs/briefs/finding-fix-runs.md` covers both.
- Next steps for each finding of a compliance review: `finding list` gives them one step for all.

## 8. Acceptance criteria

### A refusal carries its remedy as the two decide steps

Given a spec with the open question `q-cadence`, when `phax artifact approve <spec> --by operator --json` runs, then it exits 12, stdout is empty, and the `error` line's `next` is exactly two steps: first `argv` ["phax","artifact","decide","<spec>"] with `approval` `operator`, then `argv` null with `approval` `operator` and a `why` that gives `phax artifact decide <spec> --verdicts <verdicts> --by operator` and names the verdicts as the only missing value. (refs §5.4, §5.1, §5.37, §5.24)

### A failure without a command remedy says so

Given no run named `nonexistent-run`, when `phax resume nonexistent-run --yes --json` runs, then the `error` line carries `"next": []`. (refs §5.5)

### A follow-up's command is a step

Given a headless authoring session that fails while the dedicated records clone is not configured, when `phax artifact new spec <slug> --headless --brief <file> --json` fails, then the error line's `next` holds a step whose `argv` is ["phax","records","sync"], after any steps of the cause. (refs §5.6)

### A network pause carries its resume

Given a run whose phase lost the network, when `phax resume <run> --yes --json` answers, then the `paused` outcome has no `resumeCommand` key, and its `next[0].argv` is ["phax","resume","<run>","--yes"]. (refs §5.7, §5.12)

### Several ways on are ordered

Given a run paused because the acceptance step failed after all fix attempts, when `phax resume <run> --yes --json` answers, then `next[0].argv` is ["phax","resume","<run>","--yes"], and a later step's `argv` is ["phax","resume","<run>","--yes","--skip-acceptance"]. (refs §5.7, §5.12)

### Only the listed steps need a person

Given a run paused because the acceptance step failed after all fix attempts, when `phax resume <run> --yes --json` answers, then the step ["phax","resume","<run>","--yes"] has `approval` `none`, the step ["phax","resume","<run>","--yes","--skip-acceptance"] has `approval` `operator`, and every step carries exactly the keys `argv`, `why` and `approval`. (refs §5.24, §5.1)

### The text shows the mark

Given the same paused run, when `phax resume <run> --yes` runs without `--json`, then its text gives the same steps in the same order as `next`, the `--skip-acceptance` step says that a person must agree first, and the plain resume step does not. (refs §5.25)

### No placeholder reaches an argv

Given a gates-exhausted pause whose phase id could not be read, when `phax resume <run> --yes --json` answers, then no `argv` in `next` holds an element of the form `<…>`, and the step that needs the phase has `argv` null and a `why` naming the phase as the missing value. (refs §5.3, §5.1)

### A stop carries the review-stop commands

Given a plan with a declared interactive phase, when `phax run --plan <plan> --json` reaches the stop and exits 13, then the `stopped` outcome's `next` holds steps whose `argv` equal the `argv` of `commands.close`, `commands.enterPhase` and `commands.reset` in the run's review-stop.json, the close step marked `operator`. (refs §5.8, §5.24)

### The end of a run points at publish-pr

Given a run that reaches review with no pull request open, when `phax run --plan <plan> --json` answers `review_open`, then its `next` holds a step whose `argv` is ["phax","publish-pr","<run>"] and whose `approval` is `operator`. (refs §5.9, §5.24)

### A step about a linked run's plan says where to run it

Given a run whose plan lives in a process repository, when the run reaches review and `phax run --plan <plan> --json` answers `review_open`, then the step that completes the plan has `argv` null, `approval` `none`, and a `why` that gives the process repository's path and `phax artifact complete <plan>`. (refs §5.38)

### decide offers the operator's approval first

Given a spec whose last open question the verdicts file answers, when `phax artifact decide <spec> --verdicts <file> --by operator --json` runs, then its answer's `next[0]` has `argv` ["phax","artifact","approve","<spec>","--by","operator"] and `approval` `operator`, and `next[1]` has `argv` null, `approval` `none` and a `why` that gives `--by machine:<grant>` and names the grant as the missing value. (refs §5.10, §5.26)

### An argv runs as is

Given a spec whose path holds a space and that has an open question, when `phax artifact approve '<spec>' --by operator --json` refuses, and the first step's `argv` is then run without a shell from the same directory, then the `argv` element holds the path unquoted, and running the step starts `phax artifact decide` on that spec. (refs §5.2, §5.1)

### The text is rendered from the steps

Given each situation of the criteria above, when the same command runs without `--json`, then its text names each step's `argv` shell-quoted (quoted only where a shell needs it) together with its `why` and its mark, and the text names no phax command as a next step that `next` does not carry. (refs §5.11)

### resume-instructions.md says the same

Given a run paused because its gates were exhausted, when resume-instructions.md is written, then every `phax` command in its bash blocks is the shell-quoted rendering of a step in the paused outcome's `next`, in the same order. (refs §5.11, §5.7)

### The contract publishes next

Given a phax build with this change, when `phax --json-schema`, `phax resume --json-schema`, `phax review-code --json-schema` and `phax finding fix --json-schema` run, then the catalogue's `messages.error` lists `next` as a required array of the next-step shape with `approval` among its required keys, the `resume` entry's output lists `next` on the `paused`, `stopped` and `review_open` outcomes, and the `review-code` and `finding fix` entries' outputs list `next`. (refs §5.13)

### A headless review with findings names a step per finding

Given a run whose headless code review reports the findings F1 and F2, in that order, and whose review session can be reopened, when `phax review-code <run> --headless --json` answers, then the answer has no `fixHint` key, `next[0]` and `next[1]` have `argv` null and a `why` that names the run and F1 and F2 respectively, gives `phax finding fix <run> <id> --by <who> -- <paths>` and names who fixes it and the paths as the missing values, and `next[2].argv` is ["phax","review-code","<run>"]. (refs §5.14, §5.15, §5.18)

### A session that cannot be reopened says why

Given a run whose headless code review reports one finding and whose provider session cannot be reopened, when `phax review-code <run> --headless --json` answers, then the step after the finding step has `argv` null and a `why` that says why the session cannot be reopened. (refs §5.16)

### A headless review without findings suggests nothing

Given a run whose headless code review reports no finding, when `phax review-code <run> --headless --json` answers, then the answer carries `"next": []` and no `fixHint` key. (refs §5.19, §5.18)

### The end review's findings come before publish-pr

Given a run whose end code review reported the finding F1, with no pull request open, when `phax run --plan <plan> --json` answers `review_open`, then its `next` holds F1's finding step, with `argv` null and a `why` naming F1, before the step whose `argv` is ["phax","publish-pr","<run>"]. (refs §5.17)

### Recording a commit without trailers warns

Given a commit on the run's branch, not on the base branch, made with git and without fix trailers, F1 being the run's only open finding and the run having an open pull request, when `phax finding fix <run> F1 --commit <sha> --by operator --json` runs, then F1 is recorded as fixed, the call exits 0, stderr carries a warning naming the commit and F1, and the answer's `next` is exactly one step with `argv` null whose `why` gives `phax finding fix <run> F1 --commit` and names the new commit's sha as the missing value. (refs §5.20, §5.21, §5.22)

### A commit phax made carries its trailers

Given a run whose only open finding is F1 and that has an open pull request, when `phax finding fix <run> F1 --by operator -- <path>` answers with `--json`, then stderr carries no missing-trailer warning and the answer carries `"next": []`. (refs §5.23, §5.21)

### Other open findings point at finding list

Given a run with the open code review findings F1 and F2, when `phax finding fix <run> F1 --by operator -- <path> --json` answers, then its `next` is exactly one step whose `argv` is ["phax","finding","list","<run>"] and whose `approval` is `none`. (refs §5.21)

### The last fix points at publish-pr

Given a run whose only open code review finding is F1 and that has no pull request, when `phax finding fix <run> F1 --by operator -- <path> --json` answers, then its `next` is exactly one step whose `argv` is ["phax","publish-pr","<run>"] and whose `approval` is `operator`. (refs §5.21, §5.24)

### A commit on the base branch is not warned about

Given a commit without fix trailers that is already on the base branch, F1 being the run's only open finding and the run having an open pull request, when `phax finding fix <run> F1 --commit <sha> --by operator --json` runs, then stderr carries no missing-trailer warning and the answer carries `"next": []`. (refs §5.23)

### plans lint on an approved plan points at the run

Given an Approved plan that lints without error, when `phax plans lint <plan> --json` answers, then its `next` is exactly one step whose `argv` is ["phax","run","--plan","<plan>"] and whose `approval` is `none`. (refs §5.29)

### An approved plan points at lint, run, overview and estimate

Given a plan that `phax artifact approve <plan> --by operator --json` has just approved, when that command answers, then its `next` holds, in this order, the steps ["phax","plans","lint","<plan>"], ["phax","run","--plan","<plan>"], ["phax","plans","overview","<plan>"] and ["phax","plans","estimate","<plan>"], each with `approval` `none`. (refs §5.29, §5.24)

### A published answer carries next in a new format

Given a Draft spec with an open question, when `phax artifact status <spec> --json` answers, then the `artifact-status` document carries `next` whose first step is ["phax","artifact","decide","<spec>"] marked `operator`, and its `$schema` names the release that ships `next`. (refs §5.36, §5.29)

### A prune preview points at the prune, without --force

Given an archived run that `phax prune` would delete, when `phax prune <run> --dry-run --json` answers, then its `next` is exactly one step whose `argv` is ["phax","prune","<run>","--yes"], with no `--force`, and whose `approval` is `operator`. (refs §5.29, §5.27)

### The same state gets the same steps

Given a run paused on a lost network, when `phax resume <run> --yes --json` answers and `phax session-info <run> --json` then runs, then the `session-info` answer's `next` equals the paused outcome's `next`, step for step, with the same marks. (refs §5.28, §5.29)

### A compliance review with findings points at finding list

Given a run whose compliance review reports a finding, when `phax review-compliance <run> --json` answers, then its `next` is exactly one step whose `argv` is ["phax","finding","list","<run>"]. (refs §5.29)

### handoff add points at handoff check

Given a phase worktree with a handoff draft, when `phax handoff add … --json` answers inside it, then its `next` is exactly one step whose `argv` is ["phax","handoff","check"] and whose `approval` is `none`. (refs §5.29)

### Setup and records answers point at what follows

Given a repository without phax.json, then one whose records branch has no local copy, then one whose records are not configured, when `phax init --yes --json` answers, then `phax records status --json` answers, then `phax records list --json` answers, then the `init` answer's `next` is the step ["phax","validate"], the `records status` answer's `next` is the step ["phax","records","sync"], and the `records list` answer's `next` is the step ["phax","records","init"]. (refs §5.29)

### A command that suggests nothing says so in the catalogue

Given a phax build with this change, when `phax validate --json` answers and `phax --json-schema` runs, then the `validate` answer has no `next` key, and the catalogue's list of commands that suggest nothing names `validate` with its reason. (refs §5.30)

### The file has one entry per command

Given the coverage file and the catalogue that `phax --json-schema` prints, when the coverage acceptance test runs, then every command of the catalogue has exactly one entry in the file, and every entry names a command of the catalogue. (refs §5.31)

### next is published exactly when the file has a step

Given the coverage file and the catalogue, when the coverage acceptance test runs, then each command carries `next` in its published answer exactly when one of its entry's answers has a step, and is otherwise in the catalogue's list of commands that suggest nothing. (refs §5.32, §5.30)

### The built steps equal the file's

Given every answer of the coverage file, when the coverage acceptance test builds phax's steps for that state, then they equal the file's, resolved through `sameAs`: the same order, the same `argv` once the values are filled in, the same missing values and the same `approval`. (refs §5.33, §5.29)

### Each answer has exactly one of steps, because or sameAs

Given the coverage file, when the coverage acceptance test runs, then every answer has either steps, a `because` or a `sameAs` that resolves to an answer of the file, and never two of them. (refs §5.31)

### neverSuggested is set exactly when nothing suggests the command

Given the coverage file, and the refusals file once it exists (else the coverage file's `suggestedByRefusals`), when the coverage acceptance test runs, then a command has a `neverSuggested` reason exactly when no answer of the coverage file and no refusal suggests it. (refs §5.31, §5.35)

### Every suggested command and option exists

Given every step of the coverage file and of the refusals file, when the coverage acceptance test runs, then each step's command and each of its options exists in the CLI, and the test names any step that does not. (refs §5.34)

### Every declared error has an entry

Given the refusals file and the catalogue, when the coverage acceptance test runs, then every command and declared error of the catalogue has exactly one entry with its steps or a reason for having none, and the coverage file no longer holds `suggestedByRefusals`. (refs §5.35)

## 9. Open questions

None.

## 9b. Arbitrated questions

### q-where — Where do the steps live on a failure: in each failure's declared `fields`, in a common `next` key on the error line (and on each answer), or in both?

- common-key — A common `next` key on the error line beside `fields`, and on each affected answer or outcome — abandons: A failure's `--json-schema` entry no longer says by itself which failures can carry steps: `next` is declared once, for every error line.
- per-failure — A `next` field inside each failure's `fields`, declared per failure — abandons: One place to read: an agent must know per failure tag whether `fields.next` exists, and failures without a remedy differ in shape from those with one.
- both — Declared per failure in `fields` and mirrored as a common `next` — abandons: One source: the same steps are written twice on every line, and the two can disagree.

Recommendation: common-key — An agent should read `next` in the same place on every line without knowing the failure's tag. Losing per-failure declaration costs little: `next` is always present and `[]` means no command.

Decision: common-key — by operator (Rémy Loubradou), 2026-12-22
Why: An agent should read `next` in the same place on every line without knowing the failure's tag. Losing per-failure declaration costs little: `next` is always present and `[]` means no command. Advocate: The strongest case for per-failure: each failure's `--json-schema` entry would state exactly which failures can carry steps and what they look like, so a contract reader knows the remedy shape of a failure before it ever happens. Principles: S1, S4. Reversibility: costly. Revised: none.

### q-hole — How is a step shaped when it needs a value only the caller knows, or that phax could not read?

- text-only — `argv` null, with the missing value named in `why` — abandons: Mechanical completion: an agent that knows the value still has to compose the command from the sentence.
- named-hole — `argv` elements are a string or a `{ "hole": "phase", "expects": "a phase id" }` object the caller fills — abandons: `argv` as a plain string array that runs as is: every reader must handle mixed elements, even though holes are rare.

Recommendation: text-only — Holes are rare once phax fills what it knows (the decide call's own `--by`, the recorded phase). `argv: null` is needed anyway for steps that are no command at all, so text-only adds no second shape.

Decision: text-only — by operator (Rémy Loubradou), 2026-12-22
Why: Holes are rare once phax fills what it knows (the decide call's own `--by`, the recorded phase). `argv: null` is needed anyway for steps that are no command at all, so text-only adds no second shape. Advocate: The strongest case for named-hole: an agent that knows the missing value could fill the hole mechanically and run the step, instead of composing a command from a sentence, which is the very parsing this spec exists to remove. Principles: S1, S5. Reversibility: costly. Revised: none.

### q-schema — Do message lines, the error line among them, gain a `$schema` like the published documents, under the format-stability promise?

- all-lines — Every message line carries one `$schema` URL for the message-line format, as its first key — abandons: Terse progress: every `note` line during a long run carries a schema URL of about sixty characters.
- error-only — Only `error` and `refused` lines carry `$schema` — abandons: One rule: some stderr lines name their format and some do not, so a reader keeps a per-kind exception.
- none — No `$schema` on lines: the catalogue's `version` is the contract — abandons: Self-describing lines: a captured stderr log cannot tell which release's shape it holds without the binary that wrote it.

Recommendation: all-lines — This change alters the error line's shape. phax's rule is that every document it publishes names its format, and a stderr log is read long after the binary that wrote it has changed. The bytes on progress notes are the acceptable loss.

Decision: all-lines — by operator (Rémy Loubradou), 2026-12-22
Why: This change alters the error line's shape. phax's rule is that every document it publishes names its format, and a stderr log is read long after the binary that wrote it has changed. The bytes on progress notes are the acceptable loss. Advocate: The strongest case for none: progress notes stream constantly during long runs, and a sixty-character URL on each is noise for every reader, while the catalogue's version already pins the contract for anyone who needs it. Principles: S1, S2. Reversibility: costly. Revised: none.

### q-order — When several ways on apply (resume, or correct the acceptance test and resume with `--skip-acceptance`), how is the recommended one marked?

- first-recommended — An ordered list; the first step is the recommended one — abandons: A machine-readable difference between an alternative ('or…') and a step that must follow another ('then…'): only `why` says which.
- flag — An unordered list with `recommended: true` on one step — abandons: The step shape stays `{ argv, why }`, and order no longer carries meaning a person already reads in the text.
- ways — A list of ways, each an ordered sequence of steps, with the first way recommended — abandons: A flat list: every reader walks two levels for what is, in most cases, one step.

Recommendation: first-recommended — Today's what's-next lists are flat and ordered. Most have one or two steps, and 'then' sequences are at most two long. Keeping the operator's two-key step matters more than encoding 'then' versus 'or', which `why` already says.

Decision: first-recommended — by operator (Rémy Loubradou), 2026-12-22
Why: Today's what's-next lists are flat and ordered. Most have one or two steps, and 'then' sequences are at most two long. Keeping the operator's two-key step matters more than encoding 'then' versus 'or', which `why` already says. Advocate: The strongest case for ways: an agent could tell an alternative from a follow-up mechanically, instead of reading `why` to learn that the third step only makes sense after the second. Principles: S1, S5. Reversibility: costly. Revised: none.

### q-terminal — Is a step whose command hands the terminal to a session (`phax enter-phase`, `phax open`, `phax shell`, interactive `phax artifact decide`) marked as such?

- flag — The step gains `terminal: true|false` — abandons: The operator's two-key step: every step grows a third key, for a fact about the command rather than the step.
- contract — Each command's `--json-schema` entry says whether it hands over the terminal; the step stays `{ argv, why }` — abandons: Reading in one place: an agent looks the command up in the catalogue before it knows whether it can run the step.
- unmarked — Not marked: the agent learns it from the refusal (exit 64) when it runs the step under `--json` — abandons: Knowing before running: the agent spends a call to learn that a step was never its to run.

Recommendation: contract — Whether a command takes the terminal is a fact about the command, so it belongs in the command's contract. The step stays the operator's `{ argv, why }`. The catalogue is read once per session, not once per step.

Decision: contract — by operator (Rémy Loubradou), 2026-12-22
Why: Whether a command takes the terminal is a fact about the command, so it belongs in the command's contract. The step stays the operator's `{ argv, why }`. The catalogue is read once per session, not once per step. Advocate: The strongest case for flag: the agent sees on the step itself whether it can run it, with no catalogue lookup, so it never attempts a step that was not its to run. Principles: S1, S4. Reversibility: cheap. Revised: none.

### q-scope — Which remedies become steps in this change: every remedy, follow-up and what's-next line today that names a phax command, or only those of the run commands and the artifact lifecycle?

- every-command — Every remedy and follow-up that names a phax command, across all commands, found by reading every `failWithFollowUps` call and `help:` line — abandons: A small plan: the inventory touches about a hundred remedy sentences across many command families.
- run-and-artifact — Only `run`, `resume`, `do`, `reset-phase` and the `artifact` commands now; the rest in a later spec — abandons: The meaning of `next: []`: outside those families, an empty list would not mean that phax suggests no command, so an agent could not trust it.

Recommendation: every-command — `next` is only worth reading if `[]` reliably means no command. The work is a mechanical inventory that the plan can split into phases by command family.

Decision: every-command — by operator (Rémy Loubradou), 2026-12-22
Why: `next` is only worth reading if `[]` reliably means no command. The work is a mechanical inventory that the plan can split into phases by command family. Advocate: The strongest case for run-and-artifact: a spec bounded to a few command families stays small and reviewable, while an inventory of about a hundred remedy sentences risks an unfinishable plan. Principles: S1, S5. Reversibility: cheap. Revised: none.

## 10. Implementation-planning note

Settled:

- A next step is `{ argv, why, approval }`. `argv` is a string array starting with `phax`, or null. `approval` is `operator` or `none`. No shell string appears anywhere in the data.
- The operator added the third key, `approval`, on 2026-12-28. The need for agreement belongs to the step, not to the command: the same command with `--by operator` and with `--by machine:<grant>`, or with and without `--skip-acceptance`, does not need the same agreement. The q-terminal decision stands for the terminal: whether a command takes the terminal stays in its contract.
- `operator` marks exactly the steps listed in the approval-mark requirement, both ways to decide and `artifact reopen <path> --by operator` included; every other step is `none`, following the inbox spec's q-whom. The mark is an instruction to the caller, not a lock.
- Every suggestion of `phax artifact approve` or `phax artifact reopen` gives the two variants, the operator's first unless the call was given `--by machine:<grant>`.
- The operator removed the machine variant of `phax artifact decide` on 2026-12-28: phax refuses `phax artifact decide <path> --verdicts <file> --by machine:<grant>` whatever the grant, so a step that suggested it could only be refused. Every suggestion of `phax artifact decide` gives the two ways to decide, both the operator's: `phax artifact decide <path>`, runnable, then `phax artifact decide <path> --verdicts <verdicts> --by operator`, with the verdicts as the only missing value. phax never reuses a decide call's `--by` to suggest a decide by a machine.
- A step whose command cannot run from the caller's directory has `argv` null, and its `why` gives the command and where to run it, as the first plan shipped (#370): a call made inside a phase worktree points at the main checkout for a command phax refuses there, and a step about the plan of a linked run gives the path of its process repository.
- On 2026-12-28 the operator made tests/fixtures/nextSteps/coverage.json the oracle of the coverage, in place of the table and the list of commands that suggest nothing that §6 held. Where an earlier revision or the spec's example and the file differ, the file is right. The spec states no total that comes from the file, so a change to the file does not change the spec.
- On 2026-12-28 the operator asked that an approved plan suggest `phax plans lint`, and that a plan suggest `phax plans overview` around its approval. Approval checks only the plan itself, while `plans lint` also checks the planned files, the commands and the protected paths. The file now gives these steps.
- `next` is always present (`[]` when empty) on every error line and on every answer of a command that has a state with a step in the coverage file or that this spec names. The commands that suggest nothing carry no `next`, and the catalogue lists them once with their reasons. The paused outcome's `resumeCommand` and the `review-code --headless` answer's `fixHint` are removed, not kept beside `next`.
- The published `artifact-status`, `finding-list`, `plan-lint` and `plan-overview` documents gain `next` as a format change under a new `$schema` release.
- No step carries `--force`.
- The stopped outcome's steps reuse the review-stop document's argv; the review-stop document itself does not change.
- Text and resume-instructions.md render their phax commands from the same steps, with their marks; quoting happens only at rendering.
- A code review with findings gets one finding step per finding, each with `argv` null because who fixes it and the paths of an unwritten fix are unknown, so each fix gets its own commit; the session step follows them. On `review_open`, these steps come before `phax publish-pr`, `phax open` and `phax archive`.
- `phax finding fix` suggests, in order, the missing-trailer step when it applies, then `phax finding list <run>` while code review findings are open, or `phax publish-pr <run>` when none is open and the run has no pull request. `finding dismiss` and `finding defer` suggest the last two in the same way.
- The missing-trailer warning of `phax finding fix --commit` refuses nothing: the fate is recorded, the pull request is commented and the call exits 0. It is not written for a commit on the base branch or for a commit that carries the trailers.
- The operator asked for the code-review findings and the `finding fix --commit` situations on 2026-12-28, after a review whose findings were fixed by hand, and on the same day for the wider coverage, the `approval` mark, the coverage file as the oracle and the `plans lint` and `plans overview` suggestions; every decision of §9b stands.

Left open:

- Every §9 question; the surface blocks marked indicative follow the decisions on q-where, q-schema, q-order and q-terminal.
- Whether the interrupt notes (exit 130, which carry the resume command in prose) also gain a step, given that an interrupted call writes no answer and no error line.
- The exact text layout of a rendered step and of its mark (the `help:` line and the what's-next list).
- The exact wording of the missing-trailer warning.
- The key that names the commands that suggest nothing in the catalogue (`withoutNext` is indicative).

Constraints:

- The work may take two plans: first the step shape, the refusals and the answers this spec names one by one; then the wider coverage that the coverage file states, and its acceptance test. The first has shipped (#370).
- The acceptance criteria that read the coverage file are written first and marked as expected failures by an acceptance phase. The criteria that drive a real command stay, because the file's criteria do not prove that a command reaches the state.
- No phase edits tests/fixtures/nextSteps/coverage.json, except to remove `suggestedByRefusals` once the refusals file holds the refusals. A phase that disagrees with the file stops and says so in its handoff, and the operator decides.
- The plan writes tests/fixtures/nextSteps/refusals.json, one entry per command and declared error of the catalogue, with its steps or an explicit reason for having none.
- The code builds the steps in one place per state. It does not read the fixture at run time.
- The file's `cli` key names the release whose catalogue it covers. When the catalogue has changed by the time the plan is written, the operator updates the file on main before the run starts.
- The steps are built where the pause, stop and refusal are decided, not parsed back out of messages: a sentence must never be the source of a step.
- One owner per state: the steps of a state (a run in review, a paused run, a stale plan) are built in one place and reused by every command that reports it, and by the inbox.
- Schema policy: `next` and `approval` are required keys, with no optional field and no back-compat shim. Document the removal of `resumeCommand` and `fixHint`, the new key and the published documents' new format in the upgrading page.
- Exit codes, failure tags and `fields` stay as they are; `fields.message` keeps its sentence.
- Holes: phax fills every value it can know (the machine grant an approve or reopen suggestion's call was given, the recorded phase, the run and the finding id) before it falls back to `argv: null`.
- The architecture boundaries hold: steps are pure data built in domain or app code, and only the CLI renders text.

## 11. Docs page

Page: docs/json-output.md

Reader: An agent author or script writer who drives phax and wants to act on its refusals, pauses, stops, review findings and other answers without parsing text, and to know which steps need a person's agreement.

Example: phax artifact approve docs/specs/2611011200-garden-sync.md --by operator --json 2> >(jq -c 'select(.kind == "error") | .next[0] | {argv, approval}')
{"argv":["phax","artifact","decide","docs/specs/2611011200-garden-sync.md"],"approval":"operator"}

## 12. Decision log

- 2026-12-22 q-where decided common-key — operator (Rémy Loubradou)
- 2026-12-22 q-hole decided text-only — operator (Rémy Loubradou)
- 2026-12-22 q-schema decided all-lines — operator (Rémy Loubradou)
- 2026-12-22 q-order decided first-recommended — operator (Rémy Loubradou)
- 2026-12-22 q-terminal decided contract — operator (Rémy Loubradou)
- 2026-12-22 q-scope decided every-command — operator (Rémy Loubradou)
