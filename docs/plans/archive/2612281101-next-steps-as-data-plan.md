---
status: Completed
source-spec: docs/specs/2612221348-next-steps-as-data.md
completes-spec: false
approved:
  date: 2026-12-28
  baseline: 8f8c298
---
# Next steps shape and refusals

The first of the two plans of the spec next-steps-as-data. It gives phax one data shape for a suggested command, `{ argv, why, approval }`, and renders every text that names a next step from it. It puts `next` on every error line, and a `$schema` on every message line (q-schema `all-lines`). Each command's `--json-schema` entry says whether the command hands the terminal to a session (q-terminal `contract`). It turns every remedy and follow-up that names a phax command into steps, in every command family (q-scope `every-command`), and writes the refusals file tests/fixtures/nextSteps/refusals.json, which replaces the coverage file's `suggestedByRefusals`. It also carries the answers the spec names one by one: the paused, stopped and review_open outcomes of `run`, `resume` and `do` with resume-instructions.md, `artifact decide`, `review-code --headless`, and `finding fix` with its missing-trailer warning.

The states this plan builds already match tests/fixtures/nextSteps/coverage.json, because the second plan reuses them. That file is the oracle. No phase edits it, except phase-12, which removes `suggestedByRefusals`. A phase that disagrees with the file stops and says so in its handoff.

Criteria of §8 this plan covers: ac-error-remedy, ac-error-empty, ac-followup, ac-paused-network, ac-paused-acceptance, ac-approval-marks, ac-approval-text, ac-no-placeholder, ac-stopped, ac-review-open, ac-decide-approve, ac-decide-approve-operator, ac-runnable, ac-text-same, ac-instructions-same, ac-contract, ac-review-findings, ac-review-session-closed, ac-review-empty, ac-review-open-findings, ac-fix-commit-untrailered, ac-fix-commit-phax-made, ac-fix-commit-open-findings, ac-fix-commit-publish, ac-fix-commit-on-base, ac-dead-step and ac-refusals-file. Criteria the second plan covers: ac-specs-plans, ac-approve-plan, ac-published-docs, ac-prune-dry-run, ac-one-owner, ac-review-compliance, ac-handoff-add, ac-setup, ac-none, ac-file-one-entry, ac-file-next-iff-steps, ac-file-steps-equal, ac-file-answer-exclusive and ac-file-never-suggested. Between the two releases, an answer that has no `next` yet has no such key. It never answers `[]`, which would claim that nothing follows. An error line always carries `next` (§5.5).

Guard lifts. Following the guard-lifts skill, the operator merges these on main before `phax run`, in tests/unit/architecturalGuards.test.ts. (1) The closure: `const CLOSURE_SRC_PENDING = ["src/schemas/messageLine.ts", "src/schemas/nextStep.ts"];`, with the closure expectation filtering out `CLOSURE_SRC_PENDING` before comparing with `CLOSURE_SRC_ALLOWLIST`. Phase-01 keeps both modules importing only `effect`, `./schemaUrl.js` and each other, so no other module enters the closure. (2) The new format id `message-line` as pending in `BRIDGE_ONLY_DECODERS`: `type BridgePendingFormat = "message-line"`, `BRIDGE_ONLY_PENDING = ["message-line"]`, the map typed over `Exclude<FormatId, BridgePendingFormat>`, and the per-format loop's `continue`. The restore after the merge adds the file decoder that phase-01 names in its handoff (`decodeMessageLineFile`) to `BRIDGE_ONLY_DECODERS`, and moves both modules into `CLOSURE_SRC_ALLOWLIST`. No phase edits a protected path. No phase needs a new disable directive, a knip baseline entry or a phax.json change. Before the run, the operator also checks that the coverage file's `cli` key still names the catalogue on main, and updates the file on main if the catalogue changed. No phase writes a `.claude/` file, so the run needs no `--allow-skill-edits`.

## Gate profile

`standard`

## Required commands

- `pnpm gen:usage-spec`
- `pnpm docs:cli`
- `pnpm exec tsx`
- `git grep`

Every required command is already in `security.agentCommands` of phax.json (`pnpm gen:usage-spec`, `pnpm docs:cli`, `pnpm exec tsx` for `scripts/schemas-check.ts`, and `git grep`). The `standard` gate profile covers the rest, so phax.json needs no change before the run.

## Technical arbitrations

- Where a step is built. The shape is defined once, as the Effect Schema `NextStep` in src/schemas/nextStep.ts: `{ argv: ["phax", ...string[]] | null, why: non-empty string, approval: "operator" | "none" }`. Domain code builds values of its type with src/domain/nextSteps/step.ts and renders them with src/domain/nextSteps/render.ts. Each state has one builder. The run's pauses, stops and review are built in src/domain/whatsNext.ts, whose `{ title, detail, command }` step is replaced by the new shape: a title becomes the `why`, a detail that names no command joins the headline, and a detail that names a phax command becomes a step of its own. The approve, decide and reopen variants are built in src/domain/nextSteps/artifactSteps.ts. The code review's finding and session steps and the follow-ups of `finding fix` are built in src/domain/nextSteps/findingSteps.ts. A refusal's steps are built from the error's fields and the call's decoded input by a domain builder, and the error's own `message` renders its help sentence from the same builder. A step is never parsed back out of a sentence. Loss accepted: the `next` entry of a refusal sits in the CLI definition that declares the error, not beside the error class, so a reader of src/domain/errors.ts does not see which steps an error gives.
- How a refusal carries its steps. The command library's `CommandDef` gains `next`, keyed by error tag like `texts`, with `(error, input) => ReadonlyArray<NextStep>` per tag, and exports a `noSteps` marker for an error that has none. An absent entry means that nobody has looked at that error yet. Until phase-12, the runner writes `[]` for an absent entry. Phase-12 makes the map required for every tag, like `exits`, so the compiler notices a new declared error that says nothing. A wrapper error built in the CLI from a use case's failure (the session command errors of src/cli/definitions/shared.ts, the run errors of src/cli/definitions/runOutcome.ts) carries its steps in an own field `next`. The runner lifts that field out of `fields` into the error line's `next`, as it already lifts `written`, so `fields` stays as it is. `failWithFollowUps` takes follow-ups as `{ text, next }`: the error line's `next` holds the cause's steps, then each follow-up's steps, and `fields.followUps` keeps the text. Loss accepted: until phase-12 only the refusals-file test, not the compiler, notices an error that nobody looked at.
- What stays in the sentence. `fields.message` keeps its sentence, and the command named in it is rendered from the step with the same shell quoting, so the step stays the only source. Without `--json`, the text form writes the error's problem lines without the `help:` line that the steps replace, then the rendered steps. An error whose message names a step therefore exposes its problem lines on their own, for the definition's `texts`. Loss accepted: on such a refusal, the text a person reads and `fields.message` are no longer the same string.
- The refusals file. tests/fixtures/nextSteps/refusals.json holds `cli` (the release whose catalogue it covers, 0.53.0), `shared` and `commands`. A `shared` entry has an `id` and an `error`, and gives that error's situations once for every command that declares it, for example the confirmation refusal or an invalid configuration. A `commands` entry names a command and lists its declared errors. Each error has either `situations` or a `sameAs` of the form `shared#<id>`. A situation has an `id` and a `when`, then either `next` (steps in the coverage file's step shape: `argv` with `{value}` slots, `missing`, `approval`, `why`) with `because` null, or `next: []` with its `because`. One error with several situations lists each of them. The file holds declarations only, never a total. The test in tests/unit/nextSteps/refusalsFile.test.ts holds the code to it in both directions. Every entry names a command and a declared error of the built catalogue. The code declares a `next` entry for exactly the pairs the file lists, and the `noSteps` marker exactly where every situation has a `because`. Each situation that has steps has a case in tests/fixtures/nextSteps/refusalCases.ts, and the steps the code builds for that case equal the file's. From phase-12 on, every pair of the catalogue has an entry. Loss accepted: a `because` situation is checked through the marker, not by building its error.
- The directory of a step. A non-null `argv` runs as is from the directory where the command ran. A path in an `argv` is the path as the caller gave it, or, for a path phax found itself, that path relative to the caller's directory. When a call runs inside a phase worktree, any step whose command the phase guard refuses there (`PHASE_GUARD_CLASSIFICATION` in src/domain/security/phaseGuard.ts) is written with `argv` null, and its `why` says to run the rendered command from the main checkout. This is src/domain/nextSteps/caller.ts, applied by the runner to every error line's `next`. The step never gains the `cwd` that the review-stop document carries. Loss accepted: an agent inside a phase worktree composes such a command from the sentence.
- The message-line format. The five lines share one format id, `message-line`, born with `$schema` at 0.53.0, as one union discriminated by `kind`. `$schema` is the first key of every line. The schemas package gains one format module, a `next` snapshot, a parse function and a behaviour-corpus case file. The catalogue's `messages` give `$schema` as a constant of the current URL. Phase-02 updates every test and tool that reads stderr lines (`git grep` across tests/, examples/ and scripts/). Loss accepted: a reader cannot tell the kinds apart by their URL, only by `kind`.
- The interrupt notes (exit 130) stay text and gain no step. An interrupted call writes no answer and no error line, so a step would need a new carrier. This is the smaller change. Loss accepted: an agent that reads an interrupted call's stderr still reads the resume command as prose.
- q-terminal, as the contract. Every catalogue entry gains a required `terminal: boolean`. It is true when some call of the command hands the terminal to a session: a command that declares `handsOver`, or one that declares the new `terminal: true` in its definition, such as an interactive `artifact decide`. The step stays `{ argv, why, approval }`. Loss accepted: an agent looks the command up in the catalogue before it knows whether it may run the step.
- The approval mark is set explicitly by each builder, never inferred from the words of `argv`, because a `resume <run> --yes` that closes a review stop and a plain resume share their words. A table test pins the §5.24 list. Loss accepted: a new builder can mark a step wrongly until a test covers its state.
- The answers this plan touches. The paused, stopped, review_open and already-in-review outcomes of `run`, `resume` and `do`. The `artifact decide` answer, in all three of its coverage states. The `review-code --headless` answer. The `finding fix` answer, and with it the `finding dismiss` and `finding defer` answers, which share its output schema `FindingFixOutput` and whose states are `sameAs` those of `finding fix` in the coverage file. The dry-run and preview outcomes, the published documents and every other answer gain no `next` key here. Loss accepted: `phax run --dry-run --json` suggests nothing as data until the second plan.
- A pause whose protected paths changed while another gate step also failed is a state the coverage file does not list. Its steps are those of `paused:gates-exhausted/protected-paths`, followed by the failed step's own steps that are not already there. A phase reset is never offered, as today. The phase that builds it names the order in its handoff. Loss accepted: plan 2's coverage test does not hold this composed state.
- The run status's persisted `details.resumeCommand` (src/domain/reducer.ts) stays a shell string. It is part of the run-status format, not of an answer this spec names, and changing it is a persisted format change of its own. Loss accepted: one shell string remains in data phax writes.

## Arbitrated questions

### q-stopped-reset — The review-stop document's `commands.reset` is `phax reset-phase <run> <phase>` with no `--yes`, while the coverage file's `run#stopped` gives `phax reset-phase <run> <phase> --yes` (marked `operator`). Which argv does the stopped outcome's reset step carry, given that ac-stopped asks for the review-stop's argv?

- file-wins — Follow the coverage file and §5.24: the reset step is `["phax","reset-phase",<run>,<phase>,"--yes"]`, marked operator. The acceptance test of ac-stopped compares the close and enter-phase argv exactly, and the reset argv as the review-stop's plus `--yes`. — abandons: The literal reading of §5.8 and ac-stopped for the reset step: its argv differs from review-stop.json by one word.
- stop-wins — Follow §5.8 literally: the reset step is the review-stop's argv without `--yes`, and the operator changes `run#stopped` in the coverage file on main before the run. — abandons: A runnable reset step: run as is without a terminal, or under `--json`, it is refused for want of `--yes`, so an agent that has the operator's agreement still has to edit the command. It also means editing the oracle.

Recommendation: file-wins — §5.24 itself lists `reset-phase <run> <phase> --yes` as the operator-marked step, and §10 says the coverage file wins where it differs. The operator mark already makes an agent ask first, so the `--yes` costs no safety, and the step stays runnable once the person agrees.

Decision: file-wins — by operator (Rémy Loubradou), 2026-12-28
Why: §5.24 itself lists `reset-phase <run> <phase> --yes` as the operator-marked step, and §10 says the coverage file wins where it differs. The operator mark already makes an agent ask first, so the `--yes` costs no safety, and the step stays runnable once the person agrees. Advocate: The strongest case for stop-wins: §5.8 and ac-stopped ask for the review-stop document's own argv, so following them literally gives one source for the stop's commands, and no reader ever sees two reset commands for the same stop that differ by a word. Principles: C1, C5. Reversibility: cheap. Revised: none. Phase: phase-07.

### q-cut — This plan takes 13 phases in one run, with a review stop after the first refusal family. Is it run as one plan, or cut in two?

- one-run — One run of 13 phases, with the stop at phase-05 to review the refusal pattern before three later phases repeat it. — abandons: A short run: a fault found late, for example a frozen acceptance test that is wrong, costs a restart of a long run.
- two-runs — Cut after phase-07: this plan ends with the shape, the runner, the artifact family and the run outcomes, and a plan 1b takes the run-family refusals, review and finding, the other families, the completeness of the refusals file and the docs. — abandons: One release state: until plan 1b merges, main holds error lines whose `next: []` claims that nothing follows for every family not yet looked at, and an extra plan needs its own approval.

Recommendation: one-run — Each phase is one coherent commit and the gate judges it. The stop at phase-05 catches a wrong pattern before it is repeated, and a paused run resumes without losing its phases. Cutting in two leaves main with `next: []` lines that claim nothing follows, which is the very meaning q-scope protects.

Decision: one-run — by operator (Rémy Loubradou), 2026-12-28
Why: Each phase is one coherent commit and the gate judges it. The stop at phase-05 catches a wrong pattern before it is repeated, and a paused run resumes without losing its phases. Cutting in two leaves main with `next: []` lines that claim nothing follows, which is the very meaning q-scope protects. Advocate: The strongest case for two-runs: with three frozen acceptance tests in a run of 13 phases, one wrong test found late costs a restart that loses many phases, while a cut after phase-07 would secure the shape, the runner and the run outcomes on main first. Principles: P2, C3. Reversibility: cheap. Revised: none. Phase: phase-05.

## Decision log

- 2026-12-28 q-stopped-reset decided file-wins — operator (Rémy Loubradou)
- 2026-12-28 q-cut decided one-run — operator (Rémy Loubradou)

---

## phase-01 — The next-step shape and the message-line format {#phase-01-next-step-shape}

**Recommended model:** claude-opus-5-6
**Recommended effort:** medium
**Assignment reason:** This phase designs the shape every later phase builds and renders, and registers a new format across the schemas package, which no code in the repository shows yet for a stderr line: claude-opus-5-6 instead of the default model.

phax has one data shape for a suggested command, `{ argv, why, approval }`, defined once as an Effect Schema, and one renderer that writes an argv for a shell, quoting a word only where a shell needs it. Every message line has a published format, `message-line`, born with `$schema` at 0.53.0, which the schemas package exports. The retry commands of a failed session are already written by the new renderer.

### Detailed instructions

