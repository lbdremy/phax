---
status: Draft
date: 2027-01-01
audience: implementation planning with Claude Code
scope: functional behavior and consumption surface
---
# The schema describes the format

## 1. Context

A headless authoring session gets the prompt built in `src/domain/authoring/prompt.ts`, in this order: the contract skill without its layout blocks, then the doctrine, then an output contract, then the document's JSON Schema in full, then the brief. Claude Code and Codex also get that schema as a CLI option. Mistral Vibe reads it only in the prompt.

The \"Headless authoring\" sections of `phax-spec` (686 of the 1,985 words a headless spec session receives) and `phax-planning` (705 of 4,807) describe the same format a second time, by hand. The spec section has a key table whose first row is `version`, `kind` | `1`, `\"spec\"`. The plan section opens with \"`version`: `1`; `kind`: `\"plan\"`\". The documents dropped `version` in 0.32.0 (2026-10-30) and refuse unknown keys.

The schemas hold almost no meaning. Of the spec schema's 102 fields, 10 carry a description, and of the plan schema's 104, 15 do. Most of those are on ids and dates. A description is an annotation (`Schema.annotate({ description })`), and the schemas check (`packages/schemas/build/equivalence.ts`) ignores annotations when it compares two shapes.

The decide skills show a verdict as a JSON block. `phax-review` lists the values of severity, lens and escape, each with its meaning, and a test keeps that list equal to the code-review schema. An interactive session writes Markdown that no schema checks while it writes, so it gets the contract with its layout blocks.

Ground read:

- `.claude/skills/phax-spec/SKILL.md` — Its "Headless authoring" section lists the top-level keys in a table (`version`, `kind` → `1`, `"spec"`), the constrained shapes, the container rules and the traceability checks. It sits outside every layout block, so both headless and interactive sessions receive it.
- `.claude/skills/phax-planning/SKILL.md` — Its "Headless authoring" section starts "Top-level keys: `version`: `1`; `kind`: `"plan"`". It then lists every key of the preamble and of a phase, mixing in their meaning and the rules about `assignmentReason`, the order of a phase's keys and skill files. The layout block opens after it, with the example phase.
- `src/schemas/specDocument.ts` — The saved spec document has no `version` key, and unknown keys are refused. Only `summary` and the root traceability note carry a description.
- `src/schemas/planDocument.ts` — Only `testStrategy`, `assignmentReason`, `completesSpec` and the root carry a description.
- `src/schemas/questions.ts` — Open questions and verdicts (`chosen`, `abandoned`, `advocate`, `principles`, `reversibility`, `revised`, `history`). The only descriptions are on ids and dates.
- `src/domain/authoring/prompt.ts` — The output contract repeats what the skill says: JSON only, no code fence, no files written, the JSON as the final message, the reserved `other`, and `arbitratedQuestions` set to `[]`. For a plan it also restates the shape of an open question. It then prints the whole JSON Schema.
- `src/domain/doctrine/contract.ts` — A headless session gets the contract without its layout and pointer blocks. An interactive session keeps the layout blocks.
- `tests/unit/skills.test.ts` — It checks that the headless section holds certain phrases ("`testStrategy`: an array of test lines", "`assignmentReason: null`"). Nothing compares the keys a section names with the schema.
- `packages/schemas/build/equivalence.ts` — The schemas check compares two JSON Schemas with `description`, `title` and `examples` removed, so adding a description changes no verdict.
- `.claude/skills/phax-decide-spec/SKILL.md` — A JSON example of a verdict, followed by bullets. Some bullets give meaning (`why`, `advocate`) and some state rules (`abandoned` is exactly the other listed options, `principles` cite list-item ids, `by`/`at` are overwritten).
- `docs/structured-answers.md` — Claude Code gets the schema on `--json-schema`, Codex on `--output-schema`, and Mistral Vibe only in the prompt.
- `scripts/generate-model-catalog.ts` — How a marked region of a skill is generated from code and kept fresh.

## 2. Problem

The format is described in two places, and the hand-written one has drifted without anyone noticing. Since 0.32.0, every headless spec and plan session has been told to write `version: 1`, a key the schema refuses. On the operator's machine, 257 Claude Code sessions since then were given that line, and none of their 290 answers holds `version`. The sessions follow the schema. The key lists in the contract cost words in every prompt and guide nothing.

Nothing catches the next drift. The skills test looks for phrases, and no test compares the keys a contract names with its schema.

Meanwhile, what a field means lives in that same prose (what `abandons` is, when `before` is null), and a reader of the published schema never sees it.

