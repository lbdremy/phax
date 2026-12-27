---
name: phax-review
description: The contract for reviewing a phax run's change with `phax review-code`, interactive or headless — what a finding holds, and the values its severity, lens and escape take and what each means. Follow it with the doctrine in force, .phax/doctrine/review.md as the run base holds it or the phax-review-doctrine skill.
---

# phax review contract

Use this skill when you review a run's change with `phax review-code`, in a session with the
developer or alone.

This skill is phax's **contract** for a review: what a finding holds and what each of its values
means, whatever else you follow. How to review well is the **doctrine**.

<!-- BEGIN pointer -->
The project doctrine for reviewing a run is `.phax/doctrine/review.md`: when that file exists,
follow it; otherwise follow the `phax-review-doctrine` skill. Where either contradicts this
contract, the contract applies. Read the project doctrine as the run's base holds it, never as a
phase of the run left it, so that no phase can change the doctrine that reviews its own work.
<!-- END pointer -->

## The run under review

You are reviewing a run that reached `review_open`. Its change sits on the final phase's
branch and nothing has landed.

## What a finding holds

One finding per cause; findings that share a cause are one finding. Each says:

- **where**: the file and line, or the surface (the command, its output, the docs page);
- **what is wrong, for whom**: the consequence for the person or program that consumes it,
  not a description of the code;
- **severity**: how much it matters, one of the values under "Severity" below;
- **lens**: the part of the change it concerns, one of the values under "Lens" below;
- **escape**: why the run's tests did not catch it, one of the values under "Escape" below;
- **criterion**: the acceptance criterion it touches, when one does;
- **suggestion**: what would fix it.

The escape turns a finding into a test. A `wrong-oracle`, `omission` or `unexplored-input`
finding names the line the plan's test strategy should have carried, in its format
(`<guarantee> — <size> · <technique> · <oracle> · <loop>`). A `weakened` finding names the
fix attempt that weakened the test.

## Severity

The scale of `phax-decide-review`:

- `bug`: incorrect behaviour.
- `deviation`: a departure from the spec or the plan.
- `concern`: a risk, a missing test, a security point.
- `info`: style, preference.

## Lens

- `surface`: what the change's user meets — the commands, their help, output, errors and exit
  codes, the README and the docs pages.
- `acceptance`: the spec's acceptance criteria and the tests that assert them.
- `boundary`: where the change meets what it does not own — external input where it is
  decoded, persisted formats, what crosses a port, how failures become errors, messages and
  exit codes, what it assumes of each dependency it drives, and any check that grants,
  restricts or verifies access.
- `core`: invariants and state transitions, and whether every variant and every state is
  handled or refused explicitly.
- `edge`: adapters and side effects — a missing file, a timeout, a partial write, a concurrent
  run, cleanup after a failure.
- `tests`: the tests themselves, as code that judges the change.
- `architecture`: the repository's architecture and its boundaries.
- `docs`: what the docs, the help text and the README claim, against the behaviour.

## Escape

Each value names why the run's tests missed the finding:

- `wrong-oracle`: a test compares with what its author believed. A frozen acceptance test
  whose oracle is wrong passes the whole run.
- `same-author`: an `in-phase` test is written by the agent that wrote the code, with the same
  misreading.
- `weakened`: under a failing gate, a fix attempt may delete an assertion, skip a test or widen
  a matcher.
- `fake-drift`: a small test runs against a fake; nothing binds the fake to the real adapter.
- `unexplored-input`: an example covers the points chosen; a property covers what its
  generator produces.
- `omission`: a test cannot fail on what nobody wrote.
- `untestable`: no assertion reaches it.

<!-- BEGIN layout -->

## With the developer

In an interactive review, the developer takes part and owns every change. Propose
fixes, and apply one only when the developer confirms it. Never edit a test to make the code
pass: when a finding says a test is wrong, say so and let the developer decide, because
changing what judges the code is a question for the spec, not a fix (`phax-decide-review`,
`R4`).

<!-- END layout -->