- Create src/schemas/nextStep.ts: `export const NextStep = Schema.Struct({ argv: Schema.NullOr(<a tuple whose first element is Schema.Literal("phax") followed by any number of Schema.String>), why: <a non-empty string with no leading or trailing whitespace>, approval: Schema.Literals(["operator", "none"]) })`, with `export type NextStep = typeof NextStep.Type` and `export type Approval = NextStep["approval"]`. Every key is required, with no optional field. The module imports only `effect`.
- Create src/schemas/messageLine.ts: the five message lines as one `Schema.Union` discriminated by `kind`, each a struct whose first key is `$schema` (the `message-line` URL field, written the way the other formats born with `$schema` write theirs, for example src/schemas/planAudit.ts), then the keys in the order src/cli/commandLibrary/contract/messages.ts writes them today. `note`: `kind`, `text`. `written`: `kind`, `path`, `format` (string or null), `digest`. `error`: `kind`, `error`, `exit`, `fields` (an object), `next` (an array of `NextStep`), `written` (an array of written records). `refused`: `kind`, `source` (one of args, flags, env, stdin, command), `path` (an array of strings and integers), `expected`, `text`, `exit`. `defect`: `kind`, `text`, `exit`. Add a file decoder named `decodeMessageLineFile` and the current-shape decoder that the other formats have. The module imports only `effect`, `./schemaUrl.js` and `./nextStep.js`. If it needs any other src/ module, stop and say so in the handoff, because the operator's closure lift names only these two modules.
- Register the format the way the plan-audit-report run did. Follow `plan-audit-report` as the template, and `do-request` where it shows a newer convention. Search every registry with `git grep -n 'plan-audit-report'`. In src/schemas/schemaUrl.ts, append `"message-line"` to `FORMAT_IDS` and to `SCHEMA_BORN_FORMAT_IDS`, extending their doc comments (the message lines of spec next-steps-as-data, born at 0.53.0). In src/schemas/release.ts, add `"message-line": "0.53.0"` to `CURRENT_STAMPS`. Add the parse function and JSON Schema to the schemas package (a new packages/schemas/src/formats/messageLine.ts, exported from packages/schemas/src/index.ts, and listed in packages/schemas/build/jsonSchemas.ts). Then run `pnpm exec tsx scripts/schemas-check.ts --write`, which writes packages/schemas/snapshots/message-line/next.schema.json, packages/schemas/src/generated/index.ts and the derived files it owns. Never hand-edit a generated file. Run it again without `--write`: it must pass. Add tests/behaviourCorpus/cases/formats/message-line.json covering every path and constraint of the snapshot, one valid line of each kind included, and register the format in tests/behaviourCorpus/subjects.ts, tests/helpers/property/formatRegistry.ts and every other registry the search finds. If a baseline test asks for it (tests/behaviourCorpus/baseline/package-exports.json or snapshot-digests.json), update the baseline the way the test says, and name the change in the handoff.
- Create src/domain/nextSteps/step.ts. It re-exports the `NextStep` and `Approval` types from src/schemas/nextStep.ts, and exports `phaxStep(words: readonly string[], why: string, approval: Approval): NextStep`, which returns `{ argv: ["phax", ...words], why, approval }`. Each word is exactly one argument, unquoted and unescaped. Export only what production code uses by the end of this phase: knip reports an unused export, and a later phase adds the constructors it needs.
- Create src/domain/nextSteps/render.ts with `shellWord(word)`, which returns a word unchanged when it matches `/^[A-Za-z0-9_@%+=:,./-]+$/` and is not empty, and otherwise wraps it in single quotes, each `'` written as `'\''`, with the empty word written as `''`. Also export `commandLine(argv)`, which writes the argv's words joined by one space, each through `shellWord`. Move `quoteWord`, `SAFE_WORD` and the body of `retryCommandLine` out of src/cli/commands/sessionFailureOutput.ts. `retryCommandLine(words)` becomes `commandLine(phaxStep(words, …).argv)`, or is replaced by `commandLine` at its callers, so that one quoting function remains.
- Write the unit tests. tests/unit/nextSteps/step.test.ts: `phaxStep` gives `argv[0] === "phax"`, keeps each word as one element, and decodes with `NextStep`. tests/unit/nextSteps/render.test.ts: a property test with fast-check on a fixed seed. For any array of words, splitting `commandLine` the way a POSIX shell reads single-quoted words (a small reference reader in the test) gives the words back, and a word that matches the safe pattern is never quoted. Add boundary cases for the empty word, a word holding `'`, a space, `$`, `*`, a newline and a leading `-`. tests/unit/schemas/messageLine.test.ts: one valid line of each kind decodes, and a line without `$schema`, with an unknown `kind`, or with a step whose `argv[0]` is not `phax` is refused with a typed error, never a crash.

### Planned files to create

- `src/schemas/nextStep.ts`
- `src/schemas/messageLine.ts`
- `src/domain/nextSteps/step.ts`
- `src/domain/nextSteps/render.ts`
- `packages/schemas/src/formats/messageLine.ts`
- `packages/schemas/snapshots/message-line/next.schema.json`
- `tests/behaviourCorpus/cases/formats/message-line.json`
- `tests/unit/nextSteps/step.test.ts`
- `tests/unit/nextSteps/render.test.ts`
- `tests/unit/schemas/messageLine.test.ts`

### Planned files to edit

- `src/schemas/schemaUrl.ts`
- `src/schemas/release.ts`
- `src/cli/commands/sessionFailureOutput.ts`
- `packages/schemas/src/index.ts`
- `packages/schemas/src/generated/index.ts`
- `packages/schemas/build/jsonSchemas.ts`
- `tests/behaviourCorpus/subjects.ts`
- `tests/helpers/property/formatRegistry.ts`
- `tests/unit/schemaUrl.test.ts`

### Optional files that may be edited

- `src/schemas/persisted.ts`
- `packages/schemas/shipped-json.json`
- `packages/schemas/history.lock.json`
- `packages/schemas/releases.json`
- `tests/behaviourCorpus/baseline/package-exports.json`
- `tests/behaviourCorpus/baseline/snapshot-digests.json`
- `tests/unit/behaviourCorpus/coverage.test.ts`
- `tests/unit/schemasPackage/jsonSchemas.test.ts`
- `tests/unit/schemasPackage/documents.ts`
- `tests/unit/schemasPackage/currentShapes.test.ts`
- `tests/unit/schemasPackage/parity.test.ts`
- `tests/type/schemasPackage.ts`
- `tests/unit/cli/sessionFailureOutput.test.ts`
- `src/cli/definitions/runOutcome.ts`
- `src/cli/definitions/shared.ts`

### Boundary contracts

Producer: src/schemas/nextStep.ts and src/schemas/messageLine.ts, the one definition of a next step and of a message line. Consumers: the command library's runner (phase-02), every builder of steps in domain and CLI code (later phases), and readers of the schemas package. The contract is that a step is exactly `{ argv, why, approval }`, `argv` null or starting with `phax`, and that a message line's first key is `$schema`, naming `message-line` at 0.53.0.

### Test strategy

- commandLine quotes only the words a shell needs quoted, and a shell reading it gets the same words back — small · property · a reference POSIX single-quote reader in the test, on a fixed fast-check seed · in-phase · ac-runnable
- the empty word, a quote, a space, a dollar, a glob, a newline and a leading dash are each rendered so the shell reads one word — small · boundary · the expected rendered string for each case · in-phase
- phaxStep puts phax first and keeps each word as one unquoted element — small · example · the expected step value, which decodes with NextStep · in-phase
- a message line of each kind decodes, and a line without $schema, with an unknown kind or with a step not starting with phax is refused with a typed error — small · fuzz · the decoder's typed refusal, never a thrown exception · in-phase
- message-line is a format born with $schema at 0.53.0 whose next snapshot the corpus covers path by path — small · example · FORMAT_IDS, SCHEMA_BORN_FORMAT_IDS, CURRENT_STAMPS and the corpus coverage check · in-phase

### Implementation order

1. src/schemas/nextStep.ts, then src/schemas/messageLine.ts with its decoders.
2. Register the format id and the stamp, then the schemas package module, then run scripts/schemas-check.ts with and without --write.
3. The corpus case file and every test registry the search finds.
4. src/domain/nextSteps/step.ts and render.ts, then sessionFailureOutput.ts moved onto them.
5. The unit tests.

### Excluded scope

- Writing `$schema` or `next` on any line phax prints: phase-02 does that.
- Any change to tests/unit/architecturalGuards*.test.ts: the operator's lifts are merged before the run.
- Rendering a step's why or its approval mark in text: phase-02 adds that renderer where it is first used.
- Any change to tests/fixtures/nextSteps/coverage.json.

### Verification

`pnpm exec tsx scripts/schemas-check.ts` passes without `--write`. The corpus coverage test checks `message-line` against its next snapshot and passes. `decodeMessageLineFile` accepts a stamped error line with `next: []` and refuses the same line without `$schema`. `git grep -n quoteWord src` finds no second quoting function.

### Expected handoff content

The exported names of src/schemas/nextStep.ts, src/schemas/messageLine.ts, src/domain/nextSteps/step.ts and src/domain/nextSteps/render.ts. The decoder name `decodeMessageLineFile` (or the name actually used) for the operator's restore. A confirmation that src/schemas/messageLine.ts and src/schemas/nextStep.ts import nothing from src/ but `./schemaUrl.js` and each other. Every registry and baseline file updated, and any generated file scripts/schemas-check.ts wrote. Any deviation from the planned file lists, with the reason.

### Commit subject

`feat(schemas): add the next-step shape and the message-line format`

### Commit body

A next step is { argv, why, approval }: argv null or a word list starting with phax, one sentence of why, and whether a person must agree first. It is defined once as an Effect Schema. Every message line on stderr now has a published format, message-line, born with $schema at 0.53.0 and exported by the schemas package. The domain gains the step constructor and a renderer that quotes a word only where a shell needs it, and the retry commands of a failed session are written with it.

---

## phase-02 — Next on the error line, and $schema on every message line {#phase-02-error-line-next}

**Recommended model:** claude-opus-5-6
**Recommended effort:** high
**Assignment reason:** This phase changes the command library's contract and runner, which every command crosses, and designs how an error hands its steps without changing its fields: claude-opus-5-6 at high effort instead of the default.

Under `--json`, every message line on stderr starts with `$schema`, naming `message-line`, and every error line carries `next`: the steps its command declares for that error, `[]` otherwise. Without `--json`, a refusal's steps are rendered after its sentence, with the approval mark. `phax --json-schema` publishes the step shape, `next` on the error line and, for each command, whether it hands the terminal to a session.

### Detailed instructions

- In src/cli/commandLibrary/contract/messages.ts, every line gains `$schema` as its first key. The URL comes from a new required `messageFormat: string` declaration on the program (src/cli/commandLibrary/contract/command.ts, the `Program` type). The error line becomes `{ $schema, kind, error, exit, fields, next, written }`. `messageSchemas` becomes a function of the program, or takes the URL, and gives `$schema` as `{ const: <url> }` on each kind. `messages.error` lists `next` as a required array whose items are `{ "$ref": "#/$defs/NextStep" }`. The catalogue (src/cli/commandLibrary/contract/catalogue.ts) publishes `$defs.NextStep` once at its root, the JSON Schema of src/schemas/nextStep.ts, with `argv`, `why` and `approval` required and `approval` an enum of `operator` and `none`.
- In command.ts, `CommandDef` gains an optional `next` map keyed by error tag, like `texts`: `readonly next?: { readonly [K in E["_tag"]]?: (error: Extract<E, { readonly _tag: K }>, input: Parsed<I>) => ReadonlyArray<NextStep> }`. The library also exports `noSteps`, a function that returns `[]`, used for an error that has no steps. The `NextStep` type is imported from src/schemas/nextStep.ts, as the runner already imports src/schemas/refusal. The runner owns an error's own field `next`, as it owns `written`: src/cli/commandLibrary/commander/outcome.ts leaves `next` out of `fields`, just as `written` is lifted. In src/cli/commandLibrary/commander/run.ts, on a declared failure, `next` is the command's `next[tag](error, input)` when declared. When it is not, `next` is the error's own `next` field when that is an array, else `[]`. The program's `nextFor` hook (see below) is then applied. With `--json`, the error line carries the result. Without `--json`, the runner writes the command's text for the error, as today, then, when the steps are not empty, the program's `renderNext(steps)` on stderr.
- The command library also gains q-terminal's contract. `CommandDef` gains an optional `terminal?: true`. `CommandContract` gains a required `terminal: boolean`, true when the command declares `handsOver` or `terminal`. Read every definition that starts a session or an editor in the person's terminal: `git grep -n 'handsOver\|prompts' src/cli/definitions`. That includes enter, enter-phase, shell, open, interactive review-code, interactive artifact decide, interactive artifact new and revise, and adjust-plan. Declare `terminal: true` on each that hands the terminal over without declaring `handsOver`, and name each one in the handoff.
- Create src/domain/nextSteps/caller.ts with `forCaller(steps, inPhaseWorktree: boolean)`. Inside a phase worktree, every step whose command `PHASE_GUARD_CLASSIFICATION` of src/domain/security/phaseGuard.ts does not allow there is written with `argv` null, and its `why` becomes its own why followed by `Run it from the main checkout: \`<commandLine(argv)>\`.` Outside a phase worktree, steps are returned unchanged. Add `helpLines(steps)` to src/domain/nextSteps/render.ts. A step with an argv is written as `help: <commandLine(argv)>`, then a line indented by six spaces holding its why, followed by ` A person must agree first.` when it is marked `operator`. A step whose argv is null is written as `help: <why>`, with the same mark. Export the mark sentence as a constant.
- In src/cli/definitions/program.ts, declare `messageFormat` (the current `message-line` URL from src/schemas/persisted.ts), `renderNext: helpLines`, and `nextFor`, which reads whether the call runs in a phase worktree the way the program's guard already does (`isPhaseWorktree`) and applies `forCaller`.
- Update every reader of stderr lines in the same phase. Search the whole test tree and the scripts: `git grep -n -e '"kind":"' -e 'kind: "note"' -e 'kind: "error"' -e 'kind: "written"' -e 'kind: "refused"' -e 'kind: "defect"' -e "kind === \"error\"" tests examples scripts`, and the command library's conformance cases. A test that compares a whole line expects `$schema` first and, on an error line, `next`. Prefer one shared helper in tests/helpers that parses stderr lines and checks `$schema`, over repeating the URL. A test that reads only some keys is left alone.
- Write tests/unit/cli/messageLines.test.ts. Every line of a note, written, error, refused and defect example, produced through the runner with the conformance in-memory Io, decodes with `decodeMessageLineFile` and has `$schema` as its first key. An error declared with a `next` entry carries those steps, an undeclared one carries `[]`, and an error's own `next` field appears in `next`, never in `fields`. Inside a phase worktree, a step for `resume` gets `argv` null and names the main checkout, and a step for `handoff check` keeps its argv. Write tests/integration/errorLineNext.test.ts: `phax resume nonexistent-run --yes --json`, run through tests/helpers/boundedSpawn.ts in its own temporary repository, writes an error line with `"next": []`. `phax --json-schema` lists `next` as a required key of `messages.error`, whose items are the `NextStep` shape with `approval` required, and every command entry has a boolean `terminal`.
- No phase-02 change gives a refusal steps yet: the families do that, so the text of every refusal stays as it is today.

### Planned files to create

- `src/domain/nextSteps/caller.ts`
- `tests/unit/cli/messageLines.test.ts`
- `tests/unit/nextSteps/caller.test.ts`
- `tests/integration/errorLineNext.test.ts`

### Planned files to edit

