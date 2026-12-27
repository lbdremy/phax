---
name: phax-planning
description: The contract for writing or reviewing a plan.md that `phax run` extracts and `phax plans lint` checks, or the plan document of a headless session — what a plan holds, planned files and their reconciliation, skill files, acceptance and interactive phases, test lines, assignment bounds, the model catalog, the gate profile, required commands, the security floor and the headless plan document. Follow it with the doctrine in force, .phax/doctrine/plan.md or the phax-planning-doctrine skill.
---

# phax planning contract

Use this skill when you are asked to write or review a `plan.md` that
`phax run` will extract and `phax plans lint` will check.

This skill is phax's **contract** for a plan: the rules phax enforces, whatever else you
follow. How to plan well is the **doctrine**.

<!-- BEGIN pointer -->
The project doctrine for writing a plan is `.phax/doctrine/plan.md`: when that file exists,
follow it; otherwise follow the `phax-planning-doctrine` skill. Where either contradicts this
contract, the contract applies.
<!-- END pointer -->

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

A security loss is anything that lets an agent, or a process it starts, do more than it could
before; a config key naming a command is one such file. In a plan, such a question is one of
the plan's open questions, with its options and a recommendation, even when you would recommend
the loss: it never appears among the technical arbitrations as a loss accepted. Headless, it
goes in `preamble.openQuestions`, never in `preamble.technicalArbitrations`, and approval then
waits for the operator's decision. In the option's `abandons`, say what an agent could do with
the loss, not only which mechanism changes. For example: "the session can edit
`phax.local.json` and then run any command through the granted one", not "the granted command
is not sandboxed".

<!-- BEGIN layout -->
## What phax expects

`phax run` performs the extraction, turning your `plan.md` into `phax-plan.json`
in two stages:

1. **Deterministic first.** phax parses the Markdown structure directly (an
   mdast tree) and pulls out every required field. This is instant, free, and
   reproducible — no model call. It succeeds only when the plan follows the
   exact structure this skill describes: the `## phase-NN — <Title> {#anchor}`
   headings, the `**Recommended model:**` / `**Recommended effort:**` lines, the
   three planned-file sections, and the commit subsections. Authoring plans to
   this shape is what keeps extraction on the fast path.
2. **LLM fallback.** If the deterministic parse fails for any reason (a missing
   section, a malformed heading, prose where a list was expected), phax falls
   back to passing your `plan.md` to Claude Code with the `phax-plan.json` JSON
   Schema and asking it to return only structured JSON. A warning records why
   the deterministic path was skipped, so a plan that silently drops off the
   fast path is visible.

Either way, extraction succeeds only when every required field is present and
unambiguous, and it fails loudly when required data is missing — it never
guesses.

## Lint before you run

