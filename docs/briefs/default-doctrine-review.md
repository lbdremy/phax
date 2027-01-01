Write the phax spec `default-doctrine-review`: the five default doctrines say what phax's own history shows to work.
Two of them stop contradicting each other, rules that no spec or plan follows are corrected or removed, and the
rules that the history asks for and no doctrine holds are added. Only the doctrine texts change.

## Why

The operator reread the default doctrines on 2027-01-01 and asked for their strengths and weaknesses, judged against
the engineering literature and against phax's own specs, plans, decisions and reviews. `customizable-authoring-skills`
(0.52.0) had split each skill into a contract and a doctrine, line by line, and had moved the doctrine's text almost
as it was. So the doctrines still hold rules from 2026-06 and 2026-09 that the work has left behind.

It matters more since the split, for two reasons. Every project without a file of its own under `.phax/doctrine/`
follows these texts, and a project that writes its own is told to start by copying them (`docs/your-doctrine.md`).

What holds and must survive the change: arbitrating on what each option abandons, the review that starts from using
the change and aims at what the tests cannot see, acceptance tests written first and frozen, and fakes held to the
real adapter by a contract suite.

## What was found

The counts below come from this repository: the sidecars under `docs/specs/` and `docs/plans/`, and the 75 code
reviews kept in the records from 2026-10-28 to 2026-12-31.

### Rules that contradict each other

1. **The default model.** The planning doctrine says `claude-sonnet-5-6` at `medium`, in a region generated from
   `PHASE_MODEL_POLICY` (`src/domain/routing/phaseModelPolicy.ts`). `P6` of `phax-decide-plan-doctrine` says "default
   Opus-tier, Sonnet for mechanical work". `P6` is written by hand, so nothing caught it when the policy changed.

### Rules that the work does not follow

2. **"Keep a spec to 1–3 pages"**, said three times in `phax-spec-doctrine`, the review checklist included. The 26
   specs of December have a median of 6,453 words, and the shortest has 4,010.
3. **"Six phases or eleven planned files in one phase are smells"** (`P2`). Of December's 29 plans, 25 have six phases
   or more, and 100 of their 264 phases plan eleven files or more.
4. **"Optional files: three per phase"** (`P5`). 154 of those 264 phases list more than three.

A rule that is nearly always broken teaches an agent that the doctrine's numbers do not count.

### Text that is in the wrong place

5. **Format in a doctrine.** "Skipping the `{#phase-NN-<slug>}` anchor" is among the planning doctrine's
   anti-patterns, although it is a rule of the extraction, which the contract already states. The triage of the split
   put it there.
6. **phax's own habits in every project's default.** "Consistent with phax's schema policy" (no back-compat shims), and
   the spike section's `knip`, microVM escape and live egress block. The section also keeps two French words,
   "rapatriates" and "à vide".
7. **`S0` looks like a principle and is not one.** Step 2 of `phax-decide-spec-doctrine` names it in parentheses. Only
   an id that opens a list item can be cited, so no verdict can cite it, and none does.

### What no doctrine says

8. **Ask what each input can be.** Of the 55 findings of severity `bug`, 22 escaped the tests as an `omission` and 17
   as an `unexplored-input`: 39 of 55. The review doctrine looks for both, after the code is written. The spec and
   planning doctrines never ask for them before. EARS has the pattern (`unwanted`, 655 of 2,642 requirements use it),
   but nothing says when one is owed: for each input and each step of the surface, what happens when it is empty, too
   large, malformed, interrupted, or already done by an earlier run.
9. **Say what must not change.** Non-goals bound the work and not its effects. Specification writers call the missing
   part the frame (Borgida, Mylopoulos and Reiter, "On the Frame Problem in Procedure Specifications", 1995; Meyer,
   "Framing the Frame Problem", 2015): "and nothing else changes" has to be said, or an implementation may change
   something else and still satisfy the specification. phax has a frame for files, since an unplanned edit is a
   deviation, and none for behaviour. Nine of the 120 briefs state one by hand, as an "Additive: …" constraint.
10. **Put the risk first.** No doctrine mentions it. Phases are cut by size, surface and dependency, so the part most
    likely to prove the plan wrong can come last. Fairbanks (*Just Enough Software Architecture*, 2010) sizes the design
    effort by the risk of failure, and the same question can order the phases.
11. **Connect the path before filling it.** "Implement inside-out" leaves the join between the parts to the last phases.
    Freeman and Pryce (*Growing Object-Oriented Software, Guided by Tests*) start from a walking skeleton, the
    thinnest slice that runs end to end. Their case is a new system. In phax's it applies when a plan opens a path that
    the code does not have yet, and an acceptance phase written first already covers part of it. No run was measured for
    this point, so it rests on the literature alone.
12. **When to choose less.** The operator departed from the recommendation in 46 of 378 decided questions. `S2` says to
    deviate only toward the stricter or more complete option and `S3` says to refuse rather than warn, yet several
    departures go the other way, each for a reason that no principle states:
    - **Nothing needs the mechanism.** `gate-tolerances-plan` q-writer-command-grant: no check, because the protected
      paths check already catches the case. `gate-tolerances` q-report-path: no report, because it would "prove nothing
      a command could not misreport".
    - **A run stays autonomous.** `phase-handoff-answered` q-asks: after two corrections, "a warning, not a stop", listed
      in the pull request and in the records.
    - **The person has nothing to learn.** `auto-migrate` q-trigger: whatever command they run first brings the project
      up to date.

    An agent that decides alone under today's text would take the stricter option each time.