- `src/cli/commandLibrary/contract/messages.ts`
- `src/cli/commandLibrary/contract/command.ts`
- `src/cli/commandLibrary/contract/catalogue.ts`
- `src/cli/commandLibrary/contract/index.ts`
- `src/cli/commandLibrary/commander/run.ts`
- `src/cli/commandLibrary/commander/json.ts`
- `src/cli/commandLibrary/commander/outcome.ts`
- `src/cli/definitions/program.ts`
- `src/domain/nextSteps/render.ts`
- `tests/unit/commandLibrary/commander/json.test.ts`
- `tests/unit/commandLibrary/commander/catalogue.test.ts`

### Optional files that may be edited

- `src/cli/commandLibrary/contract/conformance/cases.ts`
- `src/cli/commandLibrary/contract/conformance/suite.ts`
- `src/cli/commandLibrary/contract/conformance/memoryIo.ts`
- `src/cli/commandLibrary/contract/define.ts`
- `src/cli/definitions/sessions.ts`
- `src/cli/definitions/review.ts`
- `src/cli/definitions/adjustPlan.ts`
- `src/cli/definitions/artifactDecide.ts`
- `src/cli/definitions/artifactNew.ts`
- `src/cli/definitions/artifactRevise.ts`
- `src/domain/security/phaseGuard.ts`
- `tests/helpers/messageLines.ts`
- `tests/behaviourCorpus/corpus.ts`
- `tests/helpers/legacyRunFixture.ts`
- `tests/helpers/resolution.ts`
- `tests/integration/adjustPlan.test.ts`
- `tests/integration/agentGroupJson.test.ts`
- `tests/integration/apiRetryProgress.test.ts`
- `tests/integration/architectureProvider.test.ts`
- `tests/integration/artifactStdinDocuments.test.ts`
- `tests/integration/authorArtifact.test.ts`
- `tests/integration/confirmPruneProviders.test.ts`
- `tests/integration/confirmResumeReset.test.ts`
- `tests/integration/decideArtifact.test.ts`
- `tests/integration/decideVerdicts.test.ts`
- `tests/integration/findingFix.test.ts`
- `tests/integration/findingSettle.test.ts`
- `tests/integration/groupCommandsJson.test.ts`
- `tests/integration/inspectionCommandsJson.test.ts`
- `tests/integration/lifecycleCommandsJson.test.ts`
- `tests/integration/lsJsonContracts.test.ts`
- `tests/integration/persistedProducer.test.ts`
- `tests/integration/phaseGuard.test.ts`
- `tests/integration/phaxHomeEnv.test.ts`
- `tests/integration/planStaleness.test.ts`
- `tests/integration/plansInspectionJson.test.ts`
- `tests/integration/preflightRefusalGoldens.test.ts`
- `tests/integration/pruneCommand.test.ts`
- `tests/integration/recordsSync.test.ts`
- `tests/integration/resumeNoSecurityOption.test.ts`
- `tests/integration/resumePreviewRecorded.test.ts`
- `tests/integration/resumeUnsafeBanner.test.ts`
- `tests/integration/runCommandsAnswers.test.ts`
- `tests/integration/sessionFailureReport.test.ts`
- `tests/integration/writeAuthoringRecord.test.ts`
- `tests/integration/writeDecisionRecord.test.ts`
- `tests/integration/writeRecord.test.ts`
- `tests/integration/writeRevisionRecord.test.ts`
- `tests/unit/behaviourCorpus/capture.test.ts`
- `tests/unit/cli/artifact.test.ts`
- `tests/unit/cli/artifactDecideVerdicts.test.ts`
- `tests/unit/cli/definitionsRender.test.ts`
- `tests/unit/cli/phaxProgram.test.ts`
- `tests/unit/cli/plansInspectionContracts.test.ts`
- `tests/unit/cli/recordOutcome.test.ts`
- `tests/unit/cli/reviewCompliance.test.ts`
- `tests/unit/cli/runnerCommandContracts.test.ts`
- `tests/unit/cli/runnerNotice.test.ts`
- `tests/unit/cli/schemaUpgrade.test.ts`
- `tests/unit/commandLibrary/commander/groups.test.ts`
- `tests/unit/commandLibrary/commander/helpTopics.test.ts`
- `tests/unit/commandLibrary/commander/lifecycleGains.test.ts`
- `tests/unit/commandLibrary/commander/policies.test.ts`
- `tests/unit/commandLibrary/commander/programGains.test.ts`
- `tests/unit/commandLibrary/commander/runSessionGains.test.ts`
- `tests/unit/commandLibrary/commander/stdinFlag.test.ts`
- `tests/unit/generateModelCatalog.test.ts`
- `tests/unit/lsScope.test.ts`
- `tests/unit/persisted.test.ts`
- `tests/unit/recordsDestination.test.ts`
- `tests/unit/routing/anchorPath.test.ts`
- `tests/unit/routing/mistralFiveRouting.test.ts`
- `tests/unit/routing/resolve.test.ts`
- `tests/unit/session/codexUnserved.test.ts`
- `tests/unit/findings/landed.test.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`

### Boundary contracts

Producer: the command library's runner and catalogue. Consumers: an agent reading stderr under `--json`, and every phax command definition. Contract: every message line is one compact JSON object whose first key is `$schema` (message-line); the error line holds `next`, an array of `{ argv, why, approval }`, always present; a definition hands its steps through its `next` map, or a wrapper error through its own `next` field, which never appears in `fields`; the catalogue publishes `$defs.NextStep`, `messages.error.next` and a boolean `terminal` per command.

### Test strategy

- a failure whose remedy is not a command writes an error line with next as the empty list — medium · smoke · the error line of phax resume nonexistent-run --yes --json · in-phase · ac-error-empty
- the catalogue lists next as a required key of messages.error, of the NextStep shape with approval required, and terminal on every command — medium · smoke · the JSON printed by phax --json-schema · in-phase · ac-contract
- every message line of each kind starts with $schema and decodes as message-line — small · table · decodeMessageLineFile and the first key of each written line · in-phase
- declared steps, an error's own next field and an undeclared error each give the right next, and next never appears in fields — small · example · the expected error line for each declaration · in-phase
- inside a phase worktree a step the phase guard refuses gets argv null naming the main checkout, and an allowed one keeps its argv — small · table · PHASE_GUARD_CLASSIFICATION · in-phase
- without --json a refusal with steps writes its text then each step's command, why and the mark of an operator step — small · example · the expected stderr text · in-phase · ac-approval-text

### Implementation order

1. helpLines in render.ts and src/domain/nextSteps/caller.ts with their unit tests.
2. The library contract: messageFormat, the next map, noSteps, terminal, the error line, the message schemas and $defs.NextStep.
3. The runner: the next field lifted out of fields, steps on the error line, rendered steps in text.
4. program.ts declarations and terminal on the definitions that hand the terminal over.
5. Every stderr reader in tests, examples and scripts, then messageLines.test.ts and errorLineNext.test.ts.

### Excluded scope

- Giving any refusal its steps: each family's phase does that.
- Any answer's next key: the run, artifact, review and finding phases add the ones this plan owns.
- The list of commands that suggest nothing in the catalogue: the second plan.
- docs/json-output.md and docs/upgrading.md: phase-13.

### Verification

The whole test tree passes with `$schema` on every stderr line. `phax --json-schema` run from source shows `$defs.NextStep`, a required `next` on `messages.error`, and `terminal` on every command entry. A `git grep` for whole-line comparisons of message lines without `$schema` finds none.

### Expected handoff content

The program declarations added (`messageFormat`, `renderNext`, `nextFor`) and the exact type of the `next` map and of `noSteps`. Each command that declares `terminal: true`, and each that is true through `handsOver`. The helper added for reading stderr lines, if any, and the list of test files changed for `$schema`. Any reader outside tests/ that was changed. Any deviation from the planned file lists, with the reason.

### Commit subject

`feat(cli): carry next steps on the error line and stamp every message line`

### Commit body

Under --json, every stderr line now starts with $schema, naming the message-line format, and every error line carries next: the steps the command declares for that error, or [] until a family is looked at. A wrapper error hands its steps in its own next field, which the runner lifts out of fields as it does written. Without --json, the steps are rendered after the sentence, with "A person must agree first." on an operator step. Inside a phase worktree, a step phax refuses there has argv null and names the main checkout. The catalogue publishes the NextStep shape and, per command, whether it hands the terminal to a session.

---

## phase-03 — Acceptance tests of the artifact refusals and decide {#phase-03-artifact-acceptance}

**Recommended model:** claude-sonnet-5-6
**Recommended effort:** high
**Assignment reason:** A frozen acceptance test can be repaired only by restarting the run, and these tests build real artifact, grant and records states through the CLI: the default model at high effort.
**Acceptance phase:** passed by phase-04
**Acceptance test files:** `tests/integration/nextStepsArtifact.acceptance.test.ts`

Frozen acceptance tests state, through the real `phax` CLI, what the artifact family must answer: an approval refused for open questions carries the two decide steps, an argv runs as is, `artifact decide` offers both approvals in the order the call's `--by` asks for, and a headless authoring failure carries `phax records sync` as a step. Each test is marked as expected to fail.

### Detailed instructions

- Write tests/integration/nextStepsArtifact.acceptance.test.ts. Each test runs `phax` from source through tests/helpers/boundedSpawn.ts, in its own temporary git repository with its own phax.json, and its own temporary phax home. No test reads a real `~/.phax`, `~/.claude`, `~/.codex`, `~/.vibe` or the global git config, and none runs a real provider: use tests/helpers/fakeProviderCli.ts where a session is needed. Read the existing tests that set the same states up first, and build each state the way phax writes it: tests/integration/decideArtifact.test.ts, artifactDecideVerdictsCommand.test.ts, decideVerdicts.test.ts, authorArtifact.test.ts and writeAuthoringRecord.test.ts. Parse stdout and stderr as `unknown`, and narrow them with small local readers, so that the file compiles before and after the passing phase without naming any internal type. Under `noUncheckedIndexedAccess`, use an explicit `if (x === undefined) throw new Error("<what is missing>")`, never `!`.
- Test 1, ac-error-remedy. A Draft spec with the open question `q-cadence`. `phax artifact approve <spec> --by operator --json` exits 12, stdout is empty, and the `error` line's `next` is exactly two steps. First: `argv` ["phax","artifact","decide","<spec>"] with `approval` `operator`. Then: `argv` null, `approval` `none`, and a `why` that contains `--verdicts <verdicts> --by machine:<grant>` and names the verdicts and the grant as the missing values. Assert that each step has exactly the keys `argv`, `why` and `approval`.
- Test 2, ac-runnable. The same refusal for a spec whose path holds a space (for example `docs/specs/my spec.md`). The first step's `argv` element is the path, unquoted. Running that argv without a shell, from the same directory (replace its first element `phax` by the test's phax entry, keeping every other element as is), starts `phax artifact decide` on that spec. Judge this by what that process prints, which names the spec's path as given, not by an unknown-file or unknown-command refusal. Read what `artifact decide` without `--verdicts` and without a terminal does today, and assert on that.
- Test 3, ac-decide-approve. A spec whose last open question a verdicts file answers. `phax artifact decide <spec> --verdicts <file> --by machine:orchestrator --json`, with the grant configured the way the existing decide tests configure a machine grant, answers with `next[0]` of `argv` ["phax","artifact","approve","<spec>","--by","machine:orchestrator"] and `approval` `none`, and `next[1]` of `argv` ["phax","artifact","approve","<spec>","--by","operator"] and `approval` `operator`.
- Test 4, ac-decide-approve-operator. The same state with `--by operator`. `next[0]` has `argv` ["phax","artifact","approve","<spec>","--by","operator"] and `approval` `operator`, and `next[1]` has `argv` null, `approval` `none`, and a `why` that contains `--by machine:<grant>` and names the grant as the missing value.
- Test 5, ac-followup. A headless authoring session that fails (the fake provider failing the session) while the records destination is a dedicated records clone that is not configured. `phax artifact new spec <slug> --headless --brief <file> --json` fails, and its error line's `next` holds a step whose `argv` is ["phax","records","sync"], after any steps of the cause.
- Test 6, ac-text-same. The situations of tests 1, 4 and 5 run without `--json`. Their stderr names each step's argv shell-quoted (the spaced path in single quotes, every other word bare) with its why, says `A person must agree first.` exactly on the steps marked `operator`, and names no phax command as a next step that `next` does not carry. To compare, run the `--json` call of the same state.
- Mark every test with vitest's expected-failure marker (`it.fails`), so that the test command stays green. Before committing, remove the markers locally, run the file, and confirm that each test fails on its assertion for the reason its criterion names (no `next` key, or no step), not on an import, a type, a missing fixture or a thrown setup error. Then restore every marker. Record each observed failure in the handoff, test by test. A frozen test can be fixed only by restarting the run, so take the time to get each state right.
- Add nothing else: no stub is needed, because every test drives the real CLI, which exists today.

### Planned files to create

