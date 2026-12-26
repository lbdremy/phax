---
status: Completed
source-spec: null
approved:
  date: 2026-12-26
  baseline: 5550a5a
---
# Small fixes light

Six small fixes for phax 0.52.0, the open release (0.51.0 is the last one). Five of them come from NEXT_STEPS.md "Small follow-ups". There is no source spec and no open question.

1. `phax plans lint` stops treating quoted prose as a command: a span of inline code counts as a command only when its first word is a program phax knows.
2. The `deno:check` script passes `--sloppy-imports`, and the one real type error it then reports, in `src/cli/definitions/skills.ts`, is fixed.
3. While Claude Code retries a lost API, phax prints one progress line on stderr per `system`/`api_retry` event.
4. A resumed interactive code review prints a `review skill:` line saying the session keeps the skill it started with.
5. Two missing tests: a provider command, run through the real program, is refused before any session when `VIBE_HOME` holds `agents/accept-edits.toml`; and the behaviour corpus gets refused cases for `"NaN"` in a `Schema.Number` field and for `null` in an optional key, with CONTRIBUTING.md saying how to write such an expectation by hand.
6. The Vibe secure e2e suite runs `mistral-large-4-0` at `medium` instead of `low`.

No guard lift is needed. Following the guard-lifts skill: no phase adds a `src/schemas/` module to the schemas package's closure, freezes a shape under `src/schemas/history/`, or registers a format id. No phase adds a status writer, an app/ module that writes to process streams, a cli/ module with direct I/O, or a module that reaches the home directory: the retry line goes through the command's existing `progress` sink, and the infra adapter calls a callback. No persisted format moves, because the review skill is not stored in `code-review-session.json`. No phase edits a protected path: `.github/workflows/**`, `phax.json`, `tsconfig*.json`, the vitest configs, the oxlint and knip baselines and `tests/unit/architecturalGuards*.test.ts` stay untouched. `package.json` is not protected.

The execution model has limits. No phase runs an e2e test, so the Vibe change in phase-06 is checked only by the unit tests that pin the pair. The operator's review session reruns the Vibe suite. The CI step that runs the `deno:check` script is the operator's own follow-up pull request after the merge, because `.github/workflows/**` is protected. No phase edits NEXT_STEPS.md.

## Gate profile

`standard`

## Required commands

- `deno check`
- `pnpm exec tsx`
- `pnpm gen:usage-spec`
- `pnpm docs:cli`

Every command listed here is already allowed by `security.agentCommands` in phax.json (`deno`, `pnpm exec tsx`, `pnpm gen:usage-spec`, `pnpm docs:cli`). They are declared so the run preflight confirms that coverage. No change to the phax security configuration is needed.

## Technical arbitrations

