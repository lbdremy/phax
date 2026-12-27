---
name: phax-spec
description: The contract for writing or reviewing a spec under docs/specs/ that the phax-planning skill will turn into a plan.md — the sections and what each holds, EARS requirements, the consumption surface, testable acceptance criteria, lifecycle and traceability, the security floor and the headless spec document. Follow it with the doctrine in force, .phax/doctrine/spec.md or the phax-spec-doctrine skill.
---

# phax spec contract

Use this skill when you are asked to write or review a **spec** — the artifact under
`docs/specs/` that captures _what_ a change must do and _why_, before any planning or code.

This skill is phax's **contract** for a spec: the rules phax enforces, whatever else you
follow. How to write a good spec is the **doctrine**.

<!-- BEGIN pointer -->
The project doctrine for writing a spec is `.phax/doctrine/spec.md`: when that file exists,
follow it; otherwise follow the `phax-spec-doctrine` skill. Where either contradicts this
contract, the contract applies.
<!-- END pointer -->

## Where the spec sits in the phax pipeline

```
spec (this skill)  →  plan.md (phax-planning)  →  phax plans lint  →  phax run (extraction + gates + reconciliation)
   what & why            how, decomposed            mechanical check        executable enforcement
```

A spec states the change's functional behavior and its consumption surface: what a consumer
sees and touches once the change ships (commands, config keys, endpoints, screens), which the
spec pins in its Surface section.

## Security floor

An option whose loss weakens a security boundary is always a question for the person: it stays
open even when only one option seems viable, and it is never a settled arbitration or a loss
accepted in silence.

What counts as a security loss:

- a command granted to a session;
- a wider write scope;
- a wider sandbox or network path;
- a process that runs outside the sandbox;
- a file an agent can edit that decides what another command runs;
- a credential or token within reach.

In a spec, such a question is one of the open questions, with its options and a
recommendation, and the Implementation-planning note never lists it as settled.

<!-- BEGIN layout -->
## Lifecycle

Every spec carries a `status` key in its YAML frontmatter block, drawn from a fixed
set. phax **enforces** it: the value must be one of these exact strings, and a
terminal status (`Abandoned`, `Completed`) must live under `docs/specs/archive/` —
status and location must agree, or validation fails.

```
Draft ──▶ Approved ──▶ Completed
  │           │
  └──▶ Abandoned ◀──┘
```

- **Draft** — under authoring; ambiguities still open; not yet eligible for planning.
- **Approved** — the human approval gate has passed: scope is bounded, requirements are
  unambiguous, acceptance criteria are testable. Only an Approved spec should be planned.
- **Abandoned** — dropped before it shipped (terminal). The file moves to
  `docs/specs/archive/`.
- **Completed** — consumed. The spec has produced a plan and tests; it moves to
  `docs/specs/archive/`.

Move status through its legal transitions with the `phax artifact` command group
(`phax artifact approve|abandon|complete <path>`) rather than hand-editing — it
validates the transition and, on a terminal one, moves the file into `archive/`
for you. Record the status in the frontmatter block and keep it accurate.

`phax artifact approve` also stamps an `approved: { date, baseline }` block into the
frontmatter and writes the spec's own record file, `docs/specs/approvals/<spec file name>.json`. Both are **written by phax,
never by hand** — treat them as machine state, not authored content. Re-approving an
already-**Approved** spec is legal and is the supported way to record an **in-place
revision**: it re-stamps the block and rewrites the record against the spec's current
content. Approve takes `--by operator` or `--by machine:<grant>` (required without a
terminal), and the record names the approver. `phax artifact reopen` returns an Approved
spec to Draft; its bound plans are named and left as they are. Because a plan can only be approved against a recorded, unmodified spec, a plan
whose `Source-Spec` is Approved but **unrecorded** (no record file under `docs/specs/approvals/`) or
**edited since** its approval fails plan approval with exit 12 — re-approve the spec first.
`phax artifact status <spec>` reports the approval date, baseline, and whether the spec has
been edited since.