The output contract also repeats several of the contract's rules, so one rule can be stated two or three times in a single prompt, in wordings that may drift apart.

## 3. Product goal

A spec's or plan's JSON Schema becomes the only description of its shape, and each field's meaning travels with the field as its description. The contract skills keep only the rules that a schema cannot state, and each rule is said once in a prompt. A test fails as soon as a contract names a key that its schema does not hold.

> If a JSON Schema can say it, only the schema says it. If it cannot, the contract says it, once.

## 4. Terminology

- **contract skill** — One of `phax-spec`, `phax-planning`, `phax-decide-spec`, `phax-decide-plan` and `phax-review`: the text phax sends as the rules of a session, whatever the doctrine.
- **shape** — A document's keys, their types, which keys are required, the values a field allows and what may be null. Everything a JSON Schema validator checks.
- **meaning** — What a field holds when its name does not say so, for example what an `abandons` states or when `before` is null. It is carried as the field's `description` in the JSON Schema.
- **rule** — A constraint phax enforces or a planner must respect that a JSON Schema cannot state: one that ties several fields together, or that reaches outside the document (files, commands, the doctrine, the operator).
- **output instructions** — The "Headless authoring — output contract" block that phax adds after the contract and the doctrine in a headless prompt: the container rules and the facts of this session.
- **named key** — A token in backticks in a contract skill that is a JSON identifier, a dotted path of identifiers (`preamble.openQuestions`), or the identifier before the colon in an expression like `assignmentReason: null`.

## 5. Functional requirements

### 5.1 The contracts state no shape

The contract skills shall not list a document's keys or types, nor the values a JSON Schema enumerates for a field, unless the skill gives each value a meaning of its own.

### 5.2 Each field carries its meaning

The spec-document and plan-document JSON Schemas shall carry a description on every field whose name does not state its meaning.

### 5.3 No rule is lost

The headless authoring prompt shall state, in the contract or in the output instructions, every rule that phax enforces on its document and that the JSON Schema cannot state.

### 5.4 Each rule is said once

The headless authoring prompt shall state each rule once across the contract and the output instructions.

### 5.5 Interactive sessions keep the layout

WHILE a session authors a spec or a plan interactively THE system SHALL send it the contract with its layout blocks.

### 5.6 A named key that drifts fails the suite

IF a contract skill names a key that the JSON Schema of its document does not hold THEN the test suite SHALL fail, naming the skill and the key.

### 5.7 Verdicts do not move

phax shall accept and refuse exactly the spec and plan documents it accepts and refuses before the change.

### 5.8 Saved documents stay byte for byte

phax shall leave every saved spec and plan sidecar, and its rendered Markdown, byte for byte as before the change.

### 5.9 The prompt still gives what the removed text gave

The headless authoring prompt shall still give a session every shape, meaning and rule that the removed text gave it, so that no refused answer and no plan that fails `phax plans lint` comes from text the change removed.

## 6. Surface

### file: .claude/skills/phax-spec/SKILL.md, section Headless authoring — normative

Summary: A headless spec session reads one short paragraph that points to the schema instead of a hand-kept key table that had drifted.

before:

    ## Headless authoring
    …
    | Key                  | Shape                          | Renders to |
    | -------------------- | ------------------------------ | ---------- |
    | `version`, `kind`    | `1`, `"spec"`                  | —          |
    | `title`              | string                         | `# <Title>`|
    | `ground`             | `[{ path, note }]` — files you read to write §1 | §1 |
    …
    The constrained shapes:
    - **`pattern`** — the requirement's EARS pattern: …
    - **`before` / `after`** — … `before` is its current form, or `null` for a new element.

after:

    ## Headless authoring

    When the session is spawned by `phax artifact new spec <slug> --headless --brief <file|->`,
    or revises a headless spec under `phax artifact revise`, the deliverable is the spec
    document: a JSON object from which phax renders the sections above. phax writes the `.md`
    with its JSON sidecar beside it and commits both. The prompt carries the document's JSON
    Schema, which gives every key and what each field means; `phax artifact schema spec` prints
    the same schema. The rules of this contract do not change, only the container does.

### file: .claude/skills/phax-planning/SKILL.md, section Headless authoring — normative

Summary: A headless plan session reads only the rules that its schema cannot state, not a list of every key of the plan and of a phase.

