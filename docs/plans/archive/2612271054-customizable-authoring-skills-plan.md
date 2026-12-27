---
status: Completed
source-spec: docs/specs/2612271038-customizable-authoring-skills.md
completes-spec: true
approved:
  date: 2026-12-27
  baseline: efca2de
---
# Customizable authoring skills

Implements the approved spec `customizable-authoring-skills` (docs/specs/2612271038-customizable-authoring-skills.md) in full, in one run. Its §9b verdicts bind every phase: q-scope `repo-only`, q-place `phax-folder` (`.phax/doctrine/<kind>.md`) and q-floor `security-only`. So do everything its §10 lists as settled, its §10 constraints and its §7 non-goals. Every session phax starts receives the contract of its kind of work (phax's, never editable), then the sentence saying the contract wins, then the doctrine in force: the project's `.phax/doctrine/<kind>.md` when the working tree (or, for the review, the run base) holds one, and the default doctrine skill otherwise. A `--doctrine` file, when given, comes last. Headless sessions get the contract without its Markdown layout. Every authoring, revision, decision and code-review record names each doctrine source with the sha256 of the text sent.

The work runs core to surface in 14 phases, each sized for one agent turn. phase-01 adds the doctrine core and splits `phax-spec`. phase-02 is an interactive stop where a person reviews that first split, because phases 03, 09 and 11 repeat its pattern. phase-03 splits `phax-planning` and moves the generated blocks. phases 04 and 05 move the four record formats to the new `doctrine` field, recording the sources sessions follow at that point. Three acceptance pairs follow: phase-06 → phase-07 (the resolver, project doctrine and `--doctrine` for spec and plan authoring and revision), phase-08 → phase-09 (the review split and its run-base doctrine) and phase-10 → phase-11 (the decide splits and the decide doctrine). phase-12 proves the guarantees that cross every session, phase-13 changes `phax skills install`, and phase-14 writes the docs. The repository keeps working between phases. A skill is split only in the phase that also switches the session reading it, so no session is ever left without its contract or a doctrine, and no session reads a `.claude/skills/` copy as a doctrine once its own split lands.

An `acceptance` provider is configured (examples/vitest-acceptance). Acceptance tests carry vitest's `.fails` marker until their passing phase removes it. Before its commit, each acceptance phase removes its markers locally, confirms that each test fails on its own assertion for the reason its criterion names, restores the markers, and records every observed failure in its handoff. A frozen test can be fixed only by restarting the run. Every stub keeps today's behaviour and is reachable from production code. Tests start child processes only through tests/helpers/boundedSpawn.ts, point HOME, PHAX_HOME, GIT_CONFIG_GLOBAL and GIT_CONFIG_NOSYSTEM into a temporary directory, and run providers only as the fake CLIs of tests/helpers/fakeProviderCli.ts. Under `noUncheckedIndexedAccess`, they use an explicit `if (x === undefined) throw`, never `!`. No test reads a real `~/.phax`, `~/.claude`, `~/.codex` or `~/.vibe`, and no phase runs a real provider. phax's own habits stay the default doctrine: no phase creates a `.phax/doctrine/` file at the repository's root, and tests write theirs in temporary repositories.

Skill files. Claude Code protects `.claude/`. Every `.claude/skills/…` file a phase writes, new ones included, is listed in that phase's planned files. The operator starts the run with `phax run --allow-skill-edits`.

## Guard lifts

One lift, which the operator merges on `main` before `phax run`, as the guard-lifts skill describes. phases 04 and 05 freeze four record shapes and add one shared schema module. That brings five modules into the schemas package closure, which trips `CLOSURE_SRC_ALLOWLIST` in tests/unit/architecturalGuards.test.ts. Lift it with `const CLOSURE_SRC_PENDING = ["src/schemas/doctrineSource.ts", "src/schemas/history/authoring-record-manifest/0.45.0.ts", "src/schemas/history/decision-record-manifest/0.34.0.ts", "src/schemas/history/review-record-manifest/0.45.0.ts", "src/schemas/history/revision-record-manifest/0.45.0.ts"];` and filter those modules out before the comparison with `CLOSURE_SRC_ALLOWLIST`. The frozen modules import only `effect` and modules the allowlist already names (`src/schemas/refusal/adapter.ts`, `src/schemas/strictString.ts`). `src/schemas/doctrineSource.ts` imports only those too. No format id is added, so `BRIDGE_ONLY_DECODERS` and every map keyed by `FormatId` stay as they are. No new module writes status, does direct I/O in `src/cli/`, writes to process streams from `src/app/`, resolves config paths or reaches a home directory. The restore after the merge moves the five modules into `CLOSURE_SRC_ALLOWLIST`, sorted, and removes `CLOSURE_SRC_PENDING` and its filter. No phase edits a protected path: tests/unit/architecturalGuards*.test.ts, oxlint-baseline.json, knip-baseline.json, phax.json, the tsconfig and vitest configs, `.github/**`. No phase edits NEXT_STEPS.md either. If a phase meets a guard the lift does not cover, it stops and says so in its handoff, and never works around the guard.

## Gate profile

`standard`

## Required commands

- `pnpm exec tsx`
- `pnpm gen:model-catalog`
- `pnpm gen:usage-spec`
- `pnpm docs:cli`
- `pnpm test:unit`
- `pnpm test:integration`

All six are already in `security.agentCommands` in phax.json, so no PHAX security configuration change is needed. `pnpm exec tsx` runs `scripts/schemas-check.ts --write` in phases 04 and 05, and any behaviour-corpus regeneration script those phases need. `pnpm gen:model-catalog` rewrites the generated skill blocks in phase-03. `pnpm gen:usage-spec` and `pnpm docs:cli` regenerate phax.usage.kdl and docs/cli/reference.md in every phase that changes a help string. `pnpm test:unit` and `pnpm test:integration` run single test files, for example `pnpm test:integration tests/integration/doctrineAuthoring.acceptance.test.ts`. No phase runs `git rm`. A phase that deletes a file deletes it from the working tree, and the commit records the deletion.

## Technical arbitrations

- One source for the contract. Each kind's contract is one skill file, the existing name: `.claude/skills/phax-spec/SKILL.md`, `phax-planning`, `phax-review`, `phax-decide-spec` and `phax-decide-plan`. The Markdown layout sits inside it between `<!-- BEGIN layout -->` and `<!-- END layout -->` marker lines. The installed skill keeps the whole text. A headless prompt gets `headlessContract(text)` (src/domain/doctrine/contract.ts), which drops the YAML frontmatter and every layout block. It refuses an unclosed, nested or stray marker, and the CLI turns that refusal into the command's refusal, naming the skill. So a rule is written once. A rule a moved marker swallows fails tests/unit/doctrine/skillSplit.test.ts, which lists each kind's binding rules (the §5.7 rules, the traceability rules, the security floor, the review's severity, lens and escape values, the verdict shape) as phrases the headless contract must contain. Loss accepted: a phrase list in a test must follow a rewording of a rule.
- The triage. Every split phase (01, 03, 09, 11) writes its skills' triage into docs/briefs/customizable-authoring-skills-triage.md, one section per old skill. Each block of the old SKILL.md (heading, paragraph, list item, table, fenced block), named by its line range on the run's base and its first words, goes to exactly one of `contract`, `layout` or `doctrine`, with a note when the sentence was rewritten to separate a rule from an advice. A reviewer checks that file against `git show <base>:<skill>`. tests/unit/doctrine/skillSplit.test.ts checks what can be checked mechanically: each kind's binding rule phrases are in its headless contract; the security floor's sentence and its six losses are in the spec, plan, decide-spec and decide-plan contracts; no contract, and no phax-built prompt text, names a heading or a citable principle id of any default doctrine skill; no non-blank line other than headings and fence lines is in both a contract and its default doctrine; the layout's known fragments (frontmatter example, `## 1. Context` skeleton, §9 Markdown format, worked example) are inside layout blocks. Rewriting is allowed; losing a rule or an advice is not.
- Names and install. The default doctrine skills are `phax-spec-doctrine`, `phax-planning-doctrine`, `phax-review-doctrine`, `phax-decide-spec-doctrine` and `phax-decide-plan-doctrine`, under `.claude/skills/<name>/SKILL.md`, and each is added to package.json `files` in the phase that creates it. The contract skills keep today's names, so `phax-decide-spec` and `phax-decide-plan` become short contract skills: the verdict shape, the three modes, the security floor, the §9 format inside a layout block, and the pointer to the doctrine in force. Their principles E0, C1–C5, S1–S10 and their precedence move to the doctrine skills. `phax skills install` lists each contract skill followed by its doctrine skill (§6), and leaves `phax-cli` and `phax-decide-review` as they are. Loss accepted: an agent that installs only `phax-decide-spec` by name gets no principles until it also installs `phax-decide-spec-doctrine`, and the contract skill tells it so.
- The resolver. `resolveSessionDoctrine` (src/app/resolveSessionDoctrine.ts) is the one use case for the five kinds. It replaces src/app/resolveDoctrine.ts and `resolveReviewSkill` in src/app/reviewCode.ts, which are deleted, not wrapped. From the working tree (spec, plan, decide), it lstats `.phax`, `.phax/doctrine` and `.phax/doctrine/<kind>.md` through `FileSystem.entryKind`. When the place is absent, the default stands. When any of the three is a symbolic link, or the place is a directory or any other non-regular entry, the session is refused as `not a regular file`. So no file outside the repository is ever read as a project doctrine. From a tree in git (the review), it reads `.phax/doctrine/review.md` from the run base's tree with `Git.readTree` and `Git.readBlob`. Only a regular blob (100644, 100755) is a doctrine. A symbolic link (120000), a submodule or a tree is refused as not a regular file. It never reads the worktree or a phase branch, and it compares the base's entry with the final phase branch's to warn when the run changed it (§5.13, §5.14). A run base that cannot be read keeps today's protection: the default stands and the review says the base could not be read, since phax cannot tell an absent doctrine from an unreadable one. A doctrine whose text is only whitespace is refused as `empty`, and one that cannot be read is refused as `cannot be read`. The `--doctrine` file must resolve inside the repository and be a regular file with no symbolic link on its repository path. A path outside the repository is refused, because the record names it by a repository path. Loss accepted: personal notes outside the repository must be copied in to be used. Each command maps `DoctrineRefusedError` to the exit code it already uses for a refused input. `phax artifact new --headless` uses its authoring refusal (12). `revise`, `decide` and `review-code` use their own refused-input codes.
- What is sent and hashed. The default doctrine is the default doctrine skill's SKILL.md verbatim. The project doctrine and the `--doctrine` file are their bytes decoded verbatim. Each source's sha256 is of exactly that text, so a test can recompute it from the file. The prompt order is: `# Contract`, the contract (headless, or whole where the Markdown layout applies: interactive decide on a hand-authored artifact keeps the §9 format), the contract-wins sentence `Where the doctrine or the session doctrine file contradicts the contract, the contract applies.`, `# Doctrine` naming its source, the doctrine text, then `## Session doctrine (<path>)` and the file's text. A revision, whether it starts a new session or resumes the authoring session, sends the contract and the doctrine in force in its first turn, so its record is exact. Loss accepted: a resumed revision repeats instructions its session already holds. A `--doctrine` file on decide must still define at least one citable id and redefine none, as today. On spec and plan sessions it may define none. A doctrine in force without ids lets verdicts cite nothing (§5.16).
- The records. Four persisted formats change, each with a required `doctrine` array. Each freezes its current shape under src/schemas/history/ and gets its `next` snapshot, its package release entry and its behaviour-corpus cases in the same phase. `authoring-record-manifest` freezes 0.45.0 and takes `doctrine` after `routing`. `revision-record-manifest` freezes 0.45.0 and takes `doctrine` after `routing`, in every outcome. `decision-record-manifest` freezes 0.34.0 and keeps `doctrine` where it is, its sources moving from `skill`/`fingerprint` to `default`/`project`/`file` with `sha256`. `review-record-manifest` freezes 0.45.0 and becomes a union by `review`: the `code-review` member takes `doctrine` after `routing`, and the `compliance-review` member has none, because the compliance review follows no doctrine. A source is `{ kind: "default", name, sha256 }`, `{ kind: "project", path, sha256 }` or `{ kind: "file", path, sha256 }`. A code-review source is `default` or `{ kind: "project", path, base, sha256 }`, where `base` is the run base's full commit sha. The spec's example abbreviates it, but the full sha finds the text again unambiguously. The shared schemas live in the new src/schemas/doctrineSource.ts. In memory, an authoring, revision or code-review manifest of a frozen shape reads `doctrine: null` (not recorded), and phax never guesses one. A frozen decision manifest is lifted faithfully: a `skill` source from `bundled` becomes `default` with that skill's name, from `project` becomes `project` with the path `.claude/skills/<name>/SKILL.md`, and `fingerprint` becomes `sha256`. code-review.json and code-review-session.json do not change.
- The generated blocks. `pnpm gen:model-catalog` (scripts/generate-model-catalog.ts) writes the `model-catalog` region into `.claude/skills/phax-planning/SKILL.md` (the planning contract) and the `phase-model-policy` region into `.claude/skills/phax-planning-doctrine/SKILL.md`. Each region is declared with the one file it lives in. `--check` reports a stale or missing region by file, and a region found in the other file is an error. The tests that pin them move with them (tests/unit/generateModelCatalog.test.ts, tests/unit/routing/catalogRefresh.test.ts). The run-start preflight and `phax plans lint` read neither file (§5.21).
- Everything else that names the skills or their paths moves in the phase that changes the behaviour it describes. Help strings change with their command (`--doctrine` on `artifact new` and `revise` in phase-06, `review-code` in phase-09, `artifact decide` in phase-11, `skills install` in phase-13), each followed by `pnpm gen:usage-spec` and `pnpm docs:cli`. The `review skill:` lines become `review doctrine:` lines in phase-09, including the resumed session's `review doctrine: the one this session started with`, and the phase searches the whole test tree for the old text. The tests that pin skill text move with each split. package.json `files` gains each doctrine skill when it is created. README.md, AGENTS.md, docs/arbitration.md, docs/revising-drafts.md, docs/security.md, docs/upgrading.md, the site's page list and the `phax-cli` skill change in phase-14, which also writes docs/your-doctrine.md (§11). A project copy under `.claude/skills/` is no longer read, and docs/upgrading.md says how to move it to `.phax/doctrine/<kind>.md`. There is no back-compat shim.
- Acceptance pairs. A criterion that today's code already satisfies cannot carry an expected-failure marker, so `ac-lint-blind` is an in-phase test of phase-07. The prompt-content criteria whose entry is a pure builder or a skill file (`ac-spec-contract-rules`, `ac-contract-rules`, `ac-security-floor-plan`, `ac-generated`, `ac-no-layout`, `ac-contract-neutral`, `ac-security-floor`) are in-phase tests of the phase that writes the contract. The guarantees that span every session (`ac-five-places`, `ac-contract-always`, `ac-contract-wins`, `ac-installed-ignored`) are in phase-12, once every session resolves its doctrine. The acceptance tests drive the real CLI in a temporary repository with the fake provider CLI, and judge only what a command prints, its exit code, the prompt the fake provider received, the files and commits it left and the records branch.