- `tests/integration/nextStepsArtifact.acceptance.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Boundary contracts

Consumer: an agent that calls `phax artifact approve`, `phax artifact decide` and `phax artifact new --headless` with `--json`. Producer: those commands. Contract under test: the refusal's error line and the decide answer carry `next`, ordered with the recommended step first, each step exactly `{ argv, why, approval }`, a value phax does not know written as `argv` null with the value named in `why`, and the text form rendering the same steps.

### Test strategy

- an approval refused for open questions carries exactly the operator's decide step then the machine's, with the verdicts and the grant named as missing — medium · smoke · the error line of phax artifact approve --json · acceptance · ac-error-remedy
- the first step's argv, run without a shell from the same directory, starts artifact decide on a spec whose path holds a space — medium · smoke · the output of the spawned argv naming the spec's path · acceptance · ac-runnable
- decide called by a machine grant offers the machine's approval first and the operator's second — medium · smoke · next[0] and next[1] of the decide answer · acceptance · ac-decide-approve
- decide called by the operator offers the operator's approval first and the machine's with its grant missing — medium · smoke · next[0] and next[1] of the decide answer · acceptance · ac-decide-approve-operator
- a headless authoring failure with records not configured carries phax records sync after the cause's steps — medium · smoke · the error line of phax artifact new spec --headless --json · acceptance · ac-followup
- the text form names each step shell-quoted with its why and its mark, and no command that next does not carry — medium · metamorphic · the same state's --json next compared with its text · acceptance · ac-text-same

### Implementation order

1. Read the existing decide, authoring and approval tests and their helpers.
2. Write the six tests, unmarked, and run them to see each fail for its stated reason.
3. Mark each test as expected to fail, run the file green, and record the observed failures.

### Excluded scope

- Any production code, helper or fixture change.
- Tests of the run, review or finding families: phase-06 and phase-09.
- Tests that read the coverage file: the second plan.

### Verification

`pnpm test tests/integration/nextStepsArtifact.acceptance.test.ts` is green with every test marked `.fails`. With the markers removed by hand, each test fails on its assertion about `next`, as the handoff records.

### Expected handoff content

For each test, the observed failure with the markers removed (the assertion and the actual value). How each state was built: the helpers reused, how the machine grant is configured, and how the records clone is left unconfigured. What `artifact decide` without `--verdicts` prints when started by test 2. Any deviation from the planned file list, with the reason.

### Commit subject

`test(acceptance): pin the next steps of the artifact refusals and of decide`

### Commit body

Frozen acceptance tests, marked as expected to fail, of what the artifact family answers as next steps. An approval refused for open questions carries the operator's decide step and the machine's with its missing values. An argv runs as is without a shell, even for a path with a space. decide offers both approvals, the machine's first when a machine grant called it. A headless authoring failure with records not configured carries phax records sync. The text form renders the same steps with their marks.

---

## phase-04 — The artifact family's steps and the refusals file {#phase-04-artifact-steps}

**Recommended model:** claude-opus-5-6
**Recommended effort:** medium
**Assignment reason:** This phase sets the refusal pattern that three later phases repeat (the next map, the problem lines, the follow-up steps and the refusals file with its test), so it designs something no code shows yet: claude-opus-5-6 instead of the default model.

Every refusal and follow-up of the artifact commands that names a phax command carries it as steps, `artifact decide` answers `next`, and every suggestion of approve, decide or reopen gives the operator's and the machine's variants. The refusals file exists and a test holds the code to it in both directions for the commands done so far. This phase passes the acceptance tests of tests/integration/nextStepsArtifact.acceptance.test.ts.

### Detailed instructions

- Extend src/domain/nextSteps/step.ts with `unwrittenStep(lead, template, approval)`. `template` is a list of words, each a string or a list of parts (strings and `{ missing: name }`). It returns `argv` null and a `why` of the form `<lead> with \`<the template rendered, a missing part written <name>>\`: <the missing names in order, as "the verdicts and the grant">.`, for example `Or answer them as a machine with \`phax artifact decide docs/specs/x.md --verdicts <verdicts> --by machine:<grant>\`: the verdicts and the grant.`. Literal words of the template go through `shellWord`. phax fills every value it knows before it falls back to a missing one.
- Create src/domain/nextSteps/artifactSteps.ts with `approveSteps(path, by)`, `decideSteps(path, by)` and `reopenSteps(path, by)`, where `by` is the call's own `--by`, decoded: the operator, a machine grant, or none. Each returns the two variants of §5.26. The operator's variant comes first and is marked `operator`: `artifact approve <path> --by operator`, the plain `artifact decide <path>`, and `artifact reopen <path> --by operator`. The machine's variant follows and is marked `none`: `--by machine:<grant>`, plus `--verdicts <verdicts>` for decide. It has `argv` null, its `why` naming the missing values. When the call was given `--by machine:<grant>`, that grant fills the machine's variant, which then comes first, with a runnable argv when no other value is missing. Take each `why`'s meaning from tests/fixtures/nextSteps/coverage.json (`artifact decide`, `artifact reopen`, `artifact stale`).
- In src/domain/errors.ts, each artifact error whose `help:` line names a phax command builds that sentence from the domain builder's step (`commandLine(argv)`), so that the command has one source. Each such error also exposes its problem lines without that help line, for the text form. Start with `ArtifactOpenQuestionsError`, then every artifact error the search finds: `git grep -n 'help: ' src/domain/errors.ts src/domain/decide src/app/decideArtifact.ts src/app/decideVerdicts.ts src/app/authorArtifact.ts src/app/reviseArtifact.ts src/app/approvalRecordStore.ts src/app/migrateApprovals.ts src/app/artifactStatus.ts src/cli/definitions/artifact*.ts`. `fields.message` keeps a sentence, and the exit codes, tags and other fields do not change. A remedy that is not a phax command (edit a file) stays text.
- `FailureWithFollowUpsError` and `failWithFollowUps` in src/domain/errors.ts take follow-ups as `{ text: string; next: ReadonlyArray<NextStep> }`. The record warnings of src/app/authorArtifact.ts, writeDecisionRecord.ts and writeRevisionRecord.ts that say "(run `phax records sync`)" render that command from a step `phaxStep(["records","sync"], …)` and carry the step. Update every other caller mechanically with `next: []` where its follow-up names no command (run.ts, resume.ts, do.ts, executePlan.ts, runOutcome.ts): phase-08 gives the run family's follow-ups their steps. `splitFollowUps` in src/cli/commands/sessionFailureOutput.ts returns both texts and steps. The session command errors of src/cli/definitions/shared.ts keep `fields.followUps` as texts, and carry an own `next` field: the cause's steps, then each follow-up's. `sessionFailure` builds it, and `sessionCommandTexts` renders the lines without the follow-ups' command help, since the runner renders the steps.
- Declare the `next` map on every artifact command definition (src/cli/definitions/artifactTransitions.ts, artifactDecide.ts, artifactNew.ts, artifactRevise.ts, artifactStatus.ts, artifactSchema.ts, artifactMigrations.ts and artifact.ts): an entry for every declared error tag, either `noSteps` or a function that builds the steps from the error's fields and the decoded input (the `--by` flag among them), never from its message. Add shared `next` maps beside the shared `exits` in src/cli/definitions/shared.ts for the confirmation, older-configuration, legacy-run and session-command errors these commands spread in. A remedy that is the same call with a flag added (`--yes`) is that call's argv with the flag, marked by the §5.24 list. No step carries `--force`.
- `artifact decide` answers `next`, as a required key of its output, in the three states of the coverage file: `open-questions` (questions are still open), `no-open-question/spec` and `no-open-question/plan`, built with `decideSteps`, `approveSteps` and the plan's `plans lint` and `plans overview` steps, in the file's order, with the call's own `--by` filling the machine's variant. Its text form replaces the `status … then \`phax artifact approve …\`` sentence with the rendered steps. Every answer of the other artifact commands stays without a `next` key: the second plan gives them theirs.
- Create tests/fixtures/nextSteps/refusals.json in the layout of the preamble's refusals-file arbitration: `cli` `0.53.0`, `shared`, and `commands` holding, for each artifact command of the catalogue (`artifact status`, `approve`, `stale`, `abandon`, `complete`, `reopen`, `decide`, `revise`, `new spec`, `new plan`, `schema`, `migrate-approvals`, `migrate-documents`), every declared error with its situations or a `sameAs`. Use the coverage file's step shape (`argv` with `{value}` slots, `missing`, `approval`, `why`). Create tests/fixtures/nextSteps/refusalCases.ts, holding one case per situation that has steps: the error instance, the decoded input, and the slot values. Create tests/unit/nextSteps/refusalsFile.test.ts. It checks that every entry names a command and an error of the built catalogue (`catalogue(program)` of src/cli/definitions/program.ts). It checks that a command with any entry lists every one of its declared errors, and that the code declares a `next` entry for exactly the pairs the file lists, `noSteps` exactly where every situation has a `because`. It checks that each situation with steps has a case, whose built steps equal the file's (slots filled, a non-empty `missing` giving `argv` null and a `why` naming each value, the same `approval`). And it checks, for ac-dead-step, that every step of the coverage file and of the refusals file names a command and options the catalogue has.
- Write tests/unit/nextSteps/artifactSteps.test.ts as a table: for each builder and each `by` (none, operator, machine grant), the order, the argv, the missing values and the marks. Write tests/unit/nextSteps/approvalMarks.test.ts, a table of the §5.24 list (each listed step `operator`, a plain `resume` and an approved plan's `run --plan` `none`), filled with the builders that exist at the end of each phase. Later phases add their rows.
- Remove the expected-failure markers from tests/integration/nextStepsArtifact.acceptance.test.ts. That is your only change to that file, and it must pass. If you believe a frozen test is wrong, stop and say so in the handoff instead of changing it.
- A phase that changes a message searches the whole test tree for its old text and updates it in the same phase (`git grep -n '<old text>' tests`). Run `pnpm gen:usage-spec` and `pnpm docs:cli` when a help string changes, and write help strings and refusals by the write-docs skill.

### Planned files to create

- `src/domain/nextSteps/artifactSteps.ts`
- `tests/fixtures/nextSteps/refusals.json`
- `tests/fixtures/nextSteps/refusalCases.ts`
- `tests/unit/nextSteps/refusalsFile.test.ts`
- `tests/unit/nextSteps/artifactSteps.test.ts`
- `tests/unit/nextSteps/approvalMarks.test.ts`

### Planned files to edit

- `src/domain/nextSteps/step.ts`
- `src/domain/errors.ts`
- `src/app/authorArtifact.ts`
- `src/app/writeDecisionRecord.ts`
- `src/app/writeRevisionRecord.ts`
- `src/app/decideArtifact.ts`
- `src/app/decideVerdicts.ts`
- `src/app/reviseArtifact.ts`
- `src/cli/commands/sessionFailureOutput.ts`
- `src/cli/definitions/shared.ts`
- `src/cli/definitions/artifactTransitions.ts`
- `src/cli/definitions/artifactDecide.ts`
- `src/cli/definitions/artifactNew.ts`
- `src/cli/definitions/artifactRevise.ts`
- `src/cli/definitions/artifactStatus.ts`
- `src/cli/definitions/artifactSchema.ts`
- `src/cli/definitions/artifactMigrations.ts`
- `src/cli/definitions/artifact.ts`
- `tests/integration/nextStepsArtifact.acceptance.test.ts`

### Optional files that may be edited

- `src/domain/nextSteps/render.ts`
- `src/domain/decide/model.ts`
- `src/domain/decide/verdicts.ts`
- `src/app/approvalRecordStore.ts`
- `src/app/migrateApprovals.ts`
- `src/app/artifactStatus.ts`
- `src/app/executePlan.ts`
- `src/cli/definitions/run.ts`
- `src/cli/definitions/resume.ts`
- `src/cli/definitions/do.ts`
- `src/cli/definitions/runOutcome.ts`
- `src/cli/commands/runLayers.ts`
- `tests/unit/cli/sessionFailureOutput.test.ts`
- `tests/unit/cli/artifact.test.ts`
- `tests/unit/cli/artifactDecideVerdicts.test.ts`
- `tests/integration/decideArtifact.test.ts`
- `tests/integration/decideVerdicts.test.ts`
- `tests/integration/authorArtifact.test.ts`
- `tests/integration/writeAuthoringRecord.test.ts`
- `tests/integration/writeDecisionRecord.test.ts`
- `tests/integration/writeRevisionRecord.test.ts`
- `tests/integration/artifactDecideVerdictsCommand.test.ts`
- `tests/integration/sessionFailureReport.test.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`

### Boundary contracts

Producer: the artifact use cases and their command definitions. Consumer: the runner's error line and the decide answer. Contract: a definition's `next` entry builds steps from the error's fields and the call's decoded input through a domain builder; a session command error carries the cause's steps then each follow-up's in its own `next` field; `fields`, exit codes and tags do not change. The refusals file states each artifact command's errors with their situations, and the code declares an entry for exactly those pairs.

### Test strategy

- approve, decide and reopen give the operator's variant first and the machine's second, or the machine's first with its grant when the call was given one — small · table · §5.26 and the coverage file's artifact decide, reopen and stale states · in-phase
- an unwritten step's why names the full command with each missing value and lists the missing names — small · example · the expected sentence · in-phase
- the steps marked operator are exactly those of the §5.24 list among the builders that exist — small · table · the §5.24 list · in-phase · ac-approval-marks
- every refusals-file entry names a catalogue pair, the code declares exactly those pairs, and each situation with steps builds the file's steps — small · contract · tests/fixtures/nextSteps/refusals.json against the built catalogue and refusalCases.ts · in-phase · ac-refusals-file
- every step of the coverage file and of the refusals file names a command and options the CLI has — small · table · the built catalogue's command names and input schemas · in-phase · ac-dead-step
- a follow-up's command is a step after the cause's, and fields.followUps keeps its sentence — small · example · the expected session command error · in-phase · ac-followup

### Implementation order

1. unwrittenStep, then artifactSteps.ts with its table test.
2. The follow-up shape in errors.ts and its callers, then the session command errors' next field.
3. Each artifact error's help sentence rendered from its step, and its problem lines.
4. The next maps of the artifact definitions and the shared maps, then decide's answer.
5. refusals.json, refusalCases.ts and refusalsFile.test.ts, then approvalMarks.test.ts.
6. Remove the acceptance markers and run the whole test tree.

### Excluded scope

- Answers of artifact commands other than decide (approve, reopen, stale, status): the second plan.
- The published artifact-status document's next: the second plan.
- Run, review, finding and other families' refusals: phase-08, phase-10, phase-11 and phase-12.
- Making the next map required for every tag: phase-12.
- Any change to tests/fixtures/nextSteps/coverage.json.

### Verification

tests/integration/nextStepsArtifact.acceptance.test.ts passes with its markers removed. refusalsFile.test.ts passes, and a `git grep -n 'phax artifact' src/domain/errors.ts` shows no command written as a literal sentence in an artifact error whose steps now carry it.

### Expected handoff content

The signature of `unwrittenStep`, of the three builders and of the follow-up type. The shared `next` maps added in shared.ts and their names. The refusals file's layout as written, with one example of a `shared` entry and one of an error with several situations. The artifact errors given steps, and those given `noSteps`, with why. Any disagreement with the coverage file, stated and not acted on. Any deviation from the planned file lists, with the reason.

### Commit subject

`feat(artifact): give refusals, follow-ups and decide their next steps`

### Commit body

Every artifact refusal or follow-up that names a phax command now carries it as steps, built from the error's fields and the call's --by, with the sentence rendered from the same step. Suggesting approve, decide or reopen gives the operator's variant and the machine's, the machine's first when a machine grant made the call. artifact decide answers next in its three states. The refusals file starts with the artifact commands, and a test holds the code to it in both directions and checks that no suggested command or option is dead.

---

## phase-05 — Review the refusal pattern {#phase-05-review-refusal-pattern}

**Recommended model:** claude-sonnet-5-6
**Recommended effort:** medium
**Mode:** interactive

A person reviews the pattern phase-04 set for giving refusals their steps, before phase-08, phase-10, phase-11 and phase-12 repeat it across every other family, and corrects it once in place if needed.

### Detailed instructions

- Review what phase-04 committed, in this order. (1) The `next` map of a definition (for example src/cli/definitions/artifactTransitions.ts and the shared maps of src/cli/definitions/shared.ts): is building steps from the error's fields and the decoded input readable, and is `noSteps` the right way to say that an error has none? (2) The error's sentence and its problem lines in src/domain/errors.ts: does the text form read well with the rendered steps after it, and does `fields.message` keep a sentence? (3) `unwrittenStep`'s `why` sentences: does a person, and an agent, read the missing values easily? (4) The refusals file tests/fixtures/nextSteps/refusals.json: are `shared`, `sameAs` and the situations readable at the scale of every family? Do the cases in tests/fixtures/nextSteps/refusalCases.ts stay manageable? (5) The text form of a refusal with an operator step.
- The pattern at stake is how a refusal hands its steps to the runner and how the refusals file states them. phase-08 (run family), phase-10 (review and finding), phase-11 (plans, records, setup and agent) and phase-12 (sessions, lifecycle and handoff) repeat it.
- Make any correction in the optional files below, in the main checkout of the phase worktree, then close the stop with the command phax names. Do not edit tests/integration/nextStepsArtifact.acceptance.test.ts: it is frozen.

### Planned files to create

- (none)

### Planned files to edit

- (none)

### Optional files that may be edited

- `src/domain/nextSteps/step.ts`
- `src/domain/nextSteps/render.ts`
- `src/domain/nextSteps/artifactSteps.ts`
- `src/domain/errors.ts`
- `src/cli/definitions/shared.ts`
- `src/cli/definitions/artifactTransitions.ts`
- `src/cli/definitions/artifactDecide.ts`
- `src/cli/commandLibrary/contract/command.ts`
- `tests/fixtures/nextSteps/refusals.json`
- `tests/fixtures/nextSteps/refusalCases.ts`
- `tests/unit/nextSteps/refusalsFile.test.ts`

### Test strategy

- (none)

### Implementation order

1. Read phase-04's diff and handoff.
2. Review the five points in order.
3. Correct the pattern in place if needed, then close the stop.

### Excluded scope

- Extending the pattern to another family.
- Editing a frozen acceptance test.

### Verification

The gate passes on the corrected tree. When nothing is corrected, the stop closes with no change.

### Expected handoff content

What the person changed in the pattern and why, or that nothing changed. Any rule later phases must now follow, stated so that each can apply it without reading this review.

### Commit subject

`refactor(cli): correct the refusal next-step pattern after review`

### Commit body

The operator's review of how a refusal hands its steps to the runner and how the refusals file states them, before the run, review, finding and remaining families repeat the pattern. Any correction is made once, here.

---

## phase-06 — Acceptance tests of the run's pauses, stops and review {#phase-06-run-acceptance}

**Recommended model:** claude-sonnet-5-6
**Recommended effort:** high
**Assignment reason:** A frozen acceptance test can be repaired only by restarting the run, and these tests reach real pauses, stops and reviews through phax run with fake agents: the default model at high effort.
**Acceptance phase:** passed by phase-07
**Acceptance test files:** `tests/integration/nextStepsRun.acceptance.test.ts`

Frozen acceptance tests state, through the real CLI, what `phax run` and `phax resume` answer when a run pauses, stops for review or reaches review: `next` in place of `resumeCommand`, the recommended resume first, the exact approval marks, no placeholder in an argv, the review-stop's commands on a stop, `publish-pr` at the end of a run, the same steps in text and in resume-instructions.md, and `next` in the `resume` contract. Each test is marked as expected to fail.

### Detailed instructions

- Write tests/integration/nextStepsRun.acceptance.test.ts. Each test runs phax from source through tests/helpers/boundedSpawn.ts, in its own temporary repository and phax home, with fake providers from tests/helpers/fakeProviderCli.ts. No test reads a real home or the global git config. Build every run state the way `phax run` writes it, by running `phax run --plan` on a small plan with a fake agent, never by writing state files by hand. Read first the existing tests that reach the same states: tests/integration/networkPause.test.ts, pausePlainHints.test.ts, handoffRefusedPause.test.ts, declaredStopRun.test.ts, declaredStop.test.ts, heldStopRun.test.ts and finalReview.test.ts. Parse outputs as `unknown` and narrow them with local readers, and use `if (x === undefined) throw`, never `!`.
- Test 1, ac-paused-network. A run whose phase lost the network (the fake provider failing with a network failure). `phax resume <run> --yes --json` answers a `paused` outcome with no `resumeCommand` key, and `next[0].argv` is ["phax","resume","<run>","--yes"].
- Test 2, ac-paused-acceptance and ac-approval-marks. An acceptance provider is configured in the test's phax.json, and the acceptance step fails after every fix attempt. `phax resume <run> --yes --json` answers `paused` with `next[0].argv` ["phax","resume","<run>","--yes"] marked `none`, and a later step ["phax","resume","<run>","--yes","--skip-acceptance"] marked `operator`. Every step has exactly the keys `argv`, `why` and `approval`.
- Test 3, ac-approval-text. The same paused run, resumed without `--json`. Its text gives the same steps in the same order as `next` (compare with a `--json` call of the same state). The `--skip-acceptance` step says `A person must agree first.`, and the plain resume step does not.
- Test 4, ac-no-placeholder. A gates-exhausted pause whose phase id phax could not read. Find the state phax reaches with no phase id (read where `phaseId` is undefined on the gates-exhausted path in src/cli/definitions/runOutcome.ts, src/app/resume.ts and src/app/resumeInstructions.ts) and build it through phax. `phax resume <run> --yes --json` then answers with no `argv` element of the form `<…>`, and the step that needs the phase has `argv` null and a `why` that names the phase as the missing value. If no command reaches such a state, say so in the handoff, name the closest state that writes a pause without a phase id, and test that state through `phax resume --json`, never through internal modules.
- Test 5, ac-stopped. A plan with a declared interactive phase. `phax run --plan <plan> --json` reaches the stop and exits 13. The `stopped` outcome's `next` holds steps whose `argv` equal `commands.close.argv` and `commands.enterPhase.argv` of the run's review-stop.json, the close step marked `operator`, and a reset step whose argv is `commands.reset.argv` followed by `--yes`, marked `operator`. The open question q-stopped-reset decides the reset argv: if the operator chose `stop-wins`, the reset step's argv equals `commands.reset.argv` exactly.
- Test 6, ac-review-open. A run that reaches review with no pull request open, with the end code review off. `phax run --plan <plan> --json` answers `review_open`, and its `next` holds a step whose `argv` is ["phax","publish-pr","<run>"] and whose `approval` is `operator`.
- Test 7, ac-instructions-same. A run paused because its gates were exhausted (a configured step that never passes). Every `phax` command in the bash blocks of the run's resume-instructions.md is the shell-quoted rendering of a step in the paused outcome's `next`, in the same order.
- Test 8, ac-contract. `phax resume --json-schema` lists `next` on the `paused`, `stopped` and `review_open` outcomes of its output, and no `resumeCommand`.
- Test 9, ac-text-same. The situations of tests 1, 5 and 6 without `--json`. The text names each step's argv shell-quoted with its why and its mark, and no phax command as a next step that `next` does not carry.
- Mark every test with `it.fails`. Before committing, remove the markers locally, confirm that each test fails on its assertion for the reason its criterion names (a `resumeCommand` key still there, no `next`, or a step missing), not on setup, an import or a type, and restore the markers. Record each observed failure in the handoff.

### Planned files to create

- `tests/integration/nextStepsRun.acceptance.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Boundary contracts

Consumer: an agent driving `phax run` and `phax resume` with `--json`, and a person reading their text and resume-instructions.md. Producer: the run commands and the resume-instructions writer. Contract under test: the paused, stopped and review_open outcomes carry `next`, ordered with the recommended step first, marked as §5.24 says, with no placeholder in an argv; the stop's steps reuse the review-stop document's argv; the text and resume-instructions.md render the same steps; `resumeCommand` is gone from the output and its contract.

### Test strategy

- a network pause answers next with the plain resume first and no resumeCommand key — medium · smoke · the paused outcome of phax resume --json · acceptance · ac-paused-network
- an acceptance pause lists the plain resume first and the --skip-acceptance resume later — medium · smoke · the order of argv in next · acceptance · ac-paused-acceptance
- the plain resume is marked none, the --skip-acceptance resume operator, and every step has exactly argv, why and approval — medium · smoke · the steps of the paused outcome · acceptance · ac-approval-marks
- the text of the same pause gives the same steps in order, with the mark only on the operator step — medium · metamorphic · the --json next of the same state · acceptance · ac-approval-text
- a pause without a readable phase id has no placeholder in any argv and a null argv naming the phase — medium · smoke · every argv element of the paused outcome · acceptance · ac-no-placeholder
- a stop's steps reuse the review-stop document's close and enter-phase argv, the close marked operator — medium · smoke · review-stop.json's commands · acceptance · ac-stopped
- a run in review with no pull request suggests publish-pr marked operator — medium · smoke · the review_open outcome's next · acceptance · ac-review-open
- every phax command in resume-instructions.md's bash blocks renders a step of next, in order — medium · metamorphic · the paused outcome's next rendered with shell quoting · acceptance · ac-instructions-same
- the resume contract lists next on the paused, stopped and review_open outcomes — medium · smoke · phax resume --json-schema · acceptance · ac-contract
- the text of a network pause, a stop and a run in review names exactly the steps of next — medium · metamorphic · the --json next of the same state · acceptance · ac-text-same

### Implementation order

1. Read the existing run, pause and stop tests and their helpers.
2. Write the nine tests, unmarked, and see each fail for its stated reason.
3. Mark them as expected to fail, run the file green, and record the observed failures.

### Excluded scope

- Any production code, helper or fixture change.
- The end review's findings in review_open: phase-09.
- session-info and the other commands that report the same states: the second plan.

### Verification

`pnpm test tests/integration/nextStepsRun.acceptance.test.ts` is green with every test marked `.fails`. With the markers removed by hand, each fails on its assertion, as the handoff records.

### Expected handoff content

For each test, the observed failure with its markers removed. How each run state is reached, and the plans and fake providers used. For test 4, the state found with no phase id, or the statement that none exists and which state is tested instead. The reset argv the stop test asserts, after q-stopped-reset. Any deviation from the planned file list, with the reason.

### Commit subject

`test(acceptance): pin the next steps of the run's pauses, stops and review`

### Commit body

Frozen acceptance tests, marked as expected to fail, of what run and resume answer as next steps. A pause lists the recommended resume first and drops resumeCommand. Only the listed steps are marked operator, and no argv holds a placeholder. A stop reuses the review-stop document's commands. A run in review suggests publish-pr. The text, resume-instructions.md and the resume contract say the same.

---

## phase-07 — The run's pauses, stops and review as next steps {#phase-07-run-outcomes}

**Recommended model:** claude-opus-5-6
**Recommended effort:** medium
**Assignment reason:** This phase replaces the run's what's-next model across domain, app and CLI, and is the one owner of the run states the second plan and the inbox reuse: claude-opus-5-6 instead of the default model.

`phax run`, `phax resume` and `phax do` answer `next` on their paused, stopped, review_open and already-in-review outcomes, in place of the paused outcome's `resumeCommand`. The text a person reads and resume-instructions.md are rendered from the same steps. Each state's steps are built once, in src/domain/whatsNext.ts, and match the coverage file's `run#…` states. This phase passes the acceptance tests of tests/integration/nextStepsRun.acceptance.test.ts.

### Detailed instructions

- Rewrite src/domain/whatsNext.ts so that its steps are `NextStep` values of src/schemas/nextStep.ts, and remove its `{ title, detail, command }` interface. A title becomes the step's `why`, with its meaning taken from tests/fixtures/nextSteps/coverage.json. A detail that names no command joins the headline lines. A detail that names a phax command becomes a step. Each scenario's steps follow the coverage file's state, in its order and with its marks: `paused:limit`, `paused:network`, `paused:handoff-turn`, `paused:handoff-refused`, `paused:gates-exhausted/configured`, `/acceptance`, `/protected-paths`, `paused:gate-refused/configured`, `/before-gate`, `paused:no-changes`, `paused:close-refused`, `stopped`, `review_open/no-pull-request`, `review_open/pull-request` and `review_open/process-plan` (added after the steps of the run in review). Add scenarios for the states that have none today (the handoff pauses, the close refusal, the stop). A pause whose protected paths changed while another step also failed gets the protected-paths steps, then the failed step's own steps not already there, never a reset, and the handoff names the order. When the phase id is unknown, a step that needs it is built with `unwrittenStep`, its why naming the phase, and never holds `<phase-id>`. The pull request's URL of a run in review is text in the headline, not a step.
- The stopped state's steps are built from the review-stop document's commands: `close` and `enterPhase` with their argv as is, close marked `operator`, then the reset. The reset's argv is `commands.reset.argv` followed by `--yes`, marked `operator`, as the open question q-stopped-reset recommends. If the operator chose `stop-wins`, it is `commands.reset.argv` exactly. The review-stop document does not change.
- `renderWhatsNext` renders the headline, then each step through a list renderer added to src/domain/nextSteps/render.ts: the why, the mark on an operator step, and the shell-quoted command when the argv is not null. src/app/resumeInstructions.ts renders each step as a `## <why>` heading, followed by its bash block (`commandLine(argv)`) and the mark. `resumeWhenClearCommand` wraps the resume step's rendered command in the caffeinate, systemd-inhibit or sh wait, which stays text, and the step itself follows the file (`phax resume <run> --yes`). The shell remedies that are not phax commands (git checkout or rm of protected paths, the dirty-worktree commands) stay text. Every hand-written phax command in resume-instructions.md becomes a step of its state.
- In src/cli/definitions/runOutcome.ts, the `paused` outcome loses `resumeCommand` and gains a required `next`. The `stopped`, `review_open` and `already-in-review` outcomes gain a required `next`. The dry-run, do-dry-run and preview outcomes stay without one. `pauseOf`, `closeRefusedPause` and the outcomes built in src/cli/definitions/run.ts, resume.ts and do.ts take their `next` from the scenario's steps, and their `lines` are rendered from the same steps. `resumeRetryCommand` and every remaining shell string of a resume in these files are removed or rendered from a step. src/cli/commands/stopOutput.ts renders the stop's commands from the stopped state's steps. src/cli/commands/sessionFailureOutput.ts renders the network pause from the network state's steps. Update the help strings that name `resumeCommand`, then run `pnpm gen:usage-spec` and `pnpm docs:cli`.
- Search the whole test tree for `resumeCommand`, for the old what's-next titles and for the old pause lines (`git grep -n 'resumeCommand\|Next steps:\|Retry once the network' tests`), and update every test in this phase. Extend tests/unit/whatsNext.test.ts into a table: each scenario gives the coverage file's state steps (order, argv with values filled, marks), and no argv holds `<`. Extend tests/unit/resumeInstructions.test.ts: every `phax` command of a bash block is `commandLine` of a step, in order. Add the rows for resume, enter-phase, reset-phase, publish-pr and the close of a stop to tests/unit/nextSteps/approvalMarks.test.ts.
- Remove the expected-failure markers from tests/integration/nextStepsRun.acceptance.test.ts. That is your only change to that file. If a frozen test is wrong, stop and say so in the handoff.
- Do not add the end code review's finding steps to review_open: phase-10 does. Do not give the run family's refusals their steps: phase-08 does.

### Planned files to create

- (none)

### Planned files to edit

- `src/domain/whatsNext.ts`
- `src/domain/nextSteps/render.ts`
- `src/app/resumeInstructions.ts`
- `src/cli/definitions/runOutcome.ts`
- `src/cli/definitions/run.ts`
- `src/cli/definitions/resume.ts`
- `src/cli/definitions/do.ts`
- `src/cli/commands/stopOutput.ts`
- `src/cli/commands/sessionFailureOutput.ts`
- `tests/unit/whatsNext.test.ts`
- `tests/unit/resumeInstructions.test.ts`
- `tests/unit/nextSteps/approvalMarks.test.ts`
- `tests/unit/cli/run.test.ts`
- `tests/unit/cli/runResumeCheckSlot.test.ts`
- `tests/integration/nextStepsRun.acceptance.test.ts`

### Optional files that may be edited

- `src/domain/nextSteps/step.ts`
- `src/domain/interactive/reviewStop.ts`
- `src/app/interactiveStop.ts`
- `src/app/resume.ts`
- `src/cli/definitions/program.ts`
- `tests/unit/cli/sessionFailureOutput.test.ts`
- `tests/unit/reducerHeldStop.test.ts`
- `tests/integration/pausePlainHints.test.ts`
- `tests/integration/handoffRefusedPause.test.ts`
- `tests/integration/networkPause.test.ts`
- `tests/integration/runCommandsAnswers.test.ts`
- `tests/integration/declaredStopRun.test.ts`
- `tests/integration/heldStopRun.test.ts`
- `tests/integration/stoppedRunCommands.test.ts`
- `tests/integration/closeStopNetwork.test.ts`
- `tests/integration/finalReview.test.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`

### Boundary contracts

Producer: src/domain/whatsNext.ts, the one owner of the run states' steps. Consumers: the run, resume and do answers, the text a person reads, resume-instructions.md, and later the commands of the second plan that report the same states (session-info, the inbox). Contract: a state's steps are built once from the scenario, with values phax knows filled in and the others named in `why`; every surface renders them, and none adds a command of its own.

### Test strategy

- each run state's steps equal the coverage file's state in order, argv once filled and marks — small · table · tests/fixtures/nextSteps/coverage.json's run states · in-phase
- no scenario writes a placeholder into an argv, with or without a phase id — small · property · no argv element matching <…> across generated scenarios on a fixed seed · in-phase · ac-no-placeholder
- every phax command in resume-instructions.md renders a step of its state, in order — small · metamorphic · commandLine of the state's steps · in-phase · ac-instructions-same
- resume, enter-phase, reset-phase, publish-pr and a stop's close carry the §5.24 marks — small · table · the §5.24 list · in-phase · ac-approval-marks

### Implementation order

1. whatsNext.ts on the new step shape, with its table test.
2. The list renderer and resumeInstructions.ts.
3. The run answer schema and the outcomes of run, resume and do.
4. stopOutput.ts and sessionFailureOutput.ts, then the help strings and the generated docs.
5. Every test reading the old surfaces, then the acceptance markers removed.

### Excluded scope

- The end review's findings in the review_open outcome: phase-10.
- The run family's refusals and failures (planned files with no change, lock conflicts, preflight refusals): phase-08.
- The dry-run and preview outcomes' next: the second plan.
- The persisted `details.resumeCommand` of the run status.
- Any change to review-stop.json's shape or to coverage.json.

### Verification

tests/integration/nextStepsRun.acceptance.test.ts passes with its markers removed. `git grep -n resumeCommand src/cli` finds nothing. `git grep -n '<phase-id>' src` finds no argv placeholder.

### Expected handoff content

The scenarios of whatsNext.ts and the coverage state each one builds. The composed order for protected paths with another failed step. The reset argv used for the stop, and the q-stopped-reset verdict it follows. How resume-instructions.md renders a step. The help strings changed. Any disagreement with the coverage file, stated and not acted on. Any deviation from the planned file lists, with the reason.

### Commit subject

`feat(run): answer next on pauses, stops and review instead of resumeCommand`

### Commit body

run, resume and do now answer next on their paused, stopped, review_open and already-in-review outcomes, and the paused outcome's resumeCommand is removed. Each state's steps are built once in whatsNext, following the coverage file's order and marks, with the recommended resume first. A stop reuses the review-stop document's commands. The text a person reads and resume-instructions.md are rendered from the same steps, and the wait wrapper stays text around the resume step.

---

## phase-08 — The run family's refusals as next steps {#phase-08-run-refusals}

**Recommended model:** claude-sonnet-5-6
**Recommended effort:** medium

Every refusal and failure of `run`, `resume`, `do` and `reset-phase` whose remedy is a phax command carries it as steps on the error line, rendered in its text, with the follow-ups of a failed run after the cause's steps. The refusals file covers these four commands.

### Detailed instructions

- Follow the refusal pattern phase-04 set and phase-05 reviewed (read phase-05's handoff for any rule it added). Declare a `next` entry on src/cli/definitions/run.ts, resume.ts, do.ts and resetPhase.ts for every declared error tag, `noSteps` or a builder from the error's fields and the decoded input, never from its message.
- Find every remedy of these commands that names a phax command: `git grep -n 'help: \|phax [a-z]' src/domain/errors.ts src/domain/resetPhaseRefusal.ts src/domain/hold.ts src/domain/routing/preflight.ts src/domain/doTask/footprint.ts src/domain/workingTree.ts src/app/resume.ts src/app/resumePreflight.ts src/app/runPreflight.ts src/app/resolveRunRef.ts src/app/loadOrExtractPlan.ts src/app/configSnapshot.ts src/app/recordsSync.ts src/app/worktree.ts src/app/commit.ts src/app/gates.ts src/app/prepareDoTask.ts src/app/executePlan.ts src/cli/definitions/runOutcome.ts src/cli/commands/sessionFailureOutput.ts`. Each such sentence is rendered from its step, and each error exposes its problem lines for the text form. Take the hints of the coverage file's `suggestedByRefusals`: `run: the plan is not approved` gives `approveSteps` (two variants), `resume: the run cannot be resumed, so its plan is run again` gives `run --plan`, and `resume: the run is stuck at a phase` gives `reset-phase <run> <phase> --yes`, marked operator. A plan that does not parse or has lint errors gives `plans lint <path>`. Records not synced give `records sync`. A held lock gives `unlock` when that is today's remedy.
- The run's failure errors of src/cli/definitions/runOutcome.ts (`runError`, `lockConflict`, the failure of a phase that planned changes and made none) carry an own `next` field, lifted by the runner. The phase that made none of its planned changes gets enter-phase, then `reset-phase <run> <phase> --yes` (operator), then resume. The run family's follow-ups (`failWithFollowUps` in src/app/executePlan.ts and the definitions) carry their steps after the cause's. The network retry `help:` line of src/cli/commands/sessionFailureOutput.ts is rendered from a step.
- Add the entries of `run`, `resume`, `do` and `reset-phase` to tests/fixtures/nextSteps/refusals.json, every declared error with its situations or a `sameAs` of a shared entry, adding shared entries where several commands share an error. Add a case to tests/fixtures/nextSteps/refusalCases.ts for every situation with steps. tests/unit/nextSteps/refusalsFile.test.ts must pass unchanged in its rules.
- Search the whole test tree for each message whose help line changed, and update it in this phase. Run `pnpm gen:usage-spec` and `pnpm docs:cli` when a help string changes. Write help strings and refusals by the write-docs skill.

### Planned files to create

- (none)

### Planned files to edit

- `src/domain/errors.ts`
- `src/cli/definitions/run.ts`
- `src/cli/definitions/resume.ts`
- `src/cli/definitions/do.ts`
- `src/cli/definitions/resetPhase.ts`
- `src/cli/definitions/runOutcome.ts`
- `src/cli/commands/sessionFailureOutput.ts`
- `src/app/executePlan.ts`
- `tests/fixtures/nextSteps/refusals.json`
- `tests/fixtures/nextSteps/refusalCases.ts`

### Optional files that may be edited

- `src/domain/resetPhaseRefusal.ts`
- `src/domain/hold.ts`
- `src/domain/routing/preflight.ts`
- `src/domain/doTask/footprint.ts`
- `src/domain/workingTree.ts`
- `src/domain/nextSteps/artifactSteps.ts`
- `src/app/resume.ts`
- `src/app/resumePreflight.ts`
- `src/app/runPreflight.ts`
- `src/app/resolveRunRef.ts`
- `src/app/loadOrExtractPlan.ts`
- `src/app/configSnapshot.ts`
- `src/app/recordsSync.ts`
- `src/app/worktree.ts`
- `src/app/commit.ts`
- `src/app/gates.ts`
- `src/app/prepareDoTask.ts`
- `src/cli/definitions/shared.ts`
- `src/cli/commands/runLayers.ts`
- `tests/unit/nextSteps/approvalMarks.test.ts`
- `tests/unit/cli/run.test.ts`
- `tests/unit/cli/sessionFailureOutput.test.ts`
- `tests/unit/resetPhaseRefusal.test.ts`
- `tests/integration/confirmResumeReset.test.ts`
- `tests/integration/preflightRefusalGoldens.test.ts`
- `tests/integration/resumePreviewRecorded.test.ts`
- `tests/integration/runCommandsAnswers.test.ts`
- `tests/integration/sessionFailureReport.test.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`

### Boundary contracts

Producer: the run use cases and the run commands' definitions. Consumer: the runner's error line and text. Contract: each declared error of run, resume, do and reset-phase has a `next` entry; a run failure built in the CLI carries its steps in its own `next` field; follow-ups' steps come after the cause's; `fields`, exit codes and tags do not change.

### Test strategy

- every declared error of run, resume, do and reset-phase has its refusals-file entry, and each situation with steps builds the file's steps — small · contract · tests/fixtures/nextSteps/refusals.json against the built catalogue and refusalCases.ts · in-phase · ac-refusals-file
- a run that failed with follow-ups lists the cause's steps first, then each follow-up's — small · example · the expected error line · in-phase · ac-followup
- the text of a run refusal names its steps once and no command next does not carry — small · metamorphic · the same refusal's --json next · in-phase · ac-text-same

### Implementation order

1. Inventory the run family's remedies that name a phax command.
2. The errors' sentences and problem lines rendered from their steps.
3. The definitions' next maps and the run failure errors' next field.
4. The follow-ups' steps, then the refusals file entries and cases.
5. Every test reading a changed message.

### Excluded scope

- The paused, stopped and review outcomes: phase-07 built them.
- Review, finding and the other families: phase-10, phase-11 and phase-12.
- Making the next map required: phase-12.
- The interrupt notes (exit 130), which stay text.

### Verification

refusalsFile.test.ts passes with the four run commands listed. `git grep -n 'help: .*phax ' src/app/resume*.ts src/app/runPreflight.ts src/cli/definitions/runOutcome.ts` finds no command sentence that is not rendered from a step.

### Expected handoff content

The run family's errors given steps, and those given `noSteps`, with why. The shared entries added to the refusals file. Every message whose text changed and the tests updated for it. Any disagreement with the coverage file's hints, stated and not acted on. Any deviation from the planned file lists, with the reason.

### Commit subject

`feat(run): give the run family's refusals their next steps`

### Commit body

Every refusal and failure of run, resume, do and reset-phase whose remedy is a phax command now carries it as steps on the error line, rendered in its text from the same step: approving an unapproved plan, linting a plan that does not parse, syncing records, resetting a stuck phase. A failed run lists its follow-ups' steps after the cause's. The refusals file covers the four commands.

---

## phase-09 — Acceptance tests of code review findings and finding fix {#phase-09-review-acceptance}

**Recommended model:** claude-sonnet-5-6
**Recommended effort:** high
**Assignment reason:** A frozen acceptance test can be repaired only by restarting the run, and these tests need fake reviews, real commits on and off the base branch and a faked pull request: the default model at high effort.
**Acceptance phase:** passed by phase-10
**Acceptance test files:** `tests/integration/nextStepsReview.acceptance.test.ts`

Frozen acceptance tests state, through the real CLI, that a headless code review with findings names a `phax finding fix` step per finding, then the session step or why it cannot reopen, and nothing when there is no finding. They state that the end of a run lists the findings before `publish-pr`, that `finding fix --commit` warns about a commit a rebase could lose and answers its follow-ups, and that the review-code and finding fix contracts publish `next`. Each test is marked as expected to fail.

### Detailed instructions

- Write tests/integration/nextStepsReview.acceptance.test.ts. Each test runs phax from source through tests/helpers/boundedSpawn.ts, in its own temporary repository and phax home, with fake providers (tests/helpers/fakeProviderCli.ts) and, where a pull request is needed, the fake GitHub CLI the existing finding tests use. No test reads a real home or the global git config. Build every state the way phax writes it: the run through `phax run --plan`, the review through `phax review-code --headless`, the fix through `phax finding fix`. Read first tests/integration/reviewCodeHeadless.test.ts, headlessCodeReviewRunEnd.test.ts, findingFix.test.ts, findingFixFollow.test.ts, findingPullRequestLocal.test.ts and findingList.test.ts. Parse outputs as `unknown` and narrow them with local readers, and use `if (x === undefined) throw`, never `!`.
- Test 1, ac-review-findings. A run whose headless code review reports F1 and F2 in that order, its review session reopenable. `phax review-code <run> --headless --json` answers with no `fixHint` key. `next[0]` and `next[1]` have `argv` null, and a `why` that names the run and F1 (then F2), contains `phax finding fix <run> <id> --by <who> -- <paths>` with the run and the id filled in, and names who fixes it and the paths as the missing values. `next[2].argv` is ["phax","review-code","<run>"].
- Test 2, ac-review-session-closed. One finding, and a provider whose review session phax cannot reopen. Read `codeReviewFixHint` in src/domain/review/codeReviewFindings.ts to find which provider's adapter answers `unsupported`, and use it. The step after the finding step has `argv` null and a `why` that says why the session cannot be reopened.
- Test 3, ac-review-empty. A headless review with no finding answers `"next": []` and no `fixHint` key.
- Test 4, ac-review-open-findings. A run whose end code review (review.code enabled) reports F1, with no pull request open. `phax run --plan <plan> --json` answers `review_open`, and its `next` holds F1's finding step (`argv` null, `why` naming F1) before the step whose argv is ["phax","publish-pr","<run>"].
- Test 5, ac-fix-commit-untrailered. A commit on the run's branch, not on the base branch, made with git and without fix trailers. F1 is the run's only open finding, and the run has an open pull request. `phax finding fix <run> F1 --commit <sha> --by operator --json` records F1 as fixed and exits 0. Stderr carries a `note` line whose text names the commit and F1 and says that a rebase can lose it. The answer's `next` is exactly one step with `argv` null whose `why` contains `phax finding fix <run> F1 --commit` and names the new commit's sha as the missing value.
- Test 6, ac-fix-commit-phax-made. F1 the only open finding, with an open pull request. `phax finding fix <run> F1 --by operator -- <path> --json` writes no missing-trailer warning and answers `"next": []`.
- Test 7, ac-fix-commit-open-findings. The open findings F1 and F2. `phax finding fix <run> F1 --by operator -- <path> --json` answers `next` as exactly one step, `argv` ["phax","finding","list","<run>"] with `approval` `none`.
- Test 8, ac-fix-commit-publish. F1 the only open finding, and no pull request. The same call answers `next` as exactly one step, `argv` ["phax","publish-pr","<run>"] with `approval` `operator`.
- Test 9, ac-fix-commit-on-base. A commit without fix trailers that is already on the base branch, F1 the only open finding, with an open pull request. `phax finding fix <run> F1 --commit <sha> --by operator --json` writes no missing-trailer warning and answers `"next": []`.
- Test 10, ac-contract. `phax review-code --json-schema` and `phax finding fix --json-schema` list `next` in their outputs, and the review-code output has no `fixHint`.
- Test 11, ac-text-same. Tests 1 and 5 without `--json`. The text names each step with its why, and no phax command as a next step that `next` does not carry.
- Mark every test with `it.fails`. Before committing, remove the markers locally, confirm that each test fails on its assertion for the reason its criterion names (a `fixHint` key, no `next`, no warning), not on setup, an import or a type, and restore them. Record each observed failure in the handoff.

### Planned files to create

- `tests/integration/nextStepsReview.acceptance.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Boundary contracts

Consumer: an agent that fixes a run's code review findings and records the fixes, with `--json`. Producer: `phax review-code --headless`, the run-end code review in `phax run`, and `phax finding fix`. Contract under test: one finding step per finding, `argv` null with who fixes it and the paths named as missing; then the session step, or why the session cannot reopen; `[]` without findings; the findings before publish-pr at the end of a run; the missing-trailer warning as a note that refuses nothing; and finding fix's follow-ups in the coverage file's order.

### Test strategy

- a headless review with F1 and F2 answers a finding step per finding, then the session step, and no fixHint — medium · smoke · the review-code --headless --json answer · acceptance · ac-review-findings
- a session that cannot be reopened gives a null argv saying why — medium · smoke · the step after the finding step · acceptance · ac-review-session-closed
- a review without findings answers next as the empty list and no fixHint — medium · smoke · the review-code --headless --json answer · acceptance · ac-review-empty
- the end review's finding step comes before publish-pr in a run's review_open — medium · smoke · the order of next in the run's answer · acceptance · ac-review-open-findings
- recording an untrailered commit off the base warns, records the fix, exits 0, and answers the rebase step — medium · smoke · the note line, the exit code, the recorded fate and next · acceptance · ac-fix-commit-untrailered
- a commit phax made with its trailers is not warned about and suggests nothing once a pull request is open — medium · smoke · stderr and the finding fix answer · acceptance · ac-fix-commit-phax-made
- a fix that leaves other findings open suggests finding list — medium · smoke · the finding fix answer's next · acceptance · ac-fix-commit-open-findings
- the last fix of a run with no pull request suggests publish-pr marked operator — medium · smoke · the finding fix answer's next · acceptance · ac-fix-commit-publish
- a commit already on the base branch is not warned about — medium · smoke · stderr and the finding fix answer · acceptance · ac-fix-commit-on-base
- the review-code and finding fix contracts list next and review-code lists no fixHint — medium · smoke · phax review-code --json-schema and phax finding fix --json-schema · acceptance · ac-contract
- the text of a review with findings and of a warned fix names exactly the steps of next — medium · metamorphic · the same state's --json next · acceptance · ac-text-same

### Implementation order

1. Read the existing review, finding and pull-request tests and their fakes.
2. Write the eleven tests, unmarked, and see each fail for its stated reason.
3. Mark them as expected to fail, run the file green, and record the observed failures.

### Excluded scope

- Any production code, helper or fixture change.
- finding list, dismiss, defer and post answers, and the compliance review: the second plan, except what finding fix's shared output gives dismiss and defer in phase-10.

### Verification

`pnpm test tests/integration/nextStepsReview.acceptance.test.ts` is green with every test marked `.fails`. With the markers removed by hand, each fails on its assertion, as the handoff records.

### Expected handoff content

For each test, the observed failure with its markers removed. How each state is reached: the fake reviewer's answers, the provider whose session cannot reopen, how the open pull request is faked, and how a commit is put on the base branch. Any deviation from the planned file list, with the reason.

### Commit subject

`test(acceptance): pin the next steps of code review findings and finding fix`

### Commit body

Frozen acceptance tests, marked as expected to fail. A headless code review names a finding fix step per finding, then the review session or why it cannot reopen, and nothing without findings. A run in review lists its end review's findings before publish-pr. Recording a commit without fix trailers off the base branch warns that a rebase could lose it, and finding fix answers its follow-ups. The contracts publish next and drop fixHint.

---

## phase-10 — Code review findings and finding fix as next steps {#phase-10-review-finding-steps}

**Recommended model:** claude-opus-5-6
**Recommended effort:** medium
**Assignment reason:** This phase adds a check no code makes yet (whether a recorded commit can be lost), carries the end review's findings out of executePlan into the run's answer, and owns the finding steps the second plan reuses: claude-opus-5-6 instead of the default model.

`phax review-code --headless` answers `next` with a finding step per finding and the session step, in place of `fixHint`. A run that reaches review lists its end review's findings before `publish-pr`. `phax finding fix` warns about a recorded commit a rebase could lose and answers its follow-ups, and so do `finding dismiss` and `finding defer`, which share its answer. The review and finding commands' refusals carry their steps. This phase passes the acceptance tests of tests/integration/nextStepsReview.acceptance.test.ts.

### Detailed instructions

- Create src/domain/nextSteps/findingSteps.ts. `findingStep(run, id)` gives `argv` null, `approval` `none`, and a `why` that names the finding by its id, says to fix it, and gives `phax finding fix <run> <id> --by <who> -- <paths>` with who fixes it and the paths as the missing values (`unwrittenStep`). `sessionStep(run, session)` gives `phax review-code <run>` when the recorded session's provider resumes through phax, and otherwise `argv` null with a `why` saying why it cannot be reopened (the adapter's `unsupported` text). Move that check out of `codeReviewFixHint` in src/domain/review/codeReviewFindings.ts, and remove `codeReviewFixHint`. `reviewFindingSteps(run, openIds, session)` gives one finding step per finding in the review's order, then the session step, and `[]` when there is none. `fixFollowUps(run, { untrailered, openCodeReviewFindings, pullRequest })` gives, in order: the missing-trailer step when it applies (`argv` null, a why saying to record the new commit after such a rebase with `phax finding fix <run> <ids> --commit <sha> --by <who>`, the sha named as the new commit's), then `finding list <run>` while code review findings are open, or `publish-pr <run>` (operator) when none is open and the run has no pull request, else nothing. The meaning of each why is taken from the coverage file's `review-code`, `run#review_open/findings` and `finding fix` states.
- In src/cli/definitions/review.ts, the headless output loses `fixHint` and gains a required `next` from `reviewFindingSteps`. Its text renders the fix lines from the same steps. The interactive output is unchanged. In src/app/executePlan.ts, the run-end code review's `[phax] Code review:` line keeps the counts and renders the fix lines from the same steps, and the run's result carries the open finding ids and the session step out to src/cli/definitions/run.ts, resume.ts and do.ts. Their review_open outcome adds the `review_open/findings` steps in src/domain/whatsNext.ts (its review_open scenario gains the findings), before publish-pr, open, shell, enter and archive.
- In src/app/findingFix.ts, after `--commit <sha>` is resolved, decide whether the commit can be lost. It cannot when it is already on the base branch (reuse the merge-base check that is already there), or when it carries the run's `Finding-Run` trailer and the `Finding` trailer of every named finding. Otherwise, the use case returns which findings' trailers are missing. The fate is still recorded, the pull request still commented, and the call still exits 0. src/cli/definitions/finding.ts writes the warning as a note on stderr, naming the commit, the findings whose trailers are missing, and that a rebase that changes the commit's diff will make phax lose it. `FindingFixOutput` gains a required `next` from `fixFollowUps`, for fix, dismiss and defer alike (src/app/findingSettle.ts reports the open findings and the pull request the same way). The text renders the steps.
- Give the refusals of review-code, review-compliance, review-handoff, publish-pr and finding list, fix, dismiss, defer and post their steps by the pattern phase-04 set, after reading phase-05's handoff: `next` maps on review.ts, finding.ts and publishPr.ts, sentences rendered from steps in src/app/findingFix.ts, findingList.ts, findingSettle.ts, findingFateRecords.ts, writeReviewRecord.ts, reviewEntry.ts and src/domain/findings/landed.ts. The coverage file's hints: `finding fix, finding post: the run has no such finding` gives `finding list <run>`, a missing records clone gives `records sync`, and a failed review gives the retry command it names today. Add these nine commands' entries to tests/fixtures/nextSteps/refusals.json, with their cases in refusalCases.ts.
- Write tests/unit/nextSteps/findingSteps.test.ts as a table: finding steps in order, the session step and its unsupported variant, and the follow-ups for each combination of warned, open findings and pull request, against the coverage file's states. Add finding dismiss, finding defer and publish-pr rows to tests/unit/nextSteps/approvalMarks.test.ts. Update tests/unit/review/codeReviewFindings.test.ts, and search the tests for `fixHint` and the old hint sentences (`git grep -n 'fixHint\|Fix them in the session' tests`).
- Remove the expected-failure markers from tests/integration/nextStepsReview.acceptance.test.ts. That is your only change to that file. If a frozen test is wrong, stop and say so in the handoff.
- Run `pnpm gen:usage-spec` and `pnpm docs:cli` when a help string changes (the finding fix help states its answer's keys). Write help strings and refusals by the write-docs skill. The exact wording of the warning is yours, held to that skill.

### Planned files to create

- `src/domain/nextSteps/findingSteps.ts`
- `tests/unit/nextSteps/findingSteps.test.ts`

### Planned files to edit

- `src/domain/review/codeReviewFindings.ts`
- `src/domain/whatsNext.ts`
- `src/app/executePlan.ts`
- `src/app/findingFix.ts`
- `src/app/findingSettle.ts`
- `src/cli/definitions/review.ts`
- `src/cli/definitions/finding.ts`
- `src/cli/definitions/publishPr.ts`
- `src/cli/definitions/run.ts`
- `src/cli/definitions/resume.ts`
- `src/cli/definitions/do.ts`
- `src/cli/definitions/runOutcome.ts`
- `tests/fixtures/nextSteps/refusals.json`
- `tests/fixtures/nextSteps/refusalCases.ts`
- `tests/unit/review/codeReviewFindings.test.ts`
- `tests/unit/nextSteps/approvalMarks.test.ts`
- `tests/integration/nextStepsReview.acceptance.test.ts`

### Optional files that may be edited

- `src/domain/errors.ts`
- `src/domain/findings/landed.ts`
- `src/app/findingList.ts`
- `src/app/findingFateRecords.ts`
- `src/app/writeReviewRecord.ts`
- `src/app/reviewEntry.ts`
- `src/app/reviewCode.ts`
- `src/app/findingLanded.ts`
- `src/cli/definitions/shared.ts`
- `tests/unit/whatsNext.test.ts`
- `tests/unit/cli/reviewCompliance.test.ts`
- `tests/integration/reviewCodeHeadless.test.ts`
- `tests/integration/headlessCodeReviewRunEnd.test.ts`
- `tests/integration/findingFix.test.ts`
- `tests/integration/findingFixFollow.test.ts`
- `tests/integration/findingSettle.test.ts`
- `tests/integration/reviewCommandsJson.test.ts`
- `tests/integration/runReviews.test.ts`
- `tests/integration/finalReview.test.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`

### Boundary contracts

Producer: src/domain/nextSteps/findingSteps.ts, the one owner of the finding, session and fix follow-up steps, and src/app/findingFix.ts, which says whether a recorded commit can be lost. Consumers: the review-code headless answer, the run's review_open outcome, the finding fix, dismiss and defer answers, and later finding list in the second plan. Contract: one finding step per finding with who fixes it and the paths missing; the session step or why it cannot reopen; the follow-ups in the coverage file's order; a warning that refuses nothing and is not written for a commit on the base branch or one carrying the trailers.

### Test strategy

- finding steps, the session step and the fix follow-ups equal the coverage file's states in order, argv and marks — small · table · the coverage file's review-code, run review_open findings and finding fix states · in-phase
- a commit on the base branch or one carrying every named trailer is never flagged, and any other is flagged with the findings whose trailers are missing — medium · table · commits made in a temporary repository with and without each trailer · in-phase · ac-fix-commit-on-base
- finding dismiss and defer and publish-pr carry the §5.24 marks — small · table · the §5.24 list · in-phase · ac-approval-marks
- every declared error of the review and finding commands has its refusals-file entry, and each situation with steps builds the file's steps — small · contract · tests/fixtures/nextSteps/refusals.json against the built catalogue and refusalCases.ts · in-phase · ac-refusals-file

### Implementation order

1. findingSteps.ts with its table test, and codeReviewFixHint removed.
2. The trailer check in findingFix.ts, then the warning and next of finding fix, dismiss and defer.
3. The review-code headless answer and its text.
4. The run-end review in executePlan.ts and the review_open findings in whatsNext.ts and the run answers.
5. The review and finding refusals, the refusals file entries and cases.
6. Every test reading fixHint or the old hints, then the acceptance markers removed.

### Excluded scope

- finding list's and finding post's answers, and the compliance review's answer: the second plan.
- A regression test before a fix, and a fix run as a phax run (docs/briefs/finding-fix-runs.md).
- Steps for each compliance finding.
- Sessions, lifecycle, plans, records and setup refusals: phase-11 and phase-12.

### Verification

tests/integration/nextStepsReview.acceptance.test.ts passes with its markers removed. `git grep -n 'fixHint\|codeReviewFixHint' src` finds nothing. The warning is written as a `note` line under `--json` and as a line on stderr without it.

### Expected handoff content

The signatures of findingSteps.ts. How the run's result carries the end review's findings to the review_open outcome. The trailer check and the exact warning text. The review and finding errors given steps, and those given `noSteps`. Any disagreement with the coverage file, stated and not acted on. Any deviation from the planned file lists, with the reason.

### Commit subject

`feat(review): name finding fix for each finding and warn about untrailered fixes`

### Commit body

review-code --headless answers next in place of fixHint: a finding fix step per finding, with who fixes it and the paths as the missing values, then the review session or why it cannot reopen. A run in review lists its end review's findings before publish-pr. finding fix --commit warns, without refusing, when the commit is off the base branch and lacks the Finding-Run or Finding trailers a rebase needs. fix, dismiss and defer answer their follow-ups: the new commit after such a rebase, finding list while findings are open, or publish-pr. The review and finding refusals carry their steps.

---

## phase-11 — Plans, records, setup and agent refusals as next steps {#phase-11-plans-records-setup-refusals}

**Recommended model:** claude-sonnet-5-6
**Recommended effort:** medium

Every refusal of the plans, records, setup, configuration and agent commands whose remedy is a phax command carries it as steps, rendered in its text, and the refusals file covers these commands.

### Detailed instructions

- Follow the refusal pattern phase-04 set, after reading phase-05's handoff. The commands are: plans status, overlap, lint, overview and estimate; records init, sync, status, list and explain; init, validate, schema upgrade, skills install, security status, completions, report and cost backfill; agent models, resolve, probe and setup providers. Declare a `next` entry for every declared error of each, `noSteps` or a builder from the error's fields and the decoded input.
- Find every remedy that names a phax command: `git grep -n 'help: \|run `phax\|`phax [a-z]' src/cli/definitions/plans*.ts src/cli/definitions/records*.ts src/cli/definitions/init.ts src/cli/definitions/validate.ts src/cli/definitions/schema.ts src/cli/definitions/agent.ts src/cli/definitions/completions.ts src/cli/definitions/report.ts src/cli/definitions/cost.ts src/cli/commands/reportConfigError.ts src/app/loadConfig.ts src/app/loadPlan.ts src/app/loadRouting.ts src/app/estimatePlan.ts src/app/planIntrinsicLint.ts src/app/recordsSync.ts src/app/report.ts src/app/skills/installSkill.ts src/app/resolveSessionDoctrine.ts src/domain/routing/refusal.ts src/domain/doctrine/principles.ts src/domain/session/codexFlags.ts src/domain/records/destination.ts src/schemas/persisted.ts src/infra/providers/dispatcher.ts src/infra/providers/mistralVibe.ts`. Render each sentence from its step and expose the problem lines. The coverage file's hints guide the steps: `plans estimate: some runs have no cost ledger` gives `cost backfill`, `every command: the configuration is invalid` gives `validate`, and the records refusals give `records sync` or `records init`. Agent setup providers `--yes` is marked operator. A remedy that is not a phax command (edit phax.json, install a tool, fix the network) stays text. An answer's own shell string, such as records status's `remedy` key, is an answer, which the second plan changes: leave it.
- An error that every command shares (an invalid configuration, an older configuration, a legacy run) gets one `shared` entry in tests/fixtures/nextSteps/refusals.json, which each command's error points at with `sameAs`. Add every listed command's entry, and a case in refusalCases.ts for every situation with steps.
- Search the whole test tree for each message whose help line changed, and update it here. Run `pnpm gen:usage-spec` and `pnpm docs:cli` when a help string changes. Write help strings and refusals by the write-docs skill.

### Planned files to create

- (none)

### Planned files to edit

- `src/domain/errors.ts`
- `src/cli/definitions/plansStatus.ts`
- `src/cli/definitions/plansOverlap.ts`
- `src/cli/definitions/plansLint.ts`
- `src/cli/definitions/plansOverview.ts`
- `src/cli/definitions/plansEstimate.ts`
- `src/cli/definitions/records.ts`
- `src/cli/definitions/recordsExplain.ts`
- `src/cli/definitions/init.ts`
- `src/cli/definitions/validate.ts`
- `src/cli/definitions/schema.ts`
- `src/cli/definitions/agent.ts`
- `src/cli/definitions/completions.ts`
- `src/cli/definitions/report.ts`
- `src/cli/definitions/cost.ts`
- `src/cli/definitions/shared.ts`
- `tests/fixtures/nextSteps/refusals.json`
- `tests/fixtures/nextSteps/refusalCases.ts`

### Optional files that may be edited

- `src/cli/definitions/program.ts`
- `src/cli/commands/reportConfigError.ts`
- `src/app/loadConfig.ts`
- `src/app/loadPlan.ts`
- `src/app/loadRouting.ts`
- `src/app/estimatePlan.ts`
- `src/app/planIntrinsicLint.ts`
- `src/app/recordsSync.ts`
- `src/app/report.ts`
- `src/app/skills/installSkill.ts`
- `src/app/resolveSessionDoctrine.ts`
- `src/domain/routing/refusal.ts`
- `src/domain/doctrine/principles.ts`
- `src/domain/session/codexFlags.ts`
- `src/domain/records/destination.ts`
- `src/schemas/persisted.ts`
- `src/infra/providers/dispatcher.ts`
- `src/infra/providers/mistralVibe.ts`
- `tests/unit/nextSteps/approvalMarks.test.ts`
- `tests/unit/cli/schemaUpgrade.test.ts`
- `tests/unit/cli/plansInspectionContracts.test.ts`
- `tests/unit/recordsDestination.test.ts`
- `tests/integration/plansInspectionJson.test.ts`
- `tests/integration/recordsSync.test.ts`
- `tests/integration/confirmPruneProviders.test.ts`
- `tests/integration/agentGroupJson.test.ts`
- `tests/integration/preflightRefusalGoldens.test.ts`
- `tests/integration/groupCommandsJson.test.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`

### Boundary contracts

Producer: the plans, records, setup, configuration and agent commands and the use cases behind them. Consumer: the runner's error line and text. Contract: every declared error of these commands has a `next` entry, from its fields and the decoded input, and a shared error is stated once in the refusals file; `fields`, exit codes and tags do not change.

### Test strategy

- every declared error of the plans, records, setup and agent commands has its refusals-file entry, and each situation with steps builds the file's steps — small · contract · tests/fixtures/nextSteps/refusals.json against the built catalogue and refusalCases.ts · in-phase · ac-refusals-file
- agent setup providers --yes carries the operator mark — small · table · the §5.24 list · in-phase · ac-approval-marks
- the text of a refusal of these families names its steps once and no command next does not carry — small · metamorphic · the same refusal's --json next · in-phase · ac-text-same

### Implementation order

1. Inventory the remedies that name a phax command in these families.
2. The shared entries for errors every command shares.
3. Each command's next map and the sentences rendered from steps.
4. The refusals file entries and cases, then every test reading a changed message.

### Excluded scope

- The answers of these commands (plans lint, records status and list, init, prune dry run, …): the second plan.
- Sessions, lifecycle and handoff commands, and making the next map required: phase-12.
- A phax command that pushes the records: none exists, and none is added.

### Verification

refusalsFile.test.ts passes with every listed command present. `git grep -n 'run `phax' src/app src/domain` finds no command sentence in these families that is not rendered from a step.

### Expected handoff content

The errors given steps, and those given `noSteps`, with why. The shared entries of the refusals file. Every message whose text changed and the tests updated. Any disagreement with the coverage file's hints, stated and not acted on. Any deviation from the planned file lists, with the reason.

### Commit subject

`feat(cli): give the plans, records, setup and agent refusals their next steps`

### Commit body

Every refusal of the plans, records, setup, configuration and agent commands whose remedy is a phax command now carries it as steps, rendered in its text from the same step: validate an invalid configuration, sync or initialise the records, backfill a cost ledger. An error every command shares is stated once in the refusals file.

---

## phase-12 — The last refusals, and every declared error held to the file {#phase-12-last-refusals}

**Recommended model:** claude-sonnet-5-6
**Recommended effort:** medium

The sessions, lifecycle and handoff commands' refusals carry their steps. Every pair of a command and a declared error in the catalogue now has an entry in the refusals file, the compiler requires a `next` entry for every declared error, and the coverage file no longer holds `suggestedByRefusals`.

### Detailed instructions

- Follow the refusal pattern phase-04 set, after reading phase-05's handoff, for enter, enter-phase, session-info, shell, path, open, ls, archive, prune, unlock, adjust-plan, brief, architecture and handoff justify, add, check and deviations. Find the remedies with `git grep -n 'help: \|`phax [a-z]' src/cli/definitions/sessions.ts src/cli/definitions/sessionInfo.ts src/cli/definitions/path.ts src/cli/definitions/ls.ts src/cli/definitions/archive.ts src/cli/definitions/prune.ts src/cli/definitions/unlock.ts src/cli/definitions/adjustPlan.ts src/cli/definitions/brief.ts src/cli/definitions/architecture.ts src/cli/definitions/handoff.ts src/app/archive.ts src/app/phaseFolder.ts src/app/handoffCommands.ts src/domain/handoff/draft.ts`. `prune <runs> --yes` is marked operator, and no step carries `--force`, even where today's sentence names it: such a remedy stays text. Steps of commands that run inside a phase worktree (brief, architecture, handoff) name only commands the phase guard allows there, and the runner's caller rule nulls any other.
- Make the `next` map required in src/cli/commandLibrary/contract/command.ts: `readonly next: { readonly [K in E["_tag"]]: … }`, like `exits`. Remove the runner's fallback for an absent entry in src/cli/commandLibrary/commander/run.ts, keeping the error's own `next` field for a wrapper error (a wrapper's entry reads that field). The compiler now names any definition that misses a tag. Fix each definition the compiler names, and add its pair to the refusals file. Update the command library's conformance programs and tests that define commands.
- Complete tests/fixtures/nextSteps/refusals.json: every command and declared error of the catalogue has exactly one entry. Extend tests/unit/nextSteps/refusalsFile.test.ts with the completeness check: every pair of `catalogue(program)` has an entry, and every entry names a pair. Add the check that the coverage file holds no `suggestedByRefusals`. Remove the `suggestedByRefusals` key from every entry of tests/fixtures/nextSteps/coverage.json, and change nothing else in that file. The `neverSuggested` check of the second plan reads the refusals file from now on.
- Add the prune row to tests/unit/nextSteps/approvalMarks.test.ts, which now holds every step of the §5.24 list. Search the whole test tree for each message whose help line changed, and update it here. Run `pnpm gen:usage-spec` and `pnpm docs:cli` when a help string changes. Write help strings and refusals by the write-docs skill.

### Planned files to create

- (none)

### Planned files to edit

- `src/cli/commandLibrary/contract/command.ts`
- `src/cli/commandLibrary/commander/run.ts`
- `src/cli/definitions/sessions.ts`
- `src/cli/definitions/sessionInfo.ts`
- `src/cli/definitions/path.ts`
- `src/cli/definitions/ls.ts`
- `src/cli/definitions/archive.ts`
- `src/cli/definitions/prune.ts`
- `src/cli/definitions/unlock.ts`
- `src/cli/definitions/adjustPlan.ts`
- `src/cli/definitions/brief.ts`
- `src/cli/definitions/architecture.ts`
- `src/cli/definitions/handoff.ts`
- `tests/fixtures/nextSteps/refusals.json`
- `tests/fixtures/nextSteps/refusalCases.ts`
- `tests/fixtures/nextSteps/coverage.json`
- `tests/unit/nextSteps/refusalsFile.test.ts`
- `tests/unit/nextSteps/approvalMarks.test.ts`

### Optional files that may be edited

- `src/domain/errors.ts`
- `src/domain/handoff/draft.ts`
- `src/app/archive.ts`
- `src/app/phaseFolder.ts`
- `src/app/handoffCommands.ts`
- `src/cli/definitions/shared.ts`
- `src/cli/definitions/program.ts`
- `src/cli/commandLibrary/contract/conformance/cases.ts`
- `src/cli/commandLibrary/contract/conformance/suite.ts`
- `src/cli/commandLibrary/contract/define.ts`
- `src/cli/definitions/artifactTransitions.ts`
- `src/cli/definitions/artifactDecide.ts`
- `src/cli/definitions/artifactNew.ts`
- `src/cli/definitions/artifactRevise.ts`
- `src/cli/definitions/artifactStatus.ts`
- `src/cli/definitions/artifactSchema.ts`
- `src/cli/definitions/artifactMigrations.ts`
- `src/cli/definitions/artifact.ts`
- `src/cli/definitions/run.ts`
- `src/cli/definitions/resume.ts`
- `src/cli/definitions/do.ts`
- `src/cli/definitions/resetPhase.ts`
- `src/cli/definitions/review.ts`
- `src/cli/definitions/finding.ts`
- `src/cli/definitions/publishPr.ts`
- `src/cli/definitions/plansStatus.ts`
- `src/cli/definitions/plansOverlap.ts`
- `src/cli/definitions/plansLint.ts`
- `src/cli/definitions/plansOverview.ts`
- `src/cli/definitions/plansEstimate.ts`
- `src/cli/definitions/records.ts`
- `src/cli/definitions/recordsExplain.ts`
- `src/cli/definitions/init.ts`
- `src/cli/definitions/validate.ts`
- `src/cli/definitions/schema.ts`
- `src/cli/definitions/agent.ts`
- `src/cli/definitions/completions.ts`
- `src/cli/definitions/report.ts`
- `src/cli/definitions/cost.ts`
- `tests/unit/commandLibrary/commander/json.test.ts`
- `tests/unit/commandLibrary/commander/lifecycleGains.test.ts`
- `tests/unit/commandLibrary/commander/programGains.test.ts`
- `tests/unit/commandLibrary/commander/runSessionGains.test.ts`
- `tests/unit/commandLibrary/commander/policies.test.ts`
- `tests/unit/cli/runnerCommandContracts.test.ts`
- `tests/integration/pruneCommand.test.ts`
- `tests/integration/lifecycleCommandsJson.test.ts`
- `tests/integration/phaseGuard.test.ts`
- `tests/integration/stoppedRunCommands.test.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`

### Boundary contracts

Producer: every command definition, through its required `next` map. Consumer: the runner and the refusals-file test. Contract: the compiler requires an entry for every declared error tag; the refusals file holds exactly one entry per catalogue pair; the coverage file holds no `suggestedByRefusals`, and the refusals file states every refusal's steps in its place.

### Test strategy

- every command and declared error of the catalogue has exactly one refusals-file entry, and the coverage file holds no suggestedByRefusals — small · contract · catalogue(program) against tests/fixtures/nextSteps/refusals.json and coverage.json · in-phase · ac-refusals-file
- every step of both files names a command and options the CLI has — small · table · the built catalogue's command names and input schemas · in-phase · ac-dead-step
- every step marked operator is in the §5.24 list and every listed step is marked operator, prune included — small · table · the §5.24 list · in-phase · ac-approval-marks

### Implementation order

1. The sessions, lifecycle and handoff commands' steps and entries.
2. The next map made required, and every definition the compiler names.
3. The refusals file completed and the completeness check added.
4. suggestedByRefusals removed from coverage.json, then the whole test tree run.

### Excluded scope

- The answers of these commands (session-info, prune dry run, handoff add, …): the second plan.
- The catalogue's list of commands that suggest nothing: the second plan.
- Any change to coverage.json other than removing suggestedByRefusals.

### Verification

`pnpm typecheck` fails when a definition's `next` misses a tag: check it once by removing one entry, then put it back. refusalsFile.test.ts passes its completeness check. `git grep -n suggestedByRefusals tests/fixtures` finds nothing.

### Expected handoff content

The commands of this phase given steps, and those given `noSteps`. The definitions the compiler named once the map was required, and how each was fixed. A confirmation that only `suggestedByRefusals` changed in coverage.json. Any deviation from the planned file lists, with the reason.

### Commit subject

`feat(cli): require next steps for every declared error`

### Commit body

The sessions, lifecycle and handoff refusals now carry their steps too, so every declared error of every command has a next entry, which the compiler requires like its exit code. The refusals file holds one entry per command and declared error, and replaces the coverage file's suggestedByRefusals, which is removed.

---

## phase-13 — Document next steps, the message-line format and the upgrade {#phase-13-docs}

**Recommended model:** claude-sonnet-5-6
**Recommended effort:** medium

An agent author learns from docs/json-output.md how to read `next` on an error line and on the answers that carry it, what `approval` means, that every message line names its format, and which commands hand over the terminal. docs/upgrading.md has a 0.53.0 section naming what a script must change, and docs/findings.md says how each finding is fixed and what the missing-trailer warning means.

### Detailed instructions

- Rewrite docs/json-output.md by the write-docs skill, rewriting each paragraph a change touches whole. Cover: the five message lines with `$schema` first, naming `message-line`; `next` on every error line, always present, `[]` meaning that phax suggests no command; a next step's three keys, `argv` run as is without a shell from the directory of the call, a null `argv` naming its missing values in `why`, and `approval` (`operator` means ask the person first, and it locks nothing); the order, recommended first; the run answers' `next` on paused, stopped, review_open and already-in-review, and the removal of `resumeCommand`; the decide, review-code headless and finding fix, dismiss and defer answers; a step inside a phase worktree; the catalogue's `$defs.NextStep`, `messages.error.next` and `terminal`. Use §11's example: `phax artifact approve docs/specs/2611011200-garden-sync.md --by operator --json 2> >(jq -c 'select(.kind == "error") | .next[0] | {argv, approval}')`, with its output. Say that the other answers gain `next` in a later release, and that until then an answer without the key suggests nothing as data.
- Add a 0.53.0 section at the top of `## Release by release` in docs/upgrading.md. It names the removal of the paused outcome's `resumeCommand` and of the review-code headless answer's `fixHint`, the new `next` key on every error line and on the answers this release gives it, `$schema` as the first key of every message line (a script that compares a whole line, or refuses unknown keys, must accept it), the catalogue's new `terminal` key, and the missing-trailer warning of `finding fix --commit`. Write each change as what changed, what a script must do, and nothing else.
- In docs/findings.md, rewrite the paragraphs on fixing a finding and on how a recorded commit is found again after a rebase. Say that a code review names a `phax finding fix` step per finding, and that `finding fix --commit` warns, without refusing, when the commit is off the base branch and lacks the trailers. Say what to do after such a rebase.
- Check every other page that names `resumeCommand`, `fixHint`, `Fix them in the session` or a message line's keys (`git grep -n 'resumeCommand\|fixHint\|"kind":"error"' docs README.md`), excluding docs/specs, docs/plans, docs/briefs and docs/releases, and update it. Do not edit NEXT_STEPS.md.
- Run `pnpm site:build` locally if the docs site's links need checking: it is one of the terminal gate steps.

### Planned files to create

- (none)

### Planned files to edit

- `docs/json-output.md`
- `docs/upgrading.md`
- `docs/findings.md`

### Optional files that may be edited

- `README.md`
- `docs/security.md`
- `docs/cli/reference.md`
- `phax.usage.kdl`

### Test strategy

- (none)

### Implementation order

1. docs/json-output.md.
2. docs/upgrading.md's 0.53.0 section.
3. docs/findings.md.
4. The other pages the search finds.

### Excluded scope

- NEXT_STEPS.md, docs/specs, docs/plans, docs/briefs and docs/releases.
- Any code or test change.

### Verification

The terminal gate steps build the site with the new pages. §11's jq example, run against a spec with an open question in a scratch repository, prints the decide step marked operator, as the page says.

### Expected handoff content

The sections rewritten in each page, and the other pages updated by the search. Whether the jq example was run, and its output. Any deviation from the planned file lists, with the reason.

### Commit subject

`docs: document next steps, the message-line format and the 0.53.0 upgrade`

### Commit body

json-output.md explains how an agent reads next on error lines and answers, what approval asks of it, that every stderr line names the message-line format, and which commands hand over the terminal. upgrading.md's 0.53.0 section names the removed resumeCommand and fixHint, the new next key, $schema on message lines and the terminal key. findings.md says how each finding is fixed and what the missing-trailer warning means.