before:

    Top-level keys:

    - `version`: `1`; `kind`: `"plan"`.
    - `sourceSpec`: the `--spec` path given to phax, or `null` without one …
    - `run`: `{ shortName, title, requiredCommands, gateProfile }` — …
    …
    A phase's keys, in the document's order: `id`, `title`, `objective`, …
    - `testStrategy`: an array of test lines `{ guarantee, size, technique, oracle, loop, criterion }`, …

after:

    ## Headless authoring

    When the session is spawned by `phax artifact new plan <slug> --headless --brief <file|->`,
    or revises a headless plan under `phax artifact revise`, the deliverable is the plan
    document: a JSON object from which phax renders the plan's Markdown. phax writes the `.md`
    with its JSON sidecar beside it, seeds the extraction cache and commits both. The prompt
    carries the JSON Schema, which gives every key and what each field means; `phax artifact
    schema plan` prints it.

    - Skill files follow "Editing skill files": the `plannedFilesToCreate`,
      `plannedFilesToEdit` and `optionalFilesToEdit` arrays are the declaration.
    - Write a phase's content first and its assignment (`assignmentReason`, `model`,
      `effort`) last.
    - Put each departure's reason in that phase's `assignmentReason`, write
      `assignmentReason: null` on every phase that conforms to its governing bound, and never
      put a reason in `preamble.technicalArbitrations`.

### cli: phax artifact schema spec — normative

Summary: The spec schema now says what each field holds, so a session or a reader learns what `abandons` or a null `before` means from the schema itself.

before:

    "before": { "anyOf": [{ "type": "string" }, { "type": "null" }] }

after:

    ground — The files read to write the context, each with what it showed.
    ground.note — What this file showed that the context relies on.
    context — The situation today, quoting config, artifacts or behavior; no problem statement.
    problem — What is wrong or missing, and why the current state is unacceptable.
    productGoal.statement — The change stated as the outcome it brings, not as a solution.
    productGoal.guidingRule — The one sentence a reader can hold the whole spec against.
    requirements.id — Your id, cited by criteria refs; phax numbers §5 by position and rewrites refs.
    requirements.statement — One EARS sentence: one trigger, one behavior, phax or a named component as subject.
    surface.surface — The element's kind, then its name as the consumer meets it.
    surface.binding — normative: the exact name and shape are the contract; indicative: the intent binds, the planner may adjust them.
    surface.before — The element as it is today, quoted as it really is; null for a new element.
    surface.after — The element as the consumer will see it: an invocation and output, a config block, a payload or a file excerpt.
    acceptanceCriteria.id — Your id; a plan's test line names it in its criterion.
    acceptanceCriteria.when — The action, citing a normative surface element verbatim.
    acceptanceCriteria.then — The observable outcome a test checks.
    acceptanceCriteria.refs — The ids of the requirements this criterion proves.
    planningNote.settled / open / constraints — What the plan takes as decided / what is left to the planner / what the plan must respect.
    docsPage.reader / example / why — Who reads the page / an example it shows / why no page is needed.

### cli: phax artifact schema plan — normative

Summary: The plan schema now says what each field holds and how it renders, such as a path written without backticks or a null `boundaryContracts`.

before:

    "boundaryContracts": { "anyOf": [{ "$ref": "#/$defs/NonEmptyString" }, { "type": "null" }] }

after:

    sourceSpec — The path of the spec this plan implements, or null without one; phax sets it from --spec.
    run.requiredCommands — The commands the phases need granted, as plain strings without backticks.
    run.gateProfile — The id of one gate profile that phax.json defines.
    preamble.summary — The prose under the plan's title.
    preamble.requiredCommandsNote — The note rendered after the required-commands list.
    preamble.technicalArbitrations — One sentence per arbitration the author settled; never an assignment reason.
    phases.id — phase-NN, two digits, in order.
    phases.planMarkdownAnchor — #phase-NN-<slug>, rendered as the heading's {#phase-NN-<slug>}.
    phases.plannedFilesToCreate / plannedFilesToEdit / optionalFilesToEdit — Repository paths the phase creates / edits / may edit, as plain strings without backticks.
    phases.mode — interactive for a phase kept open for human review, headless otherwise.
    phases.acceptance — null, or on an acceptance phase, the phase that makes its tests pass and the test files it writes.
    phases.boundaryContracts — The contracts the phase holds at a boundary; null when it crosses none, and the section is then omitted.
    testStrategy.guarantee — The one guarantee the test adds or changes.
    testStrategy.size — What the test touches: small is one process, medium one machine, large anything beyond.
    testStrategy.technique — How the inputs are chosen.
    testStrategy.oracle — What judges the result.
    testStrategy.loop — Which loop owns the test: acceptance, frozen until its passing phase, or in-phase, written with the code.
    testStrategy.criterion — The id of the source spec's criterion the line proves, or null.
    phases.verification / expectedHandoff — How the result is checked before handoff / what the phase leaves for the next one.
    phases.model / effort — The recommended model from the model catalog / the reasoning effort it runs at.

