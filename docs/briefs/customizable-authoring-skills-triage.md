# Customizable authoring skills: the triage of each split skill

This file records where every block of each split skill went, so that a reviewer can check that
the split lost no rule and no advice. Each phase of the `customizable-authoring-skills` run that
splits a skill adds a section for it.

A skill is split four ways:

- `contract`: phax's rules, which hold whatever the doctrine says. The block stays in the
  contract skill, under its old name, outside any marked block, and every headless session of
  that kind receives it.
- `layout`: what only an interactive agent needs. That is the Markdown it writes by hand, and
  the steps that phax carries out itself for a headless session: creating and naming the file,
  setting its status, approving and archiving it. The block stays in the contract skill, between
  a `<!-- BEGIN layout -->` line and a `<!-- END layout -->` line, and no headless session
  receives it. A rule on what a headless session answers or does stays in `contract`, even when
  it names one of those steps, such as the rule that no phase of a plan runs a lifecycle command.
- `pointer`: where an agent that loaded the contract skill by itself finds the doctrine, and
  nothing else. The paragraph stays in the contract skill, between a `<!-- BEGIN pointer -->` line
  and a `<!-- END pointer -->` line, and no session that phax starts receives it, interactive or
  headless. phax sends such a session the doctrine in force, while the file the pointer names may
  have been changed by the agent whose work is under review.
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

## phax-planning

Split into `.claude/skills/phax-planning/SKILL.md` (contract and layout) and
`.claude/skills/phax-planning-doctrine/SKILL.md` (doctrine). Line numbers are those of the old
`phax-planning/SKILL.md` at the base of phase-03, which is the file at the run's base: no
earlier phase of the run changed it. The doctrine's section names are in quotes, and so are the
contract's new ones. `pnpm gen:model-catalog` writes the `model-catalog` block into the contract
and the `phase-model-policy` block into the doctrine.

