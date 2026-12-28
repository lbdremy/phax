---
status: Draft
date: 2026-12-22
audience: implementation planning with Claude Code
scope: functional behavior and consumption surface
---
# Next steps as data

## 1. Context

phax is good at saying what to do next. A refusal names its remedy, a paused run names its resume command and writes resume-instructions.md, a review stop names the worktree and the close command, and a run that reaches review lists `phax publish-pr`, `phax open` and `phax archive`. All of this is said in sentences.

Under `--json`, stdout carries the answer and stderr carries message lines (`note`, `written`, `error`, `refused`, `defect`), none of which has a `$schema`. A declared failure is one error line:

{"kind":"error","error":"ArtifactOpenQuestionsError","exit":12,"fields":{"message":"Approval refused: `docs/specs/2611011200-garden-sync.md` has open questions: q-cadence\nhelp: answer them with `phax artifact decide docs/specs/2611011200-garden-sync.md`"},"written":[]}

The remedy sits inside `fields.message`. Follow-ups handed over by `failWithFollowUps` are strings too (record warnings such as "run `phax records sync`"). The one structured command on a run answer is the paused outcome's `resumeCommand`, a shell string such as "phax resume garden-sync --yes". Internally, the pause and review texts come from a step builder whose steps are { title, detail, command } with `command` a shell string; some commands hold the placeholder `<phase-id>`, and some steps have no command at all. The review-stop document is the exception: its commands are already { cwd, argv, env }.

Code review findings follow the same pattern. `phax review-code <run> --headless` answers `findings` (a count and a summary), `findingsPath` and `fixHint`, a sentence that holds a shell string ("Fix them in the session: phax review-code <run>"). The code review that phax runs at the end of a run prints the same hint, and the `review_open` outcome says nothing of the findings. Neither names `phax finding fix`, the command that commits a fix with its trailers, records the finding as fixed and comments on the pull request. Separately, `phax finding fix <run> <id>… --commit <sha>` records a commit that already exists. phax finds a recorded commit again after a rebase by its `Finding-Run` and `Finding` trailers, else by its patch id. A commit made with git has no such trailers, so a rebase that changes its diff, for example by resolving a conflict, loses it, and nothing says so when the commit is recorded.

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
- `src/cli/definitions/finding.ts` — The `phax finding fix` command family: `phax finding fix <run> <id>… -- <paths>` commits a fix with its trailers, and `--commit <sha>` records an existing commit.
- `src/app/findingFix.ts` — A recorded fix is followed on the base branch by the findings' fate keys (the `Finding-Run` and `Finding` trailers), else by its patch id.
- `docs/findings.md` — How a finding is fixed and recorded, and how a recorded commit is found again after a rebase.

## 2. Problem

An agent that drives phax has to parse English to find the command it should run next. The command is a backtick span inside a `help:` sentence, a line among the paused outcome's `lines`, or a shell string it must split itself, with quoting rules it has to guess. A reworded sentence breaks the agent without notice, and an agent cannot reliably tell a runnable command from one that holds a placeholder such as `<phase-id>`. There are two further gaps. Text and data are built separately in places (the paused outcome's `resumeCommand` beside its `lines`, resume-instructions.md's hand-written bash blocks), so they can drift. And nothing that waits can carry its next command as data, which `docs/briefs/inbox.md` needs. Sometimes phax prints no command at all. In a review whose findings were fixed by hand on 2026-12-28, the right command existed but nothing phax printed named it, so the agent had to remember it. A code review with findings never names `phax finding fix`, and recording a commit without trailers never says that a rebase can lose it.

## 3. Product goal

Wherever phax tells its caller what to do next (a refusal with a remedy, a pause, a stop, the end of a run, a code review with findings, an answer that ends on a step to take), it also says it as data. It gives an ordered list of next steps, each an exact argument vector with one sentence of why, so an agent can run the next step without reading English. The text a person reads is rendered from the same steps.

> A command phax suggests exists once, as data; the sentence a person reads is rendered from it, and nothing an agent might run holds a guess.

## 4. Terminology