**Approval needs an empty `## 9. Open questions` section.** `phax artifact approve` refuses
(exit 12) while a question is open, headless or hand-authored, and names `phax artifact decide`;
a hand-authored §9 that does not follow the §9 format is refused too. `phax artifact
decide <spec>` answers the open questions with the operator and moves them to `## 9b`.

## File and naming convention

- One feature = one spec file: `docs/specs/<YYMMDDHHMM>-<slug>.md` — a ten-digit stamp
  (the creation minute in UTC, two zero-padded digits per field) and a slug
  (`[a-z0-9]+(-[a-z0-9]+)*`). The plan it produces mirrors the **slug**, never the
  stamp: `docs/plans/<YYMMDDHHMM>-<slug>-plan.md`, stamped at its own creation.
- Never compute the stamp yourself. Create the file with
  `phax artifact new spec <slug>` — it names the file from the clock and writes the
  frontmatter block; you fill in the body. Every artifact command refuses a
  file whose name is off-grammar.
<!-- END layout -->

## What a spec holds

A spec has a title, then these sections, in this order:

- **§1 Context** — the situation today: what exists, and what a reader needs to know to
  understand the change.
- **§2 Problem** — what is wrong or missing, and why the current state is unacceptable.
- **§3 Product goal** — the change, stated as the outcome it brings, closed by a guiding rule:
  the one sentence a reader can hold the whole spec against.
- **§4 Terminology** — each domain term the spec uses, with its definition.
- **§5 Functional requirements** — the behavioral contract: each requirement is one EARS
  statement under a title.
- **§6 Surface** — the consumption interface of the change, element by element.
- **§7 Non-goals** — what is explicitly not in scope.
- **§8 Acceptance criteria** — testable Given/When/Then criteria, each tracing back to the
  requirements it proves.
- **§9 Open questions** — the ambiguities the author could not resolve: each a question with
  two or more options, each option naming what choosing it abandons, and a recommendation
  naming one option, with its rationale.
- **§9b Arbitrated questions** — the questions that have been decided, each with its decision.
- **§10 Implementation-planning note** — the handoff to the planner: what is settled, what is
  deliberately left open, and any constraint the plan must respect.
- **§11 Docs page** — the documentation page the change writes or updates, its reader and an
  example, or why the change needs none.

`other` is a reserved option id, implicit on every question: never list an option with the id
`other`, and never recommend it. A decision may choose it.

<!-- BEGIN layout -->
## Canonical spec structure

Start every hand-authored spec with this frontmatter block, then the numbered sections. This is
the shape phax specs converge on; follow it so specs stop drifting. The four authored keys are
exact — an unknown or missing one fails validation. `approved` is the one optional key: it is
written by phax on approval (see Lifecycle), never authored by hand — omit it until the spec
is first approved.

```markdown
---
status: Draft | Approved | Abandoned | Completed
date: YYYY-MM-DD
audience: implementation planning with <agent>
scope: functional behavior and consumption surface
approved:                 # written by phax on approval, never by hand; absent until approved
  date: YYYY-MM-DD
  baseline: <short-sha>
---

# <Title>

## 1. Context

<The situation today.>

## 2. Problem

<What is wrong or missing, and why.>

## 3. Product goal

<The change, stated as outcome. Close with the guiding rule as a blockquote.>

> <One-sentence guiding rule.>

## 4. Terminology

<Each term and its definition.>

## 5. Functional requirements

<Numbered subsections (§5.1, §5.2, …), each an EARS requirement.>

### 5.1 <Requirement title>

<EARS requirement, e.g.> WHEN the user submits an invalid config THE system SHALL reject it
with an actionable message naming the offending field.

## 6. Surface

<One subsection per element, marked normative or indicative.>

### <kind>: <name> — normative | indicative

Summary: <one sentence: what the consumer can now do or sees differently>

    <the element's block: the invocation, config or payload, as the consumer sees it>

## 7. Non-goals

<What is explicitly NOT in scope.>

## 8. Acceptance criteria

<One subsection per criterion, Given/When/Then, citing the §5 requirements it proves.>

### <Criterion name>

Given <precondition>, when <action>, then <observable outcome>. (refs §5.1)

## 9. Open questions

<Each question in the §9 format (below), or `None.` when there are none.>

## 9b. Arbitrated questions

<Questions that have been decided, each with its Decision block, or `None.`.>

## 10. Implementation-planning note

<What is settled, what is deliberately left open, and the constraints the plan must respect.>

## 11. Docs page

<The page the change writes or updates, its reader and an example, or why there is none.>
```

