---
status: Completed
source-spec: docs/specs/2612221348-next-steps-as-data.md
completes-spec: true
approved:
  date: 2026-12-29
  baseline: 83e0d0c
---
# Next steps in every answer

The second and last plan of the spec next-steps-as-data. The first plan (#370, archived at docs/plans/archive/2612281101-next-steps-as-data-plan.md) gave phax the step shape `{ argv, why, approval }`, `next` on every error line, the refusals file, and `next` on the answers the spec names one by one: the pauses, stops and review of `run`, `resume` and `do`, `artifact decide`, `review-code --headless`, and `finding fix`, `dismiss` and `defer`. This plan gives `next` to every other answer that tests/fixtures/nextSteps/coverage.json gives a step, in every command family. It puts `next` in the four published documents `artifact-status`, `finding-list`, `plan-lint` and `plan-overview`, each at a new release of its format. `phax --json-schema` publishes the list of commands that suggest nothing, each with its reason. A test compares the whole coverage file with the code.

The coverage file is the oracle. No phase edits it, except phase-01, which makes the operator's four corrections (the `neverSuggested` of `artifact new spec`, the cost-backfill states of `plans estimate`, the command of the linked plan's completion step, and the file's `cli` release, moved to 0.53.0 as the refusals file says). A phase that disagrees with the file stops and says so in its handoff, and the operator decides. No phase edits NEXT_STEPS.md. Between two phases, an answer that has no `next` yet has no such key. It never answers `[]`, which would claim that nothing follows.

Every criterion of §8 now belongs to one of the two plans. The first plan covered ac-error-remedy, ac-error-empty, ac-followup, ac-paused-network, ac-paused-acceptance, ac-approval-marks, ac-approval-text, ac-no-placeholder, ac-stopped, ac-review-open, ac-decide-approve-operator, ac-runnable, ac-text-same, ac-instructions-same, ac-contract, ac-review-findings, ac-review-session-closed, ac-review-empty, ac-review-open-findings, the five ac-fix-commit criteria, ac-dead-step and ac-refusals-file. This plan covers ac-specs-plans, ac-approve-plan, ac-published-docs, ac-prune-dry-run, ac-one-owner, ac-review-compliance, ac-handoff-add, ac-setup, ac-none, ac-file-one-entry, ac-file-next-iff-steps, ac-file-steps-equal, ac-file-answer-exclusive and ac-file-never-suggested. It also covers ac-linked-plan-complete, which the revision of 2026-12-29 added. Its behaviour is already on main (`stepRunFrom` in src/domain/nextSteps/step.ts). tests/unit/whatsNext.test.ts checks the builder, and tests/integration/linkedRunInPhase.test.ts checks the text render. No test reaches the step through `phax run --plan --json`, so phase-02 adds that test.

Guard lifts (the plan document has no section of its own for them, so they are listed here). Following the guard-lifts skill, the operator merges these on main before `phax run`, in tests/unit/architecturalGuards.test.ts. Phase-10 freezes four current shapes, which brings these modules into the schemas closure: `src/schemas/history/artifact-status/0.34.0.ts`, `src/schemas/history/plan-overview/0.34.0.ts`, `src/schemas/history/plan-lint/0.43.0.ts` and `src/schemas/history/finding-list/0.44.0.ts`. Append the four modules to `CLOSURE_SRC_PENDING`, whose filter is already in place for the first run. If the restore of the first run has removed that list, create it again with these four, as the skill shows. Each frozen module imports only `effect`. The current schemas of the four formats gain an import of src/schemas/nextStep.ts, which is already pending or allowlisted. No format id is added, so `BRIDGE_ONLY_DECODERS` needs no lift. The restore after the merge moves the four modules into `CLOSURE_SRC_ALLOWLIST`. No phase edits a protected path. No phase needs a new disable directive, a knip baseline entry or a phax.json change. No phase writes a `.claude/` file, so the run needs no `--allow-skill-edits`. Before the run, the operator also checks that every command `phax --json-schema` lists on main has an entry in the coverage file and that every entry names a listed command. If the catalogue changed since the file's `cli` release, the operator updates the file on main, since phase-01's test refuses a mismatch.

## Gate profile

`standard`

## Required commands

- `pnpm gen:usage-spec`
- `pnpm docs:cli`
- `pnpm exec tsx`
- `git grep`

Every required command is already in `security.agentCommands` of phax.json: `pnpm gen:usage-spec`, `pnpm docs:cli`, `pnpm exec tsx` (for `scripts/schemas-check.ts`) and `git grep`. The `standard` gate profile covers the rest, so phax.json needs no change before the run.

## Technical arbitrations

- How the test finds the steps of a state. Each command definition declares its answer states on a new key of the command library's `CommandDef`, `answers`. `withSteps(states)` takes an ordered list of `[state id, builder]`, written in the coverage file's order, where the id is the file's answer id and the builder is a function exported by the state's owner module. `withoutSteps(reason)` declares that the command suggests nothing. A `sameAs` answer is declared with the very function its target command declares. The declaration also offers `steps(calls)`, which concatenates the builders of the states that apply, in the declared order. That is how a definition builds its answer's `next`, so the table the test reads is the one the command runs. The test (tests/unit/nextSteps/coverageStates.test.ts) reads `phaxProgram.commands`, takes each declared builder, calls it with the case of tests/fixtures/nextSteps/coverageCases.ts for that state, and compares the result with the file. It checks the order, the argv once the slots are filled, the missing values, the approval, and `[]` for a `because`. It checks that a `sameAs` resolves to the same function, and that a state no code builds has no declared builder. A command that reports the state through its real CLI ties the builder to the answer: each family phase adds, for every command it gives steps, an integration test that reaches one state with steps and compares the answer's `next` with the declared builder's steps on the same values. Loss accepted: the coverage test proves the builder of each state, not that the command classifies its answer into that state; only one state per command is reached through the real CLI.
- One owner per state. The states that several commands report are built once. Each state is an exported function of one module, which every command that reports the state declares and calls, and which the inbox reuses later. src/domain/whatsNext.ts owns the run states: pauses, the stop, a run in review, the dry runs and preview, an interrupted, failed, running or finished run. They are reported by run, resume, do, session-info and enter-phase. src/domain/nextSteps/artifactSteps.ts owns the artifact states: the decide and revise states, the approved spec and plan, a stale plan, a reopened artifact, a new artifact, an edited or older-shaped one. They are reported by the artifact transitions, decide, revise, new, migrate-documents, adjust-plan and artifact status. A new src/domain/nextSteps/planSteps.ts owns what a plan's reading suggests (plans status, lint, overview and estimate), built on the artifact builders. src/domain/nextSteps/findingSteps.ts owns the review and finding states: review-code, review-compliance, finding list, fix, dismiss, defer and publish-pr. src/domain/nextSteps/lifecycleSteps.ts owns unlock, archive, prune, reset-phase and handoff. src/domain/nextSteps/recordSteps.ts owns the records states, and src/domain/nextSteps/configSteps.ts owns init, schema upgrade and the agent providers. Loss accepted: a reader of a definition follows its declaration into the owner to read its steps.
- The commands that suggest nothing. The list lives on each definition, as `answers: withoutSteps(reason)`, and `phax --json-schema` publishes it once at the catalogue's root as `withoutNext`, an array of `{ command, reason }` in catalogue order. Phase-12 makes `answers` required on `CommandDef`, as `exits` and `next` are, so that the compiler names a definition that says nothing. A test of the catalogue keeps the two sets complete and disjoint. A command declares `withSteps` exactly when its published output schema carries `next`, and `withoutSteps` exactly when it is listed in `withoutNext`. Every command is in one of the two, and the coverage file gives a step to exactly the first. Loss accepted: until phase-12, an undeclared command is noticed by the coverage test's subset rule only, not by the compiler.
- The published documents. For each of `artifact-status` (0.34.0), `plan-overview` (0.34.0), `plan-lint` (0.43.0) and `finding-list` (0.44.0), the current shape is frozen as a module under src/schemas/history/<format>/<release>.ts that imports only `effect`. The current schema gains `next` as a required key, its last key, and `pnpm exec tsx scripts/schemas-check.ts --write` writes the format's next snapshot and moves its stamp to the running release, 0.53.0. In `@lbdremy/phax-schemas`, packages/schemas/src/formats/commandAnswers.ts lists each frozen shape among the format's releases. An older document lifts to a `Lifted…` type whose `next` is `Unknown`, never `[]`, since an older document did not say what follows. The package README, the behaviour corpus case files and tests/unit/schemasPackage/documents.ts follow. A search of src/, tests/, examples/, scripts/ and packages/ finds no other reader. phax never reads these documents back, and examples/ names only the commands. Loss accepted: a reader of an older document learns nothing of its next steps.
- The text of each answer. Each family phase finds the sentences of its answers that name a phax command with `git grep -n -e '`phax ' -e 'run `phax' -e 'phax [a-z-]* ' <the family's definitions, renderers and use cases>`. Each such sentence that names a next step is replaced by the steps of `next`, rendered with `stepList` or `helpLines` of src/domain/nextSteps/render.ts. A sentence that names a command for another reason, such as explaining a refusal, stays. tests/helpers/nextStepsText.ts (phase-02) reads the commands that a text renders as steps, and each family's test compares them with `next`. Loss accepted: a command named in a sentence that is not a step list is not checked by that helper.
- Where the coverage file gives the command of a step that runs elsewhere. Such a step keeps its argv as a template, with the slots it needs, and carries one more key, `runsFrom`, whose value is the slot of the directory the step runs from (`{process}` for the plan of a linked run). phax answers such a step with `argv` null, and its `why` gives the rendered command and that directory, as `stepRunFrom` already writes it. A step that runs from the caller's directory carries no `runsFrom`. The test reads a command out of the template, never out of a sentence. Loss accepted: the file's step has one key that only some steps carry.
- Several states at once. When more than one state of a command applies, its `next` is the concatenation of their steps in the file's order. This holds for a linked run's plan after the run in review, a finding list with code review and compliance findings open, and the cost-backfill states after the plan's state in plans estimate. The two cost-backfill states are exclusive (the backfill failed, or kept runs lack a ledger and it did not fail), so `phax cost backfill` is suggested once. A state the file does not list, whose remedy is no phax command (a dry run that shows a problem), answers `[]`, and the phase names it in its handoff. Loss accepted: a combination of states is checked state by state, not as a whole.
- session-info reports the run states from what the run already records: its run-status, its phase status, the review-stop document, and the findings, pull request and plan link that src/app/reviewWaits.ts reads for a resume. It changes no persisted format. When a pause cannot be told apart from what is recorded, phase-06 says so in its handoff and the operator decides. Loss accepted: a state that the run's files do not record cannot get its own steps from session-info in this plan.
- An output schema shared by commands that differ in what they suggest is split. `TransitionOutput` gains `next` for approve, stale and reopen, and abandon and complete keep it without `next`. enter-phase and adjust-plan get their own output in place of the shared `HandedOver`, which enter, shell and open keep. So a command that suggests nothing never carries the key. Loss accepted: two output schemas where there was one.
- Steps that a caller cannot run where it is, and how a step names a run. An answer's steps go through the same caller rule as an error line's (`forCaller` of src/domain/nextSteps/caller.ts, applied by the program's `nextFor`): inside a phase worktree, a step phax refuses there has `argv` null and names the main checkout. A step names a run of the current project by its short name, even when the call gave its qualified name, as resume-instructions.md does, and a run of another project by its qualified name. That is the rule of `stepRef` in src/cli/definitions/resume.ts, which phase-06 moves to src/domain/nextSteps/runRef.ts so that every command of this plan shares it, and two spellings of the same run give the same steps. The commands that already echo the call's own spelling (`finding fix`, `dismiss`, `defer` and the error lines) stay as they are. A path phax found itself (an artifact listed by migrate-documents, a stale plan) is written relative to the caller's directory, and gets a leading `./` when it would start with `-`. A step never carries a value from a provider's answer or from a repository file that phax has not decoded through its schema. Loss accepted: none beyond the first plan's.
- The records status answer's `remedy` key, a shell string, is removed in favour of `next`, under the schema policy: no back-compat shim. docs/upgrading.md names the removal. Loss accepted: a script that read `remedy` must read `next`.

## Arbitrated questions

### q-cut — This plan takes 13 phases in one run, with three acceptance pairs. Is it run as one plan, or cut in two?

- one-run — One run of 13 phases: the corrections and the shared declaration, every command family, the published documents, the list of commands that suggest nothing, and the docs. — abandons: A short run: a frozen acceptance test found wrong late, or a family that pauses, costs a restart or a resume of a long run.
- two-runs — Cut after phase-08: this plan ends with the corrections, the declaration and every family's answers, and a plan 2b takes the published documents, the list with the required declaration, and the docs. — abandons: One approval and one release state: main would carry answers with `next` while the four published documents and the catalogue still lack theirs, and a third plan needs its own approval before the spec completes.

Recommendation: one-run — The first plan ran 13 phases with three acceptance pairs in one run, and each phase here is one coherent commit that the gate judges. A pause resumes without losing the phases already done. Cutting in two leaves the spec open across a third approval, for no gain in what a phase can verify.

Decision: one-run — by operator (Rémy Loubradou), 2026-12-29
Why: The first plan ran 13 phases with three acceptance pairs in one run, and each phase here is one coherent commit that the gate judges. A pause resumes without losing the phases already done. Cutting in two leaves the spec open across a third approval, for no gain in what a phase can verify. Advocate: The strongest case for two-runs: a cut after phase-08 gives a shorter first run whose family answers are useful on their own, so a frozen acceptance test found wrong on the documents or the catalogue costs a restart of a short second plan instead of a long run. Principles: C1, P2. Reversibility: cheap. Revised: none. Phase: phase-08.

## Decision log

- 2026-12-29 q-cut decided one-run — operator (Rémy Loubradou)

---

## phase-01 — Correct the coverage file and hold it to its own rules {#phase-01-coverage-file-rules}

**Recommended model:** claude-sonnet-5-6
**Recommended effort:** medium

The coverage file obeys §5.31 for every command, names the release of the catalogue it describes, and gives the command of a step that runs from another directory as a template that a test can read. A test holds the file to its rules: one entry per command of the catalogue, exactly one of steps, a `because` or a `sameAs` per answer, a `neverSuggested` reason exactly when nothing suggests the command, and the same release as the refusals file.

### Detailed instructions

- Make exactly the operator's four corrections to tests/fixtures/nextSteps/coverage.json, and change nothing else in the file.
- Correction 1: in the entry of `artifact new spec`, set `neverSuggested` to null. Its own refusals suggest the same call again (refusals.json, `artifact new spec` → `ArtifactRefusedError`, situations `no-brief` and `doctrine-without-headless`).
- Correction 2: in the entry of `plans estimate`, append two answers after `wait`, in this order. `ledgers-missing`, `when` "kept runs still have no cost ledger, and the estimate's own backfill did not fail", whose `next` is one step: `argv` ["phax","cost","backfill"], `missing` [], `approval` "none", `why` "Add the cost ledgers that kept runs lack, so that later estimates read them. Added after the steps of the plan's state.", and `because` null. Then `backfill-failed`, `when` "the estimate's own backfill of the cost ledgers failed", whose `next` is the same argv with `why` "Backfill the cost ledgers again, once the cause is fixed. Added after the steps of the plan's state.", and `because` null. These are the two cases that name `phax cost backfill` today: src/domain/cost/estimateRender.ts (kept runs with no ledger) and src/app/estimatePlan.ts (a failed backfill). They are exclusive, so the step is suggested once. `cost backfill`'s `neverSuggested` stays null, which is now true.
- Correction 3: in `run#review_open/process-plan`, replace the step by `{ "argv": ["phax","artifact","complete","{plan}"], "missing": [], "approval": "none", "runsFrom": "{process}", "why": "Complete the plan in its own repository, once the work is merged. Added after the steps of the run in review." }`, keys in that order. `runsFrom` names the slot of the directory the step runs from. phax answers such a step with `argv` null and a `why` that gives the rendered command and that directory, which is what `stepRunFrom` of src/domain/nextSteps/step.ts already writes. Only a step that runs from another directory carries `runsFrom`.
- Correction 4: set the file's `cli` from `0.52.0` to `0.53.0`, the release tests/fixtures/nextSteps/refusals.json already names. §5.31 compares the file with the catalogue of that release, and the catalogue of main, 0.53.0, holds the same 65 commands (checked on 2026-12-29).
- Create tests/unit/nextSteps/coverageFile.test.ts. Decode the file with an Effect Schema and `onExcessProperty: "error"`: `cli`, then `commands`, each `{ command, answers, neverSuggested: string | null }`. An answer is either `{ id, when, next, because }` (`next` an array of steps, `because` a string or null) or `{ id, when, sameAs }`. A step is `{ argv: string[] | null, missing: string[], approval: "operator" | "none", runsFrom?: string, why }`, and `runsFrom` is refused beside a null `argv`. Read the catalogue with `catalogue(phaxProgram)` of src/cli/commandLibrary/contract/index.js and src/cli/definitions/program.js, as tests/unit/nextSteps/refusalsFile.test.ts does.
- In coverageFile.test.ts, test that the coverage file's `cli` equals the `cli` of tests/fixtures/nextSteps/refusals.json, and name both values when they differ.
- In coverageFile.test.ts, test ac-file-one-entry: every command of the catalogue has exactly one entry, every entry names a command of the catalogue, and the test names any command missing on either side. Test ac-file-answer-exclusive: every answer is exactly one of a non-empty `next` with `because` null, an empty `next` with a non-empty `because`, or a `sameAs` with neither key. Every `sameAs` of the form `<command words>#<id>` resolves to an answer of the file, a chain resolves with no cycle, and answer ids are unique within a command. Test that every name in a step's `missing`, and its `runsFrom`, appears as a `{name}` slot of its argv.
- In coverageFile.test.ts, test ac-file-never-suggested. A command is suggested when some step names it, where the step is any non-null argv of the coverage file (a template included) or any step of tests/fixtures/nextSteps/refusals.json, in `shared` or `commands`. The command a step names is the longest catalogue name that prefixes its words after `phax`, as the dead-step check of refusalsFile.test.ts finds it. A command's own refusals and answers count. Then a command has a non-null `neverSuggested` exactly when it is not suggested, and the test names each command that breaks the rule. If a command other than the three corrected ones breaks it, stop and say so in the handoff: do not correct the file further.
- Update the `run#review_open/process-plan` test of tests/unit/whatsNext.test.ts to the corrected step. The built step's argv is null and its approval is the file's. Its `why` contains `commandLine` of the file's argv with `{plan}` filled, and the process repository's path that fills `{process}`. Replace the comparison with `complete?.argv`, which is no longer null. The dead-step check of tests/unit/nextSteps/refusalsFile.test.ts now reads the template of that step, so `artifact complete` must be a command of the catalogue: run that test and confirm it passes unchanged.
- Rewrite the paragraphs of docs/briefs/next-steps-coverage.md that describe a step, by the write-docs skill: a step that runs from another directory keeps its argv as a template and names that directory in `runsFrom`. Do not edit NEXT_STEPS.md.

### Planned files to create

- `tests/unit/nextSteps/coverageFile.test.ts`

### Planned files to edit

- `tests/fixtures/nextSteps/coverage.json`
- `tests/unit/whatsNext.test.ts`
- `docs/briefs/next-steps-coverage.md`

### Optional files that may be edited

- `tests/unit/nextSteps/refusalsFile.test.ts`

### Boundary contracts

Producer: tests/fixtures/nextSteps/coverage.json, the oracle. Consumers: every later phase's state tests and the coverage harness of phase-02. Contract: the file names the release of the catalogue it describes, the same as the refusals file; a step is `{ argv, missing, approval, runsFrom?, why }`, where `runsFrom` names the slot of the directory a step runs from, and phax answers such a step with `argv` null and the command and directory in `why`; an answer is steps, a `because` or a `sameAs`, never two.

### Test strategy

- every command of the catalogue has exactly one entry in the coverage file, and every entry names one — small · table · catalogue(phaxProgram) command names · in-phase · ac-file-one-entry
- the coverage file and the refusals file name the same cli release — small · example · the cli field of refusals.json · in-phase
- every answer has exactly one of steps, a because or a sameAs that resolves without a cycle — small · table · the decoded coverage file and its own answer ids · in-phase · ac-file-answer-exclusive
- a command has a neverSuggested reason exactly when no coverage step and no refusal step names it — small · table · the commands named by every non-null argv of coverage.json and refusals.json · in-phase · ac-file-never-suggested
- the template of a step that runs elsewhere names a command and options the CLI has — small · table · the dead-step check of refusalsFile.test.ts over the built catalogue · in-phase · ac-dead-step
- the linked plan's completion step is built with a null argv whose why gives the filled template and the process repository — small · example · the corrected run#review_open/process-plan step with its slots filled · in-phase

### Implementation order

1. The four corrections in coverage.json.
2. coverageFile.test.ts, run against the corrected file.
3. The process-plan test of whatsNext.test.ts, then refusalsFile.test.ts run unchanged.
4. The brief's paragraphs on a step.

### Excluded scope

- Any change to coverage.json beyond the four corrections.
- Any production code: the plans estimate states are built in phase-04.
- The comparison of built steps with the file: phase-02's harness.
- NEXT_STEPS.md.

### Verification

coverageFile.test.ts passes on the corrected file. Reverting any one correction locally makes its check fail and name the command or the two releases (check once, then restore). `git diff` of coverage.json shows only the four corrections.

### Expected handoff content

The four corrections as made, with the `when` and `why` written. The rule the never-suggested check uses to find the command a step names. Any command beyond the three corrected ones that breaks a rule, stated and not acted on. Any deviation from the planned file lists, with the reason.

### Commit subject

`test(next-steps): correct the coverage file and check its own rules`

### Commit body

The coverage file now obeys its own rule on neverSuggested: artifact new spec is suggested by its own refusals, plans estimate suggests cost backfill in two new states, and the linked plan's completion step gives its command as a template with runsFrom naming where it runs. The file names the 0.53.0 catalogue, as the refusals file does. A test holds the file to one entry per catalogue command, one of steps, because or sameAs per answer, a neverSuggested reason exactly when nothing suggests the command, and the refusals file's release.

---

## phase-02 — Declare the answer states of each command and build them once {#phase-02-answer-states}

**Recommended model:** claude-opus-5-6
**Recommended effort:** medium
**Assignment reason:** This phase designs the declaration every later phase uses, across the command library, the runner's context and three owner modules, which no code shows yet: claude-opus-5-6 instead of the default model.

A command definition declares the states its answers can end in, each with the one builder of its steps, and builds its answer's `next` through that declaration. The commands that already answer `next` declare theirs. A harness test compares every declared state with the coverage file, and a run whose plan lives in a process repository is checked end to end.

### Detailed instructions

- In src/cli/commandLibrary/contract/command.ts, `CommandDef` gains an optional key `answers` (phase-12 makes it required). Export from the library's index two constructors. `withSteps(states)` takes an ordered list of `[id, builder]`, the id a coverage file answer id and the builder a function from that state's input to `ReadonlyArray<NextStep>`. It returns a declaration that exposes its ids in order, the builder of an id, and `steps(calls)`, where `calls` names the states that apply with their inputs. `steps` concatenates their steps in the declared order and passes the result through the caller rule (next instruction). `withoutSteps(reason)` takes a non-empty sentence. Type the builders so that a definition calls `steps` with each state's own input type, and so that the harness can call any builder with a case's input. Use no new `as` cast, type predicate or disable directive: the oxlint baseline is protected. Follow how tests/unit/nextSteps/refusalsFile.test.ts reads the `next` map with a loose function type if that is what fits.
- The caller rule. The runner applies the program's `nextFor` hook (src/cli/definitions/program.ts, `forCaller` of src/domain/nextSteps/caller.ts) to an error line's `next`. Offer the same hook to the declaration's `steps`: the runner gives it to the definition through its run context (src/cli/commandLibrary/commander/run.ts builds the context). An answer's steps then follow the same rule as an error's. Inside a phase worktree, a step phax refuses there has `argv` null and names the main checkout. Name the context key in the handoff.
- Make each owner expose one function per state, and make every existing composition use those functions, with no change of behaviour. src/domain/whatsNext.ts: one builder per run state of the coverage file (`paused:*`, `stopped`, `review_open/findings`, `review_open/no-pull-request`, `review_open/pull-request`, `review_open/process-plan`), with `buildWhatsNext` and `reviewOpen` composing them. src/domain/nextSteps/findingSteps.ts: the `review-code` states (`findings`, `no-finding`) and the `finding fix` states (`trailers-missing`, `findings-open`, `all-settled/no-pull-request`, `all-settled/pull-request`, `all-settled/no-longer-in-review`), with `reviewFindingSteps` and `fixFollowUps` composing them. src/domain/nextSteps/artifactSteps.ts: the three `artifact decide` states, with `decidedSteps` composing them. A `because` state's builder gives `[]`.
- Declare `answers: withSteps([...])` on run, resume and do (src/cli/definitions/run.ts, resume.ts, do.ts), on artifact decide (artifactDecide.ts), on review-code (review.ts) and on finding fix, dismiss and defer (finding.ts). List only the states the code builds today, in the file's order. The dry-run and preview states of run, resume and do come in phase-06. A `sameAs` answer (resume's `already-in-review/*`, dismiss's and defer's, every run state of resume and do) is declared with the same function as its target. Build each of these answers' `next` through the declaration's `steps`, so the answers are unchanged (runOutcome.ts's `reviewOutcome`, `alreadyInReviewOutcome` and `pausedWithInstructions`, the review-code headless answer, the finding fix answer). The interactive review-code answer has no `next` today. Read whether the coverage file's `review-code` states apply to it, and say in the handoff what it answers.
- Create the harness. tests/fixtures/nextSteps/coverageCases.ts holds one case per declared state that has its own steps or its own `because`: `{ command, state, input, values }`, `values` filling the file's `{slot}`s. Create tests/unit/nextSteps/coverageStates.test.ts. For each command of `phaxProgram.commands` that declares `withSteps`, it checks four things. (1) Its ids are answer ids of its coverage entry, in the file's order (phase-12 makes this exact). (2) A `sameAs` id's builder is the same function as the target command's builder for the target id, chains resolved. (3) For each own state, the case's built steps equal the file's: the same count and order, the same `approval`, and the argv with the slots filled when `missing` is empty and there is no `runsFrom`. When `missing` is not empty, `argv` is null and the `why` holds the template rendered with `commandLine` rules and each missing value written `<name>`, and names each missing value. When there is a `runsFrom`, `argv` is null and the `why` holds `commandLine` of the filled argv and the directory's value. A `because` state builds `[]`. (4) Every own declared state has exactly one case, and no case names an undeclared state. Compare meaning, not wording, for a `why` (§5.29): do not compare the file's `why` text. Hold the file's step shape to the one coverageFile.test.ts decodes.
- Create tests/helpers/nextStepsText.ts with a reader of the commands a text renders as steps, from the shapes of `stepList` and `helpLines` in src/domain/nextSteps/render.ts. A step's command is the indented line after a `  • ` line, or the rest of a `help: ` line that is followed by an indented why. Add `expectTextNamesSteps(text, next)`, which asserts that the commands read from the text are exactly `commandLine` of each non-null argv of `next`, in order. Later phases use it for ac-text-same.
- Add a test to tests/integration/linkedRunInPhase.test.ts for ac-linked-plan-complete. A run whose plan lives in a process repository reaches review through `phax run --plan <plan> --json`, spawned with tests/helpers/boundedSpawn.ts in its own temporary repositories and phax home, with the fake provider of tests/helpers/fakeProviderCli.ts and the end reviews off. The `review_open` answer's last step has `argv` null and `approval` none, and its `why` gives the process repository's path and `phax artifact complete <plan>`. The text form of the same call names the same steps (`expectTextNamesSteps`). Build the linked run the way the file's existing tests do, and read them first. If no command reaches review for a linked run in a test repository, say so in the handoff and test the closest state through `phax run --json`.
- Before finishing, search for the users of every export this phase adds, moves or stops using (`git grep -n '<name>' src tests`). Leave no export unused: knip reports it, and an agent cannot run knip here.

### Planned files to create

- `tests/fixtures/nextSteps/coverageCases.ts`
- `tests/unit/nextSteps/coverageStates.test.ts`
- `tests/helpers/nextStepsText.ts`

### Planned files to edit

- `src/cli/commandLibrary/contract/command.ts`
- `src/cli/commandLibrary/contract/index.ts`
- `src/cli/commandLibrary/commander/run.ts`
- `src/domain/whatsNext.ts`
- `src/domain/nextSteps/findingSteps.ts`
- `src/domain/nextSteps/artifactSteps.ts`
- `src/cli/definitions/run.ts`
- `src/cli/definitions/resume.ts`
- `src/cli/definitions/do.ts`
- `src/cli/definitions/runOutcome.ts`
- `src/cli/definitions/artifactDecide.ts`
- `src/cli/definitions/review.ts`
- `src/cli/definitions/finding.ts`
- `tests/integration/linkedRunInPhase.test.ts`

### Optional files that may be edited

- `src/cli/commandLibrary/contract/define.ts`
- `src/cli/commandLibrary/contract/conformance/cases.ts`
- `src/cli/commandLibrary/contract/conformance/suite.ts`
- `src/cli/definitions/program.ts`
- `src/domain/nextSteps/caller.ts`
- `tests/unit/whatsNext.test.ts`
- `tests/unit/nextSteps/findingSteps.test.ts`
- `tests/unit/nextSteps/artifactSteps.test.ts`
- `tests/unit/commandLibrary/commander/json.test.ts`
- `tests/unit/commandLibrary/commander/programGains.test.ts`

### Boundary contracts

Producer: the command library's `answers` declaration and the owner modules' per-state builders. Consumers: every command definition, which builds its answer's `next` through its declaration's `steps`; the coverage harness, which reads the declarations of `phaxProgram`; later the catalogue (phase-12) and the inbox. Contract: a declaration lists coverage answer ids in file order, each with the one builder of its state; a `sameAs` is the same function; `steps` concatenates the applying states in declared order and applies the caller rule.

### Test strategy

- each declared state builds the coverage file's steps in order, argv once filled, missing values and approval — small · table · tests/fixtures/nextSteps/coverage.json resolved through sameAs, with coverageCases.ts values · in-phase · ac-file-steps-equal
- a sameAs state is declared with the very builder of its target command — small · table · function identity between the declarations of phaxProgram · in-phase · ac-file-steps-equal
- a linked run in review answers its completion step with a null argv that names the process repository and the command — medium · smoke · the review_open answer of phax run --plan --json · in-phase · ac-linked-plan-complete
- steps concatenates the applying states in declared order and nulls a step refused inside a phase worktree — small · example · the expected concatenation and forCaller's output · in-phase
- the existing whatsNext, findingSteps and artifactSteps tables still pass after the owners expose one builder per state — small · table · the unchanged expectations of the existing unit tests · in-phase

### Implementation order

1. The library's `answers` declaration, `withSteps`, `withoutSteps` and the caller rule in the run context.
2. One builder per state in whatsNext.ts, findingSteps.ts and artifactSteps.ts, with their compositions rebuilt from them.
3. The declarations of run, resume, do, decide, review-code, finding fix, dismiss and defer, and their answers built through `steps`.
4. coverageCases.ts and coverageStates.test.ts.
5. nextStepsText.ts and the linked-run smoke test, then the search for unused exports.

### Excluded scope

- Any answer that has no `next` today: the family phases.
- The catalogue's list of commands that suggest nothing, and making `answers` required: phase-12.
- Any change to coverage.json or refusals.json.

### Verification

coverageStates.test.ts passes for every declared state. Every existing answer's `next` is unchanged: the whole test tree passes, the three acceptance files of the first plan included. Changing one declared builder's approval locally makes the harness fail and name the command and state (check once, then restore).

### Expected handoff content

The exact types of `withSteps`, `withoutSteps`, the declaration and `steps`, and the run-context key that carries the caller rule. The per-state builders each owner now exports, by name. The states declared per command. What the interactive review-code answer gives. How the linked-run smoke reaches review, or the closest state tested instead. Any deviation from the planned file lists, with the reason.

### Commit subject

`feat(cli): declare each command's answer states with one builder per state`

### Commit body

A command definition now declares the states its answers can end in, each with the one function that builds its steps, and builds its answer's next through that declaration, with the same caller rule as an error line. The run, review, finding and decide states are exposed one function per state by their owners. A harness compares every declared state with the coverage file, and a linked run in review is checked through phax run --json.

---

## phase-03 — The artifact transitions and authoring commands answer next {#phase-03-artifact-answers}

**Recommended model:** claude-sonnet-5-6
**Recommended effort:** medium

`artifact approve`, `stale`, `reopen`, `revise`, `new spec`, `new plan`, `migrate-documents` and `adjust-plan` answer `next` in every state the coverage file gives them, built once in the artifact owner and rendered in their text. An approved plan points at lint, run, overview and estimate.

### Detailed instructions

- Read phase-02's handoff for the declaration's API, then follow its pattern. In src/domain/nextSteps/artifactSteps.ts, add one exported builder per state, reusing `approveSteps`, `reopenSteps`, `decideSteps`, `planLintStep` and the decide builders, and taking each `why`'s meaning from the coverage file. `artifact approve#spec`: one `unwrittenStep` of `artifact new plan <slug> --spec <path> --headless --brief <brief> <last-or-not>`. The slug is the spec's, and the missing values are the brief and whether it is the last plan (`--last` or `--not-last`). `artifact approve#plan`: plans lint, run --plan, plans overview and plans estimate. `artifact stale#stale`, the four `artifact reopen` states (headless or hand-authored, spec or plan), the three `artifact revise` states (the same builders as decide's), the three states of each of `artifact new spec` and `artifact new plan`, `artifact migrate-documents#approvals-outdated` (one approve pair per artifact, in the order the answer lists them), and `adjust-plan#session-ended`. A `because` state's builder gives `[]`. Where the call was given `--by machine:<grant>`, the grant fills the machine's variant, which then comes first (§5.26): pass the call's decoded `--by` as the first plan's builders take it.
- Each command reads everything its state's steps depend on. reopen reads whether the artifact was authored headless (its sidecar) and its kind. new and revise read whether questions are open. migrate-documents reads which approved artifacts its rendering changed. Two commands on the same artifact must give the same steps for the same state.
- Outputs. Split `TransitionOutput` in src/cli/definitions/artifactTransitions.ts. approve, stale and reopen get an output with a required `next`, written last. abandon and complete keep their output without `next`, since they suggest nothing. adjust-plan gets its own output with a required `next`, in place of the shared `HandedOver` (keep `HandedOver` for the commands that suggest nothing). revise, new spec, new plan and migrate-documents gain a required `next` on their outputs. Declare `answers: withSteps([...])` on each of these eight commands with every state of its coverage entry in the file's order, and build `next` through the declaration's `steps`.
- Text. In each command's render, replace every sentence that names a next step (`git grep -n -e '`phax ' -e 'phax artifact' -e 'phax plans' -e 'phax run' src/cli/definitions/artifact*.ts src/cli/definitions/adjustPlan.ts src/app/reviseArtifact.ts src/app/authorArtifact.ts src/app/migrateDocuments.ts`) with the steps of `next`, rendered by `stepList` of src/domain/nextSteps/render.ts. Keep a sentence that names a command for another reason. Search the whole test tree and docs for each changed text (`git grep -n '<old text>' tests docs`), and update it in this phase. A docs page that shows one of these outputs changes with it. Run `pnpm gen:usage-spec` and `pnpm docs:cli` if a help string changes, and write help strings by the write-docs skill.
- Paths. A path the call gave is written as given. A path phax found itself (migrate-documents' artifacts) is written relative to the caller's directory, with a leading `./` when it would start with `-`.
- Add one case per own state of these commands to tests/fixtures/nextSteps/coverageCases.ts. Extend tests/unit/nextSteps/artifactSteps.test.ts with the new builders' order, missing values and marks for each `--by` (none, operator, a machine grant).
- Create tests/integration/nextStepsArtifactAnswers.test.ts, spawning phax from source through tests/helpers/boundedSpawn.ts in its own temporary repository and phax home. No test reads a real home or the global git config, and none runs a real provider. Read tests/integration/artifactTransitionsJson.test.ts and artifactReopen.test.ts for how the states are set up. For ac-approve-plan: a Draft plan that `phax artifact approve <plan> --by operator --json` approves answers `next` with exactly the steps [phax, plans, lint, <plan>], [phax, run, --plan, <plan>], [phax, plans, overview, <plan>] and [phax, plans, estimate, <plan>], in that order, each with `approval` none. For each of the eight commands, one state with steps is reached through the CLI and its answer's `next` equals the declared builder's steps on the same values. The text form of the approve call names the same steps (`expectTextNamesSteps` of tests/helpers/nextStepsText.ts). Under `noUncheckedIndexedAccess`, use an explicit `if (x === undefined) throw`, never `!`.
- Before finishing, search for the users of every export this phase adds, moves or stops using.

### Planned files to create

- `tests/integration/nextStepsArtifactAnswers.test.ts`

### Planned files to edit

- `src/domain/nextSteps/artifactSteps.ts`
- `src/cli/definitions/artifactTransitions.ts`
- `src/cli/definitions/artifactRevise.ts`
- `src/cli/definitions/artifactNew.ts`
- `src/cli/definitions/artifactMigrations.ts`
- `src/cli/definitions/adjustPlan.ts`
- `tests/fixtures/nextSteps/coverageCases.ts`
- `tests/unit/nextSteps/artifactSteps.test.ts`

### Optional files that may be edited

- `src/cli/definitions/sessions.ts`
- `src/cli/definitions/shared.ts`
- `src/domain/nextSteps/step.ts`
- `src/app/reviseArtifact.ts`
- `src/app/authorArtifact.ts`
- `tests/integration/artifactTransitionsJson.test.ts`
- `tests/integration/artifactReopen.test.ts`
- `tests/integration/authorArtifact.test.ts`
- `tests/integration/adjustPlan.test.ts`
- `tests/integration/migrateDocuments.test.ts`
- `tests/integration/everyCommandJson.test.ts`
- `tests/unit/cli/artifact.test.ts`
- `tests/unit/nextSteps/approvalMarks.test.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`

### Boundary contracts

Producer: src/domain/nextSteps/artifactSteps.ts, the one owner of the artifact states, later reused by artifact status (phase-10) and the inbox. Consumers: the eight commands' answers and their text. Contract: each state's steps follow the coverage file, with the call's own grant filling the machine's variant; abandon and complete carry no `next`.

### Test strategy

- an approved plan answers plans lint, run --plan, plans overview and plans estimate in that order, each marked none — medium · smoke · the answer of phax artifact approve --by operator --json · in-phase · ac-approve-plan
- every own state of the eight artifact commands builds the coverage file's steps — small · table · coverage.json through coverageStates.test.ts · in-phase · ac-file-steps-equal
- for each of the eight commands, one state reached through the CLI answers the declared builder's steps — medium · metamorphic · the declared builder called on the same values · in-phase
- the approve builders give the operator's variant first, or the call's machine grant first when it gave one — small · table · §5.26 and the coverage file's approve, stale and reopen states · in-phase · ac-approval-marks
- the text of an approved plan names exactly the steps of next — medium · metamorphic · the same call's --json next read by nextStepsText.ts · in-phase · ac-text-same

### Implementation order

1. The per-state builders in artifactSteps.ts with their table test.
2. The split outputs and the declarations of the eight commands.
3. Each answer's next and its text.
4. The cases, then the integration test and the search for changed texts and unused exports.

### Excluded scope

- artifact status and its published document: phase-10.
- plans lint, overview, status and estimate: phase-04 and phase-10.
- Any refusal's steps: the first plan gave them.
- Any change to coverage.json.

### Verification

nextStepsArtifactAnswers.test.ts and coverageStates.test.ts pass. `phax artifact abandon --json-schema` and `phax artifact complete --json-schema`, run from source, list no `next`.

### Expected handoff content

The builders added to artifactSteps.ts, by state. The outputs split and their names. How reopen reads whether the artifact was authored headless. Every text that changed and the tests and docs updated. Any disagreement with the coverage file, stated and not acted on. Any deviation from the planned file lists, with the reason.

### Commit subject

`feat(artifact): answer next from approve, stale, reopen, revise, new and migrate`

### Commit body

The artifact transitions and authoring commands now answer next in every state the coverage file gives them, built once in the artifact owner: an approved spec points at its plan, an approved plan at lint, run, overview and estimate, a stale or reopened artifact at its revision and approval, with the call's own grant filling the machine's variant. abandon and complete suggest nothing and carry no next. The text renders the same steps.

---

## phase-04 — Plans status and plans estimate answer next {#phase-04-plans-status-estimate}

**Recommended model:** claude-sonnet-5-6
**Recommended effort:** medium

`phax plans status` and `phax plans estimate` answer `next` in every state the coverage file gives them. A stale plan points at its adjustment, lint and approval. An estimate points at the run or the approval of its plan, and at `phax cost backfill` after them when ledgers are missing or the estimate's own backfill failed.

### Detailed instructions

- Read phase-02's handoff for the declaration's API. Create src/domain/nextSteps/planSteps.ts, the owner of what reading a plan suggests, built on the builders of src/domain/nextSteps/artifactSteps.ts. Add `plans status#stale`: for one stale plan, the unwritten `adjust-plan <path> --landed <landed>` (the landed run as the missing value), its lint, and its approve pair. Then `plans status --apply`, once. With several stale plans, give one group per plan in the report's order, then `--apply` once at the end. Add `plans estimate#go/approved` (run --plan), `go/draft` (lint, overview, approve pair), `wait` (`[]`), `ledgers-missing` and `backfill-failed` (each `phax cost backfill`, added after the plan's state, as phase-01 wrote them in the coverage file), and `plans status#fresh` (`[]`). Take each `why`'s meaning from the coverage file. Phase-10 adds the lint and overview states to this module.
- plans estimate reads the plan's lifecycle status (Approved or Draft) and whether its own backfill failed, and it already knows the count of kept runs without a ledger. It gives the plan's state, then exactly one of the two backfill states when one applies. A plan whose status the file does not list (a loose plan.md outside docs/plans/) is a state the file lacks. Give it the steps you judge right, name them in the handoff, and do not edit the file.
- Remove the commands from the sentences that now have steps. In src/app/estimatePlan.ts, the failed-backfill warning keeps its cause and loses "run `phax cost backfill`". In src/domain/cost/estimateRender.ts, the history line about kept runs with no cost ledger keeps its count and loses the command. The text renders the steps of `next` after the report (`stepList`). Update tests/unit/cost/estimateRender.test.ts and every test or docs page that holds the old texts (`git grep -n 'phax cost backfill' tests docs`).
- The outputs of plans status (src/cli/definitions/plansStatus.ts) and plans estimate (src/cli/definitions/plansEstimate.ts) gain a required `next`, written last. Declare `answers: withSteps([...])` on both with every state of their coverage entries in the file's order, and build `next` through `steps`. Their text renders the steps. Run `pnpm gen:usage-spec` and `pnpm docs:cli` if a help string changes, and follow the write-docs skill.
- Add the cases of these states to tests/fixtures/nextSteps/coverageCases.ts. Create tests/unit/nextSteps/planSteps.test.ts: the order of several stale plans with `--apply` last, and that the backfill states are exclusive and come after the plan's steps. Create tests/integration/nextStepsPlansAnswers.test.ts, through tests/helpers/boundedSpawn.ts in its own temporary repository and phax home. A Draft plan's `phax plans estimate <plan> --json` answers the go/draft steps. A state with a failed or missing ledger answers `phax cost backfill` last, built the way the existing estimate tests build kept runs (tests/integration/costBackfill.test.ts, plansInspectionJson.test.ts). A stale plan's `phax plans status --json` answers its group then `--apply`. The text of the estimate names the same steps (`expectTextNamesSteps`). Use `if (x === undefined) throw`, never `!`.
- Before finishing, search for the users of every export this phase adds, moves or stops using.

### Planned files to create

- `src/domain/nextSteps/planSteps.ts`
- `tests/unit/nextSteps/planSteps.test.ts`
- `tests/integration/nextStepsPlansAnswers.test.ts`

### Planned files to edit

- `src/cli/definitions/plansStatus.ts`
- `src/cli/definitions/plansEstimate.ts`
- `src/app/estimatePlan.ts`
- `src/domain/cost/estimateRender.ts`
- `tests/unit/cost/estimateRender.test.ts`
- `tests/fixtures/nextSteps/coverageCases.ts`

### Optional files that may be edited

- `src/domain/nextSteps/artifactSteps.ts`
- `src/app/planStatus.ts`
- `tests/integration/plansInspectionJson.test.ts`
- `tests/integration/costBackfill.test.ts`
- `tests/integration/planStaleness.test.ts`
- `tests/integration/everyCommandJson.test.ts`
- `tests/unit/cli/plansInspectionContracts.test.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`

### Boundary contracts

Producer: src/domain/nextSteps/planSteps.ts, the owner of a plan's reading states, extended by phase-10 for lint and overview. Consumers: the plans status and plans estimate answers and their text. Contract: a stale plan's group, then `--apply` once; an estimate's plan state, then at most one backfill step.

### Test strategy

- every own state of plans status and plans estimate builds the coverage file's steps — small · table · coverage.json through coverageStates.test.ts · in-phase · ac-file-steps-equal
- several stale plans give one group each in order, then plans status --apply once — small · example · the expected list of steps · in-phase
- a missing or failed ledger adds exactly one cost backfill step after the plan's steps — small · table · the two exclusive backfill states of coverage.json · in-phase
- a Draft plan's estimate and a stale plan's status reached through the CLI answer the declared builders' steps — medium · metamorphic · the declared builders called on the same values · in-phase
- the estimate's text names exactly the steps of next and no longer the backfill command in a sentence — medium · metamorphic · the same call's --json next read by nextStepsText.ts · in-phase · ac-text-same

### Implementation order

1. planSteps.ts with its unit test.
2. The estimate's status and backfill reading, and the warnings without the command.
3. The outputs, declarations and text of plans status and plans estimate.
4. The cases and the integration test, then the search for old texts and unused exports.

### Excluded scope

- plans lint and plans overview: phase-10, with their published documents.
- cost backfill's own answer, which suggests nothing.
- Any change to coverage.json.

### Verification

planSteps.test.ts, nextStepsPlansAnswers.test.ts and coverageStates.test.ts pass. `git grep -n 'run `phax cost backfill`' src` finds nothing.

### Expected handoff content

planSteps.ts's exports and the states they build. How the estimate reads the plan's status and its backfill's failure, and what a loose plan answers. Every text changed and the tests and docs updated. Any deviation from the planned file lists, with the reason.

### Commit subject

`feat(plans): answer next from plans status and plans estimate`

### Commit body

plans status now answers the steps of each stale plan, then plans status --apply once. plans estimate answers the run or the approval of its plan, and phax cost backfill after them when kept runs lack a ledger or its own backfill failed, in place of the sentences that named the command. The steps are built once in a new plan owner that lint and overview reuse later.

---

## phase-05 — Acceptance test of one owner per run state {#phase-05-run-states-acceptance}

**Recommended model:** claude-sonnet-5-6
**Recommended effort:** high
**Assignment reason:** A frozen acceptance test can be repaired only by restarting the run, and this one reaches a real network pause through phax run with a fake agent: the default model at high effort.
**Acceptance phase:** passed by phase-06
**Acceptance test files:** `tests/integration/nextStepsRunStates.acceptance.test.ts`

A frozen acceptance test states, through the real CLI, that `phax session-info` answers the same `next` as the paused outcome of `phax resume` for the same run, step for step with the same marks. It is marked as expected to fail.

### Detailed instructions

- Write tests/integration/nextStepsRunStates.acceptance.test.ts. Each test runs phax from source through tests/helpers/boundedSpawn.ts, in its own temporary git repository with its own phax.json and phax home. No test reads a real `~/.phax`, `~/.claude`, `~/.codex`, `~/.vibe` or the global git config, and none runs a real provider. Use the fake provider of tests/helpers/fakeProviderCli.ts.
- Test 1, ac-one-owner. Build a run paused on a lost network the way `phax run` writes it. Run `phax run --plan <plan>` on a small plan with the fake provider failing the session with a network failure, as tests/integration/nextStepsRun.acceptance.test.ts and networkPause.test.ts do: read them first. Then run `phax resume <run> --yes --json` with the network still failing, so that it answers a `paused` outcome. Then run `phax session-info <run> --json` from the same directory. The `session-info` answer's `next` equals the paused outcome's `next`, step for step, each step with exactly the keys `argv`, `why` and `approval`. Both calls run in the same repository from the same directory, so no path, id or date differs between the two answers. If one did, replace it in both before comparing. The test passes once session-info builds the paused state through the same builder resume uses.
- Test 2, the text of the same state. `phax session-info <run>` without `--json` names exactly the steps of its `--json` `next`, in order: read them with `expectTextNamesSteps` of tests/helpers/nextStepsText.ts, which exists since phase-02. The operator's mark appears on no step, since every step of a network pause is marked none. The test passes once session-info renders its steps with the shared renderer.
- Parse stdout and stderr as `unknown` and narrow them with small local readers, so that the file compiles before and after the passing phase without naming any internal type. Under `noUncheckedIndexedAccess`, use an explicit `if (x === undefined) throw new Error("<what is missing>")`, never `!`.
- Mark each test with vitest's expected-failure marker (`it.fails`), so that the test command stays green. Before committing, remove the markers locally, run the file, and confirm that each test fails on its assertion for the reason its criterion names: the session-info answer has no `next`, or its text names no step. It must not fail on an import, a type, a missing fixture or a thrown setup error. Then restore the markers. Record each observed failure, with the assertion and the actual value, in the handoff.

### Planned files to create

- `tests/integration/nextStepsRunStates.acceptance.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Boundary contracts

Consumer: an agent that asks `phax session-info --json` where a run stands. Producer: session-info and resume. Contract under test: one state, one set of steps, whichever command reports it, and the text names the same steps.

### Test strategy

- session-info answers the same next as resume's paused outcome for a network pause, step for step — medium · metamorphic · the paused outcome's next of phax resume --yes --json on the same run · acceptance · ac-one-owner
- the text of session-info names exactly the steps of its --json next — medium · metamorphic · the same call's --json next read by nextStepsText.ts · acceptance · ac-text-same

### Implementation order

1. Read the existing network-pause tests and their helpers.
2. Write the two tests unmarked, and see each fail for its stated reason.
3. Mark them as expected to fail, run the file green, and record the observed failures.

### Excluded scope

- Any production code, helper or fixture change.
- The other session-info states and the other run commands: phase-06's in-phase tests.

### Verification

`pnpm test tests/integration/nextStepsRunStates.acceptance.test.ts` is green with every test marked `.fails`. With the markers removed by hand, each test fails on its assertion, as the handoff records.

### Expected handoff content

For each test, the observed failure with its markers removed. How the network pause is reached, the plan and the fake provider used. What makes each test pass. Any deviation from the planned file list, with the reason.

### Commit subject

`test(acceptance): pin that session-info answers the paused run's steps`

### Commit body

A frozen acceptance test, marked as expected to fail: phax session-info on a run paused on a lost network answers the same next as phax resume's paused outcome, step for step, and its text names the same steps.

---

## phase-06 — Every command that reports a run state answers its steps {#phase-06-run-state-answers}

**Recommended model:** claude-opus-5-6
**Recommended effort:** medium
**Assignment reason:** This phase designs how session-info classifies every run state from the files a run records, across the run owner, five commands and the review waits, which no code does yet: claude-opus-5-6 instead of the default model.

`session-info`, `enter-phase`, the dry runs of `run` and `do`, the preview of `resume`, and `reset-phase` answer `next` in every state the coverage file gives them, each state built once in src/domain/whatsNext.ts. session-info reads everything a state's steps depend on, so it answers what resume answers. Every answer names a run the same way, whichever spelling the call gave. This phase passes the acceptance tests of tests/integration/nextStepsRunStates.acceptance.test.ts.

### Detailed instructions

- How a step names a run. Move `stepRef` from src/cli/definitions/resume.ts into src/domain/nextSteps/runRef.ts, exported, beside `namingRunAs`, and make resume import it. Its rule is unchanged: a run of the current project is named by its short name, even when the call gave its qualified name, as resume-instructions.md does, and a run of another project by its qualified name. Every step this phase builds names its run through `stepRef`, so two calls that give two spellings of the same run answer the same steps. Phases 07 and 08 reuse it. The commands that already echo the call's own spelling (`finding fix`, `dismiss`, `defer` and the error lines) stay as they are.
- Read phase-02's handoff, then add the remaining run states to src/domain/whatsNext.ts, one exported builder each, its meaning taken from the coverage file. `run#dry-run`: `run --plan <path>` with the path the call gave. `do#dry-run`: `do <task>` as the call gave its task. A task read from stdin or a file is a missing value written with `unwrittenStep`. `resume#dry-run`: `resume <run> --yes`. `session-info#running` and `#finished`: `[]`. `session-info#interrupted`: `resume <run> --yes`. `session-info#failed`: `reset-phase <run> <phase> --yes` (operator), then `resume`, then `enter-phase`. `enter-phase#paused`: resume. A dry run that shows a problem (uncovered required commands, missing consent) is a state the file lacks, and its remedy is no phax command: answer `[]` and name it in the handoff. `reset-phase#preview` (`reset-phase <run> <phase> --yes`, operator) and `#reset` (`resume <run> --yes`) are owned by src/domain/nextSteps/lifecycleSteps.ts. Every `<run>` is `stepRef` of the located run.
- session-info (src/cli/definitions/sessionInfo.ts). Classify the run into the coverage file's states from what the run records: run-status, phase status, the review-stop document, and, for a run in review, the open code review findings, the pull request and the plan link that src/app/reviewWaits.ts reads for resume (`readOpenFindings`, `recordedPlanLink`). Use the same builders resume uses: the very functions phase-02 declared for `run#…`. A pause is classified by what its run records, never by parsing a sentence or resume-instructions.md. If a pause cannot be told apart from the recorded files without a persisted format change, stop that state, say so in the handoff, and change no persisted format. A step is never one the next command refuses in that state (no `publish-pr` on a run that is not in review). The output gains a required `next`, written last, and the text renders the steps with `stepList`.
- enter-phase (src/cli/definitions/sessions.ts). Its answer after the session ends carries `next`: `stopped` (the same builder as `run#stopped`) or `paused`. Give enter-phase its own output with `next`, and keep `HandedOver` for enter, shell and open, which suggest nothing. Read how a handed-over command answers under `--json` and in text, and say in the handoff what enter-phase now writes in each.
- run, do and resume (src/cli/definitions/run.ts, do.ts, resume.ts, runOutcome.ts). The `dry-run`, `do-dry-run` and `preview` outcomes gain a required `next`. reset-phase's output (src/cli/definitions/resetPhase.ts) gains a required `next`. Complete each command's `answers` declaration with these states, in the file's order. Declare session-info's states with the run builders by identity for every `sameAs`, and enter-phase's likewise.
- Text. Replace each sentence of these answers that names a next step (`git grep -n -e '`phax ' -e 'phax resume' -e 'phax run' -e 'phax reset-phase' src/cli/definitions/sessionInfo.ts src/cli/definitions/sessions.ts src/cli/definitions/resetPhase.ts src/cli/definitions/runOutcome.ts src/app/dryRun.ts src/app/resetPhase.ts`) with the rendered steps. Search the test tree and docs for each changed text and update it in this phase, a docs page that shows these outputs included. Run `pnpm gen:usage-spec` and `pnpm docs:cli` if a help string changes, and follow the write-docs skill.
- Add the cases of the new states to tests/fixtures/nextSteps/coverageCases.ts. Extend tests/unit/whatsNext.test.ts with the new builders, and with `stepRef`'s two cases (a run of the current project given by its qualified name gives its short name; a run of another project gives its qualified name). Create tests/integration/nextStepsRunAnswers.test.ts, through tests/helpers/boundedSpawn.ts with the fake provider. `phax run --plan <plan> --dry-run --json` answers `run --plan <plan>`. `phax reset-phase <run> <phase> --json` without `--yes` answers its reset marked operator. A failed run's `phax session-info --json` answers reset, resume and enter-phase. A run in review with an open finding gets the same `next` from `phax session-info --json` and `phax resume --json`. `phax session-info` given the run's short name and given its qualified name answers the same `next`. Build every run state through `phax run`, never by writing state files by hand.
- Remove the expected-failure markers from tests/integration/nextStepsRunStates.acceptance.test.ts. That is your only change to that file, and it must pass. If a frozen test is wrong, stop and say so in the handoff instead of changing it.
- Before finishing, search for the users of every export this phase adds, moves or stops using.

### Planned files to create

- `tests/integration/nextStepsRunAnswers.test.ts`

### Planned files to edit

- `src/domain/whatsNext.ts`
- `src/domain/nextSteps/lifecycleSteps.ts`
- `src/domain/nextSteps/runRef.ts`
- `src/cli/definitions/sessionInfo.ts`
- `src/cli/definitions/sessions.ts`
- `src/cli/definitions/run.ts`
- `src/cli/definitions/do.ts`
- `src/cli/definitions/resume.ts`
- `src/cli/definitions/runOutcome.ts`
- `src/cli/definitions/resetPhase.ts`
- `tests/fixtures/nextSteps/coverageCases.ts`
- `tests/unit/whatsNext.test.ts`
- `tests/integration/nextStepsRunStates.acceptance.test.ts`

### Optional files that may be edited

- `src/app/reviewWaits.ts`
- `src/app/resetPhase.ts`
- `src/app/dryRun.ts`
- `src/app/enterPhase.ts`
- `src/app/stopInfo.ts`
- `src/app/resolveRunInfo.ts`
- `tests/integration/sessionInfo.test.ts`
- `tests/integration/stoppedRunCommands.test.ts`
- `tests/integration/heldStopCommands.test.ts`
- `tests/integration/lifecycleCommandsJson.test.ts`
- `tests/integration/sessionHandoversJson.test.ts`
- `tests/integration/runCommandsAnswers.test.ts`
- `tests/integration/everyCommandJson.test.ts`
- `tests/unit/cli/run.test.ts`
- `tests/unit/nextSteps/approvalMarks.test.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`

### Boundary contracts

Producer: src/domain/whatsNext.ts and src/domain/nextSteps/lifecycleSteps.ts, the owners of the run states, and `stepRef` in src/domain/nextSteps/runRef.ts, the one rule for naming a run in a step. Consumers: run, resume, do, session-info, enter-phase and reset-phase, then the commands of phases 07 and 08, and later the inbox. Contract: a state's steps are built once and reused by identity; a command that reports a state reads everything its steps depend on, so two commands on the same run, or two spellings of the same run, never differ.

### Test strategy

- every own state of the run commands, session-info, enter-phase and reset-phase builds the coverage file's steps — small · table · coverage.json through coverageStates.test.ts · in-phase · ac-file-steps-equal
- a run in review with an open finding gets the same next from session-info and resume — medium · metamorphic · the next of phax resume --json on the same run · in-phase · ac-one-owner
- session-info given a run's short name and its qualified name answers the same next — medium · metamorphic · the next of the same call with the other spelling · in-phase · ac-one-owner
- stepRef names a run of the current project by its short name and a run of another project by its qualified name — small · example · the run's short and qualified names · in-phase
- a dry run, a reset preview and a failed run answer the declared builders' steps through the CLI — medium · smoke · the declared builders called on the same values · in-phase
- reset-phase --yes is marked operator wherever a run state suggests it — small · table · the §5.24 list · in-phase · ac-approval-marks

### Implementation order

1. `stepRef` moved to runRef.ts, with resume importing it.
2. The new run states in whatsNext.ts and lifecycleSteps.ts, with their unit tests.
3. session-info's classification and its reading of the review waits.
4. enter-phase's own output, then the dry-run, preview and reset-phase outcomes.
5. The declarations, the cases and the text.
6. The integration test, the acceptance markers removed, then the search for old texts and unused exports.

### Excluded scope

- unlock, archive, prune and the handoff commands: phase-07.
- The spelling that finding fix, dismiss, defer and the error lines echo.
- Any persisted format change, the run status's `details.resumeCommand` included.
- Any change to coverage.json.

### Verification

nextStepsRunStates.acceptance.test.ts passes with its markers removed. nextStepsRunAnswers.test.ts and coverageStates.test.ts pass. `git grep -n 'const stepRef' src` finds it only in src/domain/nextSteps/runRef.ts.

### Expected handoff content

The exported name and module of `stepRef`, for phases 07 and 08. The builders added per state. How session-info classifies each state from the recorded files, and any state it cannot tell apart. What enter-phase writes under `--json` and in text. The dry-run states the file lacks and their `[]`. Every text changed and the tests and docs updated. Any deviation from the planned file lists, with the reason.

### Commit subject

`feat(run): answer the run state's steps from session-info, enter-phase and the previews`

### Commit body

session-info, enter-phase, the dry runs of run and do, the preview of resume and reset-phase now answer next, each state built once in the run owner and reused by identity. session-info reads the open findings, the pull request and the plan link as resume does, so both answer the same steps for the same run. stepRef moves to the shared run reference module, so every answer names a run of this project by its short name whichever spelling the call gave.

---

## phase-07 — Unlock, archive, prune and the handoff commands answer next {#phase-07-lifecycle-answers}

**Recommended model:** claude-sonnet-5-6
**Recommended effort:** medium

`unlock`, `archive`, `prune` and `handoff justify`, `add`, `check` and `deviations` answer `next` in every state the coverage file gives them, built in the lifecycle owner. A prune preview points at the prune with `--yes` and never `--force`, and a handoff entry points at the handoff check.

### Detailed instructions

- Read phase-02's and phase-06's handoffs, then add one exported builder per state to src/domain/nextSteps/lifecycleSteps.ts, meanings from the coverage file. `unlock#removed`: `session-info <run>`, and `#no-lock`: `[]`. `archive#archived`: `prune <run> --dry-run`. `prune#dry-run/deletable`: `prune <runs> --yes` marked operator, with exactly the runs the preview would delete. `prune#dry-run/kept` and `#pruned`: `[]`. No step carries `--force`. `handoff justify#remaining` and `handoff check#uncovered` and `handoff deviations#uncovered`: `handoff justify <paths> --why <reason>`, with the uncovered paths filled and the reason missing. `handoff justify#covered`, `handoff add#added` and `handoff deviations#none`: `handoff check`. `handoff check#field`: `handoff add <field> <value>`, with the value missing. `handoff check#accepted`: `[]`.
- How a step names a run. Name every run through `stepRef` of src/domain/nextSteps/runRef.ts, which phase-06 moved there: a run of the current project by its short name, even when the call gave its qualified name, and a run of another project by its qualified name. Two calls that give two spellings of the same run answer the same steps.
- The handoff commands run inside a phase worktree. Their steps name only commands the phase guard allows there, and the caller rule of phase-02 nulls any other. A path phax found itself is written relative to the caller's directory, with a leading `./` when it would start with `-`. A step is never one the next command refuses in that state.
- The outputs of unlock, archive, prune and the four handoff commands (src/cli/definitions/unlock.ts, archive.ts, prune.ts, handoff.ts) gain a required `next`, written last. Declare each command's `answers: withSteps([...])` with every state of its coverage entry in the file's order, and build `next` through `steps`. Replace each sentence of their text that names a next step (`git grep -n -e '`phax ' -e 'phax handoff' -e 'phax prune' -e 'phax session-info' src/cli/definitions/unlock.ts src/cli/definitions/archive.ts src/cli/definitions/prune.ts src/cli/definitions/handoff.ts src/app/archive.ts src/app/prune.ts src/app/handoffCommands.ts src/domain/handoff`) with the rendered steps. Search the test tree and docs for each changed text and update it. Run `pnpm gen:usage-spec` and `pnpm docs:cli` if a help string changes, and follow the write-docs skill.
- Add the cases to tests/fixtures/nextSteps/coverageCases.ts, and the prune row to tests/unit/nextSteps/approvalMarks.test.ts if it lacks the preview's step. Create tests/integration/nextStepsLifecycleAnswers.test.ts, through tests/helpers/boundedSpawn.ts, each test in its own temporary repository and phax home. For ac-prune-dry-run: an archived run that `phax prune` would delete. `phax prune <run> --dry-run --json` answers `next` as exactly one step, `argv` [phax, prune, <run>, --yes] with `approval` operator and no `--force` anywhere, where `<run>` is the run's short name. Given the run's qualified name, the same preview answers the same step. For ac-handoff-add: inside a phase worktree holding a handoff draft, `phax handoff add … --json` answers `next` as exactly one step, `argv` [phax, handoff, check] with `approval` none. Read tests/integration/pruneCommand.test.ts and handoffCommands.acceptance.test.ts for how each state is built, and build a run's state through `phax run`. Add `phax unlock` and `phax archive` states reached through the CLI, compared with their builders. Add one text comparison with `expectTextNamesSteps`.
- Before finishing, search for the users of every export this phase adds, moves or stops using.

### Planned files to create

- `tests/integration/nextStepsLifecycleAnswers.test.ts`

### Planned files to edit

- `src/domain/nextSteps/lifecycleSteps.ts`
- `src/cli/definitions/unlock.ts`
- `src/cli/definitions/archive.ts`
- `src/cli/definitions/prune.ts`
- `src/cli/definitions/handoff.ts`
- `tests/fixtures/nextSteps/coverageCases.ts`

### Optional files that may be edited

- `src/app/archive.ts`
- `src/app/prune.ts`
- `src/app/handoffCommands.ts`
- `src/domain/handoff/draft.ts`
- `tests/unit/nextSteps/approvalMarks.test.ts`
- `tests/integration/pruneCommand.test.ts`
- `tests/integration/lifecycleCommandsJson.test.ts`
- `tests/integration/handoffTurn.test.ts`
- `tests/integration/everyCommandJson.test.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`

### Boundary contracts

Producer: src/domain/nextSteps/lifecycleSteps.ts, the owner of the lifecycle and handoff states. Consumers: the seven commands' answers and their text. Contract: the steps follow the coverage file and name a run through `stepRef`; a prune step names exactly the deletable runs, is marked operator and never carries `--force`; a handoff step names only what the phase guard allows inside a phase worktree.

### Test strategy

- a prune preview of an archived run answers exactly prune <run> --yes, marked operator, without --force — medium · smoke · the answer of phax prune --dry-run --json · in-phase · ac-prune-dry-run
- a prune preview given the run's qualified name answers the same step as given its short name — medium · metamorphic · the next of the same preview with the other spelling · in-phase
- handoff add inside a phase worktree answers exactly phax handoff check, marked none — medium · smoke · the answer of phax handoff add --json · in-phase · ac-handoff-add
- every own state of unlock, archive, prune and the handoff commands builds the coverage file's steps — small · table · coverage.json through coverageStates.test.ts · in-phase · ac-file-steps-equal
- the text of a prune preview names exactly the steps of next — medium · metamorphic · the same call's --json next read by nextStepsText.ts · in-phase · ac-text-same

### Implementation order

1. The per-state builders in lifecycleSteps.ts.
2. The outputs, declarations and text of the seven commands.
3. The cases and the integration test, then the search for old texts and unused exports.

### Excluded scope

- The run states and reset-phase: phase-06.
- Any refusal's steps.
- Any change to coverage.json.

### Verification

nextStepsLifecycleAnswers.test.ts and coverageStates.test.ts pass. `git grep -n -- '--force' src/domain/nextSteps` finds no step argv.

### Expected handoff content

The builders added per state. How the prune step names the deletable runs through `stepRef`. How the handoff steps behave inside a phase worktree. Every text changed and the tests and docs updated. Any deviation from the planned file lists, with the reason.

### Commit subject

`feat(cli): answer next from unlock, archive, prune and the handoff commands`

### Commit body

unlock, archive, prune and the handoff commands now answer next in every state the coverage file gives them: an archive points at the prune preview, a preview at the prune itself marked operator and never with --force, a handoff entry or a covered deviation at the handoff check. Each step names its run as the run commands do.

---

## phase-08 — Review, publish, setup and records commands answer next {#phase-08-review-setup-records-answers}

**Recommended model:** claude-sonnet-5-6
**Recommended effort:** medium

`publish-pr`, `review-compliance`, `init`, `agent probe`, `agent setup providers`, `schema upgrade` and the five `records` commands answer `next` in every state the coverage file gives them. A compliance review with findings points at the finding list, and setup and records point at what follows. The records status answer's shell-string `remedy` is replaced by `next`.

### Detailed instructions

- Read phase-02's and phase-06's handoffs, then add one exported builder per state to its owner, meanings from the coverage file. In src/domain/nextSteps/findingSteps.ts: `publish-pr#findings-open` (`finding list <run>`, then `archive <run>`), `#no-open-finding` (`archive <run>`), `review-compliance#findings` (`finding list <run>`), `#no-finding` (`[]`). In src/domain/nextSteps/configSteps.ts: `init#created` (`validate`), `#aborted` (`[]`), `agent probe#differs` (`agent setup providers --dry-run`), `#matches` (`[]`), `agent setup providers#preview/changes` (`agent setup providers --yes`, operator), `#preview/unchanged` and `#written` (`[]`), `schema upgrade#upgraded` (`validate`), `#current` (`[]`). In src/domain/nextSteps/recordSteps.ts: `records init#sync-refused` (`records sync`), `#configured` (`[]`). `records sync#disabled`, `records status#disabled`, `records list#disabled` and `records explain#records-disabled` give `records init`. `records sync#ahead` and `records status#ahead` give an argv-null step: push the records branch with git, since no phax command pushes it. `records status#not-fetched` gives `records sync`, and `#diverged` gives `records sync --replay`. The `level`, `listed` and `explained` states give `[]`.
- Each command reads everything its state's steps depend on. publish-pr reads whether code review findings are still open after it published. A step is never one the next command refuses in that state. Name every run through `stepRef` of src/domain/nextSteps/runRef.ts, which phase-06 moved there: a run of the current project by its short name, even when the call gave its qualified name, and a run of another project by its qualified name.
- Outputs. The outputs of these twelve commands (src/cli/definitions/publishPr.ts, review.ts for review-compliance, init.ts, agent.ts for probe and setup providers, schema.ts, records.ts, recordsExplain.ts) gain a required `next`, written last. Remove the records status answer's `remedy` key, a shell string, which `next` replaces: no shim. Read every reader of `remedy` (`git grep -n 'remedy' src/cli/definitions/records.ts src/app/recordsStatus.ts tests docs`) and update it. Declare each command's `answers: withSteps([...])` with every state of its coverage entry in the file's order, and build `next` through `steps`.
- Text. Replace each sentence of these answers that names a next step (`git grep -n -e '`phax ' -e 'run `phax' -e 'phax records' -e 'phax validate' -e 'phax finding' src/cli/definitions/publishPr.ts src/cli/definitions/review.ts src/cli/definitions/init.ts src/cli/definitions/agent.ts src/cli/definitions/schema.ts src/cli/definitions/records.ts src/cli/definitions/recordsExplain.ts src/app/recordsStatus.ts src/app/recordsSync.ts src/app/reviewCompliance.ts`) with the rendered steps. Search the test tree and docs for each changed text and update it in this phase. Run `pnpm gen:usage-spec` and `pnpm docs:cli` when a help string changes, and follow the write-docs skill.
- Add the cases to tests/fixtures/nextSteps/coverageCases.ts, and the `agent setup providers --yes` and `publish-pr` rows to tests/unit/nextSteps/approvalMarks.test.ts if they lack them. Create tests/integration/nextStepsSetupAnswers.test.ts, through tests/helpers/boundedSpawn.ts, each test in its own temporary repository and phax home. For ac-setup: in a repository without phax.json, `phax init --yes --json` answers `next` as the step [phax, validate]. In one whose records branch has no local copy, `phax records status --json` answers the step [phax, records, sync]. In one whose records are not configured, `phax records list --json` answers the step [phax, records, init]. Read tests/integration/recordsJsonContracts.test.ts and recordsStatusBranch.test.ts for how the records states are built. For ac-review-compliance: a run whose compliance review reports a finding (a fake reviewer, as tests/integration/reviewComplianceCommand.test.ts builds it). `phax review-compliance <run> --json` answers `next` as exactly one step, [phax, finding, list, <run>], where `<run>` is the run's short name. Add one state of `publish-pr`, `agent probe` and `schema upgrade` reached through the CLI and compared with its builder, and one text comparison with `expectTextNamesSteps`.
- Before finishing, search for the users of every export this phase adds, moves or stops using.

### Planned files to create

- `tests/integration/nextStepsSetupAnswers.test.ts`

### Planned files to edit

- `src/domain/nextSteps/findingSteps.ts`
- `src/domain/nextSteps/configSteps.ts`
- `src/domain/nextSteps/recordSteps.ts`
- `src/cli/definitions/publishPr.ts`
- `src/cli/definitions/review.ts`
- `src/cli/definitions/init.ts`
- `src/cli/definitions/agent.ts`
- `src/cli/definitions/schema.ts`
- `src/cli/definitions/records.ts`
- `src/cli/definitions/recordsExplain.ts`
- `tests/fixtures/nextSteps/coverageCases.ts`

### Optional files that may be edited

- `src/app/recordsStatus.ts`
- `src/app/recordsSync.ts`
- `src/app/reviewCompliance.ts`
- `tests/unit/nextSteps/approvalMarks.test.ts`
- `tests/unit/nextSteps/findingSteps.test.ts`
- `tests/integration/recordsJsonContracts.test.ts`
- `tests/integration/recordsStatusBranch.test.ts`
- `tests/integration/recordsSync.test.ts`
- `tests/integration/recordsExplain.test.ts`
- `tests/integration/reviewComplianceCommand.test.ts`
- `tests/integration/reviewCommandsJson.test.ts`
- `tests/integration/everyCommandJson.test.ts`
- `tests/integration/groupCommandsJson.test.ts`
- `tests/integration/agentGroupJson.test.ts`
- `tests/integration/confirmPruneProviders.test.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`

### Boundary contracts

Producers: src/domain/nextSteps/findingSteps.ts, configSteps.ts and recordSteps.ts. Consumers: the twelve commands' answers and their text, and later the inbox. Contract: the steps follow the coverage file and name a run through `stepRef`; a records step that only git can take has `argv` null; the records status answer carries `next` and no longer `remedy`.

### Test strategy

- a compliance review with a finding answers exactly phax finding list <run> — medium · smoke · the answer of phax review-compliance --json · in-phase · ac-review-compliance
- init answers validate, records status without a local branch answers records sync, and records list unconfigured answers records init — medium · smoke · the answers of phax init --yes --json, records status --json and records list --json · in-phase · ac-setup
- every own state of the twelve commands builds the coverage file's steps — small · table · coverage.json through coverageStates.test.ts · in-phase · ac-file-steps-equal
- agent setup providers --yes and publish-pr carry the operator mark — small · table · the §5.24 list · in-phase · ac-approval-marks
- the text of a records status answer names exactly the steps of next — medium · metamorphic · the same call's --json next read by nextStepsText.ts · in-phase · ac-text-same

### Implementation order

1. The per-state builders in the three owners.
2. The outputs, the removal of `remedy`, and the declarations.
3. Each answer's next and its text.
4. The cases and the integration test, then the search for old texts and unused exports.

### Excluded scope

- finding list and its published document: phase-10.
- A phax command that pushes the records: none exists, and none is added.
- Any change to coverage.json.

### Verification

nextStepsSetupAnswers.test.ts and coverageStates.test.ts pass. `phax records status --json-schema` from source lists `next` and no `remedy`.

### Expected handoff content

The builders added per owner. How publish-pr reads the open findings. Every reader of `remedy` updated. Every text changed and the tests and docs updated. Any deviation from the planned file lists, with the reason.

### Commit subject

`feat(cli): answer next from review, publish, setup and records commands`

### Commit body

publish-pr, review-compliance, init, agent probe, agent setup providers, schema upgrade and the records commands now answer next in every state the coverage file gives them: a compliance review with findings points at the finding list, init and schema upgrade at validate, a records branch not fetched at records sync. The records status answer's shell-string remedy is replaced by next.

---

## phase-09 — Acceptance tests of next in the published documents {#phase-09-documents-acceptance}

**Recommended model:** claude-sonnet-5-6
**Recommended effort:** high
**Assignment reason:** A frozen acceptance test can be repaired only by restarting the run, and these tests build approved artifacts and a reviewed run through the CLI: the default model at high effort.
**Acceptance phase:** passed by phase-10
**Acceptance test files:** `tests/integration/nextStepsDocuments.acceptance.test.ts`

Frozen acceptance tests state, through the real CLI, that `plans lint` on an Approved plan points at the run, that `artifact status` on a Draft spec with an open question points at the two ways to decide, and that the four published documents carry `next` under a `$schema` that names their format at release 0.53.0 or later. Each test is marked as expected to fail.

### Detailed instructions

- Write tests/integration/nextStepsDocuments.acceptance.test.ts. Each test runs phax from source through tests/helpers/boundedSpawn.ts, in its own temporary git repository with its own phax.json and phax home. No test reads a real home or the global git config, and none runs a real provider. Read tests/integration/plansInspectionJson.test.ts, decideArtifact.test.ts and findingList.test.ts first, and build each state the way phax writes it: an artifact through `phax artifact new` or a file the existing tests write, an approval through `phax artifact approve`, a run's findings through `phax run` and a fake reviewer.
- The release. Read the release from each document's `$schema`, which has the form `https://docs.phax.run/schemas/<format>/<release>.json`. Require the expected format id, and a release of 0.53.0 or later, compared as three numbers (major, then minor, then patch), never as strings. Do not read the root package.json: a format's stamp in src/schemas/release.ts moves only when the format changes, so once main opens a later release, package.json moves while these four stamps stay at 0.53.0. Today the four stamps are 0.34.0 (artifact-status, plan-overview), 0.43.0 (plan-lint) and 0.44.0 (finding-list), so each release check fails until the passing phase.
- Test 1, ac-specs-plans. An Approved plan that lints without error. `phax plans lint <plan> --json` answers `next` as exactly one step, `argv` [phax, run, --plan, <plan>] with `approval` none, each step with exactly the keys `argv`, `why` and `approval`. It passes once plans lint reads the plan's status and answers its state.
- Test 2, ac-published-docs. A Draft spec with the open question `q-cadence`. `phax artifact status <spec> --json` answers an `artifact-status` document whose `$schema` names the format `artifact-status` at a release of 0.53.0 or later, and whose `next[0]` has `argv` [phax, artifact, decide, <spec>] and `approval` operator. `next[1]` has `argv` null and `approval` operator.
- Test 3, ac-published-docs. The same release check for the three other documents. A Draft plan's `phax plans overview <plan> --json` carries `next` and a `$schema` naming `plan-overview` at 0.53.0 or later. A run whose code review reported a finding answers `phax finding list <run> --json` with `next` and a `$schema` naming `finding-list` at 0.53.0 or later. Test 1's `plans lint` document carries a `$schema` naming `plan-lint` at 0.53.0 or later.
- Test 4, ac-text-same. The text of `phax plans lint <plan>` on the Approved plan names exactly the steps of its `--json` `next`, read with `expectTextNamesSteps` of tests/helpers/nextStepsText.ts.
- Every test compares the output of one repository with itself, so no path, id or date differs. Parse stdout and stderr as `unknown` with local readers. Use `if (x === undefined) throw`, never `!`.
- Mark every test with `it.fails`. Before committing, remove the markers locally, confirm that each test fails on its assertion for the reason its criterion names (no `next` key, or a `$schema` whose release is before 0.53.0), not on setup, an import or a type, and restore the markers. Record each observed failure in the handoff, with what makes each test pass.

### Planned files to create

- `tests/integration/nextStepsDocuments.acceptance.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Boundary contracts

Consumer: an agent or a script that reads the published documents of `artifact status`, `plans lint`, `plans overview` and `finding list`. Producer: those commands. Contract under test: each document carries `next` under a `$schema` naming its format at release 0.53.0 or later, and its steps follow its state.

### Test strategy

- plans lint on an Approved plan that lints clean answers exactly run --plan <plan>, marked none — medium · smoke · the plan-lint document of phax plans lint --json · acceptance · ac-specs-plans
- artifact status on a Draft spec with an open question answers the decide step first, marked operator, at release 0.53.0 or later — medium · smoke · the artifact-status document and its $schema release compared as three numbers with 0.53.0 · acceptance · ac-published-docs
- plan-overview, plan-lint and finding-list documents carry next at release 0.53.0 or later — medium · smoke · each document's keys and its $schema format id and release compared as three numbers with 0.53.0 · acceptance · ac-published-docs
- the text of plans lint names exactly the steps of its --json next — medium · metamorphic · the same call's --json next read by nextStepsText.ts · acceptance · ac-text-same

### Implementation order

1. Read the existing plans, decide and finding list tests and their helpers.
2. Write the four tests unmarked, and see each fail for its stated reason.
3. Mark them as expected to fail, run the file green, and record the observed failures.

### Excluded scope

- Any production code, helper or fixture change.
- The schemas package's own tests: phase-10's in-phase tests.

### Verification

`pnpm test tests/integration/nextStepsDocuments.acceptance.test.ts` is green with every test marked `.fails`. With the markers removed by hand, each fails on its assertion, as the handoff records.

### Expected handoff content

For each test, the observed failure with its markers removed, and what makes it pass. How each state is built. How the release is read and compared. Any deviation from the planned file list, with the reason.

### Commit subject

`test(acceptance): pin next in the four published documents`

### Commit body

Frozen acceptance tests, marked as expected to fail: plans lint on an Approved plan points at the run, artifact status on a Draft spec with an open question points at the two ways to decide, and the artifact-status, plan-lint, plan-overview and finding-list documents carry next under a $schema naming their format at release 0.53.0 or later.

---

## phase-10 — The four published documents carry next at a new release {#phase-10-published-documents}

**Recommended model:** claude-opus-5-6
**Recommended effort:** medium
**Assignment reason:** This phase freezes four published formats and changes them under a new release across phax, the schemas package and its corpus, which no code in the run has done yet: claude-opus-5-6 instead of the default model.

The `artifact-status`, `plan-lint`, `plan-overview` and `finding-list` documents carry a required `next` under a new release of their format, 0.53.0, built from each state's owner. Their older shapes are frozen, the schemas package reads them and lifts them without inventing their next steps, and the text renders the same steps. This phase passes the acceptance tests of tests/integration/nextStepsDocuments.acceptance.test.ts.

### Detailed instructions

- Freeze each current shape before changing it. Create src/schemas/history/artifact-status/0.34.0.ts, src/schemas/history/plan-overview/0.34.0.ts, src/schemas/history/plan-lint/0.43.0.ts and src/schemas/history/finding-list/0.44.0.ts. Each is a self-contained copy of today's shape, `$schema` first, written like src/schemas/history/finding-list/0.40.0.ts: it imports only `effect`, refuses any key it does not name, and exports its schema, type and decoder (for example `ArtifactStatusV0_34_0Schema` and `decodeArtifactStatusV0_34_0`). The operator's lift has put these four paths in `CLOSURE_SRC_PENDING`. If a module needs any other import, stop and say so in the handoff.
- Change the current shapes. In src/schemas/artifactStatusDocument.ts, planLint.ts, planOverview.ts and findingList.ts, add `next`, an array of `NextStep` of src/schemas/nextStep.ts, as a required key, the last of the document. Then run `pnpm exec tsx scripts/schemas-check.ts --write`. It writes each format's packages/schemas/snapshots/<format>/next.schema.json, moves its stamp in src/schemas/release.ts to the running release, 0.53.0, and writes the generated files and the history lock it owns. Never hand-edit a generated file. Run it again without `--write`: it must pass. The frozen acceptance tests read each document's release from its `$schema` and require 0.53.0 or later, never the root package.json's version.
- The schemas package. In packages/schemas/src/formats/commandAnswers.ts, list each frozen shape among its format's `releases`. Each `toLatest` lifts an older document to a type of its own (`LiftedArtifactStatus`, `LiftedPlanLint`, `LiftedPlanOverview`, and the existing `LiftedFindingList`), whose `next` is `UNKNOWN`, never `[]`, since an older document did not say what follows. A 0.40.0 finding list lifts with `next` unknown too. Export the new types from packages/schemas/src/index.ts. Update packages/schemas/README.md where it describes these four formats, by the write-docs skill. Update tests/behaviourCorpus/cases/formats/<format>.json to cover the new `next` path of each next snapshot, tests/unit/schemasPackage/documents.ts with a valid document of each format carrying `next`, and tests/unit/schemasPackage/commandAnswersFormat.test.ts with an older document of each format that parses as its frozen release and lifts with `next` unknown. Search every reader of these documents in the repository (`git grep -n -e 'artifact-status' -e 'plan-lint' -e 'plan-overview' -e 'finding-list' -e 'parseArtifactStatus' -e 'parsePlanLint' -e 'parsePlanOverview' -e 'parseFindingList' src tests examples scripts packages`) and update each one the change breaks, a baseline test included if it says how.
- The states. In src/domain/nextSteps/artifactSteps.ts, add the builders of the `artifact status` states the file gives its own steps: `edited/spec`, `edited/plan`, `older-shape` (`artifact migrate-documents`) and `finished` (`[]`). Its other states are `sameAs` of the revise, approve and stale builders, by identity. In src/domain/nextSteps/planSteps.ts, add `plans lint#clean/draft`, `#clean/approved`, `#errors/headless` (`artifact revise <path> --amendment <amendment>`, with the amendment missing), `#errors/hand-authored` (`[]`), and `plans overview#draft`, `#approved`, `#other` (`[]`) and `#stale` (`sameAs` of `artifact stale#stale`). In src/domain/nextSteps/findingSteps.ts, add `finding list#open/code-review` (one finding fix step per open code review finding, in the list's order), `#open/compliance` (one dismiss and one defer step for all of them, marked operator, with the ids, reason and file missing as the file says), `#fix-lost` (finding fix with `--commit`, the commit and who fixes it missing, one per lost fix) and `#all-settled` (`[]`). When several states apply, concatenate them in the file's order.
- Each command reads what its state depends on. plans lint (src/app/lintPlan.ts) reads the plan's lifecycle status and whether it was authored headless. A loose plan.md outside docs/plans/ is a state the file lacks: answer the steps you judge right and name them in the handoff. plans overview reads the status. artifact status reads whether the artifact was edited since its approval and whether its sidecar has an older shape. finding list reads which fixes are lost. Each command builds the document's `next` through its declaration's `steps`. Declare `answers: withSteps([...])` on artifact status, plans lint, plans overview and finding list, every state of their coverage entries in the file's order. Each text renders the same steps: replace the sentences of src/domain/plan/lintRender.ts, the overview and status renders and the finding list render that name a next step.
- Search the test tree and docs for each changed text and each changed document shape, and update them in this phase, a docs page that shows one of these outputs included. Run `pnpm gen:usage-spec` and `pnpm docs:cli` if a help string changes, and follow the write-docs skill.
- Add the cases to tests/fixtures/nextSteps/coverageCases.ts. Remove the expected-failure markers from tests/integration/nextStepsDocuments.acceptance.test.ts. That is your only change to that file, and it must pass. If a frozen test is wrong, stop and say so in the handoff.
- Before finishing, search for the users of every export this phase adds, moves or stops using.

### Planned files to create

- `src/schemas/history/artifact-status/0.34.0.ts`
- `src/schemas/history/plan-overview/0.34.0.ts`
- `src/schemas/history/plan-lint/0.43.0.ts`
- `src/schemas/history/finding-list/0.44.0.ts`
- `packages/schemas/snapshots/artifact-status/next.schema.json`
- `packages/schemas/snapshots/plan-overview/next.schema.json`
- `packages/schemas/snapshots/plan-lint/next.schema.json`
- `packages/schemas/snapshots/finding-list/next.schema.json`

### Planned files to edit

- `src/schemas/artifactStatusDocument.ts`
- `src/schemas/planLint.ts`
- `src/schemas/planOverview.ts`
- `src/schemas/findingList.ts`
- `src/schemas/release.ts`
- `src/domain/nextSteps/artifactSteps.ts`
- `src/domain/nextSteps/planSteps.ts`
- `src/domain/nextSteps/findingSteps.ts`
- `src/app/lintPlan.ts`
- `src/app/planOverview.ts`
- `src/app/artifactStatus.ts`
- `src/app/findingList.ts`
- `src/cli/definitions/artifactStatus.ts`
- `src/cli/definitions/plansLint.ts`
- `src/cli/definitions/plansOverview.ts`
- `src/cli/definitions/finding.ts`
- `packages/schemas/src/formats/commandAnswers.ts`
- `packages/schemas/src/index.ts`
- `packages/schemas/src/generated/index.ts`
- `packages/schemas/README.md`
- `tests/behaviourCorpus/cases/formats/artifact-status.json`
- `tests/behaviourCorpus/cases/formats/plan-lint.json`
- `tests/behaviourCorpus/cases/formats/plan-overview.json`
- `tests/behaviourCorpus/cases/formats/finding-list.json`
- `tests/unit/schemasPackage/documents.ts`
- `tests/unit/schemasPackage/commandAnswersFormat.test.ts`
- `tests/fixtures/nextSteps/coverageCases.ts`
- `tests/integration/nextStepsDocuments.acceptance.test.ts`

### Optional files that may be edited

- `src/domain/plan/lintRender.ts`
- `packages/schemas/history.lock.json`
- `packages/schemas/releases.json`
- `packages/schemas/shipped-json.json`
- `packages/schemas/build/jsonSchemas.ts`
- `tests/behaviourCorpus/baseline/package-exports.json`
- `tests/behaviourCorpus/baseline/snapshot-digests.json`
- `tests/behaviourCorpus/cases/encode/finding-list.json`
- `tests/unit/schemasPackage/currentShapes.test.ts`
- `tests/unit/schemasPackage/parity.test.ts`
- `tests/unit/schemasPackage/jsonSchemas.test.ts`
- `tests/unit/schemasPackage/exports.test.ts`
- `tests/unit/schemasPackage/documents.test.ts`
- `tests/unit/schemaUrl.test.ts`
- `tests/unit/schemas/findingList.test.ts`
- `tests/unit/cli/findingList.test.ts`
- `tests/unit/cli/plansInspectionContracts.test.ts`
- `tests/type/schemasPackage.ts`
- `tests/integration/findingList.test.ts`
- `tests/integration/plansInspectionJson.test.ts`
- `tests/integration/persistedProducer.test.ts`
- `tests/integration/everyCommandJson.test.ts`
- `tests/fixtures/findings/findingRunRepo.ts`
- `tests/fixtures/findings/fateRunRepo.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`

### Boundary contracts

Producers: the four commands and their current schemas, and `@lbdremy/phax-schemas`. Consumers: agents, scripts and the Claude Code mod that read these documents. Contract: each document carries `next` as a required key under a `$schema` naming its format at release 0.53.0, the release whose stamp the change moves; an older document parses as its frozen release and lifts with `next` unknown, never `[]`.

### Test strategy

- an older document of each format parses as its frozen release and lifts with next unknown, never the empty list — small · table · the frozen release modules and the Lifted types · in-phase · ac-published-docs
- a document of each format round-trips through its current schema with next, and is refused without it — small · property · the decoder's round-trip and typed refusal on a fixed fast-check seed · in-phase
- every own state of artifact status, plans lint, plans overview and finding list builds the coverage file's steps — small · table · coverage.json through coverageStates.test.ts · in-phase · ac-file-steps-equal
- the behaviour corpus covers each next snapshot path by path — small · example · the corpus coverage check · in-phase

### Implementation order

1. Freeze the four current shapes under src/schemas/history/.
2. Add next to the current schemas, then run scripts/schemas-check.ts with and without --write.
3. The schemas package releases, lifts, exports, README, corpus and tests.
4. The states in the three owners, the commands' reading, declarations, next and text.
5. Every reader the search finds, the cases, the acceptance markers removed, then the search for unused exports.

### Excluded scope

- Any other format, run-list included.
- Any edit to tests/unit/architecturalGuards*.test.ts: the operator's lift is merged before the run.
- Any change to coverage.json.

### Verification

nextStepsDocuments.acceptance.test.ts passes with its markers removed. `pnpm exec tsx scripts/schemas-check.ts` passes without `--write`. The four stamps in src/schemas/release.ts read 0.53.0. The four frozen modules import only `effect`.

### Expected handoff content

The names exported by the four frozen modules, for the operator's restore. The Lifted types and their `next`. Every generated and baseline file the script or a test changed. Every reader updated. The states added per owner, and what a loose plan answers. Any deviation from the planned file lists, with the reason.

### Commit subject

`feat(schemas): carry next in the four published command documents`

### Commit body

The artifact-status, plan-lint, plan-overview and finding-list documents now carry a required next under their 0.53.0 release, built from each state's owner: a Draft spec with open questions points at the two ways to decide, an Approved plan that lints clean at the run, a finding list at the fix of each open finding. Their older shapes are frozen, and the schemas package reads them and lifts them with their next steps unknown, never empty.

---

## phase-11 — Acceptance tests of the commands that suggest nothing {#phase-11-catalogue-acceptance}

**Recommended model:** claude-sonnet-5-6
**Recommended effort:** high
**Assignment reason:** A frozen acceptance test can be repaired only by restarting the run, and this one reads every command's published output schema against the coverage file: the default model at high effort.
**Acceptance phase:** passed by phase-12
**Acceptance test files:** `tests/integration/nextStepsCatalogue.acceptance.test.ts`

Frozen acceptance tests state, through the real CLI, that `phax validate --json` answers no `next` and that the catalogue names `validate` with its reason. They state that every command carries `next` in its published answer exactly when the coverage file gives one of its answers a step, and is otherwise in the catalogue's list of commands that suggest nothing. Each test is marked as expected to fail.

### Detailed instructions

- Write tests/integration/nextStepsCatalogue.acceptance.test.ts. Each test runs phax from source through tests/helpers/boundedSpawn.ts, in its own temporary repository and phax home, reading no real home or global git config.
- Test 1, ac-none. In a repository with a valid phax.json, `phax validate --json` answers a value with no `next` key. `phax --json-schema` prints a catalogue whose root key `withoutNext` is an array of `{ command, reason }`, and which holds `{ command: ["validate"], reason }` with a non-empty reason.
- Test 2, ac-file-next-iff-steps. Read tests/fixtures/nextSteps/coverage.json and the catalogue that `phax --json-schema` prints. A command has a step when one of its entry's answers has a non-empty `next`, a `sameAs` resolved. For each command of the catalogue, its output carries `next` exactly when the command has a step, and the command is in `withoutNext` exactly when it has none. A command's output carries `next` when its output JSON Schema, after resolving each `$ref` into the catalogue's `$defs`, lists a property `next` at its root, in one member of a root `anyOf` or `oneOf`, or in one member of the `outcome` property's union (run, resume, do). The test names each command on the wrong side.
- Test 3. Every entry of `withoutNext` names a command of the catalogue, once, in the catalogue's order.
- Parse the catalogue and the answers as `unknown` with local readers, so that the file compiles before and after the passing phase. Use `if (x === undefined) throw`, never `!`.
- Mark every test with `it.fails`. Before committing, remove the markers locally, confirm that each test fails on its assertion for the reason its criterion names (the catalogue has no `withoutNext`), not on setup, an import or a type, and restore them. If test 2 also names a command whose output carries `next` against the file, record it in the handoff: the passing phase corrects the code. Record each observed failure, and what makes each test pass.

### Planned files to create

- `tests/integration/nextStepsCatalogue.acceptance.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Boundary contracts

Consumer: an agent author reading `phax --json-schema`. Producer: the contracts catalogue. Contract under test: `withoutNext` names each command that suggests nothing with its reason, and every other command publishes `next` in its answer, exactly as the coverage file states.

### Test strategy

- validate answers no next key, and the catalogue names validate with its reason — medium · smoke · the answer of phax validate --json and the catalogue of phax --json-schema · acceptance · ac-none
- each command publishes next exactly when the coverage file gives it a step, and is otherwise in withoutNext — medium · table · coverage.json against the catalogue of phax --json-schema · acceptance · ac-file-next-iff-steps
- withoutNext names catalogue commands only, each once, in catalogue order — medium · example · the catalogue's command list · acceptance · ac-none

### Implementation order

1. Read the catalogue's shape and the coverage file's reader of phase-01.
2. Write the three tests unmarked, and see each fail for its stated reason.
3. Mark them as expected to fail, run the file green, and record the observed failures.

### Excluded scope

- Any production code, helper or fixture change.

### Verification

`pnpm test tests/integration/nextStepsCatalogue.acceptance.test.ts` is green with every test marked `.fails`. With the markers removed by hand, each fails on its assertion, as the handoff records.

### Expected handoff content

For each test, the observed failure with its markers removed, and what makes it pass. Any command test 2 names beyond the missing list. Any deviation from the planned file list, with the reason.

### Commit subject

`test(acceptance): pin the catalogue's list of commands that suggest nothing`

### Commit body

Frozen acceptance tests, marked as expected to fail: validate answers no next and the catalogue names it with its reason, and every command publishes next exactly when the coverage file gives it a step, the others listed in withoutNext.

---

## phase-12 — Publish the commands that suggest nothing and require every declaration {#phase-12-without-next}

**Recommended model:** claude-sonnet-5-6
**Recommended effort:** medium

Every command definition declares its answers, with its states or with the reason it suggests nothing, and the compiler requires it. `phax --json-schema` publishes `withoutNext`. The coverage harness holds every command and every state of the file. This phase passes the acceptance tests of tests/integration/nextStepsCatalogue.acceptance.test.ts.

### Detailed instructions

- Declare `answers: withoutSteps(reason)` on every command of which no answer in the coverage file has a step: validate, enter, shell, path, open, ls, cost backfill, review-handoff, finding post, brief, architecture, report, completions, agent models, agent resolve, security status, skills install, artifact abandon, artifact complete, artifact schema, artifact migrate-approvals and plans overlap. Take the list from the file, not from this sentence, and name any difference in the handoff. Take the reason's meaning from the answer's `because`, written as one sentence by the write-docs skill. None of these answers carries `next`.
- Make `answers` required in src/cli/commandLibrary/contract/command.ts, as `exits` and `next` are, and fix each definition the compiler names. Update the command library's conformance programs and the tests that define commands (`git grep -n 'exits:' src/cli/commandLibrary tests/unit/commandLibrary`).
- In src/cli/commandLibrary/contract/catalogue.ts, publish `withoutNext` at the catalogue's root: an array of `{ command, reason }`, the command as its words, in catalogue order, built from the `withoutSteps` declarations. Follow how the first plan published `terminal`. Extend tests/unit/commandLibrary/commander/catalogue.test.ts: a command declares `withSteps` exactly when its output schema carries `next`, and `withoutSteps` exactly when it is in `withoutNext`, so the two sets are disjoint and cover every command.
- Make the coverage harness exact in tests/unit/nextSteps/coverageStates.test.ts. Every command of the catalogue declares `answers`. A command declares `withSteps` exactly when one of its coverage answers has a step. A `withSteps` command's ids equal its entry's answer ids, in the file's order. Every own state of the file has exactly one case in tests/fixtures/nextSteps/coverageCases.ts. Add any case still missing. If a state of the file has no builder, stop and say so in the handoff.
- Run `pnpm gen:usage-spec` and `pnpm docs:cli` if the catalogue's change reaches a generated file.
- Remove the expected-failure markers from tests/integration/nextStepsCatalogue.acceptance.test.ts. That is your only change to that file, and it must pass. If a frozen test is wrong, stop and say so in the handoff.
- Before finishing, search for the users of every export this phase adds, moves or stops using.

### Planned files to create

- (none)

### Planned files to edit

- `src/cli/commandLibrary/contract/command.ts`
- `src/cli/commandLibrary/contract/catalogue.ts`
- `src/cli/definitions/validate.ts`
- `src/cli/definitions/sessions.ts`
- `src/cli/definitions/path.ts`
- `src/cli/definitions/ls.ts`
- `src/cli/definitions/cost.ts`
- `src/cli/definitions/review.ts`
- `src/cli/definitions/finding.ts`
- `src/cli/definitions/brief.ts`
- `src/cli/definitions/architecture.ts`
- `src/cli/definitions/report.ts`
- `src/cli/definitions/completions.ts`
- `src/cli/definitions/agent.ts`
- `src/cli/definitions/security.ts`
- `src/cli/definitions/skills.ts`
- `src/cli/definitions/artifactTransitions.ts`
- `src/cli/definitions/artifactSchema.ts`
- `src/cli/definitions/artifactMigrations.ts`
- `src/cli/definitions/plansOverlap.ts`
- `tests/unit/commandLibrary/commander/catalogue.test.ts`
- `tests/unit/nextSteps/coverageStates.test.ts`
- `tests/fixtures/nextSteps/coverageCases.ts`
- `tests/integration/nextStepsCatalogue.acceptance.test.ts`

### Optional files that may be edited

- `src/cli/commandLibrary/contract/index.ts`
- `src/cli/commandLibrary/contract/define.ts`
- `src/cli/commandLibrary/contract/conformance/cases.ts`
- `src/cli/commandLibrary/contract/conformance/suite.ts`
- `src/cli/definitions/program.ts`
- `src/cli/definitions/artifact.ts`
- `src/cli/definitions/artifactDecide.ts`
- `src/cli/definitions/artifactNew.ts`
- `src/cli/definitions/artifactRevise.ts`
- `src/cli/definitions/artifactStatus.ts`
- `src/cli/definitions/adjustPlan.ts`
- `src/cli/definitions/run.ts`
- `src/cli/definitions/resume.ts`
- `src/cli/definitions/do.ts`
- `src/cli/definitions/resetPhase.ts`
- `src/cli/definitions/sessionInfo.ts`
- `src/cli/definitions/unlock.ts`
- `src/cli/definitions/archive.ts`
- `src/cli/definitions/prune.ts`
- `src/cli/definitions/handoff.ts`
- `src/cli/definitions/publishPr.ts`
- `src/cli/definitions/init.ts`
- `src/cli/definitions/schema.ts`
- `src/cli/definitions/records.ts`
- `src/cli/definitions/recordsExplain.ts`
- `src/cli/definitions/plansLint.ts`
- `src/cli/definitions/plansOverview.ts`
- `src/cli/definitions/plansStatus.ts`
- `src/cli/definitions/plansEstimate.ts`
- `tests/unit/commandLibrary/commander/json.test.ts`
- `tests/unit/commandLibrary/commander/lifecycleGains.test.ts`
- `tests/unit/commandLibrary/commander/programGains.test.ts`
- `tests/unit/commandLibrary/commander/runSessionGains.test.ts`
- `tests/unit/commandLibrary/commander/policies.test.ts`
- `tests/unit/cli/runnerCommandContracts.test.ts`
- `tests/integration/everyCommandJson.test.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`

### Boundary contracts

Producer: every command definition, through its required `answers` declaration, and the catalogue. Consumers: an agent author reading `phax --json-schema`, and the coverage harness. Contract: every command either declares its states, and its answer carries `next`, or declares why it suggests nothing, and is listed once in `withoutNext`; the compiler refuses a definition that does neither.

### Test strategy

- a command declares withSteps exactly when its output carries next, and withoutSteps exactly when it is in withoutNext — small · table · catalogue(phaxProgram) and each definition's answers · in-phase · ac-file-next-iff-steps
- every command and every own state of the coverage file has its declared builder and its case, and builds the file's steps — small · table · coverage.json through the exact coverageStates.test.ts · in-phase · ac-file-steps-equal
- every command that suggests nothing has a non-empty reason in withoutNext — small · table · the commands of coverage.json whose answers have no step · in-phase · ac-none

### Implementation order

1. withoutSteps on every command that suggests nothing.
2. `answers` required, and every definition the compiler names.
3. withoutNext in the catalogue, and the catalogue test.
4. The exact harness and any missing case.
5. The acceptance markers removed, then the search for unused exports.

### Excluded scope

- Any change to coverage.json or refusals.json.
- The docs: phase-13.

### Verification

nextStepsCatalogue.acceptance.test.ts passes with its markers removed. `pnpm typecheck` fails when a definition's `answers` is removed: check once, then restore. coverageStates.test.ts passes its exact checks.

### Expected handoff content

The commands declared `withoutSteps`, with their reasons, and any difference from the file. The definitions the compiler named and how each was fixed. The catalogue's `withoutNext` shape. Any state without a builder, stated and not acted on. Any deviation from the planned file lists, with the reason.

### Commit subject

`feat(cli): publish the commands that suggest nothing and require every declaration`

### Commit body

Every command now declares its answers, either the states it suggests steps in or why it suggests nothing, and the compiler requires it like its exit codes. phax --json-schema lists the commands that suggest nothing in withoutNext, each with its reason, and the coverage harness holds every command and state of the coverage file.

---

## phase-13 — Document next in every answer and the 0.53.0 upgrade {#phase-13-docs}

**Recommended model:** claude-sonnet-5-6
**Recommended effort:** medium

An agent author learns from docs/json-output.md which answers carry `next`, how a state's steps are the same whichever command reports it, what `withoutNext` lists, and how the four published documents changed. docs/upgrading.md's 0.53.0 section names everything a script must change.

### Detailed instructions

- Rewrite the paragraphs of docs/json-output.md that this plan touches, by the write-docs skill, rewriting each touched paragraph whole. Cover these points. `next` appears on the answer of every command that has a state with a step, always present, with `[]` meaning that phax suggests no command in that state. The commands that suggest nothing carry no `next`, and `phax --json-schema` lists them in `withoutNext` with their reasons. One state gives the same steps whichever command reports it (a paused run through `resume` and `session-info`). Several states of one command add up in a fixed order. A step that runs from another directory has `argv` null and names the directory. The four published documents carry `next` at a new release, and an older document read through `@lbdremy/phax-schemas` lifts with its next steps unknown. Replace the sentence of the first plan that said the other answers would gain `next` in a later release. Keep §11's example, `phax artifact approve docs/specs/2611011200-garden-sync.md --by operator --json 2> >(jq -c 'select(.kind == "error") | .next[0] | {argv, approval}')`, with its output, and add one example of an answer's `next`, such as `phax plans lint <plan> --json | jq -c '.next'` on an Approved plan.
- Extend the 0.53.0 section of docs/upgrading.md. List the answers that gain `next`, by command. List the four documents `artifact-status`, `finding-list`, `plan-lint` and `plan-overview` at their new release, and say what a script that refuses unknown keys must do. Add the catalogue's `withoutNext`, the removal of the records status answer's `remedy` in favour of `next`, the output split of artifact abandon and complete, and the cost-backfill sentences of `plans estimate` that are now steps. Write each change as what changed and what a script must do, and nothing else.
- Check every other page that names these answers' old texts or keys (`git grep -n -e 'remedy' -e 'phax cost backfill' -e 'withoutNext' -e 'artifact-status' -e 'plan-lint' -e 'plan-overview' -e 'finding-list' docs README.md`), excluding docs/specs, docs/plans, docs/briefs and docs/releases, and update each page that the family phases did not. Do not edit NEXT_STEPS.md.
- Run `pnpm site:build` locally if the docs site's links need checking: it is one of the terminal gate steps.

### Planned files to create

- (none)

### Planned files to edit

- `docs/json-output.md`
- `docs/upgrading.md`

### Optional files that may be edited

- `README.md`
- `docs/findings.md`
- `docs/cli/reference.md`
- `phax.usage.kdl`

### Test strategy

- (none)

### Implementation order

1. docs/json-output.md.
2. docs/upgrading.md's 0.53.0 section.
3. The other pages the search finds.

### Excluded scope

- NEXT_STEPS.md, docs/specs, docs/plans, docs/briefs and docs/releases.
- Any code or test change.

### Verification

The terminal gate steps build the site with the changed pages. The `plans lint` example, run against an Approved plan in a scratch repository, prints the step the page shows.

### Expected handoff content

The sections rewritten in each page, and the other pages the search updated. Whether the examples were run, and their output. Any deviation from the planned file lists, with the reason.

### Commit subject

`docs: document next in every answer and the 0.53.0 upgrade`

### Commit body

json-output.md explains which answers carry next, that a state gives the same steps whichever command reports it, what withoutNext lists, and how the four published documents changed. upgrading.md's 0.53.0 section names the answers that gain next, the new releases of the four documents, withoutNext and the removed records status remedy.