- **next step** — One thing phax suggests the caller do next: `argv`, the exact phax command as an array with one element per argument, or null when the step is not a command phax can write in full; and `why`, one sentence for a person.
- **next** — The ordered list of next steps that an error line or an answer carries. It is `[]` when phax suggests nothing.
- **remedy** — The way out of a refusal or failure. It is a next step when it is a phax command, and text alone when it is not (edit a file, fix the network).
- **hole** — A value a next step needs that phax does not know at the moment it speaks (a phase id it could not read, say, or the paths of a fix that is not written yet).
- **rendered text** — The `help:` line, the what's-next list, the paused outcome's `lines`, the code review's fix lines and the resume-instructions.md commands that a person reads, produced from the next steps.
- **finding step** — The next step for one code review finding: `argv` null, and a `why` that names the finding by its id and gives `phax finding fix <run> <id> -- <paths>` with the paths named as the missing value.
- **fix trailers** — The `Finding-Run` trailer of the run and the `Finding` trailer of each finding, which phax writes on a fix commit and uses to find a recorded commit again after a rebase.

## 5. Functional requirements

### 5.1 A next step is an argument vector and a why

The system shall express every next step as an `argv` that is either null or a non-empty array of strings whose first element is `phax`, with each element exactly one argument, unquoted and unescaped, plus a `why` that is one non-empty sentence.

### 5.2 A step runs where it was given

The system shall write every non-null `argv` so that it runs as is, with no shell, from the directory where the command that emitted it ran.

### 5.3 No guessed value

IF a next step needs a value phax does not know when it emits the step THEN the system SHALL emit that step with `argv` null and a `why` naming the missing value, and SHALL NOT write a placeholder into any `argv`.

### 5.4 Failures carry their remedy as data

WHEN a command fails with a declared failure whose remedy is a phax command THE system SHALL carry that command as a next step in the failure's `next`.

### 5.5 next is always present

The system shall include `next` on every error line and on every answer that this spec names, as `[]` when phax suggests nothing.

### 5.6 Follow-ups that name a command

WHEN a failure carries a follow-up warning that names a phax command (such as `phax records sync`) THE system SHALL carry that command as a next step after the cause's own steps.

### 5.7 A pause carries its ways on

WHEN `phax run`, `phax resume` or `phax do` answers a `paused` outcome THE system SHALL carry in its `next` every step the pause suggests, with the recommended resume first, in place of the removed `resumeCommand` key.

### 5.8 A stop carries its commands

WHEN a run answers a `stopped` outcome THE system SHALL carry in its `next` the stop's close, enter-phase and reset commands, each with the same argv as the run's review-stop document.

### 5.9 The end of a run carries its next steps

WHEN a run answers a `review_open` outcome THE system SHALL carry in its `next` the review steps it lists today, `phax publish-pr <run>` included when no pull request is open.

### 5.10 decide points at approve

WHEN `phax artifact decide` leaves the artifact with no open question THE system SHALL carry in its answer's `next` `phax artifact approve <path>`, with the `--by` value the decide call was given, or without `--by` when the call was given none.

### 5.11 The text says the same

