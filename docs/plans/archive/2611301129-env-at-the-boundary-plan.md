---
status: Completed
source-spec: docs/specs/2611301010-env-at-the-boundary.md
completes-spec: true
approved:
  date: 2026-11-30
  baseline: 8d01bb0
---
# Env at the boundary

Every environment variable phax uses becomes declared CLI input, decoded once at the boundary (spec docs/specs/2611301010-env-at-the-boundary.md). The plan works inside-out.

First the command library gains what the spec needs:
- a program-level env source, decoded once after the command is located and before the guard;
- a program preflight slot between the command's decoded sources and its own check;
- a `source: "env"` refusal for program variables;
- the catalogue's per-command `env` key;
- flags backed by a variable;
- the usage spec's root `config` prop and per-command env note.

These gains are an acceptance pair: phase-01 freezes them as conformance cases and phase-02 implements them.

Then phax uses the gains:
- phase-03: PHAX_HOME is declared on the program and checked by a preflight whose body is the app function checkPhaxHome.
- phase-04: the decoded home reaches every loader as a value, and the process-environment default of the resolution point goes away.
- phase-05: `phax shell` takes `--shell`, backed by SHELL.
- phase-06: CLAUDE_CONFIG_DIR, CODEX_HOME and VIBE_HOME are declared on the commands that build a provider backend, and PHAX_VIBE_SPAWN_TIMEOUT_MS is removed.
- phase-07: phax asks git for the author and committer identity.
- phase-08: the docs follow.

The acceptance criterion ac-guard (the audit catches a stray variable read) is proved by the architectural guard, which is the operator's to write after the run. No phase writes or edits tests/unit/architecturalGuards*.test.ts, lint-baseline.json or knip-baseline.json. The rule the operator writes is named under Technical arbitrations.

## Gate profile

`standard`

## Required commands

- `pnpm gen:usage-spec`
- `pnpm docs:cli`
- `usage lint`

These commands are already allowed in `security.agentCommands` of phax.json: `usage` broadly, `pnpm gen:usage-spec` and `pnpm docs:cli` narrowly. No security configuration change is needed. The operator installs usage 7.4.1 before the run, through a separate PR that bumps mise.toml and mise.lock, so `usage lint` and `usage generate markdown` run under 7.4.1. No phase edits mise.toml or mise.lock.

## Technical arbitrations

