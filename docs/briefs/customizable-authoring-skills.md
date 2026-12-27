Write the phax spec `customizable-authoring-skills`: a project shapes how phax writes its specs and plans, the way it
already shapes how phax reviews and decides. A headless spec or plan session follows the project's own doctrine when
the project has one, and the bundled skill otherwise; the format of the document stays phax's.

## Why

The operator, 2026-12-17. phax is to be presented as your own software factory: one that runs on your machine, in
your repository, for one developer, as a development tool rather than an organisation's platform. Warp's Open Factory
Spec (github.com/warpdotdev/open-factory-spec, v0.2.0, 2026-12) takes the opposite side: one shared factory definition
for a team, run in the cloud, replacing "localized agent setups on each contributor's machine". The word "software
factory" is becoming known; phax's side of it is the personal one.

A factory is yours when its stations work your way. phax lets a project change most of them already:

- **The gate**: the project's gate profiles in `phax.json`.
- **The models**: routing, `assignments` bounds, the phase models a plan names.
- **The review**: `phax review-code` follows the project's copy at `.claude/skills/phax-review/SKILL.md` when there
  is one (`src/app/reviewCode.ts`).
- **The decisions**: `phax artifact decide` follows the project's copy of `phax-decide-spec` or `phax-decide-plan`
  when there is one, and appends a `--doctrine` file after it (`src/app/resolveDoctrine.ts`).
- **The plan's advice**: a `planAuditor` in `phax.json` adds advisory findings to `phax plans lint`.

Two stations cannot be changed: writing the spec and writing the plan. `phax artifact new --headless` and
`phax artifact revise` read `phax-spec` and `phax-planning` from the bundle only
(`src/cli/definitions/artifactNew.ts`, `src/cli/definitions/artifactRevise.ts`: `defaultBundleRoot()`). They are the
stations where the work is cut up: how large a phase is, which tests come first, which model gets which phase, what
a spec asks before it settles. A project with its own habits (its test layers, its review stops, its house rules for
specs) has to write them into every brief, or accept the bundled ones.

Until this ships, the pitch cannot say "your own software factory" without claiming something phax does not do.

## The direction (the operator's, 2026-12-17, made precise on 2026-12-27)

Each bundled skill that a phax session follows is split in two:

- **The doctrine** is how the work is done: how to cut phases, which tests to write first, what to ask before
  settling, how to choose a model, what to look for in a review. It is personal. phax ships a default, and a project
  replaces it with its own.
- **The contract** is what phax requires whatever the doctrine says. It is phax's, always sent, and never editable,
  because editing it only produces errors: a document that phax refuses.

**The contract no longer teaches the Markdown to a session that answers in JSON.** Headless authoring, revision,
verdicts and the headless review all answer a JSON document whose schema is in the prompt, and phax renders the
Markdown. Those prompts still carry the Markdown layout (headings, anchors, frontmatter, the section skeleton, the
worked example), which is of no use there. It stays for an interactive session, where an agent writes the `.md` by
hand.

**The schema alone is not the whole contract.** phax enforces rules that a JSON Schema cannot state, and a session
that does not know them returns a document phax refuses, or a plan that fails at run time: an acceptance test file is
one of its phase's planned files, a skill file must be declared to be editable, every requirement has a criterion, a
phase outside its assignment bound says why, a criterion id cannot be a loop word. The contract keeps those rules, and
says what a field means where its name does not. Where the schema can carry such a sentence as a field's description,
the spec may move it there, so that it is written once.

### A first triage, to check line by line

| Skill | Contract | Doctrine |
| --- | --- | --- |
| `phax-spec` | the section list and what each holds, the EARS patterns, the surface kinds and `summary`, ids and traceability, the lifecycle, the headless answer | what, not how; size of a spec; how to arbitrate on the dominant loss; the project policies it states (no back-compat shim, explicit enums); the anti-patterns; how to review a spec |
| `phax-planning` | the planned files and their reconciliation, skill files, the rules lint enforces on acceptance and interactive phases, the test line's grammar, assignment bounds and `assignmentReason`, required commands, the gate profile, the model catalog, no lifecycle command in a phase, the headless answer | how to cut phases; outside-in and inside-out; the test strategy by kind of code; what makes a good acceptance test; when to stop for a review; the default model policy; spikes; the anti-patterns |
| `phax-review` | the values a finding may take (`severity`, `lens`, `escape`) and what each means | the order of the review, what to look for, how to read the tests, how to talk to the developer |
| `phax-decide-spec`, `phax-decide-plan` | the shape of a verdict and the three modes, which the decide prompts already state in part | the principles and their ids, their precedence, how to decide |
| `phax-decide-review` | (none: no phax command loads it) | all of it |

