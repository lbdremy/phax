---
name: phax-planning-doctrine
description: The default doctrine for planning with phax — plan outside-in and implement inside-out, cut small phases with a clear boundary, test defaults by kind of code, good acceptance tests, when to stop for a review, choosing a model and effort, arbitrating on the dominant loss, spikes, and the anti-patterns. phax follows it when the project has no .phax/doctrine/plan.md, and the phax-planning contract applies over it.
---

# phax planning doctrine

This is phax's default way to plan well. The `phax-planning` skill is the contract: what a
plan holds and what phax enforces. A project replaces this doctrine whole with its own
`.phax/doctrine/plan.md`.

## Outside-in, inside-out

- **Plan outside-in.** Start from the need the consumer sees and trace the path
  it takes through the repository's parts. This is how you discover which files
  each phase touches.
- **Implement inside-out.** Order the work from the parts others depend on to
  the surface, so the surface never claims a behavior the core does not yet
  provide. A phase's implementation order usually runs core to surface too.
- **Verify outside-in.** End by checking the consumer-visible behavior end to
  end, then let the gates confirm it. With an `acceptance` provider, the acceptance
  side of that check is written first, as acceptance tests, and the code is implemented
  inside-out against them.

### Read the repository's architecture first

Read the repository's architecture before cutting phases. Run `phax architecture`,
or `phax architecture <path>...` for the parts the plan touches: with an
architecture provider configured, it prints the repository's architecture, then the
owner's assignment bounds when `phax.json` declares any. Without a provider, it
exits 1 with one line saying so, followed by the bounds when declared. That exit
means: read the architecture from the code and its documentation (README, CLAUDE.md
or equivalent) instead, and carry on. It is not a failure of the repository.

Either way, plan against it: its parts, the direction of their dependencies, and
the boundaries its own checks enforce.

### One example architecture

A layered application: page → view-model → command → domain → port → adapter →
storage, implemented domain → ports → command → adapter → view-model → view →
route. Use it only where the repository is built this way.

## How to cut phases

- **Small, committable phases.** Each phase must produce a single coherent
  commit. If the diff would be hard to review, split the phase.
- **Gate-verifiable outcomes.** Every phase must have an outcome the configured
  gates can verify mechanically (type-check, tests, lint, build, etc.).
- **Handoff-complete.** The handoff the executing agent writes must be enough
  for the next phase to proceed without re-reading earlier phases.
- **Comprehensive instructions.** Make sure each phase has enough detail for the
  model and effort you picked to execute it successfully.
- **Accuracy beats optimism in the file lists.** List every file you genuinely expect the
  phase to create or edit: an over-long list produces noise; an under-list produces false
  deviations. Put the "maybe" files in the optional list.
- **Name the run and the plan briefly.** Keep the plan's title short and descriptive — a long
  title becomes a long branch slug. Refer to a plan by its slug in prose, commits and pull
  requests, never by its stamp.
- **Write the commit subject as a conventional commit**, precise enough to read in the git log.

### A good phase boundary

- One clear outcome per phase (a file, a feature, a set of tests).
- Gates from `phax.json` must be able to verify the outcome mechanically.
- Phases that share state (e.g., a port defined in phase N used in phase N+1)
  must name the exact module path in the handoff expectations.

### Describing a boundary

When a phase crosses a boundary of the repository's architecture (in the example
architecture: page/cli/surface → view-model, view-model → application command,
command → port, …), describe the contract in
consumer/producer terms: who needs something, who provides it, and the stable
shape between them. Be strict on the semantic need, adaptable on the exact
interface shape. Leave it out for a phase that crosses no boundary.

## Test defaults by kind of code

Read the kind from the repository's architecture, then start
from its default and depart only for a reason:

| Kind of code                                        | Size         | Technique                                         | Acceptance candidate                    |
| --------------------------------------------------- | ------------ | ------------------------------------------------- | --------------------------------------- |
| Pure decision logic (rules, routing, computation)   | small        | example, then property or metamorphic             | yes, when the spec states its I/O       |
| State machine or lifecycle                          | small        | table over every (state, transition), stateful    | yes: the table is the spec              |
| Decoder, parser or codec at an external boundary    | small        | property (round-trip), fuzz (never a crash)       | the round-trip, yes; the fuzz in-phase  |
| Use case orchestrating ports                        | small        | example against fake ports                        | yes, at the use case's entry            |
| Adapter to an external tool or service              | medium       | example against the real thing, contract          | no: its behaviour is the tool's         |
| Composition root, CLI entry, route                  | medium/large | smoke                                             | yes, for the surface the spec shows     |
| Architecture rule (layering, dependency direction)  | small        | fitness check the project already runs            | no                                      |

- **Pick the smallest size that still exercises the guarantee.** Size, not "unit" or
  "integration", decides speed and flakiness.
- **Name the judge.** A test whose oracle you cannot name guarantees nothing.
- **A fake earns its place by a contract suite.** A fake port used by small tests is only as
  true as its agreement with the real adapter; when a phase adds or changes a fake, it adds
  or extends the suite both run.
- **Randomized tests run on a fixed seed in the gate**, and a counterexample a property
  finds becomes an example test that stays.
- **A new technique is a planned dependency.** A technique the project has no library for
  (a property-based testing library, a mutation tool) is not planned silently: adding the
  dependency is a phase of its own, or an arbitration.

## What makes a good acceptance test

An acceptance pair is the acceptance loop, not test-driven development: every acceptance test is written
before the code, in another phase, and frozen once committed. So hold each acceptance test to these rules:

- **It tests the surface the spec shows, through a stable entry**: a use case, a port, a
  decoder, a command, a state transition. Never the code's internal design (helpers, private
  modules, call order): the code does not exist yet, and a frozen test of its internals pauses
  the run on a disagreement that is not one.
- **It traces to an acceptance criterion** of the source spec. Name the criterion id on its
  Test strategy line; a criterion with no acceptance test and no in-phase test is a gap in the plan.
- **What it judges with is frozen with it.** Property generators, model or transition
  tables, fixtures and expected files the acceptance test reads are acceptance test files
  too; otherwise the passing phase can narrow a generator or edit a table until the
  acceptance test passes. A generator derived from a type or schema the passing phase may change
  is not frozen: freeze the schema in an earlier phase, or write the generator by hand.
- **It fails for the reason it states.** Against the acceptance phase's stubs, each acceptance test must
  fail on its assertion, not because a module, export or type is missing. Plan the stubs the
  tests compile and load against, and make them fail recognizably (a stub that throws a
  not-implemented error). An acceptance test red for the wrong reason passes its marker, then cannot
  be repaired by the passing phase.
- **It is deterministic.** A randomized acceptance test (property, fuzz) runs on a fixed seed in the
  gate, so a fix loop never chases a counterexample that moved.
- **Not every test is an acceptance test.** The unit tests that drive the code's design are the
  inner loop: the passing phase and ordinary phases write them freely, test-first where
  the logic warrants it, and the gate judges them like any test.

## When to stop for a review

- **Declare an interactive phase directly after the first phase that sets a pattern at least
  one later phase repeats**, and never by default. A plan with nothing to review declares no
  interactive phase: the operator can hold any other phase at run time, so a plan does not
  declare a stop for a review the operator may or may not want.
- **Say what to review.** Its Detailed instructions name what to review, the pattern at stake
  and the later phases that repeat it.

## Choosing a model and effort

Cut and write every phase first. Choose its model and effort last, from what the written phase asks for. You assign a phase only once it is written.

<!-- BEGIN generated: phase-model-policy -->
- Default: `claude-sonnet-5-6` at `medium`.
- Stronger (a higher effort, or `claude-opus-5-6`): the phase must design something no code in the repository shows yet — a new state machine, an adapter to a system the code does not reach yet, a choice that crosses several parts of the architecture.
- Lighter (`claude-haiku-5-5`): the phase reproduces a pattern the code already holds, and a configured gate checks it.
<!-- END generated: phase-model-policy -->

- The default above is phax's default assignment, which a phase with no governing bound is compared with.
- Any other catalog model only for a stated reason.
- A lighter model needs the detail: see "Comprehensive instructions".

## Arbitrate on what you abandon