Group related EARS requirements under a titled `### 5.N` subsection.

In a hand-authored spec the `Summary:` line under a §6 element heading is guidance phax does
not check; the headless sidecar's `summary` is what phax requires.

### The §9 format

A hand-authored spec writes its questions so phax can read them: `phax artifact status` counts
them, and prints the first line that departs from the format when it cannot. Both sections
are h2 headings, and a section ends at the next numbered h2 (`## 10. …`): any other h2 or
heading inside it departs. `None.` alone is an empty section.

```markdown
### <id> — <question>

- <option id> — <label> — abandons: <the strongest thing this option gives up>
- <option id> — <label> — abandons: <the strongest thing this option gives up>

Recommendation: <option id> — <rationale>
```

Ids are runs of characters without whitespace.
Give every option an id: `phax artifact decide` records a verdict by option id, and a
hand-authored §9 without them departs from the format.
The `Recommendation:` and `Decision:` lines name one of the question's own option ids.
An arbitrated question under `## 9b. Arbitrated questions` has the same block, then its
decision:

```markdown
Decision: <option id> — by operator (<name>), <YYYY-MM-DD>
Why: <why>
```

A decision that was lifted from an older spec reads `Decision: <option id> — lifted, unattributed,
<date>`. Earlier decisions follow as `Earlier decision: …` lines, and the decision log is
`## 12. Decision log`, which phax does not read back. A `Decision:` block in `## 9. Open questions`,
an arbitrated question without one, or a bold `**Q2 — …**` heading departs from the format.
<!-- END layout -->

## EARS — required for every functional requirement

Every requirement in §5 must follow one of the five EARS (Easy Approach to Requirements
Syntax) patterns: one trigger, one behavior.

| Pattern          | Template                           | Example                                                               |
| ---------------- | ---------------------------------- | --------------------------------------------------------------------- |
| Ubiquitous       | The system **shall** …             | The system **shall** record the applied security posture per phase.   |
| Event-driven     | **WHEN** … **THE system SHALL** …  | **WHEN** a gate fails THE system SHALL open a same-session fix loop.  |
| State-driven     | **WHILE** … **THE system SHALL** … | **WHILE** a run is rate-limited THE system SHALL show the reset time. |
| Unwanted         | **IF** … **THEN** …                | **IF** a required command is unallowed THEN the preflight SHALL fail. |
| Optional feature | **WHERE** … **THE system SHALL** … | **WHERE** publish is enabled THE system SHALL open a pull request.    |

Rules:

- One requirement = one EARS sentence. If you need "and also", split it into two requirements.
- The subject is the system (phax) or a named component — never "we" or "the developer".

## Surface — the consumption contract

**Surface** is the consumption interface of the change: everything a consumer can see or
touch once it ships. Each §6 element names its kind and its name, and shows the element as the
consumer meets it.

