Write the phax spec `schema-describes-format`: the JSON Schema of a spec or a plan is the only place that describes
its shape. What a field means moves into the schema as the field's description. The contract skills keep the rules
that a schema cannot state, and stop listing keys.

## Why

The operator, 2027-01-01: the format goes through schemas now, so describing it in the skills may no longer be
necessary, except for a provider that does not support schemas.

That exception does not need the description either. Every authoring prompt states the schema in full
(`src/domain/authoring/prompt.ts`), whatever the provider. Claude Code and Codex also receive it as an option, and
Mistral Vibe, which has no such option, reads it in the prompt (`docs/structured-answers.md`).

**The description has drifted, and no one noticed.** The "Headless authoring" section of `phax-spec` and of
`phax-planning` tells the session to write `version: 1`. The documents dropped that key in 0.32.0 (2026-10-30), and
they refuse an unknown key. Every headless session since then has received both instructions.

**The sessions follow the schema, not the description.** Of the authoring and revision sessions kept on the operator's
machine, 257 ran on Claude Code since that date and returned a structured answer. All 257 were told to write
`version`, and none of their 290 answers holds it. So the wrong line has cost nothing there, and the text that holds
it did nothing. Codex and Vibe were not counted.

**Nothing would catch the next drift.** The tests check that the section holds certain phrases
(`tests/unit/skills.test.ts`), and none compares the keys it names with the schema. A comparison made for this brief
found `version` as the only wrong name today.

## What phax has today, to read first

- The "Headless authoring" section of `.claude/skills/phax-spec/SKILL.md` (686 words of the 1,985 that a headless
  session receives) and of `.claude/skills/phax-planning/SKILL.md` (705 of 4,807). Each mixes the list of keys, the
  meaning of some of them, and rules that phax enforces.
- `src/schemas/specDocument.ts`, `src/schemas/planDocument.ts` and `src/schemas/questions.ts`. A field's description is
  an annotation (`Schema.annotate({ description })`), which `summary` and `assignmentReason` already use. Of the 102
  fields of the spec's schema, 10 carry one, and of the plan's 104, 15 do. Most of those are ids and dates.
- `src/domain/authoring/prompt.ts`: the prompt repeats several rules of the section, such as the JSON as the final
  message, no code fence, no file written, and `arbitratedQuestions` left empty.
- `src/domain/doctrine/contract.ts`: a headless session receives the contract without its layout blocks, and an
  interactive one receives them.
- "What a spec holds" and "What a plan holds", which say what each section means, for both kinds of session.
- `scripts/generate-model-catalog.ts`: how a region of a skill is generated from the code and held fresh.
- `docs/specs/archive/2612271038-customizable-authoring-skills.md`, §5.7: the contract states every rule that phax
  enforces and that the schema does not. Its brief already allowed the other half: where the schema can carry a
  sentence as a field's description, it may move there, "so that it is written once".

## The direction

1. **One place for the shape.** Keys, types, allowed values and what may be null are the schema's. No skill and no
   prompt lists them by hand.
2. **The meaning travels with the field.** What the name does not say becomes the field's description: what an
   `abandons` is, when `before` is null, what `assignmentReason` explains.
3. **The contract keeps the rules.** A rule stays in the text when it ties several fields together or reaches outside
   the document: every requirement has a criterion, a recommendation names one of its question's options, an edited
   file exists or an earlier phase creates it, the required commands, the security floor.
4. **Each rule is said once in a prompt**, by the contract or by the output instructions after it.
5. **A hand-written document keeps its layout.** An interactive agent writes Markdown, which no schema checks as it
   writes, so the layout blocks stay.

## What the spec must cover

- **The `version` line**, removed from both skills. It can also land alone, before this spec, as a small fix.
- **A triage of the two sections**, line by line: shape (removed), meaning (moved to a description), rule (kept), or
  repeated by the prompt (kept once). The same for the verdict example in `phax-decide-spec` and `phax-decide-plan`, and
  for the values in `phax-review`.
- **The descriptions**, in full, since they are what a session and a reader of the published schema will see.
- **A test that catches drift**: a key that a contract names, in backticks, exists in the schema of its document.
- **Proof that nothing is lost**: the same briefs authored before and after, on each provider, comparing the answers that
  are refused and the plans that fail lint. As a base, 35 of the 290 answers above were refused: 18 were not valid JSON,
  and 17 missed a required key, although the schema and the contract both name those keys.
- **Mistral Vibe**, which no option holds to the schema, so phax's decoder and its one corrective resume are the only
  check. It is the provider on which removing text could show.

## Questions for the spec's §9

- **Where an interactive agent reads what a field means**: a region of the contract generated from the schema's
  descriptions, as the model catalog is, or the text of "What a spec holds" kept by hand. The first keeps one source, and
  abandons prose written for a reader.
- **Whether a description is part of a format's version.** It changes the published schema and not what a document may
  hold. Say whether changing one moves the format's stamp.
- **Whether an authoring session gets a schema of its own.** Today it receives the shape of the saved document, with the
  fields of a verdict (`chosen`, `advocate`, `history`, …) that it may never fill, because `arbitratedQuestions` must be
  empty. A narrower schema would state the rule by itself, and abandons having one shape for the answer and the file.

## Out of scope

- The doctrines: `default-doctrine-review`. The two briefs touch different files and can land in either order.
- Changing what a spec or a plan holds, or what phax refuses.
- Having an interactive session answer in JSON, which would remove the Markdown layout altogether.
- Sending the schema only once when a provider also receives it as an option.

## Constraints

- No rule that phax enforces disappears from what a session reads. Each one is in the contract or in the schema.
- Saved documents stay byte for byte, and every answer accepted today is still accepted.
- Keep the spec short, with only genuine §9 questions, each with its options, what each abandons and a recommended
  default.

Output: your final message is the spec document JSON and nothing else — no sentence before or after it, no code fence.
