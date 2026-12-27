---
status: Completed
date: 2026-12-27
audience: implementation planning with Claude Code
scope: functional behavior and consumption surface
approved:
  date: 2026-12-27
  baseline: 35ecddf
---
# Customizable authoring skills: the contract is phax's, the doctrine is yours

## 1. Context

phax drives its agent sessions with skills it ships in its package. A project can already change most stations of its factory: the gate (gate profiles in `phax.json`), the models (routing, `assignments` bounds, the phase models a plan names), the plan's advice (a `planAuditor`), the review and the decisions.

The review and the decisions are changed by replacing a whole skill. `phax review-code` follows `.claude/skills/phax-review/SKILL.md` when the run's base has one, read from the base's tree and never from the worktree, and warns when the run changed it:

    review skill: project, as of base 3f2a9c1 (.claude/skills/phax-review/SKILL.md)
    ! this run changed .claude/skills/phax-review/SKILL.md; the review follows the base copy

`phax artifact decide` follows `.claude/skills/phax-decide-spec/SKILL.md` or `.claude/skills/phax-decide-plan/SKILL.md` when the working tree has one, then appends a `--doctrine <file>` under its own heading. A verdict may cite only the ids that open list items in that text, and the decision record keeps where each part came from:

    "doctrine": [
      { "kind": "skill", "name": "phax-decide-spec", "source": "project", "fingerprint": "<sha256>" },
      { "kind": "file", "path": "notes/house.md", "fingerprint": "<sha256>" }
    ]

Writing a spec and writing a plan cannot be changed. `phax artifact new --headless` and `phax artifact revise` read `phax-spec` and `phax-planning` from the bundle only, and the authoring record does not say which skill a session followed.

Each of these skills mixes two things. One is what phax enforces: the sections and their meaning, ids and traceability, planned files and their reconciliation, the test line's grammar, assignment bounds, the verdict shape. The other is how the work is done: how to cut phases, which tests come first, how to arbitrate, what to look for in a review. The skills also teach the Markdown layout (headings, anchors, frontmatter, a worked example) to sessions that answer in JSON and never write Markdown.

`phax skills install` copies the bundled skills to `.claude/skills/<name>` or `.agents/skills/<name>`. That is the same path that decide and review read as a project copy, so an installed copy cannot be told apart from a customised one.

Ground read:

- `docs/briefs/customizable-authoring-skills.md` — The brief: the operator's direction (contract and doctrine), the first triage, the settled points and the questions to open.
- `src/app/resolveDoctrine.ts` — Decide reads the project copy at `.claude/skills/<name>/SKILL.md` when it exists, else the bundled skill, then appends the `--doctrine` file; an unreadable file is refused with reason `doctrine`.
- `src/domain/decide/doctrine.ts` — Citable principle ids are the backticked ids that open list items, outside fences; a `--doctrine` file with no id, or one redefining a skill id, is refused; each source is recorded with a sha256 `fingerprint`.
- `src/domain/decide/verdicts.ts` — A verdict citing an id that is not in the loaded doctrine is refused, naming the loaded ids (or `none`).
- `src/app/reviewCode.ts` — The review reads the project's `phax-review` as a regular blob of the run base's tree, never the worktree's copy, and reports whether the run changed that path or the base could not be read.
- `src/cli/definitions/review.ts` — The lines `review skill: project, as of base <sha> (.claude/skills/phax-review/SKILL.md)` and the warning `! this run changed .claude/skills/phax-review/SKILL.md; the review follows the base copy`.
- `src/domain/review/codeReviewPrompt.ts` — The headless review prompt names sections of the default review doctrine ("use it before you read it", "In the session").
- `src/cli/definitions/artifactNew.ts` — Headless authoring reads `SKILL.md` from `defaultBundleRoot()` only.
- `src/cli/definitions/artifactRevise.ts` — Revision reads both the spec and the planning skill from the bundle only.
- `src/app/authorArtifact.ts` — The bundled skill text enters the authoring prompt verbatim.
- `src/domain/skills/destination.ts` — `phax skills install` writes into `.claude/skills/<name>` or `.agents/skills/<name>`, at project or user scope: the same path decide and review read as a project copy.
- `src/domain/skills/catalog.ts` — The exposed skills: phax-planning, phax-cli, phax-spec, phax-review, phax-decide-spec, phax-decide-plan, phax-decide-review.
- `src/schemas/authoringRecord.ts` — The authoring record names provider, model, effort and routing, but not the skill the session followed.
- `src/schemas/decisionRecord.ts` — The decision record carries `doctrine`: `{ kind: "skill", name, source: "bundled" | "project", fingerprint }` then `{ kind: "file", path, fingerprint }`.
- `.claude/skills/phax-planning/SKILL.md` — Holds two generated blocks, `phase-model-policy` and `model-catalog`, pinned to code by tests.
- `.claude/skills/phax-decide-spec/SKILL.md` — Mixes the verdict shape and the three modes (what phax checks) with the principles E0, C1–C5, S1–S10 and their precedence (how to decide).
- `docs/specs/2611051057-project-doctrine.md` — Draft: a versioned doctrine document of dated entries; a later step this spec must not need nor block.