Planning is where technical trade-offs get decided — contract shapes, phase
decomposition, which part owns a behavior. The spec
deliberately leaves these open ("what, not how"); do not resolve them silently.

- **Surface real arbitrations as questions.** When two viable approaches differ
  in what they sacrifice, stop and ask the human **before writing the phases** —
  the same clarify gate the spec applies in its §9, applied at the plan layer.
  Bundle the questions in one pass; don't drip them one at a time. An arbitration
  is real when both options would pass the gates; a choice with only one viable
  option is not a question, just make it.
- **Frame every option by its dominant loss.** Do not weigh symmetric pros/cons
  lists — both columns fill endlessly and everything appears to weigh the same.
  Name, per option, the strongest thing you abandon by choosing it, and recommend
  the option whose loss is acceptable:

  ```markdown
  Question: <the arbitration>

  - Option A — abandons: <the strongest thing this choice gives up>
  - Option B — abandons: <the strongest thing this choice gives up>

  Recommendation: <option> — <why its loss is the acceptable one>.
  ```

  One line per option is enough. If you cannot name what an option abandons, you
  have not understood the option yet — dig further before asking.
- **Record the outcome.** Each resolved arbitration lets the executing agent and the reviewer
  read a phase without re-litigating the choice.

## Spike and discovery plans

phax is not only for feature work — it is a valid vehicle for spike / discovery /
feasibility plans. A discovery plan succeeds when it delivers **either the answers, or
the instrumentation to obtain them**. Hold the plan to that bar.

Such work fits awkwardly into the default model (autonomous agent + mechanical gate)
because a spike's value is in judgment, not in compiling code. Reconcile it like this:

- **Split deterministic scaffolding from real-world signal.** The agent authors what it
  can produce deterministically — harness scripts plus a findings-doc skeleton with
  empty `## Results` / `## Verdict` sections. The actual run (booting a VM, hitting a
  live API, observing a network block) happens out-of-band — a human or an e2e step —
  and its output is pasted into the findings doc. A closing synthesis phase
  rapatriates the judgment into a go/no-go.
- **A spike plan declares its light gate profile.** Spike artifacts (`spikes/`, docs) have
  no architecture/knip/build surface to protect, so gating them on heavy structural/product
  steps is a misleading "false green". Name under `## Gate profile` a profile of `phax.json`
  with just the honest light steps (e.g. `typecheck` to cover any TypeScript scaffolding the
  spike produces). When `phax.json` defines none, ask the operator to add one. Gates passing trivially ("à vide") is acceptable for a spike — the real signal
  lives in the findings doc, not the gate.
- **State the execution-model caveat in the plan Overview.** A phase agent runs in a
  worktree and cannot reliably self-verify real-world effects (a microVM escape, a live
  egress block). Say so explicitly, so the synthesis reads as provisional until a real
  run fills the Results sections.

## Choosing an allowance

Prefer narrow allowances when you want to constrain the agent precisely.
Prefer broad allowances when you need the agent to run many sub-commands of the
same tool.

## Anti-patterns to avoid

- Phases with no mechanical verification step (gates must be able to pass/fail).
- Vague commit subjects — the subject is used in the git log; keep it precise.
- Scope creep — "and also clean up X" in a phase that has a different primary
  objective splits reviewer attention and risks the gate failing on unrelated work.
- Skipping the `{#phase-NN-<slug>}` anchor — the extraction uses it as the
  `planMarkdownAnchor` field and will error without it.
- Parallel or overlapping phase scope — each phase must be independently
  committable; assume the previous phase is done and merged.
- Inaccurate file lists — listing files you will not touch (noisy deviations),
  omitting files you will (false deviations), or listing files you only read.
- Putting "maybe" files in the create/edit lists instead of the optional list.
- A Test strategy in prose ("add unit tests") instead of one line per guarantee with its
  size, technique, oracle and loop.
- An acceptance test that pins the code's internal design, or that judges with a generator or table
  left outside its acceptance test files.
- Silently arbitrated trade-offs — picking between viable approaches without
  asking the human, or recording the decision without the loss accepted. Symmetric
  pros/cons lists are the same smell in disguise.