- Lint (fix 1): `readInstructionCommandSpans` keeps returning every candidate span (two words or more, first word matching `COMMAND_NAME_RE`), and `instructionCommandFindings` keeps only the spans whose first word is a known program. A known program is the first word of an allowance (Required commands, `security.agentCommands`, the gate profile's commands) or a word in a fixed list held in `src/domain/plan/instructionCommands.ts`. A `phax` span never counts. Loss accepted, as the brief states: a program in neither list is not reported. The check stays a warning.
- Retry line (fix 3): the progress sink goes to the backend layer at the composition root. `makeNodeBackendLayer` takes it as an option and hands it to the Claude Code adapter, which decodes each stream line as it arrives. It is not added to `AgentRunOptions`, because that would touch every app use case that starts a session. `phax run` (its plan extraction and its phases), `phax resume` and `phax do` wire the sink through `provideRunLayers`. Loss accepted: the other commands that build a backend through `makeProviderBackendLayer` alone (artifact new, decide, revise, review, sessions, plans estimate/overlap/status, adjust-plan) still print nothing while Claude retries.
- Retry wording (fix 3): a rate limit (`error` rate_limit, or HTTP 429) reads "provider rate-limited". An overloaded API (`error` overloaded, or HTTP 529) reads "provider overloaded". A connection failure with no HTTP answer (`error_status` null) reads "provider unreachable". Any other status reads "provider answered HTTP <status> (<error>)". The count "(attempt/max_retries)" is shown only when the event carries both numbers.
- Review skill on resume (fix 4): the line is printed, never stored. phax does not know which skill the session started with, so the line names none.
- Vibe e2e (fix 6): every fixed `low` level that a non-level case of `tests/e2e/vibeSecure.test.ts` sets moves to `medium`, along with the pair and the suite's plan. That includes the direct sessions, such as "read-only resume", the case that failed most often. The cases that test the levels themselves keep their loops.
- Corpus (fix 5): the `"NaN"` case goes on cost-ledger (`costUsd` is a `Schema.Number` field) and the `null`-in-an-optional-key case goes on phax-config. Each expected refusal is written by hand from the decoder's answer, read with a scratch `pnpm exec tsx` script that is not committed.

---

## phase-01 — Plans lint takes only known programs for commands {#phase-01-lint-known-programs}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium
**Assignment reason:** The installed phax 0.51.0 checks phase models at run start and does not know claude-sonnet-5-6, the dev default, so the phase takes claude-sonnet-5-5 at the default effort.

`phax plans lint` stops warning about quoted prose in a phase's Detailed instructions. A span of inline code counts as a command only when its first word is a program phax knows, so spans like "your rights" or "bare = false" no longer draw a `commands` warning. A disallowed git rm or git mv still warns.

### Detailed instructions

- Read `src/domain/plan/instructionCommands.ts`, `instructionCommandFindings` in `src/domain/plan/lint.ts` and its caller in `src/app/lintPlan.ts` first. The caller passes the plan's Required commands, `security.agentCommands` and the gate profile's command strings as the three allowance lists. It does not change.
- Keep `readInstructionCommandSpans` and its private `isCommandSpan` as they are: they read the candidate spans (two words or more, the first matching `COMMAND_NAME_RE`). Rewrite the module's header comment and the doc comments so they say that these are candidates, and that a candidate is a command only when its first word names a known program.
- In `src/domain/plan/instructionCommands.ts`, add an exported `COMMON_PROGRAMS` (a `ReadonlySet<string>`): git, gh, pnpm, npm, npx, yarn, node, deno, bun, tsx, rm, mv, cp, ln, mkdir, rmdir, touch, chmod, sed, awk, find, xargs, curl, wget, docker, make, cargo, python, python3, bash, sh. Keep it short. Leave phax out.
- In the same module, add an exported `namesKnownProgram(span, allowances)`, where span is a string and allowances is a readonly string array, returning a boolean. It takes the span's first whitespace-separated word. It answers false when that word is phax. Otherwise it answers true when the word is in `COMMON_PROGRAMS` or equals the first word of any allowance (each allowance trimmed and split on whitespace). It is pure.
- In `instructionCommandFindings` in `src/domain/plan/lint.ts`, keep only the spans for which `namesKnownProgram(span, allowances)` holds, before handing them to `uncoveredInvocations`. The allowances are the same concatenated list that is already built there. The finding's severity (warning), check (commands) and message do not change. Update its doc comment.
- In `src/cli/definitions/plansLint.ts`, rewrite the whole paragraph of the `checks` help topic that says a span of two or more words whose first word is a command name counts as a command. The new paragraph says: a span counts as a command when its first word is a program phax knows (the first word of a Required command, of `security.agentCommands` or of a gate profile step, or a common program such as git, pnpm, node or rm); a span starting with phax never counts; a program outside both is not reported; and the check is a warning. Follow the write-docs skill.
- Regenerate the usage spec and the CLI reference from the help with `pnpm gen:usage-spec` and then `pnpm docs:cli`. Commit the regenerated `phax.usage.kdl` and `docs/cli/reference.md`.
- In the tests, write the brief's real examples in plain quotes inside the test code: "your rights", "bare = false", "repositoryformatversion = 0", "is a phase worktree of no run phax knows", and "if (x === undefined) throw". Use the same plain quotes for "git rm -r old/" and "git mv a b".

### Planned files to create

- (none)

### Planned files to edit

- `src/domain/plan/instructionCommands.ts`
- `src/domain/plan/lint.ts`
- `src/cli/definitions/plansLint.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`
- `tests/unit/plan/instructionCommands.test.ts`
- `tests/unit/planLint.test.ts`

### Optional files that may be edited

- `tests/integration/lintInstructionCommands.test.ts`
- `tests/integration/lintPlan.test.ts`

### Boundary contracts

cli → app → domain: `lintPlan` (app) calls `instructionCommandFindings` (domain) with the three allowance lists, unchanged. The domain now decides which spans are commands. The CLI's `checks` help topic describes the rule, and phax.usage.kdl and docs/cli/reference.md are generated from it.

### Test strategy

- each of the five prose spans from the brief draws no commands finding, with phax.json's agent commands and the standard profile's commands as allowances — small · table · an empty finding list · in-phase
- git rm -r old/ and git mv a b still warn when no allowance covers them, and stop warning once an allowance does — small · example · the existing warning message, word for word · in-phase
- namesKnownProgram is true for a common program and for a program known only from an allowance's first word, and false for phax, an unknown word and a capitalised first word — small · table · expected boolean per span · in-phase
- a span whose program is in neither list is not reported, and a span starting with phax never is, even when nothing allows it — small · boundary · an empty finding list · in-phase

### Implementation order

1. namesKnownProgram and COMMON_PROGRAMS in instructionCommands.ts, with their unit table
2. the filter in instructionCommandFindings, with the planLint cases
3. the help topic paragraph, then the regenerated usage spec and CLI reference

### Excluded scope

- Changing the severity, check name or message of the commands warning.
- Reading code spans outside Detailed instructions, or fenced code.
- The phax-planning skill under .claude/skills (not edited by this run).
- NEXT_STEPS.md.

### Verification

The new planLint cases show that the five prose spans produce no finding, and that git rm -r old/ still produces the existing warning when nothing allows it. The regenerated phax.usage.kdl and docs/cli/reference.md carry the rewritten checks paragraph, and the usage-parity tests pass on them.

### Expected handoff content

The signature of `namesKnownProgram` and the contents of `COMMON_PROGRAMS` in `src/domain/plan/instructionCommands.ts`; the help paragraph as rewritten; whether any integration test in the optional list needed a change, and why; and any deviation from the planned file lists, with the reason.

### Commit subject

`fix(plans-lint): count a code span as a command only when its program is known`

### Commit body

The instruction-commands check warned about every inline code span of two words or more whose first word was lowercase, so quoted prose ("your rights", "bare = false") drew dozens of warnings. A span is now a command only when its first word is a program phax knows: the first word of a Required command, of security.agentCommands or of a gate profile step, or one of a short fixed list of common programs. A phax span never counts. A disallowed git rm or git mv still warns. The plans lint help's checks topic says so, and the usage spec and CLI reference are regenerated.

---

## phase-02 — Deno check passes with sloppy imports {#phase-02-deno-check}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium
**Assignment reason:** The installed phax 0.51.0 checks phase models at run start and does not know claude-sonnet-5-6, the dev default, so the phase takes claude-sonnet-5-5 at the default effort.

The `deno:check` package script type-checks the CLI under Deno the way the `check` task of deno.json does, and it passes: the script gets `--sloppy-imports`, and the one real error left, `import.meta.dirname` possibly undefined in `src/cli/definitions/skills.ts`, is fixed without an assertion or a lint directive.

### Detailed instructions

- In `package.json`, change the `deno:check` script so it passes `--sloppy-imports` before the entry, matching the `check` task of `deno.json`. Change nothing else in package.json.
- In `src/cli/definitions/skills.ts`, `defaultBundleRoot` joins `import.meta.dirname` with the path to the bundled `.claude/skills`. Under Deno that value may be undefined. Derive the directory the way `src/cli/commands/usageSpec.ts` already does: `dirname(fileURLToPath(import.meta.url))`, importing `dirname` from node:path and `fileURLToPath` from node:url. Use no non-null assertion, no narrowing `as` and no disable directive.
- Run `deno check --sloppy-imports src/cli/main.ts` in the worktree and make sure it reports no error. If it reports any error other than the skills.ts one, record it in the handoff with its file and message, and leave it unfixed unless the fix lies in skills.ts.
- Add a unit test to `tests/unit/skills.test.ts` showing that `defaultBundleRoot()` names a directory that holds `phax-review/SKILL.md`, so the path change keeps resolving to the bundled tree.
- Do not touch `.github/workflows/**`: it is protected. The operator adds the CI step in a separate pull request after the merge.

### Planned files to create

- (none)

### Planned files to edit

- `package.json`
- `src/cli/definitions/skills.ts`
- `tests/unit/skills.test.ts`

### Optional files that may be edited

- (none)

### Test strategy

- defaultBundleRoot resolves to the bundled .claude/skills tree, which holds phax-review/SKILL.md — medium · example · the file exists at the resolved path · in-phase

### Implementation order

1. the skills.ts path derivation and its test
2. the package.json script flag
3. a deno check run to confirm

### Excluded scope

- Adding a CI job or a gate step that runs the deno:check script (the operator's follow-up; .github/workflows/** is protected).
- Changing deno.json, tsconfig files or the build scripts.
- NEXT_STEPS.md.

### Verification

`deno check --sloppy-imports src/cli/main.ts` reports no error in the phase worktree, and the new skills test finds phax-review/SKILL.md under defaultBundleRoot().

### Expected handoff content

The output of the deno check run (clean, or the remaining errors with file and message); the new body of `defaultBundleRoot`; and any deviation from the planned file lists, with the reason.

### Commit subject

`fix(deno): pass --sloppy-imports to deno:check and type the bundle root`

### Commit body

deno check src/cli/main.ts reported five TS2307 errors because the .js specifiers need --sloppy-imports, which the deno.json check task already passes and the package script did not. With the flag, one real error was left: import.meta.dirname may be undefined under Deno in defaultBundleRoot. The bundle root is now derived from import.meta.url, as usageSpec.ts already does, and a unit test pins that it still names the bundled skills tree. The CI step that runs the script is a separate change by the operator.

---

## phase-03 — A progress line per Claude Code API retry {#phase-03-api-retry-progress}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** high
**Assignment reason:** The installed phax 0.51.0 does not know claude-sonnet-5-6, so the phase takes claude-sonnet-5-5. The effort is high because the change threads one callback across schemas, domain, infra and three CLI compositions, while the route is fixed by the plan's arbitration.

While a Claude Code session retries a lost or refused API, phax prints one progress line on stderr per retry, such as "provider unreachable, retrying (3/10)". The wording tells a rate limit, an overloaded API and an unreachable one apart. The line never reaches a command's `--json` answer, and it changes neither the stream file nor how the session's outcome is classified.

### Detailed instructions

- Read first how a phase's lines reach the person: `outputPortOf` in `src/cli/definitions/runOutcome.ts` turns the command's `progress` sink into the `warn` and `error` of an output port, and the runner writes `progress` on stderr (a note line under `--json`, see `src/cli/commandLibrary/commander/run.ts`). Read `spawnClaude`, `runClaudeAgent` and `runClaudeCompletion` in `src/infra/providers/claudeCode.ts`, `makeNodeBackendLayer` in `src/infra/providers/dispatcher.ts`, and `makeProviderBackendLayer` and `provideRunLayers` in `src/cli/commands/runLayers.ts`.
- In `src/schemas/claudeOutput.ts`, export a function `readClaudeApiRetryLine(line)` that takes one stream line as a string and answers the decoded `ClaudeApiRetryEvent`, or undefined when the line is not JSON, not an object, or not a `system`/`api_retry` event. Reuse the existing `decodeClaudeApiRetryEvent`. Leave `scanClaudeOutcomeEvents` and the schemas themselves unchanged.
- Create `src/domain/session/apiRetryNotice.ts`, exporting a pure `apiRetryNotice(event)` that turns a `ClaudeApiRetryEvent` into one line. An `error` of rate_limit, or `error_status` 429, gives "provider rate-limited, retrying". An `error` of overloaded, or `error_status` 529, gives "provider overloaded, retrying". Otherwise a null `error_status` gives "provider unreachable, retrying". Any other status gives "provider answered HTTP <status> (<error>), retrying". Append " (<attempt>/<max_retries>)" only when both numbers are present. The line has no trailing newline.
- In `src/infra/providers/claudeCode.ts`, give `spawnClaude` an optional progress callback (one string argument, returning nothing). In its stdout data handler, for each complete line it already splits off, call `readClaudeApiRetryLine` and, when that answers an event, call the callback with `apiRetryNotice(event)`. Write the stream file and push the lines exactly as today. Thread the callback through optional trailing parameters of `runClaudeAgent` and `runClaudeCompletion`. `runClaudeProbe` gets none.
- In `src/infra/providers/dispatcher.ts`, extend the options of `makeNodeBackendLayer` with an optional `progress` callback beside `structuredCalls`, and pass it to `runClaudeAgent` (new sessions and resumes) and `runClaudeCompletion`. The Vibe and Codex branches do not receive it.
- In `src/cli/commands/runLayers.ts`, give `makeProviderBackendLayer` an optional third parameter, the progress callback, passed on to `makeNodeBackendLayer`. Give `provideRunLayers` an optional trailing parameter with the same callback, used only when it builds the real backend (a `swaps.backendLayer` stays as given).
- Wire the callback where phase sessions run: in `src/cli/definitions/run.ts` (both `provideRunLayers` calls, plan extraction and execution), `src/cli/definitions/resume.ts` and `src/cli/definitions/do.ts`, pass a callback that runs the command's `progress` sink synchronously, as `outputPortOf` does with `Effect.runSync`. Leave every other command that builds a backend unchanged.
- Keep app/ and domain/ free of process writes: the only writer stays the runner's `progress`. Add no `!`, no narrowing `as` and no disable directive. Every new export must have a production caller, or knip's production mode reports it.

### Planned files to create

- `src/domain/session/apiRetryNotice.ts`
- `tests/unit/session/apiRetryNotice.test.ts`

### Planned files to edit

- `src/schemas/claudeOutput.ts`
- `src/infra/providers/claudeCode.ts`
- `src/infra/providers/dispatcher.ts`
- `src/cli/commands/runLayers.ts`
- `src/cli/definitions/run.ts`
- `src/cli/definitions/resume.ts`
- `src/cli/definitions/do.ts`
- `tests/unit/providers/claudeCode.test.ts`

### Optional files that may be edited

- `tests/unit/providerDispatcher.test.ts`
- `tests/helpers/fakeProviderCli.ts`
- `tests/unit/cli/run.test.ts`
- `tests/unit/cli/resume.test.ts`

### Boundary contracts

infra → cli, by injection: the CLI's composition (run, resume, do) needs a way to hear progress from a provider session while it runs. The backend layer takes an optional callback that receives one finished line per retry and returns nothing, and calls it only for Claude Code sessions and completions. The adapter decodes stream lines through `readClaudeApiRetryLine` (schemas) and words them through `apiRetryNotice` (domain). The callback must not throw. The backend port (`BackendOps`, `AgentRunOptions`) does not change.

### Test strategy

- each (error, error_status) class gives its wording, and the count appears only when attempt and max_retries are both present — small · table · expected line per row: rate-limited, overloaded, unreachable, HTTP status · in-phase
- readClaudeApiRetryLine answers the event for an api_retry line and undefined for a non-JSON line, a JSON array, an init event and a result event — small · example · the decoded event or undefined · in-phase
- a Claude session whose stream holds two api_retry events then a result calls the progress callback twice, in order, while the stream file and the session's answer stay as without a callback — medium · example · the recorded callback lines, the output.jsonl bytes and the AgentRunResult compared with a run without a callback · in-phase
- a stream that ends on retries still fails with the same classified failure whether a progress callback is given or not — medium · metamorphic · the failure kind with and without the callback · in-phase

### Implementation order

1. readClaudeApiRetryLine in the schema module
2. apiRetryNotice in the domain, with its table test
3. the callback in spawnClaude, runClaudeAgent and runClaudeCompletion, with the fake-CLI tests
4. the option in makeNodeBackendLayer, makeProviderBackendLayer and provideRunLayers
5. the wiring in run, resume and do

### Excluded scope

- Mistral Vibe and Codex retries.
- Commands other than run, resume and do (artifact new, decide, revise, review, sessions, plans estimate/overlap/status, adjust-plan).
- Any change to how a session's outcome is classified, to the stream file, or to the BackendOps port.
- A docs page or upgrading entry (no operator action needed).
- NEXT_STEPS.md.

### Verification

With the fake provider CLI scripted to emit two `system`/`api_retry` events before its result, the adapter test records exactly the two expected lines in order, the stream file is byte-identical to a run without a callback, and the session answers the same. The table test covers the rate-limit, overloaded, unreachable and HTTP-status wordings, with and without a count.

### Expected handoff content

The exported names and paths (`readClaudeApiRetryLine` in `src/schemas/claudeOutput.ts`, `apiRetryNotice` in `src/domain/session/apiRetryNotice.ts`); the new parameter of each touched function, in order; the exact wording table; which commands are wired; and any deviation from the planned file lists, with the reason.

### Commit subject

`feat(claude): print a progress line per api_retry while a session runs`

### Commit body

Claude Code retries a lost API for about three minutes before it fails, and phax printed nothing meanwhile. The Claude adapter now decodes each stream line as it arrives, and for every system/api_retry event it hands one line to a progress callback given to the backend layer: provider rate-limited, overloaded or unreachable, or the HTTP status, with (attempt/max) when the event carries both. phax run (extraction and phases), resume and do wire the callback to the command's progress sink, so the line goes to stderr and never into a --json answer. The stream file and outcome classification are unchanged, and Vibe and Codex are out of scope.

---

## phase-04 — A resumed code review says it keeps its skill {#phase-04-review-skill-on-resume}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium
**Assignment reason:** The installed phax 0.51.0 checks phase models at run start and does not know claude-sonnet-5-6, the dev default, so the phase takes claude-sonnet-5-5 at the default effort.

When `phax review-code` resumes an interactive code review session, it prints a `review skill:` line saying the session keeps the review skill it started with. phax stores nothing new and names no skill it does not know.

### Detailed instructions

- In `src/cli/definitions/review.ts`, the interactive path prints `reviewSkillLine(result.skill)` and its warnings only when `result.skill` is not null, and `src/app/reviewCode.ts` answers a null skill on resume. Add an else branch at the same place, before the "Resuming code review session in …" line, that prints exactly: "review skill: the one this session started with". Print it through `call.say`, like the other lines.
- Do not change `src/app/reviewCode.ts`, `code-review-session.json` or any schema: the skill is not stored.
- If the review-code help in review.ts describes the lines printed on resume, rewrite the whole paragraph to mention this line, following the write-docs skill, then regenerate with `pnpm gen:usage-spec` and `pnpm docs:cli`. If the help says nothing about those lines, leave it unchanged.
- In `tests/integration/reviewCodeCommand.test.ts`, extend the resume case to assert that the logs contain the new line and do not contain "review skill: bundled". Keep the new-session case's assertions.

### Planned files to create

- (none)

### Planned files to edit

- `src/cli/definitions/review.ts`
- `tests/integration/reviewCodeCommand.test.ts`

### Optional files that may be edited

- `phax.usage.kdl`
- `docs/cli/reference.md`
- `tests/unit/cli/reviewCode.test.ts`

### Test strategy

- a resumed interactive review prints the line saying the session keeps its starting skill, and no bundled or project skill line — medium · example · the logged lines of the resume case · in-phase
- a new interactive session still prints its review skill line as before — medium · example · the existing new-session assertion · in-phase

### Implementation order

1. the else branch in review.ts
2. the resume test assertion
3. the help paragraph, only if it describes the resume lines

### Excluded scope

- Storing the skill in code-review-session.json or any other persisted file.
- The headless review path.
- NEXT_STEPS.md.

### Verification

The resume case of reviewCodeCommand.test.ts finds "review skill: the one this session started with" in the logs, and the new-session case still finds "review skill: bundled".

### Expected handoff content

The exact line printed; whether the help changed (and the regenerated files if so); and any deviation from the planned file lists, with the reason.

### Commit subject

`fix(review-code): say a resumed session keeps the skill it started with`

### Commit body

On resume the code review use case answers no skill, because the session keeps the doctrine it started with, so the command printed no review skill line at all. It now prints that the session keeps the skill it started with. Nothing is stored: code-review-session.json is unchanged, and phax names no skill it does not know.

---

## phase-05 — Provider variables and refused corpus cases {#phase-05-missing-tests}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium
**Assignment reason:** The installed phax 0.51.0 checks phase models at run start and does not know claude-sonnet-5-6, the dev default, so the phase takes claude-sonnet-5-5 at the default effort.

Two missing tests. A real provider command, run through phax's whole program with a `VIBE_HOME` that holds `agents/accept-edits.toml`, is refused before any session starts, and the test cannot reach a real provider. The behaviour corpus gains refused documents for `"NaN"` in a `Schema.Number` field and for `null` in an optional key, and CONTRIBUTING.md says how to write such an expectation by hand.

### Detailed instructions

- Create `tests/integration/providerVariablesBackend.test.ts`. Model it on `tests/integration/resumeRefusedUnchanged.test.ts`, but do not mock the dispatcher. Use `phaxCall` from `tests/helpers/runnerCall.ts` so the real program decodes VIBE_HOME and hands it to the real backend. Use `createPreflightRepo` from `tests/integration/helpers/preflightRepo.ts` for a one-phase secure plan whose phase runs `mistral-large-4-0`. Use a temporary PHAX_HOME holding a model-routing.json with providerPriority mistral-vibe first, and a providers.json whose mistral-vibe executable is the fake from `writeFakeVibe` (tests/helpers/vibe3Fixtures.ts). Use a temporary VIBE_HOME with agents/accept-edits.toml. Isolate HOME with the node:os mock and `isolatePhaxHome`, and isolate git with `isolateGit`, as that file does.
- Run `phax run --plan plan.md` through phaxCall with that env. Assert exit 11, that stderr names the override path with the existing refusal wording (replaces Vibe's built-in accept-edits agent), and that the fake vibe recorded no invocation.
- So that no real provider can be reached even if the refusal regresses: the providers.json names only the fake vibe, and before the call, put first on PATH (with vi.stubEnv) a temporary directory holding executable stubs named claude, codex and vibe. Each stub writes a marker file and exits 1. Assert that no marker exists. Restore the env in afterEach. Spawn no child process from the test itself (phaxCall runs in-process). Any helper process goes through `tests/helpers/boundedSpawn.ts`.
- Behaviour corpus: read CONTRIBUTING.md's corpus section, `tests/behaviourCorpus/corpus.ts`, `tests/behaviourCorpus/subjects.ts` and `tests/unit/behaviourCorpus/replay.test.ts` and coverage.test.ts to learn the case shape and how refused cases are named.
- Add to `tests/behaviourCorpus/cases/formats/cost-ledger.json` one refused case: a current, otherwise valid cost ledger whose `costUsd` holds the string "NaN". Add to `tests/behaviourCorpus/cases/formats/phax-config.json` one refused case: a current, otherwise valid phax.json whose optional key (one the format declares with optional, such as a key under `security` or `review`) holds null.
- Write each expected refusal by hand. To learn what the decoder answers, use a scratch script under the system temp directory, run with `pnpm exec tsx`, that calls the format's decoder the way subjects.ts does, and print the refusal. Do not commit the script. Check that the refusal names the field and why before recording it. If a decoder accepts the document instead of refusing it, do not record it as accepted: stop, and report the format, the document and the answer in the handoff.
- In CONTRIBUTING.md, rewrite the whole paragraph that says no capture script remains, so it says how a new case's expectation is written by hand: build the document, read the decoder's answer through the subject the replay uses (a scratch script run with tsx), check that it names the field and the reason, and record it. A recorded expectation is then never changed. Follow the write-docs skill.

### Planned files to create

- `tests/integration/providerVariablesBackend.test.ts`

### Planned files to edit

- `tests/behaviourCorpus/cases/formats/cost-ledger.json`
- `tests/behaviourCorpus/cases/formats/phax-config.json`
- `CONTRIBUTING.md`

### Optional files that may be edited

- `tests/integration/providerVariables.test.ts`
- `tests/integration/helpers/preflightRepo.ts`
- `tests/helpers/vibe3Fixtures.ts`

### Test strategy

- phax run, through the real program, decodes VIBE_HOME and refuses a Vibe phase beside agents/accept-edits.toml with exit 11 before any session starts — medium · smoke · exit code 11, the refusal naming the override path, the fake vibe's empty invocation list · in-phase
- no provider executable is reached, so a regression of the refusal cannot start a real provider — medium · example · no marker written by the claude, codex or vibe stubs placed first on PATH · in-phase
- a cost ledger with "NaN" in costUsd is refused with the recorded refusal — small · example · the hand-written expected refusal in the corpus case · in-phase
- a phax.json with null in an optional key is refused with the recorded refusal — small · example · the hand-written expected refusal in the corpus case · in-phase

### Implementation order

1. the corpus cases and their hand-written refusals
2. the CONTRIBUTING.md paragraph
3. the provider-variables integration test

### Excluded scope

- Changing any decoder or schema; if one accepts a document it should refuse, report it instead.
- Changing an existing corpus expectation.
- Testing other provider commands than the one chosen.
- NEXT_STEPS.md.

### Verification

The new integration test exits 11 on the refusal with an empty fake-vibe invocation list and no stub marker. The two new corpus cases replay green in the behaviour corpus tests, and the coverage test still passes.

### Expected handoff content

The command the integration test drives and why it was chosen; the two refused documents, their exact expected refusals and the optional key used; the CONTRIBUTING.md paragraph as rewritten; any decoder that accepted a document it should refuse; and any deviation from the planned file lists, with the reason.

### Commit subject

`test: pin VIBE_HOME through the real program and refuse NaN and null corpus cases`

### Commit body

providerVariables.test.ts checked only a synthetic command. A new integration test runs phax run through the real program with a VIBE_HOME holding agents/accept-edits.toml and checks that the Vibe phase is refused with exit 11 before any session starts. Stubs first on PATH and a fake vibe make sure no real provider can be reached. The behaviour corpus gains refused cases for "NaN" in cost-ledger's costUsd and for null in an optional phax-config key, their refusals written by hand, and CONTRIBUTING.md says how to write such an expectation now that no capture script remains.

---

## phase-06 — Vibe secure e2e at medium {#phase-06-vibe-e2e-medium}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium
**Assignment reason:** The installed phax 0.51.0 checks phase models at run start and does not know claude-sonnet-5-6, the dev default, so the phase takes claude-sonnet-5-5 at the default effort.

The Vibe secure e2e suite runs `mistral-large-4-0` at `medium`, a level the catalog lists for it, so Large 4 runs the commands the suite asks for. The cases that test the levels themselves are unchanged.

### Detailed instructions

- In `tests/e2e/helpers/providers.ts`, change the mistral-vibe entry's phaseModel effort from low to medium. Keep the comment that says the model is named directly and that no Claude pair routes to it.
- In `tests/e2e/vibeSecure.test.ts`, change the plan's Recommended effort line from low to medium, and change to medium every fixed `effort: "low"` that a case sets on its session options (read-only resume and the other direct sessions). Leave the level loops of the "model and level" cases (low, medium and high; low, high and max; the resumed-at-high case) unchanged. Update the header comment if it states the level.
- Update the unit tests that pin the pair: in `tests/unit/routing/e2eFixtureRouting.test.ts`, the vibe case's title and expected effort and thinking become medium; in `tests/unit/routing/catalogRefresh.test.ts`, the ac-e2e-pairs Vibe case expects the medium source line and its title says medium.
- Run no e2e test: the operator reruns the Vibe suite in review.

### Planned files to create

- (none)

### Planned files to edit

- `tests/e2e/helpers/providers.ts`
- `tests/e2e/vibeSecure.test.ts`
- `tests/unit/routing/e2eFixtureRouting.test.ts`
- `tests/unit/routing/catalogRefresh.test.ts`

### Optional files that may be edited

- (none)

### Test strategy

- the Vibe e2e pair names mistral-large-4-0 at medium and routes to it at medium thinking with mistral-vibe first — small · example · the pair's phaseModel and the routing resolution · in-phase
- the providers.ts source carries the medium pair line and its no-Claude-pair comment — small · example · the literal source line · in-phase

### Implementation order

1. the pair in providers.ts
2. the fixed levels in vibeSecure.test.ts
3. the two unit tests

### Excluded scope

- Running any e2e test.
- The cases that test the levels themselves.
- The Claude Code and Codex pairs.
- NEXT_STEPS.md.

### Verification

e2eFixtureRouting.test.ts and catalogRefresh.test.ts pass with medium. No fixed low level remains in vibeSecure.test.ts outside the level loops, and the type tests compile the e2e files.

### Expected handoff content

Each line of vibeSecure.test.ts moved from low to medium, named by case; confirmation that the level loops are untouched; a note that the operator reruns the Vibe suite in review; and any deviation from the planned file lists, with the reason.

### Commit subject

`test(e2e): run the Vibe secure suite on mistral-large-4-0 at medium`

### Commit body

At low, Mistral Large 4 does not always run the commands the suite asks for: read-only resume failed two runs out of three, and two other cases failed once each. The Vibe pair, the suite's plan and the fixed levels of its direct sessions move to medium, which the catalog lists for this model. The cases that test the levels themselves keep their loops, and the unit tests that pin the pair follow. The suite is rerun by the operator in review.