## What phax has today, to read first

- The five texts: `.claude/skills/phax-{spec,planning,review,decide-spec,decide-plan}-doctrine/SKILL.md`, and the
  contract beside each (`phax-spec`, `phax-planning`, …), which applies over it.
- `docs/your-doctrine.md`: what a project replaces, and that lint and the gate never read a doctrine.
- `docs/briefs/archive/customizable-authoring-skills-triage.md`: where each line of the old skills went, and why.
- `src/domain/routing/phaseModelPolicy.ts` and `scripts/generate-model-catalog.ts`: the generated policy, and how a
  region of a skill file is held to the code.
- The tests that pin the texts: `tests/unit/doctrine/skillSplit.test.ts`, `tests/unit/doctrine/principles.test.ts`,
  `tests/unit/planningSkillAcceptance.test.ts`, `tests/unit/acceptanceWords.test.ts`.
- `phax-decide-review`, which no phax command loads and which repeats the ground and the five pairs. The same section
  is word for word in both decide doctrines.
- `docs/briefs/project-doctrine.md` and its Draft spec `docs/specs/2611051057-project-doctrine.md`: they sort the same
  rules into base practice and a project's taste. The Draft was written before the split, so its q-legacy asks about
  project copies that 0.52.0 already retired.

## Proposed changes

These are proposals from the reading, for the operator to confirm or change. Points 1 and 8 come first: one is an
error, and the other aims at where most of the bugs come from.

| Point | Change |
| --- | --- |
| 1 | `P6` stops naming a default and points to the planning doctrine's policy. A test fails when a doctrine names a default model outside the generated region. |
| 2 | The page limit becomes a question of scope: one spec holds one decision that a person can approve in one read. |
| 3, 4 | Each number is corrected to what good plans do, or removed. `P2` keeps its principle, to split by surface and not by size. |
| 5 | The line leaves the doctrine. |
| 6 | Each example is rewritten for any project, and the schema policy moves to phax's own `.phax/doctrine/spec.md` or to its `CLAUDE.md`. |
| 7 | `S0` becomes an entry of the list that a verdict can cite, or loses its id. |
| 8 | The spec doctrine asks the questions of point 8 for each input, and a case left out on purpose goes to the non-goals. The planning doctrine asks for a test line for each case. |
| 9 | The spec doctrine asks for the behaviour that must stay as it is, next to the surface that shows it, with a criterion when a test can hold it. |
| 10 | The planning doctrine asks what could prove the plan wrong, and puts that phase as early as its dependencies allow. |
| 11 | A plan that opens a new path connects it end to end, thinly, before it fills it. |
| 12 | The decide doctrines gain principles for choosing less, with their place in the precedence: a mechanism must have a named need, and a run stops only when going on would lose or hide something. |

## What the spec must cover

- **The new text of each rule**, shown before and after. The doctrines are the surface of this change.
- **Base or taste**, for each rule that it adds or keeps, in the terms of `project-doctrine`, so that the later spec
  does not sort them again.
- **The ids.** Past verdicts cite `S1`–`S10`, `P1`–`P9`, `E0` and `C1`–`C5`. An id keeps its meaning or is retired, and
  is never given to another rule.
- **How to tell that it worked.** The share of `omission` and `unexplored-input` among the bugs that reviews find, before
  and after, from the records. Authoring records carry the doctrine's hash, so the two groups can be told apart.
- **The length.** The five texts hold 8,208 words. What is added should replace what is removed, because a session
  reads the contract as well.
- **The upgrade note.** A project that copied a default does not receive any of this, and `docs/upgrading.md` says what
  changed, so that its owner can choose.

## Questions for the spec's §9

- **What bounds a spec now**: the question of scope alone, or a number beside it that a good spec of December would
  pass. phax lints plans and not specs, so either one stays a request.
- **What the smells of `P2` and `P5` become**: new numbers, or no number. A plan's size follows its surface, and many of
  the optional files may be regenerated ones that `P5` already asks to declare once for the plan. Count them first.
- **Where the frame is written**: in the surface section, as requirements of their own, or in the non-goals under a
  heading of their own. A new section would change the format, which is out of scope here.
- **How a warning is allowed without weakening `S3`**: an exception inside `S3`, or a principle of its own with its rank
  among the pairs. The security floor is the contract's and stays above both.
- **Before or after `project-doctrine`.** Recommended: before, because this changes texts only, and the other then sorts
  rules that are right.

## Out of scope

- The contracts, the JSON formats, and what `phax plans lint` or the gate refuse, beyond the test of point 1.
- The project doctrine document, its entries and its commands: `project-doctrine`.
- Merging a project's doctrine with the default. The project's file still replaces it whole.
- Changing `PHASE_MODEL_POLICY` itself.

## Constraints

- A project with its own doctrine file sees no change in what its sessions receive.
- Decision records and sidecars of past decisions stay byte for byte.
- Every rule is written for any project, with no example that only phax's own repository would understand.
- Keep the spec short, with only genuine §9 questions, each with its options, what each abandons and a recommended
  default.

Output: your final message is the spec document JSON and nothing else — no sentence before or after it, no code fence.