`phax plans lint <plan>` reports every mechanical defect of a plan before a run
touches it — read-only, and model-free, so it never falls back to the extraction
model. Nine checks: **structure** (every field the deterministic parse requires,
reported in full rather than stopping at the first, plus an error for a phase
number missing from phase-01 … phase-NN, such as phase-02 in a plan with phase-01
and phase-03), **files** (the planned
create/edit lists walked in phase order against the working tree — an edit of a
file no earlier phase creates, or a create of a file that already exists, is an
error), **gate-profile** (a declared gate profile that `phax.json` does not define is an
error naming every defined profile; a missing or doubled declaration is a **structure**
error), **commands** (the plan's required commands against `security.agentCommands` and the
declared profile's steps; skipped when that profile is undefined), **models** (each phase's model/effort against the routing
catalog, each declared assignment bound against the catalog, each phase against the bound that governs it or the policy default, and a line still using the old reason label, which is now `**Assignment reason:**`), **interactive**
and **acceptance** (a malformed `**Mode:**` or acceptance line; the interactive-phase rules below: placement, and no planned file to create or edit; and the acceptance-phase rules below, including an acceptance phase with no `acceptance` provider configured and an interactive phase in an acceptance role; one inside a pair is allowed), **tests** (a test line off the format, an acceptance-loop line on a phase that is not an acceptance phase, an acceptance phase with no acceptance-loop line and a criterion id the source spec does not have are errors; a criterion no phase covers, and a source spec with no readable criterion ids, are warnings; a phase with no line is not flagged), and **advisory** (when `phax.json` registers a `planAuditor`, every
finding it returns about the plan's shape — one warning per phase it names). It
exits 1 when any finding is an error; advisory findings are always warnings, so
they never fail the lint — treat them as planning advice. With no auditor
registered, or on a plan the deterministic parser cannot read, there are no
advisory findings. A `Draft` plan lints like any other — run it while drafting,
not only before approval. The run preflight (`phax run`, `phax resume`) also
refuses, with exit 11, a phase whose section it cannot locate in plan.md; a phase
is located by its `## phase-NN` id heading or by its `{#anchor}`. It refuses the same
`models`, `interactive` and `acceptance` errors with exit 11: a departure from a bound
without a reason, an invalid bound, or a part bound the architecture provider does not
resolve (provider missing or failing, or the part gone) stops `phax run` before the run is
named and `phax resume` before its next phase starts ("Assignment preflight failed"), and
`phax plans lint` shows the same findings first. Extraction refuses a plan with a departing test line
before any model call, naming the line and `phax plans lint`. To see a plan's shape before you approve
or run it, `phax plans overview <plan>` lays it out phase by phase, with its planned files in the
architecture's parts and its criterion coverage.
<!-- END layout -->

## Run title and short name

A plan's title is the run title, and the extraction derives both run-level fields from it:

- `run.title` — the title verbatim.
- `run.shortName` — the same text slugified (lowercase, hyphen-separated). The
  short name is the run's identity: it names the run folder and the Git branch
  (`phax/<shortName>`).

<!-- BEGIN layout -->
In a `plan.md`, the title is the plan's single top-level `# ` heading. Write exactly one `# `
heading per plan. Do not add a separate name or namespace field; the top-level heading is the
sole source of the run's identity.

## Plan frontmatter block

Create a repo-tracked plan with
`phax artifact new plan <slug> --spec <spec path> --last|--not-last`
(omit all three when there is no source spec; both flags are refused without `--spec`): it names the file
`docs/plans/<YYMMDDHHMM>-<slug>-plan.md` from the clock — the slug must equal the
source spec's slug, which `phax plans lint` checks — and writes the frontmatter
block; you fill in the body. Never compute the stamp yourself.

Every plan carries a YAML frontmatter block at offset 0, before the `# ` title:

```markdown
---
status: Approved
source-spec: docs/specs/<YYMMDDHHMM>-<slug>.md
completes-spec: false
---
```

- **`status`** — the plan's lifecycle status, one of `Draft`, `Approved`,
  `Stale`, `Abandoned`, `Completed`. phax **enforces the run gate: only an
  `Approved` plan can run** — `phax run` refuses any other status (naming the
  remedy) before extraction. Approve a repo-tracked plan with
  `phax artifact approve docs/plans/<YYMMDDHHMM>-<slug>-plan.md`; for a loose `plan.md`, set
  the key by hand. `approve` takes `--by operator` or `--by machine:<grant>`, required
  without a terminal. `phax artifact reopen` moves an `Approved` or `Stale` plan back to
  `Draft`. Extraction is never gated, so a `Draft` still extracts for preview.
- **`source-spec`** — the spec this plan implements
  (`docs/specs/<YYMMDDHHMM>-<slug>.md`), or `null` when there is no source spec. It is the
  lineage anchor for staleness tracking.
- **`completes-spec`** — `true` when this plan is its spec's last and its run completes
  the spec, `false` when more plans of the spec follow. Required when `source-spec` names
  a spec; absent (refused) when it is `null`. Every plan of a spec except the last says
  `false`. The chain gate still applies on top of `true`. The value is fingerprinted, so
  changing it on an Approved plan makes the plan stale. `--last` writes `true`,
  `--not-last` writes `false`.
- **`approved`** — optional; a mapping with `date` and `baseline` written by
  `phax artifact approve` when it stamps the approval. Absent on a plan that has
  never been approved; `reopen` clears it.

This block is frontmatter, not preamble prose. It is **not** extracted into
`phax-plan.json` — it governs the run gate and lineage, not phase structure — but
the extractor skips the block before parsing the plan body, so keep it present
and accurate on every plan.
<!-- END layout -->

## What a plan holds

A plan has a title, a preamble, then its phases, in this order. The preamble holds:

- **Summary** — the prose under the title.
- **Gate profile** — the one gate profile of `phax.json` that verifies the whole run (see
  [Gate profile declaration](#gate-profile-declaration)).
- **Required commands** — the commands the run needs the agent to be able to run, then a note
  (see [Required commands declaration](#required-commands-declaration)).
- **Technical arbitrations** — each arbitration the plan settled, in one or two lines: the
  decision and the loss knowingly accepted. None when the plan required no arbitration.
- **Open questions** — each arbitration the plan cannot settle (see
  [Questions and arbitrations](#questions-and-arbitrations)).

Each phase holds:

- its **id**, `phase-NN` with `NN` zero-padded to two digits, numbered from `phase-01` without
  gaps; its **title**; and its **anchor**, `phase-NN-<slug>`, whose slug uses only lowercase
  letters and hyphens;
- its **model** and **effort**, and an **assignment reason** only when it departs from its
  assignment (see [Assignment bounds](#assignment-bounds));
- its **mode**: interactive only on a phase meant for a person's review, headless on every
  other (see [Interactive phases](#interactive-phases));
- its **acceptance** role, or none (see [Acceptance phases](#acceptance-phases));
- **Objective** — one short paragraph: the user- or system-visible capability this phase adds.
- **Detailed instructions** — what to implement, in enough detail for the chosen model and
  effort to succeed.
- **Planned files to create**, **Planned files to edit** and **Optional files that may be
  edited** — required, even when empty (see
  [Planned files](#end-of-phase-file-reconciliation)).
- **Boundary contracts** — the consumer/producer contracts this phase crosses; none for a
  phase that crosses no boundary.
- **Test strategy** — its test lines (see [Test strategy](#test-strategy)).
- **Implementation order** — the recommended order of the phase's work.
- **Excluded scope** — what is explicitly not in this phase.
- **Verification** — what proves this phase beyond the declared gate profile; never the
  profile's name.
- **Expected handoff content** — what the executing agent must record in its handoff,
  including an explanation for any file-plan deviation phax flags.
- **Commit subject** and **Commit body** — a single-line subject and a body explaining the
  change. phax commits the phase with them.

<!-- BEGIN layout -->
## Per-phase field set

Each phase section must contain all of the following. Fields marked **extracted**
are pulled by the extraction into `phax-plan.json`; the rest are
informational for the executing agent.

| Field                    | Location in section                                     | Extracted? |
| ------------------------ | ------------------------------------------------------- | ---------- |
| `id`                     | Derived from the heading (`phase-01` → `"phase-01"`)    | yes        |
| `title`                  | Section heading after the dash                          | yes        |
| `model`                  | `**Recommended model:** <model-id>` line                | yes        |
| `effort`                 | `**Recommended effort:** low\|medium\|high` line        | yes        |
| Assignment reason        | `**Assignment reason:** <reason>` line under the effort line, only on a phase that departs from its governing bound or the default | no         |
| `mode`                   | `**Mode:** interactive` line in the header paragraph, after the model, effort and Assignment reason lines; absent means `headless` | yes        |
| `acceptance`             | `**Acceptance phase:**` and `**Acceptance test files:**` lines in the header paragraph, after the model, effort and Assignment reason lines; absent means `null` | yes        |
| `planMarkdownAnchor`     | `{#phase-NN-<slug>}` in the heading line                | yes        |
| `plannedFilesToCreate`   | `### Planned files to create` list                      | yes        |
| `plannedFilesToEdit`     | `### Planned files to edit` list                        | yes        |
| `optionalFilesToEdit`    | `### Optional files that may be edited` list            | yes        |
| `commit.subject`         | `### Commit subject` subsection                         | yes        |
| `commit.body`            | `### Commit body` subsection                            | yes        |
| Objective                | Opening paragraph of the phase section                  | no         |
| Detailed instructions    | `### Detailed instructions` bullet list                 | no         |
| Boundary contracts       | `### Boundary contracts` subsection                     | no         |
| Test strategy            | `### Test strategy` subsection (`testLines`)            | no         |
| Implementation order     | `### Implementation order` subsection                   | no         |
| Excluded scope           | `### Excluded scope` list                               | no         |
| Verification             | `### Verification` (what proves the phase beyond the declared gate profile; never the profile's name) | no         |
| Expected handoff content | `### Expected handoff content`                          | no         |

The run-level field `requiredCommands` (extracted from `## Required commands` in
the plan preamble) is **not** per-phase — it applies to the whole run. See
[Required commands declaration](#required-commands-declaration).

`mode` and `acceptance` are read by phax from the header lines, never by the extraction model.
An acceptance phase runs when an `acceptance` provider is configured (see
[Acceptance phases](#acceptance-phases)). An interactive phase stops the run for a person's review
(see [Interactive phases](#interactive-phases)); a plan writes a `**Mode:** interactive`
line only on such a phase, and no `**Mode:**` line on any other.

The three planned-file arrays are **required**: the section must be present even
when it is empty (write `- (none)` for an empty list). The extraction pulls
all three into `phax-plan.json`, where they back the end-of-phase file
reconciliation.

## Phase section structure

```markdown
## phase-NN — <Title> {#phase-NN-<slug>}

**Recommended model:** <model-id>
**Recommended effort:** low | medium | high
**Assignment reason:** <why this phase leaves its governing bound or the default — omit the line when it conforms>

<Objective — one short paragraph: the user- or system-visible capability this
phase adds.>

### Detailed instructions

- <what to implement, in enough detail for the chosen model/effort to succeed>

### Planned files to create

- <repo-relative path you expect to NOT exist before the phase>

### Planned files to edit

- <repo-relative path you expect to modify>

### Optional files that may be edited

- <repo-relative path that may need a touch depending on implementation>

### Boundary contracts

<consumer/producer contracts this phase crosses; omit if it crosses none>

### Test strategy

- <guarantee> — <size> · <technique> · <oracle> · <acceptance | in-phase>[ · <acceptance criterion id>]

### Implementation order

<recommended order, usually core-to-surface>

### Excluded scope

- <what is explicitly NOT in this phase>

### Verification

<what proves this phase beyond the declared gate profile — never the profile's name>

### Expected handoff content

<what the agent must record in phase-handoff.md, including an explanation for
any file-plan deviation phax flags>

### Commit subject

<single-line conventional-commit subject>

### Commit body

<commit body explaining the change>
```

## Heading format

```
## phase-NN — <Title>  {#phase-NN-<slug>}
```

- `NN` is zero-padded to two digits.
- `<slug>` uses only lowercase letters and hyphens.
- The anchor must be on the same line as the heading.
- The extraction derives `id` as `"phase-NN"` (e.g. `"phase-01"`, matching
  `/^phase-\d{2}$/`) and `planMarkdownAnchor` from this line, and errors without
  the anchor.
<!-- END layout -->

## Planned files and end-of-phase reconciliation {#end-of-phase-file-reconciliation}

Each phase declares the files it expects to touch. After a phase commits, phax compares the
files it actually changed (`git diff --name-status HEAD^ HEAD` in the phase worktree) against
the phase's `plannedFilesToCreate`, `plannedFilesToEdit`, and `optionalFilesToEdit`, and
writes a reconciliation report into the phase folder. phax computes this
deterministically — the agent does not author it. Touching a file from the
optional list is never flagged. Anything else that diverges — a planned file left
untouched, or an unplanned file created or edited — is a deviation the executing
agent must explain in `phase-handoff.md`.

- List every file you expect the phase to create or edit.
- The optional list holds the files that may need a touch depending on
  implementation details (test factories, barrel/`index` files, route tables).
- Tests are files — list them in the create/edit sections too.
- Do not list files you only read. Reconciliation is about writes.
- `phax plans lint` walks the create and edit lists in phase order against the working tree:
  a file to create does not exist before its phase, and a file to edit exists or an earlier
  phase creates it.
- Write each path in canonical form: repository-relative with `/` separators, no `./`, empty, `.` or `..` segment, no leading or trailing `/` and no backslash (`src/widget.ts`). phax rewrites another spelling it reads from a plan.md, refuses it in a plan document, and refuses everywhere a path that is empty, absolute, leaves the repository, names a directory or contains a backslash.

The planned files to create and edit (not the optional list) also leave phax as
facts. A gate step that declares `"input": "gate-request"` receives every phase's
planned files on stdin, and so does a brief provider. A report step can then
let a finding pass in this phase when a later phase plans to touch its file. A
phase's brief covers that phase's planned files. So, when a later phase is meant to
finish what an earlier one starts, list the shared file in the later phase's
create or edit section, not under optional. Otherwise a report-step gate sees
nothing still to come, and fails the earlier phase.

### Editing skill files

Claude Code protects `.claude/`, so a secure phase can write a `.claude/skills/...` file
only when that exact file is listed in the phase's planned-file sections. Declare every
skill file the phase writes, including new files such as `references/*.md`; undeclared
siblings, glob paths, and other `.claude/` paths stay denied. A plan that declares skill
files must be run with `phax run --allow-skill-edits`, or the preflight refuses it (see
`docs/security.md`).

## Acceptance phases

An acceptance phase writes the tests that a later phase passes; a configured `acceptance`
provider judges both gates.

- **Declare one only when an `acceptance` provider is configured.** The headless authoring
  prompt says so; otherwise check `acceptance` in phax.json and its overlays by hand. Without a
  provider, keep tests and code in one phase: `phax plans lint` reports an `acceptance` error
  and exits 1, and `phax run` and `phax resume` refuse the plan with exit 11.
- **Each acceptance test file is one of its phase's planned files** to create or edit: the
  acceptance test files are a subset of the acceptance phase's planned files. The phase may
  plan stubs that are not acceptance test files.
- **The acceptance phase marks its tests.** Every test it adds or modifies carries the test
  runner's expected-failure marker, so the test command stays green; it may delete tests.
- **The passing phase** (the next phase, or the one named) removes the markers and writes
  the code. Removing the markers is its only change to the acceptance test files.
- **No phase in between** plans an acceptance test file, an interactive phase may sit in between and
  never takes an acceptance role, and one phase passes one acceptance phase.
- **Acceptance tests are frozen once committed.** The passing phase cannot adjust one it
  disagrees with; the run pauses instead.

<!-- BEGIN layout -->
In a `plan.md`, **two header lines** sit after the model, effort and Assignment reason lines of
the acceptance phase: `**Acceptance phase:** yes` (the next phase passes it) or
`**Acceptance phase:** passed by phase-NN`, then `**Acceptance test files:** <paths>`.
<!-- END layout -->

## Interactive phases

An interactive phase stops the run after the phase so a person can review the work and
correct the pattern before later phases repeat it. `phax run` sets the phase up, runs one
read-only first turn, then stops in `awaiting_review` (exit 13); `phax resume` closes the stop
with the gate and a commit of the person's correction.

- **It plans no file to create or edit.** Its optional files name what the person may touch.
  Lint reports a planned file to create or edit as an error.
- **Placement.** It is never the first phase (no earlier phase has set a pattern), never the
  last (the final phase is already kept open for review), and never directly follows another
  interactive phase.
- **Bounds.** It is held to the assignment bounds through its optional files, like any phase.
- **Acceptance tests.** It may sit inside an acceptance pair, where a person reviews the acceptance tests before
  they are passed and phax judges them again, and it never takes an acceptance role.
- **The operator may hold any other phase** at run time with `phax run --hold`.

<!-- BEGIN layout -->
In a `plan.md`, **one header line**, `**Mode:** interactive`, sits after the model, effort and
Assignment reason lines of the phase.
<!-- END layout -->

## Test strategy

A phase's `### Test strategy` is data. phax reads each line into a test line (`testLines` in
`phax-plan.json`), `phax plans lint` checks the lines, and `phax plans overview <plan>` shows them
phase by phase with the coverage of the source spec's criteria. One line per guarantee the phase
adds or changes, each placed on four coordinates.

```markdown
- <guarantee> — <size> · <technique> · <oracle> · <acceptance | in-phase>[ · <acceptance criterion id>]
```

For example:

```markdown
- every (state, transition) pair is accepted or refused as the table says — small · table · transition table · acceptance · AC-3
- a gate-report decodes or is refused with a typed error, never a crash — small · fuzz · the decoder's refusal · in-phase
- the git adapter's fake and the real adapter agree on branch creation — medium · contract · shared suite · in-phase
```

**The coordinates.**

- **Size — what the test touches.** `small`: one process and memory only. `medium`: one
  machine (disk, subprocesses, a local repository, localhost). `large`: anything beyond (the
  network, a real provider or service).
- **Technique — how inputs are chosen.** `example` (hand-picked cases), `boundary` (equivalence partitions and boundary values: the empty case, each limit, just outside it; not the code review's `boundary` lens), `table` (every case
  of a finite domain, such as every state × transition), `property` (generated inputs
  against an invariant: round-trip, idempotence, an invariant that must always hold),
  `metamorphic` (two runs whose outputs must relate: the same result with an irrelevant
  section added, reordered, or reformatted), `stateful` (generated command sequences against
  a model), `fuzz` (arbitrary or malformed input at a boundary), `contract` (one suite run
  against both a fake and the real adapter), `smoke` (the real entry, end to end).
- **Oracle — what judges the result.** An expected value, an invariant, a reference table or
  model, a relation between two runs, a typed refusal.
- **Where — which loop owns the test.** `acceptance`: written in an acceptance phase and frozen until
  its passing phase (the acceptance loop, see [Acceptance phases](#acceptance-phases)). `in-phase`:
  written with the code in the same phase, free to change while the phase runs (the inner,
  test-driven loop). An acceptance phase lists its acceptance lines; its passing phase lists only
  its own in-phase lines. Without an `acceptance` provider every line is `in-phase`.
  `acceptance` names a test's purpose, checking a specified acceptance criterion, not its
  size: an acceptance test may be `small`.

**The grammar's settled points.**

- Separators are exactly ` — ` (U+2014) and ` · ` (U+00B7), each with one space either side; `--`, `-`
  or doubled spaces are errors.
- An oracle may hold ` · ` but never ` — `, and never starts with `— ` or ends with ` ·`. A guarantee
  may hold both.
- The criterion is an id from the source spec's sidecar (a headless session is given the list), and
  the last field when present.
- A phase that tests nothing writes `- (none)`, or omits the section.
- A wrapped line (no blank line between) continues its entry; any other text in the section, such as a
  sentence introducing the list, is an error.

**Rules.**

- **A line in the `acceptance` loop sits only on an acceptance phase**, and an acceptance
  phase has at least one. A criterion the line names is one the source spec has.
- **A criterion id is never `acceptance`, `in-phase` (the test-line loop words)
  or the retired `oracle`**: the test line names the criterion in the same position, and
  `phax plans lint`, extraction and the plan-document schema refuse such an id.
- **Every acceptance criterion the phase serves appears on at least one line**, in the
  `acceptance` or the `in-phase` loop.

## Questions and arbitrations

A plan settles the technical arbitrations it can, and records each with the decision and the
loss knowingly accepted. A phase's model and effort are not an arbitration: a departure from
its assignment is stated in its assignment reason, never among the arbitrations.

- **An arbitration you cannot settle stays an open question**, in the same shape as a spec's:
  an id, the question, two or more options, each with an id, a label and what choosing it
  abandons (the strongest thing it gives up), and a recommendation naming one option id, with
  its rationale. The operator answers the open questions before the plan is approved.
- **`other` is a reserved option id**, implicit on every question: never list an option with
  the id `other`, and never recommend it. A decision may choose it.

<!-- BEGIN layout -->
In a `plan.md`, add a `## Technical arbitrations` section to the plan preamble (before the
first phase heading) listing each resolved arbitration in one or two lines. It is
informational (not extracted). Omit the section when the plan required no arbitration.

A plan may also carry `## Open questions`, `## Arbitrated questions` and `## Decision log`
sections in its preamble, before the first phase heading, each only when non-empty. A question
follows the §9 format of the phax-spec skill: `### <id> — <question>`, option bullets
`- <option id> — <label> — abandons: <loss>`, and `Recommendation: <option id> — <rationale>`;
an arbitrated one also carries its `Decision:` block. `phax plans lint` and extraction accept
these sections and read the same phases and required commands with or without them.

`phax artifact decide <plan>` answers the open questions with the operator, then writes each
one, with its Decision block, into the arbitrated section. `phax artifact approve` refuses a
plan while its open section is not empty, so a plan reaches Approved only once every question
it raised is decided.
<!-- END layout -->

## Model catalog

Each entry below is a versioned model id from the provider catalog with its effort set and status. Plan phases reference concrete model ids (e.g. `claude-sonnet-4-6`); phax resolves them natively when the execution provider serves the same family, or translates through the Claude-hub equivalence table otherwise. The catalog is the source of truth — the run-start preflight rejects any phase whose id or effort is not listed here.

<!-- BEGIN generated: model-catalog -->
| ID | Family | Status | Efforts |
| --- | --- | --- | --- |
| `claude-haiku-5-5` | `claude-haiku` | active | `low` \| `medium` \| `high` \| `xhigh` \| `max` \| `ultracode` |
| `claude-haiku-4-5-20251001` | `claude-haiku` | active | `none` |
| `claude-sonnet-5-6` | `claude-sonnet` | active | `low` \| `medium` \| `high` \| `xhigh` \| `max` \| `ultracode` |
| `claude-sonnet-5-5` | `claude-sonnet` | active | `low` \| `medium` \| `high` \| `xhigh` \| `max` \| `ultracode` |
| `claude-sonnet-5` | `claude-sonnet` | active | `low` \| `medium` \| `high` \| `xhigh` \| `max` \| `ultracode` |
| `claude-sonnet-4-6` | `claude-sonnet` | active | `low` \| `medium` \| `high` \| `max` |
| `claude-opus-5-6` | `claude-opus` | active | `low` \| `medium` \| `high` \| `xhigh` \| `max` \| `ultracode` |
| `claude-opus-5-5` | `claude-opus` | active | `low` \| `medium` \| `high` \| `xhigh` \| `max` \| `ultracode` |
| `claude-opus-5` | `claude-opus` | active | `low` \| `medium` \| `high` \| `xhigh` \| `max` \| `ultracode` |
| `claude-opus-4-8` | `claude-opus` | active | `low` \| `medium` \| `high` \| `xhigh` \| `max` \| `ultracode` |
| `claude-fable-5-2` | `claude-fable` | active | `low` \| `medium` \| `high` \| `xhigh` \| `max` \| `ultracode` |
| `claude-fable-5-1` | `claude-fable` | active | `low` \| `medium` \| `high` \| `xhigh` \| `max` \| `ultracode` |
| `claude-fable-5` | `claude-fable` | active | `low` \| `medium` \| `high` \| `xhigh` \| `max` \| `ultracode` |
| `mistral-5-0-flash` | `mistral-flash` | active | `low` \| `high` \| `max` |
| `mistral-5-0-nano` | `mistral-nano` | by-name | `low` \| `high` \| `max` |
| `mistral-large-4-0` | `mistral-large` | by-name | `low` \| `medium` \| `high` |
| `mistral-medium-3.5` | `mistral-medium` | deprecated | `off` \| `high` |
| `gpt-6.3-astra` | `openai-gpt` | active | `low` \| `medium` \| `high` \| `xhigh` \| `max` \| `ultra` |
| `gpt-6.2-sol` | `openai-gpt` | active | `low` \| `medium` \| `high` \| `xhigh` \| `max` \| `ultra` |
| `gpt-6.2-astra` | `openai-gpt` | active | `low` \| `medium` \| `high` \| `xhigh` \| `max` \| `ultra` |
| `gpt-6.1-sol` | `openai-gpt` | active | `low` \| `medium` \| `high` \| `xhigh` \| `max` \| `ultra` |
| `gpt-6.1-terra` | `openai-gpt` | active | `low` \| `medium` \| `high` \| `xhigh` \| `max` \| `ultra` |
| `gpt-6-sol` | `openai-gpt` | active | `low` \| `medium` \| `high` \| `xhigh` \| `max` \| `ultra` |
| `gpt-6-luna` | `openai-gpt` | active | `low` \| `medium` \| `high` \| `xhigh` \| `max` |
| `gpt-6-astra` | `openai-gpt` | active | `low` \| `medium` \| `high` \| `xhigh` \| `max` \| `ultra` |
| `gpt-5.6-luna` | `openai-gpt` | deprecated | `low` \| `medium` \| `high` \| `xhigh` \| `max` |
| `gpt-5.6-terra` | `openai-gpt` | deprecated | `low` \| `medium` \| `high` \| `xhigh` \| `max` \| `ultra` |
| `gpt-5.6-sol` | `openai-gpt` | deprecated | `low` \| `medium` \| `high` \| `xhigh` \| `max` \| `ultra` |
| `gpt-5.5` | `openai-gpt` | deprecated | `low` \| `medium` \| `high` \| `xhigh` |
<!-- END generated: model-catalog -->

A plan that changes the catalog itself must name only models already in the shipped catalog:
the run-start preflight uses the running binary's catalog, not the one the plan adds.

## Assignment bounds

- Read the assignment bounds before assigning: `phax architecture` prints them after the parts, also when it exits 1 with its no-provider line. A bound names the files it covers (an architecture part, or globs), one model and an effort range.
- The first bound that matches any file the phase plans to create, edit or optionally edit governs it. With no match, phax's default assignment stands in: the default model and effort of its phase model policy.
- A phase conforms when it takes the governing bound's model at an effort inside the bound's range; with no governing bound, when it takes the default's model and effort exactly.
- A conforming phase has `assignmentReason: null` and no `**Assignment reason:**` line. A phase outside its governing bound says why: its `assignmentReason` (headless), or an `**Assignment reason:**` line under its model and effort (by hand). So does a phase that departs from the default.
- `phax plans lint` and the run's start preflight fail an unstated departure from a bound. An unstated departure from the default is a warning. A conforming phase that carries a reason is a defect.

## Gate profile declaration

Every plan declares, before its first phase, exactly one gate profile of `phax.json` that
verifies its whole run, in a `## Gate profile` section holding the id as a code span
(`run.gateProfile` in a plan document).

- `phax plans lint` and `phax run` refuse a missing, doubled or undefined declaration. Read
  `gateProfiles` in `phax.json` and choose one of the ids it defines.
- `phax resume` keeps the profile the run started with.
- A phase cannot have a profile of its own.
- The headless authoring prompt lists the defined profiles.

<!-- BEGIN layout -->
```markdown
## Gate profile

`standard`
```

The declaration is part of the approved plan, so changing it is a revision: the plan is
approved again before it runs.
<!-- END layout -->

## Required commands declaration

Every plan lists the shell commands it needs the agent to be able to run, in a top-level
`## Required commands` section before the first phase heading (`run.requiredCommands` in a plan
document). The preflight check in `phax run` fails the run early — before any agent spawns —
if any required command is absent from the frozen effective set (security config
∪ gate commands).

<!-- BEGIN layout -->
```markdown
## Required commands

- deno fmt
- deno lint
```

Write `- (none)` when the plan introduces no new commands. The extraction model
reads this section and emits `run.requiredCommands` in `phax-plan.json`.
<!-- END layout -->

### When to declare required commands

Declare a required command whenever a phase introduces a tool, runtime, package
manager, or CLI that was **not already in use** in the repository. Examples:
Deno, Bun, pnpm, Vitest, Playwright, ESLint, Biome, Cargo, Docker, `gh`, `az`,
`terraform`. If you are not sure whether the command is already allowed, declare
it — the preflight will confirm coverage.

Do **not** declare commands that are always available in the execution environment
(e.g. `git`, standard POSIX shell builtins) unless a phase actually calls them
as agent tasks.

### Broad vs narrow allowances

A _broad_ allowance is a single token (e.g. `deno`). It covers any sub-command
(`deno fmt`, `deno lint`, `deno run …`) via the token-prefix rule.

A _narrow_ allowance is a command with sub-commands or arguments
(e.g. `deno fmt`). It is more precise but may be degraded to `enforcement:
"none"` by providers that cannot enforce per-command precision (codex, vibe).
Degraded entries are recorded in `security.json` with a `command-precision` mark
but do **not** block the run.

### Required PHAX security configuration changes

When the plan declares new required commands, the plan tells the developer to add them to
`security.agentCommands` in `phax.json` before running: without that configuration the
preflight check fails before any agent spawns. A plan document says so in its
`requiredCommandsNote`.

<!-- BEGIN layout -->
In a `plan.md`, add a `## Required PHAX security configuration changes` section:

```markdown
## Required PHAX security configuration changes

This plan requires the following commands to be added to
`security.agentCommands` in `phax.json` before running:

- `deno fmt`
- `deno lint`

Without this configuration the preflight check will fail before any agent
spawns.
```

Omit this section if the plan's `## Required commands` is `(none)`.
<!-- END layout -->

### `requiredCommands` as a run-level extracted field

`requiredCommands` is a **run-level** field (not per-phase). It is extracted from
the `## Required commands` section into `phax-plan.json` as
`run.requiredCommands`. The preflight checks it against the full frozen set once,
before any phase begins. A command is "covered" by a configured allowance if an
exact normalised match exists or a configured broad allowance (single token)
is a token-prefix of the required command (`deno` covers `deno fmt`).

## Planning constraints

- **Sequential only.** Phases execute one at a time; phax has no parallel
  execution mode.
- **No invented repo commands.** Gates come from the plan's declared gate profile
  in `phax.json`, not from commands written in `plan.md`. Never invent `pnpm`
  scripts or CLI commands that do not already exist in the project.
  `### Verification` says what proves the phase beyond that profile; it does not
  introduce new commands.
- **Accurate file lists.** The planned-file sections must match what the phase
  actually touches; they are reconciled against git at the end of the phase.
- **A phase reads its own section.** A phase's prompt carries the plan
  preamble, its own section, an outline of every phase (id, title, planned files
  to create and edit) and its phase definition; the full plan is at
  `.phax-context/plan.md` in the worktree. So:
  - put cross-phase decisions in the preamble, such as the technical arbitrations;
  - make each section self-contained, with no bare "as in phase-02";
  - rely on the planned file lists to show other phases' footprint;
  - give every phase its id, title and anchor, numbered without gaps.
- **No phax lifecycle commands in a phase.** A phase runs inside a phase worktree,
  where phax refuses every command except `phax brief`, `phax architecture` and the read-only ones
  (`plans lint`, `artifact status`, `records explain`, …). Never instruct a phase to
  approve, complete or abandon an artifact, or to run, resume, archive or publish.
  Those steps belong to the operator, in the main checkout. In a project whose tests
  start the phax CLI as a process, those tests also run inside the phase worktree,
  so give each one its own temporary repository as its working directory.
- **Briefs are already in the prompt.** When the project configures a `brief`
  provider, each phase's first prompt carries the brief for its planned files. Do not
  restate the project's standard in the instructions. A phase that works on paths
  outside its planned files can be told to run `phax brief <path>` before editing
  them.

## Headless authoring

When the session is spawned by `phax artifact new plan <slug> --headless --brief <file|->`, or
revises a headless plan under `phax artifact revise`, the deliverable is the **plan document**
— a JSON object — and phax renders it deterministically to the plan's Markdown, writes the
`.md` with its JSON sidecar beside it, seeds the extraction cache so `phax run` never
re-extracts it, and commits both. The rules of this contract do not change; only the container
does.

Skill files follow the same rule (see "Editing skill files"): the `plannedFilesToCreate` /
`plannedFilesToEdit` / `optionalFilesToEdit` arrays are the declaration.

- **The JSON object is your final message**, alone: no code fence, no commentary before or
  after it. The prompt carries the authoritative JSON Schema; `phax artifact schema plan`
  prints the same schema.
- **Write no files.** phax writes, renders and commits; a file you write is not the artifact.
- **Every key is required.** Unknown keys are rejected.
- **Lists are plain arrays.** An empty list is `[]`: phax renders it as `- (none)`. Paths,
  required commands and the commit subject are plain strings — phax renders them as code
  spans; do not add backticks.

Top-level keys:

- `version`: `1`; `kind`: `"plan"`.
- `sourceSpec`: the `--spec` path given to phax, or `null` without one (the prompt says
  which). phax sets it from `--spec` regardless, so frontmatter and sidecar agree.
- `completesSpec`: `true` or `false` beside a `sourceSpec` path, `null` without one. phax
  sets it from `--last`/`--not-last` regardless.
- `run`: `{ shortName, title, requiredCommands, gateProfile }` — the run's short name and
  title, its required commands and its gate profile.
- `preamble`: `{ summary, requiredCommandsNote, technicalArbitrations, openQuestions,
  arbitratedQuestions }` — the prose under the title, the note after the required-commands
  list, and one string per settled arbitration (rendered as `## Technical arbitrations`,
  omitted when empty). `openQuestions` and `arbitratedQuestions` are required. Leave each
  arbitration you cannot settle in `openQuestions`: `{ id, question, options: [{ id, label,
  abandons }], recommendation, rationale }`, with `recommendation` naming one option id, never
  the reserved `other`. Settled arbitrations stay prose in `technicalArbitrations`.
  `arbitratedQuestions` is always `[]`: an authoring session arbitrates no question, and a
  non-empty one is refused as an invalid document. `phax artifact decide <plan>` answers the
  open questions, and approval waits until none is open.
- `phases`: a non-empty array, one object per phase.

A phase's keys, in the document's order: `id`, `title`, `objective`,
`detailedInstructions`, `planMarkdownAnchor`, `plannedFilesToCreate`, `plannedFilesToEdit`,
`optionalFilesToEdit`, `mode`, `acceptance`, `boundaryContracts`, `testStrategy`,
`implementationOrder`, `excludedScope`, `verification`, `expectedHandoff`, `commit`, then
`assignmentReason`, `model`,
`effort` last. Write them in that order: the phase's content first, its assignment last.

Each phase carries the **extracted fields** — exactly what `phax run` reads, and exactly
the cache seed:

- `id` (`phase-NN`), `planMarkdownAnchor` (`#phase-NN-<slug>`, rendered as the heading's
  `{#phase-NN-<slug>}`).
- `plannedFilesToCreate`, `plannedFilesToEdit`, `optionalFilesToEdit`: string arrays.
- `mode`, `acceptance`: write `mode: "interactive"` only on a phase meant for review (see
  [Interactive phases](#interactive-phases)), and `mode: "headless"` everywhere else. Write `acceptance: null`,
  or `acceptance: { passedBy: "phase-NN", files: [...] }` on an acceptance phase when the authoring
  prompt says an `acceptance` provider is configured (see [Acceptance phases](#acceptance-phases)).
- `commit`: `{ subject, body }`.
- `model`, `effort` (see the model catalog).

and the fields that only render the phase:

- `title` — the heading text after `phase-NN — `; phax derives the run's phase title from
  the rendered heading, as for any plan.md, so it is not part of the seed.
- `objective` — the phase's objective, rendered under its model and effort lines.
- `detailedInstructions`, `implementationOrder` (rendered numbered), `excludedScope`:
  string arrays.
- `boundaryContracts`: a string, or `null` for a phase that crosses no boundary — the
  section is then omitted rather than filled.
- `testStrategy`: an array of test lines `{ guarantee, size, technique, oracle, loop, criterion }`,
  every key required and `criterion` null when the line names none; `[]` for a phase that tests
  nothing. See [Test strategy](#test-strategy).
- `verification`, `expectedHandoff`: strings.
- `assignmentReason` — why the phase leaves its governing bound or the default assignment, rendered as an
  `**Assignment reason:**` line under its effort line. Put each departure's reason in that
  phase's `assignmentReason`, and `assignmentReason: null` on every phase that conforms to its governing
  bound (or, with none, takes the default). Never put a
  reason in `preamble.technicalArbitrations`.

<!-- BEGIN layout -->
## Example well-formed phase

```markdown
## phase-03 — Run folder model and atomic writes {#phase-03-run-folder}

**Recommended model:** claude-sonnet-5-6
**Recommended effort:** medium

Introduce the run-folder model and atomic file writes so later phases have a
durable place to persist run state.

### Detailed instructions

- Add `createRunFolder(shortName, …)` returning the run path.
- Route all writes through an atomic write helper.

### Planned files to create

- `src/app/runFolder.ts`
- `tests/unit/runFolder.test.ts`

### Planned files to edit

- `src/app/index.ts`

### Optional files that may be edited

- (none)

### Test strategy

- a run folder is created with its layout, and a second create of the same name is refused
  — medium · example · expected tree and typed error · in-phase
- an interrupted write leaves the previous file whole — medium · example · file content
  before and after · in-phase

### Excluded scope

- Phase-level worktree creation (phase-04).

### Verification

- The unit test creates the same run twice in a temporary directory: the second call is
  refused with the typed error and the first run folder is unchanged.

### Expected handoff content

- The exact path `src/app/runFolder.ts` and the `createRunFolder` signature.
- Any deviation from the planned file lists, with the reason.

### Commit subject

feat(run): add run folder model and atomic writes

### Commit body

Add createRunFolder and an atomic write helper so later phases can persist run
state durably. Covered by a unit test exercising the folder layout.
```
<!-- END layout -->
