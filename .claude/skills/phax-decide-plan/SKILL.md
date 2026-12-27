---
name: phax-decide-plan
description: The contract for `phax artifact decide` on a plan, and for the planning agent's technical arbitrations when no human is in the session — what a question and its verdict hold and what each field means, the required phase, the three modes (interactive, headless, verdicts) and what phax checks in each, and the security floor. Follow it with the doctrine in force, .phax/doctrine/decide-plan.md or the phax-decide-plan-doctrine skill.
---

# phax decide plan contract

Use this skill when you arbitrate the open questions of a plan with `phax artifact decide`, with
the operator in the session or alone, or settle a plan's technical arbitrations with no human to
ask.

This skill is phax's **contract** for deciding a plan: what a verdict holds and what phax checks,
whatever else you follow. How to decide well is the **doctrine**. The doctrine in force
defines the principle ids a verdict may cite, and this contract defines none.

<!-- BEGIN pointer -->
The project doctrine for deciding a plan is `.phax/doctrine/decide-plan.md`: when that file exists,
follow it; otherwise follow the `phax-decide-plan-doctrine` skill. Where either contradicts this
contract, the contract applies. An agent that installed this skill alone also needs
`phax-decide-plan-doctrine`, because the principle ids come from the doctrine.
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

For a decider, this means: a question whose chosen option's loss weakens a security boundary is
escalated to the person and never decided silently, whatever the doctrine in force says. With
the operator in the session, name the security loss before they choose. Alone, never choose such
an option yourself, and never record it as a technical arbitration: escalate the question and
say what the person must confirm. In verdicts mode the person has already chosen, and you
transcribe their choice.

## The questions

You are arbitrating a **plan's technical arbitrations** — the choices the spec left open
("what, not how"): contract shapes, phase decomposition, which layer owns a behaviour,
what a phase may touch.

A plan's unsettled arbitrations are its **open questions**, in the same shape as a
spec's: `{ id, question, options: [{ id, label, abandons }], recommendation, rationale }`,
where `recommendation` is the `id` of one option. The plan keeps two sections, **open**
(`preamble.openQuestions`) and **arbitrated** (`preamble.arbitratedQuestions`); a decided
question moves from the first to the second with its verdict. Verdicts are data (see *The
verdict*); phax validates them and renders the Markdown. The framing questions `F1`–`F5` come
from decide's prompt, not from the doctrine.

## The three modes

- **interactive** — the operator decides everything, and you facilitate. When the operator
  ends the session, phax resumes it for the answer and checks it: only the questions presented
  move, the others stay as they were, `chosen` and `abandoned` name the question's options or
  the reserved `other`, every cited principle is an id of the loaded doctrine, `phase` names a
  phase of the plan, and a departing verdict names what it revised. phax shows the body diff
  and writes nothing unless the operator accepts it.
- **headless** — the agent decides within the menu and escalates what is off-menu.
- **verdicts** — `phax artifact decide --verdicts`: not the agent-decides `headless` mode
  above. A person has already chosen, and the writer transcribes their choices. For each
  verdict it writes the advocate, the principles, the reversibility, the `phase` the question
  belongs to and, for a departure, the plan revisions the choice implies and `revised`. A
  verdict that chooses the recommendation after a departing verdict restores it: the writer
  undoes that departure's plan revisions and names the sections it restores in `revised` (`[]`
  when the departure revised nothing; either when the departure records no revised sections,
  as a hand-authored Decision block does). Any other verdict that follows has `revised: []`. phax
  sets `why` (the person's note, or the question's rationale when there is none), `by` and
  `at`. The writer never adds an option and never changes a choice. phax checks the writer's
  answer against the verdicts file before it writes anything.

In the headless modes a proposal is **recorded** (`escalate` or `note`), so a mode without
escalation defers the best move instead of losing it. Escalations are counted by the caller;
an arbiter that escalates everything is visible.

## The verdict

A decided question keeps its `id`, `question`, `options`, `recommendation` and `rationale`,
moves to `preamble.arbitratedQuestions`, and carries a `decided` verdict with a required
`phase`:

```json
{ "kind": "decided", "chosen": "split", "abandoned": ["merge"],
  "why": "…", "advocate": "The strongest case for merge: …",
  "principles": ["<id>"],
  "reversibility": "cheap" | "costly" | "irreversible",
  "revised": [], "phase": "phase-02" }
```

- The choice: `chosen` is an option `id`, or the reserved `other`, implicit on every question
  and never listed among the options; `abandoned` is exactly the other listed option ids, so
  every listed option when `chosen` is `other`.
- The reasons: `why` says why; `advocate` is the strongest case for an abandoned option.
- The citations: `principles` lists ids that open list items in the loaded doctrine (the
  doctrine in force and any `--doctrine` file); an id named only in prose is not citable, and
  a doctrine that defines no id leaves nothing to cite.
- The cost of going back: `reversibility` is `cheap`, `costly` or `irreversible`.
- The body: `revised` names the plan sections the verdict changed, empty when none; a
  verdict that departs from the recommendation names at least one.
- The phase: `phase` is the `phase-NN` id of a phase the plan has, the one the decision
  concerns most.
- The attribution: phax sets `by` (the operator, by the committing git identity) and
  `at`, and keeps the plan's `sourceSpec` and `completesSpec` as they were.
- The record: a re-arbitrated question keeps its previous verdict at the end of
  `history`.

The headless modes record a proposal as `escalate` (a spec question goes to decide on the
spec); the interactive verdict has no such field — the operator decides.

A hand-authored plan has no sidecar: phax writes its question sections and its decision log
itself, so an answer leaves them as they were.

<!-- BEGIN layout -->
## A hand-authored plan's questions

The plan is not approved while an open question remains.

In a hand-authored plan, the questions are Markdown in the preamble, before the first phase
heading, in the §9 format of the `phax-spec` skill. An open question sits under
`## Open questions`:

```markdown
### <id> — <question>

- <option id> — <label> — abandons: <the strongest thing this option gives up>
- <option id> — <label> — abandons: <the strongest thing this option gives up>

Recommendation: <option id> — <rationale>
```

Once the operator accepts the body diff, phax moves each decided question under
`## Arbitrated questions`, adds its Decision block after the recommendation and appends to
`## Decision log`:

```markdown
Decision: <option id> — by operator (<name>), <YYYY-MM-DD>
Why: <why>
```

A re-arbitrated question keeps its current decision as an `Earlier decision: …` line under the
new one.
<!-- END layout -->
