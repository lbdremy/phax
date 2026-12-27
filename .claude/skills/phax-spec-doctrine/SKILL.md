---
name: phax-spec-doctrine
description: The default doctrine for writing a spec with phax — what, not how; a bounded spec; a materialized surface; criteria that test well; arbitrating on the dominant loss; the project policies a spec states; the anti-patterns; and how to review a spec. phax follows it when the project has no .phax/doctrine/spec.md, and the phax-spec contract applies over it.
---

# phax spec doctrine

This is phax's default way to write a spec well. The `phax-spec` skill is the contract: what a
spec holds and what phax enforces. A project replaces this doctrine whole with its own
`.phax/doctrine/spec.md`.

## What a spec is for

A phax spec is the **input spec**: it exists to be consumed once — by the phax planning skill
to produce a `plan.md`, and by the executing agents to write tests — then it is archived. The
durable source of truth after that is the code and its tests, never a spec file kept in sync
by hand.

Once a spec is Completed, code and tests are the source of truth. A readable spec _view_ can
be regenerated from the tests on demand — it is a derived report, not a file to maintain.

## What, not how

A spec is the _what_ and the _why_, never the _how_. Technology choices, file layout, module
names, and phase decomposition belong to the plan, not the spec. The one part of the visible
shape that DOES belong here is the **surface** — what the consumer sees and touches. If you
find yourself naming functions or sketching internals, you have left the spec layer.

- §5 states behavior only — no technology, no file names, no code.
- State the **observable** behavior, not the mechanism. `WHEN config is invalid THE system
  SHALL reject it` — not `THE system SHALL call validateConfig()`.
- EARS forces each requirement to be atomic and testable, which is exactly what makes the
  acceptance criteria and tests fall out cleanly.

## Size and naming

- Keep a spec to **1–3 pages**. If it grows past that, the feature is too big — split it into
  separate specs. A bounded spec is what makes the `Draft → Approved` gate meaningful.