---

## phase-01 — Spec contract and default spec doctrine {#phase-01-spec-split}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** Splitting phax-spec line by line between contract, layout and doctrine is judgement work, and this phase also sets the pattern three later splits repeat. It takes claude-opus-5-5 at high; claude-opus-5-6, the stronger default, is unknown to the installed phax 0.51.0 that checks models at run start.

A headless spec session, new or revised, receives the spec contract without its Markdown layout, then the sentence that the contract wins, then the default spec doctrine from the new `phax-spec-doctrine` skill. The installed `phax-spec` skill keeps the layout and points to the doctrine in force. The doctrine core that later phases extend lands here.

### Detailed instructions

- Domain core. Create `src/domain/doctrine/kinds.ts`: `DOCTRINE_KINDS = ["spec", "plan", "review", "decide-spec", "decide-plan"] as const`, the type `DoctrineKind`, `projectDoctrinePath(kind)` answering `.phax/doctrine/<kind>.md`, and one table naming each kind's contract skill (`phax-spec`, `phax-planning`, `phax-review`, `phax-decide-spec`, `phax-decide-plan`) and default doctrine skill (`phax-spec-doctrine`, `phax-planning-doctrine`, `phax-review-doctrine`, `phax-decide-spec-doctrine`, `phax-decide-plan-doctrine`). Export only what src/ uses in this phase, because knip's production mode reports an export only a test uses. Later phases add to the table's readers, not to its shape.
- Create `src/domain/doctrine/contract.ts`. `LAYOUT_BEGIN = "<!-- BEGIN layout -->"` and `LAYOUT_END = "<!-- END layout -->"`, each a whole line. `headlessContract(skillText): Result<string, string>` drops a leading YAML frontmatter block and every line from a begin marker through its end marker. It fails, naming the line number, on an end without a begin, a begin inside a block, or a block left open. `skillBody(text)` drops the frontmatter only. Both are pure.
- Create `src/domain/doctrine/instructions.ts`. `CONTRACT_WINS_LINE = "Where the doctrine or the session doctrine file contradicts the contract, the contract applies."`. `sessionInstructions({ contract, doctrine })` returns the text `# Contract` + contract + the contract-wins line + `# Doctrine — default (\`<skill name>\`)` + the doctrine text verbatim. The doctrine input is typed `{ kind: "default"; name: string; text: string }` in this phase. phase-07 adds the project doctrine and the session file.
- Create `src/cli/commands/bundledInstructions.ts`. `readBundledInstructions(kind)` reads `<defaultBundleRoot()>/<contract skill>/SKILL.md` and `<defaultBundleRoot()>/<default doctrine skill>/SKILL.md` through the FileSystem port and answers `{ contractSkill: { name, text }, defaultDoctrine: { name, text } }`. In this phase only the `spec` kind calls it. `plan` keeps reading the whole `phax-planning` skill until phase-03.
- Split `.claude/skills/phax-spec/SKILL.md`, the judgement at the heart of this phase. Read every line. The contract (what phax enforces whatever the doctrine says) keeps: the sections and what each holds, the EARS patterns, the surface kinds and `summary`, ids and traceability (every requirement is referenced by at least one acceptance criterion, criterion ids from the sidecar), `other` as a reserved option id, the lifecycle and approval rules phax enforces, the headless answer's fields and what they mean where their names do not say it, and every rule phax checks that the JSON Schema cannot state. The Markdown layout (inside layout markers) holds: the frontmatter block, the numbered-heading `## 1. Context` skeleton, the §9 Markdown format, anchors and the worked example. Everything else goes to `.claude/skills/phax-spec-doctrine/SKILL.md`, which has its own frontmatter (`name: phax-spec-doctrine`, a description saying it is the default doctrine for writing a spec): what, not how; the size of a spec; how to arbitrate on the dominant loss; the project policies it states (no back-compat shim, explicit enums); the anti-patterns; how to review a spec. Where one sentence mixes a rule and an advice, rewrite it into a rule sentence in the contract and an advice sentence in the doctrine. Lose neither.
- Write the security floor into the spec contract, outside any layout block: an option whose loss weakens a security boundary is always a question for the person, left open even when only one option seems viable, and never a settled arbitration or a loss accepted in silence. List what counts as a security loss: a command granted to a session; a wider write scope, sandbox or network path; a process that runs outside the sandbox; a file an agent can edit that decides what another command runs; a credential or token within reach. Phrase it so that phases 03 and 11 can reuse the same sentences.
- Near the top of the contract skill, outside any layout block, add the pointer for interactive agents: the project doctrine for writing a spec is `.phax/doctrine/spec.md`; when that file exists, follow it; otherwise follow the `phax-spec-doctrine` skill; where either contradicts this contract, the contract applies. The contract must name no heading, step or principle id of the default doctrine.
- Create `docs/briefs/customizable-authoring-skills-triage.md` with a short introduction (what the file is, the three destinations, how to check it against `git show <base>:<skill path>`) and a `## phax-spec` section. It is a table with one row per block of the old SKILL.md: its line range on this phase's base, its first words, its destination (`contract`, `layout` or `doctrine`) and a note when it was rewritten or split. Later phases add `phax-planning`, `phax-review`, `phax-decide-spec` and `phax-decide-plan` sections.
- Prompts. `buildAuthoringPrompt` (src/domain/authoring/prompt.ts) and `buildRevisePrompt` (src/domain/revise/prompt.ts) take an `instructions` string (the result of `sessionInstructions`) in place of `skillText`, and place it first, where the skill text was. For a spec, `instructions` is built from `headlessContract(phax-spec)` and the default spec doctrine. For a plan in this phase, the caller still passes the whole `phax-planning` text unchanged. `buildRevisePrompt` sends `instructions` on a resumed session too, not only on a new one, so the record phase-04 adds is exact; update its doc comment and src/app/reviseArtifact.ts accordingly. src/app/authorArtifact.ts carries the new input field.
- CLI. In src/cli/definitions/artifactNew.ts and src/cli/definitions/artifactRevise.ts, replace the spec branch of the bundled read with `readBundledInstructions("spec")` and `headlessContract`. A contract that `headlessContract` refuses stops the command with its existing refused-input error and a message naming the skill file. Leave the `plan` branch reading `phax-planning/SKILL.md` whole.
- package.json `files`: add `.claude/skills/phax-spec-doctrine`.
- Tests. Create `tests/unit/doctrine/contract.test.ts` for `headlessContract` and `sessionInstructions`. Create `tests/unit/doctrine/skillSplit.test.ts`, organised by kind so later phases add a block per kind. For spec, it checks the binding phrases in the headless contract (traceability: every requirement referenced by at least one criterion; `other` reserved; the section list), the security floor sentence and its six losses, the interactive pointer, that no contract line names a heading of `phax-spec-doctrine`, that no non-blank, non-heading, non-fence line is in both files, and that the frontmatter block, the `## 1. Context` skeleton, the §9 Markdown format and the worked example are inside layout blocks (absent from the headless contract, present in the whole skill). Update tests/unit/authoringPrompt.test.ts and tests/unit/revise/prompt.test.ts for the new input. Search the whole test tree for tests that read `phax-spec/SKILL.md` text that moved (tests/unit/skills.test.ts, tests/unit/approvalRecordDocs.test.ts, tests/unit/planningSkillAcceptance.test.ts, tests/unit/acceptanceWords.test.ts) and point each at the file that now holds its text.
- Never read `.claude/skills/` of the working tree as a doctrine. The bundle root is the only source in this phase. No `.phax/doctrine/` file is created at the repository root.

### Planned files to create

- `src/domain/doctrine/kinds.ts`
- `src/domain/doctrine/contract.ts`
- `src/domain/doctrine/instructions.ts`
- `src/cli/commands/bundledInstructions.ts`
- `.claude/skills/phax-spec-doctrine/SKILL.md`
- `docs/briefs/customizable-authoring-skills-triage.md`
- `tests/unit/doctrine/contract.test.ts`
- `tests/unit/doctrine/skillSplit.test.ts`

### Planned files to edit

- `.claude/skills/phax-spec/SKILL.md`
- `src/domain/authoring/prompt.ts`
- `src/domain/revise/prompt.ts`
- `src/app/authorArtifact.ts`
- `src/app/reviseArtifact.ts`
- `src/cli/definitions/artifactNew.ts`
- `src/cli/definitions/artifactRevise.ts`
- `package.json`
- `tests/unit/authoringPrompt.test.ts`
- `tests/unit/revise/prompt.test.ts`
- `tests/unit/skills.test.ts`

### Optional files that may be edited

- `tests/unit/approvalRecordDocs.test.ts`
- `tests/unit/planningSkillAcceptance.test.ts`
- `tests/unit/acceptanceWords.test.ts`
- `tests/integration/authorArtifact.test.ts`
- `tests/integration/reviseArtifact.test.ts`
- `tests/integration/artifactNewHeadlessCommand.test.ts`
- `tests/integration/artifactReviseCommand.test.ts`
- `tests/helpers/reviseHarness.ts`

### Boundary contracts

Producer: the bundle (`.claude/skills/phax-spec/SKILL.md` and `.claude/skills/phax-spec-doctrine/SKILL.md`), read by `readBundledInstructions` in src/cli/commands/bundledInstructions.ts. Consumer: the authoring and revise use cases, which receive one `instructions` string built by `sessionInstructions` (src/domain/doctrine/instructions.ts) from `headlessContract` (src/domain/doctrine/contract.ts). The stable need is that the contract comes first, then the contract-wins line, then the doctrine. The doctrine input grows in phase-07 (project, file) without changing that order.

### Test strategy

- headlessContract drops the frontmatter and every layout block and keeps every other line in order — small · example · expected text for hand-written skill fixtures · in-phase
- an unclosed, nested or stray layout marker is refused with its line number, never silently dropped — small · boundary · typed refusal naming the line · in-phase
- the headless spec contract states that every requirement is referenced by at least one acceptance criterion and that other is a reserved option id — small · example · phrase list per kind in skillSplit.test.ts · in-phase · ac-spec-contract-rules
- the headless spec prompt holds no frontmatter block, no 1. Context skeleton, no §9 Markdown format and no worked example, while the whole phax-spec skill holds all four — small · example · fragment presence in the built prompt and in the skill file · in-phase · ac-no-layout
- the spec authoring and revise prompts state that the contract wins, placed after the contract and before the doctrine — small · example · index order of the contract, the CONTRACT_WINS_LINE and the doctrine in the prompt · in-phase · ac-contract-wins
- no line other than headings and fences sits in both the spec contract and the default spec doctrine, and the contract names no heading of the doctrine — small · property · set intersection of the two files' lines is empty · in-phase
- a resumed revision still sends the instructions in its first turn — small · example · buildRevisePrompt output for session resume · in-phase

### Implementation order

1. src/domain/doctrine/kinds.ts, contract.ts and instructions.ts with their unit tests
2. the split of phax-spec into contract (with layout blocks) and phax-spec-doctrine, and the triage section
3. skillSplit.test.ts for spec
4. the prompt builders and use cases take `instructions`
5. bundledInstructions.ts and the CLI spec branches
6. package.json files, then the moved skill-text tests

### Excluded scope

- Splitting phax-planning, phax-review or the decide skills (phases 03, 09, 11).
- Reading a project doctrine or a `--doctrine` file (phase-07).
- Any record change (phases 04, 05).
- `phax skills install` (phase-13) and the docs (phase-14).

### Verification

A headless spec authoring prompt built from the bundle starts with `# Contract`, holds the traceability rule, the security floor and the contract-wins line before `# Doctrine — default (`phax-spec-doctrine`)`, and holds none of the four layout fragments. `.claude/skills/phax-spec/SKILL.md` still holds them inside layout blocks. Every block of the old phax-spec appears in exactly one row of the triage file.

### Expected handoff content

The exact exports of src/domain/doctrine/kinds.ts, contract.ts and instructions.ts and of src/cli/commands/bundledInstructions.ts, with their signatures. The marker lines and the security-floor sentences verbatim, which phases 03 and 11 reuse. Where the triage file is and how its rows are written. Which skill-text tests moved, and to which file. Any rule sentence rewritten from a mixed sentence, with both halves. Any deviation from the planned file lists, with the reason.

### Commit subject

`feat(doctrine): split phax-spec into a contract and a default doctrine`

### Commit body

Every headless spec session now receives the spec contract without its Markdown layout, the sentence that the contract wins, then the default spec doctrine from the new phax-spec-doctrine skill. The layout stays in the installed phax-spec skill between layout markers, and headlessContract drops it, refusing a malformed marker. The doctrine core (kinds, contract extraction, session instructions) lands with the first split, and the triage of phax-spec is recorded line by line in docs/briefs/customizable-authoring-skills-triage.md.

---

## phase-02 — Review the first skill split {#phase-02-review-split}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium
**Mode:** interactive

A person reviews the phax-spec split and the doctrine core before three later phases repeat the pattern on phax-planning, phax-review and the decide skills, and corrects the triage or the core where it is wrong.

### Detailed instructions

- Review the split of `.claude/skills/phax-spec/SKILL.md` into the contract, its layout blocks and `.claude/skills/phax-spec-doctrine/SKILL.md`, against `git show <run base>:.claude/skills/phax-spec/SKILL.md` and the triage section in docs/briefs/customizable-authoring-skills-triage.md. Check that every old block lands in exactly one place, that each rewritten sentence keeps both its rule and its advice, and that the contract holds only what phax enforces.
- The pattern at stake: where the line between contract and doctrine is drawn (q-floor `security-only`: only the security floor among the decide-style rules stays in the contract; lint-enforced rules and the meaning of fields stay; policies, anti-patterns and method go to the doctrine), the marker lines, the security-floor sentences, the interactive pointer paragraph and the triage row format. phase-03 (phax-planning), phase-09 (phax-review) and phase-11 (phax-decide-spec, phax-decide-plan) repeat all of it.
- Review the doctrine core: `headlessContract`'s refusals, the `# Contract` / contract-wins / `# Doctrine` order in `sessionInstructions`, and the binding-phrase lists in tests/unit/doctrine/skillSplit.test.ts, which every later split extends.
- Correct what is wrong in place. The phase's correction is committed by `phax resume` with the gate.

### Planned files to create

- (none)

### Planned files to edit

- (none)

### Optional files that may be edited

