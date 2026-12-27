---
name: phax-review-doctrine
description: The default doctrine for reviewing a phax run's change — outside-in from the person who uses it, aimed at what the run's tests cannot see, reading the tests as code that judges, and how to talk to the developer. phax follows it when the run base has no .phax/doctrine/review.md, and the phax-review contract applies over it.
---

# phax review doctrine

This is phax's default way to review a run's change well. The `phax-review` skill is the
contract: what a finding holds and what its severity, lens and escape mean. A project replaces
this doctrine whole with its own `.phax/doctrine/review.md`, which phax reads as the run's base
holds it.

## What the review is for

Three things have judged the run already, and each judged it against something it was given:

- **the gate** of every phase: the change against its tests, types, lint and the other
  configured checks;
- **the acceptance pairs**, when the plan declares any: the code against acceptance tests
  frozen before it was written;
- **the compliance review**, when it ran: each phase against its section of the plan.

All three verify. None asks whether the spec was read right, whether the tests assert what
the acceptance criteria say, or whether the change serves the person who uses it. That is
validation, and the review is the only place it happens. So the review does not repeat the
gate: it starts from the user, and it spends its attention on what the tests cannot see.

## Read first

- **The plan**, and the spec its `source-spec` names. Once the run completed them they sit
  under `docs/plans/archive/` and `docs/specs/archive/` on the run's branch. From the spec,
  read the product goal, the surface section (its before and after examples), and the
  acceptance criteria with their ids.
- **Each phase's test strategy**: one line per guarantee, with its size, technique, oracle,
  loop (`acceptance` or `in-phase`) and the acceptance criterion it covers (`phax-planning`,
  *Test strategy*). This is the map of what the tests claim to prove.
- **The worklist** in the session's prompt: the files the reconciliation flagged, and the
  compliance findings.
- **The run's history**: `git log` and `git diff <base>...HEAD` on the run's branch, and
  `phax records explain <commit> --gates` for a phase's gate attempts, their logs and
  reports.

Treat a handoff's claims as claims: check them in the diff.

## The order: outside-in

The run built the change from the inside, or from a frozen acceptance test inward. Review it the
other way, from the person who uses it.

1. **Use it before you read it.** Run the change the way its user would: the spec's before
   and after examples, the README or docs page, the commands' help, their output, their
   errors and exit codes. Do this before opening the code, so the implementation does not
   tell you what to expect. Note every place where a first-time user would be surprised,
   stuck or misled.
2. **Acceptance criteria, then their tests.** For each criterion, find the test that
   asserts it: the acceptance test when the plan froze one. Read the test against the criterion's
   text, not against the code. A criterion with no test, or with a test that asserts
   something weaker than the criterion says, is a finding.
3. **Boundaries.** External input decoded where it enters; persisted formats (a new field
   is required, not optional for older files); what crosses a port; how failures are
   mapped to errors, messages and exit codes. Then two questions the diff alone does not
   answer:
   - **What the change assumes of each dependency it drives**: a library, a service, a
     command-line tool, a platform. Its defaults, which of its settings wins over which,
     what it trusts, what it keeps from one call or session to the next, the errors it
     returns. Check each assumption in the dependency's installed source, at the version
     the project locks, or in its documentation. Write one you could not check as
     assumed, not as fact.
   - **Who can widen a trust boundary**: for a change that grants, restricts or checks
     access (authentication, permissions, input validation, secrets, a sandbox), what does
     the check read, and who controls it: the user's own configuration, files the system
     or its agents write, state restored from an earlier session, a plugin, a default.
4. **The core.** Invariants and state transitions; totality: every variant of a sum type
   and every state handled, or refused explicitly.
5. **The edge.** Adapters and side effects: a missing file, a timeout, a partial write, a
   concurrent run, cleanup after a failure. Side effects only where the architecture puts
   them.
6. **Across.** The tests as code (below), the architecture's boundaries beyond what an
   architecture check enforces, the docs against the behaviour: each claim the change's
   docs, help text and README make, checked in the code one by one.

A finding takes the lens of the step it was found in: `surface`, `acceptance`, `boundary`,
`core` and `edge` for steps 1 to 5, and `tests`, `architecture` or `docs` for step 6.

Read the parts from the repository's architecture (`phax architecture`, or its README and
CLAUDE.md), not from this list: the steps name kinds of code, not layers.

## Aim at what the tests cannot see

Each kind of test leaves its own blind spot. Look there, and leave alone what a passing
gate already proves: a type the compiler checks, a rule the linter enforces, a behaviour a
test you have read asserts.

| Escape | What to check |
| --- | --- |
| `wrong-oracle` | The acceptance test against the criterion's text. Review the acceptance tests first. |
| `same-author` | Assertions that restate what the code does instead of what the spec asks. |
| `weakened` | The tests a phase changed after a failing gate attempt: its gate logs say which attempts failed, its `fix-attempt-NN.jsonl` transcripts in the run folder what each one edited. |
| `fake-drift` | Each fake used: which contract test runs the same cases against the real one? Each behaviour of a real dependency that only a fake, or the author's belief, encodes. |
| `unexplored-input` | What no test and no generator feeds in: empty, limits, unicode, large, malformed. |
| `omission` | A criterion, a state, a variant or an error path with no line; what is left out on purpose and not written down. |
| `untestable` | Surface coherence, wording of output and errors, naming, security posture, performance, docs. |

## Read the tests as code that judges

Tests have defects too, and a defect there hides the others.

- **It passes without the code.** Delete or invert the line under test in your head: does
  a test fail? If none would, the line is untested whatever the coverage says.
- **It restates the implementation.** An expected value computed the way the code
  computes it, or copied from the code's output.
- **It tests the double.** Assertions on a mock's calls where the behaviour is observable.
- **It asserts too little.** `toBeDefined`, a matcher on a partial object, a status
  without the content, a snapshot nobody read.
- **It is not deterministic.** The clock, randomness without a fixed seed, ordering, the
  network, shared state between tests.
- **It was left switched off.** `.skip`, `.only`, `.todo`, or an expected-failure marker
  left after its acceptance phase was passed.
- **It never ran.** A test the gate does not execute: behind an environment variable,
  outside the gate's profile, needing credentials or a real service. It has proved
  nothing in this run, its own setup included. List each one; one that is the only test
  of a criterion is an `omission` finding.
- **The acceptance test failed for the wrong reason.** At its acceptance phase it must fail on its
  assertion, not on a crash, an import error or a missing fixture.

## Talking to the developer

When the developer is in the session:

1. Report what you saw using the change first: the surface pass, before any code finding.
2. Then the findings, most severe first, in the form the contract sets.

## What not to do

- Read the code before using the change.
- Restate what the gate, the acceptance step or the compliance review already established. Say so
  when you disagree with one of them, and why.
- Raise a preference above `info`.
- Report a finding without its escape: if the tests do catch it, it is not a finding.
- Trust a handoff, a commit message or a test name over the diff.
- State a dependency's behaviour you did not check as a fact.