### cli: phax artifact schema spec, question and verdict fields (shared with plan) — normative

Summary: A question's options and a verdict's fields now explain themselves in both schemas: what an option abandons, what `advocate` holds, what `revised` lists.

before:

    "abandons": { "$ref": "#/$defs/NonEmptyString" }

after:

    options — Two or more ways to answer the question.
    options.label — The option, in a few words.
    options.abandons — The strongest thing choosing this option gives up: its dominant loss.
    recommendation — The id of the option the author recommends.
    rationale — Why the recommended option's loss is the acceptable one.
    arbitratedQuestions — The questions the operator decided, each with its verdict; phax artifact decide fills it.
    verdict.chosen — The id of the chosen option, or the reserved other.
    verdict.abandoned — The ids of the listed options not chosen.
    verdict.why — Why the option was chosen.
    verdict.advocate — The strongest case for an abandoned option, as its advocate would make it.
    verdict.principles — The ids of the doctrine list items the decision cites.
    verdict.reversibility — What going back on the decision costs.
    verdict.by — Who decided; phax sets it from the committing git identity.
    verdict.revised — The body sections the verdict changed; empty when none.
    history — The earlier verdicts on this question, oldest first.

### file: .claude/skills/phax-decide-spec/SKILL.md and phax-decide-plan/SKILL.md, section The verdict — indicative

Summary: A decide session reads the rules a verdict must follow and no longer reads a hand-drawn JSON copy of its shape.

before:

    ```json
    { "id": "Q1", "question": "…", "options": [ … ], "recommendation": "keep",
      "verdict": { "kind": "decided", "chosen": "keep", "abandoned": ["drop"],
        "reversibility": "cheap" | "costly" | "irreversible", … },
      "history": [] }
    ```
    - The cost of going back: `reversibility` is `cheap`, `costly` or `irreversible`.

after:

    A decided question moves to `arbitratedQuestions` unchanged and carries a `decided`
    verdict, in the shape its JSON Schema gives.

    - `chosen` is an option id or the reserved `other`; `abandoned` is exactly the other
      listed option ids, so every listed option when `chosen` is `other`.
    - `principles` lists ids that open list items in the loaded doctrine.
    - A verdict whose `chosen` departs from the recommendation revises the body it implies
      and names it in `revised`.
    - phax sets `by` and `at`; a value given there is overwritten.

### internal: the headless authoring prompt's output instructions — indicative

Summary: A headless session reads each rule once: the container rules and this session's facts in the output instructions, and every other rule in the contract.

before:

    - `other` is a reserved id, implicit on every question: never list an option with the id `other`, and never recommend it.
    …
    - Leave each technical arbitration you cannot settle as an open question in `preamble.openQuestions`, in the same shape as a spec's: `id`, `question`, `options` (each with `id`, `label` and `abandons`), `recommendation` naming one option id, and `rationale`. …

after:

    - Return ONLY a JSON object valid against the plan document JSON Schema below.
    - No code fences, no Markdown, no commentary before or after the JSON.
    - Write no files: phax renders the Markdown artifact from your JSON, writes it and commits it.
    - The JSON object is your final message.
    - Set `sourceSpec` to `docs/specs/…`.
    - Set `preamble.arbitratedQuestions` to `[]`: an authoring session arbitrates no question.

## 7. Non-goals

- The doctrines, which belong to the `default-doctrine-review` spec. The two changes touch different files and can land in either order.
- Changing what a spec or a plan holds, or what phax refuses.
- Having an interactive session answer in JSON, which would remove the Markdown layout.
- Sending the schema only once when a provider also receives it as an option.
- Adding descriptions to the other answer schemas (code review, compliance review, first reading, closing handoff, plan extraction).
- Changing `phax-review`'s list of severity, lens and escape values. Each value carries its own meaning there, and a test already keeps the list equal to the code-review schema.
- Rewriting the schema's root note that lists the checks its parser makes. It stays as the published schema's record of what it cannot express.

## 8. Acceptance criteria

### No session is told to write version