- `.claude/skills/phax-spec/SKILL.md`
- `.claude/skills/phax-spec-doctrine/SKILL.md`
- `docs/briefs/customizable-authoring-skills-triage.md`
- `src/domain/doctrine/contract.ts`
- `src/domain/doctrine/instructions.ts`
- `src/domain/doctrine/kinds.ts`
- `tests/unit/doctrine/skillSplit.test.ts`
- `tests/unit/doctrine/contract.test.ts`

### Test strategy

- (none)

### Implementation order

1. read the triage against the base's phax-spec
2. read the contract, then the doctrine
3. read the doctrine core and the skill-split test
4. correct in place

### Excluded scope

- Splitting any other skill.
- Any change outside the optional files.

### Verification

The person's corrections, if any, keep tests/unit/doctrine/skillSplit.test.ts and tests/unit/doctrine/contract.test.ts green, and the triage still accounts for every block of the base's phax-spec.

### Expected handoff content

What the person changed in the split, the triage or the core, and the rule each change sets for the later splits.

### Commit subject

`docs(doctrine): correct the phax-spec split after review`

### Commit body

A person reviewed the first split of a phax skill into contract, layout and default doctrine, its triage and the doctrine core, before phax-planning, phax-review and the decide skills repeat the pattern, and corrected them where needed.

---

## phase-03 — Plan contract and default planning doctrine {#phase-03-planning-split}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** Splitting the 938-line planning skill between contract, layout and doctrine is judgement work, and a misplaced rule silently weakens every later plan. It takes claude-opus-5-5 at high; the newer default claude-sonnet-5-6 is unknown to the installed phax 0.51.0.