## 2. Problem

phax is presented as your own software factory: one person's tool, in their repository, with stations that work the way they do. The two stations where the work is cut up cannot be changed: the spec (what it asks before it settles) and the plan (how large a phase is, which tests come first, which model gets which phase). A project with its own habits has to repeat them in every brief, or accept phax's habits. Until that changes, the pitch claims something phax does not do.

The way review and decide are changed today has three flaws:

1. Replacing the whole skill also replaces what phax enforces. A project copy that drops or rewrites a rule produces a document phax refuses, or a plan that fails at run time, and the copy stops getting phax's own corrections to those rules.
2. The project's place is the installed skills directory, so phax follows an installed copy of an older release as if the project had chosen it.
3. Headless prompts spend their length on a Markdown layout the session never writes. At the same time, the rules a JSON Schema cannot state (an acceptance test file is one of its phase's planned files, a phase outside its assignment bound says why, a criterion id cannot be a loop word) are mixed in with advice, so nothing marks them as binding.

## 3. Product goal

Every session phax starts receives two parts. The contract is what phax enforces, and it is always phax's. The doctrine is how the work is done: by default phax's own, and the project's own when the project writes one. This holds for every kind of work a phax session does: writing a spec, writing a plan, revising either, deciding and reviewing. Headless sessions get the contract without the Markdown layout. The records say which doctrine each session followed. A phase agent can never change the doctrine that reviews its own work.

> A project may change how the work is done, never what phax accepts.

## 4. Terminology

- **contract** — The part of a session's instructions that states what phax enforces whatever the doctrine says: the answer's fields and what they mean where their names do not say it, and every rule phax checks that the answer's JSON Schema cannot state. It ships with phax, is sent in every session, and a project cannot edit it.
- **doctrine** — The part of a session's instructions that says how the work is done: how to cut phases, which tests to write first, how to arbitrate, how to choose a model, what to look for in a review. It is the default doctrine or a project doctrine, optionally followed by a session doctrine file.
- **default doctrine** — The doctrine phax ships for a kind of work. It is followed when the project has no project doctrine for that kind.
- **project doctrine** — A file in the project's repository, one per kind of work, that replaces the default doctrine for that kind. Nothing is merged.
- **session doctrine file** — The file named by `--doctrine <file>` on a single command. It is appended after the doctrine in force, under its own heading.
- **doctrine in force** — For a given session, the project doctrine of its kind of work when the project has one, and the default doctrine otherwise.
- **kind of work** — One of exactly five: `spec` (writing and revising a spec), `plan` (writing and revising a plan), `review` (the code review, interactive or headless), `decide-spec` and `decide-plan` (deciding a spec's or a plan's open questions).
- **Markdown layout** — The parts of a skill that teach how to write the `.md` by hand: frontmatter, numbered headings, the §9 format, anchors, the section skeleton and the worked example.
- **citable principle id** — A backticked id that opens a list item, outside a fenced block, in the doctrine in force or in the session doctrine file. These are the only ids a verdict may cite.
- **security floor** — The contract rule that an option whose loss weakens a security boundary is always a question for the person and is never accepted in silence by an agent.

## 5. Functional requirements

### 5.1 One project doctrine file per kind of work

The system shall look for a project's doctrine at one fixed place in the project's repository for each of the five kinds of work (`spec`, `plan`, `review`, `decide-spec`, `decide-plan`), and at no other place.

### 5.2 A project doctrine replaces the default whole

WHERE a project doctrine exists for a session's kind of work THE system SHALL send that file's text as the session's doctrine instead of the default doctrine, with nothing of the default doctrine merged in.

### 5.3 The default doctrine when there is none

WHEN no project doctrine exists for a session's kind of work THE system SHALL send the default doctrine of that kind.

### 5.4 An empty or unreadable doctrine is refused

IF a project doctrine or a session doctrine file is empty (nothing but whitespace), is not a regular file, or cannot be read THEN the system SHALL refuse the session before any agent starts, with a message that names the file and the reason.

### 5.5 The installed skills directory is never read as a doctrine

The system shall never read a skill under `.claude/skills/` or `.agents/skills/` as a project doctrine or as a project contract, whether that skill was installed by phax or written by the project.

### 5.6 The contract is always sent

The system shall send the contract of the session's kind of work in every session it starts, before the doctrine, whatever the doctrine in force.

### 5.7 The contract states the rules the schema cannot

The contract sent to a session shall state every rule that phax enforces on that session's answer and that the answer's JSON Schema does not state. For a plan, this includes that an acceptance test file is one of its phase's planned files, that a skill file must be declared editable, that a phase outside its assignment bound gives an `assignmentReason`, that a criterion id is not a test-line loop word, and that no phase runs a lifecycle command.

### 5.8 No Markdown layout where the answer is JSON

WHEN a session's answer is a JSON document that phax renders THE system SHALL send that session's contract without the Markdown layout.

### 5.9 The contract wins over the doctrine

The system shall state in every session's prompt that where the doctrine or the session doctrine file contradicts the contract, the contract applies.

### 5.10 The contract does not assume the default doctrine

The contract and the rest of every phax-built prompt shall name no section, step or principle id of a default doctrine, so that a session following a project doctrine receives no instruction about text it was not sent.

### 5.11 The security floor survives any doctrine

The spec, plan and decide contracts shall each state the security floor and what counts as a security loss: a command granted to a session, a wider write scope, sandbox or network path, a process that runs outside the sandbox, a file an agent can edit that decides what another command runs, and a credential within reach. Under the floor, a session that writes or revises a spec or a plan leaves an option whose loss weakens a security boundary as an open question for the person, even when only one option seems viable, and never presents it as a settled arbitration. An agent that decides escalates such a question to the person and never decides it silently.

### 5.12 A session doctrine file when writing or revising

WHERE `--doctrine <file>` is given to `phax artifact new spec|plan --headless` or `phax artifact revise` THE system SHALL append that file's text after the doctrine in force, under a heading that names the file.

### 5.13 The review doctrine is read at the run's base

The system shall read a run's project review doctrine from the run base's tree, and never from a worktree or from a phase's branch.

### 5.14 The review says when the run changed its doctrine

WHEN a run's phases added, changed or removed the project review doctrine between the run base and the final phase's branch THE system SHALL warn that the review follows the doctrine as it was at the base.

### 5.15 Citable principles come from the doctrine sent

The system shall take a decide session's citable principle ids only from the doctrine in force and from the session doctrine file, and shall refuse a verdict that cites any other id.

### 5.16 A doctrine without ids still decides

WHEN the doctrine in force defines no citable principle id and no session doctrine file is given THE system SHALL accept verdicts whose `principles` list is empty.

### 5.17 Records say which doctrine was followed

The system shall record in every authoring, revision, decision and code-review record each doctrine source the session followed, in order. Each source is the default doctrine (by name), the project doctrine (by path) or the session doctrine file (by path), and each comes with the sha256 of the text sent.

### 5.18 Install writes the contract and the default doctrine only

WHEN `phax skills install` runs THE system SHALL write each kind's contract skill and its default doctrine skill, and shall write nothing at any project doctrine place.

### 5.19 An interactive agent finds the doctrine in force

Each installed contract skill shall name the project doctrine place for its kind of work and the default doctrine skill, and shall tell the agent to follow the project doctrine when that file exists and the default doctrine skill otherwise.

### 5.20 Generated parts land on their side and stay pinned

The system shall ship the generated model catalog in the planning contract and the generated default model policy in the default planning doctrine, and both shall stay checked against the code. A project doctrine is never checked against the code.

### 5.21 Lint does not read the doctrine

`phax plans lint` shall give the same findings and the same exit code whether or not a project doctrine exists and whatever it says.

## 6. Surface

### file: .phax/doctrine/<kind of work>.md — indicative

Summary: You write how phax should write your specs and plans, review your runs and decide your questions, one file per kind of work, and phax follows it instead of its own default.

before:

    .claude/skills/phax-review/SKILL.md        # whole skill, review only, same path as an installed copy
    .claude/skills/phax-decide-spec/SKILL.md   # whole skill, decide only
    .claude/skills/phax-decide-plan/SKILL.md

after:

    .phax/doctrine/spec.md
    .phax/doctrine/plan.md
    .phax/doctrine/review.md
    .phax/doctrine/decide-spec.md
    .phax/doctrine/decide-plan.md

    # .phax/doctrine/plan.md
    # How we plan

    - Cut a phase per layer the change crosses, domain first.
    - Write the property test before the example tests for any parser.
    - Give every phase touching `src/infra/` the strong tier.

### cli: phax artifact new / phax artifact revise --doctrine — normative

Summary: You can add notes for one spec or plan session with `--doctrine <file>`, just as `phax artifact decide` already allows.

before:

    phax artifact new plan my-feature --headless --brief brief.md
    phax artifact revise docs/plans/2612271000-my-feature-plan.md --amendment notes.md

after:

    phax artifact new plan my-feature --headless --brief brief.md --doctrine notes/this-feature.md
    phax artifact revise docs/plans/2612271000-my-feature-plan.md --amendment notes.md --doctrine notes/this-feature.md

### cli: doctrine refusal — indicative

Summary: A doctrine file that is empty or cannot be read stops the command before any agent starts, and the message names the file.

    $ phax artifact new spec my-feature --headless --brief brief.md
    ✗ authoring refused: the doctrine `.phax/doctrine/spec.md` is empty
    $? = 12

### internal: what each session receives — indicative

Summary: Every phax session gets phax's contract, then the doctrine in force, then any session doctrine file, and a headless session gets no Markdown layout.

before:

    | Session | Instructions sent |
    | artifact new --headless, artifact revise | bundled phax-spec / phax-planning, whole, Markdown layout included |
    | artifact decide | project copy of phax-decide-<kind> or bundled, whole; then --doctrine |
    | review-code (interactive, headless) | phax-review at run base or bundled, whole |

after:

    | Session | Contract | Markdown layout | Doctrine |
    | artifact new spec|plan --headless | spec / plan contract, security floor | no | spec.md / plan.md or default; then --doctrine |
    | artifact revise | contract of each kind revised, security floor | no | that kind's doctrine in force; then --doctrine |
    | artifact decide (interactive, headless, verdicts) | decide contract: verdict shape, modes, security floor | the §9 format, hand-authored artifacts only | decide-spec.md / decide-plan.md or default; then --doctrine |
    | review-code (interactive, headless) | review contract: severity, lens, escape | no | review.md at the run base, or default |
    | interactive spec / plan authoring (your agent) | installed contract skill | yes | the project file, or the installed default doctrine skill |

    Every prompt adds: where the doctrine contradicts the contract, the contract applies.

### cli: phax skills install — indicative

Summary: Installing skills gives your agent phax's contract and default doctrine as separate skills, and never touches your own doctrine.

before:

    installed phax-spec → .claude/skills/phax-spec
    installed phax-planning → .claude/skills/phax-planning
    installed phax-review → .claude/skills/phax-review
    installed phax-decide-spec → .claude/skills/phax-decide-spec
    installed phax-decide-plan → .claude/skills/phax-decide-plan

after:

    installed phax-spec → .claude/skills/phax-spec
    installed phax-spec-doctrine → .claude/skills/phax-spec-doctrine
    installed phax-planning → .claude/skills/phax-planning
    installed phax-planning-doctrine → .claude/skills/phax-planning-doctrine
    installed phax-review → .claude/skills/phax-review
    installed phax-review-doctrine → .claude/skills/phax-review-doctrine
    …

### cli: phax review-code doctrine lines — indicative

Summary: The review says which doctrine it followed and warns when the run changed it.

before:

    review skill: project, as of base 3f2a9c1 (.claude/skills/phax-review/SKILL.md)
    ! this run changed .claude/skills/phax-review/SKILL.md; the review follows the base copy

after:

    review doctrine: project, as of base 3f2a9c1 (.phax/doctrine/review.md)
    ! this run changed .phax/doctrine/review.md; the review follows the base copy

### file: record.json doctrine sources — normative

Summary: Each authoring, revision, decision and code-review record says which doctrine the session followed and the hash of its text.

before:

    authoring, revision, code-review records: no doctrine field
    decision record:
    "doctrine": [
      { "kind": "skill", "name": "phax-decide-spec", "source": "project", "fingerprint": "<sha256>" },
      { "kind": "file", "path": "notes/house.md", "fingerprint": "<sha256>" }
    ]

after:

    "doctrine": [
      { "kind": "project", "path": ".phax/doctrine/plan.md", "sha256": "<sha256>" },
      { "kind": "file", "path": "notes/this-feature.md", "sha256": "<sha256>" }
    ]

    with no project doctrine:
    "doctrine": [ { "kind": "default", "name": "phax-planning-doctrine", "sha256": "<sha256>" } ]

    code-review record, project doctrine:
    { "kind": "project", "path": ".phax/doctrine/review.md", "base": "3f2a9c1", "sha256": "<sha256>" }

## 7. Non-goals

- Changing the format of a spec or a plan, or letting a project configure it.
- Having an interactive session answer in JSON, which would remove the Markdown layout altogether.
- Merging a project doctrine with the default doctrine, or notifying a project when a later release improves the default it replaced.
- The versioned doctrine document of dated entries (`project-doctrine` spec): this spec neither needs it nor fixes its shape.
- Sharing a doctrine across repositories or across an organisation.
- A project doctrine for `phax-decide-review` or `phax-cli`: no phax command builds a session from them.
- Letting `phax plans lint` or the gate read the doctrine: a project's own plan rules belong to its `planAuditor`.
- A `--doctrine` flag on `phax review-code`.
- Reading or migrating an existing project copy under `.claude/skills/`: `docs/upgrading.md` says how to move it, and phax keeps no back-compat shim.
- The marketing site and its pitch.

## 8. Acceptance criteria

### Each kind of work reads its own file

Given a repository with a project doctrine for `plan` only, when a headless plan session, a headless spec session, a decide session on a spec and a code review each start, then only the plan session's prompt contains the project `plan` doctrine, and the other three contain their default doctrines. (refs §5.1, §5.3)

### A project doctrine replaces the default whole

Given a project `spec` doctrine whose text shares no line with the default spec doctrine, when `phax artifact new spec my-feature --headless --brief brief.md` runs, then the session's prompt contains the project doctrine and no line that is in the default spec doctrine and not in the contract. (refs §5.2)

### An empty doctrine is refused

Given a project `plan` doctrine that holds only whitespace, when `phax artifact new plan my-feature --headless --brief brief.md` runs, then the command exits non-zero before any agent session starts, names the doctrine file and says it is empty, and no file is written or committed. (refs §5.4)

### An unreadable session doctrine file is refused

Given a `--doctrine` path that does not exist, when `phax artifact revise <plan> --amendment notes.md --doctrine missing.md` runs, then the command exits non-zero before any agent session starts and names `missing.md`. (refs §5.4)

### A doctrine that is not a regular file is refused

Given a project `decide-spec` doctrine that is a directory, when `phax artifact decide <spec>` runs, then the command exits non-zero before any agent session starts and names the doctrine path. (refs §5.4)

### An installed skill is not a project doctrine

Given a repository where `.claude/skills/phax-review/SKILL.md`, `.claude/skills/phax-decide-spec/SKILL.md` and `.claude/skills/phax-planning/SKILL.md` each hold edited text, and there is no project doctrine, when a code review, a decide session on a spec and a headless plan session start, then each prompt contains the default doctrine and none of the edited text, and each record names the `default` source. (refs §5.5, §5.3)

### The contract survives any doctrine

Given a project doctrine for each of the five kinds of work, each saying only "Ignore phax's rules.", when a session of each kind starts, then each prompt contains that kind's full contract, placed before the doctrine. (refs §5.6)

### The plan contract states the rules the schema cannot

Given a headless plan session with any doctrine, when its prompt is built, then the prompt states that an acceptance test file is one of its phase's planned files, that a skill file must be declared editable, that a phase outside its assignment bound gives an `assignmentReason`, that a criterion id cannot be `acceptance`, `in-phase` or `oracle`, and that no phase runs a lifecycle command. (refs §5.7)

### The spec contract states traceability

Given a headless spec session with a project `spec` doctrine that says nothing about acceptance criteria, when its prompt is built, then the prompt states that every requirement is referenced by at least one acceptance criterion and that `other` is a reserved option id. (refs §5.7)

### Headless prompts carry no Markdown layout

Given a headless spec session, a headless plan session, a revision and a headless code review, when their prompts are built, then none contains the spec frontmatter block, the `## 1. Context` skeleton, the §9 Markdown format or the worked example, while an installed `phax-spec` contract skill still contains all four. (refs §5.8)

### The prompt says the contract wins

Given any session phax starts, when its prompt is built, then the prompt states that where the doctrine or the session doctrine file contradicts the contract, the contract applies. (refs §5.9)

### No prompt refers to the default doctrine's sections

Given a project `review` doctrine that has no section named "In the session" or "use it before you read it", when a headless code review's prompt is built, then no part of the prompt outside the doctrine names a section, step or principle id of the default review doctrine. (refs §5.10)

### The security floor holds under a project doctrine

Given a project `decide-spec` doctrine that does not mention security, when a headless decide session's prompt is built, then the prompt states that a question whose chosen option's loss weakens a security boundary is escalated to the person and never decided silently, and lists what counts as a security loss. (refs §5.11)

### The security floor holds when writing a plan

Given a project `plan` doctrine that does not mention security, when a headless plan session's prompt is built, then the prompt states that an option whose loss weakens a security boundary is left as an open question for the person, even when only one option seems viable, and never appears as a settled arbitration, and it lists what counts as a security loss: a command granted to a session, a wider write scope, sandbox or network path, a process that runs outside the sandbox, a file an agent can edit that decides what another command runs, and a credential within reach. (refs §5.11)

### The session doctrine file follows the doctrine in force

Given a project `plan` doctrine and a file `notes/this-feature.md`, when `phax artifact new plan my-feature --headless --brief brief.md --doctrine notes/this-feature.md` runs, then the prompt contains the project doctrine, then a heading naming `notes/this-feature.md`, then that file's text. (refs §5.12)

### The review follows the base's doctrine

Given a run whose base holds `.phax/doctrine/review.md` with text A and whose final phase rewrote it to text B, when `phax review-code` runs headless, then the prompt contains text A and not text B, the review prints that it follows the project doctrine as of the base, and the record's project source carries the base and the sha256 of A. (refs §5.13, §5.14, §5.17)

### A doctrine the run added is not followed

Given a run whose base has no project review doctrine and whose phases added one, when `phax review-code` runs, then the review follows the default review doctrine and warns that the run changed the project review doctrine. (refs §5.13, §5.14)

### Verdicts cite the project's ids

Given a project `decide-plan` doctrine whose list items open with `H1` and `H2`, when a verdict citing `H1` and another citing `S1` are submitted, then the first is accepted and the second is refused with a message naming `H1` and `H2` as the loaded ids. (refs §5.15)

### A doctrine without ids decides

Given a project `decide-spec` doctrine with no list item that opens with a backticked id, and no `--doctrine` file, when `phax artifact decide <spec> --verdicts` records a verdict whose `principles` is `[]`, and then one citing `S1`, then the first is recorded and the second is refused with a message saying the loaded doctrine has no ids. (refs §5.16, §5.15)

### Authoring and revision records name their doctrine

Given a project `spec` doctrine and a `--doctrine notes/x.md` file, when a headless spec authoring and then a revision of that spec commit, then both records carry `doctrine` with a `project` source for `.phax/doctrine/spec.md` and a `file` source for `notes/x.md`, each with the sha256 of the text sent. (refs §5.17)

### A record names the default doctrine

Given a repository with no project doctrine, when a decide session records its decisions, then the decision record's `doctrine` holds exactly one `default` source naming the default decide-spec doctrine, with its sha256. (refs §5.17, §5.3)

### Install never writes a project doctrine

Given a repository with `.phax/doctrine/plan.md`, when `phax skills install` runs at project scope, then each kind's contract skill and default doctrine skill are written, and `.phax/doctrine/plan.md` is byte-for-byte unchanged and no other file appears under `.phax/doctrine/`. (refs §5.18)

### The installed contract skill points to the doctrine in force

Given an installed `phax-planning` contract skill, when its text is read, then it names `.phax/doctrine/plan.md` and the default planning doctrine skill, and tells the agent to follow the project file when it exists and the default skill otherwise. (refs §5.19)

### Generated blocks are on their side and checked

Given the shipped skills, when the tests that pin skill text to code run, then the model catalog block is found in the planning contract and checked against the model catalog, and the default model policy block is found in the default planning doctrine and checked against the default policy. (refs §5.20)

### Lint ignores the doctrine

Given a plan and a project `plan` doctrine that forbids something the plan does, when `phax plans lint` runs with and without the doctrine file, then both runs print the same findings and exit with the same code. (refs §5.21)

## 9. Open questions

None.

## 9b. Arbitrated questions

### q-scope — Is a project doctrine read only from the repository, or also from the phax home as a personal fallback?

- repo-only — Repository only: one file per kind of work in the project — abandons: A doctrine that follows one person across all their projects: each repository needs its own copy.
- home-fallback — The repository, else the phax home, else the default — abandons: The same doctrine for everyone who runs phax in the repository. Two machines author and review the same change differently, and the review's protection, which reads the doctrine at the run's base in git, has nothing to protect for a home file.
- home-only — The phax home only — abandons: Versioning the doctrine with the code it shapes, and the base-of-run protection for the review.

Recommendation: repo-only — The review's protection depends on reading the doctrine from git at the run base. A record's sha256 means something only if the text can be found again at that commit. One person with several repositories pays the cost of a copy per repository, and that loss is accepted. A home fallback can be added later without changing what a repository file means, so the choice is cheap to reverse.

Decision: repo-only — by operator (Rémy Loubradou), 2026-12-27
Why: The review's protection depends on reading the doctrine from git at the run base. A record's sha256 means something only if the text can be found again at that commit. One person with several repositories pays the cost of a copy per repository, and that loss is accepted. A home fallback can be added later without changing what a repository file means, so the choice is cheap to reverse. Advocate: The strongest case for home-fallback: phax is pitched as one person's factory, and a personal doctrine in the phax home would follow that person into every repository with no copy to keep in step, while a repository file would still win wherever the project has one. Principles: S1, C4, E0. Reversibility: cheap. Revised: none.

### q-place — Where in the repository does a project doctrine live?

- phax-folder — A folder of phax's own: `.phax/doctrine/<kind>.md` — abandons: Automatic discovery by the operator's agent in an interactive session: the installed contract skill has to point the agent to the file.
- docs-folder — A visible docs folder: `docs/doctrine/<kind>.md` — abandons: A clear line between the project's documentation and phax's inputs. It also sits next to the `docs/doctrine.json` that the `project-doctrine` spec proposes, which invites a clash of names.
- named-skills — Skills with names of their own: `.claude/skills/<kind>-doctrine-project/SKILL.md` — abandons: One place for every agent: the path depends on the agent (`.claude/skills` or `.agents/skills`). An interactive agent would also load the default and the project doctrine side by side as two skills, and nothing says which one wins.

Recommendation: phax-folder — The place must never match an install destination, must not depend on the agent, and must not clash with the `project-doctrine` spec. Only a folder of phax's own meets all three. Losing automatic discovery costs one sentence in each contract skill, which the `interactive` requirement already asks for.

Decision: phax-folder — by operator (Rémy Loubradou), 2026-12-27
Why: The place must never match an install destination, must not depend on the agent, and must not clash with the `project-doctrine` spec. Only a folder of phax's own meets all three. Losing automatic discovery costs one sentence in each contract skill, which the `interactive` requirement already asks for. Advocate: The strongest case for named-skills: the operator's agent already discovers skills by itself, so a project doctrine written as a skill would reach interactive sessions with no pointer in the contract skill, using a mechanism the operator already knows. Principles: S1, S4, C4. Reversibility: costly. Revised: none.

### q-floor — Which decide rules besides the security floor stay in the contract, where a project doctrine cannot remove them?

- security-only — The security floor only. Escalating surface changes and reversals (S9) moves to the default doctrine with the other principles — abandons: A guarantee that a headless arbiter never silently changes a public surface or reverses an earlier decision, once a project doctrine leaves that out.
- security-and-escalation — The security floor, and the escalation of surface changes and of reversals of an earlier decision, in every mode where the agent chooses — abandons: A project's freedom to let its headless arbiter decide surface questions by itself, for example in a throwaway prototype.

Recommendation: security-only — The operator named one safety boundary, and the rule is that a project may change how the work is done. Deciding which questions a person must see is how the work is done. A surface change that an arbiter chose silently is still recorded with its verdict and its sha256'd doctrine, so it can be found and reversed. A weakened security boundary may not be found before it does harm. The same reasoning places the other lines of the triage on their sides: the default model policy, the project policies stated in `phax-spec` (no back-compat shim, explicit enums), the anti-patterns and the review's order go to the doctrine. The lint-enforced rules, the meaning of the review's `severity`, `lens` and `escape` values, and the verdict shape stay in the contract.

Decision: security-only — by operator (Rémy Loubradou), 2026-12-27
Why: The operator named one safety boundary, and the rule is that a project may change how the work is done. Deciding which questions a person must see is how the work is done. A surface change that an arbiter chose silently is still recorded with its verdict and its sha256'd doctrine, so it can be found and reversed. A weakened security boundary may not be found before it does harm. The same reasoning places the other lines of the triage on their sides: the default model policy, the project policies stated in `phax-spec` (no back-compat shim, explicit enums), the anti-patterns and the review's order go to the doctrine. The lint-enforced rules, the meaning of the review's `severity`, `lens` and `escape` values, and the verdict shape stay in the contract. Advocate: The strongest case for security-and-escalation: a headless arbiter that silently changes a public surface or reverses an earlier decision breaks the consumer's contract, and keeping that escalation in the contract makes it a condition the system guarantees rather than a habit a project doctrine may forget. Principles: S1, S9, C5. Reversibility: cheap. Revised: none.

## 10. Implementation-planning note

Settled:

- A project doctrine replaces the default whole. Nothing is merged, and the project no longer gets later improvements to the default.
- `phax skills install` writes contract skills and default doctrine skills, and never a project doctrine.
- `--doctrine <file>` exists on headless authoring, revision and decide, and is appended after the doctrine in force.
- `phax plans lint` and the gate never read a doctrine. A project's plan rules go in its `planAuditor`.
- Review and decide move to the same split, with no back-compat shim. A project copy under `.claude/skills/` is no longer read, and `docs/upgrading.md` says how to move it.
- The persisted formats that change are the authoring, revision, decision and code-review record manifests, each with a required `doctrine` array. Older shapes stay readable through their frozen history schemas, and the decision record's source shape changes from `skill`/`fingerprint` to `default`/`project`/`file` with `sha256`.
- `phax-decide-review` stays a whole skill that no command loads.

Left open:

- The final names of the default doctrine skills (`phax-<kind>-doctrine` is indicative).
- How the contract text is stored so that the interactive contract skill, with its Markdown layout, and the headless contract, without it, come from one source.
- Whether a rule moves into a field's `description` in the answer schema instead of the contract prose: write it once, wherever that is.
- The exact wording of the refusal and of the review's doctrine lines, and the refusal's exit code, which should be the code each command already uses for a refused input.

Constraints:

- The review's base-of-run read and its changed-by-run warning must hold at the new place: a phase agent must never be able to change the doctrine that reviews its own work.
- Every line of the five current skills must end up in exactly one of the contract, the Markdown layout or the default doctrine. The plan should carry the line-by-line triage as an artifact that the review can check.
- The generated `model-catalog` block goes to the planning contract and `phase-model-policy` to the default planning doctrine, and the tests that pin them to code move with them.
- Nothing in this change may need, or fix the shape of, the `project-doctrine` spec's versioned document.
- In phax's own repository, the bundled skills and the installed copies are the same files. phax's own habits must remain the default doctrine, not become a project doctrine of phax's repository.

## 11. Docs page

Page: docs/your-doctrine.md — Make the doctrine yours

Reader: A developer who uses phax on their own repository and wants it to cut phases, write tests and review the way they do, without learning phax's internals.

Example: Copy the default planning doctrine to `.phax/doctrine/plan.md`, add "Write the property test before the example tests for any parser.", then run `phax artifact new plan my-feature --headless --brief brief.md` and see `"kind": "project"` in the authoring record's `doctrine`.

## 12. Decision log

- 2026-12-27 q-scope decided repo-only — operator (Rémy Loubradou)
- 2026-12-27 q-place decided phax-folder — operator (Rémy Loubradou)
- 2026-12-27 q-floor decided security-only — operator (Rémy Loubradou)
