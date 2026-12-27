---
name: phax-decide-spec
description: The contract for `phax artifact decide` on a spec — what a question and its verdict hold and what each field means, the three modes (interactive, headless, verdicts) and what phax checks in each, and the security floor. Follow it with the doctrine in force, .phax/doctrine/decide-spec.md or the phax-decide-spec-doctrine skill.
---

# phax decide spec contract

Use this skill when you arbitrate the open questions of a spec with `phax artifact decide`, with
the operator in the session or alone.

This skill is phax's **contract** for deciding a spec: what a verdict holds and what phax checks,
whatever else you follow. How to decide well is the **doctrine**. The doctrine in force
defines the principle ids a verdict may cite, and this contract defines none.

<!-- BEGIN pointer -->
The project doctrine for deciding a spec is `.phax/doctrine/decide-spec.md`: when that file exists,
follow it; otherwise follow the `phax-decide-spec-doctrine` skill. Where either contradicts this
contract, the contract applies. An agent that installed this skill alone also needs
`phax-decide-spec-doctrine`, because the principle ids come from the doctrine.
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
an option yourself: escalate the question and say what the person must confirm. In verdicts mode
the person has already chosen, and you transcribe their choice.

## The questions

You are arbitrating the **open questions of a spec** (§9). Each question is
`{ id, question, options: [{ id, label, abandons }], recommendation, rationale }`: every
option names what it abandons, and `recommendation` is the `id` of one option. The spec
keeps two sections, **open** (`openQuestions`) and **arbitrated** (`arbitratedQuestions`);
a decided question moves from the first to the second with its verdict. Verdicts are data
(see *The verdict*); phax validates them and renders the Markdown. The framing questions
`F1`–`F5` come from decide's prompt, not from the doctrine.

## The three modes

- **interactive** — the operator decides everything, and you facilitate. When the operator
  ends the session, phax resumes it for the answer and checks it: only the questions presented
  move, the others stay as they were, `chosen` and `abandoned` name the question's options or
  the reserved `other`, every cited principle is an id of the loaded doctrine, and a departing
  verdict names what it revised. phax shows the body diff and writes nothing unless the
  operator accepts it.
- **headless** — the agent decides within the menu and escalates what is off-menu.
- **verdicts** — `phax artifact decide --verdicts`: not the agent-decides `headless` mode
  above. A person has already chosen, and the writer transcribes their choices. For each
  verdict it writes the advocate, the principles, the reversibility and, for a departure, the
  body revisions the choice implies and `revised`. A verdict that chooses the recommendation
  after a departing verdict restores it: the writer undoes that departure's body revisions and
  names the sections it restores in `revised` (`[]` when the departure revised nothing; either
  when the departure records no revised sections, as a hand-authored Decision block does). Any
  other verdict that follows has `revised: []`. phax sets `why` (the person's note, or the
  question's rationale when there is none), `by` and `at`. The writer never adds an option and
  never changes a choice. phax checks the writer's answer against the verdicts file before it
  writes anything.

In the headless modes a proposal is **recorded** (`escalate` or `note`), so a mode without
escalation defers the best move instead of losing it. Escalations are counted by the caller;
an arbiter that escalates everything is visible.

## The verdict

A decided question keeps its `id`, `question`, `options`, `recommendation` and
`rationale`, moves to `arbitratedQuestions`, and carries a `decided` verdict:

```json
{ "id": "Q1", "question": "…", "options": [ … ], "recommendation": "keep",
  "rationale": "…",
  "verdict": { "kind": "decided", "chosen": "keep", "abandoned": ["drop"],
    "why": "…", "advocate": "The strongest case for drop: …",
    "principles": ["<id>"],
    "reversibility": "cheap" | "costly" | "irreversible",
    "revised": [] },
  "history": [] }
```

- The choice: `chosen` is an option `id`, or the reserved `other`, implicit on every question
  and never listed among the options; `abandoned` is exactly the other listed option ids, so
  every listed option when `chosen` is `other`.
- The reasons: `why` says why; `advocate` is the strongest case for an abandoned option.
- The citations: `principles` lists ids that open list items in the loaded doctrine (the
  doctrine in force and any `--doctrine` file); an id named only in prose is not citable, and
  a doctrine that defines no id leaves nothing to cite.
- The cost of going back: `reversibility` is `cheap`, `costly` or `irreversible`.
- The body: `revised` names the body sections the verdict changed, empty when none. A
  verdict whose `chosen` departs from the recommendation revises the body it implies
  (requirements, surface, acceptance criteria) and names it here.
- The attribution: phax sets `by` (the operator, by the committing git identity) and
  `at`; a value given there is overwritten.
- The record: a re-arbitrated question keeps its previous verdict at the end of
  `history`.

Every field is required; an empty `why` is invalid, and a verdict that departs from the
recommendation cites the principle it rests on when the loaded doctrine defines one. Never edit
the spec's requirements to make a question disappear. The headless modes record a proposal as
`escalate` or `note`; the interactive verdict has no such field — the operator decides.

A hand-authored spec has no sidecar: phax writes its question sections and its decision log
itself, so an answer leaves them as they were.

<!-- BEGIN layout -->
## A hand-authored spec's questions

In a hand-authored spec, the questions are Markdown in the §9 format of the `phax-spec` skill.
An open question sits under `## 9. Open questions`:

```markdown
### <id> — <question>

- <option id> — <label> — abandons: <the strongest thing this option gives up>
- <option id> — <label> — abandons: <the strongest thing this option gives up>

Recommendation: <option id> — <rationale>
```

Once the operator accepts the body diff, phax moves each decided question under
`## 9b. Arbitrated questions`, adds its Decision block after the recommendation and appends to
`## 12. Decision log`:

```markdown
Decision: <option id> — by operator (<name>), <YYYY-MM-DD>
Why: <why>
```

A re-arbitrated question keeps its current decision as an `Earlier decision: …` line under the
new one.
<!-- END layout -->