Given the current `phax-spec` and `phax-planning` contract skills, when phax builds the headless authoring prompt for a spec and for a plan, then neither prompt names `version` as a key to write. (refs §5.1, §5.6)

### The headless sections list no keys

Given the Headless authoring section of `phax-spec` and of `phax-planning`, when the skills test reads each section, then neither section holds a table or a list item that opens with a named key followed by its type or shape, and the spec section holds no key table. (refs §5.1)

### The schemas carry the descriptions

Given phax built with the change, when `phax artifact schema spec` and `phax artifact schema plan` print their schemas, then every field listed in the Surface section for that schema carries its description verbatim, and so do the question and verdict fields in both. (refs §5.2)

### Every kept rule reaches the session

Given the triage's list of rules that are kept (traceability, a recommendation that names one option, the reserved `other`, `abandoned` holding exactly the other options, an edited file that exists or that an earlier phase creates, the required commands, the security floor, assignment reasons, the order of a phase's keys, skill-file declarations, `arbitratedQuestions` left empty), when phax builds the headless authoring prompt of the matching kind, then each rule appears in the contract or in the output instructions. (refs §5.3)

### Container and reserved-id rules appear once

Given a headless spec prompt and a headless plan prompt, when the prompts are searched for the reserved-`other` rule, the no-files rule and the final-message rule, then each of those rules is stated exactly once in the contract and output instructions together. (refs §5.4)

### Interactive contract keeps its layout

Given the `phax-planning` contract skill, when phax builds the contract for an interactive session, then it holds the "Example well-formed phase" layout block, and the headless contract does not. (refs §5.5)

### A wrong named key fails the suite

Given a copy of `phax-planning` whose Headless authoring section adds the line `- \`version\`: \`1\`.`, when the drift test runs on it, then it fails and names `phax-planning` and `version`, while the shipped contract skills pass. (refs §5.6)

### The decide skills keep their rules without the JSON copy

Given the `phax-decide-spec` and `phax-decide-plan` contract skills, when the skills test reads their verdict section, then it holds no fenced JSON verdict example, and it still states that `abandoned` is exactly the other listed options and that phax sets `by` and `at`. (refs §5.1, §5.3)

### Documents are accepted and refused as before

Given the schemas corpus and every spec and plan sidecar in the repository, when phax decodes them after the change, and the schemas check compares the new JSON Schemas with the current ones, then every document gets the verdict it got before, and the schemas check finds the shapes equivalent. (refs §5.7)

### Saved documents are untouched

Given every spec and plan sidecar in the repository with its rendered Markdown, when phax re-renders each one after the change, then the sidecar and the Markdown are byte for byte what they were. (refs §5.8)

### No refusal comes from removed text

Given two spec briefs and two plan briefs authored with the change on each of Claude Code, Codex and Mistral Vibe, once, by hand, before the change is merged, when every refused answer and every plan that fails `phax plans lint` is read, then none of them comes from a shape, a meaning or a rule that the removed text stated and the prompt no longer states, and the result is written in the pull request. (refs §5.9)

## 9. Open questions

### q-interactive-meaning — Where does an interactive agent read what a field means?

- hand-kept — Keep "What a spec holds" and "What a plan holds" written by hand, as they are — abandons: A single source: the section prose and the field descriptions can drift apart in wording.
- generated-region — Generate a region of each contract from the schema's descriptions, held fresh the way the model catalog is — abandons: Prose written for someone who writes Markdown sections: the region speaks in JSON field paths that the Markdown never shows.

Recommendation: hand-kept — An interactive agent writes sections, not fields, and "What a spec holds" already explains sections in those terms. The drift that did harm was in key names, and the drift test now catches that. Two wordings of the same meaning is the smaller loss.

### q-stamp — Does adding or changing a field description move the format's `$schema` stamp?

- no-stamp — No. Descriptions are annotations, and the published schema at the current stamp is regenerated with them — abandons: Fixed bytes at a published URL: a reader who cached the current schema file sees its descriptions change under the same stamp.
- stamp-moves — Yes. Every description change is a new shape with its own stamp — abandons: Byte-for-byte saved documents and a shape history that tracks contract changes only: every newly written document gets a new stamp, and a frozen shape is added for a change that accepts and refuses nothing new.

Recommendation: no-stamp — The stamp names the release that last changed what a document may hold, and the schemas check already ignores descriptions when it compares shapes. Moving the stamp would break the byte-for-byte constraint for no change in verdicts.

### q-authoring-schema — Does an authoring session get a schema of its own, narrower than the saved document's?