| Lines | First words | Destination | Note |
| --- | --- | --- | --- |
| 1–4 | `---` / `name: phax-planning` (the skill's frontmatter) | contract | Description rewritten to name the contract and the doctrine in force. `headlessContract` drops the frontmatter. |
| 6 | `# phax planning skill` | contract | Renamed `# phax planning contract`. |
| 8–9 | Use this skill when you are asked to write or review a `plan.md` | contract | |
| 11 | `## What phax expects` | layout | The extraction of a hand-written plan.md: phax seeds the extraction cache of a headless plan itself. |
| 13–14 | `phax run` performs the extraction | layout | |
| 16–22 | `1. **Deterministic first.**` | layout | |
| 23–28 | `2. **LLM fallback.**` | layout | |
| 30–32 | Either way, extraction succeeds only when | layout | |
| 34–37 | Each phase also declares the files it expects to touch | contract | Moved to open "Planned files and end-of-phase reconciliation", merged with row 254–261; the link to that section is dropped. |
| 39 | `## Lint before you run` | layout | A step a person runs on a plan.md; a headless session writes no file to lint. |
| 41–70 | `phax plans lint <plan>` reports every mechanical defect | layout | Split: the **files** check is rewritten as a contract rule in "Planned files…" ("`phax plans lint` walks the create and edit lists in phase order …"); the **structure** check's phase numbers as "numbered from `phase-01` without gaps" in "What a plan holds"; the **tests** check's acceptance-loop and criterion errors as the contract's Test strategy rule "A line in the `acceptance` loop sits only on an acceptance phase …". The other checks' rules are already stated in their contract sections (gate profile, required commands, model catalog, assignment bounds, interactive and acceptance phases). |
| 72 | `## Run title and short name` | contract | |
| 74–75 | The plan's single top-level `# ` heading is the run title | contract | Split: "A plan's title is the run title, and the extraction derives both run-level fields from it" stays; "single top-level `# ` heading" moves to a layout block after the list ("In a `plan.md`, the title is the plan's single top-level `# ` heading."). |
| 77 | `- run.title — the heading text verbatim.` | contract | "the heading text" → "the title". |
| 78–80 | `- run.shortName` | contract | |
| 82–84 | Write exactly one `# ` heading per plan | layout | Split: "keep it short and descriptive — a long title becomes a long branch slug" is under "How to cut phases", in "Name the run and the plan briefly". |
| 86 | `## Plan frontmatter block` | layout | phax creates, names and stamps a headless plan, and approves it. |
| 88–94 | Create a repo-tracked plan with `phax artifact new plan` | layout | Split: "refer to a plan by its slug in prose, commits and pull requests, never by its stamp" is under "How to cut phases", in "Name the run and the plan briefly". |
| 96 | Every plan carries a YAML frontmatter block at offset 0 | layout | |
| 98–104 | Fenced frontmatter `status: Approved` / `source-spec:` | layout | |
| 106–113 | `- **status**` | layout | |
| 114–116 | `- **source-spec**` | layout | |
| 117–122 | `- **completes-spec**` | layout | |
| 123–125 | `- **approved**` | layout | |
| 127–130 | This block is frontmatter, not preamble prose | layout | |
| 132 | `## Per-phase field set` | layout | The Markdown placement of each field. What each part holds is stated in the contract's "What a plan holds" (new). |
| 134–136 | Each phase section must contain all of the following | layout | |
| 138–160 | Table `Field \| Location in section \| Extracted?` | layout | |
| 162–164 | The run-level field `requiredCommands` | layout | |
| 166–170 | `mode` and `acceptance` are read by phax from the header lines | layout | |
| 172–175 | The three planned-file arrays are **required** | layout | Also stated in "What a plan holds": the three lists are "required, even when empty". |
| 177 | `## Phase section structure` | layout | |
| 179–184 | Skeleton: the fence, `## phase-NN — <Title> {#phase-NN-<slug>}` and the model, effort and reason lines | layout | |
| 186–187 | `<Objective — one short paragraph` | layout | Also the Objective item of "What a plan holds". |
| 189–191 | `### Detailed instructions` / `<what to implement` | layout | Also the Detailed instructions item. |
| 193–203 | The three planned-file subsections and their placeholders | layout | |
| 205–207 | `### Boundary contracts` / `<consumer/producer contracts` | layout | Also the Boundary contracts item. |
| 209–211 | `### Test strategy` and its line template | layout | The template is also the contract's Test strategy format (row 380–382). |
| 213–215 | `### Implementation order` / `<recommended order, usually core-to-surface>` | layout | Also the Implementation order item; "usually core-to-surface" is carried by the doctrine's "Implement inside-out", which gains "A phase's implementation order usually runs core to surface too." |
| 217–219 | `### Excluded scope` | layout | Also the Excluded scope item. |
| 221–223 | `### Verification` | layout | Also the Verification item. |
| 225–228 | `### Expected handoff content` | layout | Also the Expected handoff content item. |
| 230–236 | `### Commit subject` / `### Commit body` | layout | Also the Commit subject and Commit body item; "conventional-commit" is the doctrine's "Write the commit subject as a conventional commit", under "How to cut phases". |
| 237 | The skeleton's closing fence | layout | |
| 239 | `## Heading format` | layout | |
| 241–243 | Fenced heading `## phase-NN — <Title>  {#phase-NN-<slug>}` | layout | |
| 245 | `- NN is zero-padded to two digits.` | layout | Also in the id item of "What a plan holds". |
| 246 | `- <slug> uses only lowercase letters and hyphens.` | layout | Also in the anchor item of "What a plan holds". |
| 247 | `- The anchor must be on the same line as the heading.` | layout | |
| 248–250 | `- The extraction derives id` | layout | |
| 252 | `## Planned files and end-of-phase reconciliation {#end-of-phase-file-reconciliation}` | contract | |
| 254–261 | After a phase commits, phax compares the files | contract | Opened by row 34–37. |
| 263 | Write the file lists to make this signal useful: | doctrine | The lead-in is dropped from the contract: the list follows the paragraph directly. Its advice is "Accuracy beats optimism in the file lists", under "How to cut phases". |
| 265–267 | `- List every file you genuinely expect` | contract | Split: "List every file you expect the phase to create or edit." stays; "genuinely" and "Accuracy beats optimism — an over-long list produces noise; an under-list produces false deviations." are under "How to cut phases". |
| 268–269 | `- Use the optional list for files that may need a touch` | contract | Rewritten as the definition "The optional list holds the files that may need a touch …". |
| 270 | `- Tests are files` | contract | |
| 271 | `- Do not list files you only read.` | contract | |
| 272 | `- Write each path in canonical form` | contract | |
| 274–281 | The planned files to create and edit (not the optional list) also leave phax as facts | contract | |
| 283 | `### Editing skill files` | contract | |
| 285–290 | Claude Code protects `.claude/` | contract | |
| 292 | `## Acceptance phases` | contract | |
| 294–295 | An acceptance phase writes the tests that a later phase passes | contract | |
| 297–300 | `- **Declare one only when an acceptance provider is configured.**` | contract | |
| 301–303 | `- **Two header lines**` | layout | After the list, as "In a `plan.md`, **two header lines** sit …". |
| 304–305 | `- **The acceptance test files are a subset**` | contract | Rewritten to lead with §5.7's wording: "**Each acceptance test file is one of its phase's planned files** to create or edit: the acceptance test files are a subset …". |
| 306–307 | `- **The acceptance phase marks its tests.**` | contract | |
| 308–309 | `- **The passing phase**` | contract | |
| 310–311 | `- **No phase in between**` | contract | |
| 313 | `### What makes a good acceptance test` | doctrine | As `## What makes a good acceptance test`. |
| 315–317 | An acceptance pair is the acceptance loop, not test-driven development | doctrine | Split: "frozen once committed. The passing phase cannot adjust one it disagrees with; the run pauses instead." is phax's behaviour, rewritten as the contract bullet "**Acceptance tests are frozen once committed.**" under "Acceptance phases". |
| 319–322 | `- **It tests the surface the spec shows, through a stable entry**` | doctrine | |
| 323–324 | `- **It traces to an acceptance criterion**` | doctrine | |
| 325–329 | `- **What it judges with is frozen with it.**` | doctrine | "go on the `**Acceptance test files:**` line too" → "are acceptance test files too": no Markdown line named. |
| 330–334 | `- **It fails for the reason it states.**` | doctrine | |
| 335–336 | `- **It is deterministic.**` | doctrine | |
| 337–339 | `- **Not every test is an acceptance test.**` | doctrine | |
| 341 | `## Interactive phases` | contract | |
| 343–346 | An interactive phase stops the run after the phase | contract | |
| 348–351 | `- **Declare one directly after the first phase that sets a pattern**` | doctrine | Under "When to stop for a review". Split: "the operator can hold any other phase at run time with `phax run --hold`" is also the contract bullet "**The operator may hold any other phase**"; "writes no `**Mode:**` line" → "declares no interactive phase". |
| 352–353 | `- **One header line**, **Mode:** interactive` | layout | After the list, as "In a `plan.md`, **one header line** …". |
| 354–356 | `- **It plans no file to create or edit.**` | contract | Split: "its Detailed instructions name what to review, the pattern at stake and the later phases that repeat it" is the doctrine's "Say what to review", under "When to stop for a review". |
| 357–359 | `- **Placement.**` | contract | |
| 360 | `- **Bounds.**` | contract | |
| 361–362 | `- **Acceptance tests.**` | contract | |
| 364 | `## Boundary contracts (informational)` | doctrine | As `### Describing a boundary`, under "How to cut phases". |
| 366–371 | When a phase crosses a boundary of the repository's architecture | doctrine | Split: "These are not extracted (human-readable only)" is carried by the layout's field table (row 138–160); "Omit the section for a phase that crosses no boundary" → "Leave it out for a phase that crosses no boundary", and the contract's Boundary contracts item says "none for a phase that crosses no boundary". |
| 373 | `## Test strategy` | contract | |
| 375–378 | A phase's `### Test strategy` is data | contract | |
| 380–382 | Fenced line format `- <guarantee> — <size> · …` | contract | |
| 384 | For example: | contract | |
| 386–390 | Fenced example test lines | contract | |
| 392 | **The coordinates.** | contract | |
| 394–397 | `- **Size — what the test touches.**` | contract | Split: "Size, not "unit" or "integration", decides speed and flakiness: pick the smallest size that still exercises the guarantee." is the doctrine's "Pick the smallest size …", under "Test defaults by kind of code". |
| 398–404 | `- **Technique — how inputs are chosen.**` | contract | |
| 405–407 | `- **Oracle — what judges the result.**` | contract | Split: "Name it: a test whose oracle you cannot name guarantees nothing." is the doctrine's "Name the judge.", under "Test defaults by kind of code". |
| 408–414 | `- **Where — which loop owns the test.**` | contract | |
| 416–417 | **Defaults by kind of code.** Read the kind from the repository's architecture | doctrine | As `## Test defaults by kind of code`. |
| 419–427 | Table `Kind of code \| Size \| Technique \| Acceptance candidate` | doctrine | |
| 429 | **The grammar's settled points.** | contract | |
| 431–432 | `- Separators are exactly` | contract | |
| 433–434 | `- An oracle may hold` | contract | |
| 435–436 | `- The criterion is an id from the source spec's sidecar` | contract | |
| 437 | `- A phase that tests nothing writes - (none)` | contract | |
| 438–439 | `- A wrapped line (no blank line between) continues its entry` | contract | |
| 441 | **Rules.** | contract | It keeps the contract's rules: row 448–449, and two new ones (see below). |
| 443–445 | `- **A fake earns its place by a contract suite.**` | doctrine | Under "Test defaults by kind of code". |
| 446–447 | `- **Randomized tests run on a fixed seed in the gate**` | doctrine | Under "Test defaults by kind of code". |
| 448–449 | `- **Every acceptance criterion the phase serves appears on at least one line**` | contract | |
| 450–452 | `- **A new technique is a planned dependency.**` | doctrine | Under "Test defaults by kind of code". |
| 454 | `## Planning doctrine` | doctrine | Renamed "Outside-in, inside-out". |
| 456–458 | `- **Plan outside-in.**` | doctrine | |
| 459–461 | `- **Implement inside-out.**` | doctrine | Gains a sentence from row 213–215. |
| 462–465 | `- **Verify outside-in.**` | doctrine | |
| 467 | `### The repository's architecture` | doctrine | Renamed "Read the repository's architecture first". |
| 469–475 | Read the repository's architecture before cutting phases | doctrine | |
| 477–478 | Either way, plan against it | doctrine | |
| 480 | `### One example architecture` | doctrine | |
| 482–484 | A layered application: page → view-model | doctrine | |
| 486 | `## Technical arbitrations` | doctrine | Renamed "Arbitrate on what you abandon". The contract gains "Questions and arbitrations" (new). |
| 488–491 | Planning is where technical trade-offs get decided | doctrine | Split: "A phase's model and effort are not an arbitration: see "Choosing a model and effort"." is rewritten into the contract's "Questions and arbitrations": "A phase's model and effort are not an arbitration: a departure from its assignment is stated in its assignment reason, never among the arbitrations." |
| 493–498 | `- **Surface real arbitrations as questions.**` | doctrine | |
| 499–503 | `- **Never accept a security loss silently.**` | contract | Rewritten as the contract's `## Security floor` (new), in phase-01's floor sentence; "even when you would recommend it. It never appears as a "loss accepted" in `## Technical arbitrations`" → "even when you would recommend the loss: it never appears among the technical arbitrations as a loss accepted"; "A security loss is anything that lets an agent, or a process it starts, do more than it could before" follows the list. |
| 504 | `- a command granted to a session;` | contract | |
| 505 | `- a wider write scope, sandbox or network path;` | contract | Split into phase-01's two items, "a wider write scope;" and "a wider sandbox or network path;". |
| 506 | `- a process that runs outside the sandbox;` | contract | |
| 507–508 | `- a file an agent can edit that decides what another command runs, such as a config key naming a command;` | contract | The item is phase-01's; "such as a config key naming a command" → "a config key naming a command is one such file", after the list. |
| 509 | `- a credential or token within reach.` | contract | |
| 511–514 | In the option's `abandons`, say what an agent could do with the loss | contract | "Headless, put the question in `openQuestions`: approval then waits for the operator's decision." → "Headless, it goes in `preamble.openQuestions`, never in `preamble.technicalArbitrations`, and approval then waits for the operator's decision." |
| 515–518 | `- **Frame every option by its dominant loss.**` | doctrine | |
| 520–527 | Fenced `Question: <the arbitration>` block | doctrine | |
| 529–530 | One line per option is enough | doctrine | |
| 531–536 | `- **Record the outcome in the plan.**` | layout | The Markdown section, as "In a `plan.md`, add a `## Technical arbitrations` section …". Split: "each resolved arbitration in one or two lines: the decision and the loss knowingly accepted" is the contract's Technical arbitrations item of "What a plan holds" and the first sentence of "Questions and arbitrations"; "it lets the executing agent and the reviewer read a phase without re-litigating the choice" is the doctrine's "Record the outcome.". |
| 537–543 | `- **Questions in the preamble are optional.**` | layout | |
| 544–547 | `- **An arbitration you cannot settle stays an open question.**` | contract | Split: the first sentence stays, followed by the question's shape from row 827–837; "`phax artifact decide <plan>` answers … `phax artifact approve` refuses …" is layout, after it. |
| 549 | `## Spike and discovery plans` | doctrine | |
| 551–553 | phax is not only for feature work | doctrine | |
| 555–556 | Such work fits awkwardly into the default model | doctrine | |
| 558–563 | `- **Split deterministic scaffolding from real-world signal.**` | doctrine | |
| 564–569 | `- **A spike plan declares its light gate profile.**` | doctrine | |
| 570–573 | `- **State the execution-model caveat in the plan Overview.**` | doctrine | |
| 575 | `## Model catalog` | contract | |
| 577 | Each entry below is a versioned model id | contract | |
| 579 | `### Choosing a model and effort` | doctrine | As `## Choosing a model and effort`. |
| 581 | Cut and write every phase first | doctrine | Gains "You assign a phase only once it is written." from row 840–846. |
| 583–587 | The generated `phase-model-policy` block | doctrine | `pnpm gen:model-catalog` now writes it into the doctrine. |
| 589 | `- Any other catalog model only for a stated reason.` | doctrine | |
| 590 | `- Read the assignment bounds before assigning` | contract | Under "Assignment bounds" (new heading). |
| 591 | `- The first bound that matches any file` | contract | "With no match, the default above stands in." → "With no match, phax's default assignment stands in: the default model and effort of its phase model policy." The doctrine gains "The default above is phax's default assignment, which a phase with no governing bound is compared with." |
| 592 | `- A phase conforms when` | contract | |
| 593 | `- A conforming phase has assignmentReason: null` | contract | "Any other phase says why" → "A phase outside its governing bound says why", §5.7's wording, followed by "So does a phase that departs from the default." |
| 594 | `- phax plans lint and the run's start preflight fail an unstated departure` | contract | |
| 595 | `- A lighter model needs the detail` | doctrine | |
| 596 | `- A plan that changes the catalog itself` | contract | A paragraph after the generated block. |
| 598–630 | The generated `model-catalog` block | contract | |
| 632 | `## Gate profile declaration` | contract | |
| 634–635 | Every plan declares, before its first phase, exactly one gate profile | contract | Adds "(`run.gateProfile` in a plan document)". |
| 637–641 | Fenced `## Gate profile` / `standard` | layout | |
| 643–644 | `- phax plans lint and phax run refuse a missing, doubled or undefined declaration.` | contract | |
| 645–646 | `- The declaration is part of the approved plan` | layout | A paragraph after the fence: approving the plan again is the operator's step. |
| 647 | `- phax resume keeps the profile the run started with.` | contract | |
| 648 | `- A phase cannot have a profile of its own.` | contract | |
| 649 | `- The headless authoring prompt lists the defined profiles.` | contract | |
| 651 | `## Required commands declaration` | contract | |
| 653–655 | Every plan must include a top-level `## Required commands` section | contract | Rewritten: "Every plan lists the shell commands it needs the agent to be able to run, in a top-level `## Required commands` section before the first phase heading (`run.requiredCommands` in a plan document)", followed by the preflight sentence of row 664–668. |
| 657–662 | Fenced `## Required commands` example | layout | |
| 664–668 | Write `- (none)` when the plan introduces no new commands | layout | Split: "The preflight check in `phax run` fails the run early … (security config ∪ gate commands)." is contract, after row 653–655. |
| 670 | `### When to declare required commands` | contract | |
| 672–676 | Declare a required command whenever a phase introduces a tool | contract | |
| 678–680 | Do **not** declare commands that are always available | contract | |
| 682 | `### Broad vs narrow allowances` | contract | |
| 684–685 | A _broad_ allowance is a single token | contract | |
| 687–691 | A _narrow_ allowance is a command with sub-commands | contract | |
| 693–695 | Prefer narrow allowances / Prefer broad allowances | doctrine | Under "Choosing an allowance". |
| 697 | `### Required PHAX security configuration changes` | contract | |
| 699–701 | When the plan declares new required commands, add a section | contract | Split: rewritten as the rule "When the plan declares new required commands, the plan tells the developer to add them to `security.agentCommands` … A plan document says so in its `requiredCommandsNote`."; "add a `## Required PHAX security configuration changes` section" is layout, before the fence. |
| 703–714 | Fenced `## Required PHAX security configuration changes` example | layout | |
| 716 | Omit this section if the plan's `## Required commands` is `(none)`. | layout | |
| 718 | `### requiredCommands as a run-level extracted field` | contract | |
| 720–725 | `requiredCommands` is a **run-level** field | contract | |
| 727 | `## Planning constraints` | contract | |
| 729–730 | `- **Sequential only.**` | contract | |
| 731–735 | `- **No invented repo commands.**` | contract | |
| 736–737 | `- **Small, committable phases.**` | doctrine | Under "How to cut phases". |
| 738–739 | `- **Gate-verifiable outcomes.**` | doctrine | Under "How to cut phases". |
| 740–741 | `- **Accurate file lists.**` | contract | |
| 742–745 | `- **A phase reads its own section.**` | contract | |
| 746 | `- put cross-phase decisions in the preamble, such as Technical arbitrations;` | contract | "Technical arbitrations" → "the technical arbitrations". |
| 747 | `- make each section self-contained` | contract | |
| 748 | `- rely on the planned file lists` | contract | |
| 749–750 | `- give every phase a ## phase-NN — Title {#anchor} heading, numbered without gaps.` | contract | → "give every phase its id, title and anchor, numbered without gaps": the Markdown heading is the layout's "Heading format". |
| 751–752 | `- **Handoff-complete.**` | doctrine | Under "How to cut phases". |
| 753–754 | `- **Comprehensive instructions.**` | doctrine | Under "How to cut phases". |
| 755–761 | `- **No phax lifecycle commands in a phase.**` | contract | |
| 762–766 | `- **Briefs are already in the prompt.**` | contract | |
| 768 | `## What makes a good phase boundary` | doctrine | As `### A good phase boundary`, under "How to cut phases". |
| 770 | `- One clear outcome per phase` | doctrine | |
| 771 | `- Gates from phax.json must be able to verify the outcome mechanically.` | doctrine | |
| 772–773 | `- Phases that share state` | doctrine | |
| 775 | `## Anti-patterns to avoid` | doctrine | |
| 777 | `- Phases with no mechanical verification step` | doctrine | |
| 778 | `- Vague commit subjects` | doctrine | |
| 779–780 | `- Scope creep` | doctrine | |
| 781–782 | `- Skipping the {#phase-NN-<slug>} anchor` | doctrine | |
| 783–784 | `- Parallel or overlapping phase scope` | doctrine | |
| 785–786 | `- Inaccurate file lists` | doctrine | |
| 787 | `- Putting "maybe" files in the create/edit lists` | doctrine | |
| 788–789 | `- A Test strategy in prose` | doctrine | |
| 790–791 | `- An acceptance test that pins the code's internal design` | doctrine | |
| 792–795 | `- Silently arbitrated trade-offs` | doctrine | "(see Technical arbitrations)" dropped. |
| 797 | `## Headless authoring` | contract | |
| 799–804 | Everything above describes the Markdown plan you write in an interactive session | contract | Rewritten: it names `phax artifact revise` too; "renders it deterministically to the phase structure above" → "to the plan's Markdown"; "The planning doctrine does not change; only the container does." → "The rules of this contract do not change; only the container does." |
| 806–807 | Skill files follow the same rule | contract | |
| 809–811 | `- **The JSON object is your final message**` | contract | |
| 812 | `- **Write no files.**` | contract | |
| 813 | `- **Every key is required.**` | contract | |
| 814–816 | `- **Lists are plain arrays.**` | contract | |
| 818 | Top-level keys: | contract | |
| 820 | `- version: 1; kind: "plan".` | contract | |
| 821–822 | `- sourceSpec` | contract | |
| 823–824 | `- completesSpec` | contract | |
| 825–826 | `- run: { shortName, title, requiredCommands, gateProfile }` | contract | "the extracted run fields (`# <Title>`, `## Required commands`, `## Gate profile`)" → "the run's short name and title, its required commands and its gate profile": no Markdown heading named. |
| 827–837 | `- preamble: { summary, requiredCommandsNote, …}` | contract | "in the same shape as a spec's" moves to "Questions and arbitrations", with the `other` rule, which this item keeps as "never the reserved `other`"; "one string per arbitration" → "one string per settled arbitration". |
| 838 | `- phases: a non-empty array` | contract | |
| 840–846 | A phase's keys, in the document's order | contract | Split: "because you assign a phase only once it is written (see "Choosing a model and effort")" is the doctrine's "You assign a phase only once it is written.", under "Choosing a model and effort". |
| 848–849 | Each phase carries the **extracted fields** | contract | |
| 851–852 | `- id (phase-NN), planMarkdownAnchor` | contract | |
| 853 | `- plannedFilesToCreate, plannedFilesToEdit, optionalFilesToEdit: string arrays.` | contract | |
| 854–857 | `- mode, acceptance` | contract | |
| 858 | `- commit: { subject, body }.` | contract | |
| 859 | `- model, effort (see the model catalog).` | contract | |
| 861 | and the fields that only render the phase: | contract | |
| 863–864 | `- title` | contract | |
| 865 | `- objective — the paragraph under the model/effort lines.` | contract | → "the phase's objective, rendered under its model and effort lines"; what it holds is in "What a plan holds". |
| 866–867 | `- detailedInstructions, implementationOrder (rendered numbered), excludedScope` | contract | |
| 868–869 | `- boundaryContracts` | contract | |
| 870–872 | `- testStrategy: an array of test lines` | contract | |
| 873 | `- verification, expectedHandoff: strings.` | contract | |
| 874–878 | `- assignmentReason` | contract | |
| 880 | `## Example well-formed phase` | layout | |
| 882–938 | `markdown` worked example `## phase-03 — Run folder model and atomic writes` | layout | |

New blocks, with no old line:

- In the contract, the pointer paragraph after the introduction: the project doctrine for
  writing a plan is `.phax/doctrine/plan.md`; when that file exists, follow it; otherwise follow
  the `phax-planning-doctrine` skill; where either contradicts the contract, the contract
  applies.
- In the contract, `## Security floor`: phase-01's floor sentence and six security losses,
  then the plan's own sentences rewritten from rows 499–514.
- In the contract, `## What a plan holds`: the preamble's parts and each phase's parts with
  what each holds, rewritten from the skeleton's placeholders, the heading format and the
  field table (see their rows).
- In the contract's "Acceptance phases", the bullet "**Acceptance tests are frozen once
  committed.**" (from row 315–317); in its "Interactive phases", the bullet "**The operator may
  hold any other phase** at run time with `phax run --hold`" (from row 348–351).
- In the contract's Test strategy **Rules.**: "**A line in the `acceptance` loop sits only on an
  acceptance phase**, and an acceptance phase has at least one. A criterion the line names is
  one the source spec has." (from the lint's **tests** check, row 41–70), and "**A criterion id
  is never `acceptance`, `in-phase` (the test-line loop words) or the retired `oracle`**", a
  §5.7 rule phax enforces on a plan's test lines that the old skill did not state.
- In the contract, `## Questions and arbitrations`, its first paragraph (from rows 488–491 and
  531–536), and the bullet "**`other` is a reserved option id**" (from row 827–837).
- In the contract, the `## Assignment bounds` heading over rows 590–594.
- In the contract, the lead-ins "In a `plan.md`, …" of the layout blocks that follow a rule.
- In the doctrine, its introduction: it is phax's default way to plan well, the
  `phax-planning` skill is the contract, and a project replaces the doctrine whole with
  `.phax/doctrine/plan.md`.
- In the doctrine, the headings "How to cut phases", "Test defaults by kind of code", "When to
  stop for a review" and "Choosing an allowance", and the lead-ins "**Accuracy beats optimism in
  the file lists.**", "**Name the run and the plan briefly.**", "**Write the commit subject as a
  conventional commit**", "**Pick the smallest size that still exercises the guarantee.**",
  "**Name the judge.**", "**Say what to review.**" and "**Record the outcome.**" over the
  advice their rows name.

## phax-review

Split into `.claude/skills/phax-review/SKILL.md` (contract and layout) and
`.claude/skills/phax-review-doctrine/SKILL.md` (doctrine). Line numbers are those of the old
`phax-review/SKILL.md` at the base of phase-09, which is the file at the run's base: no earlier
phase of the run changed it. The doctrine's section names are in quotes, and so are the
contract's new ones. The contract names no step of the doctrine: a finding's `lens` is the part
of the change it concerns, and the doctrine says which of its steps finds which lens.

| Lines | First words | Destination | Note |
| --- | --- | --- | --- |
| 1–4 | `---` / `name: phax-review` (the skill's frontmatter) | contract | Description rewritten to name the contract and the doctrine in force. `headlessContract` drops the frontmatter. |
| 6–8 | `> Bundled default review doctrine.` | contract | Rewritten as the pointer paragraph: the project doctrine is `.phax/doctrine/review.md`, read as the run's base holds it, not a same-named skill. |
| 10 | `# phax review — how to review a run` | contract | Renamed `# phax review contract`. The doctrine opens with its own title, `# phax review doctrine`. |
| 12–14 | You are reviewing a run that reached `review_open` | contract | Under "The run under review" (new heading). Split: "Three things have judged it already, and each judged it against something it was given:" is under "What the review is for", "it" → "the run". |
| 16–17 | `- **the gate**` | doctrine | Under "What the review is for". |
| 18–19 | `- **the acceptance pairs**` | doctrine | |
| 20 | `- **the compliance review**` | doctrine | |
| 22–25 | All three verify. | doctrine | |
| 27 | `## Read first` | doctrine | |
| 29–32 | `- **The plan**` | doctrine | |
| 33–35 | `- **Each phase's test strategy**` | doctrine | |
| 36–37 | `- **The worklist**` | doctrine | |
| 38–40 | `- **The run's history**` | doctrine | |
| 42 | Treat a handoff's claims as claims | doctrine | |
| 44 | `## The order: outside-in` | doctrine | |
| 46–47 | The run built the change from the inside | doctrine | |
| 49–53 | `1. **Use it before you read it.**` | doctrine | The contract's `surface` lens names the part of the change this step looks at, without the step. |
| 54–57 | `2. **Acceptance criteria, then their tests.**` | doctrine | The contract's `acceptance` lens, likewise. |
| 58–61 | `3. **Boundaries.**` | doctrine | The contract's `boundary` lens, likewise. |
| 62–67 | `- **What the change assumes of each dependency it drives**` | doctrine | |
| 68–71 | `- **Who can widen a trust boundary**` | doctrine | |
| 72–73 | `4. **The core.**` | doctrine | The contract's `core` lens, likewise. |
| 74–76 | `5. **The edge.**` | doctrine | The contract's `edge` lens, likewise. |
| 77–79 | `6. **Across.**` | doctrine | The contract's `tests`, `architecture` and `docs` lenses, likewise. |
| 81–82 | Read the parts from the repository's architecture | doctrine | Placed after the new sentence that maps each step to its lens. |
| 84 | `## Aim at what the tests cannot see` | doctrine | |
| 86–88 | Each kind of test leaves its own blind spot | doctrine | |
| 90–91 | `\| Escape \| Why the tests miss it \| What to check \|` (the table's header) | doctrine | The doctrine's table keeps the columns Escape and What to check. Split: the "Why the tests miss it" column becomes the contract's "Escape" list, introduced by "Each value names why the run's tests missed the finding:". |
| 92 | `` `wrong-oracle` `` | contract | Split: the id and "Why the tests miss it" are a bullet of the contract's "Escape" list; "What to check" is the id's row of the doctrine's table. Likewise for rows 93–98. |
| 93 | `` `same-author` `` | contract | Split as row 92. |
| 94 | `` `weakened` `` | contract | Split as row 92. |
| 95 | `` `fake-drift` `` | contract | Split as row 92. |
| 96 | `` `unexplored-input` `` | contract | Split as row 92. |
| 97 | `` `omission` `` | contract | Split as row 92. |
| 98 | `` `untestable` `` | contract | Split as row 92. |
| 100 | `## Read the tests as code that judges` | doctrine | |
| 102 | Tests have defects too | doctrine | |
| 104–105 | `- **It passes without the code.**` | doctrine | |
| 106–107 | `- **It restates the implementation.**` | doctrine | |
| 108 | `- **It tests the double.**` | doctrine | |
| 109–110 | `- **It asserts too little.**` | doctrine | |
| 111–112 | `- **It is not deterministic.**` | doctrine | |
| 113–114 | `- **It was left switched off.**` | doctrine | |
| 115–118 | `- **It never ran.**` | doctrine | |
| 119–120 | `- **The acceptance test failed for the wrong reason.**` | doctrine | |
| 122 | `## Writing a finding` | contract | Renamed "What a finding holds". |
| 124 | One finding per cause | contract | |
| 126 | `- **where**` | contract | |
| 127–128 | `- **what is wrong, for whom**` | contract | |
| 129–131 | `- **severity**` | contract | Rewritten "how much it matters, one of the values under "Severity" below"; each value and its meaning, and "the scale of `phax-decide-review`", are under the contract's "Severity" (new heading). |
| 132–133 | `- **lens**: the step it was found in` | contract | Rewritten "the part of the change it concerns, one of the values under "Lens" below"; each value with what it covers is under the contract's "Lens" (new heading), written from rows 49–79 without naming a step. Split: "the step it was found in" is the doctrine's new sentence after the steps, "A finding takes the lens of the step it was found in …". |
| 134 | `- **escape**` | contract | "one of the ids in the table above" → "one of the values under "Escape" below". |
| 135 | `- **criterion**` | contract | |
| 136 | `- **suggestion**` | contract | |
| 138–141 | The escape turns a finding into a test. | contract | |
| 143 | `## In the session` | doctrine | Renamed "Talking to the developer", introduced by "When the developer is in the session:". |
| 145 | The developer is in the session and owns every change. | layout | Under "With the developer" (new heading), in the contract's layout block: only an interactive review has a developer in it. Rewritten "In an interactive review, the developer takes part and owns every change.", so that no prompt names the old section "In the session". |
| 147 | `1. Report what you saw using the change first` | doctrine | |
| 148 | `2. Then the findings, most severe first` | doctrine | "in the form above" → "in the form the contract sets". |
| 149 | `3. Propose fixes; apply one only when the developer confirms it.` | layout | Under "With the developer": a rule of the interactive mode, which the headless review states in its own prompt. |
| 150–152 | `4. Never edit a test to make the code pass.` | layout | Under "With the developer", likewise. |
| 154 | `## What not to do` | doctrine | |
| 156 | `- Read the code before using the change.` | doctrine | |
| 157–158 | `- Restate what the gate, the acceptance step or the compliance review` | doctrine | |
| 159 | ``- Raise a preference above `info`.`` | doctrine | The contract's `info` keeps its meaning, "style, preference". |
| 160 | `- Report a finding without its escape` | doctrine | |
| 161 | `- Trust a handoff, a commit message or a test name over the diff.` | doctrine | |
| 162 | `- State a dependency's behaviour you did not check as a fact.` | doctrine | |

New blocks, with no old line:

- In the contract, "Use this skill when you review a run's change with `phax review-code` …",
  and the pointer paragraph after it: the project doctrine for reviewing a run is
  `.phax/doctrine/review.md`; when that file exists, follow it; otherwise follow the
  `phax-review-doctrine` skill; where either contradicts the contract, the contract applies;
  phax reads it as the run's base holds it.
- In the contract, the headings "The run under review", "Severity", "Lens", "Escape" and, in the
  layout block, "With the developer".
- In the doctrine, its introduction: it is phax's default way to review a run's change, the
  `phax-review` skill is the contract, and a project replaces the doctrine whole with
  `.phax/doctrine/review.md`, read as the run's base holds it.
- In the doctrine, the sentence after the steps of "The order: outside-in" that gives each
  step's lens (from row 132–133).

The review contract carries no security floor: a review settles no option, so it has no
question to keep open for a person.

## phax-decide-spec

The old skill is split into `.claude/skills/phax-decide-spec/SKILL.md`, which holds the contract
and its layout block, and `.claude/skills/phax-decide-spec-doctrine/SKILL.md`, which holds the
doctrine. The line numbers below are those of the old `phax-decide-spec/SKILL.md` at the base of
phase-11, which is also the file at the run's base, because no earlier phase of the run changed
it. The contract names no principle id. A verdict cites the ids of the doctrine in force, and the
contract only says where those ids come from, so `S0`, which the old skill named in prose, is now
named only in the doctrine.

| Lines | First words | Destination | Note |
| --- | --- | --- | --- |
| 1–4 | `---` / `name: phax-decide-spec` (the skill's frontmatter) | contract | The description is rewritten to name the contract and the doctrine in force. `headlessContract` drops the frontmatter. |
| 6–8 | `> Bundled default doctrine, landed by hand` | contract | Rewritten as the pointer paragraph. The project doctrine is `.phax/doctrine/decide-spec.md` rather than a skill of the same name, the doctrine in force defines the citable ids, and an agent that installed the contract alone also needs `phax-decide-spec-doctrine`. |
| 10 | `# phax decide — spec doctrine` | contract | Renamed `# phax decide spec contract`. The doctrine opens with its own title, `# phax decide spec doctrine`. |
| 12–19 | You are arbitrating the **open questions of a spec** | contract | Under "The questions", a new heading. "(see *Output*)" becomes "(see *The verdict*)", and "not from this doctrine" becomes "not from the doctrine". Split: "You did not write the spec; do not defend it." is in the doctrine's introduction. |
| 21 | `## How to decide, in order` | doctrine | |
| 23–24 | `1. **Read the loss, not the pros.**` | doctrine | |
| 25–26 | ``2. **Argue for the abandoned option first** (`S0`)`` | doctrine | Adds "The verdict's `advocate` holds that sentence.", because the contract's `advocate` field no longer names `S0`. |
| 27–29 | ``3. **Adopt the recommendation** (`S1`)`` | doctrine | |
| 30–31 | ``4. **Deviate only toward the stricter or more complete option** (`S2`)`` | doctrine | |
| 32–35 | ``5. **Escalate what is not yours** (`S9`)`` | doctrine | Adds "In the headless mode, that is what you escalate besides what is off-menu.", which comes from row 111–112. |
| 37 | `## The ground and the five principles` | doctrine | |
| 39–41 | Every id below ranks under one of the author's five pairs | doctrine | |
| 43–44 | ``- `C1` **consistent over new**`` | doctrine | |
| 45 | ``- `C2` **strict over loose**`` | doctrine | |
| 46 | ``- `C3` **exhaustive over convenient**`` | doctrine | |
| 47–48 | ``- `C4` **condition over control**`` | doctrine | |
| 49–54 | ``- `C5` **surface convenience over core convenience**`` | doctrine | |
| 56–61 | **Attention is the cost of reading, not writing.** | doctrine | |
| 63 | **Precedence when two pairs conflict.** | doctrine | |
| 65–66 | ``1. `E0` is eligibility`` | doctrine | |
| 67–69 | `2. Ask who consumes` | doctrine | |
| 70–72 | ``3. `C2` beats `C1` only when the existing thing is loose`` | doctrine | |
| 73–74 | ``4. Among what remains, `C4` `` | doctrine | |
| 76 | `## Principles (cite by id)` | doctrine | |
| 78 | ``- `S1` (`C1`) **Adopt the default.**`` | doctrine | |
| 79–80 | ``- `S2` (`C2`) **Deviate toward completeness.**`` | doctrine | |
| 81–83 | ``- `S3` (`C2`) **Refuse, don't warn.**`` | doctrine | |
| 84–86 | ``- `S4` (`C1`) **One source, one gesture.**`` | doctrine | |
| 87–89 | ``- `S5` (`C3`) **Total on inputs, minimal on outputs.**`` | doctrine | |
| 90–91 | ``- `S6` (`C2`) **No scalar that erases attribution.**`` | doctrine | |
| 92–93 | ``- `S7` (`C2`) **Nothing destructive without a separate, consented gesture.**`` | doctrine | |
| 94–95 | ``- `S8` (`C1`) **Dissolve contradictions.**`` | doctrine | |
| 96 | ``- `S9` (`C4`) **Escalate surface and reversals.**`` | doctrine | |
| 97–98 | ``- `S10` (`C5`) **Words for the reader.**`` | doctrine | |
| 100 | `## Not choosing: propose and escalate, in three modes` | doctrine | Renamed "Not choosing: propose and escalate", because the modes moved to the contract's new heading "The three modes". |
| 102–107 | Choosing is not the only move. | doctrine | Split: "Three modes:" becomes the contract's heading "The three modes". |
| 109–110 | `- **interactive** — the human decides everything` | contract | "the human decides everything, the agent facilitates" becomes "the operator decides everything, and you facilitate", followed by what phax checks in this mode, which is new and comes from the command's help. Split: "The doctrine is written for this mode first: arbitration is where human attention belongs." is in the doctrine after "Not choosing", where it reads "This doctrine is written for the interactive mode first: …". |
| 111–112 | `- **headless** — the agent decides within the menu` | contract | Split: "what changes the public surface, what reverses an earlier decision" is in the doctrine's step 5 (`S9`), which now says that the headless mode escalates it besides what is off-menu. |
| 113–122 | ``- **verdicts** — `phax artifact decide --verdicts` `` | contract | Adds what phax checks in this mode: "phax checks the writer's answer against the verdicts file before it writes anything." |
| 123–126 | `- **headless total** — *later, not implemented*` | doctrine | phax does not run this mode, so the contract has no rule for it. It sits under "Not choosing", as "A **headless total** mode is *later, not implemented*: …". |
| 128–130 | In every mode the proposal is **recorded** | contract | "In every mode the proposal" becomes "In the headless modes a proposal", so that it agrees with rows 164–167, where the interactive verdict has no such field. |
| 132 | `## Output` | contract | Renamed "The verdict". |
| 134–135 | A decided question keeps its `id` | contract | |
| 137–146 | Fenced JSON verdict example | contract | `"principles": ["S1", "S5"]` becomes `"principles": ["<id>"]`, because the contract names no principle id. |
| 148–150 | `- The choice:` | contract | |
| 151–152 | `- The reasons:` | contract | "(`S0`)" is dropped, because the doctrine's step 2 names it. |
| 153–154 | `- The citations:` | contract | "(this skill and any `--doctrine` file)" becomes "(the doctrine in force and any `--doctrine` file)", and "an id named only in prose, like `S0`," becomes "an id named only in prose". Adds "a doctrine that defines no id leaves nothing to cite" (§5.16). |
| 155 | `- The cost of going back:` | contract | |
| 156–158 | `- The body:` | contract | |
| 159–160 | `- The attribution:` | contract | |
| 161–162 | `- The record:` | contract | |
| 164–167 | Every field is required; an empty `why` is invalid | contract | "cites the principle it rests on" becomes "… when the loaded doctrine defines one" (§5.16), and "The headless modes above" becomes "The headless modes". |

New blocks, with no old line:

- In the contract, "Use this skill when you arbitrate the open questions of a spec …", and the
  pointer paragraph after it (row 6–8).
- In the contract, "Security floor", which holds phase-01's sentence and its six losses. The
  sentence for a decider follows them: a question whose chosen option's loss weakens a security
  boundary is escalated to the person and never decided silently, whatever the doctrine in force
  says. It then says what that means with the operator in the session, alone, and in verdicts
  mode.
- In the contract, the headings "The questions", "The three modes" and "The verdict". The
  contract also says that phax writes a hand-authored spec's question sections and decision log
  itself, so that an answer leaves them as they were, which is what the hand decision's answer
  asks.
- In the contract's layout block, "A hand-authored spec's questions". It gives the §9 format of
  an open question, the Decision block that phax adds under `## 9b. Arbitrated questions`, the
  `## 12. Decision log` that phax appends to, and the `Earlier decision: …` line, all taken from
  the §9 format of the `phax-spec` skill. Only the interactive session on a hand-authored spec
  receives this block.
- In the doctrine, its frontmatter (`name: phax-decide-spec-doctrine`) and its introduction. The
  introduction says that the doctrine is phax's default way to decide a spec's questions, that
  the `phax-decide-spec` skill is the contract, and that a project replaces the doctrine whole
  with `.phax/doctrine/decide-spec.md`, whose ids are then the only citable ones.

## phax-decide-plan

The old skill is split into `.claude/skills/phax-decide-plan/SKILL.md`, which holds the contract
and its layout block, and `.claude/skills/phax-decide-plan-doctrine/SKILL.md`, which holds the
doctrine. The line numbers below are those of the old `phax-decide-plan/SKILL.md` at the base of
phase-11, which is also the file at the run's base. The split follows the `phax-decide-spec`
section above, and the rows that change in the same way say so.

| Lines | First words | Destination | Note |
| --- | --- | --- | --- |
| 1–4 | `---` / `name: phax-decide-plan` (the skill's frontmatter) | contract | The description is rewritten to name the contract and the doctrine in force. |
| 6–8 | `> Bundled default doctrine, landed by hand` | contract | Rewritten as the pointer paragraph, which names `.phax/doctrine/decide-plan.md` and `phax-decide-plan-doctrine`. |
| 10 | `# phax decide — plan doctrine` | contract | Renamed `# phax decide plan contract`. The doctrine opens with `# phax decide plan doctrine`. |
| 12–16 | You are arbitrating a **plan's technical arbitrations** | contract | Under "The questions", a new heading. Split: "The `phax-planning` skill says: *frame every option by its dominant loss, …*. This doctrine says what to do when there is no human to ask." is in the doctrine's introduction. There, "The `phax-planning` skill" becomes "The planning doctrine", because that advice now lives in the planning doctrine. |
| 18–23 | A plan's unsettled arbitrations are its **open questions** | contract | Adds "Verdicts are data (see *The verdict*); phax validates them and renders the Markdown.", as the spec contract says, and "not from this doctrine" becomes "not from the doctrine". |
| 25 | ``## The headless clarify gate (`P1`)`` | doctrine | |
| 27–28 | The planning skill stops and asks a human | doctrine | "The planning skill" becomes "The planning doctrine". |
| 30–33 | `- If an option **changes the item's public surface**` | doctrine | Adds "In the headless mode, that is what you escalate besides what is off-menu.", which comes from row 124–125. |
| 34 | `- Otherwise resolve it by dominant loss` | doctrine | |
| 36–73 | `## The ground and the five principles`, through the precedence list | doctrine | The same text as rows 37–74 of `phax-decide-spec`, which list it item by item. |
| 75 | `## Principles (cite by id)` | doctrine | Followed by "A verdict cites the `P*` ids below, and `E0` and `C1`–`C5`.", which comes from row 147–149. |
| 77 | ``- `P1` (`C4`) **Classify, then decide.**`` | doctrine | |
| 78–81 | ``- `P2` (`C5`) **Split by surface, not by size.**`` | doctrine | |
| 82–94 | ``- `P3` (`C4`) **Acceptance first, when the surface is shown …**`` | doctrine | "the planning skill's "What makes a good acceptance test"" becomes "the planning doctrine's …", because that section now lives in the planning doctrine. |
| 95–97 | ``- `P4` (`C2`) **A fix stays inside the run's footprint.**`` | doctrine | |
| 98–100 | ``- `P5` (`C3`) **Optional files: three per phase, named.**`` | doctrine | |
| 101–104 | ``- `P6` (`C4`) **Model and effort are the planner's.**`` | doctrine | |
| 105–107 | ``- `P7` (`C5`) **Docs last.**`` | doctrine | |
| 108–109 | ``- `P8` (`C1`) **Inside-out to implement, outside-in to plan and verify**`` | doctrine | "(from the planning skill; …)" becomes "(from the planning doctrine; …)". |
| 110–111 | ``- `P9` (`C1`) **Amend, don't drift.**`` | doctrine | |
| 113 | `## Not choosing: propose and escalate, in three modes` | doctrine | As row 100 of `phax-decide-spec`. |
| 115–120 | Choosing is not the only move. | doctrine | As row 102–107 of `phax-decide-spec`. |
| 122–123 | `- **interactive** — the human decides everything` | contract | As row 109–110 of `phax-decide-spec`. What phax checks also includes that `phase` names a phase of the plan. |
| 124–125 | `- **headless** — the agent decides within the menu` | contract | As row 111–112 of `phax-decide-spec`. The surface and §9 questions that this mode escalates are now in the doctrine's clarify gate (`P1`). |
| 126–135 | ``- **verdicts** — `phax artifact decide --verdicts` `` | contract | As row 113–122 of `phax-decide-spec`. |
| 136–139 | `- **headless total** — *later, not implemented*` | doctrine | As row 123–126 of `phax-decide-spec`. |
| 141–143 | In every mode the proposal is **recorded** | contract | As row 128–130 of `phax-decide-spec`. |
| 145 | `## Output` | contract | Renamed "The verdict". |
| 147–149 | The spec doctrine's verdict, with `principles` citing `P*` ids | contract | Rewritten as "A decided question … carries a `decided` verdict with a required `phase`", because phax sends the plan contract without the spec's. Split: "citing `P*` ids (and `E0`, `C1`–`C5`)" is the doctrine's sentence under "Principles (cite by id)". |
| 151–157 | Fenced JSON verdict example | contract | `"principles": ["P2"]` becomes `"principles": ["<id>"]`. |
| 159–161 | `- The choice:` | contract | |
| 162–163 | `- The citations:` | contract | As row 153–154 of `phax-decide-spec`. The contract also gains "- The reasons:" and "- The cost of going back:", which the old skill took from the spec doctrine's verdict. |
| 164–165 | `- The body:` | contract | |
| 166–167 | `- The phase:` | contract | |
| 168–169 | `- The attribution:` | contract | |
| 170–171 | `- The record:` | contract | |
| 173–175 | The plan is not approved while an open question remains. | contract | "The headless modes above" becomes "The headless modes". Split: "The plan is not approved while an open question remains." opens the layout block, which only the interactive session on a hand-authored plan receives. |

New blocks, with no old line:

- In the contract, "Use this skill when you arbitrate the open questions of a plan …", and the
  pointer paragraph after it (row 6–8).
- In the contract, "Security floor", with phase-01's sentence, its six losses and the sentence
  for a decider, as in `phax-decide-spec`. For a plan, it adds that such an option is never
  recorded as a technical arbitration.
- In the contract, the headings "The questions", "The three modes" and "The verdict", and the
  sentence that phax writes a hand-authored plan's question sections and decision log itself.
- In the contract's layout block, "A hand-authored plan's questions". It gives the §9 format of
  an open question under `## Open questions`, the Decision block that phax adds under
  `## Arbitrated questions`, the `## Decision log` that phax appends to, and the
  `Earlier decision: …` line.
- In the doctrine, its frontmatter (`name: phax-decide-plan-doctrine`) and its introduction, as
  for `phax-decide-spec-doctrine`.
