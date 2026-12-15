---
status: Draft
date: 2026-12-15
audience: implementation planning with Claude Code
scope: functional behavior and consumption surface
---
# Documentation and command-line words that read the first time

## 1. Context

phax has a README of about 22,000 words and a docs site of about 150,000 words in 47 pages. The site is rendered from the pages that site/pages.ts lists and is published from release tags. The command line prints two other kinds of text. The first is the help of its 44 command families, which is also the source of docs/cli/reference.md, the usage spec and the README's generated blocks (pnpm docs:cli, pnpm gen:usage-spec). The second is the refusals that phax builds from its issue model. Tests and the behaviour corpus assert many of these sentences word for word.

The readability sandbox of steme-corpus compared phax's pages with six documentation sets that developers praised before 2023: Django, PostgreSQL, the FreeBSD Handbook, Vue 2, React's 2022 docs and the Rust Book. phax's sentences are no longer than theirs and its words are no rarer. But each phax sentence carries two or three ideas, which appositions, colons, semicolons and parentheses pack together. The writing skill that came out of that work, write-docs, is now in .claude/skills/write-docs/ (copied from steme-corpus at 6c71875). It has one file of rules for every page and one file per page type: tutorial, how-to, explanation, reference, help, manual, error and pitch. holdline's pages were rewritten with it first.

The sandbox's corpus.toml already gives each phax page a type. docs/cli/** is generated reference. json-output, model-catalog, gate-profiles and structured-answers are reference. Nine pages are how-to guides: agent-session-failures, arbitration, code-repository, delegating, plan-estimate, plan-overview, release, revising-drafts and upgrading. docs/comparisons/**, the README and the rest of docs/*.md are explanation.

Here is how one refusal reads today. phax prints it when a configuration layer is in the 0.47 shape:

Configuration written for phax 0.47 or earlier is not read:
  /repo/phax.json: <reason>
Run `phax schema upgrade`, review the change and commit phax.json (see docs/upgrading.md).

The operator decided on 2026-12-15 to ship 0.48.0 as it is and to do the rewrite for 0.49.0.

Ground read:

- `docs/briefs/docs-rewrite.md` — The brief: rewrite the site, the README, the help and the refusals with write-docs for 0.49.0, keeping every claim; the decisions it leaves open.
- `.claude/skills/write-docs/SKILL.md` — The rules for every page: one idea per clause, linked sentences, keep every claim, rewrite the whole paragraph on later edits, keep a mixed page whole.
- `.claude/skills/write-docs/types/help.md` — The help type: a summary line, then usage, description, options and examples, with each option line starting with an imperative verb, ending with where the manual is.
- `.claude/skills/write-docs/types/error.md` — The error type: what is wrong, then where and why, then a help line; lowercase lines, no 'invalid' or 'wrong', names in backticks.
- `site/pages.ts` — The pages the docs site renders, from README and docs/*.md down to docs/comparisons/** and the blog post.
- `src/domain/errors.ts` — The older-configuration refusal of 0.48.0 and the other refusals' text, built from phax's issue model.
- `src/cli/definitions/run.ts` — phax run's option descriptions, such as 'Preview only — extracts the plan but performs no run actions'.
- `package.json` — docs:cli and gen:usage-spec write docs/cli/reference.md, the usage spec and the README's generated blocks from the help strings.
- `tests/behaviourCorpus/corpus.ts` — The behaviour corpus that asserts some of the command line's sentences word for word, as do integration and e2e tests.

## 2. Problem

Readers say they have to read phax's pages twice. The measures show why: a sentence that packs a definition, a consequence and an aside forces the reader to work out how they relate, and phax's pages do this far more often than the praised documentation. The same habit runs through the help strings and the refusals, which a reader meets in the middle of a task, when a second reading costs the most. Edits made one detail at a time made it worse, and nothing tells a later edit to stop. A rewrite that drops or adds a claim would be worse than none, because the pages are how operators learn what phax guarantees.

## 3. Product goal

With 0.49.0, every page of the docs site, the README, each command's help and each refusal phax prints is rewritten with the write-docs skill for its page type. Each says exactly what it said before, phax behaves exactly as before, and a reader understands each the first time they read it. Later edits keep it that way, because the repository tells whoever edits a page to follow the skill.

> Change how phax says things, never what it says or does.

## 4. Terminology

- **page** — A file that the docs site renders, as listed by site/pages.ts, or the README. Specs, plans, briefs, ideas and release notes are not pages in this spec.
- **command-line words** — The text phax prints for a person to read: the help of each command family (summary, description, option and exit-code lines) and the text of each refusal.
- **refusal** — The message phax prints when it will not do what the operator asked, built from its issue model, together with its exit code.
- **page type** — The write-docs type a page or text is written as: tutorial, how-to, explanation, reference, help, manual, error or pitch. Each type has its own file under .claude/skills/write-docs/types/.
- **claim** — A fact, condition, limit, default, exit code, path, command or example that a page or a message states. A rewrite keeps every claim and adds none.
- **packed sentence** — A sentence that adds a second idea next to the first through an apposition, a colon that introduces a detail or consequence, a semicolon, or parentheses holding a remark, instead of a clause with its own subject and verb.
- **mixed page** — A page that holds two page types, such as an explanation with a how-to section. The skill keeps it whole and says it could be split.
- **pilot** — One text of each kind rewritten first and read by the operator before the rest: the README's opening, docs/upgrading.md, one explanation page, one reference page, phax run --help and the older-configuration refusal.

## 5. Functional requirements

### 5.1 Every page is rewritten for its type

phax 0.49.0 SHALL ship every page and the README rewritten with the write-docs skill, following the rules of SKILL.md and of the type file of the page's type as corpus.toml classifies it.

### 5.2 No claim lost or added

Every rewritten page and every rewritten command-line text SHALL state each claim the text stated before the rewrite and SHALL state no claim the text did not state.

### 5.3 Headings, links, code and tables kept

Every rewritten page SHALL keep its headings, its links, its code blocks and its tables, so that every link into or out of the site still resolves.

### 5.4 Help strings follow the help type

The help of every command family SHALL follow the help type: a summary line that starts with a verb, a description of two or three sentences, and one option line per option that starts with an imperative verb and gives the default where there is one.

### 5.5 Generated pages follow the help strings

WHEN the help strings change THE system SHALL regenerate docs/cli/reference.md, the usage spec and the README's generated blocks from them, so that no generated text is rewritten by hand.

### 5.6 Refusals follow the error type

Every refusal phax prints SHALL follow the error type. It names the problem first, in the operator's terms. Then it says where and why, showing paths, keys and flags as the operator wrote them. Then it gives a help line that says what to do.

### 5.7 Behaviour unchanged

The rewrite SHALL leave phax's behaviour unchanged: the same exit codes, the same --json output shapes, and the same conditions that lead to each refusal.

### 5.8 Pilot before the sweep

WHILE the operator has not approved the pilot texts THE rewrite SHALL change no page or command-line text outside the pilot.

### 5.9 Mixed pages listed, kept whole

WHEN a rewritten page mixes two page types THE rewrite SHALL keep it whole as one page and SHALL name it, with its two types, in the review handoff of the change that rewrites it.

### 5.10 Later edits are told to follow the skill

AGENTS.md SHALL name write-docs as the skill to use for any edit to a page, the README, a help string or a refusal, and SHALL state the skill's rule that a change to a paragraph rewrites the whole paragraph.

## 6. Surface

### file: docs/*.md and README.md — indicative

Summary: Each page of the docs site and the README says the same things as before, in sentences that carry one idea each and say how they link.

before:

    The baseline, a committed file of accepted findings, can only shrink: a new finding fails the check (the
    old ones still pass); nothing else changes.

after:

    The baseline is a file in the repository that lists the findings you have accepted. It can only shrink,
    because any new finding makes the check fail, while the findings that are already in it still pass.

### cli: phax run --help — indicative

Summary: Running `phax run --help` shows what the command does by default, then one line per option that starts with a verb and gives its default.

before:

    --dry-run    Preview only — extracts the plan but performs no run actions
    --security   Security mode override (secure|unsafe|isolated, overrides config default)
    --allow-dirty  Allow starting when the working tree is dirty

after:

    --dry-run      Extract the plan and stop, without running any phase
    --security     Set the security mode for this run: secure, unsafe or isolated
                   (overrides the mode in phax.json)
    --allow-dirty  Start even when the working tree has uncommitted changes

### cli: the older-configuration refusal — indicative

Summary: When a configuration file is in the 0.47 shape, phax names the problem first, lists each file with its reason, and ends with a help line that gives the command to run.

before:

    Configuration written for phax 0.47 or earlier is not read:
      /repo/phax.json: <reason>
    Run `phax schema upgrade`, review the change and commit phax.json (see docs/upgrading.md).
    $? = 2

after:

    error: phax does not read configuration written for phax 0.47 or earlier
      /repo/phax.json: <reason>
    help: run `phax schema upgrade`, review the change, then commit `phax.json`
    more: docs/upgrading.md
    $? = 2

### file: AGENTS.md — normative

Summary: An agent or contributor who edits a page, a help string or a refusal is told to use write-docs and to rewrite the whole paragraph they change.

before:

    | `write-docs`              | writing or rewriting a docs page, the README, a command's help or an error message |

after:

    | `write-docs`              | writing or rewriting a docs page, the README, a command's help or an error message |

    - Any edit to a docs page, the README, a help string or a refusal follows `write-docs`. When a change touches a
      paragraph, rewrite the whole paragraph instead of inserting the new detail into a sentence.

## 7. Non-goals

- Specs, plans, briefs, ideas and the release notes of past releases are not rewritten.
- No claim is added or dropped, and no behaviour changes: exit codes, --json shapes, flags and the conditions of each refusal stay as they are.
- The marketing site, postponed on 2026-12-09, is not part of this change.
- No mixed page is split in this change. The rewrite lists the mixed pages, and splitting them is a later decision for the operator.
- Running the steme-corpus readability sandbox from phax, or copying its measures into phax, is not part of this change. Measurement happens in steme-corpus.
- The write-docs skill itself is not edited in phax. Its copy changes only when it is synced from steme-corpus.
- No new pages, tutorials or manuals are written. Pages keep the type corpus.toml gives them.

## 8. Acceptance criteria

### Every site page is rewritten

Given the 0.49.0 release branch, when the operator goes through the pages that site/pages.ts lists, and the README, then each one has a commit in this change that rewrites it under its corpus.toml type, and none is left in its 0.48.0 wording. (refs §5.1)

### Claims survive the rewrite

Given a page or a command-line text and its 0.48.0 version, when the reviewer lists the claims of each version (facts, conditions, limits, defaults, exit codes, paths, commands, examples), then the two lists hold the same claims, and the review handoff records this comparison for every rewritten file. (refs §5.2)

### Site still builds with every link

Given the rewritten pages, when the docs site is built and its link check runs, then the build succeeds, every internal link and anchor resolves, and each page keeps the headings, code blocks and tables of its 0.48.0 version. (refs §5.3)

### Help lines start with a verb

Given the help of every command family, when `phax <command> --help` is printed for each of them, then the summary line and every option line start with a verb in the imperative, every option with a default names it, and no line starts with 'This option' or the option's own name. (refs §5.4)

### Generated pages match the help

Given the rewritten help strings, when `pnpm docs:cli` and `pnpm gen:usage-spec` run, then they leave docs/cli/reference.md, the usage spec and the README's generated blocks unchanged, because the committed files were generated from the same strings. (refs §5.5)

### Older-configuration refusal reads in order

Given a repository whose phax.json is in the 0.47 shape, when any configuration-loading command runs, such as `phax run`, then it exits 2 and prints the problem first, then each older layer by path with its reason, then a help line naming `phax schema upgrade`, without the words 'invalid' or 'wrong'. (refs §5.6)

### Behaviour corpus passes on new wording only

Given the rewritten command-line words, when `pnpm check:full` runs, then it passes, and every test or behaviour-corpus change in this change updates expected text only, never an exit code, a --json field or a condition. (refs §5.7, §5.2)

### Pilot approved before the sweep

Given the history of this change, when the operator reads its commits in order, then the README's opening, docs/upgrading.md, one explanation page, one reference page, `phax run --help` and the older-configuration refusal are rewritten first, and no other page or text changes before the operator's recorded approval of the pilot. (refs §5.8)

### Mixed pages named in the handoff

Given a rewritten page that holds two page types, when the operator reads the review handoff of the change that rewrote it, then the page is named there with its two types, and it is still one file at its 0.48.0 path. (refs §5.9)

### AGENTS.md tells later edits to follow the skill

Given AGENTS.md in 0.49.0, when an agent reads it before editing a page, a help string or a refusal, then it names `write-docs` for that edit and states that a change to a paragraph rewrites the whole paragraph. (refs §5.10)

## 9. Open questions

### q-vehicle — What carries the rewrite: a phax run, or pull requests written by hand from an interactive session?

- run — One phax run whose phases each rewrite one page type, docs first, then the command-line words — abandons: Turn-by-turn steering of tone inside a phase. The operator reads each type's result only at the phase's review, not paragraph by paragraph.
- hand — Pull requests written by hand from an interactive session, one page type at a time — abandons: The run's records, gates and review handoff for most of the work. The code part still needs a gated run, because tests assert the messages, so the work splits across two vehicles.

Recommendation: run — The claim-by-claim review that r-claims needs is what a phase handoff records, and the code part needs gates anyway. Because the pilot settles the tone first, the loss of turn-by-turn steering costs little.

### q-split-spec — Are the command-line words part of this spec, or a second spec?

- one — One spec for pages, help and refusals — abandons: The pages shipping independently. The docs phases wait on the same plan, and so on the same approval, as the code phases.
- two — One spec for the pages, and a second for the help and refusals — abandons: One voice settled once. Two pilots and two approvals risk the help and the pages drifting apart, and the generated reference sits between them.

Recommendation: one — The generated reference and the README's generated blocks come from the help strings, so the two parts touch the same files. Both ship together in 0.49.0, so the docs part loses nothing by waiting.

### q-mixed-split — Is any mixed page split in this change?

- none — Split none. List the mixed pages in the handoff and decide later — abandons: A clearer site in 0.49.0. Readers keep meeting pages whose purpose they cannot tell until a later release.
- split — Split the mixed pages in this run, where the operator approves each split — abandons: The rewrite being a change of wording only. Splits move content and links, which breaks the 'no structure change' rule and makes claim-by-claim review harder.

Recommendation: none — Keeping each file whole is what lets a reviewer compare old and new claim by claim. A split is a structural change that is better decided on the list this run produces.

### q-guard — What keeps the rewrite from decaying after 0.49.0?

- agents — Only the skill, named in AGENTS.md with the whole-paragraph rule — abandons: Any mechanical check. A later edit that packs sentences again passes every gate, and only review catches it.
- measure — A CI check of packed sentences per page, with a baseline — abandons: phax's independence from steme-corpus's measures. The measure lives in a Python sandbox this repository does not drive, so porting it adds a tool and a baseline to maintain, and it would flag correct colons and parentheses.

Recommendation: agents — The measure cannot tell a list colon from a packing colon without the sandbox's parser, so a gate would be noisy. The cheaper loss is to rely on the skill, and to revisit a check once steme-corpus ships one.

### q-skill-sync — How does phax's copy of write-docs follow steme-corpus's draft?

- pinned — Keep the copy pinned at 6c71875 for this rewrite, and sync it by hand in later releases, recording the commit — abandons: Improvements that steme-corpus makes to the skill during the rewrite. Pages rewritten in 0.49.0 follow the pinned rules.
- track — Sync the copy whenever steme-corpus changes it, during the rewrite too — abandons: One fixed rulebook for the whole rewrite. Early and late pages may follow different rules, and the pilot's approval may no longer hold.

Recommendation: pinned — The pilot settles the tone against one version of the rules, and a moving skill would undo that approval. A recorded commit keeps later syncs explicit.

## 9b. Arbitrated questions

None.

## 10. Implementation-planning note

Settled:

- Every page site/pages.ts lists, and the README, is rewritten under the type corpus.toml gives it, with docs/cli/** regenerated from the help strings and never edited by hand.
- The pilot comes first: the README's opening, docs/upgrading.md, one explanation page, one reference page, phax run --help and the older-configuration refusal. The sweep waits for the operator's approval of it.
- No claim changes and no behaviour changes. Exit codes, --json shapes and the conditions of each refusal stay as they are.
- Mixed pages stay whole and are listed in the review handoff.

Left open:

- Which explanation page and which reference page make up the pilot.
- The order of the page types in the sweep, and how many phases the work takes.
- The exact final wording of each help line and refusal, which the pilot settles and the §6 examples only sketch.

Constraints:

- Tests and the behaviour corpus that assert command-line sentences word for word change only in their expected text, in the same commit as the wording.
- The --json output of a refusal keeps its fields. Only the human-readable message text changes.
- Each phase's handoff records the claim comparison for every file it rewrote, so the review can check r-claims.
- pnpm check:full and the site build with its link check pass at the end of every phase.
- The rewrite reaches readers through the 0.49.0 release tag. Nothing is published before it.

## 11. Docs page

None — The change rewrites the existing pages rather than adding a feature that needs a page of its own. The only lasting rule for contributors goes into AGENTS.md.
