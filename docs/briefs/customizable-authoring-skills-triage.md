# Customizable authoring skills: the triage of each split skill

This file records where every block of each split skill went, so that a reviewer can check that
the split lost no rule and no advice. Each phase of the `customizable-authoring-skills` run that
splits a skill adds a section for it.

A skill is split three ways:

- `contract`: phax's rules, which hold whatever the doctrine says. The block stays in the
  contract skill, under its old name, outside any layout block, and every headless session of
  that kind receives it.
- `layout`: what only an interactive agent needs. That is the Markdown it writes by hand, and
  the steps that phax carries out itself for a headless session: creating and naming the file,
  setting its status, approving and archiving it. The block stays in the contract skill, between
  a `<!-- BEGIN layout -->` line and a `<!-- END layout -->` line, and no headless session
  receives it. A rule on what a headless session answers or does stays in `contract`, even when
  it names one of those steps, such as the rule that no phase of a plan runs a lifecycle command.
- `doctrine`: phax's habits, which a project may replace. The block moves to the default
  doctrine skill, `<old name>-doctrine`.

Each row names one block of the old SKILL.md (a heading, a paragraph, a list item, a table, or
one heading or placeholder of the old skeleton's fenced block) by its line range at the run's
base and its first words, and gives its destination. Every old line is in exactly one row. A
block that mixed a rule and an advice was rewritten into a rule sentence and an advice sentence:
its row gives the destination of its main part, and its note says `Split:` and where each other
part went. To check a section, read the old skill at the base, for example
`git show <base>:.claude/skills/phax-spec/SKILL.md | cat -n`, beside the new files.

## phax-spec

Split into `.claude/skills/phax-spec/SKILL.md` (contract and layout) and
`.claude/skills/phax-spec-doctrine/SKILL.md` (doctrine). Line numbers are those of the old
`phax-spec/SKILL.md` at the base of phase-01. The doctrine's section names are in quotes.

| Lines | First words | Destination | Note |
| --- | --- | --- | --- |
| 1–4 | `---` / `name: phax-spec` (the skill's frontmatter) | contract | Description rewritten to name the contract and the doctrine in force. `headlessContract` drops the frontmatter. |
| 6 | `# phax spec skill` | contract | Renamed `# phax spec contract`. |
| 8–9 | Use this skill when you are asked to write or review a **spec** | contract | |
| 11–14 | A phax spec is the **input spec** | doctrine | Under "What a spec is for". |
| 16 | `## Where the spec sits in the phax pipeline` | contract | |
| 18–21 | Fenced pipeline diagram `spec (this skill) → plan.md` | contract | |
| 23–28 | A spec is **functional behavior and consumption surface** | doctrine | Split: the rule is rewritten into the contract, after the diagram ("A spec states the change's functional behavior and its consumption surface: what a consumer sees and touches once the change ships …"); "never the _how_ … Technology choices … If you find yourself naming functions" is under "What, not how". |
| 30 | `## Lifecycle` | layout | phax sets the status of a headless spec, so only an interactive agent needs this section. |
| 32–35 | Every spec carries a `status` key | layout | |
| 37–41 | Fenced state diagram `Draft ──▶ Approved` | layout | |
| 43 | `- **Draft**` | layout | |
| 44–45 | `- **Approved**` | layout | |
| 46–47 | `- **Abandoned**` | layout | |
| 48–51 | `- **Completed** — consumed.` | layout | Split: "From here on, code + tests are the source of truth. A readable spec _view_ …" is rewritten "Once a spec is Completed, code and tests are the source of truth …", under "What a spec is for". |
| 53–56 | Move status through its legal transitions | layout | "(below)" dropped. |
| 58–69 | `phax artifact approve` also stamps | layout | |
| 71–74 | **Approval needs an empty `## 9. Open questions` section.** | layout | "(below)" dropped. |
| 76 | `## File and naming convention` | layout | phax names and creates the file of a headless spec. |
| 78–81 | `- One feature = one spec file` | layout | |
| 82–85 | `- Never compute the stamp yourself` | layout | "below" dropped. |
| 86–87 | `- Refer to a spec by its slug` | doctrine | Under "Size and naming". |
| 88–89 | `- Keep a spec to **1–3 pages**` | doctrine | Under "Size and naming". |
| 91 | `## Canonical spec structure` | layout | |
| 93–97 | Start every spec with this frontmatter block | layout | "every spec" → "every hand-authored spec"; "the ten numbered sections" → "the numbered sections": the sections and what each holds are now in the contract's "What a spec holds" (new). |
| 99–108 | Skeleton: the fence and the frontmatter block | layout | |
| 110 | `# <Title>` | layout | |
| 112 | `## 1. Context` | layout | |
| 114–115 | `<The situation today. What exists` | contract | Split: rewritten as the "§1 Context" item of "What a spec holds"; "Quote the relevant config/artifact/behavior. No problem statement yet — just the ground." is under "Writing each section"; the skeleton keeps `<The situation today.>`. |
| 117 | `## 2. Problem` | layout | |
| 119–120 | `<What is wrong or missing.` | contract | Split: the "§2 Problem" item; "Concrete, specific, and honest — the problem motivates every requirement" is under "Writing each section"; the skeleton keeps a short placeholder. |
| 122 | `## 3. Product goal` | layout | |
| 124–125 | `<The change, stated as outcome` | contract | Split: the outcome and "the single principle a reader can hold the whole spec against" make the "§3 Product goal" item; "(what & why), not solution (how)" is under "Writing each section"; "Close with a guiding rule as a blockquote" stays in the skeleton's placeholder. |
| 127 | `> <One-sentence guiding rule.>` | layout | |
| 129 | `## 4. Terminology` | layout | |
| 131–132 | `<Define every domain term the spec uses` | contract | Split: the "§4 Terminology" item; "unambiguously. A reader and an agent must read each term the same way. Omit only if …" is under "Writing each section". |
| 134 | `## 5. Functional requirements` | layout | |
| 136–137 | `<The behavioral contract, as numbered subsections` | contract | Split: the behavioral contract of EARS statements is the "§5 Functional requirements" item; "as numbered subsections (§5.1, §5.2, …)" stays in the skeleton's placeholder; "Behavior only — no technology, no file names, no code." is under "What, not how". |
| 139 | `### 5.1 <Requirement title>` | layout | |
| 141–142 | `<EARS requirement, e.g.> WHEN the user submits an invalid config` | layout | |
| 144 | `## 6. Surface` | layout | |
| 146–153 | `<The consumption interface of the change, MATERIALIZED` | doctrine | Split: "The consumption interface of the change" is the "§6 Surface" item (contract); "Mark each block or field normative or indicative" is carried by the contract's "Mark every element normative or indicative"; "MATERIALIZED … Config … API … CLI … Visual UI … Never internals" is carried by the doctrine's table and "Show, don't describe" (rows 262–272, 276–281); "an indicative sketch with real fields beats an accurate abstraction" is appended to "Show, don't describe"; "Omit only if … say so in one line" is carried by "No surface, no section?". The skeleton keeps a short placeholder. |
| 155 | `### <kind>: <name> — normative \| indicative` | layout | |
| 157 | `Summary: <one sentence` | layout | |
| 159 | `<the element's block` | layout | |
| 161 | `## 7. Non-goals` | layout | |
| 163–164 | `<What is explicitly NOT in scope.` | contract | Split: the "§7 Non-goals" item; "Bounds the agent's exploration and the plan's surface. A spec without Non-goals is unbounded — always write this section." is under "Writing each section". |
| 166 | `## 8. Acceptance criteria` | layout | |
| 168–170 | `<Testable Given/When/Then criteria` | contract | Split: the criteria and their tracing back to §5 make the "§8 Acceptance criteria" item; "one per meaningful behavior" is under "Criteria that test well"; "Name normative §6 surface elements verbatim" is carried by the contract's normative definition; "the seed of the E2E tests" by "Treat them as the specification of the E2E tests" (row 321–322). |
| 172 | `### <Criterion name>` | layout | |
| 174 | `Given <precondition>, when <action>, then <observable outcome>. (refs §5.1)` | layout | |
| 176 | `## 9. Open questions` | layout | |
| 178–182 | `<Ambiguities you could not resolve, with a recommended default for each.` | contract | Split: the "§9 Open questions" item, with the options, what each abandons and the recommendation; "This is the Clarify gate …" and "frame each option by its dominant loss — never a symmetric pros/cons list" are under "Writing each section"; "Write each question in the §9 format (below), or `None.`" stays in the skeleton's placeholder; "Resolve or default each before marking the spec Approved" is carried by "Approval needs an empty `## 9. Open questions` section" (row 71–74). |
| 184 | `## 9b. Arbitrated questions` | layout | |
| 186 | `<Questions that have been decided, each with its Decision block, or None.>` | layout | Also stated as the "§9b Arbitrated questions" item of the contract's "What a spec holds". |
| 188 | `### The §9 format` | layout | Moved out of the skeleton, after its closing fence. |
| 190–193 | A hand-authored spec writes its questions so phax can read them | layout | |
| 195–202 | `markdown` question block `### <id> — <question>` | layout | Its `abandons: <loss>` placeholders now read `abandons: <the strongest thing this option gives up>`, merged from row 350–357. |
| 204 | Ids are runs of characters without whitespace | layout | Split: "use short kebab-case ones (`q-keep`, `keep-10`)" is rewritten "Give questions and options short kebab-case ids", under "Size and naming". |
| 205–206 | Give every option an id | layout | |
| 207 | The `Recommendation:` and `Decision:` lines name one of the question's own option ids | layout | |
| 208–209 | An arbitrated question under `## 9b. Arbitrated questions` has the same block | layout | |
| 211–214 | `markdown` decision block `Decision: <option id> — by operator` | layout | |
| 216–219 | A decision that was lifted from an older spec reads | layout | |
| 221 | `## 10. Implementation-planning note` | layout | Back inside the skeleton, which also gains `## 11. Docs page`: the section a headless spec renders from `docsPage`. |
| 223–224 | `<The handoff to phax-planning` | contract | Split: what is settled, what is left open and the constraints make the "§10 Implementation-planning note" item; "Keep it to the contract — do not start planning here." is rewritten "keep it to what the plan must respect; do not start planning here", under "Writing each section". |
| 225 | The skeleton's closing fence | layout | |
| 227–228 | In a hand-authored spec the `Summary:` line under a §6 element heading | layout | |
| 230 | `## EARS — required for every functional requirement` | contract | |
| 232–234 | Every requirement in §5 must follow one of the five EARS | contract | Split: the rule keeps "one trigger, one behavior"; "EARS forces each requirement to be atomic and testable … fall out cleanly" is under "What, not how". |
| 236–242 | EARS table `Pattern \| Template \| Example` | contract | |
| 244 | `Rules:` | contract | |
| 246 | `- One requirement = one EARS sentence.` | contract | |
| 247 | `- The subject is the system (phax) or a named component` | contract | |
| 248–249 | `- State the **observable** behavior, not the mechanism.` | doctrine | Under "What, not how". |
| 250 | `- Group related EARS requirements under a titled ### 5.N subsection.` | layout | After the skeleton. |
| 252 | `## Surface — the consumption contract` | contract | |
| 254–260 | **Surface** is the consumption interface of the change | doctrine | Split: the definition sentence stays in the contract, followed by a new one (each element names its kind and its name and shows the element as the consumer meets it); "It is NOT the _how_ … Without §6, the acceptance criteria quietly reference …" is under "Showing the surface". |
| 262 | What belongs in §6, by kind of change | doctrine | Under "Showing the surface". |
| 264–269 | Table `Change ships as \| Materialize as` | doctrine | |
| 271–272 | What never belongs: module paths | doctrine | |
| 274 | `Rules:` | doctrine | The lead-in word is dropped: the list follows the paragraph directly. |
| 276–281 | `- **Show, don't describe.**` | doctrine | |
| 282–286 | `- **Mark every element normative or indicative.**` | contract | Split: the definition, with the verbatim citation and its example from row 324–326; "This marking is the guard against over-specification …" is rewritten as its own item, "The marking guards against over-specification.", under "Showing the surface". |
| 287–291 | `- **Visual UI: text carries structure, an annex carries design.**` | doctrine | |
| 292–294 | `- **No surface, no section?**` | doctrine | |
| 296 | `### The summary of each element` | contract | |
| 298–302 | Every surface element carries a `summary` | contract | |
| 304–305 | `Good:` / `Bad:` | contract | |
| 307–312 | **Users read `summary`, `before` and `after` in the release notes** | contract | |
| 314–317 | An element lifted by `phax artifact migrate-documents` | contract | |
| 319 | `## Acceptance criteria and traceability` | contract | |
| 321–322 | Acceptance criteria are the contract made executable | contract | |
| 324–326 | `- Write each criterion in **Given / When / Then** form` | contract | Split: the form stays; "against observable behavior" is under "Criteria that test well"; "Where a §6 surface element is normative, cite it verbatim …" moves into the normative definition (row 282–286). |
| 327–329 | `- Every criterion **traces back** to a §5 requirement` | contract | Split: "should be covered by at least one criterion" → "is referenced by at least one acceptance criterion", since phax refuses a headless document that breaks it; "an uncovered requirement is either untestable (rewrite it) or unowned (add a criterion)" is under "Criteria that test well". |
| 330–332 | `- A criterion id cannot be acceptance or in-phase` | contract | |
| 333–338 | `- The plan that consumes this spec **cites these criteria**` | contract | Split: the first sentence stays; "This is the chain that lets the spec be archived safely …" is under "Criteria that test well". |
| 340 | `## Arbitration — decide on the dominant loss` | doctrine | Renamed "Arbitrate on what you abandon". |
| 342–346 | When a spec must choose between viable options | doctrine | |
| 348 | Format, inside a §9 question (the §9 format above): | layout | Merged into the §9 format. |
| 350–357 | `markdown` arbitration block `### <id> — <the arbitration>` | layout | Merged into the §9 format's question block (row 195–202), as its `abandons` placeholder. |
| 359–360 | One line per option is enough. If you cannot name what an option abandons | doctrine | |
| 362 | `## Doctrine` | doctrine | Renamed "Rules of thumb". |
| 364–366 | `- **What, not how.**` | doctrine | |
| 367–369 | `- **The surface is what, not how.**` | doctrine | |
| 370–371 | `- **One feature, one spec, 1–3 pages.**` | doctrine | |
| 372–373 | `- **Every behavior is gate- or test-verifiable.**` | doctrine | |
| 374–376 | `- **No back-compat shims in persisted behavior.**` | doctrine | |
| 377–378 | `- **Explicit over permissive.**` | doctrine | |
| 379–381 | `- **Arbitrate on what you abandon.**` | doctrine | |
| 382–383 | `- **The spec is spent fuel.**` | doctrine | |
| 385 | `## Anti-patterns to avoid` | doctrine | |
| 387–388 | `- **Over-specification.**` | doctrine | |
| 389–390 | `- **Implementation detail in §5.**` | doctrine | |
| 391–392 | `- **Untestable acceptance criteria.**` | doctrine | |
| 393 | `- **Missing Non-goals.**` | doctrine | |
| 394–396 | `- **Unstated surface.**` | doctrine | |
| 397–398 | `- **Internals dressed as surface.**` | doctrine | |
| 399–401 | `- **Prose surface.**` | doctrine | |
| 402–403 | `- **Unresolved ambiguity smuggled into §5.**` | doctrine | |
| 404–406 | `- **Symmetric pros/cons.**` | doctrine | |
| 407–408 | `- **False confidence.**` | doctrine | |
| 409–410 | `- **Free-floating requirements.**` | doctrine | |
| 412 | `## Headless authoring` | contract | |
| 414–418 | Everything above describes the Markdown spec you write in an interactive session | contract | Rewritten: it names `phax artifact revise` too, and "The doctrine does not change; only the container does." → "The rules of this contract do not change; only the container does." |
| 420–422 | `- **The JSON object is your final message**` | contract | |
| 423 | `- **Write no files.**` | contract | |
| 424–425 | `- **Every key is required.**` | contract | |
| 426–427 | `- **Plain text, not Markdown structure.**` | contract | |
| 429 | Top-level keys, with the section each renders to | contract | |
| 431–447 | Table `Key \| Shape \| Renders to` | contract | |
| 449 | The constrained shapes: | contract | |
| 451–452 | `- **pattern**` | contract | |
| 453–454 | `- **surface**` | contract | |
| 455–458 | `- **summary**` | contract | |
| 459 | `- **binding**` | contract | |
| 460–461 | `- **before / after**` | contract | |
| 462–465 | `- **Open questions**` | contract | "(`abandons` is the option's dominant loss — see Arbitration)" → "(`abandons` is the strongest thing choosing the option gives up)", which names nothing of the doctrine. The `other` rule is stated once, after "What a spec holds", for both containers; this item keeps "never the reserved `other`". |
| 466–468 | `- **arbitratedQuestions**` | contract | |
| 470–474 | Traceability is checked when phax decodes the document | contract | |
| 476 | `## Reviewing a spec` | doctrine | Renamed "How to review a spec". |
| 478 | When asked to review rather than write | doctrine | |
| 480 | `1. **Layer**` | doctrine | |
| 481 | `2. **EARS**` | doctrine | |
| 482–486 | `3. **Surface**` | doctrine | |
| 487–488 | `4. **Coverage**` | doctrine | |
| 489 | `5. **Bounds**` | doctrine | |
| 490–491 | `6. **Clarity gate**` | doctrine | |
| 492–493 | `7. **Testability**` | doctrine | |
| 495 | `## Example well-formed slice` | layout | |
| 497–564 | `markdown` worked example `# Push Branch and Create Pull Request` | layout | |

New blocks, with no old line:

- In the contract, the pointer paragraph after the introduction: the project doctrine for
  writing a spec is `.phax/doctrine/spec.md`; when that file exists, follow it; otherwise follow
  the `phax-spec-doctrine` skill; where either contradicts the contract, the contract applies.
- In the contract, `## Security floor`: the floor sentence, the six security losses, and the
  sentence that puts such a question among a spec's open questions and never in the
  Implementation-planning note's settled list.
- In the contract, `## What a spec holds`: the sections and what each holds, rewritten from the
  skeleton's placeholders (see their rows), and the `other` rule.
- In the doctrine, its introduction: it is phax's default way to write a spec, the `phax-spec`
  skill is the contract, and a project replaces the doctrine whole with
  `.phax/doctrine/spec.md`.