- Refer to a spec by its slug in prose, commits and pull requests ("the `plan-prune`
  spec"), never by its stamp. The stamp only orders the directory.
- Give questions and options short kebab-case ids (`q-keep`, `keep-10`).

## Writing each section

- **Context** — quote the relevant config, artifact or behavior. No problem statement yet —
  just the ground.
- **Problem** — concrete, specific and honest: the problem motivates every requirement.
- **Product goal** — state the change as an outcome (what and why), not as a solution (how).
- **Terminology** — pin every domain term the spec uses unambiguously, so that a reader and an
  agent read each term the same way. Leave it empty only if the spec introduces no terms worth
  pinning.
- **Non-goals** — they bound the agent's exploration and the plan's surface. A spec without
  Non-goals is unbounded: always write them.
- **Open questions** — this is the Clarify gate: surface every unknown here rather than
  letting the planner guess. Frame each option of an arbitration by its dominant loss, never as
  a symmetric pros/cons list.
- **Implementation-planning note** — keep it to what the plan must respect; do not start
  planning here.

## Showing the surface

Without §6, the acceptance criteria quietly reference an interface nobody pinned ("when
publish is invoked" — invoked _how_?), the planner invents it, and the `Draft → Approved` gate
approves something vaguer than what ships — even though the surface is exactly the part a human
is best placed to judge. The surface is NOT the _how_ — it is the most observable part of the
_what_. The "what, not how" rule bans **internals** (modules, functions, algorithms, file
layout); it does not ban the surface.

What belongs in §6, by kind of change — and the form it must take:

| Change ships as | Materialize as                                                            |
| --------------- | ------------------------------------------------------------------------- |
| CLI             | the invocation line(s) and an output sketch; config as a before → after block with real keys |
| API             | example request and response payloads (error payload included), real field names |
| UI              | screens/states/actions in text, plus the committed design annex           |
| File format     | an example of the emitted/consumed file, at its user-visible location     |

What never belongs: module paths, function names, internal interfaces, storage layout — an
element earns its place in §6 only if a consumer can observe it from outside.

- **Show, don't describe.** Every element appears as the artifact the consumer will see —
  a config block with real field names, a real payload, a command line with its output
  sketch. "The config gains a key (exact name indicative)" in prose, with no block, is the
  vagueness this section exists to kill: write the sketch with real fields and mark it
  indicative instead. When the change replaces an existing surface, show **before → after**,
  quoting the current shape as it really is today. An indicative sketch with real fields beats
  an accurate abstraction.
- **The marking guards against over-specification.** Freezing a flag name early is sometimes
  premature, but that must be an explicit choice (indicative), never vagueness by omission.
- **Visual UI: text carries structure, an annex carries design.** The section lists screens,
  states, and actions in text; the visual design lives in a design artifact (image, wireframe,
  Figma export) committed next to the spec and referenced from §6, with the same
  normative/indicative marking. The annex is part of the spec — archived with it, spent fuel
  like the rest.
- **No surface, no section?** If the change genuinely has no consumer-visible surface (a pure
  behavioral fix behind an existing interface), say so in one line rather than omitting the
  section silently.

## Criteria that test well

- Write one criterion per meaningful behavior, against observable behavior.
- An uncovered requirement is either untestable (rewrite it) or unowned (add a criterion).
- The chain from requirement to criterion to test lets the spec be archived safely: the
  behavior now lives in tests, and a spec _view_ can be decompiled from those tests later.
  The original intent and rationale that do not fit a test (perf budget, security posture, UX
  feel) live in the spec's Context and Product goal and, after archival, in commits and PRs —
  not in a maintained spec file.

## Arbitrate on what you abandon

When a spec must choose between viable options, do not weigh symmetric pros/cons lists:
both columns fill endlessly, everything appears to weigh the same, and the list ends up
justifying whichever preference came first. Instead, name — per option — the **dominant
loss**: the strongest thing you abandon by choosing it. The decision becomes a comparison
of losses, and the recommendation states which loss is acceptable and why.

One line per option is enough. If you cannot name what an option abandons, you have not
understood the option yet — that, not a longer pros list, is the signal to dig further.

## Rules of thumb

- **What, not how.** Functional requirements describe behavior. The moment a requirement names
  a function, a module, a library, or a phase order, it has crossed into the plan's territory —
  move it to the Implementation-planning note as a constraint, or drop it.
- **The surface is what, not how.** Commands, config keys, endpoints, screens are the contract
  the consumer touches — pin them in §6 (normative or indicative), never leave them for the
  planner to invent. "No internals" and "no surface" are different rules; only the first holds.
- **One feature, one spec, 1–3 pages.** Bounded scope is what makes approval meaningful and
  keeps the agent's exploration tight.
- **Every behavior is gate- or test-verifiable.** If an acceptance criterion cannot be checked
  by a test or a gate, the requirement is too vague — sharpen it until it can.
- **No back-compat shims in persisted behavior.** Consistent with phax's schema policy: new
  fields/behaviors are required, removed ones are removed (rejected at validation), not retained
  as ignored-optional. Say so in the spec when it applies.
- **Explicit over permissive.** Prefer per-variant enums and named cases over a permissive
  superset that admits nonsense combinations. Specify the exact allowed set.
- **Arbitrate on what you abandon.** A trade-off is decided by comparing dominant losses,
  not by counting advantages. Name, per option, the strongest thing given up; recommend
  the option whose loss you accept.
- **The spec is spent fuel.** It is consumed once to produce the plan and the tests, then
  archived. Do not design it to be maintained alongside the code.

## Anti-patterns to avoid

- **Over-specification.** "When a spec becomes pseudo-code, you've written the program twice."
  If a requirement reads like an implementation, it is in the wrong layer.
- **Implementation detail in §5.** File names, function signatures, module paths, phase
  ordering — all belong to the plan, not the spec.
- **Untestable acceptance criteria.** "The system should be fast/robust/intuitive" — restate
  as an observable, checkable outcome or cut it.
- **Missing Non-goals.** An unbounded spec invites scope creep in the plan and the run.
- **Unstated surface.** Acceptance criteria that say "when publish is invoked" against a §6
  that never pinned the command: the planner ends up inventing the interface the human never
  approved. Pin it in §6 — or mark it indicative, explicitly.
- **Internals dressed as surface.** Module paths, function signatures, or internal interfaces
  listed in §6. If a consumer cannot observe it from outside, it is not surface — cut it.
- **Prose surface.** A §6 made of descriptions ("a registration exists, form indicative")
  with no materialized block. Described-only surface is still unstated surface — the planner
  ends up inventing the artifact anyway.
- **Unresolved ambiguity smuggled into §5.** Ambiguities go in §9 (Open questions) with a
  recommended default — never hidden as a vague requirement.
- **Symmetric pros/cons.** An advantages/disadvantages list where everything weighs the
  same and the recommendation appears from nowhere. Restate each option as its dominant
  loss and arbitrate on that.
- **False confidence.** Matching a wrong spec satisfies no real requirement. The value is the
  thinking done while writing the spec, not the document itself — interrogate the problem.
- **Free-floating requirements.** A §5 requirement with no acceptance criterion, or a criterion
  with no `refs §`, breaks the traceability chain that lets the spec be archived.

## How to review a spec

When asked to review rather than write, check, in order:

1. **Layer** — is anything in §5 actually _how_ (implementation)? Move or cut it.
2. **EARS** — does every §5 requirement follow a pattern, atomically?
3. **Surface** — is §6 present (or explicitly declared empty)? Is every element MATERIALIZED
   (before → after config block, example payload, invocation + output sketch) rather than
   described in prose, consumer-observable, and marked normative/indicative? Does a visual UI
   reference a committed design annex? Do the acceptance criteria cite normative elements
   verbatim?
4. **Coverage** — does every §5 requirement have an acceptance criterion, and does every
   criterion `refs §`?
5. **Bounds** — are Non-goals present and honest? Is the spec ≤ 3 pages?
6. **Clarity gate** — are all §9 open questions resolved or defaulted before `Approved`?
   Does every arbitration name the dominant loss per option, rather than listing pros/cons?
7. **Testability** — could an agent turn every acceptance criterion into a passing test
   without inventing intent the spec did not state?