One rule is a safety boundary and stays in the contract: a loss that weakens a security boundary is always a question
for the person, never a loss accepted in silence. A replaced doctrine must not remove it.

### Settled with the operator

- **A project's doctrine replaces the default whole.** Nothing is merged. The loss is accepted: it no longer follows
  the improvements that a later release makes to the default.
- **An installed copy is never taken for a customised one.** `phax skills install` writes the contract and the
  default doctrine, and never the place where a project writes its own.
- **A `--doctrine <file>` for one session**, appended after the doctrine in force, as `phax artifact decide` has
  today, on the commands that write a spec or a plan.
- **`phax plans lint` does not read the doctrine.** A project's own rules belong to its `planAuditor`.
- **The same mechanism everywhere.** Review and decide already let a project replace their whole skill. They move to
  the new split, with no back-compat shim: `docs/upgrading.md` says how to move an existing copy.
- **`project-doctrine` stays apart** (`docs/specs/2611051057-project-doctrine.md`, Draft): a versioned document of
  dated entries is a later step. This spec must not need it, nor stand in its way.

## What phax has today, to read first

- `src/app/resolveDoctrine.ts` and `src/domain/decide/doctrine.ts`: the project copy, the bundled fallback, and the
  `--doctrine` file appended after the skill.
- `src/app/reviewCode.ts`: how the review finds the project's `phax-review` and records which one it followed.
- `src/app/authorArtifact.ts` and `src/app/reviseArtifact.ts`: where the skill text enters the authoring prompt.
- `.claude/skills/phax-spec/SKILL.md` and `.claude/skills/phax-planning/SKILL.md`, shipped in the package and read
  through `defaultBundleRoot()`: which parts are format (the extraction and lint contract) and which are doctrine (how
  to plan outside-in, test strategy, model choice, technical arbitrations). In phax's own repository the bundle and a
  project copy are the same files.
- `phax skills install` (`src/cli/definitions/skills.ts`, `src/domain/skills/destination.ts`): it copies the bundled
  skills into an agent's skill directory, at project or user scope.
- The authoring record (`phax/records/v1`) and what it says of the session's inputs.

## What the spec must cover

- **The place of a project's doctrine**, one per kind of work, and what phax does with a file that is empty or cannot
  be read.
- **What each session receives**: a table of the sessions (authoring and revising a spec or a plan, deciding, the
  interactive and headless reviews) with the contract part, the Markdown layout when it applies, and the doctrine.
- **The review's protection stays.** `phax review-code` reads the project's skill at the run's base, never the
  worktree's copy, and warns when the run changed it. A phase agent must not be able to change the doctrine that
  judges its own work, wherever the new place is.
- **Citable principles.** Decide reads the principle ids from the doctrine's list items, and a verdict cites only
  those. A project's doctrine with other ids, or with none, must work.
- **The record**: the authoring, revision, decision and review records say which doctrine was followed (default,
  project, and the `--doctrine` file) and its hash. Say which persisted formats change.
- **Interactive sessions**: the operator's agent loads the installed skills by itself. Say how it finds the doctrine
  in force, and how the contract skill sends it there.
- **Drift**: a doctrine that contradicts the contract. The contract wins, and the prompt says so.
- **The generated parts** of `phax-planning` (the model catalog, the default model policy) and the tests that pin
  skill text to code.
- **The documentation**: a page on making the doctrine yours, the skills' own text, and the upgrade notes.

## Open questions for §9

- **Project only, or also the phax home?** The doctrine is described as personal. A file in the repository is shared
  with everyone who runs phax there and versioned with the code. One in the phax home follows one person across
  projects, and makes two machines author differently.
- **Where it lives in the repository**: a folder of phax's own, or skills with names of their own beside the others.
- Any line of the triage where moving it to one side loses something real. Do not open a question per line: group
  them, and recommend.

## Out of scope

- Changing the format of a spec or a plan, or making it configurable.
- Having an interactive session answer in JSON as well, which would remove the Markdown layout altogether.
- The marketing site and its pitch (postponed, `NEXT_STEPS.md` Later).
- Organisation-level sharing of a doctrine across repositories.