- Only one acceptance pair: phase-01 freezes the command library's gains as conformance cases, and phase-02 implements them. The phax-level criteria are proved by in-phase tests written with the code (phases 03 to 07). Accepted loss: those tests are not frozen ahead of their code. Their behaviour rests on library contracts that are frozen, and an acceptance pair per phax phase would double the run for thin surfaces.
- The order of a call to a located command that is not free: program variables decoded from the runner's Io env, then the guard, then args, flags, stdin and the command's env, then the program preflight, then the program notice, then the --json prompts refusal, then the command's check, then run. Help, a group alone, root options, --json-schema, the version and the usage flag decode no program variable and run no preflight. Accepted loss: the moved-home notice is no longer written for a call refused because its args, flags or stdin do not decode.
- A program variable that does not decode is refused through a mapping the program declares: from the variable and its raw value to a text, an exit and an expected phrase. It is written like the guard's refusal: the text and a newline without --json, and one refused line with source env and path [VAR] under --json. A preflight refusal carries its own source, path, expected, text and exit, written the same way. PHAX_HOME uses both: an empty or relative value is refused at the decode, and an existing non-directory is refused by the preflight. Both refusals exit 2 with the unchanged sentence.
- The runner resolves a flag backed by a variable: the flag's non-empty value, else the variable's non-empty value from the runner's env, else absent. A flag given empty counts as absent. A flag backed by a variable that the command's env source does not declare stops the program as misdeclared. The `bash` fallback of `phax shell` is the command's, through a domain function. Accepted loss: the library carries one more resolution rule. It is the rule usage's `env=` already means, so the help, the catalogue and the usage spec never promise a fallback that the runner does not honour.
- checkPhaxHome (src/app/phaxHome.ts) checks a PHAX_HOME-chosen path through the existing FileSystem port. It uses entryKind and follows a symbolic link to its target (a relative target is resolved against the link's folder, at most 40 hops). absent and directory are accepted. file, other, a dangling chain beyond 40 hops and an FsError are refused. Accepted loss: entryKind reports a path under a regular file as absent, so such a PHAX_HOME (for example /etc/hosts/x) is no longer refused up front and fails at its first write instead. The spec's three refusals (empty, relative, an existing non-directory) are all kept, and the port gains no method.
- The program preflight's FileSystem is the identity Node layer, which the PHAX_HOME path needs because it is absolute. It comes from a helper in src/cli/commands/runLayers.ts, like makeGlobalTelemetryJournalLayerOrNoop, so program.ts never reaches for NodeFileSystemLayer. src/cli/definitions/program.ts exports makePhaxProgram({ fileSystemLayer }), so a test can inject the adapter, and phaxProgram = makePhaxProgram().
- Until the operator rewrites the guard, the existing rule 'one phax home resolution point / only src/app/phaxHome.ts reads the PHAX_HOME environment variable' is kept green: the decoded PHAX_HOME field is read only inside src/app/phaxHome.ts, by a function taking the decoded program variables (phaxHomeOf). program.ts and the schema name PHAX_HOME only as a struct key or a string, never as `env.PHAX_HOME` or `env["PHAX_HOME"]`. If a phase cannot keep it green, its handoff says so and the operator lifts it.
- The rule the operator writes after the run, with no adapter exception: no named variable read under src/ (process.env["X"], process.env.X, or a destructured named key of process.env), except in src/cli/commandLibrary/commander/processIo.ts, the command library's process I/O, which hands process.env to the runner and reads NO_COLOR. The runner's env decode reads io.env, never process.env. Whole-environment handover, as a spread or a pass-through of process.env, is allowed only at these sites: src/infra/git.ts (gitRun merging opts.env over process.env), src/infra/session.ts, src/infra/providers/claudeCode.ts (projectOnlyEnvironment(process.env)), src/infra/providers/mistralVibe.ts (spawnVibe's inherited environment without VIBE_ACTIVE_MODEL), src/cli/commands/usage.ts (the usage CLI behind --usage-format json) and src/cli/definitions/completions.ts. The existing 'one phax home resolution point' rule is the one the operator rewrites into this rule. Its first test then no longer describes a process-environment read.
- The usage CLI call (src/cli/commands/usage.ts, answered by main.ts before the runner exists) and `phax completions` keep handing over the process environment. They are named handover sites in the guard's allowed list, and do not take the runner's Io. Accepted loss: those two children inherit the process environment rather than the runner's, as they do today.
- The commands that declare CLAUDE_CONFIG_DIR, CODEX_HOME and VIBE_HOME are the ones whose definition builds a provider Backend, the only place phax reads them: run, resume, enter-phase, adjust-plan, review-compliance, review-code, artifact new spec, artifact new plan, artifact decide, artifact revise, plans status, plans overlap, plans estimate. enter, shell, open and session-info hand the terminal to a child that inherits the variables but read none themselves. Accepted loss: `phax enter --help` does not name CLAUDE_CONFIG_DIR, although the Claude session it resumes reads it.
- Vibe's accept-edits override travels with the provider store roots: ProviderStoreRootsValue gains vibeAcceptEditsOverride. It is computed from the decoded variables with homedir() in src/infra/providerStoreRoots.ts, the file already allowlisted for the user's home. The backend hands it to runVibeAgent, which also takes an optional in-memory spawn timeout that only tests/e2e/vibeSecure.test.ts passes. Accepted loss: the roots value now holds one path that is not a session store.
- git identity: phax runs `git -c user.useConfigOnly=true var GIT_AUTHOR_IDENT` (or GIT_COMMITTER_IDENT) with LC_ALL=C added to the environment handed to git. GNU gettext ignores LANGUAGE under the C locale, so git's messages are English whatever the operator's locale. Exit 0 is parsed as `Name <email> <time> <tz>`. On exit 128, git's stderr decides. If it contains `empty ident name` or `consists only of disallowed characters`, git refused the value: a GitError carrying git's line, never a fallback. If it contains `auto-detection is disabled`, there is no identity: null. Anything else is a GitError, as an unreadable config is today. Accepted loss: the classification depends on git's English wording, pinned by integration tests against the real git, and the refusal reaches the operator in English.
- Asking git for the committer name now needs a full identity: under user.useConfigOnly, git refuses a committer that has a name but no email. So an operator with user.name and no user.email is no longer named by `phax artifact approve`, decide and revise. Accepted loss: the spec's rule (ask git, in git's order, never guess). docs/upgrading.md says it.
- ac-shell names `phax shell <run> --json`, but `phax shell` declares that it prompts (it hands the terminal over), so the runner refuses it under --json with exit 64. That is an unchanged, unrelated contract. The test of ac-shell reads the executable the fake session layer is handed, without --json, for the same five cases.
- Regenerated files are regenerated in the phase that changes their source: phax.usage.kdl with `pnpm gen:usage-spec`, then docs/cli/reference.md and the README CLI block with `pnpm docs:cli`, and tests/integration/usageSpecDeclarations.test.ts is updated in the same phase (phases 03, 05 and 06). Accepted loss: under usage 7.4.1, the first regeneration may also re-render sections the plan does not touch.

## Arbitrated questions

### q-home-handover — How does the decoded home reach loading config, loading routing and providers, the project context, the use cases and the layer wiring (the spec's left-open point)?

- parameter — As a parameter. Every function that needs the home takes it: loadConfig(cwd, home), describeConfigSources(cwd, home), effectiveStateRoot(config, home), loadProviderConfig(home), loadModelRouting(home), readProviderConfigFile(home), makeGlobalTelemetryJournalLayerOrNoop(home), configured(home), and each use case's input that reaches one. Each command computes the home once from its run context. — abandons: short call sites: about forty source files and thirty test files change their calls in one phase, and a future loader that needs the home must be handed it through every caller by hand
- service — As a service. A PhaxHome Context key in src/ports/ with no default value: the Effect loaders yield it, and each command provides it from its run context. The synchronous loaders (loadConfig, describeConfigSources, effectiveStateRoot) still take it as a parameter. — abandons: a single way of passing the home: Effect code receives it as a service and synchronous code as a parameter, and every use case that loads routing or providers carries the service in its requirement type until a command provides it

Recommendation: parameter — The spec's problem is that tests defend against the environment instead of passing in a home. A parameter is the plainest way to pass a value: the type checker finds every caller, a test hands the home in directly, and loadConfig is synchronous, so it needs a parameter either way. The cost is one wide but mechanical phase (phase-04, written for this option).

Decision: parameter — by operator (Rémy Loubradou), 2026-11-30
Why: A parameter is also what preflight-proofs (docs/briefs/preflight-proofs.md) will turn into a UsableHome proof, so the compiler then forces every caller through the preflight. Advocate: The strongest case for service: the Effect loaders would get the home without every intermediate use case passing it along by hand, so a future loader that needs it changes only its requirement type and the commands that provide it. Principles: E0, C1, C4. Reversibility: costly. Revised: none. Phase: phase-04.

## Decision log

- 2026-11-30 q-home-handover decided parameter — operator (Rémy Loubradou)

---

## phase-01 — Conformance cases for the environment gains {#phase-01-conformance-cases}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief sets claude-opus-5-5 as this plan's default model, over the skill's claude-sonnet-5-5 at medium. Effort is high because the phase designs nine new library contracts, frozen as acceptance cases that no existing code shows.
**Acceptance phase:** passed by phase-02
**Acceptance test files:** `src/cli/commandLibrary/contract/conformance/cases.ts`, `tests/unit/commandLibrary/conformanceEnvironment.test.ts`

Freeze, as conformance cases of the command library, every gain the spec asks of it. The gains are the program's variables decoded once, its preflight between the command's sources and its check, the env refusal, the free commands, the catalogue's env key, the help's environment lines, the usage spec's config prop and command env, and flags backed by a variable. Phase-02 then implements them against tests it cannot change.

### Detailed instructions

- Read src/cli/commandLibrary/contract/command.ts, src/cli/commandLibrary/contract/define.ts, src/cli/commandLibrary/contract/conformance/cases.ts (start with the cases program.guard, options.program-wide, catalogue.command, catalogue.program, usage.from-definitions and help.long-and-examples, and the helpers callProgram, programOf, is, ended, outEmpty, parsedLines and verdict) and src/cli/commandLibrary/commander/run.ts. Today's order for a located command is: guard, notice, then args, flags, stdin, the command's env and the program options are decoded, then the --json prompts refusal, then check, then run.
- Stub the contract as types only, in command.ts and define.ts (and in the CommandContract interface of catalogue.ts). Every new field is OPTIONAL in this phase, and the runner, catalogue, help and usage writers ignore them all. Phase-02 makes the ones the runner always gives required.
- Stub 1, `Program.env` (and defineProgram's parameter): the program's variables, holding: a `Source<StructContract>` (strip policy); per variable, the name of its usage `config` prop and a default note (for example `{ TOOL_HOME: { prop: "home", defaultNote: "~/.tool" } }`); and an optional refusal mapping from (variable name, raw value) to `{ text, exit, expected }`.
- Stub 2, `Program.preflight`: `(call) => Effect<void, PreflightRefused, R>`. The call carries the command's words, the given options, the decoded program variables, the command's decoded input and its document as read. PreflightRefused is a tagged error in define.ts carrying source, path, expected, text and exit.
- Stub 3, a program field naming the free commands (choose the name, for example `envFree`): the full names of the commands that decode no program variable and run no preflight.
- Stub 4: `GuardedCall.env`, `RunContext.programEnv` (the decoded program variables) and `CommandContract.env` (a JSON Schema, or null).
- Stub 5: the annotation keys a flag field uses to name the variable that backs it, and a default note (for example `env: "TOOL_SHELL"` and `defaultNote: "sh"`), declared where shapes.ts reads annotations. Declare the keys only.
- Add a table `environmentGainCases` to cases.ts and append it to `cases`. Use a test program variable TOOL_HOME (prop `home`, default note `~/.tool`, refusal mapped to exit 2), a command variable TOOL_SHELL backing a flag `--shell <path>` (description `The shell to open`, default note `sh`), and only the memory Io's env, never process.env. Add one case per id: env.program-decoded, env.program-refused, program.preflight-order, env.program-free, catalogue.env, help.environment, usage.program-env, usage.command-env and flags.env-backed. The next nine instructions give each case's expectations.
- env.program-decoded: the program's variables are decoded from the Io's env, keeping only defined values as the command env decode does. The same record reaches the guard (GuardedCall.env), the preflight, the notice and run (RunContext.programEnv), and the case asserts it is the identical object in each place. A variable the Io's env lacks is absent from the record. A program that declares no variables gives `{}` in each place.
- env.program-refused: an Io value that does not decode refuses the call before the guard, any command source and run, none of which is asked. With the program's mapping: without --json, the mapped text then a newline and the mapped exit (no refusal hint, like the guard's refusal). With --json, exactly one line `{kind: refused, source: env, path: [TOOL_HOME], expected, text, exit}`. Without a mapping: the library's text `error: env does not decode: TOOL_HOME: <reason>` and the program's refused code.
- program.preflight-order (acceptance criterion ac-preflight-order): a program whose preflight refuses (exit 2), and a command that reads a stdin document and whose own check refuses. With a malformed document, the stdin refusal is written and the preflight is never asked. With a well-formed one, the preflight's refusal is written with its exit (its text then a newline without --json; one refused line with its source, path, expected, text and exit under --json), and neither the check nor run is asked. With a preflight that passes, the order observed is preflight, then notice, then check, then run.
- env.program-free: a command the program names free, and the help, --version, the usage flag and --json-schema, all exit 0 under an undecodable TOOL_HOME. Neither the decode nor the preflight is asked, and the free command's RunContext.programEnv is `{}`.
- catalogue.env: each catalogue entry has an `env` key. For a command that reads variables, it is a standalone object schema (the dialect, type object, properties holding the program's variables then the command's own, each property the encoded JSON Schema of its field, with its description, and `required: []` when all are optional). For a free command with no variable of its own, it is null. Each command's own --json-schema equals its catalogue entry, and the program options never appear in `env`.
- help.environment: root help ends, after the commands list, with a blank line, `Environment:`, then one line per program variable: two spaces, the name padded to the widest name plus three spaces, its description, and ` (default: <note>)` when a note is declared. A command's help ends with `environment: <program variables in declared order>, <its own in declared order>`. A free command with no variable of its own has no environment line. A program without variables writes no Environment block.
- usage.program-env: for each program variable, the usage spec carries a root `config` node, after the root's exit-code after_long_help and before the root flags, written with the library's own helpers in usage.ts: `config {`, then `prop home scope="env" help="<description>" default_note="~/.tool" {`, then `env "TOOL_HOME"`, then the closing braces.
- usage.command-env: a flag backed by a variable is written `flag "--shell <path>" env="TOOL_SHELL" help="The shell to open (default: sh)"`. A command's variables that back no flag are written as the first child of its block: `after_long_help "Environment: A, B"`, naming those variables in declared order.
- flags.env-backed: the flag's value is its non-empty value. If the flag is omitted or given empty, it takes the variable's non-empty value. Otherwise it is absent. Cover the table: flag set with variable set, flag omitted with variable set, flag empty with variable set, flag omitted with variable empty, flag omitted with variable unset, flag empty with variable unset. Its help reads `--shell <path>  The shell to open (env: TOOL_SHELL, default: sh)`. A program whose command backs a flag with a variable its env source does not declare stops as a defect before anything runs.
- Update every existing case whose expectation the new behaviour changes, and treat each updated id as pending too. At least: program.guard, whose asked calls now carry `env: {}`; every case that compares a catalogue entry or the whole catalogue, whose entries gain `env` (null for a command without variables); and any case that pins the notice before the decode.
- Create tests/unit/commandLibrary/conformanceEnvironment.test.ts. Compute the report once with `conformance(runner)`, as tests/unit/commandLibrary/conformance.test.ts does. Then write one `it.fails("<id> holds", ...)` per new or updated id, written out literally with distinct titles and no loop, each asserting `expect(entry?.held, entry?.why).toBe(true)`. No test carries skip, todo, only, skipIf or runIf.
- In tests/unit/commandLibrary/conformance.test.ts, add a set PENDING_ENVIRONMENT holding the same ids, which its loop passes over with `continue`, under a comment saying phase-02 removes it. That file is not an acceptance file.
- Each case must fail on its assertion against today's runner (held false, with a why naming the expectation), never on a missing export, module or type: the stubs above make every case compile and load.

### Planned files to create

- `tests/unit/commandLibrary/conformanceEnvironment.test.ts`

### Planned files to edit

- `src/cli/commandLibrary/contract/command.ts`
- `src/cli/commandLibrary/contract/define.ts`
- `src/cli/commandLibrary/contract/catalogue.ts`
- `src/cli/commandLibrary/contract/conformance/cases.ts`
- `tests/unit/commandLibrary/conformance.test.ts`

### Optional files that may be edited

- `src/cli/commandLibrary/contract/index.ts`
- `src/cli/commandLibrary/contract/shapes.ts`

### Boundary contracts

Producer: the command library's contract (src/cli/commandLibrary/contract/). Consumers: any program, phax's first. The stable shape is semantic: a program declares its variables once and the runner decodes them once from the Io it is handed; the program may refuse a call in a preflight after the command's sources are decoded; the catalogue, help and usage spec show every variable a command reads. Field names may adapt; the cases pin behaviour, not internal call order beyond the observable hook order.

### Test strategy

- a program's variables are decoded once from the runner's Io and the same record reaches the guard, the preflight, the notice and run — small · example · the identical decoded record seen by every hook · acceptance · ac-injected-env
- an undecodable program variable is refused before the guard and any command source, with source env, the variable as path, and the program's text and exit — small · example · expected stderr text and refused line · acceptance · ac-refusal-json
- the preflight runs after the command's sources and before its check and run, and its refusal stops both — small · example · hooks asked in order and the written refusal · acceptance · ac-preflight-order
- free commands, help, the version, the usage flag and --json-schema never decode the program's variables nor run the preflight — small · table · exit 0 and hooks never asked, per call · acceptance · ac-home-free
- a catalogue entry's env holds the program's and the command's variables, none required, or null, and equals the command's own --json-schema — small · example · expected JSON Schema objects · acceptance · ac-json-schema-env
- root help lists the program variables with their default under Environment — small · example · expected root help text · acceptance · ac-root-help
- a command's help names every variable it reads, and a free command without variables has no environment line — small · example · expected command help text · acceptance · ac-command-help
- the usage spec writes a program variable as a root config prop read only from the environment — small · example · expected KDL lines · acceptance · ac-usage-spec
- the usage spec writes a flag's backing variable as its env and a command's other variables as a help note — small · example · expected KDL lines · acceptance · ac-usage-command-vars
- a flag backed by a variable takes the flag, else the variable, an empty value counting as unset — small · table · flag and variable cases to the decoded value · acceptance · ac-shell

### Implementation order

1. Stub the optional contract fields and annotation keys in command.ts, define.ts, catalogue.ts (and shapes.ts if the keys live there).
2. Write the nine new cases in cases.ts, then update the existing cases the new behaviour changes.
3. Write conformanceEnvironment.test.ts with one it.fails per pending id.
4. Exclude the pending ids from conformance.test.ts's loop.

### Excluded scope

- Any runner, catalogue, help or usage-writer behaviour (phase-02).
- Anything under src/cli/definitions/ or phax.usage.kdl (phases 03 onward).
- tests/unit/architecturalGuards*.test.ts, lint-baseline.json and knip-baseline.json (protected).

### Verification

`pnpm test:unit` shows every new and updated case's it.fails test passing, which means each case is not held, and the existing conformance and contract-only suites still green. A quick read of each failing case's `why` shows an assertion mismatch, not a thrown error.

### Expected handoff content

The final names chosen for the stubbed fields (Program.env and its per-variable settings and refusal mapping, Program.preflight and its refusal type, the free-commands field, GuardedCall.env, RunContext.programEnv, CommandContract.env, the flag annotation keys), with their file paths. The list of pending ids, the new ones and the updated existing ones. The `why` each case gives against today's runner. Any deviation from the planned files, with its reason.

### Commit subject

`test(command-library): freeze the environment gains as conformance cases`

### Commit body

Add conformance cases for the program's variables decoded once at the edge, the program preflight between the command's sources and its check, the env refusal, the free commands, the catalogue's env key, the help's environment lines, the usage spec's config prop and command env, and flags backed by a variable. The contract gains optional stub fields the runner ignores, so each case fails on its assertion. conformanceEnvironment.test.ts marks them expected to fail until phase-02 implements them.

---

## phase-02 — Program variables, preflight and env-backed flags in the command library {#phase-02-library-environment}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief sets claude-opus-5-5 as this plan's default model, over the skill's claude-sonnet-5-5 at medium. Effort is high because the phase reorders the runner's decode sequence and adds a new hook across the runner, help, catalogue and usage writers.

The command library decodes a program's variables once from the runner's Io, refuses an undecodable one with source env, runs a program preflight between the command's sources and its check, skips both for free calls, shows every variable a command reads in help, the catalogue and the usage spec, and resolves a flag backed by a variable. Every conformance case phase-01 froze then holds.

### Detailed instructions

- The acceptance cases are in src/cli/commandLibrary/contract/conformance/cases.ts and tests/unit/commandLibrary/conformanceEnvironment.test.ts. Do not edit cases.ts. In conformanceEnvironment.test.ts, your only change is to remove each `.fails` marker (`it.fails` becomes `it`). Remove the PENDING_ENVIRONMENT set and its `continue` from tests/unit/commandLibrary/conformance.test.ts.
- Make required the fields the runner always gives: GuardedCall.env, RunContext.programEnv (`{}` when the program declares no variables or the command is free) and CommandContract.env. Type the hooks' env from the declared contract where defineProgram's generics allow, so a program reads its decoded variables typed.
- src/cli/commandLibrary/commander/run.ts, order. For a located command, decode the program's variables right after it is located and before the guard, except where the guard is skipped today (help words, a group, root options) and for the free commands. Decode from io.env (defined values only), with the source's policy. On failure, use the program's refusal mapping, or the library's `error: env does not decode: <VAR>: <reason>` with the program's refused code. Then ask the guard with `env`. Then decode args, flags, stdin and the command's env, as `prepare` does. Then run the program preflight (not for free commands). Then the notice, moved here from before the decode, then the --json prompts refusal, then check, then run. Write a preflight refusal like the guard's: its text then a newline without --json, one refused line with its source, path, expected, text and exit under --json, and its exit code. Any other failure or a death of the preflight is a defect.
- Flags backed by a variable. Before the flags are decoded, a backed flag that the call omits or gives empty takes the variable's non-empty value from io.env. An empty flag value with no non-empty variable leaves the flag absent. Add a misdeclared check to the program's checks: a command that backs a flag with a variable its env source does not declare stops the program with a defect line naming the command, the flag and the variable.
- Help, in src/cli/commandLibrary/commander/commanderAdapter.ts and run.ts's specOf/programSpecOf. A command's `environment:` line lists the program's variables (unless the command is free), then its own. A backed flag's description gains ` (env: VAR, default: <note>)`, or ` (env: VAR)` without a note. Root help ends with the Environment block described in the help.environment case, written after the commands list.
- Catalogue, in src/cli/commandLibrary/contract/catalogue.ts. Build `env` from the program's variables (unless the command is free) and the command's own: each field's encoded JSON Schema as a property, with its description, and `required` holding the required fields of both. It is null when there is no property. Program options stay out of it.
- Usage spec, in src/cli/commandLibrary/contract/usage.ts. Write the root `config` node per program variable, the `env=` property on a backed flag (before `help`), the help's ` (default: <note>)`, and a command's `after_long_help "Environment: ..."` as the first child of its block, for the variables that back no flag.
- phax's own program declares none of this yet. `phax --json-schema` entries gain `"env": null`, and the root help and phax.usage.kdl stay unchanged. Run `pnpm gen:usage-spec` and confirm that phax.usage.kdl has no diff. Update every in-phase test that pinned the old shapes: catalogue entries without `env`, a GuardedCall without `env`, or the notice before a decode refusal.
- Keep the existing gains intact: the guard is still asked before any command source is decoded, `--json-schema`, help and the usage flag still run nothing, and program options are still decoded once.

### Planned files to create

- (none)

### Planned files to edit

- `src/cli/commandLibrary/contract/command.ts`
- `src/cli/commandLibrary/contract/define.ts`
- `src/cli/commandLibrary/contract/catalogue.ts`
- `src/cli/commandLibrary/contract/usage.ts`
- `src/cli/commandLibrary/contract/shapes.ts`
- `src/cli/commandLibrary/commander/run.ts`
- `src/cli/commandLibrary/commander/commanderAdapter.ts`
- `tests/unit/commandLibrary/conformance.test.ts`
- `tests/unit/commandLibrary/conformanceEnvironment.test.ts`

### Optional files that may be edited

- `src/cli/commandLibrary/contract/index.ts`
- `src/cli/commandLibrary/commander/shape.ts`
- `src/cli/commandLibrary/commander/undeclared.ts`
- `src/cli/commandLibrary/commander/index.ts`
- `tests/unit/cli/runnerNotice.test.ts`
- `tests/unit/cli/phaxProgram.test.ts`
- `tests/unit/commandLibrary/commander/catalogue.test.ts`
- `tests/unit/commandLibrary/commander/lifecycleGains.test.ts`
- `tests/unit/commandLibrary/commander/usage.test.ts`
- `tests/unit/commandLibrary/contract/exports.test.ts`
- `tests/unit/commandLibrary/commander/exports.test.ts`
- `tests/integration/everyCommandJson.test.ts`
- `tests/helpers/runnerCall.ts`

### Boundary contracts

Producer: the command library's runner, catalogue, help and usage writers. Consumers: phax's program (phases 03 to 06) and anything reading --json-schema or the usage spec. The contract each consumer needs: variables decoded once from the Io, never from the process; a refusal that names its variable; a preflight slot ordered after the sources; an env key per catalogue entry. The exact field names stay those phase-01 stubbed.

### Test strategy

- a program declaring no variables answers help, the usage spec and runs as before, its catalogue entries gaining env null — small · example · the runner's previous outputs with env null added · in-phase

### Implementation order

1. Make the contract fields required and typed (command.ts, define.ts).
2. Decode order, refusal and preflight in run.ts.
3. Flags backed by a variable and the misdeclared check.
4. Help (commanderAdapter.ts), catalogue (catalogue.ts), usage spec (usage.ts).
5. Remove the markers and the pending exclusion; update the in-phase tests.

### Excluded scope

- Declaring PHAX_HOME, SHELL or the provider variables on phax's program or commands (phases 03, 05 and 06).
- Editing cases.ts (frozen acceptance file).
- The architectural guards and the lint and knip baselines (protected).

### Verification

Every case in conformanceEnvironment.test.ts holds. The full conformance suite holds. `pnpm gen:usage-spec` leaves phax.usage.kdl unchanged. `pnpm dev --json-schema | jq '.commands[0].env'` prints null.

### Expected handoff content

The final exported names: Program.env with its per-variable settings and refusal mapping, Program.preflight with its call shape and refusal type, the free-commands field, GuardedCall.env, RunContext.programEnv, CommandContract.env, the flag annotation keys. Give their module paths (src/cli/commandLibrary/contract/command.ts, define.ts) and one usage example a program can copy. The exact help, catalogue and KDL shapes produced. Which in-phase tests changed and why. Any baselined lint or knip diagnostic this phase removed (the baselines themselves untouched). Any deviation from the planned files.

### Commit subject

`feat(command-library): decode program variables once and run a program preflight`

### Commit body

The runner decodes a program's variables once from the Io it is handed, right after the command is located, refuses an undecodable one with source env, and hands the record to the guard, the preflight, the notice and run. A program preflight runs after the command's sources and before its check. Free commands, help and the contracts skip both. A flag can be backed by a variable. Help, the catalogue's new env key and the usage spec's config prop and command note show every variable a command reads. The environment conformance cases now hold.

---

## phase-03 — PHAX_HOME declared on the program and checked by its preflight {#phase-03-phax-home-program}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief sets claude-opus-5-5 as this plan's default model, over the skill's claude-sonnet-5-5 at medium. Effort is high because the phase crosses the CLI program, the app layer and the FileSystem port, and regenerates the usage spec under a new usage release.

PHAX_HOME becomes phax's program variable. It is decoded once by the runner, refused at the decode when empty or relative, and refused by the program preflight (the app function checkPhaxHome, through the FileSystem port) when it names an existing non-directory. The --json refusal names it, with source env. Root help, --json-schema and the usage spec show it, the free calls ignore it, and the moved-home notice is written after the preflight passes.

### Detailed instructions

- In src/schemas/phaxHome.ts, export the program variables' struct: `PhaxHomeVariables`, a Schema.Struct with an optional key PHAX_HOME, using the existing absolute-path schema. Annotate the field with the description `The directory phax uses as its home`, which root help prints verbatim.
- In src/app/phaxHome.ts, add `phaxHomeOf(variables, userHome = homedir()): PhaxHome`: unset gives `<userHome>/.phax` from default, set gives the path from PHAX_HOME. It is the only code that reads the decoded PHAX_HOME field (`variables["PHAX_HOME"]`), which keeps the existing guard green.
- Also in src/app/phaxHome.ts, add `checkPhaxHome(home): Effect<void, ConfigValidationError, FileSystem>`. A home from default is not checked. A home from PHAX_HOME is checked through FileSystem.entryKind, following symbolic links to their target (a relative target resolved against the link's folder, at most 40 hops). absent and directory pass. file, other, more than 40 hops and an FsError fail, with `ConfigValidationError({ message: invalidPhaxHomeMessage(path), path: "PHAX_HOME" })`. Leave resolvePhaxHome as it is: phase-04 removes it.
- In src/cli/commands/runLayers.ts, add a helper returning the FileSystem layer for the home check. It is the identity NodeFileSystemLayer, since the path is absolute, and its comment says why, as makeGlobalTelemetryJournalLayerOrNoop does.
- In src/cli/definitions/program.ts, export `makePhaxProgram(deps: { fileSystemLayer?: Layer<FileSystem> } = {})` and `phaxProgram = makePhaxProgram()`. Declare `env` with: the strip source of PhaxHomeVariables; the settings `{ PHAX_HOME: { prop: "home", defaultNote: "~/.phax" } }`; and the refusal mapping `(variable, value) => ({ text: invalidPhaxHomeMessage(value), exit: 2, expected: "an absolute path to a directory" })`.
- Also in program.ts: the free commands are ["completions"] (replacing HOME_FREE). The preflight is `checkPhaxHome(phaxHomeOf(env))`, provided with the injected or default FileSystem layer, and a failure maps to the preflight refusal with source env, path ["PHAX_HOME"], expected `an absolute path to a directory`, the error's message as text, and exit 2. The notice is `phaxHomeNotice(phaxHomeOf(env))`. The guard becomes the phase guard alone: delete homeGuard. Never write `env.PHAX_HOME` or `env["PHAX_HOME"]` in program.ts; hand the whole decoded record to phaxHomeOf.
- Regenerate with `pnpm gen:usage-spec`, then `pnpm docs:cli`, so the root `config { prop home scope="env" ... { env "PHAX_HOME" } }` lands in phax.usage.kdl, docs/cli/reference.md and the README block. Add the root config node to the allowlist of tests/integration/usageSpecDeclarations.test.ts, and extend tests/helpers/usageKdl.ts if its reader does not see `config` nodes.
- Run `usage lint -W phax.usage.kdl` (usage 7.4.1). If 7.4.1 no longer reports the root `missing-cmd-help` info that tests/integration/usageSpecLint.test.ts carves out, or reports a finding on the config node, adjust the spec writer (src/cli/commandLibrary/contract/usage.ts, with its conformance case in cases.ts) or the carve-out to match, and explain it in the handoff.
- Update tests/fixtures/help/phax-root-help.txt: the Environment block after `help [command]`, reading `  PHAX_HOME   The directory phax uses as its home (default: ~/.phax)`.
- tests/integration/phaxHomeEnv.test.ts, which spawns `tsx src/cli/main.ts` in a temporary repository with a temporary HOME (isolatePhaxHome, isolateGit), gets these changes. First: the --json refusal now expects `{kind: refused, source: env, path: [PHAX_HOME], expected: "an absolute path to a directory", text, exit: 2}` for `~/phax-ci` and for an existing file (ac-refusal-json).
- Second change to phaxHomeEnv.test.ts: add `run --plan plan.md` refused for `~/phax-ci`, an empty value and an existing file, each with exit 2 and the sentence on stderr, and with no run folder, lock or registry entry created under the temporary HOME's .phax or the repository (ac-home-refusal).
- Third change to phaxHomeEnv.test.ts: run `completions zsh`, `--help`, `--version`, `--usage` and `--json-schema` with `relative/dir` and with an existing file. Each exits 0 and writes no `phax home:` line (ac-home-free).
- Fourth change to phaxHomeEnv.test.ts: run `ls`, then `ls --json`, with PHAX_HOME an existing directory D. Each writes `phax home: D (PHAX_HOME)` once, as a line in the first call and as one note line in the second, with stdout unchanged. With an existing file, no notice is written (ac-notice).
- Add tests/integration/usageSpecEnvironment.test.ts. It reads the generated spec (generateUsageSpec from scripts/generate-usage-spec.ts, which the drift test keeps equal to `phax --usage`) with tests/helpers/usageKdl.ts, and asserts the root config prop: name home, scope env, env PHAX_HOME, a help text and default_note `~/.phax` (ac-usage-spec).
- In tests/unit/phaxHome.test.ts, add a checkPhaxHome table using the real FileSystem in a temporary directory: absent passes, a directory passes, a link to a directory passes, a file is refused, a link to a file is refused, a link loop is refused. Also cover phaxHomeOf for unset and set.
- Do not read the real ~/.phax or the process's own PHAX_HOME in any new test. The setup guard in tests/setup/phaxHomeGuard.ts fails a test that touches ~/.phax.

### Planned files to create

- `tests/integration/usageSpecEnvironment.test.ts`

### Planned files to edit

- `src/schemas/phaxHome.ts`
- `src/app/phaxHome.ts`
- `src/cli/commands/runLayers.ts`
- `src/cli/definitions/program.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`
- `README.md`
- `tests/integration/usageSpecDeclarations.test.ts`
- `tests/fixtures/help/phax-root-help.txt`
- `tests/integration/phaxHomeEnv.test.ts`
- `tests/unit/phaxHome.test.ts`

### Optional files that may be edited

- `src/domain/phaxHome.ts`
- `src/cli/commandLibrary/contract/usage.ts`
- `src/cli/commandLibrary/contract/conformance/cases.ts`
- `src/cli/commandLibrary/commander/run.ts`
- `src/cli/commandLibrary/commander/commanderAdapter.ts`
- `tests/helpers/usageKdl.ts`
- `tests/integration/usageSpecLint.test.ts`
- `tests/unit/cli/phaxProgram.test.ts`
- `tests/integration/validateHome.test.ts`
- `tests/unit/cli/validate.test.ts`

### Boundary contracts

CLI to app: program.ts gives only the slot and the order. The app layer (src/app/phaxHome.ts) owns the home's rules: phaxHomeOf turns the decoded variables into a PhaxHome, and checkPhaxHome checks a PHAX_HOME-chosen path through the FileSystem port and fails with a ConfigValidationError. App to port: checkPhaxHome needs only FileSystem.entryKind.

### Test strategy

- phax --help ends with an Environment block naming PHAX_HOME, its description and its default ~/.phax, and no other variable — medium · smoke · the root help fixture · in-phase · ac-root-help
- PHAX_HOME set to ~/phax-ci, empty or an existing file refuses phax run --plan plan.md with exit 2 and the sentence, and creates no run, lock or registry entry — medium · table · exit code, stderr and the state folders' listing · in-phase · ac-home-refusal
- under --json each refusal is one refused line with source env, path [PHAX_HOME] and exit 2 — medium · example · the expected refused line · in-phase · ac-refusal-json
- completions zsh, --help, --version, --usage and --json-schema exit 0 under a relative or file PHAX_HOME and print no notice — medium · table · exit 0 and no phax home line · in-phase · ac-home-free
- phax ls prints the moved-home notice exactly once, as a note line under --json, and none when refused — medium · example · stderr lines and unchanged stdout · in-phase · ac-notice
- checkPhaxHome accepts an absent path, a directory and a link to one, and refuses a file, a link to a file and a link loop — medium · table · success or ConfigValidationError on path PHAX_HOME · in-phase
- the usage spec declares PHAX_HOME as a root config prop with scope env, a help text and default_note ~/.phax — medium · example · parsed KDL nodes of the generated spec · in-phase · ac-usage-spec
- usage lint passes on phax.usage.kdl under usage 7.4.1 — medium · smoke · usage lint exit 0 with no finding beyond the carve-out · in-phase · ac-usage-lint

### Implementation order

1. Schema (src/schemas/phaxHome.ts), then phaxHomeOf and checkPhaxHome (src/app/phaxHome.ts) with their unit tests.
2. The FileSystem helper in runLayers.ts.
3. program.ts: env, refusal mapping, free commands, preflight, notice, phase guard alone.
4. Regenerate the usage spec, the CLI reference and the README; update the declarations allowlist and the root help fixture.
5. Extend phaxHomeEnv.test.ts and add usageSpecEnvironment.test.ts.

### Excluded scope

- Threading the decoded home into loadConfig, the routing loaders and the use cases, and removing resolvePhaxHome (phase-04).
- SHELL and the provider variables (phases 05 and 06).
- docs/phax-home.md and the other docs (phase-08).
- The architectural guards (protected): keep the existing PHAX_HOME rule green as the Technical arbitrations describe.

### Verification

With `PHAX_HOME=/etc/hosts pnpm dev run --plan plan.md`, the call exits 2 with the sentence. With `PHAX_HOME='~/x' pnpm dev validate --json`, stderr holds the refused line with source env. `PHAX_HOME=rel pnpm dev completions zsh` exits 0. `usage lint -W phax.usage.kdl` passes. The architecture audit's PHAX_HOME rule still passes.

### Expected handoff content

The signatures of phaxHomeOf and checkPhaxHome (src/app/phaxHome.ts), of PhaxHomeVariables (src/schemas/phaxHome.ts), of makePhaxProgram and the runLayers helper. Confirmation that resolvePhaxHome still exists for phase-04 to remove. What usage 7.4.1 changed in the regenerated reference and the lint carve-out. Whether the guard's PHAX_HOME rule stayed green, and if not, why, for the operator to lift. Any deviation from the planned files.

### Commit subject

`feat(cli): declare PHAX_HOME on the program and check it in the preflight`

### Commit body

PHAX_HOME is now phax's program variable: decoded once by the runner, refused at the decode when empty or relative, and refused by a program preflight, the app function checkPhaxHome through the FileSystem port, when it names an existing non-directory. The refusal keeps its sentence and exit 2. Under --json it names PHAX_HOME, with source env. Root help, --json-schema and the usage spec's root config prop show the variable. completions and the contracts never check it, and the moved-home notice is written after the preflight passes.

---

## phase-04 — The decoded home reaches every loader as a value {#phase-04-home-as-value}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief sets claude-opus-5-5 as this plan's default model, over the skill's claude-sonnet-5-5 at medium. The phase is wide but repeats one pattern, so medium effort suffices.

Every place that needs the phax home receives the value the runner decoded, never a read of the process environment. These places are loading config and its overlays, routing and providers, telemetry, the project context and the use cases. resolvePhaxHome and its process.env default are gone, and a command handed PHAX_HOME through the runner's Io uses that home even when the process environment says otherwise.

### Detailed instructions

- This phase follows the operator's answer to q-home-handover. These instructions are written for the recommended option, `parameter`. If the answer is `service`, give the Effect loaders a PhaxHome Context key in src/ports/ (no default) provided by each command, and keep the parameter for the synchronous loaders.
- In src/app/phaxHome.ts, delete resolvePhaxHome. phaxHomeOf(variables, userHome) is the one resolution point, and nothing under src/ reads process.env for the home.
- Take the home as a parameter: loadConfig(cwd, home), whose failure on an invalid home goes away because the preflight refused it before the command ran; describeConfigSources(cwd, home); effectiveStateRoot(config, home) in src/app/projectContext.ts; phaxHomeFilePath(home, name), loadModelRouting(home), loadProviderConfig(home) and readProviderConfigFile(home) in src/app/loadRouting.ts; and makeGlobalTelemetryJournalLayerOrNoop(home) in src/cli/commands/runLayers.ts.
- Every use case that reaches one of those loaders receives the home in its input: assignmentBounds, estimatePlan, initWizard, lintPlan, providerSetup, reviewEntry and runPreflight, plus any further one the type checker names.
- Each command computes the home once, at the top of its run, from `context.programEnv` with phaxHomeOf, through a small helper in src/cli/definitions/shared.ts. configured() becomes configured(home). Thread the home to every loader and use case that command calls. That covers the run, resume, validate (its `home` output), report and session-command telemetry config, and the brief, architecture, review, plans, artifact, agent, security, records, cost, finding, ls, path, archive, prune, unlock and reset-phase definitions.
- Make tests/helpers/runnerCall.ts declare phax's program variables, by importing the env declaration program.ts exports, so a test hands PHAX_HOME through the Io's env. A test without one gets the default home under the stubbed HOME.
- Update every test that called resolvePhaxHome() or a loader without a home. Pass an explicit home built from the suite's temporary HOME or PHAX_HOME, for example `phaxHomeOf({}, home)` or `{ path, from }`. Never derive it from process.env.
- Add tests/integration/injectedEnvironment.test.ts for ac-injected-env. The process environment's PHAX_HOME (vi.stubEnv) names directory A, which holds an invalid config.json overlay, so reading A would fail validate. The runner's Io env names temporary directory B. Run `validate --json` through `runner.run(makePhaxProgram(), memoryIo(...))` from a temporary git repository with a phax.json (process.chdir, restored after). Assert exit 0, the answer's home `{ path: B, from: "PHAX_HOME" }`, and A left unchanged. The setup guard catches any touch of the real ~/.phax.
- Keep the guard's PHAX_HOME rule green: only src/app/phaxHome.ts reads the decoded PHAX_HOME field. If deleting resolvePhaxHome breaks a guard test anyway, say so in the handoff for the operator to lift; never edit the guard.

### Planned files to create

- `tests/integration/injectedEnvironment.test.ts`

### Planned files to edit

- `src/app/phaxHome.ts`
- `src/app/loadConfig.ts`
- `src/app/loadRouting.ts`
- `src/app/projectContext.ts`
- `src/app/assignmentBounds.ts`
- `src/app/estimatePlan.ts`
- `src/app/initWizard.ts`
- `src/app/lintPlan.ts`
- `src/app/providerSetup.ts`
- `src/app/reviewEntry.ts`
- `src/app/runPreflight.ts`
- `src/cli/commands/runLayers.ts`
- `src/cli/definitions/program.ts`
- `src/cli/definitions/shared.ts`
- `src/cli/definitions/adjustPlan.ts`
- `src/cli/definitions/agent.ts`
- `src/cli/definitions/architecture.ts`
- `src/cli/definitions/archive.ts`
- `src/cli/definitions/artifactDecide.ts`
- `src/cli/definitions/artifactMigrations.ts`
- `src/cli/definitions/artifactNew.ts`
- `src/cli/definitions/artifactRevise.ts`
- `src/cli/definitions/brief.ts`
- `src/cli/definitions/cost.ts`
- `src/cli/definitions/finding.ts`
- `src/cli/definitions/ls.ts`
- `src/cli/definitions/path.ts`
- `src/cli/definitions/plansEstimate.ts`
- `src/cli/definitions/plansLint.ts`
- `src/cli/definitions/plansOverlap.ts`
- `src/cli/definitions/plansOverview.ts`
- `src/cli/definitions/plansStatus.ts`
- `src/cli/definitions/prune.ts`
- `src/cli/definitions/records.ts`
- `src/cli/definitions/recordsExplain.ts`
- `src/cli/definitions/report.ts`
- `src/cli/definitions/resetPhase.ts`
- `src/cli/definitions/resume.ts`
- `src/cli/definitions/review.ts`
- `src/cli/definitions/run.ts`
- `src/cli/definitions/security.ts`
- `src/cli/definitions/sessionInfo.ts`
- `src/cli/definitions/sessions.ts`
- `src/cli/definitions/unlock.ts`
- `src/cli/definitions/validate.ts`
- `tests/helpers/runnerCall.ts`
- `tests/unit/phaxHome.test.ts`
- `tests/unit/phaxHomeGuard.test.ts`
- `tests/unit/loadTelemetryConfig.test.ts`
- `tests/unit/loadConfig.test.ts`
- `tests/unit/projectContext.test.ts`
- `tests/unit/runPreflight.test.ts`
- `tests/unit/cli/validate.test.ts`
- `tests/unit/routing/loadRouting.test.ts`
- `tests/unit/routing/vibeModelCatalog.test.ts`
- `tests/integration/agentGroupJson.test.ts`
- `tests/integration/agentSetupProviders.test.ts`
- `tests/integration/assignmentBounds.test.ts`
- `tests/integration/estimatePlan.test.ts`
- `tests/integration/vibeInstallerRemoved.test.ts`
- `tests/integration/vibeProviderUpgrade.test.ts`
- `tests/integration/loadConfigLayers.test.ts`
- `tests/integration/partialCommandsConfig.test.ts`
- `tests/integration/e2eTempHome.test.ts`
- `tests/integration/complianceReviewRecord.test.ts`
- `tests/integration/findingLanded.test.ts`
- `tests/integration/repoRootedCli.test.ts`
- `tests/integration/resume.test.ts`
- `tests/integration/resumePreflightRechecks.test.ts`
- `tests/integration/runPreflightBeforeNaming.test.ts`
- `tests/fixtures/findings/fateRunRepo.ts`
- `tests/fixtures/findings/findingRunRepo.ts`
- `tests/fixtures/run/runCommandsRepo.ts`

### Optional files that may be edited

- `src/cli/definitions/init.ts`
- `src/cli/definitions/sessionInfo.ts`
- `src/cli/definitions/skills.ts`
- `src/cli/definitions/schema.ts`
- `src/cli/definitions/publishPr.ts`
- `src/domain/phaxHome.ts`
- `tests/integration/validateHome.test.ts`
- `tests/integration/initWizard.test.ts`
- `tests/integration/report.test.ts`
- `tests/unit/phaxHomeEnvIsolation.test.ts`

### Boundary contracts

CLI to app: a command hands the app the PhaxHome value it got from its run context. App to app: a loader or use case that needs the home declares it in its signature or input; none reads ambient state. The stable shape is PhaxHome { path, from } (src/domain/phaxHome.ts), unchanged.

### Test strategy

- with the process's PHAX_HOME naming A and the runner's naming B, validate --json answers home B from PHAX_HOME and nothing under A or ~/.phax is read — medium · example · the answer's home, exit 0 despite A's invalid overlay · in-phase · ac-injected-env
- the loaders read the config overlay, providers.json, model-routing.json and telemetry.json from the home passed to them — medium · example · values written in the given home's files · in-phase

### Implementation order

1. src/app/phaxHome.ts, then the loaders (loadConfig, loadRouting, projectContext), then the use cases.
2. runLayers.ts and shared.ts helpers.
3. Every definition, reading the home from its run context.
4. runnerCall.ts, then the tests, then injectedEnvironment.test.ts.

### Excluded scope

- Changing what the home holds or where state goes (spec non-goal).
- SHELL, provider variables, git identity (phases 05 to 07).
- The architectural guards (protected).

### Verification

`git grep -n resolvePhaxHome src tests` finds nothing. `git grep -n process.env src/app src/domain src/cli/definitions` finds only completions.ts's handover and sessions.ts's SHELL read, which phase-05 removes. injectedEnvironment.test.ts passes.

### Expected handoff content

The new signatures of loadConfig, describeConfigSources, effectiveStateRoot, the routing loaders, makeGlobalTelemetryJournalLayerOrNoop, configured, and each use case input that gained `home`. The helper commands use to compute the home (src/cli/definitions/shared.ts) and the env declaration runnerCall imports from program.ts. Which option of q-home-handover was applied. Every test file touched beyond the planned list, with the reason. Any guard test this phase broke, for the operator. Any baselined diagnostic removed.

### Commit subject

`refactor(app): hand the decoded phax home to every loader`

### Commit body

resolvePhaxHome and its default read of the process environment are gone. Each command computes the home once from the program variables the runner decoded, and passes it to loadConfig, the routing and provider loaders, the telemetry journal and every use case that reaches them. A command handed PHAX_HOME through the runner's Io now uses that home whatever the process environment holds, and tests pass a home instead of defending against the real one.

---

## phase-05 — phax shell takes --shell, backed by SHELL {#phase-05-shell-flag}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief sets claude-opus-5-5 as this plan's default model, over the skill's claude-sonnet-5-5 at medium. The phase applies phase-02's flag gain to one command.

`phax shell` opens the program named by `--shell`, else by SHELL, else `bash`, where an empty value counts as unset. SHELL is a declared command variable shown in its help, its --json-schema and the usage spec, and the command no longer reads the process environment.

### Detailed instructions

- Create src/domain/session/shell.ts with `DEFAULT_SHELL = "bash"` and `shellToOpen(chosen: string | undefined): string`, which returns `chosen` when it is defined and non-empty, else bash.
- In src/cli/definitions/sessions.ts, makeShellCommand declares `env: strip(Schema.Struct({ SHELL: Schema.optionalKey(Schema.String) }))` and a flag `shell` (`--shell <path>`) backed by SHELL, with the description `The shell to open` and the default note `bash`, using the annotation keys phase-02 settled. The run uses `shellToOpen(input.flags.shell)` and drops the `process.env["SHELL"]` read. The runner has already resolved flag-then-variable.
- Regenerate with `pnpm gen:usage-spec` and `pnpm docs:cli`, and add the shell flag `--shell <path>` with env SHELL to the allowlist in tests/integration/usageSpecDeclarations.test.ts.
- Extend tests/integration/usageSpecEnvironment.test.ts: the shell command carries a `--shell <path>` flag with env SHELL.
- tests/integration/sessionHandoversJson.test.ts: replace the process.env SHELL juggling with the Io's env through runnerCall's options. Add the ac-shell table without --json, because shell prompts and is refused under --json, as the Technical arbitrations note. The five calls are: `--shell /bin/fish` with SHELL `/bin/zsh`; no flag with SHELL `/bin/zsh`; SHELL empty; SHELL unset; `--shell ""` with SHELL unset. The executables handed to the fake session must be /bin/fish, /bin/zsh, bash, bash and bash.
- Add a help test, in the same file or in tests/integration/usageSpecEnvironment.test.ts. `shell --help` through the runner over makePhaxProgram must show `--shell <path>` with `The shell to open (env: SHELL, default: bash)` and the line `environment: PHAX_HOME, SHELL`. `shell --json-schema` must show env properties exactly PHAX_HOME and SHELL, with none required.
- In tests/integration/heldStopCommands.test.ts and tests/integration/stoppedRunCommands.test.ts, hand SHELL through the runner's Io env instead of vi.stubEnv.

### Planned files to create

- `src/domain/session/shell.ts`

### Planned files to edit

- `src/cli/definitions/sessions.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`
- `README.md`
- `tests/integration/usageSpecDeclarations.test.ts`
- `tests/integration/usageSpecEnvironment.test.ts`
- `tests/integration/sessionHandoversJson.test.ts`
- `tests/integration/heldStopCommands.test.ts`
- `tests/integration/stoppedRunCommands.test.ts`

### Optional files that may be edited

- `tests/helpers/runnerCall.ts`
- `tests/helpers/usageKdl.ts`

### Test strategy

- phax shell opens --shell, else SHELL, else bash, an empty value counting as unset — medium · table · the executable handed to the fake session, per case · in-phase · ac-shell
- phax shell --help names --shell with (env: SHELL, default: bash) and the line environment: PHAX_HOME, SHELL, and its --json-schema env holds exactly PHAX_HOME and SHELL, none required — medium · example · expected help lines and env schema keys · in-phase · ac-command-help
- the usage spec writes shell's --shell <path> flag with env SHELL — medium · example · parsed KDL of the generated spec · in-phase · ac-usage-command-vars

### Implementation order

1. Domain function shell.ts.
2. sessions.ts declaration and run.
3. Regenerate the spec, the reference and the README; update the allowlist.
4. Tests.

### Excluded scope

- Changing what `phax shell` hands the shell (environment handover unchanged).
- Other session commands' variables (phase-06).

### Verification

`SHELL=/bin/zsh pnpm dev shell <run> --shell /bin/sh` opens /bin/sh in the worktree. `pnpm dev shell --help` shows the flag and the environment line. `git grep -n SHELL src/cli/definitions/sessions.ts` shows no process.env read.

### Expected handoff content

The flag's declaration in sessions.ts and the domain function's path (src/domain/session/shell.ts). The exact help line. The regenerated KDL for shell. Any deviation from the planned files.

### Commit subject

`feat(shell): choose the shell with --shell, backed by SHELL`

### Commit body

`phax shell` takes `--shell <path>`. The runner falls back to SHELL, an empty value counting as unset, and the command to bash. SHELL is declared on the command, so its help, --json-schema and the usage spec name it, and the command no longer reads the process environment.

---

## phase-06 — Provider variables declared on the session commands; Vibe timeout removed {#phase-06-provider-variables}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief sets claude-opus-5-5 as this plan's default model, over the skill's claude-sonnet-5-5 at medium. Effort is high because the phase crosses the CLI, the backend's construction, three adapters and the domain.

CLAUDE_CONFIG_DIR, CODEX_HOME and VIBE_HOME are declared on every command that builds a provider backend. They are decoded once at the boundary and handed to the adapters as values, which locate the Claude and Codex stores and Vibe's accept-edits override from them, falling back to the user's home when unset or empty. PHAX_VIBE_SPAWN_TIMEOUT_MS is removed: the spawn timeout is an in-memory option only the Vibe e2e suite passes.

### Detailed instructions

- Create src/schemas/providerVariables.ts. It exports a strip source over a Struct with three optional string keys, each with a description that `--json-schema` shows. CLAUDE_CONFIG_DIR: `Claude Code's config directory, where phax reads its session store (default: ~/.claude)`. CODEX_HOME: `Codex's home, where phax reads its session store (default: ~/.codex)`. VIBE_HOME: `Vibe's home, where phax looks for a user accept-edits agent that would replace the built-in one (default: ~/.vibe)`.
- Declare it as `input.env` on run, resume, enter-phase, adjust-plan, review-compliance, review-code, artifact new spec, artifact new plan, artifact decide, artifact revise, plans status, plans overlap and plans estimate.
- In src/domain/session/storeRoots.ts, resolveProviderStoreRoots(variables, home) returns `{ claude, codex, vibeAcceptEditsOverride }`. A set, non-empty variable wins. Otherwise the provider's folder under `home` is used, or null when home is empty. The override is `<VIBE_HOME or <home>/.vibe>/agents/accept-edits.toml`. NO_PROVIDER_STORE_ROOTS gains `vibeAcceptEditsOverride: null`. Move vibeAcceptEditsOverridePath's logic out of src/domain/session/vibeFlags.ts, or have it take the decoded variables.
- In src/infra/providerStoreRoots.ts, replace ProviderStoreRootsLive with makeProviderStoreRootsLayer(variables), which calls homedir() and stays the file allowlisted for the user's home. Update src/ports/providerStores.ts's comment.
- In src/cli/commands/runLayers.ts, makeProviderBackendLayer(providerConfig, variables) and provideRunLayers(..., variables) provide makeProviderStoreRootsLayer(variables). Every definition passes `input.env`.
- In src/infra/providers/dispatcher.ts, hand `roots.vibeAcceptEditsOverride` to runVibeAgent.
- In src/infra/providers/mistralVibe.ts, runVibeAgent takes a required session parameter `{ acceptEditsOverride: string | null; killAfterMs?: number }` (shape it as fits the signature). confinementRefusal uses the override handed in, and spawnVibe takes killAfterMs. Remove the PHAX_VIBE_SPAWN_TIMEOUT_MS read and the homedir import. Production passes no timeout, so there is no limit.
- Update tests/e2e/vibeSecure.test.ts. Pass `killAfterMs: 240000` and the override path built from the suite's own VIBE_HOME to runVibeAgent, and delete the PHAX_VIBE_SPAWN_TIMEOUT_MS juggling. Keep handing VIBE_HOME to the real vibe through its environment. In tests/e2e/claudeJsonSchema.test.ts and tests/e2e/codexOutputSchema.test.ts, build the roots layer from the variables the suite sets itself, or `{}` for the defaults, never from process.env.
- Regenerate with `pnpm gen:usage-spec` and `pnpm docs:cli`. Each declaring command gains `after_long_help "Environment: CLAUDE_CONFIG_DIR, CODEX_HOME, VIBE_HOME"`. Update the allowlist in tests/integration/usageSpecDeclarations.test.ts, and extend tests/integration/usageSpecEnvironment.test.ts so that run's help names the three variables.
- Create tests/integration/providerVariables.test.ts, part 1 (ac-provider-vars). vi.stubEnv puts CODEX_HOME=/other in the process environment. Through runnerCall, a test command declaring the shared source resolves ProviderStoreRoots from makeProviderStoreRootsLayer(input.env), with the Io env CODEX_HOME=/tmp/codex, CLAUDE_CONFIG_DIR empty and VIBE_HOME=/tmp/vibe. Expect codex /tmp/codex, claude `<user home>/.claude` (the isolated HOME) and override /tmp/vibe/agents/accept-edits.toml.
- providerVariables.test.ts, part 2 (ac-command-help, ac-json-schema-env). Through the runner over makePhaxProgram: `run --help` ends with `environment: PHAX_HOME, CLAUDE_CONFIG_DIR, CODEX_HOME, VIBE_HOME`; `shell --help` ends with `environment: PHAX_HOME, SHELL`; `completions --help` has no environment line. The env property keys are: run, CLAUDE_CONFIG_DIR, CODEX_HOME, PHAX_HOME and VIBE_HOME; shell, PHAX_HOME and SHELL with none required; completions, env null. Every catalogue entry of `--json-schema` must equal that command's own `--json-schema` answer.
- Update tests/unit/session/storeRoots.test.ts, tests/unit/session/vibeFlags.test.ts, tests/unit/providers/mistralVibe.test.ts (a confined session refuses an override found at the path handed in), tests/unit/providers/vibeModelFlags.test.ts, tests/unit/providerDispatcher.test.ts, tests/integration/providerTranscriptStores.test.ts and tests/unit/phaxHome.test.ts (its ProviderStoreRootsLive use).

### Planned files to create

- `src/schemas/providerVariables.ts`
- `tests/integration/providerVariables.test.ts`

### Planned files to edit

- `src/domain/session/storeRoots.ts`
- `src/domain/session/vibeFlags.ts`
- `src/ports/providerStores.ts`
- `src/infra/providerStoreRoots.ts`
- `src/infra/providers/dispatcher.ts`
- `src/infra/providers/mistralVibe.ts`
- `src/cli/commands/runLayers.ts`
- `src/cli/definitions/adjustPlan.ts`
- `src/cli/definitions/artifactDecide.ts`
- `src/cli/definitions/artifactNew.ts`
- `src/cli/definitions/artifactRevise.ts`
- `src/cli/definitions/plansEstimate.ts`
- `src/cli/definitions/plansOverlap.ts`
- `src/cli/definitions/plansStatus.ts`
- `src/cli/definitions/resume.ts`
- `src/cli/definitions/review.ts`
- `src/cli/definitions/run.ts`
- `src/cli/definitions/sessions.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`
- `README.md`
- `tests/integration/usageSpecDeclarations.test.ts`
- `tests/integration/usageSpecEnvironment.test.ts`
- `tests/integration/providerTranscriptStores.test.ts`
- `tests/unit/session/storeRoots.test.ts`
- `tests/unit/session/vibeFlags.test.ts`
- `tests/unit/providers/mistralVibe.test.ts`
- `tests/unit/providers/vibeModelFlags.test.ts`
- `tests/unit/providerDispatcher.test.ts`
- `tests/unit/phaxHome.test.ts`
- `tests/e2e/vibeSecure.test.ts`
- `tests/e2e/claudeJsonSchema.test.ts`
- `tests/e2e/codexOutputSchema.test.ts`

### Optional files that may be edited

- `tests/setup/providerStores.ts`
- `src/infra/providers/claudeCode.ts`
- `src/infra/providers/codexCli.ts`
- `tests/helpers/usageKdl.ts`
- `tests/helpers/runnerCall.ts`
- `tests/integration/everyCommandJson.test.ts`
- `tests/integration/sessionHandoversJson.test.ts`

### Boundary contracts

CLI to infra: each command hands its decoded provider variables to the backend's construction (makeProviderBackendLayer / provideRunLayers). Infra to domain: providerStoreRoots.ts asks resolveProviderStoreRoots(variables, homedir()) for { claude, codex, vibeAcceptEditsOverride }. Infra to infra: the dispatcher hands the override to runVibeAgent. No adapter reads the process environment for these variables. Environment handover to provider children is unchanged.

### Test strategy

- the provider stores and Vibe's override come from the runner's variables, an empty one falling back to the user's home, whatever the process environment holds — small · example · expected roots and override path · in-phase · ac-provider-vars
- run, shell and completions help name exactly the variables each reads, completions none — small · example · expected environment lines · in-phase · ac-command-help
- the --json-schema env of run, shell and completions hold the expected keys or null, and every catalogue entry equals the command's own answer — small · example · expected property keys and entry equality · in-phase · ac-json-schema-env
- the usage spec notes CLAUDE_CONFIG_DIR, CODEX_HOME and VIBE_HOME in run's help — medium · example · parsed KDL of the generated spec · in-phase · ac-usage-command-vars
- usage lint still passes on the regenerated spec — medium · smoke · usage lint exit 0 · in-phase · ac-usage-lint
- a confined Vibe session refuses an accept-edits override at the path handed in, and only an explicit option sets a spawn timeout — medium · example · the refusal text against a fake vibe executable · in-phase

### Implementation order

1. Schema (providerVariables.ts) and domain resolution (storeRoots.ts).
2. Infra: providerStoreRoots.ts, dispatcher.ts, mistralVibe.ts.
3. runLayers.ts, then the thirteen definitions.
4. Regenerate the spec, the reference and the README; update the allowlist.
5. Tests, e2e suites last.

### Excluded scope

- Declaring the variables on enter, shell, open or session-info (Technical arbitrations).
- Any operator limit on Vibe sessions (spec non-goal).
- What provider children inherit (unchanged).

### Verification

`git grep -n -e PHAX_VIBE_SPAWN_TIMEOUT_MS -e CLAUDE_CONFIG_DIR -e CODEX_HOME -e VIBE_HOME src` shows the names only in the schema, domain and descriptions, never as a process.env read. `pnpm dev run --json-schema | jq '.env.properties | keys'` prints the four names. `pnpm test:type` covers the e2e suites' new calls.

### Expected handoff content

The shared source's path (src/schemas/providerVariables.ts). The new signatures of resolveProviderStoreRoots, makeProviderStoreRootsLayer, makeProviderBackendLayer, provideRunLayers and runVibeAgent. The list of declaring commands. Whether src/infra/providers/mistralVibe.ts still reaches homedir (it should not). Any baselined diagnostic removed. Any deviation from the planned files.

### Commit subject

`feat(providers): declare the provider store variables at the boundary`

### Commit body

CLAUDE_CONFIG_DIR, CODEX_HOME and VIBE_HOME are declared on every command that builds a provider backend, decoded once and handed to the adapters as values. The Claude and Codex store roots and Vibe's accept-edits override come from them, falling back to the user's home when unset or empty. PHAX_VIBE_SPAWN_TIMEOUT_MS is removed: runVibeAgent takes an in-memory spawn timeout that only the Vibe e2e suite passes, and production has no limit.

---

## phase-07 — phax asks git for the author and committer identity {#phase-07-git-identity}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief sets claude-opus-5-5 as this plan's default model, over the skill's claude-sonnet-5-5 at medium. Effort is high because telling git's 'no identity' apart from its refusal, both exit 128, needs care with git's messages and locale.

phax resolves a repository's author identity and committer name by asking git, in git's own order (environment, then author or committer config, then user.*), never reading GIT_AUTHOR_NAME, GIT_AUTHOR_EMAIL or GIT_COMMITTER_NAME itself and never guessing from the host. No identity stays absent, and git's refusal of an empty name is reported instead of falling back.

### Detailed instructions

- In src/infra/git.ts, rewrite authorIdentity and committerName. Each runs `git -c user.useConfigOnly=true var GIT_AUTHOR_IDENT` (or GIT_COMMITTER_IDENT) through gitRunAllowFail in the repository, with `LC_ALL=C` added to the environment handed to git (gitRun's opts.env). Remove every process.env read of GIT_* names.
- Exit 0: parse the line `<name> <<email>> <seconds> <tz>`. authorIdentity returns `{ name, email }`, and committerName returns the name.
- Exit 128 with stderr containing `empty ident name` or `consists only of disallowed characters`: fail with a GitError whose message starts `git refused the author identity:` (or `committer`) followed by git's fatal line, carrying command, stderr and exitCode.
- Exit 128 with stderr containing `auto-detection is disabled`: no identity, so authorIdentity and committerName return null.
- Any other non-zero exit: a GitError, as today for an unreadable config.
- Update the port's comments in src/ports/git.ts to describe git's order and the refusal. Update the operator-name refusal sentence in src/domain/artifact/arbiter.ts if it still names only GIT_COMMITTER_NAME and user.name: git needs a full identity (name and email) now.
- Rewrite tests/integration/gitAuthorIdentity.test.ts and tests/integration/gitCommitterName.test.ts. Each test gets a temporary repository, with global and system config isolated (GIT_CONFIG_GLOBAL set to /dev/null or an empty temporary file, GIT_CONFIG_NOSYSTEM=1, a temporary HOME and XDG_CONFIG_HOME). Unset GIT_AUTHOR_*, GIT_COMMITTER_* and EMAIL with vi.stubEnv. The git child inherits these values; phax itself reads none.
- ac-git-identity: set author.name Bea, user.name Cy and user.email. The author name is Ada with GIT_AUTHOR_NAME=Ada, Bea with it unset, and Cy after author.name is removed. The committer name is Dee with GIT_COMMITTER_NAME=Dee.
- ac-git-absent: with no user.* or author.* in any scope and no GIT_* identity variable, both the author identity and the committer name are null, with no host-derived name.
- ac-git-refused: author.name Bea and user.email configured, with GIT_AUTHOR_NAME empty. Git checks the email before the name, so the email must be configured for git to reach the name. The result is a failure whose message contains git's refusal, and never Bea.
- Add a case run with LANG=fr_FR.UTF-8 and LANGUAGE=fr in the process environment, so the classification is shown to hold under a French locale (whether or not that locale is installed). Keep the existing unreadable-config case as a GitError.

### Planned files to create

- (none)

### Planned files to edit

- `src/infra/git.ts`
- `src/ports/git.ts`
- `tests/integration/gitAuthorIdentity.test.ts`
- `tests/integration/gitCommitterName.test.ts`

### Optional files that may be edited

- `src/domain/artifact/arbiter.ts`
- `tests/unit/artifact/arbiter.test.ts`
- `src/infra/fakes/git.ts`

### Boundary contracts

Port to adapter: Git.authorIdentity(repo) and Git.committerName(repo) keep their shapes (an identity or null, a name or null, failing with GitError). Only their source changes: git's own answer. Callers (closeStop, decideVerdicts, resolveArbiter, reviseArtifact) are untouched; a refusal reaches them as the GitError they already propagate.

### Test strategy

- the author name follows GIT_AUTHOR_NAME, then author.name, then user.name, and the committer name follows GIT_COMMITTER_NAME — medium · table · Ada, Bea, Cy and Dee as git configured · in-phase · ac-git-identity
- with no identity in any scope, the author identity and committer name are absent, never host-derived — medium · example · null from both · in-phase · ac-git-absent
- an empty GIT_AUTHOR_NAME fails with git's refusal instead of the configured author.name — medium · example · a GitError carrying git's refusal line, never Bea · in-phase · ac-git-refused
- the classification holds with a French locale exported — medium · example · the same null and refusal outcomes as in English · in-phase

### Implementation order

1. Adapter rewrite in src/infra/git.ts with the stderr classification.
2. Port comments and the arbiter sentence.
3. Integration tests against the real git.

### Excluded scope

- Any other git call's environment (handover unchanged).
- Guessing an identity from the host or the account.

### Verification

`git grep -n -e GIT_AUTHOR_NAME -e GIT_AUTHOR_EMAIL -e GIT_COMMITTER_NAME src` shows the names only in comments and messages. The rewritten integration suites pass against the installed git.

### Expected handoff content

The exact git invocation and environment addition, the three stderr markers and what each maps to, the GitError message format, and the behaviour change (a committer needs an email now). Any deviation from the planned files.

### Commit subject

`fix(git): ask git for the author and committer identity`

### Commit body

phax no longer reads GIT_AUTHOR_NAME, GIT_AUTHOR_EMAIL or GIT_COMMITTER_NAME. It asks `git -c user.useConfigOnly=true var` for the author or committer ident under LC_ALL=C, so git applies its own order and never guesses from the host. Git's 'no identity' is absent, and its refusal of an empty or disallowed name is reported instead of falling back to the configured identity.

---

## phase-08 — Docs for the environment at the boundary {#phase-08-docs}

**Recommended model:** claude-sonnet-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief assigns claude-sonnet-5 to mechanical documentation phases, over the skill's claude-sonnet-5-5 default.

The docs say what changed: the PHAX_HOME refusal's promise and its --json source, the catalogue's env key, the upgrade notes for the next release, and a drafted feature request to usage for a per-command env node, left for the operator to open or not.

### Detailed instructions

- docs/phax-home.md, section 'The variable's rules': the refusal now comes 'before the command runs or reads any phax state' (no longer 'before the command reads anything'). An empty or relative value is refused when the program variables are decoded, and an existing non-directory by the program preflight. Show the --json refused line with source env and path ["PHAX_HOME"]. Keep the list of home-free calls: completions, help, --version, --usage, --json-schema.
- docs/json-output.md, section Contracts: a command entry now holds name, input, stdin, env, output and errors. `env` is the JSON Schema of every variable the command reads, PHAX_HOME included, or null when it reads none, and the program options are not in it. Address the spec §11 reader, an agent or tool author learning the contract from --json-schema. Add the example `phax run --json-schema | jq '.env.properties | keys'`, which gives ["CLAUDE_CONFIG_DIR", "CODEX_HOME", "PHAX_HOME", "VIBE_HOME"], and `PHAX_HOME=relative phax validate --json`, which gives the refused line with source env. In 'Message lines on stderr', mention that a refused line's source may be env, naming the variable.
- docs/upgrading.md: add entries under the heading of the version in package.json, creating it at the top of 'Release by release' when absent. Entry 1: PHAX_VIBE_SPAWN_TIMEOUT_MS is removed, with no replacement. Entry 2: the PHAX_HOME --json refusal now has source env and path ["PHAX_HOME"] (text and exit 2 unchanged). Entry 3: `phax shell --shell <path>` exists, and an empty SHELL now falls back to bash.
- docs/upgrading.md, entry 4: phax asks git for the author and committer identity, so an operator with user.name but no user.email is no longer named, and an empty GIT_AUTHOR_NAME is refused, as git refuses it. Entry 5: --json-schema entries carry env.
- Create docs/upstream/usage-per-command-env.md, a feature request draft to usage (jdx/usage) for a per-command environment node. It covers the problem (a command reads variables that back no flag, and usage 7.4.1 has only flag and arg `env=` and the root `config` prop); the proposed shape (for example `cmd "run" { env "CODEX_HOME" help="..." }`, rendered by `usage g markdown` beside the flags); phax's workaround today (an after_long_help note); and the later idea `unknown_env prefix="PHAX_"`, out of scope. Open with a line saying the operator decides whether to open it. The file is outside the docs site's sources (site/build/sources.ts).
- Read each changed page against the shipped behaviour (pnpm dev) before committing.

### Planned files to create

- `docs/upstream/usage-per-command-env.md`

### Planned files to edit

- `docs/phax-home.md`
- `docs/json-output.md`
- `docs/upgrading.md`

### Optional files that may be edited

- `docs/security.md`

### Test strategy

- (none)

### Implementation order

1. docs/phax-home.md.
2. docs/json-output.md.
3. docs/upgrading.md.
4. docs/upstream/usage-per-command-env.md.

### Excluded scope

- Opening the usage feature request (the operator's decision).
- Regenerated files (already regenerated in phases 03, 05 and 06).
- The architectural guard (the operator writes it after the run).

### Verification

The site build renders docs/phax-home.md, docs/json-output.md and docs/upgrading.md without a broken link. Each documented command line, run through `pnpm dev`, prints what the page shows. `git grep -n process.env src` lists only the allowed sites named in the plan's Technical arbitrations, which the operator's guard will pin.

### Expected handoff content

The sections changed per page. The release heading used in upgrading.md. The draft's path for the operator. The output of `git grep -n process.env src`, for the operator writing the guard. Any deviation from the planned files.

### Commit subject

`docs: document environment variables as declared input`

### Commit body

docs/phax-home.md now promises the refusal before the command runs or reads any phax state, with an env-sourced --json refusal. docs/json-output.md describes the catalogue's env key for agents. docs/upgrading.md lists the removed PHAX_VIBE_SPAWN_TIMEOUT_MS, the refusal's new source, `phax shell --shell` and the git identity change. A feature request to usage for a per-command env node is drafted under docs/upstream/ for the operator.