The system shall render every command that its text names as a next step (in `help:` lines, the what's-next list, the paused outcome's `lines`, the code review's fix lines and resume-instructions.md) from the same steps that `next` carries, shell-quoted only where a shell needs it.

### 5.12 Several ways on are ordered

WHILE more than one next step applies THE system SHALL list them in `next` in the order a person should consider them, with the step phax recommends first.

### 5.13 The shape is in the contract

The system shall publish the next-step shape and the `next` key of the error line and of each affected answer, the `review-code --headless` answer and the `finding fix` answer among them, in `phax --json-schema` and in each affected command's `--json-schema` entry.

### 5.14 A code review with findings names how to fix each one

WHEN `phax review-code <run> --headless` answers with at least one finding THE system SHALL carry in the answer's `next` one finding step per finding of that review, in the review's order, followed by the step that opens the review session, `phax review-code <run>`.

### 5.15 A finding step names the fix command without guessing

The system shall emit each finding step with `argv` null and a `why` that names the finding by its id, says to fix it, and gives `phax finding fix <run> <id> -- <paths>` with the run and the id filled in and the paths named as the missing value, one step per finding.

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

WHEN `phax finding fix` answers THE system SHALL carry in its `next` one step with `argv` null when it warned about missing trailers, whose `why` says to record the new commit after such a rebase with `phax finding fix <run> <ids> --commit` and names the new commit's sha as the missing value, and `[]` in every other case.

### 5.22 The warning refuses nothing

The system shall record the finding as fixed, comment on the pull request as it does today, and exit 0 when `phax finding fix --commit` warns about missing trailers.

### 5.23 No warning for a commit that cannot be lost

IF the recorded commit is already on the base branch, or carries the `Finding-Run` trailer of the run and the `Finding` trailer of every named finding, THEN the system SHALL NOT warn about missing trailers.

## 6. Surface

### api: next step — normative

Summary: An agent reads each suggested command as an exact argument vector with one sentence of why, and never has to parse a sentence or split a shell string.

    { "argv": ["phax", "resume", "garden-sync", "--yes"], "why": "Retry the phase once the network is back." }

    # a step phax cannot write in full
    { "argv": null, "why": "Reset the phase with `phax reset-phase garden-sync <phase>`: the run's status did not name its phase." }

### cli: the error line under --json — indicative

Summary: A failure's error line names its remedy commands in `next`, so an agent runs the remedy instead of reading it out of `fields.message`.

before:

    {"kind":"error","error":"ArtifactOpenQuestionsError","exit":12,"fields":{"message":"Approval refused: `docs/specs/2611011200-garden-sync.md` has open questions: q-cadence\nhelp: answer them with `phax artifact decide docs/specs/2611011200-garden-sync.md`"},"written":[]}

after:

    {"kind":"error","error":"ArtifactOpenQuestionsError","exit":12,"fields":{"message":"…"},"next":[{"argv":["phax","artifact","decide","docs/specs/2611011200-garden-sync.md"],"why":"Answer the open questions, then approve again."}],"written":[]}

    {"kind":"error","error":"RunFailedError","exit":1,"fields":{"message":"Run \"phax.nonexistent-run\" not found."},"next":[],"written":[]}

### cli: phax resume --json, paused outcome — normative

Summary: A paused run's answer lists every way on as steps, the recommended resume first, instead of one shell string in `resumeCommand`.

before:

    {"kind":"paused","reason":"gates-exhausted","phase":"phase-03","resumeCommand":"phax resume garden-sync --yes","resumeInstructions":"~/.phax/runs/garden-sync/resume-instructions.md","resetAt":null,"exit":4,"lines":["…"]}

after:

    {"kind":"paused","reason":"gates-exhausted","phase":"phase-03","next":[
      {"argv":["phax","resume","garden-sync","--yes"],"why":"Let the fix loop try again: the gate, acceptance step included, is re-run first."},
      {"argv":["phax","enter-phase","garden-sync","phase-03"],"why":"Or, if the acceptance test itself is wrong, correct it in the phase worktree."},
      {"argv":["phax","resume","garden-sync","--yes","--skip-acceptance"],"why":"Then resume without the acceptance step."}
    ],"resumeInstructions":"~/.phax/runs/garden-sync/resume-instructions.md","resetAt":null,"exit":4,"lines":["…"]}

### cli: phax run --json, stopped and review_open outcomes — indicative

Summary: A run that stops for review, or reaches review, says its next commands in `next`: close, enter or reset the stop, fix the end review's findings, or publish and archive the run.

before:

    {"kind":"review_open","phaseCount":4,"pullRequest":null,"completions":null,"finalReport":"…/final-report.md"}

after:

    {"kind":"review_open","phaseCount":4,"pullRequest":null,"completions":null,"finalReport":"…/final-report.md","next":[
      {"argv":null,"why":"Fix F1, then commit and record it with `phax finding fix garden-sync F1 -- <paths>`: the paths are those of your fix."},
      {"argv":["phax","review-code","garden-sync"],"why":"Or fix the findings in the review session."},
      {"argv":["phax","publish-pr","garden-sync"],"why":"Publish a pull request for review."},
      {"argv":["phax","open","garden-sync"],"why":"Open the review worktree in your editor."},
      {"argv":["phax","archive","garden-sync"],"why":"Archive the run."}
    ]}

    {"kind":"stopped","report":{…},"next":[{"argv":["phax","resume","garden-sync","--yes"],"why":"Close the stop from the main checkout: the gate runs first."}, …]}

### cli: phax artifact decide --json — indicative

Summary: After the last question is decided, the answer names the approve command with the same approver, ready to run.

before:

    status     Draft — read the verdicts and the diff above, then `phax artifact approve docs/specs/2611011200-garden-sync.md --by operator`

after:

    { …, "next": [ { "argv": ["phax","artifact","approve","docs/specs/2611011200-garden-sync.md","--by","operator"], "why": "Read the verdicts and the diff, then approve the spec." } ] }

### cli: phax review-code --headless --json — indicative

Summary: A code review with findings names, for each finding, the `phax finding fix` command that commits and records its fix, instead of one hint sentence.

before:

    {"kind":"headless",…,"findings":{"count":2,"summary":"1 bug, 1 concern"},"findingsPath":"…/code-review.json","fixHint":"Fix them in the session: phax review-code garden-sync",…}

after:

    {"kind":"headless",…,"findings":{"count":2,"summary":"1 bug, 1 concern"},"findingsPath":"…/code-review.json","next":[
      {"argv":null,"why":"Fix F1, then commit and record it with `phax finding fix garden-sync F1 -- <paths>`: the paths are those of your fix."},
      {"argv":null,"why":"Fix F2, then commit and record it with `phax finding fix garden-sync F2 -- <paths>`: the paths are those of your fix."},
      {"argv":["phax","review-code","garden-sync"],"why":"Or fix them in the review session."}
    ],…}

### cli: phax finding fix --commit — indicative

Summary: Recording a commit without fix trailers warns that a rebase changing its diff would lose it, and the answer says how to record the new commit after such a rebase.

before:

    $ phax finding fix garden-sync F1 --commit 3f2a1c9
    (records F1 as fixed by 3f2a1c9 and comments on the pull request; nothing is said of the missing trailers)
    $? = 0

after:

    $ phax finding fix garden-sync F1 --commit 3f2a1c9 --json
    {"kind":"note","text":"warning: commit 3f2a1c9 lacks the Finding-Run and Finding trailers of F1: a rebase that changes its diff will make phax lose it"}
    { …, "next": [ { "argv": null, "why": "After a rebase that changes this commit's diff, record the new commit with `phax finding fix garden-sync F1 --commit <sha>`: the sha is the new commit's." } ] }
    $? = 0

### cli: text rendering of a next step — indicative

Summary: A person reads the same commands as before, now always written from the steps an agent reads, so the two never disagree.

before:

    help: `phax resume garden-sync --yes` runs the handoff turn again

after:

    help: phax resume garden-sync --yes
          Run the handoff turn again.

    help: phax artifact decide 'docs/specs/my spec.md'
          Answer the open questions, then approve again.

### cli: phax --json-schema — indicative

Summary: An agent author finds the next-step shape and where `next` appears in the contracts catalogue, without reading phax's source.

before:

    "messages": { "error": { "properties": { "kind": …, "error": …, "exit": …, "fields": …, "written": … } } }

after:

    "messages": { "error": { "properties": { "kind": …, "error": …, "exit": …, "fields": …, "next": { "type": "array", "items": { "$ref": "#/$defs/NextStep" } }, "written": … } } }

## 7. Non-goals

- A command that gathers everything waiting across runs and artifacts (`docs/briefs/inbox.md`).
- Running a next step for the caller: phax suggests, the caller runs.
- Shell remedies that are not phax commands, such as the `git checkout`/`rm` lines that put protected paths back or the `caffeinate`/`systemd-inhibit` wait wrapper. They stay text in resume-instructions.md. The wrapper's inner `phax resume` is rendered from the step.
- Changing the review-stop document: its `commands` already are argument vectors, and the stopped outcome reuses them.
- Changing exit codes, failure tags or the content of `fields`. A remedy sentence stays in `fields.message` as text.
- Remedies that are not a command (edit phax.json, wait for the network). They stay in `why` or in the message, never as an `argv`.
- Keeping `resumeCommand` beside `next` for older readers. It is removed, with a note in the upgrading page.
- Keeping `fixHint` beside `next` on the `review-code --headless` answer. It is removed, with a note in the upgrading page.
- Writing a regression test before a fix, and running a fix as a phax run: `docs/briefs/finding-fix-runs.md` covers both.
- Next steps for the findings of a compliance review.

## 8. Acceptance criteria

### A refusal carries its remedy as a step

Given a spec with the open question `q-cadence`, when `phax artifact approve <spec> --by operator --json` runs, then it exits 12, stdout is empty, and the `error` line's `next` is exactly one step whose `argv` is ["phax","artifact","decide","<spec>"] and whose `why` is a non-empty sentence. (refs §5.4, §5.1)

### A failure without a command remedy says so

Given no run named `nonexistent-run`, when `phax resume nonexistent-run --yes --json` runs, then the `error` line carries `"next": []`. (refs §5.5)

### A follow-up's command is a step

Given a headless authoring session that fails while the dedicated records clone is not configured, when `phax artifact new spec <slug> --headless --brief <file> --json` fails, then the error line's `next` holds a step whose `argv` is ["phax","records","sync"], after any steps of the cause. (refs §5.6)

### A network pause carries its resume

Given a run whose phase lost the network, when `phax resume <run> --yes --json` answers, then the `paused` outcome has no `resumeCommand` key, and its `next[0].argv` is ["phax","resume","<run>","--yes"]. (refs §5.7, §5.12)

### Several ways on are ordered

Given a run paused because the acceptance step failed after all fix attempts, when `phax resume <run> --yes --json` answers, then `next[0].argv` is ["phax","resume","<run>","--yes"], and a later step's `argv` is ["phax","resume","<run>","--yes","--skip-acceptance"]. (refs §5.7, §5.12)

### No placeholder reaches an argv

Given a gates-exhausted pause whose phase id could not be read, when `phax resume <run> --yes --json` answers, then no `argv` in `next` holds an element of the form `<…>`, and the step that needs the phase has `argv` null and a `why` naming the phase as the missing value. (refs §5.3, §5.1)

### A stop carries the review-stop commands

Given a plan with a declared interactive phase, when `phax run <plan> --json` reaches the stop and exits 13, then the `stopped` outcome's `next` holds steps whose `argv` equal the `argv` of `commands.close`, `commands.enterPhase` and `commands.reset` in the run's review-stop.json. (refs §5.8)

### The end of a run points at publish-pr

Given a run that reaches review with no pull request open, when `phax run <plan> --json` answers `review_open`, then its `next` holds a step whose `argv` is ["phax","publish-pr","<run>"]. (refs §5.9)

### decide points at approve with the same approver

Given a spec whose last open question the verdicts file answers, when `phax artifact decide <spec> --verdicts <file> --by machine:orchestrator --json` runs, then its answer's `next` holds a step whose `argv` is ["phax","artifact","approve","<spec>","--by","machine:orchestrator"]. (refs §5.10)

### An argv runs as is

Given a spec whose path holds a space and that has an open question, when `phax artifact approve '<spec>' --by operator --json` refuses, and the first step's `argv` is then run without a shell from the same directory, then the `argv` element holds the path unquoted, and running the step starts `phax artifact decide` on that spec. (refs §5.2, §5.1)

### The text is rendered from the steps

Given each situation of the criteria above, when the same command runs without `--json`, then its text names each step's `argv` shell-quoted (quoted only where a shell needs it) together with its `why`, and the text names no phax command as a next step that `next` does not carry. (refs §5.11)

### resume-instructions.md says the same

Given a run paused because its gates were exhausted, when resume-instructions.md is written, then every `phax` command in its bash blocks is the shell-quoted rendering of a step in the paused outcome's `next`, in the same order. (refs §5.11, §5.7)

### The contract publishes next

Given a phax build with this change, when `phax --json-schema`, `phax resume --json-schema`, `phax review-code --json-schema` and `phax finding fix --json-schema` run, then the catalogue's `messages.error` lists `next` as a required array of the next-step shape, the `resume` entry's output lists `next` on the `paused`, `stopped` and `review_open` outcomes, and the `review-code` and `finding fix` entries' outputs list `next`. (refs §5.13)

### A headless review with findings names a step per finding

Given a run whose headless code review reports the findings F1 and F2, in that order, and whose review session can be reopened, when `phax review-code <run> --headless --json` answers, then the answer has no `fixHint` key, `next[0]` and `next[1]` have `argv` null and a `why` that names the run and F1 and F2 respectively, gives `phax finding fix <run> <id> -- <paths>` and names the paths as the missing value, and `next[2].argv` is ["phax","review-code","<run>"]. (refs §5.14, §5.15, §5.18)

### A session that cannot be reopened says why

Given a run whose headless code review reports one finding and whose provider session cannot be reopened, when `phax review-code <run> --headless --json` answers, then the step after the finding step has `argv` null and a `why` that says why the session cannot be reopened. (refs §5.16)

### A headless review without findings suggests nothing

Given a run whose headless code review reports no finding, when `phax review-code <run> --headless --json` answers, then the answer carries `"next": []` and no `fixHint` key. (refs §5.19, §5.18)

### The end review's findings come before publish-pr

Given a run whose end code review reported the finding F1, with no pull request open, when `phax run <plan> --json` answers `review_open`, then its `next` holds F1's finding step, with `argv` null and a `why` naming F1, before the step whose `argv` is ["phax","publish-pr","<run>"]. (refs §5.17)

### Recording a commit without trailers warns

Given a commit on the run's branch, not on the base branch, made with git and without fix trailers, when `phax finding fix <run> F1 --commit <sha> --json` runs, then F1 is recorded as fixed, the call exits 0, stderr carries a warning naming the commit and F1, and the answer's `next` holds one step with `argv` null whose `why` gives `phax finding fix <run> F1 --commit` and names the new commit's sha as the missing value. (refs §5.20, §5.21, §5.22)

### A commit phax made carries its trailers

Given a fix committed by `phax finding fix <run> F1 -- <path>`, when that command answers with `--json`, then stderr carries no missing-trailer warning and the answer carries `"next": []`. (refs §5.23, §5.21)

### A commit on the base branch is not warned about

Given a commit without fix trailers that is already on the base branch, when `phax finding fix <run> F1 --commit <sha> --json` runs, then stderr carries no missing-trailer warning and the answer carries `"next": []`. (refs §5.23)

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

- A next step is `{ argv, why }`. `argv` is a string array starting with `phax`, or null. No shell string appears anywhere in the data.
- `next` is always present (`[]` when empty) on every error line, on the paused, stopped and review_open outcomes, on the decide answer, on the `review-code --headless` answer and on the `finding fix` answer. The paused outcome's `resumeCommand` and the `review-code --headless` answer's `fixHint` are removed, not kept beside `next`.
- The stopped outcome's steps reuse the review-stop document's argv; the review-stop document itself does not change.
- Text and resume-instructions.md render their phax commands from the same steps; quoting happens only at rendering.
- A code review with findings gets one finding step per finding, each with `argv` null because the paths of an unwritten fix are unknown, so each fix gets its own commit; the session step follows them. On `review_open`, these steps come before `phax publish-pr`, `phax open` and `phax archive`.
- The missing-trailer warning of `phax finding fix --commit` refuses nothing: the fate is recorded, the pull request is commented and the call exits 0. It is not written for a commit on the base branch or for a commit that carries the trailers.
- The operator asked for the code-review findings and the `finding fix --commit` situations on 2026-12-28, after a review whose findings were fixed by hand; every decision of §9b stands.

Left open:

- Every §9 question; the surface blocks marked indicative follow the decisions on q-where, q-schema, q-order and q-terminal.
- Whether the interrupt notes (exit 130, which carry the resume command in prose) also gain a step, given that an interrupted call writes no answer and no error line.
- The exact text layout of a rendered step (the `help:` line and the what's-next list).
- The exact wording of the missing-trailer warning.

Constraints:

- The steps are built where the pause, stop and refusal are decided, not parsed back out of messages: a sentence must never be the source of a step.
- Schema policy: `next` is a required key, with no optional field and no back-compat shim. Document the removal of `resumeCommand` and `fixHint` and the new key in the upgrading page.
- Exit codes, failure tags and `fields` stay as they are; `fields.message` keeps its sentence.
- Holes: phax fills every value it can know (the decide call's `--by`, the recorded phase, the run and the finding id) before it falls back to `argv: null`.
- The architecture boundaries hold: steps are pure data built in domain or app code, and only the CLI renders text.

## 11. Docs page

Page: docs/json-output.md

Reader: An agent author or script writer who drives phax and wants to act on its refusals, pauses, stops and review findings without parsing text.

Example: phax artifact approve docs/specs/2611011200-garden-sync.md --by operator --json 2> >(jq -c 'select(.kind == "error") | .next[0].argv')
["phax","artifact","decide","docs/specs/2611011200-garden-sync.md"]

## 12. Decision log

- 2026-12-22 q-where decided common-key — operator (Rémy Loubradou)
- 2026-12-22 q-hole decided text-only — operator (Rémy Loubradou)
- 2026-12-22 q-schema decided all-lines — operator (Rémy Loubradou)
- 2026-12-22 q-order decided first-recommended — operator (Rémy Loubradou)
- 2026-12-22 q-terminal decided contract — operator (Rémy Loubradou)
- 2026-12-22 q-scope decided every-command — operator (Rémy Loubradou)