- **Mark every element normative or indicative.** Normative: the exact name/shape is the
  contract — acceptance criteria cite it verbatim (``when `phax publish` runs…``, not "when
  publish is invoked") and tests verify it as written. Indicative: the intent binds but the
  planner may adjust the final name/shape.

### The summary of each element

Every surface element carries a `summary`: one sentence, in the consumer's words, saying what
the consumer can now do or sees differently. It never says where the change lives and never
how it is built. It is one line. The consumer depends on the kind: for `cli:` and `config:`
it is the operator, for `file:` and `api:` a reading tool or person, for `package:` a
dependent package, for `internal:` the phax code or agent that relies on it.

Good: Running `phax validate` checks each assignment bound against the routing catalog.
Bad: Adds a bounds check to the validate command's config loader.

**Users read `summary`, `before` and `after` in the release notes**, which print the summary,
then `after` and `before` as examples. So `summary` is one user-facing sentence starting with
a capital letter, and `before` / `after` are short real examples (about 20 lines at most): the
command and its output, or a file excerpt. Keep implementer notes out of them: no
indicative/normative remarks (that is `binding`'s job), no § references, no criterion or
question ids. A `$schema` URL names the release that ships the change.

An element lifted by `phax artifact migrate-documents` carries the placeholder
`(summary to write — lifted by phax artifact migrate-documents)`. The author replaces it with
the same sentence in the sidecar and on the §6 `Summary:` line, and `phax artifact approve`
and `complete` refuse the spec until they do.

## Acceptance criteria and traceability

Acceptance criteria are the contract made executable. Treat them as the **specification of the
E2E tests** the plan will write.

- Write each criterion in **Given / When / Then** form.
- Every criterion **traces back** to a §5 requirement with a `(refs §5.N)` citation. Every §5
  requirement is referenced by at least one acceptance criterion.
- A criterion id cannot be `acceptance` or `in-phase` (the test-line loop words) nor the
  retired `oracle`: a plan's test line names the criterion in the same position, and
  `phax plans lint`, extraction and the plan-document schema refuse such an id.
- The plan that consumes this spec **cites these criteria and §5 requirements** in its phases
  (`refs spec §5.2, AC "…"`), and the agents turn the criteria into E2E tests.

## Headless authoring

When the session is spawned by `phax artifact new spec <slug> --headless --brief <file|->`, or
revises a headless spec under `phax artifact revise`, the deliverable is the **spec document**
— a JSON object — and phax renders it deterministically to the sections above, writes the `.md`
with its JSON sidecar beside it, and commits both. The rules of this contract do not change;
only the container does.

- **The JSON object is your final message**, alone: no code fence, no commentary before or
  after it. The prompt carries the authoritative JSON Schema; `phax artifact schema spec`
  prints the same schema.
- **Write no files.** phax writes, renders and commits; a file you write is not the artifact.
- **Every key is required.** An empty section is an empty array or an explicit variant
  (`before: null`, `docsPage.kind: "none"`), never a missing key. Unknown keys are rejected.
- **Plain text, not Markdown structure.** Headings, numbering, `refs §` citations and the
  `None.` placeholders are rendered by phax.

Top-level keys, with the section each renders to:

| Key                  | Shape                                                        | Renders to                               |
| -------------------- | ------------------------------------------------------------ | ---------------------------------------- |
| `version`, `kind`    | `1`, `"spec"`                                                | —                                        |
| `title`              | string                                                       | `# <Title>`                              |
| `ground`             | `[{ path, note }]` — files you read to write §1              | §1, a "Ground read:" list                |
| `context`            | string                                                       | §1 Context                               |
| `problem`            | string                                                       | §2 Problem                               |
| `productGoal`        | `{ statement, guidingRule }`                                 | §3, the rule as a blockquote             |
| `terminology`        | `[{ term, definition }]`                                     | §4 Terminology                           |
| `requirements`       | non-empty `[{ id, title, pattern, statement }]`              | §5, one `### 5.N` per requirement        |
| `surface`            | `[{ surface, summary, binding, before, after }]`             | §6 Surface                               |
| `nonGoals`           | `[string]`                                                   | §7 Non-goals                             |
| `acceptanceCriteria` | non-empty `[{ id, name, given, when, then, refs }]`          | §8, "Given …, when …, then …" + refs     |
| `openQuestions`      | `[{ id, question, options, recommendation, rationale }]`     | §9 Open questions                        |
| `arbitratedQuestions`| `[]` — required, and must be empty                           | §9b Arbitrated questions                 |
| `planningNote`       | `{ settled, open, constraints }` — three string arrays       | §10 Implementation-planning note         |
| `docsPage`           | `{ kind: "page", page, reader, example }` or `{ kind: "none", why }` | §11 Docs page                    |

The constrained shapes:

- **`pattern`** — the requirement's EARS pattern: `"ubiquitous"`, `"event"`, `"state"`,
  `"unwanted"` or `"optional"` (see EARS above). `statement` is the full EARS sentence.
- **`surface`** — the element's kind and name, prefixed by one of `cli: `, `config: `,
  `file: `, `api: `, `package: `, `internal: ` (e.g. `"cli: phax artifact schema"`).
- **`summary`** — one sentence, in the consumer's words: what whoever consumes this element
  can now do or sees differently. Never where the change lives, never how it is built. One
  line, no line break; phax refuses a missing, empty or multi-line summary. See the Surface
  section.
- **`binding`** — `"normative"` or `"indicative"` (see Surface above).
- **`before` / `after`** — the materialized element: `after` is the invocation, block or
  payload the consumer sees; `before` is its current form, or `null` for a new element.
- **Open questions** — each has two or more `options` of `{ id, label, abandons }`
  (`abandons` is the strongest thing choosing the option gives up), and `recommendation` is the
  `id` of one of them, argued in `rationale`, never the reserved `other`.
- **`arbitratedQuestions`** — required and always `[]`: an authoring session leaves every
  question open, and a non-empty array is refused as an invalid document. Each question renders
  under its id, with option ids on its bullets and its recommendation.

Traceability is checked when phax decodes the document, and the first violation rejects it:
requirement, question and per-question option ids are unique; every acceptance criterion's
`refs` names existing requirement `id`s; every requirement is referenced by at least one
criterion; every `recommendation` names one of its question's options. Requirement ids are
yours to choose — phax numbers the §5 headings by position and rewrites refs to match.

<!-- BEGIN layout -->
## Example well-formed slice

```markdown
---
status: Approved
date: 2026-06-12
audience: implementation planning with Claude Code
scope: functional behavior and consumption surface
---

# Push Branch and Create Pull Request

## 3. Product goal

phax must be able to publish a finished run: push the run's branch and open a pull request
whose body is the run review handoff, so review happens on GitHub, not in the terminal.

> phax never publishes a run that has not passed its gates.

## 5. Functional requirements

### 5.1 Publish gating

WHEN a run has completed with all gates green THE system SHALL make the run eligible to publish.

### 5.2 Pull request creation

WHERE publishing is enabled THE system SHALL push the run branch and open a pull request whose
body is the run review handoff.

### 5.3 Idempotency

IF a pull request already exists for the run branch THEN the system SHALL update it rather than
open a duplicate.

## 6. Surface

New command (normative):

    phax publish <run-id>

Refusal, on a red gate (exit code and named gate normative; wording indicative):

    ✗ publish refused: gate "test" is red
    $? = 1

`phax.json`, before → after (key spelling indicative; presence of an enable switch normative
per §5.2 WHERE clause):

    "publish": { "auto": false }          →    "publish": { "auto": true }

Pull request: body is the run review handoff (normative); title format indicative.

## 8. Acceptance criteria

### Gates gate publishing

Given a run with a red gate, when `phax publish <run-id>` runs, then it exits non-zero and
names the failing gate. (refs §5.1)

### PR carries the handoff

Given a completed green run with publishing enabled, when `phax publish <run-id>` runs, then
a pull request exists whose body is the run review handoff. (refs §5.2)

### Re-publish is idempotent

Given a run already published, when `phax publish <run-id>` runs again, then the existing
pull request is updated and no duplicate is created. (refs §5.3)
```
<!-- END layout -->