- one-schema — Keep one schema for the answer and the file; the empty `arbitratedQuestions` stays a rule stated in the output instructions — abandons: Having the schema enforce the rule: a session still sees verdict fields it may never fill, and a breach costs a corrective resume instead of being refused by the provider's validation.
- narrow-schema — Publish an authoring-answer schema in which `arbitratedQuestions` can only be empty — abandons: One shape for the answer and the file: it adds a published format with its own stamp, and revise and decide sessions need their own choice of schema.

Recommendation: one-schema — The rule is stated once already, and the decoder enforces it. Nothing shows sessions breaking it. A new published format is a bigger change than what this spec is for, and it can follow if the comparison shows refusals on that rule.

## 9b. Arbitrated questions

None.

## 10. Implementation-planning note

Settled:

- Removing the `version` line from both contract skills can land first, alone, as a small fix.
- Triage of `phax-spec` Headless authoring. The key table and the "constrained shapes" list are shape and are removed. Their meanings go to descriptions. The container rules (JSON as the final message, no code fence, no files written, `arbitratedQuestions` set to `[]`) stay in the output instructions. The traceability checks stay in "Acceptance criteria and traceability". The reserved `other` stays in "What a spec holds". The paragraph on what the session delivers stays.
- Triage of `phax-planning` Headless authoring. The top-level and phase key lists are shape and are removed. The render notes (no backticks in paths, null `boundaryContracts` omits the section, `sourceSpec` and `completesSpec` set by phax) become descriptions. Three rules stay in the section: assignment reasons, the order of a phase's keys, and the skill-file declaration. The shape of an open question leaves the output instructions. The reserved `other` and the rule that approval waits for open questions go into the contract's body if it does not already state them.
- Triage of the decide skills: the JSON verdict example is removed. The bullets that state rules stay (`abandoned` exact, `principles` citable, `revised` on a departure, `by`/`at` overwritten), and the meaning bullets become descriptions in the question and verdict schemas.
- The output instructions keep the container rules and the facts of the session (slug, source spec path, `completesSpec`, criterion ids, configured providers, gate profiles). A rule that an interactive agent also needs lives in the contract and leaves the output instructions.
- The schema's root note on what the parser checks stays as it is.
- The check that nothing is lost is made once, by hand, before the change is merged, and is not part of the gate. It authors two spec briefs and two plan briefs on each of Claude Code, Codex and Mistral Vibe with the change, then reads every refused answer and every plan that fails `phax plans lint`. The change does not merge while one of them comes from a shape, a meaning or a rule that the removed text stated and the prompt no longer states. The result is written in the pull request. A count is not the measure: in the baseline, 35 of 290 answers were refused, so on a handful of briefs one refusal more or fewer is chance.

Left open:

- Which briefs the check uses: two spec briefs and two plan briefs, the same on every provider.
- The drift test's list of backticked words that are not keys (for example `other`, `null`, `cheap`), which the test keeps in the open and reviewers can see.
- Where the descriptions live in code: on each field, or on a shared field definition.

Constraints:

- No rule that phax enforces disappears from what a session reads: each one is in the contract, in the output instructions or in the schema.
- Saved documents stay byte for byte, and the schemas equivalence check must find every changed JSON Schema equivalent to the current one.
- The skills-test assertions that pin today's key lists ("`testStrategy`: an array of test lines", "{ guarantee, size, technique, oracle, loop, criterion }") are rewritten to check the schema's descriptions instead. The protected architecture guards are not touched.
- Skill text is edited under `write-docs`: a changed paragraph is rewritten whole.
- Mistral Vibe, which has no schema option, must be part of the check: there, phax's decoder and its one corrective resume are the only check.
- A described field renders its type and its description in place in the published schema, or keeps a shared definition whose name means something. A description on a shared named string such as `NonEmptyString` makes the generator write one numbered definition per field (`NonEmptyString_1`, `NonEmptyString_2`, …), which a reader cannot follow (checked on 2027-01-01 with `renderPublishedJsonSchema`). No `$ref` carries a `description` beside it, because some providers refuse that in their strict mode.

## 11. Docs page

Page: docs/structured-answers.md

Reader: An operator choosing which provider authors specs and plans, who wants to know where a session learns a document's format.

Example: A paragraph saying the JSON Schema is the only description of a spec's and a plan's shape, and that each field's meaning is its description, with: `phax artifact schema spec | jq '.properties.surface.items.properties.before.description'` printing "The element as it is today, quoted as it really is; null for a new element."