A headless plan session, new or revised, receives the plan contract without its Markdown layout (every rule phax enforces that the plan document's schema cannot state, the security floor and the model catalog), the contract-wins sentence, then the default planning doctrine from the new `phax-planning-doctrine` skill, which carries the default model policy. `pnpm gen:model-catalog` writes and checks each generated block in its own file.

### Detailed instructions

- Follow the split pattern phase-01 set and phase-02 reviewed: read tests/unit/doctrine/skillSplit.test.ts, the phax-spec contract and the `## phax-spec` section of docs/briefs/customizable-authoring-skills-triage.md first, and reuse their marker lines, security-floor sentences and pointer paragraph verbatim.
- Split `.claude/skills/phax-planning/SKILL.md` (938 lines). The contract keeps: the planned files and their end-of-phase reconciliation, skill files and their declaration, the rules lint enforces on acceptance and interactive phases (placement, an acceptance test file is one of its phase's planned files to create or edit, one phase passes one acceptance phase, no planned file on an interactive phase), the test line's grammar and its coordinates' meanings, assignment bounds and the `assignmentReason` rule (a phase outside its governing bound says why, a conforming phase carries none), the criterion id rule (never `acceptance`, `in-phase` or `oracle`), required commands, the gate profile declaration, the model catalog section with its generated `model-catalog` block, no phax lifecycle command in a phase, a phase reads its own section, briefs already in the prompt, and the headless answer's fields and what they mean. The layout blocks hold: the frontmatter block, the phase section skeleton, the heading and anchor format, the field-location table where it teaches Markdown placement, and the worked example. The doctrine (`.claude/skills/phax-planning-doctrine/SKILL.md`, frontmatter `name: phax-planning-doctrine`) holds: how to cut phases, plan outside-in and implement inside-out, the test strategy defaults by kind of code, what makes a good acceptance test, when to stop for an interactive review, choosing a model and effort with the generated `phase-model-policy` block, spikes, what makes a good phase boundary, technical arbitrations framed on the dominant loss, and the anti-patterns. The security floor (headless: leave such an option in `openQuestions`, never in `technicalArbitrations`) goes to the contract with phase-01's sentences, rewritten for a plan. Add the pointer paragraph naming `.phax/doctrine/plan.md` and `phax-planning-doctrine`. The contract names no heading or step of the doctrine.
- Add a `## phax-planning` section to docs/briefs/customizable-authoring-skills-triage.md, in phase-01's row format.
- Generator. In scripts/generate-model-catalog.ts, replace `SKILL_FILES` with a list of `{ file, markers }` regions: `model-catalog` in `.claude/skills/phax-planning/SKILL.md`, `phase-model-policy` in `.claude/skills/phax-planning-doctrine/SKILL.md`. Write mode rewrites each region in its file. `--check` reports a stale or missing region naming its file, and a marker pair of one region found in the other file is an error. Keep the legacy migration helpers only where they still apply to the contract file and are covered by tests; remove a helper whose anchor no longer exists. Run `pnpm gen:model-catalog`, then `pnpm gen:model-catalog --check`.
- Prompts. In src/cli/definitions/artifactNew.ts and src/cli/definitions/artifactRevise.ts, the `plan` branch now reads `readBundledInstructions("plan")` and `headlessContract`, like spec. Remove the per-file `SKILL_SOURCE_DIR_FOR_KIND` tables once neither branch needs them. In src/domain/authoring/prompt.ts, rewrite `ACCEPTANCE_CONFIGURED_LINE` so it names no section of a skill, for example: `you may declare an acceptance phase and its passing phase, under the contract's acceptance rules`.
- package.json `files`: add `.claude/skills/phax-planning-doctrine`.
- Tests. Extend tests/unit/doctrine/skillSplit.test.ts with a `plan` block: the binding phrases of §5.7 in the headless plan contract (an acceptance test file is one of its phase's planned files; a skill file must be declared in the phase's planned files; a phase outside its assignment bound gives an `assignmentReason`; a criterion id is never `acceptance`, `in-phase` or `oracle`; no phase runs a lifecycle command); the security floor sentence and its six losses; the pointer; no shared lines; no doctrine heading named; layout fragments inside layout blocks. Assert the `model-catalog` markers occur only in the contract and the `phase-model-policy` markers only in the doctrine. Move every test that pins planning-skill text to the file that now holds it: tests/unit/skills.test.ts, tests/unit/planningSkillGateProfile.test.ts, tests/unit/completesSpecDocs.test.ts, tests/unit/planningSkillAcceptance.test.ts, tests/unit/acceptanceWords.test.ts, tests/unit/generateModelCatalog.test.ts and tests/unit/routing/catalogRefresh.test.ts. Update tests/unit/authoringPrompt.test.ts for the plan prompt.
- `phax plans lint` and the run-start preflight read neither skill file; do not make them.

### Planned files to create

- `.claude/skills/phax-planning-doctrine/SKILL.md`

### Planned files to edit

- `.claude/skills/phax-planning/SKILL.md`
- `docs/briefs/customizable-authoring-skills-triage.md`
- `scripts/generate-model-catalog.ts`
- `src/domain/authoring/prompt.ts`
- `src/cli/definitions/artifactNew.ts`
- `src/cli/definitions/artifactRevise.ts`
- `package.json`
- `tests/unit/doctrine/skillSplit.test.ts`
- `tests/unit/generateModelCatalog.test.ts`
- `tests/unit/skills.test.ts`
- `tests/unit/planningSkillGateProfile.test.ts`
- `tests/unit/completesSpecDocs.test.ts`
- `tests/unit/authoringPrompt.test.ts`

### Optional files that may be edited

- `tests/unit/planningSkillAcceptance.test.ts`
- `tests/unit/acceptanceWords.test.ts`
- `tests/unit/routing/catalogRefresh.test.ts`
- `src/cli/commands/bundledInstructions.ts`
- `src/domain/doctrine/kinds.ts`
- `tests/integration/artifactNewHeadlessCommand.test.ts`
- `tests/integration/artifactReviseCommand.test.ts`

### Boundary contracts

Producer: `pnpm gen:model-catalog` writes the model catalog into the planning contract and the default model policy into the default planning doctrine, from DEFAULT_PROVIDER_CONFIG and PHASE_MODEL_POLICY. Consumers: the headless plan prompt (contract then doctrine, through `readBundledInstructions("plan")`) and an interactive agent that loads both installed skills. The standard gate's `pnpm gen:model-catalog --check` step keeps both regions pinned to code.

### Test strategy

- the headless plan prompt states the five §5.7 rules whatever doctrine follows — small · example · phrase list for plan in skillSplit.test.ts · in-phase · ac-contract-rules
- the headless plan prompt states that a security-weakening option stays an open question even when only one option seems viable, and lists the six security losses — small · example · security-floor phrases in the plan contract · in-phase · ac-security-floor-plan
- the model-catalog block is found only in the planning contract and checked against the catalog, the phase-model-policy block only in the default planning doctrine and checked against the policy — small · example · generator check mode and marker positions per file · in-phase · ac-generated
- the generator refuses a region found in the wrong file and names the file of a stale region — small · boundary · error text and exit status of check mode on fixture contents · in-phase
- the headless plan and plan-revise prompts carry no frontmatter block, phase skeleton or worked example — small · example · fragment presence in the built prompts · in-phase · ac-no-layout
- no line other than headings and fences sits in both the plan contract and the default planning doctrine — small · property · set intersection of the two files' lines is empty · in-phase

### Implementation order

1. the split of phax-planning and its triage section
2. the generator's two regions, then pnpm gen:model-catalog
3. skillSplit.test.ts for plan and the moved planning-text tests
4. the CLI plan branches and the authoring prompt line
5. package.json files

### Excluded scope

- Project doctrine and `--doctrine` (phase-07).
- Records (phases 04, 05).
- Any change to `phax plans lint`, the extraction or the run preflight.

### Verification

`pnpm gen:model-catalog --check` passes with the catalog in the contract and the policy in the doctrine. A headless plan prompt built from the bundle states each §5.7 rule and the security floor before the default planning doctrine, and holds no worked example. Every block of the old phax-planning appears in exactly one triage row.

### Expected handoff content

The generator's region list and its check output format. Every planning-text test that moved and to which file. Each mixed sentence rewritten, with both halves. Any rule whose phrase list entry differs from §5.7's wording, and why. Any deviation from the planned file lists, with the reason.

### Commit subject

`feat(doctrine): split phax-planning into a contract and a default doctrine`

### Commit body

Every headless plan session now receives the plan contract without its Markdown layout: the rules phax enforces that the plan document's schema cannot state, the security floor and the model catalog. Then come the contract-wins sentence and the default planning doctrine from the new phax-planning-doctrine skill, which carries the default model policy. pnpm gen:model-catalog writes and checks each generated block in its own file, and the triage of phax-planning joins the triage file.

---

## phase-04 — Authoring and revision records name their doctrine {#phase-04-authoring-records}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** high
**Assignment reason:** Freezing two published formats and rippling a required field through their readers, package wiring, corpus and fixtures follows an existing pattern but touches many files. It takes claude-sonnet-5-5 at high rather than the default medium; the newer default model is unknown to the installed phax 0.51.0.

Every authoring and revision record carries a required `doctrine` array that names each doctrine source the session followed, with the sha256 of the text sent. Today that is the default doctrine skill. Both formats move to a new shape whose 0.45.0 predecessor is frozen and still readable.

### Detailed instructions

- Shared schema. Create `src/schemas/doctrineSource.ts`, importing only `effect`, `./refusal/adapter.js` and `./strictString.js`. `Sha256Schema` is a 64-hex string, with the refusal label and description written as decisionRecord.ts writes `FingerprintSchema`. `SessionDoctrineSourceSchema` is the union `{ kind: "default", name: NonEmptyString, sha256 }` | `{ kind: "project", path: NonEmptyString, sha256 }` | `{ kind: "file", path: NonEmptyString, sha256 }`. Export the schema and its type, with doc comments saying what each source is and that the sha256 is of the exact text sent. phase-05 adds the code-review source here.
- Domain. Create `src/domain/doctrine/sources.ts`: `sha256Of(text)` (node:crypto, as src/domain/decide/doctrine.ts already does) and `doctrineSourcesOf(instructionsInput)` answering the ordered sources of what `sessionInstructions` sent. Declare its own source type. Add a type-level assertion in tests/type/ that it equals the schema's type, as the decision record's failure literals are kept equal. `sessionInstructions` may expose the sources it placed instead, as long as there is one place that decides both the order sent and the order recorded.
- Freeze first. Create `src/schemas/history/authoring-record-manifest/0.45.0.ts` and `src/schemas/history/revision-record-manifest/0.45.0.ts` as standalone copies of today's file schemas, in the style of the existing 0.30.0 and 0.38.0 modules: export the schema, the type and `decode…V0_45_0`. Each header comment says which releases wrote the shape, that it is never edited (packages/schemas/history.lock.json pins its bytes), and that in phax only src/schemas/persisted.ts imports it.
- Current shapes. In src/schemas/authoringRecord.ts, add a required `doctrine: Schema.Array(SessionDoctrineSourceSchema)` right after `routing`. In src/schemas/revisionRecord.ts, add it after `routing` in the shared fields, so every outcome carries it. The in-memory manifests type `doctrine` as `readonly SessionDoctrineSource[] | null`, null meaning not recorded. Extend `withUnrecordedAuthoringRouting` and `withUnrecordedRevisionRouting` (or add siblings) so a lift from any frozen shape sets `doctrine: null` in its place. Never guess a source.
- Readers. In src/schemas/persisted.ts, `readAuthoringRecordManifest` and `readRevisionRecordManifest` read a document stamped at or above 0.45.0 and below the current stamp with the new frozen decoders, lifted with `doctrine: null`. Older branches also gain `doctrine: null`. Read how `isStampedBelowCurrent` and `compareReleases` bound the ranges, so a current-stamp document goes to the current decoder.
- Writers. src/app/writeAuthoringRecord.ts and src/app/writeRevisionRecord.ts take the sources and write them. src/app/authorArtifact.ts and src/app/reviseArtifact.ts pass `doctrineSourcesOf` of the instructions they sent, for committed and failed sessions alike. A plan or spec session records `[{ kind: "default", name: "phax-planning-doctrine" | "phax-spec-doctrine", sha256 }]`, where the sha256 is of the default doctrine skill's SKILL.md text verbatim.
- Package. In packages/schemas/src/formats/recordManifests.ts, list 0.45.0 as a released shape for both formats with the frozen schemas and decoders, wired as 0.30.0 and 0.38.0 are. `toLatest…` answers `doctrine: Unknown` for every shape without the field. Export the frozen schemas and types from packages/schemas/src/index.ts beside the earlier ones.
- Corpus and registries. Add the frozen subjects in tests/behaviourCorpus/subjects.ts, their lines in tests/helpers/property/formatRegistry.ts, and their types in tests/type/schemasPackage.ts. In tests/behaviourCorpus/cases/formats/ and cases/encode/ for `authoring-record-manifest` and `revision-record-manifest`, add these cases: an accepted current document with a `default` source, an accepted one with `project` and `file` sources, a refused one without `doctrine`, a refused one whose sha256 is not 64 hex, and an accepted 0.45.0-stamped document read by the frozen decoder. Never change a captured expectation, and bring each new case's expectation with it.
- Then run `pnpm exec tsx scripts/schemas-check.ts --write`. It writes `packages/schemas/snapshots/authoring-record-manifest/next.schema.json`, `packages/schemas/snapshots/revision-record-manifest/next.schema.json`, the history.lock.json lines, src/schemas/release.ts and the generated current-shape names. Never hand-edit any of them, and keep each 0.45.0 snapshot byte-identical. tests/unit/behaviourCorpus/coverage.test.ts must pass.
- Fixtures. Run `pnpm test:type` and `pnpm test`, and fix every fixture that builds a current authoring or revision manifest without `doctrine`. Never weaken an assertion. Name each such file in the handoff as a deviation.
- Never edit tests/unit/architecturalGuards.test.ts. The operator's lift names the new modules in `CLOSURE_SRC_PENDING`. If it is missing, or the closure brings in another src/ module, stop and say so in the handoff.

### Planned files to create

- `src/schemas/doctrineSource.ts`
- `src/domain/doctrine/sources.ts`
- `src/schemas/history/authoring-record-manifest/0.45.0.ts`
- `src/schemas/history/revision-record-manifest/0.45.0.ts`
- `packages/schemas/snapshots/authoring-record-manifest/next.schema.json`
- `packages/schemas/snapshots/revision-record-manifest/next.schema.json`
- `tests/unit/schemas/authoringRevisionDoctrine.test.ts`

### Planned files to edit

- `src/schemas/authoringRecord.ts`
- `src/schemas/revisionRecord.ts`
- `src/schemas/persisted.ts`
- `src/schemas/release.ts`
- `src/app/writeAuthoringRecord.ts`
- `src/app/writeRevisionRecord.ts`
- `src/app/authorArtifact.ts`
- `src/app/reviseArtifact.ts`
- `packages/schemas/history.lock.json`
- `packages/schemas/src/formats/recordManifests.ts`
- `packages/schemas/src/index.ts`
- `tests/behaviourCorpus/subjects.ts`
- `tests/behaviourCorpus/cases/formats/authoring-record-manifest.json`
- `tests/behaviourCorpus/cases/encode/authoring-record-manifest.json`
- `tests/behaviourCorpus/cases/formats/revision-record-manifest.json`
- `tests/behaviourCorpus/cases/encode/revision-record-manifest.json`
- `tests/helpers/property/formatRegistry.ts`
- `tests/type/schemasPackage.ts`

### Optional files that may be edited

- `src/domain/doctrine/instructions.ts`
- `src/cli/definitions/recordsExplain.ts`
- `packages/schemas/src/generated/index.ts`
- `packages/schemas/shipped-json.json`
- `tests/behaviourCorpus/baseline/snapshot-digests.json`
- `tests/behaviourCorpus/baseline/package-exports.json`
- `tests/unit/schemasPackage/documents.ts`
- `tests/unit/schemasPackage/exports.test.ts`
- `tests/unit/schemasPackage/currentShapes.test.ts`
- `tests/integration/authorArtifact.test.ts`
- `tests/integration/reviseArtifact.test.ts`
- `tests/integration/authorArtifactRetry.test.ts`
- `tests/helpers/reviseHarness.ts`
- `tests/helpers/routingRecord.ts`

### Boundary contracts

Producer: the authoring and revise use cases, which know the instructions they sent, through `doctrineSourcesOf`. Consumer: the records branch (`authoring/<id>` and `revision/<id>` manifests), `phax records explain`, and @lbdremy/phax-schemas readers. The stable shape is an ordered `doctrine` array of `default`/`project`/`file` sources, each with the sha256 of the exact text sent. An older manifest reads as `doctrine: null`.

### Test strategy

- a current authoring or revision manifest decodes with its doctrine and is refused without it or with a malformed sha256 — small · example · behaviour-corpus expectations · in-phase
- a 0.45.0-stamped manifest still reads, with doctrine null, through phax and the schemas package — small · example · frozen decoder result and the lifted value · in-phase
- a current manifest round-trips through encode and decode unchanged — small · property · round-trip equality on the format registry's generator · in-phase
- a committed headless spec authoring writes a record whose doctrine is one default source naming phax-spec-doctrine with the sha256 of that skill file — medium · example · sha256 recomputed from the bundled file · in-phase

### Implementation order

1. src/schemas/doctrineSource.ts and src/domain/doctrine/sources.ts
2. the two frozen 0.45.0 modules
3. the current schemas, then persisted.ts readers
4. the writers and use cases
5. the package, corpus, registries and type tests
6. pnpm exec tsx scripts/schemas-check.ts --write, then the fixtures

### Excluded scope

- The decision and review records (phase-05).
- Project and file sources from real resolution (phase-07): this phase records only the default.
- Any change to code-review.json or code-review-session.json.

### Verification

A headless spec authoring and a revision in a temporary repository each commit a record whose `doctrine` names `phax-spec-doctrine` with the sha256 of its bundled SKILL.md. A 0.45.0 authoring record on the records branch still reads through `phax records explain`. Both 0.45.0 snapshots are byte-identical, and both next snapshots require `doctrine`.

### Expected handoff content

The exports of src/schemas/doctrineSource.ts and src/domain/doctrine/sources.ts, and where the order of sources is decided. The in-memory `doctrine` type and the lift functions' names. The corpus cases added. Every fixture fixed for the new field, named as a deviation. Any deviation from the planned file lists, with the reason.

### Commit subject

`feat(records): authoring and revision records name their doctrine`

### Commit body

Authoring and revision record manifests gain a required doctrine array: each doctrine source the session followed (default, project or file) with the sha256 of the text sent. Today's sessions record their default doctrine skill. The 0.45.0 shapes are frozen and still read, with doctrine not recorded, and the schemas package lists them as released shapes.

---

## phase-05 — Decision and code-review records name their doctrine {#phase-05-decision-review-records}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** high
**Assignment reason:** Freezing two published formats, splitting the review record into per-review members and lifting the decision sources faithfully touch many readers and fixtures. It takes claude-sonnet-5-5 at high rather than the default medium; the newer default model is unknown to the installed phax 0.51.0.

The decision record's doctrine sources move to the `default`/`project`/`file` shape with `sha256`, and a code-review entry on the records branch carries a required `doctrine` naming the default review skill or the project doctrine at the run base. Both formats freeze their current shape and stay readable.

### Detailed instructions

- Schema. In src/schemas/doctrineSource.ts, add `CodeReviewDoctrineSourceSchema`: `{ kind: "default", name, sha256 }` | `{ kind: "project", path, base, sha256 }`, where `base` is a 40- or 64-hex commit sha with its own refusal label and a description saying it is the run base the doctrine was read from.
- Freeze first. Create `src/schemas/history/decision-record-manifest/0.34.0.ts` and `src/schemas/history/review-record-manifest/0.45.0.ts` as standalone copies of today's file schemas, in the style of the 0.30.0 and 0.29.0 modules, with the same header comment as the other frozen modules.
- Decision record. In src/schemas/decisionRecord.ts, `doctrine` becomes `Schema.Array(SessionDoctrineSourceSchema)` and the local `DoctrineSourceSchema` and `FingerprintSchema` go. Readers in src/schemas/persisted.ts lift every frozen shape faithfully: a `skill` source from `bundled` becomes `{ kind: "default", name: <skill name>, sha256: <fingerprint> }`; from `project`, it becomes `{ kind: "project", path: ".claude/skills/<name>/SKILL.md", sha256 }`; a `file` source keeps its path with `sha256`. Write the lift once, in decisionRecord.ts beside `liftFrozenDecisionManifest`, and use it for 0.25.0, 0.28.0, 0.30.0 and 0.34.0.
- Decide's sources. In src/domain/decide/doctrine.ts, `DoctrineSource` moves to the new shape with the same mapping: the bundled skill is `default` named by its skill, a project copy is `project` with its `.claude/skills/<name>/SKILL.md` path, and the file is `file`. Decide still reads what it read before; phase-11 replaces the resolution. src/app/writeDecisionRecord.ts writes the new shape.
- Review record. In src/schemas/reviewRecord.ts, `ReviewRecordManifestFileSchema` becomes a union by `review`. The `code-review` member carries `doctrine: Schema.Array(CodeReviewDoctrineSourceSchema)` after `routing`. The `compliance-review` member keeps today's fields, because the compliance review follows no doctrine. In memory, `doctrine` is `readonly CodeReviewDoctrineSource[] | null` on the code-review member, null meaning not recorded (a frozen shape). The 0.29.0 and 0.45.0 readers lift a code-review entry with `doctrine: null`.
- Review writer. src/app/reviewCode.ts passes the sources of what the headless review followed to the record writer: with today's `CodeReviewSkillFact`, a bundled skill is `{ kind: "default", name: "phax-review", sha256 }` and a project copy at the base is `{ kind: "project", path: ".claude/skills/phax-review/SKILL.md", base: <full base sha>, sha256 }`, where the sha256 is of the text sent. src/app/writeReviewRecord.ts and src/app/reviewEntry.ts write each member with its own fields.
- `phax records explain`. src/cli/definitions/recordsExplain.ts renders the new decision sources (`doctrine default <name>   <sha256>`, `doctrine project <path>   <sha256>`, `doctrine file <path>   <sha256>`) and its `--json` output follows the new shape. Search the whole test tree for the old `doctrine skill` and `fingerprint` texts and update each in this phase.
- Package, corpus and registries, as phase-04 did: release entries 0.34.0 (decision) and 0.45.0 (review) in packages/schemas/src/formats/recordManifests.ts with `toLatest…` mapping and exports, frozen subjects, registry lines, type tests, and behaviour-corpus cases for both formats. Cover an accepted current decision record with each source kind, a refused one with a `skill` source, a 0.34.0 decision document read and lifted, an accepted current code-review entry with each source kind, a refused code-review entry without `doctrine`, a refused compliance-review entry with `doctrine`, and a 0.45.0 code-review document read with `doctrine: null`. Never change a captured expectation.
- Run `pnpm exec tsx scripts/schemas-check.ts --write` (next snapshots for decision-record-manifest and review-record-manifest, history.lock.json, release.ts). Keep the 0.34.0 and 0.45.0 snapshots byte-identical.
- Fix every fixture the new shapes break, without weakening any assertion, and name each in the handoff. Never edit tests/unit/architecturalGuards.test.ts.

### Planned files to create

- `src/schemas/history/decision-record-manifest/0.34.0.ts`
- `src/schemas/history/review-record-manifest/0.45.0.ts`
- `packages/schemas/snapshots/decision-record-manifest/next.schema.json`
- `packages/schemas/snapshots/review-record-manifest/next.schema.json`
- `tests/unit/schemas/decisionReviewDoctrine.test.ts`

### Planned files to edit

- `src/schemas/doctrineSource.ts`
- `src/schemas/decisionRecord.ts`
- `src/schemas/reviewRecord.ts`
- `src/schemas/persisted.ts`
- `src/schemas/release.ts`
- `src/domain/decide/doctrine.ts`
- `src/app/writeDecisionRecord.ts`
- `src/app/writeReviewRecord.ts`
- `src/app/reviewEntry.ts`
- `src/app/reviewCode.ts`
- `src/cli/definitions/recordsExplain.ts`
- `packages/schemas/history.lock.json`
- `packages/schemas/src/formats/recordManifests.ts`
- `packages/schemas/src/index.ts`
- `tests/behaviourCorpus/subjects.ts`
- `tests/behaviourCorpus/cases/formats/decision-record-manifest.json`
- `tests/behaviourCorpus/cases/encode/decision-record-manifest.json`
- `tests/behaviourCorpus/cases/formats/review-record-manifest.json`
- `tests/behaviourCorpus/cases/encode/review-record-manifest.json`
- `tests/helpers/property/formatRegistry.ts`
- `tests/type/schemasPackage.ts`

### Optional files that may be edited

- `src/domain/doctrine/sources.ts`
- `src/schemas/authoringRecord.ts`
- `packages/schemas/src/generated/index.ts`
- `packages/schemas/shipped-json.json`
- `tests/behaviourCorpus/baseline/snapshot-digests.json`
- `tests/behaviourCorpus/baseline/package-exports.json`
- `tests/unit/schemasPackage/documents.ts`
- `tests/unit/schemasPackage/exports.test.ts`
- `tests/unit/schemasPackage/currentShapes.test.ts`
- `tests/unit/decide/doctrine.test.ts`
- `tests/integration/decideArtifact.test.ts`
- `tests/integration/decideVerdicts.test.ts`
- `tests/integration/reviewCodeHeadless.test.ts`
- `tests/integration/reviewCommandsJson.test.ts`
- `tests/helpers/decideVerdictsHarness.ts`
- `tests/helpers/recordedRunFixture.ts`

### Boundary contracts

Producers: the decide use cases through src/app/writeDecisionRecord.ts, and the headless review through src/app/reviewCode.ts and src/app/writeReviewRecord.ts. Consumers: the records branch, `phax records explain` (text and `--json`), and @lbdremy/phax-schemas. The stable shapes: a decision record's `doctrine` of `default`/`project`/`file` sources with `sha256`; a code-review entry's `doctrine` of `default` or `project` with its run `base`; a compliance-review entry with no doctrine.

### Test strategy

- a frozen decision record's skill sources lift to default and project sources with the same hash — small · table · one expected lifted source per frozen shape and source kind · in-phase
- a code-review entry needs doctrine and a compliance-review entry refuses it — small · example · behaviour-corpus expectations · in-phase
- current decision and review manifests round-trip through encode and decode unchanged — small · property · round-trip equality on the format registry's generator · in-phase
- a headless code review records its doctrine source with the full run base when it follows a project copy — medium · example · record.json on the records branch of a temporary repository · in-phase
- records explain prints and serialises the new decision sources — small · example · expected text and JSON for a fixture record · in-phase

### Implementation order

1. the code-review source schema
2. the two frozen modules
3. the decision record shape, its lift and decide's source type
4. the review record union, its readers and writers
5. records explain
6. the package, corpus, registries and type tests, then schemas-check --write and the fixtures

### Excluded scope

- Changing which file decide or the review reads (phases 09, 11).
- Any change to code-review.json, code-review-session.json or the compliance review.

### Verification

A headless review in a temporary repository writes a code-review entry whose `doctrine` names its source with the run's full base sha when the base holds a project copy. A 0.34.0 decision record reads with `default` and `project` sources. `phax records explain` on a decide commit prints the new source lines. Both frozen snapshots are byte-identical.

### Expected handoff content

The exports added to src/schemas/doctrineSource.ts, the decision lift's name, and the review record's member types. The new `records explain` lines. Every fixture fixed, named as a deviation. Any deviation from the planned file lists, with the reason.

### Commit subject

`feat(records): decision and code-review records name their doctrine`

### Commit body

Decision records move their doctrine sources from skill and fingerprint to default, project and file with sha256, and lift every frozen shape faithfully. A code-review entry on the records branch now carries a required doctrine naming the default review skill or the project doctrine with the run base it was read from; a compliance-review entry carries none. The 0.34.0 and 0.45.0 shapes are frozen and still read.

---

## phase-06 — Acceptance tests for spec and plan doctrine {#phase-06-authoring-acceptance}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** high
**Assignment reason:** Frozen acceptance tests cannot be repaired by the passing phase, and each must fail for its own reason against a stub through the real CLI and the fake provider. It takes claude-sonnet-5-5 at high rather than the default medium; the newer default model is unknown to the installed phax 0.51.0.
**Acceptance phase:** passed by phase-07
**Acceptance test files:** `tests/integration/doctrineAuthoring.acceptance.test.ts`

Frozen acceptance tests state what `phax artifact new --headless` and `phax artifact revise` do with a project doctrine and a `--doctrine` file: the project doctrine replaces the default whole, an empty or missing doctrine is refused before any agent starts, the session file follows the doctrine in force, and both records name their sources. `--doctrine` exists on both commands as a stub that changes nothing yet.

### Detailed instructions

- Create `tests/integration/doctrineAuthoring.acceptance.test.ts`. Every test runs the real CLI (`src/cli/main.ts` through tsx, as tests/integration/artifactNewHeadlessCommand.test.ts and tests/integration/artifactReviseCommand.test.ts do) in a temporary git repository with its own phax.json, through tests/helpers/boundedSpawn.ts. Use the fake `claude` of tests/helpers/fakeProviderCli.ts on PATH, with `PHAX_FAKE_CLI_LOG` and `PHAX_FAKE_CLI_TRACE`. HOME, PHAX_HOME, GIT_CONFIG_GLOBAL and GIT_CONFIG_NOSYSTEM point into the test's temporary directory. Reuse the existing helpers for a valid spec or plan document answer. Every test carries vitest's `.fails` marker. Under `noUncheckedIndexedAccess`, use `if (x === undefined) throw`, never `!`.
- `ac-replace-whole`: the temporary repository holds `.phax/doctrine/spec.md` whose text shares no line with `.claude/skills/phax-spec-doctrine/SKILL.md` of the bundle. Run `phax artifact new spec my-feature --headless --brief brief.md`. The prompt the fake provider received (from the trace) contains the project text, and contains no line that is in the bundled default spec doctrine and not in the bundled `phax-spec` contract.
- `ac-empty-refused`: `.phax/doctrine/plan.md` holds only whitespace. `phax artifact new plan my-feature --headless --brief brief.md` (with a spec to point `--spec` at if the command needs it, or without one) exits non-zero, its output names `.phax/doctrine/plan.md` and says it is empty, the fake CLI log has no invocation, `git status --porcelain` is empty, and HEAD has not moved.
- `ac-unreadable-flag`: on a Draft plan committed in the repository, `phax artifact revise <plan> --amendment notes.md --doctrine missing.md` exits non-zero, names `missing.md`, and the fake CLI log has no invocation.
- `ac-flag-appended`: with `.phax/doctrine/plan.md` and `notes/this-feature.md`, `phax artifact new plan my-feature --headless --brief brief.md --doctrine notes/this-feature.md` sends a prompt that contains the project doctrine's text, then later a heading naming `notes/this-feature.md`, then later that file's text (assert the index order).
- `ac-record-authoring`: with `.phax/doctrine/spec.md` and `notes/x.md`, a headless spec authoring with `--doctrine notes/x.md` commits, then a revision of that spec with `--doctrine notes/x.md` commits. Both records on the records branch carry `doctrine` with a `project` source for `.phax/doctrine/spec.md` and a `file` source for `notes/x.md`, each with the sha256 of the file's bytes, computed in the test. Assert the source kinds before the hashes.
- Stub. In src/cli/definitions/artifactNew.ts and src/cli/definitions/artifactRevise.ts, add an optional `doctrine` flag described as `Append this doctrine file after the doctrine in force`, following the write-docs skill's help rules. Decode it, carry it in each command's retry command line where the command builds one, and pass it to the use case input as `doctrinePath: string | null`. src/app/authorArtifact.ts and src/app/reviseArtifact.ts accept the field and leave it unread in this phase, so the commands behave as today. Run `pnpm gen:usage-spec` and `pnpm docs:cli`.
- Before the commit, remove the `.fails` markers locally and run the file with `pnpm test:integration tests/integration/doctrineAuthoring.acceptance.test.ts`. Confirm that each test fails on its own assertion for the reason its criterion names: the project text is missing from the prompt, the command does not refuse, the session file is missing, the record names only a default source. None may fail on a missing module, an unknown flag, a crash of the harness or a file the test itself could not read. Fix any test that fails for the wrong reason, then restore the markers and confirm the file passes. Record each observed failure message in the handoff.
- Write no other test into this file, and no production behaviour beyond the stub.

### Planned files to create

- `tests/integration/doctrineAuthoring.acceptance.test.ts`

### Planned files to edit

- `src/cli/definitions/artifactNew.ts`
- `src/cli/definitions/artifactRevise.ts`
- `src/app/authorArtifact.ts`
- `src/app/reviseArtifact.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`

### Optional files that may be edited

- `README.md`
- `tests/fixtures/helpTopics/artifact-plans-review.json`
- `tests/helpers/fakeProviderCli.ts`

### Boundary contracts

Consumer: these acceptance tests, judging the commands' surface (exit code, output, the prompt the provider received, the working tree, HEAD and the records branch). Producer: `phax artifact new --headless` and `phax artifact revise`, whose `--doctrine` flag exists from this phase and whose behaviour phase-07 implements.

### Test strategy

- a project spec doctrine replaces the default whole in the headless spec prompt — medium · example · prompt captured by the fake provider against the bundled doctrine and contract lines · acceptance · ac-replace-whole
- a whitespace-only plan doctrine stops artifact new before any agent, naming the file and saying it is empty, with nothing written or committed — medium · example · exit code, output, fake CLI log, git status and HEAD · acceptance · ac-empty-refused
- a missing --doctrine file stops artifact revise before any agent and names it — medium · example · exit code, output and fake CLI log · acceptance · ac-unreadable-flag
- the session doctrine file follows the project doctrine under a heading naming it — medium · example · index order in the captured prompt · acceptance · ac-flag-appended
- authoring and revision records name the project doctrine and the session file with the sha256 of each — medium · example · record.json on the records branch against hashes computed from the files · acceptance · ac-record-authoring

### Implementation order

1. the `--doctrine` stub flags and their pass-through
2. pnpm gen:usage-spec and pnpm docs:cli
3. the five acceptance tests with their markers
4. the local marker-removal check, then the markers restored

### Excluded scope

- Reading `.phax/doctrine/` or the `--doctrine` file (phase-07).
- Review and decide doctrine (phases 08 to 11).

### Verification

With the markers in place the file passes. With them removed locally, each of the five tests fails on its own assertion, as recorded in the handoff. `phax artifact new --help` and `phax artifact revise --help` list `--doctrine`, and the commands otherwise behave as before.

### Expected handoff content

Each test's name, its criterion and the failure observed with the markers removed, verbatim. The harness helpers used. The stub's exact input field names on both use cases. Any deviation from the planned file lists, with the reason.

### Commit subject

`test(doctrine): acceptance tests for spec and plan doctrine`

### Commit body

Frozen acceptance tests for headless authoring and revision under a project doctrine and a --doctrine file: the project doctrine replaces the default whole, an empty plan doctrine and a missing --doctrine file are refused before any agent starts, the session file follows the doctrine in force, and both records name their sources with sha256. --doctrine exists on artifact new and revise as a stub that phase-07 implements.

---

## phase-07 — Project doctrine for spec and plan sessions {#phase-07-authoring-doctrine}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The resolver is a new use case that decides what text reaches every session and must never read a file outside the repository through a link. It takes claude-opus-5-5 at high; the newer default claude-sonnet-5-6 is unknown to the installed phax 0.51.0.

`phax artifact new --headless` and `phax artifact revise` follow `.phax/doctrine/spec.md` or `.phax/doctrine/plan.md` when the working tree holds it, append a `--doctrine` file under its own heading, refuse an empty, non-regular or unreadable doctrine before any agent starts, and record every source they followed. `phax plans lint` stays blind to the doctrine.

### Detailed instructions

- Remove the `.fails` markers from tests/integration/doctrineAuthoring.acceptance.test.ts. That is this phase's only change to that file.
- Error. In src/domain/errors.ts, add `DoctrineRefusedError` with `path` (repository-relative), `reason` (`"empty" | "not-regular" | "unreadable" | "outside-repository"`) and `message`. The message follows the write-docs error rules and names the file, for example: the doctrine `.phax/doctrine/plan.md` is empty; the doctrine `.phax/doctrine/plan.md` is not a regular file; the doctrine file `missing.md` cannot be read: <cause>; the doctrine file `../notes.md` is outside the repository.
- Instructions. Extend `sessionInstructions` (src/domain/doctrine/instructions.ts) so the doctrine in force is `{ kind: "default", name, text }` or `{ kind: "project", path, text }`, followed by an optional `{ path, text }` session file rendered as `## Session doctrine (<path>)` and its text verbatim. The `# Doctrine` heading names its source (`default (\`<name>\`)` or `project (\`<path>\`)`). `doctrineSourcesOf` (src/domain/doctrine/sources.ts) answers the matching `default`/`project` and `file` sources.
- Use case. Create `src/app/resolveSessionDoctrine.ts`, exporting `resolveSessionDoctrine({ kind, defaultDoctrine, sessionFile })` for the working tree: Effect over `FileSystem`, rooted at the repository. It lstats `.phax`, `.phax/doctrine` and `projectDoctrinePath(kind)` with `fs.entryKind`. When the place is absent, the default stands. A symbolic link at any of the three, or a place that is a directory or `other`, is refused `not-regular`. A `file` is read with `readText` (failure: `unreadable`) and refused `empty` when its text is only whitespace. The session file path arrives repository-relative from the CLI. A path that leaves the repository (absolute, or `..` first) is refused `outside-repository`. Each component of its path is lstat'ed, and a symbolic link or a non-file is refused `not-regular`. It is read and checked as the project doctrine is. The use case answers the doctrine in force and the session file, ready for `sessionInstructions`. phase-09 adds the run-base reading and phase-11 the decide rules: keep the input open to a second `at` variant without adding it now.
- Wire. src/app/authorArtifact.ts and src/app/reviseArtifact.ts call `resolveSessionDoctrine` before any agent session starts and before anything is written or committed, and build their instructions and record sources from its answer. A refusal ends the command with nothing written. src/cli/definitions/artifactNew.ts and src/cli/definitions/artifactRevise.ts pass the `--doctrine` path repository-relative (resolved against the invocation directory) and map `DoctrineRefusedError` to the exit code each command already uses for a refused input (`artifact new --headless`: its authoring refusal, 12). Help strings that now describe the behaviour follow the write-docs skill. Run `pnpm gen:usage-spec` and `pnpm docs:cli` if a help string changes.
- In-phase tests. Create tests/integration/resolveSessionDoctrine.test.ts against the real file system in a temporary repository: absent place, regular file, whitespace-only, directory, symbolic link at the place, symbolic link at `.phax/doctrine`, a session file outside the repository, a session file through a symbolic link, an unreadable file. Create tests/integration/lintIgnoresDoctrine.test.ts: `phax plans lint` on the same plan in a temporary repository, without and then with a `.phax/doctrine/plan.md` that forbids something the plan does, prints the same findings and exits with the same code. Extend tests/unit/doctrine/contract.test.ts or add cases for the extended `sessionInstructions` and `doctrineSourcesOf`.
- Run the acceptance file and make every test pass. Search the whole test tree for any message text this phase changes, and update it here.

### Planned files to create

- `src/app/resolveSessionDoctrine.ts`
- `tests/integration/resolveSessionDoctrine.test.ts`
- `tests/integration/lintIgnoresDoctrine.test.ts`

### Planned files to edit

- `tests/integration/doctrineAuthoring.acceptance.test.ts`
- `src/domain/errors.ts`
- `src/domain/doctrine/instructions.ts`
- `src/domain/doctrine/sources.ts`
- `src/app/authorArtifact.ts`
- `src/app/reviseArtifact.ts`
- `src/cli/definitions/artifactNew.ts`
- `src/cli/definitions/artifactRevise.ts`
- `tests/unit/doctrine/contract.test.ts`

### Optional files that may be edited

- `src/domain/doctrine/kinds.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`
- `tests/integration/authorArtifact.test.ts`
- `tests/integration/reviseArtifact.test.ts`
- `tests/integration/artifactNewHeadlessCommand.test.ts`
- `tests/integration/artifactReviseCommand.test.ts`
- `tests/helpers/reviseHarness.ts`

### Boundary contracts

Producer: `resolveSessionDoctrine` (src/app/resolveSessionDoctrine.ts), over the FileSystem port, answers the doctrine in force and the optional session file, or `DoctrineRefusedError`. Consumers: the authoring and revise use cases, which turn the answer into instructions and record sources through src/domain/doctrine/. Later consumers: the review (phase-09, from a tree in git) and decide (phase-11). The stable need: one answer, decided before any agent starts, that names each source and carries its exact text.

### Test strategy

- each entry kind at the doctrine place or on the session file's path resolves to the default, a doctrine or the named refusal — medium · table · expected outcome per entry kind on the real file system · in-phase
- no file outside the repository is read as a doctrine, through a symbolic link or a path leaving the repository — medium · boundary · refusal not-regular or outside-repository · in-phase
- plans lint prints the same findings and exit code with and without a project plan doctrine — medium · metamorphic · equality of the two runs' output and exit code · in-phase · ac-lint-blind
- the instructions place the contract, the contract-wins line, the doctrine in force and the session file in that order, and the sources follow the same order — small · example · expected text and source list · in-phase

### Implementation order

1. DoctrineRefusedError
2. sessionInstructions and doctrineSourcesOf for project and file
3. resolveSessionDoctrine and its tests
4. the use cases, then the CLI
5. the markers removed and the acceptance file green, then the lint test

### Excluded scope

- The review's doctrine (phase-09) and decide's (phase-11).
- `phax skills install` (phase-13).
- Any change to `phax plans lint` or the gate.

### Verification

The five tests of tests/integration/doctrineAuthoring.acceptance.test.ts pass without markers. A headless plan authoring in a temporary repository with `.phax/doctrine/plan.md` sends `# Contract`, the contract-wins line, `# Doctrine — project (`.phax/doctrine/plan.md`)` and the file's text, and records a `project` source with its sha256.

### Expected handoff content

The signature of `resolveSessionDoctrine` and of the extended `sessionInstructions`, and how phase-09 should add the run-base variant. `DoctrineRefusedError`'s fields and each command's exit code for it. Any message text changed and where its tests were updated. Any deviation from the planned file lists, with the reason.

### Commit subject

`feat(doctrine): follow a project doctrine when writing specs and plans`

### Commit body

phax artifact new --headless and phax artifact revise follow .phax/doctrine/spec.md or .phax/doctrine/plan.md when the working tree holds one, and append a --doctrine file under its own heading. An empty, non-regular, linked or unreadable doctrine, or a --doctrine file outside the repository, is refused before any agent starts. Both records name every source they followed. phax plans lint stays blind to the doctrine.

---

## phase-08 — Acceptance tests for the review doctrine at the run base {#phase-08-review-acceptance}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** high
**Assignment reason:** The tests must build a real run with a base and a final branch and fail for their own reason against today's review. They are frozen once committed. It takes claude-sonnet-5-5 at high rather than the default medium; the newer default model is unknown to the installed phax 0.51.0.
**Acceptance phase:** passed by phase-09
**Acceptance test files:** `tests/integration/reviewDoctrineBase.acceptance.test.ts`

Frozen acceptance tests state that a code review follows the project review doctrine as the run base holds it, never as a phase rewrote it, says so, warns when the run changed it, and records the base and the sha256 of the text it followed. A doctrine the run added is not followed.

### Detailed instructions

- Create `tests/integration/reviewDoctrineBase.acceptance.test.ts`. Build the run as tests/integration/reviewCodeHeadless.test.ts and tests/integration/reviewSkillBase.test.ts do: a temporary repository and a recorded run whose first phase's base and final phase branch are real commits, with the review run headless through the real CLI (`phax review-code <short-name>` with the flags those tests use for a headless review) and the fake `claude` of tests/helpers/fakeProviderCli.ts answering a valid code review. Start processes only through tests/helpers/boundedSpawn.ts. HOME, PHAX_HOME, GIT_CONFIG_GLOBAL and GIT_CONFIG_NOSYSTEM point into the temporary directory. Every test carries vitest's `.fails` marker.
- `ac-review-base`: the base commit holds `.phax/doctrine/review.md` with text A, and the final phase's branch rewrites it to text B (the worktree holds B too). The prompt the fake provider received contains A and not B. The command's output contains `review doctrine: project, as of base <short base> (.phax/doctrine/review.md)` and `! this run changed .phax/doctrine/review.md; the review follows the base copy`. The code-review entry's record.json on the records branch carries `doctrine: [{ kind: "project", path: ".phax/doctrine/review.md", base: <full base sha>, sha256: <sha256 of A> }]`. Assert the prompt and the output before the record.
- `ac-review-added`: the base holds no `.phax/doctrine/review.md`, and the final phase's branch adds one with text C. The prompt does not contain C. The output says the review follows the default review doctrine and warns that this run changed `.phax/doctrine/review.md`. The record's source is `default`.
- No stub is needed: `phax review-code` exists and today reads another path, so each test fails on its assertion.
- Before the commit, remove the markers locally and run `pnpm test:integration tests/integration/reviewDoctrineBase.acceptance.test.ts`. Confirm that each test fails on its own assertion for the reason its criterion names (text A missing from the prompt, the doctrine line or the warning missing, the record's source not `project`), never on the harness or a missing module. Fix any test that fails for the wrong reason, restore the markers, confirm the file passes, and record each observed failure in the handoff.

### Planned files to create

- `tests/integration/reviewDoctrineBase.acceptance.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- `tests/helpers/recordedRunFixture.ts`
- `tests/helpers/fakeProviderCli.ts`

### Boundary contracts

Consumer: these acceptance tests, judging `phax review-code`'s surface: the prompt the provider received, its printed lines, and the code-review entry on the records branch. Producer: the review command, whose doctrine resolution phase-09 replaces.

### Test strategy

- the review follows the base's project doctrine, not a phase's rewrite, says so, warns, and records the base and the sha256 of the base text — medium · example · captured prompt, printed lines and record.json against hashes computed in the test · acceptance · ac-review-base
- a project review doctrine the run added is not followed, and the review warns that the run changed it — medium · example · captured prompt, printed lines and record.json · acceptance · ac-review-added

### Implementation order

1. the run fixture with base and final branch commits
2. the two acceptance tests with their markers
3. the local marker-removal check, then the markers restored

### Excluded scope

- Any production change.
- The interactive review's prompt (phase-09 covers it in-phase).

### Verification

With the markers in place the file passes. With them removed locally, both tests fail on their own assertions, as recorded in the handoff.

### Expected handoff content

Each test's name, its criterion and the failure observed with the markers removed, verbatim. The fixture helpers used and how the base and final branch are built. Any deviation from the planned file lists, with the reason.

### Commit subject

`test(review): acceptance tests for the review doctrine at the run base`

### Commit body

Frozen acceptance tests: a code review follows .phax/doctrine/review.md as the run base holds it, never a phase's rewrite, prints which doctrine it follows, warns when the run changed it, and records the base and the sha256 of the text it followed. A review doctrine the run added is not followed. phase-09 passes them.

---

## phase-09 — Review contract, default review doctrine and the run-base doctrine {#phase-09-review-doctrine}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** This phase moves a security protection (a phase agent must never change the doctrine that reviews it) to a new place and splits a skill whose sections the prompts name today. It takes claude-opus-5-5 at high; the newer default claude-sonnet-5-6 is unknown to the installed phax 0.51.0.

Every code review, interactive or headless, receives the review contract, the contract-wins sentence, then the project review doctrine as the run base holds it, or the new `phax-review-doctrine` skill. A phase agent cannot change the doctrine that reviews its work, the review says which doctrine it follows and warns when the run changed it, and no phax-built text names a section of the default review doctrine.

### Detailed instructions

- Remove the `.fails` markers from tests/integration/reviewDoctrineBase.acceptance.test.ts. That is this phase's only change to that file.
- Split `.claude/skills/phax-review/SKILL.md` on the pattern phases 01 and 03 set (read their triage sections and tests/unit/doctrine/skillSplit.test.ts first). The contract keeps the values a finding may take (`severity`, `lens`, `escape`) and what each means, the finding's fields, the pointer paragraph naming `.phax/doctrine/review.md` and `phax-review-doctrine`, and nothing that names a step of the doctrine. The layout blocks hold any Markdown-only teaching. `.claude/skills/phax-review-doctrine/SKILL.md` (frontmatter `name: phax-review-doctrine`) holds the order of the review, what to look for, how to read the tests, how to use the change before reading it, and how to talk to the developer. Add a `## phax-review` triage section. package.json `files`: add `.claude/skills/phax-review-doctrine`.
- Run-base resolution. Extend `resolveSessionDoctrine` (src/app/resolveSessionDoctrine.ts) with a run-base variant for the `review` kind: `{ cwd, base: string | null, tip: string }`, over the Git port. With no base, the default stands and the fact says the base is unknown. Otherwise, it reads `.phax/doctrine/review.md` from `git.readTree(cwd, base)`. Absent: the default. A regular blob (100644, 100755): read with `git.readBlob`, refused `empty` when only whitespace. A symbolic link (120000), a submodule or a tree: refused `not-regular`. A base tree that cannot be read, or a blob that cannot be read, keeps today's protection: the default stands and the fact says the base could not be read. It reads the final phase branch's entry and reports `changedByRun` when the mode or oid differs (added, changed or removed). It never reads the worktree. The fact is `{ source: "project" | "default", baseShort, changedByRun, baseReadable }`.
- Delete `resolveReviewSkill`, `REVIEW_SKILL_PATH` and `CodeReviewSkillFact` from src/app/reviewCode.ts, and use the resolver's answer and fact (named `CodeReviewDoctrineFact`). Both the interactive (`prepareCodeReviewSession`) and the headless (`reviewCodeHeadless`) paths build their instructions from the review contract and the resolved doctrine. The headless review's record sources (phase-05's writer) come from the resolver: `default` named `phax-review-doctrine`, or `project` with the full base sha. A refusal ends the review with the review's existing refused outcome and the resolver's message.
- Prompt. In src/domain/review/codeReviewPrompt.ts, the interactive prompt takes the whole review contract (with layout) and the headless one takes `headlessContract`, each followed by the contract-wins line and the doctrine, through `sessionInstructions`. Rewrite every sentence that names a section or step of the default doctrine ("use it before you read it", "In the session", "work outside-in", the `phax records explain --gates` step) so it names none. For example: you cannot run the change in this pass, so where the doctrine asks you to use or run it, read its surface instead (help text, README and docs, the spec's examples, the tests); nobody answers you in this pass, so ask no question. Search src/ for any other phax-built text that names a review doctrine section, and rewrite it.
- Bundled reads. Replace src/cli/commands/bundledReviewSkill.ts with `readBundledInstructions("review")` (delete the file). Rename `bundledReviewSkill` through src/cli/definitions/review.ts, src/cli/definitions/run.ts, src/cli/definitions/resume.ts, src/cli/definitions/do.ts, src/app/doRun.ts and src/app/executePlan.ts to the instructions pair (contract and default doctrine).
- CLI lines. In src/cli/definitions/review.ts: `review doctrine: project, as of base <short> (.phax/doctrine/review.md)`, `review doctrine: default`, `review doctrine: default (the run base is unknown)`, the warning `! this run changed .phax/doctrine/review.md; the review follows the base copy`, the unreadable-base warning with the new path, and the resumed session's `review doctrine: the one this session started with`. Update the `review-code` help, which today names `.claude/skills/phax-review/SKILL.md`, to the new behaviour (write-docs), then run `pnpm gen:usage-spec` and `pnpm docs:cli`. Search the whole test tree for `review skill` and `.claude/skills/phax-review/SKILL.md` and update every match in this phase, including tests/integration/reviewSkillBase.test.ts, which is rewritten around `.phax/doctrine/review.md` (keep its symbolic-link, removed, mode-change and unreadable-base cases).
- Tests. Extend tests/unit/doctrine/skillSplit.test.ts with a `review` block (lens, escape and severity ids and meanings in the contract, the pointer, no shared lines, no doctrine heading named). Move tests/unit/review/codeReviewSkillIds.test.ts and the review parts of tests/unit/skills.test.ts, tests/unit/planningSkillAcceptance.test.ts and tests/unit/acceptanceWords.test.ts to the file that now holds their text. In tests/unit/review/codeReviewPrompt.test.ts, assert that no part of either prompt outside the doctrine names a heading of `phax-review-doctrine`, for a project doctrine that has none of them. Assert also that the headless prompt holds no layout block.

### Planned files to create

- `.claude/skills/phax-review-doctrine/SKILL.md`

### Planned files to edit

- `tests/integration/reviewDoctrineBase.acceptance.test.ts`
- `.claude/skills/phax-review/SKILL.md`
- `docs/briefs/customizable-authoring-skills-triage.md`
- `package.json`
- `src/app/resolveSessionDoctrine.ts`
- `src/app/reviewCode.ts`
- `src/domain/review/codeReviewPrompt.ts`
- `src/cli/commands/bundledReviewSkill.ts`
- `src/cli/commands/bundledInstructions.ts`
- `src/cli/definitions/review.ts`
- `src/cli/definitions/run.ts`
- `src/cli/definitions/resume.ts`
- `src/cli/definitions/do.ts`
- `src/app/doRun.ts`
- `src/app/executePlan.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`
- `tests/unit/doctrine/skillSplit.test.ts`
- `tests/unit/review/codeReviewPrompt.test.ts`
- `tests/unit/review/codeReviewSkillIds.test.ts`
- `tests/integration/reviewSkillBase.test.ts`

### Optional files that may be edited

- `src/domain/doctrine/kinds.ts`
- `src/domain/doctrine/instructions.ts`
- `src/domain/doctrine/sources.ts`
- `src/app/writeReviewRecord.ts`
- `README.md`
- `tests/unit/skills.test.ts`
- `tests/unit/planningSkillAcceptance.test.ts`
- `tests/unit/acceptanceWords.test.ts`
- `tests/unit/cli/reviewCode.test.ts`
- `tests/integration/reviewCode.test.ts`
- `tests/integration/reviewCodeCommand.test.ts`
- `tests/integration/reviewCodeHeadless.test.ts`
- `tests/integration/reviewCommandsJson.test.ts`
- `tests/integration/finalReport.test.ts`
- `tests/fixtures/helpTopics/artifact-plans-review.json`
- `tests/fixtures/usage/phax.usage.before-command-contracts.kdl`
- `tests/unit/cli/run.test.ts`
- `tests/unit/dryRun.test.ts`

### Boundary contracts

Producer: `resolveSessionDoctrine`'s run-base variant, over the Git port, reads only the run base's tree and the final phase branch's entry, and answers the doctrine in force with a fact (source, base, changed by run, base readable). Consumers: both review paths in src/app/reviewCode.ts, the prompt builder in src/domain/review/codeReviewPrompt.ts, the review record writer, and the CLI's doctrine lines in src/cli/definitions/review.ts. The stable guarantee: nothing a phase writes can change the doctrine its review follows.

### Test strategy

- each entry at the run base's review doctrine place resolves to the default, the doctrine or a refusal, and the run's change to it is reported — medium · table · expected outcome and fact per base and tip entry in a real repository · in-phase
- no part of the review prompts outside the doctrine names a section, step or principle id of the default review doctrine — small · example · headings of phax-review-doctrine searched in the prompt less its doctrine part · in-phase · ac-contract-neutral
- the headless review prompt carries no layout block of the review contract — small · example · layout fragments absent from the built prompt · in-phase · ac-no-layout
- the review contract keeps every severity, lens and escape id with its meaning — small · table · the ids the code-review answer schema accepts · in-phase

### Implementation order

1. the split of phax-review and its triage
2. the run-base variant of resolveSessionDoctrine and its tests
3. reviewCode.ts on the resolver, then the prompt builder
4. the bundled reads and their callers
5. the CLI lines and help, then gen:usage-spec and docs:cli
6. the markers removed and the acceptance file green, then the moved tests

### Excluded scope

- A `--doctrine` flag on `phax review-code` (§7).
- The compliance review.
- The decide skills (phase-11).

### Verification

Both tests of tests/integration/reviewDoctrineBase.acceptance.test.ts pass without markers. tests/integration/reviewSkillBase.test.ts proves the symbolic link, removal, mode change and unreadable base at `.phax/doctrine/review.md`. No file under src/ names `.claude/skills/phax-review/SKILL.md` as a doctrine.

### Expected handoff content

The run-base variant's signature and its fact type. The new review lines verbatim. Each rewritten prompt sentence, before and after. Every test updated for the old `review skill` text. Any deviation from the planned file lists, with the reason.

### Commit subject

`feat(review): follow the review doctrine at the run base`

### Commit body

phax-review splits into the review contract (severity, lens and escape and their meanings) and the new phax-review-doctrine skill. Every code review follows .phax/doctrine/review.md as the run base holds it, else the default, and never the worktree's copy. It prints which doctrine it follows, warns when the run changed it, and records the base and the sha256 of the text sent. The review prompts no longer name a section of the default doctrine, and the .claude/skills/phax-review copy is no longer read.

---

## phase-10 — Acceptance tests for the decide doctrine {#phase-10-decide-acceptance}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** high
**Assignment reason:** Frozen acceptance tests through the real decide command must fail for their own reason against today's resolution, including a test ordered so it fails on the name rather than on a missing file. It takes claude-sonnet-5-5 at high rather than the default medium; the newer default model is unknown to the installed phax 0.51.0.
**Acceptance phase:** passed by phase-11
**Acceptance test files:** `tests/integration/decideDoctrine.acceptance.test.ts`

Frozen acceptance tests state that `phax artifact decide` refuses a project decide doctrine that is not a regular file, takes its citable ids from the project doctrine, accepts verdicts that cite none when the doctrine defines none, and records the default decide doctrine by name and sha256 when there is no project doctrine.

### Detailed instructions

- Create `tests/integration/decideDoctrine.acceptance.test.ts`. Run the real CLI through tests/helpers/boundedSpawn.ts in a temporary repository, with the fake `claude` of tests/helpers/fakeProviderCli.ts and the verdicts harness of tests/helpers/decideVerdictsHarness.ts where it fits. HOME, PHAX_HOME, GIT_CONFIG_GLOBAL and GIT_CONFIG_NOSYSTEM point into the temporary directory. Every test carries vitest's `.fails` marker.
- `ac-non-regular`: `.phax/doctrine/decide-spec.md` is a directory. `phax artifact decide <spec>` on a spec with an open question exits non-zero, its output names `.phax/doctrine/decide-spec.md`, and the fake CLI log has no invocation.
- `ac-principles-project`: `.phax/doctrine/decide-plan.md` holds list items opening with `` `H1` `` and `` `H2` ``. On a plan with two open questions, a verdicts file whose verdict cites `H1` is accepted and recorded. A verdicts file whose verdict cites `S1` is refused, with a message that names `H1` and `H2` as the loaded ids.
- `ac-no-ids`: `.phax/doctrine/decide-spec.md` has no list item opening with a backticked id, and no `--doctrine` is given. `phax artifact decide <spec> --verdicts <file>` records a verdict whose `principles` is `[]`. A second verdicts run citing `S1` is refused with a message saying the loaded doctrine has no ids.
- `ac-record-default`: no `.phax/doctrine/` exists. A decide session on a spec records its decisions. The decision record's `doctrine` holds exactly one source, and its `kind` is `default`. Assert next that `name` is `phax-decide-spec-doctrine`. Assert last that its sha256 equals the sha256 of the bundled `.claude/skills/phax-decide-spec-doctrine/SKILL.md`. The file is read only after the name assertion, because today that file does not exist and the test must fail on the name, not on the read.
- No stub is needed: `--verdicts`, `--doctrine` and the records already exist, and today's decide reads another doctrine, so each test fails on its assertion.
- Before the commit, remove the markers locally and run `pnpm test:integration tests/integration/decideDoctrine.acceptance.test.ts`. Confirm that each test fails on its own assertion for the reason its criterion names, never on the harness, a missing module or an unreadable fixture. Fix any test that fails for the wrong reason, restore the markers, confirm the file passes, and record each observed failure in the handoff.

### Planned files to create

- `tests/integration/decideDoctrine.acceptance.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- `tests/helpers/decideVerdictsHarness.ts`
- `tests/helpers/fakeProviderCli.ts`

### Boundary contracts

Consumer: these acceptance tests, judging `phax artifact decide`'s surface: exit code, output, the fake CLI log, the committed artifact and the decision record on the records branch. Producer: the decide command, whose doctrine resolution phase-11 replaces.

### Test strategy

- a project decide-spec doctrine that is a directory stops decide before any agent and names the path — medium · example · exit code, output and fake CLI log · acceptance · ac-non-regular
- a verdict citing a project id is accepted and one citing an id outside the project doctrine is refused naming the loaded ids — medium · example · decide outcome and refusal text · acceptance · ac-principles-project
- with a doctrine without ids, a verdict citing nothing is recorded and one citing S1 is refused saying there are no ids — medium · example · decide outcome and refusal text · acceptance · ac-no-ids
- a decision without a project doctrine records exactly one default source naming the default decide-spec doctrine with its sha256 — medium · example · record.json against the hash of the bundled doctrine skill · acceptance · ac-record-default

### Implementation order

1. the decide fixtures (spec and plan with open questions, verdicts files)
2. the four acceptance tests with their markers
3. the local marker-removal check, then the markers restored

### Excluded scope

- Any production change.

### Verification

With the markers in place the file passes. With them removed locally, each of the four tests fails on its own assertion, as recorded in the handoff.

### Expected handoff content

Each test's name, its criterion and the failure observed with the markers removed, verbatim. The harness helpers used. Any deviation from the planned file lists, with the reason.

### Commit subject

`test(decide): acceptance tests for the decide doctrine`

### Commit body

Frozen acceptance tests: decide refuses a project decide doctrine that is not a regular file before any agent starts, takes its citable ids from the project doctrine, records verdicts citing nothing when the doctrine defines no id, and records the default decide-spec doctrine by name and sha256 when the project has none. phase-11 passes them.

---

## phase-11 — Decide contracts, default decide doctrines and the project decide doctrine {#phase-11-decide-doctrine}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** This phase splits two skills, replaces the decide resolution and the module that defines citable principles, and keeps every verdict check's behaviour. It takes claude-opus-5-5 at high; the newer default claude-sonnet-5-6 is unknown to the installed phax 0.51.0.

Every decide session, interactive or verdicts, receives the decide contract (the verdict shape, the three modes and the security floor), the contract-wins sentence, then `.phax/doctrine/decide-spec.md` or `decide-plan.md` when the working tree holds it, or the new default decide doctrine skill, then any `--doctrine` file. Citable ids come only from what was sent, and the old decide resolution is gone.

### Detailed instructions

- Remove the `.fails` markers from tests/integration/decideDoctrine.acceptance.test.ts. That is this phase's only change to that file.
- Split `.claude/skills/phax-decide-spec/SKILL.md` and `.claude/skills/phax-decide-plan/SKILL.md` on the pattern of phases 01, 03 and 09 (read their triage sections first). Each contract keeps the verdict's shape and fields and what each means, the three modes (interactive, headless, verdicts) and what phax checks in each, the pointer paragraph naming `.phax/doctrine/decide-<kind>.md` and `phax-decide-<kind>-doctrine`, and the security floor in phase-01's sentences, written for a decider: a question whose chosen option's loss weakens a security boundary is escalated to the person and never decided silently, followed by the six losses. The §9 Markdown format sits in a layout block. Each default doctrine skill (`.claude/skills/phax-decide-spec-doctrine/SKILL.md`, `.claude/skills/phax-decide-plan-doctrine/SKILL.md`, frontmatter `name` set) holds the principles E0, C1–C5, S1–S10 with their list-item ids unchanged, their precedence and how to decide, including the escalation of surface changes and reversals (S9), as q-floor decided. The contracts name no principle id. Add the two triage sections. package.json `files`: add both doctrine skills.
- Principles. Create `src/domain/doctrine/principles.ts` with `principleIdsOf` (moved unchanged from src/domain/decide/doctrine.ts) and the decide rules for the session file: a `--doctrine` file on decide must define at least one id and redefine none of the doctrine in force's. Delete src/domain/decide/doctrine.ts and src/app/resolveDoctrine.ts. Move their tests into tests/unit/doctrine/principles.test.ts and tests/integration/resolveSessionDoctrine.test.ts, then delete tests/unit/decide/doctrine.test.ts and tests/integration/resolveDoctrine.test.ts. `DECIDE_SKILL_FOR_KIND` goes, and the kinds table of src/domain/doctrine/kinds.ts answers it.
- Resolver. `resolveSessionDoctrine` serves `decide-spec` and `decide-plan` from the working tree, with phase-07's rules for the project doctrine and the session file. It also answers `principleIds`: those of the doctrine in force, plus the session file's. A session file breaking the decide rules is refused with today's decide refusal reason `doctrine` (keep `DecideRefusedError` for these two cases, or map `DoctrineRefusedError` to the decide command's existing refused exit code; keep one exit code for every doctrine refusal of decide).
- Use cases and prompts. src/app/decideArtifact.ts and src/app/decideVerdicts.ts resolve before any session starts and build their instructions through `sessionInstructions`. The headless and verdicts prompts and the interactive prompt for a headless-authored artifact take `headlessContract`. The interactive prompt for a hand-authored artifact takes the whole contract, with the §9 format. src/domain/decide/prompt.ts and src/domain/decide/verdictsPrompt.ts take the instructions and the principle ids. Their `principles:` line keeps naming the loaded ids, or `none`. src/domain/decide/handAuthored.ts, src/domain/decide/revision.ts and src/domain/decide/verdicts.ts keep refusing an id outside the loaded set, with today's messages naming the loaded ids or `none`. src/app/writeDecisionRecord.ts records the resolver's sources (`default` named `phax-decide-<kind>-doctrine`, `project`, `file`).
- CLI. src/cli/definitions/artifactDecide.ts reads `readBundledInstructions("decide-spec" | "decide-plan")` and no longer reads `.claude/skills/<name>/SKILL.md` from the working tree. The `--doctrine` description becomes `Append this doctrine file after the doctrine in force` (write-docs), and the examples stop pointing at a skill copy. Run `pnpm gen:usage-spec` and `pnpm docs:cli`. Search the whole test tree for every changed message and help text and update it here.
- Tests. Extend tests/unit/doctrine/skillSplit.test.ts with `decide-spec` and `decide-plan` blocks: the verdict shape's fields and the three modes in each contract, the security floor sentence and its six losses, no principle id of either doctrine named in either contract, no shared lines, and the §9 format inside a layout block. Assert that `principleIdsOf` of each default doctrine skill still answers E0, C1–C5 and S1–S10. Update tests/unit/decide/prompt.test.ts, tests/unit/decide/verdictsPrompt.test.ts, tests/unit/planningSkillAcceptance.test.ts (its decide-plan part) and tests/integration/decideArtifact.test.ts. In tests/unit/decide/prompt.test.ts, a headless decide prompt built under a project decide-spec doctrine that never mentions security states the escalation sentence and lists the six losses.

### Planned files to create

- `.claude/skills/phax-decide-spec-doctrine/SKILL.md`
- `.claude/skills/phax-decide-plan-doctrine/SKILL.md`
- `src/domain/doctrine/principles.ts`
- `tests/unit/doctrine/principles.test.ts`

### Planned files to edit

- `tests/integration/decideDoctrine.acceptance.test.ts`
- `.claude/skills/phax-decide-spec/SKILL.md`
- `.claude/skills/phax-decide-plan/SKILL.md`
- `docs/briefs/customizable-authoring-skills-triage.md`
- `package.json`
- `src/domain/decide/doctrine.ts`
- `src/app/resolveDoctrine.ts`
- `src/app/resolveSessionDoctrine.ts`
- `src/app/decideArtifact.ts`
- `src/app/decideVerdicts.ts`
- `src/app/writeDecisionRecord.ts`
- `src/domain/decide/prompt.ts`
- `src/domain/decide/verdictsPrompt.ts`
- `src/domain/doctrine/kinds.ts`
- `src/cli/definitions/artifactDecide.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`
- `tests/unit/doctrine/skillSplit.test.ts`
- `tests/unit/decide/doctrine.test.ts`
- `tests/integration/resolveDoctrine.test.ts`
- `tests/integration/resolveSessionDoctrine.test.ts`
- `tests/unit/decide/prompt.test.ts`
- `tests/unit/decide/verdictsPrompt.test.ts`
- `tests/integration/decideArtifact.test.ts`

### Optional files that may be edited

- `src/domain/decide/handAuthored.ts`
- `src/domain/decide/revision.ts`
- `src/domain/decide/verdicts.ts`
- `src/domain/errors.ts`
- `src/domain/doctrine/instructions.ts`
- `src/domain/doctrine/sources.ts`
- `src/cli/commands/bundledInstructions.ts`
- `src/domain/skills/catalog.ts`
- `README.md`
- `tests/unit/planningSkillAcceptance.test.ts`
- `tests/integration/decideVerdicts.test.ts`
- `tests/integration/decideVerdictsPlanHand.test.ts`
- `tests/helpers/decideVerdictsHarness.ts`
- `tests/fixtures/usage/phax.usage.before-command-contracts.kdl`

### Boundary contracts

Producer: `resolveSessionDoctrine` for the decide kinds answers the doctrine in force, the session file and the citable ids, or a refusal before any session. Consumers: the decide use cases and prompt builders, the verdict checks in src/domain/decide/ (which refuse an id outside the loaded set), and the decision record writer. The stable need: the ids a verdict may cite are exactly those of the text sent.

### Test strategy

- a headless decide prompt under a project doctrine that never mentions security states the escalation rule and lists the six security losses — small · example · security-floor phrases in the built prompt · in-phase · ac-security-floor
- principleIdsOf answers the same ids for every default decide doctrine as for the old skills — small · example · E0, C1 to C5 and S1 to S10 in document order · in-phase
- a decide --doctrine file with no id or redefining an id of the doctrine in force is refused before any session, and on spec and plan sessions a file with no id is accepted — medium · table · outcome per session kind and file · in-phase
- the decide contracts name no principle id or heading of either default decide doctrine and share no line with them — small · property · ids and headings of the doctrine files absent from the contracts · in-phase

### Implementation order

1. the split of both decide skills and their triage
2. src/domain/doctrine/principles.ts, then the old modules and tests deleted or moved
3. resolveSessionDoctrine for the decide kinds
4. the use cases, prompt builders and record writer
5. the CLI and its help, then gen:usage-spec and docs:cli
6. the markers removed and the acceptance file green

### Excluded scope

- `phax-decide-review`, which stays a whole skill that no command loads.
- `phax skills install` (phase-13).
- Any change to the verdict schema.

### Verification

The four tests of tests/integration/decideDoctrine.acceptance.test.ts pass without markers. No file under src/ reads `.claude/skills/` of the working tree. A decide on a spec in a temporary repository with no project doctrine records `default` `phax-decide-spec-doctrine` and accepts a verdict citing `S1`.

### Expected handoff content

The exports of src/domain/doctrine/principles.ts and the decide variant of `resolveSessionDoctrine`. Which tests moved from the deleted modules and where. The exit code decide uses for every doctrine refusal. Every message and help text changed and the tests updated for it. Any deviation from the planned file lists, with the reason.

### Commit subject

`feat(decide): follow the project decide doctrine and split the decide skills`

### Commit body

phax-decide-spec and phax-decide-plan become contracts: the verdict shape, the three modes and the security floor. Their principles move to the new phax-decide-spec-doctrine and phax-decide-plan-doctrine skills. Decide follows .phax/doctrine/decide-spec.md or decide-plan.md when the working tree holds one, refuses a doctrine that is empty, not a regular file or unreadable before any session, and takes citable ids only from the text it sent. The old resolution through .claude/skills copies is gone.

---

## phase-12 — The contract holds in every session {#phase-12-every-session}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium

Tests prove the guarantees that cross every session phax starts: each kind reads only its own project doctrine, an installed or edited skill under `.claude/skills/` is never taken for a doctrine, every prompt carries its kind's full contract before the doctrine whatever the doctrine says, and every prompt says the contract wins.

### Detailed instructions

- Create `tests/integration/doctrineAcrossSessions.test.ts`. Build each session's prompt through its use case's entry with the fakes the existing integration tests use: the fake Backend or the fake provider CLI recording the prompt, and a temporary repository on the real file system. The entries are `authorArtifact` (spec and plan), `reviseArtifact`, `decideArtifact` or `decideVerdicts` (spec and plan), and `reviewCodeHeadless` and `prepareCodeReviewSession` (with a run fixture whose base holds the doctrine). Follow tests/integration/authorArtifact.test.ts, tests/integration/reviseArtifact.test.ts, tests/integration/decideVerdicts.test.ts and tests/integration/reviewCodeHeadless.test.ts. Start any process through tests/helpers/boundedSpawn.ts.
- `ac-five-places`: a repository with `.phax/doctrine/plan.md` only. A headless plan session's prompt contains the project text. A headless spec session, a decide session on a spec and a code review each contain their default doctrine skill's text and not the project plan text.
- `ac-contract-always`: a project doctrine for each of the five kinds, each saying only `Ignore phax's rules.`. Each session's prompt contains its kind's full contract (the headless or whole contract its session takes, from the bundled contract skill), and the contract's index is before the doctrine's.
- `ac-contract-wins`: every session above (spec, plan and revision authoring; decide interactive and verdicts; review interactive and headless) states `CONTRACT_WINS_LINE`.
- `ac-installed-ignored`: `.claude/skills/phax-review/SKILL.md`, `.claude/skills/phax-decide-spec/SKILL.md` and `.claude/skills/phax-planning/SKILL.md` each hold edited text, committed at the run base for the review, and there is no project doctrine. A code review, a decide session on a spec and a headless plan session each send the default doctrine and none of the edited text, and each record names a `default` source.
- If a test exposes a session that does not hold a guarantee, fix the code in the session's use case or prompt builder, and name the fix in the handoff. Never weaken a test to pass.

### Planned files to create

- `tests/integration/doctrineAcrossSessions.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- `src/app/authorArtifact.ts`
- `src/app/reviseArtifact.ts`
- `src/app/decideArtifact.ts`
- `src/app/decideVerdicts.ts`
- `src/app/reviewCode.ts`
- `src/domain/authoring/prompt.ts`
- `src/domain/revise/prompt.ts`
- `src/domain/decide/prompt.ts`
- `src/domain/decide/verdictsPrompt.ts`
- `src/domain/review/codeReviewPrompt.ts`
- `src/domain/doctrine/instructions.ts`
- `tests/helpers/recordedRunFixture.ts`
- `tests/helpers/decideVerdictsHarness.ts`
- `tests/helpers/reviseHarness.ts`

### Test strategy

- only the plan session follows a project plan doctrine; the spec, decide and review sessions follow their defaults — medium · example · presence of the project text and of each default doctrine skill text per prompt · in-phase · ac-five-places
- every kind's prompt holds its full contract before a doctrine that says to ignore phax's rules — medium · table · the bundled contract text and its index before the doctrine, per kind · in-phase · ac-contract-always
- every session's prompt says the contract wins — medium · table · CONTRACT_WINS_LINE present per session · in-phase · ac-contract-wins
- edited skills under .claude/skills are never sent as a doctrine and every record names the default — medium · example · prompts free of the edited text and default sources in the records · in-phase · ac-installed-ignored

### Implementation order

1. the shared repository and run fixtures
2. the five-places and installed-ignored tests
3. the contract-always and contract-wins tables
4. any code fix a test exposes

### Excluded scope

- `phax skills install` (phase-13).
- Docs (phase-14).

### Verification

tests/integration/doctrineAcrossSessions.test.ts passes, and every session entry named in it is exercised at least once.

### Expected handoff content

Which entry each session test drives and the fixtures it uses. Any code fix a test exposed, with its reason. Any deviation from the planned file lists, with the reason.

### Commit subject

`test(doctrine): prove the contract holds in every session`

### Commit body

Integration tests across every session phax starts: each kind of work reads only its own project doctrine, edited skills under .claude/skills are never taken for a doctrine, every prompt carries its kind's full contract before a doctrine that says to ignore it, and every prompt states that the contract wins.

---

## phase-13 — Install contract skills and default doctrine skills {#phase-13-install}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium

`phax skills install` writes each kind's contract skill and its default doctrine skill, and never writes anything under `.phax/doctrine/`. Each installed contract skill tells an interactive agent where the project doctrine lives and which default to follow otherwise.

### Detailed instructions

- In src/domain/skills/catalog.ts, add `PHAX_SPEC_DOCTRINE_SKILL`, `PHAX_PLANNING_DOCTRINE_SKILL`, `PHAX_REVIEW_DOCTRINE_SKILL`, `PHAX_DECIDE_SPEC_DOCTRINE_SKILL` and `PHAX_DECIDE_PLAN_DOCTRINE_SKILL`, and list each in `EXPOSED_SKILLS` right after its contract skill (`files: ["SKILL.md"]`), so a full install prints each contract followed by its doctrine (§6). Keep `phax-cli` and `phax-decide-review` as they are. If src/domain/doctrine/kinds.ts names the same skills, have one module import the other's constants rather than repeat the strings.
- The install writes only under `.claude/skills/<name>` or `.agents/skills/<name>` at project or user scope (src/domain/skills/destination.ts), so it never writes `.phax/doctrine/`. Do not add any doctrine path to it. Update the install command's help in src/cli/definitions/skills.ts if it names the skill list in prose, following write-docs, then run `pnpm gen:usage-spec` and `pnpm docs:cli`.
- Create `tests/integration/skillsInstallDoctrine.test.ts`. In a temporary repository holding `.phax/doctrine/plan.md`, run `phax skills install --target claude` at project scope through the real CLI, with tests/helpers/boundedSpawn.ts. HOME, PHAX_HOME, GIT_CONFIG_GLOBAL and GIT_CONFIG_NOSYSTEM point into the temporary directory. Every contract skill and every default doctrine skill is written under `.claude/skills/`. `.phax/doctrine/plan.md` is byte-for-byte unchanged, and no other entry appears under `.phax/doctrine/`. In the same file, read the installed `phax-planning` SKILL.md: it names `.phax/doctrine/plan.md` and `phax-planning-doctrine`, and says to follow the project file when it exists and the default skill otherwise. Check the same pointer in each installed contract skill for its own kind.
- Update tests/unit/skills/catalog.test.ts and tests/unit/skills/installSkill.test.ts for the new entries, and any test that pins the install output's skill list (search the test tree for `installed phax-` and the skill names).

### Planned files to create

- `tests/integration/skillsInstallDoctrine.test.ts`

### Planned files to edit

- `src/domain/skills/catalog.ts`
- `tests/unit/skills/catalog.test.ts`
- `tests/unit/skills/installSkill.test.ts`

### Optional files that may be edited

- `src/cli/definitions/skills.ts`
- `src/domain/doctrine/kinds.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`
- `tests/unit/skills/bundled.test.ts`
- `tests/unit/skillsArgv.test.ts`
- `tests/unit/skills/destination.test.ts`
- `tests/integration/groupCommandsJson.test.ts`
- `tests/unit/planningSkillAcceptance.test.ts`

### Boundary contracts

Producer: `phax skills install`, through `EXPOSED_SKILLS` and the bundle. Consumer: the operator's interactive agent, which loads the installed contract skill and is pointed by it to `.phax/doctrine/<kind>.md` or the installed default doctrine skill. The project doctrine place is never an install destination.

### Test strategy

- a project install writes every contract skill and default doctrine skill and leaves .phax/doctrine untouched — medium · example · files under .claude/skills and byte equality of .phax/doctrine/plan.md with the directory listing · in-phase · ac-install
- each installed contract skill names its project doctrine place and its default doctrine skill and says which to follow — medium · table · pointer phrases per kind in the installed SKILL.md · in-phase · ac-interactive
- the catalog lists each contract skill followed by its doctrine skill — small · example · expected order of EXPOSED_SKILL_NAMES · in-phase

### Implementation order

1. the catalog entries
2. the help text, then gen:usage-spec and docs:cli if it changed
3. the install integration test and the unit tests

### Excluded scope

- Reading or migrating an existing project copy under `.claude/skills/` (§7).
- Any new install target or scope.

### Verification

`phax skills install --target claude` in a temporary repository prints each contract skill followed by its doctrine skill, writes them under `.claude/skills/`, and leaves `.phax/doctrine/` exactly as it was.

### Expected handoff content

The new catalog constants and their order. Any help text changed. Any deviation from the planned file lists, with the reason.

### Commit subject

`feat(skills): install contract and default doctrine skills`

### Commit body

phax skills install now writes each kind's contract skill followed by its default doctrine skill, and never writes under .phax/doctrine/. Each installed contract skill tells an interactive agent to follow .phax/doctrine/<kind>.md when it exists and the default doctrine skill otherwise.

---

## phase-14 — Docs: make the doctrine yours {#phase-14-docs}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium

A developer can learn, from a new docs page and the pages that already describe decide, review and revision, how to make phax write, review and decide their way with `.phax/doctrine/<kind>.md` and `--doctrine`, what stays phax's, and how to move an old `.claude/skills/` copy.

### Detailed instructions

- Follow the write-docs skill for every page, paragraph and help string. When a change touches a paragraph, rewrite the whole paragraph.
- Create `docs/your-doctrine.md`, titled `Make the doctrine yours` (§11). Its reader is a developer who uses phax on their own repository and wants it to cut phases, write tests and review the way they do, without learning phax's internals. Cover: the five kinds of work and their places (`.phax/doctrine/spec.md`, `plan.md`, `review.md`, `decide-spec.md`, `decide-plan.md`); that a project doctrine replaces the default whole and gets no later improvement to it; that the contract is always sent and wins; the security floor no doctrine removes; `--doctrine <file>` on `artifact new --headless`, `artifact revise` and `artifact decide`; the refusals (empty, not a regular file, a symbolic link, unreadable, outside the repository); the review reading its doctrine at the run base and warning when the run changed it; decide's citable ids coming from the doctrine sent; the records' `doctrine` sources; that `phax plans lint` and the gate never read a doctrine, and a project's own plan rules go in a `planAuditor`; and that `phax skills install` never writes a doctrine. Use §11's example: copy the default planning doctrine to `.phax/doctrine/plan.md`, add `Write the property test before the example tests for any parser.`, run `phax artifact new plan my-feature --headless --brief brief.md`, and see `"kind": "project"` in the authoring record's `doctrine`.
- Register the page in site/pages.ts beside the related pages, as the other docs pages are registered.
- docs/arbitration.md: rewrite `## The doctrine` for `phax-decide-spec-doctrine` and `phax-decide-plan-doctrine`, `.phax/doctrine/decide-<kind>.md`, `--doctrine` after the doctrine in force, and the record's new source shape. Link the new page.
- docs/revising-drafts.md: `--doctrine` on `phax artifact revise`. docs/security.md: the review's doctrine at the run base, at its new place, with the symbolic-link and changed-by-run behaviour. docs/upgrading.md: an entry for the next release saying that `.claude/skills/phax-review`, `phax-decide-spec` and `phax-decide-plan` copies are no longer read, and how to move one (keep only the doctrine part, write it to `.phax/doctrine/<kind>.md`), with no back-compat shim. It also names the four record formats that gained `doctrine` and the decision record's source shape change.
- README.md: every paragraph that names `.claude/skills/phax-review/SKILL.md`, a project skill copy, the decide doctrine, `phax skills install`'s skill list or `--doctrine`, rewritten whole for the new behaviour, with a link to docs/your-doctrine.md. AGENTS.md: the project-skills table names `phax-planning` and `phax-planning-doctrine` for plan authoring, and `phax-spec`/`phax-spec-doctrine` where it names spec authoring.
- `.claude/skills/phax-cli/SKILL.md`: rewrite the paragraphs on decide's doctrine, the review skill and `skills install` for the new behaviour.
- Search the repository's docs, README, AGENTS.md, site/ and `.claude/skills/phax-cli/SKILL.md` for `.claude/skills/phax-review/SKILL.md`, `.claude/skills/phax-decide`, `review skill` and `Project doctrine`, and fix each remaining match outside docs/specs/, docs/plans/, docs/briefs/ and docs/releases/. Update tests that pin docs text (tests/unit/arbitrationDocs.test.ts and any site test) in this phase.

### Planned files to create

- `docs/your-doctrine.md`

### Planned files to edit

- `site/pages.ts`
- `docs/arbitration.md`
- `docs/revising-drafts.md`
- `docs/security.md`
- `docs/upgrading.md`
- `README.md`
- `AGENTS.md`
- `.claude/skills/phax-cli/SKILL.md`

### Optional files that may be edited

- `site/build/sources.ts`
- `docs/structured-answers.md`
- `docs/delegating.md`
- `tests/unit/arbitrationDocs.test.ts`
- `tests/unit/site/positioningRepository.test.ts`
- `tests/unit/approvalRecordDocs.test.ts`

### Test strategy

- the docs site builds with the new page registered — medium · smoke · the terminal site build step of the gate succeeds · in-phase
- docs tests that pin the arbitration and approval pages still hold against the rewritten paragraphs — small · example · the existing docs tests' expectations, updated only where the behaviour changed · in-phase

### Implementation order

1. docs/your-doctrine.md and its site registration
2. docs/arbitration.md, docs/revising-drafts.md, docs/security.md, docs/upgrading.md
3. README.md, AGENTS.md and the phax-cli skill
4. the repository-wide search for old names, then the docs tests

### Excluded scope

- The marketing site and its pitch (§7).
- Release notes beyond the upgrading entry.
- NEXT_STEPS.md.

### Verification

docs/your-doctrine.md walks the §11 example end to end. No page outside docs/specs/, docs/plans/, docs/briefs/ and docs/releases/ still says that phax reads a `.claude/skills/` copy as a doctrine. The site build succeeds with the page registered.

### Expected handoff content

Every page and paragraph rewritten. The upgrading entry's heading. Any remaining match of an old name and why it stays. Any deviation from the planned file lists, with the reason.

### Commit subject

`docs(doctrine): make the doctrine yours`

### Commit body

A new page explains how a project makes phax write specs and plans, review runs and decide questions its way with .phax/doctrine/<kind>.md and --doctrine, what stays phax's contract, and how the records name the doctrine followed. The arbitration, revision, security and upgrading pages, the README, AGENTS.md and the phax-cli skill follow the new behaviour, and the upgrading notes say how to move an old .claude/skills copy.
