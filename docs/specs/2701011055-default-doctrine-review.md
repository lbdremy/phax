---
status: Draft
date: 2027-01-01
audience: implementation planning with Claude Code
scope: functional behavior and consumption surface
---
# Default doctrine review: the five default doctrines say what phax's history shows to work

## 1. Context

phax sends every authoring, review and decide session two texts. The contract states what phax checks. The doctrine states how to do the work well. Five default doctrines exist: spec, planning, review, decide-spec and decide-plan. A project that has no file under `.phax/doctrine/` follows the default, and `docs/your-doctrine.md` tells a project that wants its own doctrine to start by copying the default. `customizable-authoring-skills` (0.52.0) split each skill into a contract and a doctrine line by line, so the doctrines still hold rules from 2026-06 and 2026-09.

The decide doctrines give citable ids: `E0`, `C1`–`C5`, `S1`–`S10` and `P1`–`P9`. Past verdicts cite them, and their decision records and sidecars are kept. The planning doctrine holds a region generated from `PHASE_MODEL_POLICY`:

- Default: `claude-sonnet-5-6` at `medium`.

`P6` of decide-plan, written by hand, says "default Opus-tier, Sonnet for mechanical work".

The repository's own history gives the counts this spec relies on. The 26 specs of December have a median of 6,453 words, and the shortest has 4,010. Of December's 29 plans, 25 have six phases or more, and 100 of their 264 phases plan eleven files or more. In 154 of those phases, more than three optional files are listed. The 75 code reviews from 2026-10-28 to 2026-12-31 found 55 findings of severity bug, and 39 of them escaped as omission (22) or unexplored-input (17). The operator departed from the recommendation in 46 of 378 decided questions, several times toward the less strict option, with a reason that no principle states. Together, the five texts hold 8,208 words.

Ground read:

- `.claude/skills/phax-spec-doctrine/SKILL.md` — The 1–3 pages rule appears three times (size section, rules of thumb, review checklist). The no-shim rule names "phax's schema policy". No rule asks what each input can be or what must not change.
- `.claude/skills/phax-planning-doctrine/SKILL.md` — The generated phase-model-policy region gives the default as claude-sonnet-5-6 at medium. The anti-patterns list the {#phase-NN-<slug>} anchor, which is an extraction rule. The spike section names microVM escape and live egress, and uses "rapatriates" and "à vide". Nothing says to put risk first, and "Implement inside-out" leaves the join between the parts to the end.
- `.claude/skills/phax-decide-plan-doctrine/SKILL.md` — P2 calls six phases or eleven files smells, P5 sets three optional files per phase, and P6 says "default Opus-tier, Sonnet for mechanical work", written by hand.
- `.claude/skills/phax-decide-spec-doctrine/SKILL.md` — Step 2 names S0 in parentheses, so it cannot be cited. S2 allows a deviation only toward the stricter option and S3 says refuse rather than warn. The ground, the pairs and the precedence are word for word the same as in decide-plan.
- `.claude/skills/phax-review-doctrine/SKILL.md` — Defines the escapes omission and unexplored-input, which the review looks for after the code is written.
- `docs/your-doctrine.md` — A project file replaces the default whole and receives no later improvement. Owners are told to start by copying the default. Lint and the gate never read a doctrine. A citable id is a backticked name that opens a list item.
- `tests/unit/doctrine/principles.test.ts` — Pins the citable ids of each decide doctrine in document order ("S0 stays prose").
- `tests/unit/doctrine/skillSplit.test.ts` — Pins the split between each contract and its doctrine, and where the generated phase-model-policy region sits.
- `scripts/generate-model-catalog.ts` — Writes the phase-model-policy region between the BEGIN/END generated markers from PHASE_MODEL_POLICY.
- `AGENTS.md` — phax's own instructions already state "No back-compat shims in persisted schemas".

## 2. Problem

The defaults contradict themselves, and they ask for things the work does not do. `P6` names a default model that the generated policy contradicts. The 1–3 page limit on specs, the six-phase and eleven-file smells of `P2`, and the three optional files of `P5` are broken by nearly every spec and plan. A number that is always broken teaches an agent that the doctrine's numbers do not count.

Some text is in the wrong place. One anti-pattern restates an extraction rule the contract owns. Several examples only make sense in phax's own repository (the schema policy, knip, microVM escape, live egress) or use French words. `S0` looks like a principle, yet no verdict can cite it.

The rules that the history asks for are missing. Most bugs come from inputs and cases that nobody asked about before the code existed, and the spec and planning doctrines never ask for them. No doctrine asks what must stay unchanged, to put the riskiest phase first, or to join a new path end to end before filling it. The decide doctrines only let a decision go toward the stricter option. So an agent deciding alone would refuse where the operator, with a reason, chose less: no mechanism without a need, a warning rather than a stop in a run that should stay autonomous, and no gesture when the person has nothing to learn.

All of this reaches every project that has no doctrine of its own, and every project that copies the default.

## 3. Product goal

The five default doctrines agree with each other and with the generated model policy. They hold no number that good work breaks and no rule a contract already owns. Every example in them makes sense in any project. They add the rules that phax's own bugs and decisions ask for: cover each input case before the code, state what must not change, put the risk first, join a new path thinly first, and choose less when nothing needs more. The ids that past verdicts cite keep their meaning, and the texts grow no longer.

> A default doctrine rule stays only if phax's own specs, plans, reviews and decisions show that following it works, and every rule is written so that any project can follow it.

## 4. Terminology

- **default doctrine** — One of the five texts phax sends when the project has no file of its own under `.phax/doctrine/`: phax-spec-doctrine, phax-planning-doctrine, phax-review-doctrine, phax-decide-spec-doctrine, phax-decide-plan-doctrine.
- **citable id** — A backticked name that opens a list item of a decide doctrine, such as `S3`, and that a verdict may cite.
- **retired id** — A citable id that no longer opens a list item in any default doctrine. It is never given to another rule.
- **input case** — One of the states an input, or a step of the surface, can be in that is not the happy path: empty, too large, malformed, interrupted, or already done by an earlier attempt.
- **frame** — The behaviour that a change must leave exactly as it is, as distinct from the non-goals, which bound the work rather than its effects.
- **thin path** — The narrowest slice of a new path through the code that runs end to end, before any part of it is complete (a walking skeleton).
- **named need** — A reader, consumer or failure that a mechanism, check, report or gesture exists to serve, named in the decision that adds it.
- **base practice** — In the terms of `project-doctrine`: a rule that any project should follow, whatever its taste.
- **taste** — In the terms of `project-doctrine`: a rule that a project may reasonably set another way.
- **generated region** — The block of the planning doctrine between `<!-- BEGIN generated: phase-model-policy -->` and its END marker, written from the phase-model policy.
- **model name** — A catalog model id (such as `claude-opus-5-6`) or the name of one of the catalog's model families (Opus, Sonnet, Haiku, Fable, and any other family the catalog holds).

## 5. Functional requirements

### 5.1 The decide-plan doctrine names no default model

The default decide-plan doctrine shall state its model principle by reference to the phase-model policy of the planning doctrine in force, naming no model, tier or effort as a default.

### 5.2 A model name outside the generated region fails the tests

IF any default doctrine names a model name, whether a catalog model id or a model family of the catalog, anywhere outside the generated region THEN the test suite SHALL fail, naming the doctrine and the model name.

### 5.3 A spec is bounded by scope

The default spec doctrine shall bound a spec by its scope, as one change that a person can approve in one read, and shall hold no page limit.

### 5.4 No size number that good plans break

The default decide-plan doctrine shall hold no phase count, planned-file count or optional-file quota that more than half of December's 29 plans break, and P2 shall keep its rule to split by surface and not by size.

### 5.5 The planning doctrine repeats no rule of the extraction

The default planning doctrine shall hold no rule about the format of a plan that the planning contract or the extraction enforces.

### 5.6 Every example makes sense in any project

The default doctrines shall hold no example, tool name or policy that only phax's own repository would understand, and no word that is not English.

### 5.7 S0 is no longer an id

The default decide-spec doctrine shall state its step of arguing for the abandoned option without the id S0.

### 5.8 An id keeps its meaning or is retired

The default decide doctrines shall keep the meaning of every id that opens a list item before the change, or retire it, and shall give each new principle an id that no past verdict could cite.

### 5.9 The spec asks what each input can be

The default spec doctrine shall ask, for each input and each step of the surface, what happens in each input case. Each case is answered by an unwanted-pattern requirement or by a non-goal that names it as left out on purpose.

### 5.10 The plan tests each input case

The default planning doctrine shall ask for a Test strategy line for each input case that the source spec answers with a requirement.

### 5.11 The spec states what must not change

The default spec doctrine shall ask for the behaviour that the change must leave as it is, next to the surface that shows it, and for an acceptance criterion wherever a test can hold it.

### 5.12 The plan puts the risk first

The default planning doctrine shall ask which phase is most likely to prove the plan wrong, and shall place that phase as early as its dependencies allow.

### 5.13 A new path is joined before it is filled

WHERE a plan opens a path that the code does not have yet, THE default planning doctrine SHALL ask for the thin path to be connected end to end before its parts are filled.

### 5.14 A mechanism needs a named need

The default decide doctrines shall each hold a principle under which an option that adds a mechanism, check, report or gesture with no named need is not a candidate, however strict it is, and which states that answering an input that can exist is not a mechanism and stays owed, without citing an id of the other decide doctrine.

### 5.15 An unattended process stops only on a loss

The default decide doctrines shall each hold a principle under which a process that runs without a person stops only when continuing would lose or hide something, and otherwise records a warning where the person will read it.

### 5.16 The new principles have a place in the precedence

The default decide doctrines shall state where the named-need and keep-going principles rank among the pairs, below the contract's security floor, with the same words in both doctrines.

### 5.17 The texts grow no longer

The five default doctrines together shall hold at most 8,208 words.

### 5.18 A project doctrine is unaffected

IF a project has its own doctrine file for a kind of work THEN the text phax sends for that kind SHALL be the same as before the change.

### 5.19 Past records stay as they are

The change shall leave every decision record and every sidecar of a past decision byte for byte as it was.

### 5.20 The upgrade page lists what changed

The upgrading page shall list, under the release that ships the change, each default doctrine rule that was added, changed or removed, and each id that was added or retired.

## 6. Surface

### file: phax-decide-plan-doctrine, principle P6 — normative

Summary: A decision on a plan follows the same default model as the planning doctrine, instead of a second default that contradicts it.

before:

    - `P6` (`C4`) **Model and effort are the planner's.** No doctrine fixes effort by phase kind.
      Follow the catalog rule of the planning skill (default Opus-tier, Sonnet for
      mechanical work, a stated reason for anything above, the lowest effort that
      succeeds); the usage guard protects the operator's margin.

after:

    - `P6` (`C4`) **Model and effort are the planner's.** No doctrine fixes effort by phase kind.
      Follow the phase-model policy of the planning doctrine in force: its default, its
      stronger and lighter cases, and a stated reason for any other model; the usage guard
      protects the operator's margin.

### internal: doctrine model-name test — indicative

Summary: When a default doctrine names a model or a model family outside the generated policy, the test suite fails and names the doctrine and the name.

    FAIL  default doctrines name no model outside the phase-model-policy region
      phax-decide-plan-doctrine names "Opus" outside the generated region
      phax-decide-plan-doctrine names "Sonnet" outside the generated region

### file: phax-spec-doctrine, size rule — indicative

Summary: A spec is held to one change that a person can approve in one read, not to a page count.

before:

    - Keep a spec to **1–3 pages**. If it grows past that, the feature is too big — split it into
      separate specs. A bounded spec is what makes the `Draft → Approved` gate meaningful.

after:

    - **One spec, one change a person approves in one read.** When approving it means deciding
      two things that could ship apart, split it into two specs. A bounded spec is what makes
      the `Draft → Approved` gate meaningful.

### file: phax-decide-plan-doctrine, principles P2 and P5 — indicative

Summary: A plan's size follows its surface, and no count tells the planner to split a plan that good plans never split.

before:

    - `P2` (`C5`) **Split by surface, not by size.** ... Six phases or eleven planned files in one
      phase are *smells* that make you ask the question; they are not the rule.
    - `P5` (`C3`) **Optional files: three per phase, named.** Regenerated artifacts ... are
      declared once at plan level as *regenerated files*, outside the quota. A phase that
      needs more splits or declares.

after:

    - `P2` (`C5`) **Split by surface, not by size.** Each plan ships a piece of surface that is
      useful on its own; split when two pieces are useful separately, never split a piece
      that is only useful whole.
    - `P5` (`C3`) **Optional files named.** Each optional file is one the phase may really touch.
      Regenerated artifacts are declared once at plan level as *regenerated files*.

### file: phax-planning-doctrine, anti-patterns and spike section — indicative

Summary: The planning doctrine no longer repeats the anchor rule the contract owns, and its spike advice reads the same in any project.

before:

    - Skipping the `{#phase-NN-<slug>}` anchor — the extraction uses it as the
      `planMarkdownAnchor` field and will error without it.
    ...
      A closing synthesis phase rapatriates the judgment into a go/no-go.
    ...
      Gates passing trivially ("à vide") is acceptable for a spike
    ...
      real-world effects (a microVM escape, a live egress block).

after:

      A closing synthesis phase brings the judgment back into a go/no-go.
    ...
      Gates that pass with nothing to check are acceptable for a spike
    ...
      real-world effects (a live service's answer, a network rule taking effect).

### file: phax-spec-doctrine, compatibility rule — indicative

Summary: The spec doctrine asks every spec to state the project's own compatibility policy, rather than quoting phax's.

before:

    - **No back-compat shims in persisted behavior.** Consistent with phax's schema policy: new
      fields/behaviors are required, removed ones are removed (rejected at validation), not retained
      as ignored-optional. Say so in the spec when it applies.

after:

    - **State the compatibility policy for what is persisted.** When the change adds or removes a
      stored field or behavior, say whether older data is migrated, accepted or refused, as the
      project's own policy sets it.

### file: phax-decide-spec-doctrine, step 2 — normative

Summary: Arguing for the abandoned option remains a step of deciding, and no longer looks like a principle that a verdict could cite.

before:

    2. **Argue for the abandoned option first** (`S0`). Write one sentence for the option the
       recommendation gives up, as its strongest advocate would.

after:

    2. **Argue for the abandoned option first.** Write one sentence for the option the
       recommendation gives up, as its strongest advocate would.

### file: phax-spec-doctrine, input cases and frame — indicative

Summary: A spec author is asked, before any code exists, what each input can be and what the change must leave as it is.

    ## Ask what each input can be

    For each input and each step of the surface, ask what happens when it is empty, too
    large, malformed, interrupted, or already done by an earlier attempt. Answer each case
    with an `unwanted` requirement, or name it in the non-goals as left out on purpose.

    ## Say what must not change

    Next to the surface the change touches, state the behaviour it must leave as it is.
    Give it an acceptance criterion wherever a test can hold it.

### file: phax-planning-doctrine, risk, thin path and input-case tests — indicative

Summary: A planner puts the phase most likely to prove the plan wrong first, joins a new path end to end before filling it, and tests each input case the spec answers.

before:

    - **Implement inside-out.** Order the work from the parts others depend on to
      the surface, so the surface never claims a behavior the core does not yet
      provide.

after:

    - **Implement inside-out.** Order the work from the parts others depend on to
      the surface, so the surface never claims a behavior the core does not yet
      provide.
    - **Put the risk first.** Ask which phase could prove the plan wrong, and place it as
      early as its dependencies allow.
    - **Join a new path before filling it.** When the plan opens a path the code does not
      have, connect its thinnest slice end to end first, then fill it inside-out.
    - **One test line per input case** that the spec answers with a requirement.

### file: phax-decide-spec-doctrine and phax-decide-plan-doctrine, choosing less — indicative

Summary: A decision may choose the less strict option when nothing needs the mechanism, or when an unattended process can go on without losing or hiding anything, and cite a principle for it.

before:

    - `S10` (`C5`) **Words for the reader.** ...

    - `P9` (`C1`) **Amend, don't drift.** ...

after:

    - `S11` (`C5`) **A mechanism needs a named need.** A check, report, gesture or step that
      no named reader, consumer or failure asks for is not a candidate, however strict.
      Answering an input that can exist is not a mechanism: it stays owed.
    - `S12` (`C2`) **Stop only on a loss.** A process that runs without a person stops only
      when going on would lose or hide something; otherwise it goes on and records a
      warning where the person will read it. Refusing an input before work starts stays `S3`.

    - `P10` (`C5`) **A mechanism needs a named need.** A check, report, gesture or step that
      no named reader, consumer or failure asks for is not a candidate, however strict.
      Answering an input that can exist is not a mechanism: it stays owed.
    - `P11` (`C2`) **Stop only on a loss.** (same text)

### file: phax-decide-spec-doctrine and phax-decide-plan-doctrine, precedence when two pairs conflict — indicative

Summary: Both decide doctrines rank choosing less in the same order: a mechanism nobody needs is never a candidate, an unattended process stops only on a loss, and the security floor stays above everything.

before:

    1. `E0` is eligibility, not a tie-breaker: an option that leaves something implicit is
       not a candidate.
    2. Ask who consumes: ...
    3. `C2` beats `C1` only when the existing thing is loose — a principle is violated;
       otherwise `C1`, the existing default stands. A refusal that widens the artifact is not
       "strict", it belongs to another artifact.
    4. Among what remains, `C4`: ...

after:

    1. `E0` and the named need are eligibility, not tie-breakers. An option that leaves
       something implicit, or that adds a mechanism nobody named a need for, is not a candidate.
    2. Ask who consumes: ...
    3. `C2` beats `C1` only when the existing thing is loose — a principle is violated;
       otherwise `C1`, the existing default stands. A refusal that widens the artifact is not
       "strict", it belongs to another artifact. For a process that runs without a person,
       `C2` does not ask for a stop: it stops only when going on would lose or hide something.
    4. Among what remains, `C4`: ...

    Nothing in this order lowers the security floor that the contract states.

### file: docs/upgrading.md — indicative

Summary: An owner who copied a default doctrine can read which rules changed and choose which to take into their copy.

    ### 0.55.0 — the default doctrines changed

    If you copied a default doctrine into `.phax/doctrine/`, your copy did not change.

    - Spec: the 1–3 page limit became one change approved in one read; new sections ask
      what each input can be and what must not change.
    - Planning: risk first; join a new path before filling it; one test line per input case.
    - Decide-spec: `S0` is retired; `S11` and `S12` are new.
    - Decide-plan: `P6` points to the planning policy; `P2` and `P5` lose their counts;
      `P10` and `P11` are new.

## 7. Non-goals

- The contracts, the JSON formats of specs, plans and verdicts, and what `phax plans lint` or the gate refuse. The only new check is the model-name test.
- The project doctrine document, its entries and its commands, which belong to `project-doctrine`.
- Merging a project's doctrine with the default. A project file still replaces the default whole.
- Changing `PHASE_MODEL_POLICY` or the generated region's text.
- Removing the ground and pair section that the two decide doctrines and `phax-decide-review` share word for word.
- Linting specs for size, input cases or a frame. Every new rule remains a request to the agent.
- Rewriting past specs, plans or verdicts to the new rules.

## 8. Acceptance criteria

### P6 names no default model

Given the default decide-plan doctrine after the change, when its `P6` list item is read, then it names no catalog model id, no tier word (Opus, Sonnet, Haiku) and no effort level, and it refers to the planning doctrine's phase-model policy. (refs §5.1)

### A stray model name fails the suite

Given a copy of the default decide-plan doctrine whose `P6` holds the old text "default Opus-tier, Sonnet for mechanical work", and a copy of a default doctrine with `claude-opus-5-6` added outside the generated region, when the doctrine model-name test runs against each copy, then it fails on both, and its messages name the doctrine and "Opus" and "Sonnet" for the first and `claude-opus-5-6` for the second. The five default doctrines after the change pass, including the model names inside the generated region. (refs §5.2)

### No page limit in the spec doctrine

Given the default spec doctrine after the change, when it is searched for a page count, then no occurrence of "pages" as a limit remains, and the size rule, the rules of thumb and the review checklist each bound a spec by one change approved in one read. (refs §5.3)

### No size count that good plans break

Given the default decide-plan doctrine after the change, and December's 29 plan sidecars, when every phase count, planned-file count or optional-file quota in `P2` and `P5` is checked against those plans, then none is broken by more than half of them, and `P2` still states "Split by surface, not by size". (refs §5.4)

### The anchor rule leaves the planning doctrine

Given the default planning doctrine after the change, when it is searched for `{#phase-NN-<slug>}` and `planMarkdownAnchor`, then neither occurs. (refs §5.5)

### No phax-only example or French word

Given the five default doctrines after the change, when they are searched for "phax's schema policy", "knip", "microVM", "egress", "rapatriates" and "à vide", then none occurs. (refs §5.6)

### S0 is gone and stays unused

Given the default decide-spec doctrine after the change, when its text is searched for `S0`, and its citable ids are read, then `S0` occurs nowhere, step 2 still asks for the advocate sentence, and no citable id is `S0`. (refs §5.7)

### Old ids keep their place, new ids are new

Given the default decide doctrines after the change, when their citable ids are read in document order, then decide-spec defines `E0`, `C1`–`C5` and `S1`–`S12`, decide-plan defines `E0`, `C1`–`C5` and `P1`–`P11`, and the title of each of `S1`–`S10` and `P1`–`P9` is unchanged. (refs §5.8)

### The spec doctrine asks for each input case

Given the default spec doctrine after the change, when its section on inputs is read, then it names empty, too large, malformed, interrupted and already done, and it sends each case either to an `unwanted` requirement or to a non-goal. (refs §5.9)

### The planning doctrine asks a test line per case

Given the default planning doctrine after the change, when its test guidance is read, then it asks for one Test strategy line for each input case that the spec answers with a requirement. (refs §5.10)

### The spec doctrine asks what must not change

Given the default spec doctrine after the change, when its guidance on the surface is read, then it asks for the behaviour to be left as it is next to the surface that shows it, and for an acceptance criterion where a test can hold it. (refs §5.11)

### The planning doctrine puts risk first

Given the default planning doctrine after the change, when its ordering guidance is read, then it asks which phase could prove the plan wrong, and to place that phase as early as its dependencies allow. (refs §5.12)

### The planning doctrine joins a new path first

Given the default planning doctrine after the change, when its ordering guidance is read, then it asks a plan that opens a new path to connect a thin slice end to end before filling it, and keeps "Implement inside-out" for the filling. (refs §5.13)

### Both decide doctrines hold the named-need principle

Given the default decide-spec and decide-plan doctrines after the change, when their principles are read, then `S11` and `P10` each state that an option adding a mechanism, check, report or gesture with no named need is not a candidate, and that answering an input that can exist is not a mechanism and stays owed, and `P10` cites no `S` id. (refs §5.14)

### Both decide doctrines hold the keep-going principle

Given the default decide-spec and decide-plan doctrines after the change, when their principles are read, then `S12` and `P11` each state that an unattended process stops only when going on would lose or hide something, and otherwise records a warning where the person reads it, and `S3` is unchanged. (refs §5.15)

### The precedence places the new principles identically

Given the default decide-spec and decide-plan doctrines after the change, when their "Precedence when two pairs conflict" sections are compared, then both have the same words. Item 1 makes the named need part of eligibility beside `E0`, item 3 says that `C2` asks an unattended process to stop only when going on would lose or hide something, a closing sentence says that nothing in the order lowers the contract's security floor, and the section names no `S` or `P` id. (refs §5.16)

### The texts grow no longer

Given the five default doctrines after the change, when their words are counted the way the 8,208 baseline was counted, then the total is at most 8,208. (refs §5.17)

### A project file is sent unchanged

Given a repository with its own `.phax/doctrine/plan.md`, when a headless plan session is started before and after the change, then the doctrine text sent, and its sha256 in the authoring record, are the same. (refs §5.18)

### Past records stay byte for byte

Given the repository's decision records and sidecars from before the change, when the change is applied, then git reports no change to any of them. (refs §5.19)

### The upgrading page lists the changes

Given `docs/upgrading.md` after the change, when the entry for the release that ships it is read, then it names each added, changed and removed rule of the five doctrines, the retired `S0` and the new `S11`, `S12`, `P10` and `P11`, and says that a copied doctrine did not change. (refs §5.20)

## 9. Open questions

### q-spec-bound — What bounds a spec now: only the question of scope, or a word count beside it that every good spec of December passes?

- scope-only — Only the scope: one change that a person approves in one read — abandons: a quick check that an agent can apply to its own draft without judgment
- scope-and-count — The scope, and a word ceiling set above December's largest good spec — abandons: a bound that means something, since a ceiling chosen so that every spec passes stops none and invites padding up to it

Recommendation: scope-only — phax lints no spec, so either option stays a request. A number set to pass everything repeats the mistake that the 1–3 pages rule made. What the approval gate actually judges is whether one read settles one change.

### q-plan-smells — What do the smells of P2 and the quota of P5 become: new numbers recounted from December's plans, or no number?

- recount — New numbers, set after counting without the regenerated files — abandons: a rule with no number to outgrow, since every count taken from today's plans ages the way the old ones did
- no-number — No number: P2 keeps split by surface, and P5 keeps every optional file named — abandons: a mechanical prompt that makes the planner ask whether to split

Recommendation: no-number — A plan's size follows its surface, and P2's own principle already says so. The regenerated files that P5 asks to declare once probably explain much of the optional-file count. The planner should still count them before writing the new text, and if it finds that they do not, it should raise this question again.

### q-frame-home — Where does a spec write what must not change, given that the spec format stays as it is?

- as-requirements — As requirements of their own ("The system shall keep …"), each traced by a criterion, with a frame that no test can hold written as a non-goal — abandons: seeing the frame at a glance, since it is mixed with the new behaviour in the requirements section
- in-surface — In the surface section, as elements whose before and after are the same — abandons: truthful release notes, which print every surface element as something the consumer sees differently
- in-non-goals — In the non-goals, under a heading of their own — abandons: a test, because non-goals are not traced to any criterion

Recommendation: as-requirements — A frame is behaviour, so EARS already expresses it, and the traceability check then guarantees that it has a criterion. This spec writes its own frame that way (the project-untouched and records-untouched requirements).

### q-warning — How does a decision allow a warning instead of a stop without weakening S3?

- own-principle — A principle of its own (S12 and P11), ranked in the precedence below the security floor, with S3 left unchanged for inputs refused before work starts — abandons: one place to read about refusals, so a reader of S3 alone may miss the case
- s3-exception — An exception written into S3 — abandons: the meaning of S3 that past verdicts cited, which breaks the rule that an id keeps its meaning or is retired

Recommendation: own-principle — The ids that past verdicts cite must keep their meaning, and S3 was cited as unconditional. A new principle scoped to unattended processes leaves those verdicts true. The security floor belongs to the contract and stays above both.

### q-order — Does this change ship before or after `project-doctrine`?

- before — Before: this spec changes texts only, and project-doctrine then sorts rules that are right — abandons: sorting once, since project-doctrine's Draft must be revised to the new rules (its q-legacy is stale already)
- after — After: project-doctrine sorts the current rules first — abandons: a correct sort, since it would file rules that this change removes or rewrites

Recommendation: before — The base-or-taste labels given in this spec's planning note let `project-doctrine` adopt the sort without doing it again, and that Draft already needs revising for 0.52.0.

## 9b. Arbitrated questions

None.

## 10. Implementation-planning note

Settled:

- Only the texts of the five default doctrines change, plus one doctrine test and the upgrading page. The contracts, formats, lint and gate are not touched.
- The id `S0` is retired rather than made citable. Arguing for the abandoned option is a step of the procedure, and the verdict's `advocate` field already records it. `S0` is never reused.
- The schema policy leaves the default spec doctrine and is rewritten as a request to state the project's own compatibility policy. phax's no-shim policy already lives in its AGENTS.md, which its sessions load, so phax adds no `.phax/doctrine/spec.md` of its own (that file would replace the default whole).
- New ids are `S11`, `S12`, `P10` and `P11`. Every id from `S1`–`S10`, `P1`–`P9`, `E0` and `C1`–`C5` keeps its title and meaning. `P2`, `P5` and `P6` lose numbers and a wrong default but keep their principle.
- S2 keeps its meaning. The named-need principle removes options from candidacy before S2 picks the stricter of the ones that remain.
- The named-need principle does not contradict `S5`. Covering a state or input that can exist is not a mechanism, so `S11` and `P10` say that it stays owed. `P10` says so in its own words, without citing an `S` id.
- The model-name test looks for catalog model ids and for the names of the catalog's model families (Opus, Sonnet, Haiku, Fable, and the others), anywhere outside the generated region. The old `P6` holds no id, so a test that looked for ids alone would have passed it. Today `P6` is the only place in the default doctrines that names a family or an id outside that region.
- The count that `q-plan-smells` left to the planner was made on 2027-01-01 on December's 29 plans. Leaving out the regenerated files, 146 of the 264 phases still list more than three optional files, against 154 with them. So the regenerated files do not explain the count, which confirms that the quota of three does not describe the work.
- Base or taste, for the rules added or kept. Base: one change per spec approved in one read, ask what each input can be, state what must not change, put the risk first, arbitrate on what each option abandons, acceptance tests written first and frozen, fakes held to the real adapter by a contract suite, a review that starts from using the change, optional files named, state the compatibility policy, and a mechanism needs a named need. Taste: join a new path thinly first (it rests on the literature alone), split by surface and not by size (P2), the phase-model policy and P6, and stop an unattended process only on a loss (S12 and P11).
- Success is read from the records, not tested. Compare the share of omission and unexplored-input among the bug findings of code reviews (the baseline is 39 of 55) between runs whose spec and plan were authored under the old doctrine hashes and runs authored under the new ones.

Left open:

- The final wording of each rule, within its surface sketch and the 8,208-word ceiling.
- Whether the model-name test reads the catalog or a fixed list of model ids and families, and how it counts words, if it counts them.
- Which existing text is cut to pay for the additions, for example the spike section or lines that repeat the contract.

Constraints:

- A project with its own doctrine file sees no change in what its sessions receive.
- Decision records and the sidecars of past decisions stay byte for byte.
- The ground, pair and precedence section stays word for word the same in both decide doctrines, and names no `S` or `P` id, because the two doctrines number their principles differently.
- Every rule and example is written for any project.
- tests/unit/doctrine/principles.test.ts and skillSplit.test.ts are updated to the new ids and texts, and keep checking the split between each contract and its doctrine.
- Any edit to docs/upgrading.md follows the write-docs skill.

## 11. Docs page

Page: docs/upgrading.md

Reader: The owner of a project who copied a default doctrine into .phax/doctrine/ and does not receive the new defaults

Example: ### 0.55.0 — the default doctrines changed

If you copied a default doctrine into `.phax/doctrine/`, your copy did not change. The spec doctrine now asks what each input can be and what must not change, and it bounds a spec by one change approved in one read instead of 1–3 pages. The planning doctrine puts the riskiest phase first and joins a new path before filling it. In decide-spec, `S0` is retired and `S11` and `S12` are new. In decide-plan, `P6` points to the planning policy, `P2` and `P5` lose their counts, and `P10` and `P11` are new. Compare each with your copy and take what you want.
