---
status: Completed
source-spec: docs/specs/2612151014-docs-rewrite.md
completes-spec: true
approved:
  date: 2026-12-15
  baseline: ff8fa1e
---
# Docs rewrite

This run sweeps phax's pages, help strings and refusals with the write-docs skill for 0.49.0. It changes how phax says things and never what it says or does. The pilot is merged on main (#333), and its six texts are the reference for tone that every phase follows. They are README.md from the top to the `## Install` heading, the introduction and the 0.48.0 entry of docs/upgrading.md, docs/phax-home.md, docs/structured-answers.md, the help of `phax run` in src/cli/definitions/run.ts, and the older-configuration refusal in src/domain/errors.ts with its renderer in src/cli/commands/reportConfigError.ts. The run does not rewrite them again.

The run has four parts. Phases 01 and 02 apply the five splits the operator approved in #333. They move text as it is, so that a later phase rewrites each moved section in its new home. Phases 03 to 10 rewrite the pages type by type: how-to guides, manuals, reference, then explanations and the comparisons. Phases 11 and 12 are an acceptance pair for the help strings. Phase 11 freezes a test of the help type's form, and phase 12 rewrites every command's help and regenerates docs/cli/reference.md, phax.usage.kdl and the README's generated block. Phases 13 to 16 rewrite the refusals area by area. Phase 17 adds the whole-paragraph rule to AGENTS.md and checks the run as a whole.

Every phase keeps every claim and adds none. Its handoff lists, for every file it rewrote, the claims of the origin/main version and where each one now stands, and for every split, where each claim of the old page now lives. The page inventory approved in #333, docs/briefs/docs-rewrite-splits.md, gives each page its type. The spec's criteria ac-pilot-first and ac-mixed-listed were met by the pilot pull request #333 before this plan. Phase 17 checks that no phase touched a pilot text, and no phase covers ac-mixed-listed again. No phase is declared interactive, because the pilot already settled the tone. The operator can hold any phase with `phax run --hold`.

## Gate profile

`standard`

## Required commands

- `pnpm docs:cli`
- `pnpm gen:usage-spec`

Both commands are already in `security.agentCommands` in phax.json, and the gate commands come from the standard profile, so phax.json needs no change before the run.

## Technical arbitrations

- Page types come from the inventory in docs/briefs/docs-rewrite-splits.md, which supersedes corpus.toml where the two differ. The operator approved these departures in #333. Loss accepted: phax's page types no longer match the steme-corpus sandbox's classification until the sandbox is updated.
- Splits move text as it is, in their own phases (01 and 02), before the phases that rewrite the moved sections. The trace of a split is then a map from each old section to its new file, and the claim comparison of the rewrite happens in the later phase. Loss accepted: two commits touch each moved section.
- docs/model-catalog-record.md keeps the section numbers §1 to §6. Its §2 is a one-line pointer to the reference page, and its §4 holds the complete jobs table with its Justification column. docs/model-catalog.md keeps the jobs table without the Justification column. tests/unit/modelCatalogDefaults.test.ts and the ac-one-read block of tests/unit/routing/catalogRefresh.test.ts change only the file they read, from docs/model-catalog.md to docs/model-catalog-record.md. Their assertions do not change. Loss accepted: the jobs table appears on both pages, so a change of a default edits both.
- New pages take these routes in site/pages.ts: /security/protected-paths, /guide/interactive-phases, /guide/acceptance-provider, /contributing/model-catalog-record and /contributing/release-notes. Each also goes into SOURCE_FILES in site/build/sources.ts. Loss accepted: the record of the model catalog is now on the site, where a user can land on it.
- The pages are rewritten before the command-line words. A phase that changes a help line or a refusal which a page quotes word for word updates that quote in the same commit. Loss accepted: a few rewritten pages get one more small edit in a later phase.
- The help strings are rewritten in one phase (12), against an acceptance test frozen in phase 11. The test checks the help type's form mechanically. A summary or option line must open with a capital letter, must not open with an article, a pronoun, a conjunction, 'This option' or the option's own name, and must not open with a third-person form or an -ing form. An option with a declared default must name it. Loss accepted: the imperative check is a heuristic, so a noun opener that is not on its list passes the gate, and only review catches it.
- The positioning places stay word for word: PERSON_PITCH and AGENT_PITCH wherever they are held (the README description, the root program summary, the usage spec's about, the opening paragraph and list of docs/delegating.md). So do the anchors that tests/unit/site/positioningRepository.test.ts reads in the comparisons: the `The one-line difference` heading, the paragraphs opening 'So <name> is closer' and 'They are composable', and the words 'verified delegation' in them. The root summary is exempt from the help-form test. Loss accepted: these passages keep their current sentences, because they are positioning and not wording.
- Refusals in scope are the messages phax prints to an operator from src/app, src/domain, src/cli, the live decoders in src/schemas and the real adapters in src/infra. Out of scope are src/schemas/history/** (frozen copies of past formats), src/infra/fakes/** (test doubles, changed only where a contract test pins their agreement with the real adapter), and the command library's own parse errors (already in the error type's `error:` form, and pinned to Commander by the conformance suite). Loss accepted: those messages keep their wording.
- A refusal's help line gives the remedy that phax already states for the same condition, in that refusal, in another command's refusal or in the docs. When none is stated anywhere, the help line names the fix that the 'where and why' lines already imply, such as the key, file or flag to change. Each such line is listed in the handoff for review. Loss accepted: some help lines restate the obvious fix instead of giving new guidance, because new guidance would be a new claim.
- The commands that wrap a configuration error in their own `Config error: <message>` text render it through configErrorText from src/cli/commands/reportConfigError.ts instead. The older-configuration refusal then reads the same, problem first, in every configuration-loading command. Exit codes and --json fields stay as they are. Loss accepted: those commands now also print the remedy line that reportConfigError already prints for the same error.

---

## phase-01 — Split security.md and model-catalog.md as approved {#phase-01-split-security-catalog}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium

Apply Split 1 and Split 2 of the approved inventory, moving text as it is. Protected paths gets its own page, the maintainer sections of security.md move into CONTRIBUTING.md, and the maintainers' decision record of the model catalog moves into docs/model-catalog-record.md. Every link to a moved section is repointed, and the site still builds.

### Detailed instructions

- Read docs/briefs/docs-rewrite-splits.md, sections 'Split 1: docs/security.md' and 'Split 2: docs/model-catalog.md'. They name every section that stays, every section that moves and every link to change. Follow them exactly. This phase moves text and does not rewrite it. Keep each moved paragraph, table and code block byte for byte, and change only link targets and the minimum of glue a moved section needs, such as a page title or a one-line opening that names what the page holds.
- Split 1: create docs/protected-paths.md (title 'Protected paths'), holding the whole `### Protected paths` section of docs/security.md. Promote its headings one level so the page opens with a `#` title, and keep their text so that the anchors below the title keep their slugs. Remove the section from docs/security.md.
- Split 1: add a `## Security checks` section to CONTRIBUTING.md. It holds 'Auditing the codebase' (`pnpm audit:security`), 'Keeping security high' with its Example CI job, and the seventh item of Best Practices, all moved from docs/security.md. Remove them from docs/security.md, so that Best Practices keeps its first six items.
- Split 1 links: docs/comparisons/agentic-practices.md (around line 40) changes `../security.md#protected-paths` to `../protected-paths.md`. docs/security.md (around lines 329 and 333) changes `#protected-paths` to `protected-paths.md`. In the moved Protected paths text, `#shell-command-execution` becomes `security.md#shell-command-execution`. In the moved maintainer text in CONTRIBUTING.md, `property-tests.md` becomes `docs/property-tests.md`. The links to `#shell-command-execution`, `#read-only-review-sessions`, `#resuming-a-run` and `#what-a-claude-code-session-loads` stay, because their targets stay in docs/security.md.
- Split 1: tests/unit/securityDocs.test.ts reads the MCP capability table, the Codex settings sentence and the unsafe banner from docs/security.md. All three stay on that page. Do not edit the test.
- Split 2: create docs/model-catalog-record.md (title 'Model catalog decision record'). It holds the opening paragraph with its 'State described' paragraph, `## 1. Sources of truth`, and a `## 2.` section that is one sentence linking to docs/model-catalog.md for the catalog entries. Its `## 3. Cross-provider anchors` holds the rules, 'One read', the Claude hub scores, the table of spokes and anchors with its Basis column, 'Deprecated and by-name spokes are one-way' and 'Haiku 5.5 reaches Codex through GPT-6 Luna'. Its `## 4. Cost basis and phax's built-in defaults` holds the list of sources, the cost table, 'Rule for a default', the paragraph on the candidates and the complete jobs table with its Justification column, unchanged. It ends with `## 5. Refresh checklist` and `## 6. Refresh log`. Keep the `## N.` heading texts exactly, because tests locate sections by them.
- Split 2: docs/model-catalog.md keeps `## 2. Catalog entries and where each came from` with the claude-code, codex-cli and mistral-vibe tables unchanged, because tests/unit/routing/catalogRefresh.test.ts reads the codex-cli table by its `### codex-cli` and `### mistral-vibe` headings. It also keeps a `## 3. Cross-provider anchors` holding the table under 'Which Claude entries reach Codex' and the paragraph 'No Claude request reaches Vibe', and a `## 4.` section holding the jobs table without its Justification column, followed by the closing paragraph saying that explicit phax.json settings win. Give it a short opening that says it is the reference of the models phax routes to, and links to the record for why.
- Split 2 tests: in tests/unit/modelCatalogDefaults.test.ts, change only the file that `section4` reads, from docs/model-catalog.md to docs/model-catalog-record.md. In tests/unit/routing/catalogRefresh.test.ts, change only the file that the `ac-one-read` block reads (the `## 3.` to `## 4.` section), to docs/model-catalog-record.md. Do not change any assertion, and update the comments naming the file.
- Split 2 links and comments: docs/model-routing.md line 5 points to the record. Check lines 21, 74 and 103, and point the link at line 103 (which talks about the table order of `#3-cross-provider-anchors`) at the route table on docs/model-catalog.md. Code comments that cite a section number point to the record, changing only the file name: src/domain/routing/defaults.ts:21 (§3), src/schemas/phaxConfig.ts:78, :124, :147 and :157 (§4), and src/cli/definitions/adjustPlan.ts:39 (§4). README.md:706 stays on docs/model-catalog.md.
- Site: add docs/protected-paths.md to the `files` list of site/pages.ts right after the /security entry, with route /security/protected-paths. Add docs/model-catalog-record.md after the /contributing/release entry, with route /contributing/model-catalog-record. Give each a title and a one-sentence description in the form of the existing descriptions. Add both paths to SOURCE_FILES in site/build/sources.ts.
- Run `pnpm site:build` locally if the gate profile's terminal step is not enough to see link failures early: every internal link and anchor must resolve. Run `pnpm test` to see the docs tests pass.

### Planned files to create

- `docs/protected-paths.md`
- `docs/model-catalog-record.md`

### Planned files to edit

- `docs/security.md`
- `CONTRIBUTING.md`
- `docs/comparisons/agentic-practices.md`
- `docs/model-catalog.md`
- `docs/model-routing.md`
- `src/domain/routing/defaults.ts`
- `src/schemas/phaxConfig.ts`
- `src/cli/definitions/adjustPlan.ts`
- `tests/unit/modelCatalogDefaults.test.ts`
- `tests/unit/routing/catalogRefresh.test.ts`
- `site/pages.ts`
- `site/build/sources.ts`

### Optional files that may be edited

- `docs/gate-profiles.md`
- `tests/unit/securityDocs.test.ts`

### Boundary contracts

The site build (consumer) needs every rendered source listed exactly once in site/pages.ts and SOURCE_FILES (producer). The catalog tests (consumer) need the `## 3.`, `## 4.` and `## 5.` headings and the jobs table with its Justification column in the file they read.

### Test strategy

- each moved section lands in the file the approved split names, unchanged, and nothing else moves — small · example · the section lists of Split 1 and Split 2 in docs/briefs/docs-rewrite-splits.md, compared in the handoff · in-phase · ac-split-applied
- every claim of the old security.md and model-catalog.md lives in exactly one named place after the split — small · example · the claim list of both pages at origin/main, mapped section by section in the handoff · in-phase · ac-claims-kept
- the site builds and every internal link and anchor resolves, the moved ones included — medium · smoke · pnpm site:build and its link check · in-phase · ac-links-resolve
- the catalog tests pass against the record with unchanged assertions — small · example · tests/unit/modelCatalogDefaults.test.ts and tests/unit/routing/catalogRefresh.test.ts, whose diff changes only the file path · in-phase · ac-behaviour-same

### Implementation order

1. Create docs/protected-paths.md and remove the section from docs/security.md.
2. Move the maintainer sections into CONTRIBUTING.md.
3. Create docs/model-catalog-record.md and cut docs/model-catalog.md down to its reference parts.
4. Repoint the two catalog tests and the code comments.
5. Fix every listed link.
6. Register both pages in site/pages.ts and site/build/sources.ts, then build the site and run the tests.

### Excluded scope

- Rewriting any moved or remaining text: phases 06, 07 and 08 rewrite these pages.
- Moving `## Before-gate steps and protected writers` out of docs/gate-profiles.md: it was flagged, not approved.
- Splits 3, 4 and 5 (phase-02).
- Any change to an assertion of a test.

### Verification

The section lists of Split 1 and Split 2 map one to one onto the new files. `git diff` on the moved text shows moves only, with link targets the only changed words. Both catalog tests pass with a diff limited to the path they read.

### Expected handoff content

For each split, a table mapping every section of the old page to its new file and heading, and for every claim of the old page where it now lives. The two new routes and their site/pages.ts entries. Every link changed, as old target and new target. The exact headings docs/model-catalog-record.md keeps, so that phases 06 and 08 rewrite around them. Any deviation from the planned file lists, with the reason.

### Commit subject

`docs(security,model-catalog): split protected paths, maintainer checks and the catalog record into their own pages`

### Commit body

Apply Split 1 and Split 2 that the operator approved in #333, moving text as it is. Protected paths moves to docs/protected-paths.md, the security audit sections move to a Security checks section of CONTRIBUTING.md, and the catalog's decision record moves to docs/model-catalog-record.md, keeping its section numbers. Links, code comments and the two catalog tests that read §3 and §4 follow the move, and both pages join the site.

---

## phase-02 — Split the README's Run a plan, acceptance-phases.md and release.md as approved {#phase-02-split-run-acceptance-release}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium

Apply Split 3, Split 4 and Split 5 of the approved inventory, moving text as it is. Interactive phases gets its own page, the acceptance provider protocol gets its own page, and the release notes reference leaves the release how-to. Every link to a moved section is repointed, and the site still builds.

### Detailed instructions

- Read docs/briefs/docs-rewrite-splits.md, sections 'Split 3', 'Split 4' and 'Split 5'. They name every section that stays, every section that moves and every link to change. Follow them exactly. This phase moves text and does not rewrite it. Keep each moved paragraph, table and code block byte for byte, and change only link targets and the minimum of glue a moved section needs.
- Split 3: create docs/interactive-phases.md (title 'Review a phase during a run'). It holds the body of the README's `### Interactive phases`, `#### Holding a run`, `#### Reviews inside an acceptance pair`, and the first paragraph of `#### Who closed the stop, and the transcripts`. It ends with one sentence linking to `plan-estimate.md#interactive-phases` for the cost ledger, which replaces the closing sentence of 'Review handoff, PR and run list'.
- Split 3: move `#### The record of a stop`, with the transcripts paragraph of 'Who closed the stop', into README `## Records` as `### The record of a stop`. Move the review-handoff and pull-request paragraphs of `#### Review handoff, PR and run list` into README `## Review and land`, and the `run-list` JSON with the note on `.runs[]` into docs/json-output.md, in the section that documents run-list or the closest one.
- Split 3 drops `#### The security record` and `#### What phax reads from a provider's session store` from the README, because docs/security.md says the same thing. Before you drop a sentence, find the passage of docs/security.md that states each of its claims. If a claim is not there, do not drop it: move it into docs/interactive-phases.md instead, and say so in the handoff.
- Split 3 links: README.md around line 397 (When a run stops) changes `#interactive-phases` to `docs/interactive-phases.md`. docs/acceptance-phases.md around line 154 and docs/security.md around line 449 change `../README.md#interactive-phases` to `interactive-phases.md`. README.md around line 1008 (Extend phax) changes `#reviews-inside-an-acceptance-pair` to `docs/interactive-phases.md#reviews-inside-an-acceptance-pair`. In the moved text, `#the-record-of-a-stop` becomes `../README.md#the-record-of-a-stop`, `#persisted-formats` becomes `../README.md#persisted-formats`, and `docs/acceptance-phases.md`, `docs/plan-estimate.md` and `docs/upgrading.md` become `acceptance-phases.md`, `plan-estimate.md` and `upgrading.md`. The README route keeps its `## Run a plan` heading, so its site/pages.ts entry does not change. Note that README line 408 holds a `## phase-02` heading inside a fenced example: it is not a section, so leave it.
- Split 4: create docs/acceptance-provider.md (title 'Acceptance provider') holding Configure a provider, The request, The answer and An example provider, moved from docs/acceptance-phases.md. In the moved text, `#write-an-acceptance-first-plan` becomes `acceptance-phases.md#write-an-acceptance-first-plan`. Its link to `../examples/vitest-acceptance/` keeps working. In README `### Acceptance provider` under Extend phax, add a link to docs/acceptance-provider.md for the detail, as the inventory asks. tests/unit/acceptanceDocs.test.ts checks the acceptance page's title and source. Keep the title 'Acceptance phases' on docs/acceptance-phases.md.
- Split 5: create docs/release-notes.md (title 'How the release notes are written') holding `## Release notes` of docs/release.md with its four subsections. In docs/release.md, step 2's link `#release-notes` becomes `release-notes.md`, and the Preview command stays in the step list as one line, as the inventory proposes.
- Site: add each new page to the `files` list of site/pages.ts: /guide/interactive-phases right before /guide/acceptance-phases, /guide/acceptance-provider right after it, and /contributing/release-notes right after /contributing/release. Give each a title and a one-sentence description in the form of the existing ones. Add the three paths to SOURCE_FILES in site/build/sources.ts.
- Run `pnpm test` and `pnpm site:build`: every internal link and anchor must resolve.

### Planned files to create

- `docs/interactive-phases.md`
- `docs/acceptance-provider.md`
- `docs/release-notes.md`

### Planned files to edit

- `README.md`
- `docs/json-output.md`
- `docs/acceptance-phases.md`
- `docs/security.md`
- `docs/release.md`
- `site/pages.ts`
- `site/build/sources.ts`

### Optional files that may be edited

- `docs/plan-estimate.md`
- `tests/unit/acceptanceDocs.test.ts`
- `tests/unit/approvalRecordDocs.test.ts`

### Boundary contracts

The site build (consumer) needs every rendered source listed exactly once in site/pages.ts and SOURCE_FILES (producer), and splits the README by its `##` headings, which this phase keeps.

### Test strategy

- each moved or dropped section goes where the approved split says, and nothing else moves — small · example · the section lists of Splits 3, 4 and 5 in docs/briefs/docs-rewrite-splits.md, compared in the handoff · in-phase · ac-split-applied
- every claim of the old sections lives in exactly one named place, a dropped claim included — small · example · the claim list of each old section at origin/main, mapped in the handoff to its new file or to the docs/security.md passage that states it · in-phase · ac-claims-kept
- the site builds and every internal link and anchor resolves, the moved ones included — medium · smoke · pnpm site:build and its link check · in-phase · ac-links-resolve

### Implementation order

1. Create docs/release-notes.md and cut docs/release.md.
2. Create docs/acceptance-provider.md and cut docs/acceptance-phases.md.
3. Create docs/interactive-phases.md and move the reference parts into README Records, README Review and land and docs/json-output.md.
4. Drop the two duplicated README sections after checking each claim against docs/security.md.
5. Fix every listed link and register the pages, then build the site and run the tests.

### Excluded scope

- Rewriting any moved or remaining text: phases 03, 04, 06 and 07 rewrite these pages.
- Splits 1 and 2 (phase-01).
- Moving any other README section into docs/: the inventory flags the README as a whole but proposes no split.

### Verification

The section lists of Splits 3, 4 and 5 map one to one onto the new files and the README sections. Each dropped README sentence has a docs/security.md passage named in the handoff for each of its claims. The site builds with every link resolving.

### Expected handoff content

For each split, a table mapping every section of the old page to its new file and heading, and for every claim of the old page where it now lives, including the docs/security.md passage for each claim of a dropped section. The three new routes. Every link changed, as old target and new target. Any deviation from the planned file lists, with the reason.

### Commit subject

`docs(readme,acceptance,release): split interactive phases, the acceptance provider and release notes into their own pages`

### Commit body

Apply Splits 3, 4 and 5 that the operator approved in #333, moving text as it is. Interactive phases leave the README's Run a plan for docs/interactive-phases.md, with their reference parts moved to Records, Review and land and docs/json-output.md, and two sections that docs/security.md already holds dropped. The acceptance provider protocol moves to docs/acceptance-provider.md and the release notes reference to docs/release-notes.md. Links follow, and the pages join the site.

---

## phase-03 — Rewrite the README's how-to routes and the first how-to guides {#phase-03-howto-readme-guides}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** Rewriting prose under write-docs while keeping every claim takes judgment on each sentence; the brief assigns claude-opus-5-5 at medium to the prose phases.

Rewrite the README's how-to routes and four how-to guides with write-docs, so that each says exactly what it said before, one idea per clause. This covers Install, Set up a project, Specs and plans, Run a plan, Review and land and Troubleshooting in the README, plus docs/interactive-phases.md, docs/delegating.md, docs/code-repository.md and docs/agent-session-failures.md, about 11,600 words.

### Detailed instructions

- Load .claude/skills/write-docs/SKILL.md and .claude/skills/write-docs/types/how-to.md before editing. Read the pilot texts on main first, as the reference for tone: README.md from the top to `## Install`, the 0.48.0 entry of docs/upgrading.md, docs/phax-home.md and docs/structured-answers.md. The type of each page is the Type column of docs/briefs/docs-rewrite-splits.md, which supersedes corpus.toml. Where it marks a page 'minor', keep the page whole and write each section for what it is, as the skill says for a mixed page.
- Rewrite these README sections: `## Install`, `## Set up a project`, `## Specs and plans`, `## Run a plan`, `## Review and land` and `## Troubleshooting`, including the text phase-02 moved into Review and land. The pilot covers the README up to the `## Install` heading. If `git log` shows that #333 already rewrote Install, leave it and say so in the handoff. Do not touch the README's intro, Quickstart, Concepts, Records, Providers and security, Extend phax, Persisted formats, Read phax files from code, Exit codes or Environment, nor the generated block under `## CLI command reference`.
- Rewrite docs/interactive-phases.md, docs/delegating.md, docs/code-repository.md and docs/agent-session-failures.md in full.
- docs/delegating.md: its opening paragraph is AGENT_PITCH and the list right under it is the agent detail, both held word for word by tests/unit/site/positioningRepository.test.ts. Leave both exactly as they are. The same test checks that the page shows --json, --json-schema and phax --usage, links the exit codes, and that its delegation sequence names only real commands and flags, every approve and decide names its arbiter, and the spec is approved before the plan. Keep all of that.
- Keep every claim and add none: each fact, condition, limit, default, exit code, path, command and example. Before editing a file, list the claims of its origin/main version. After rewriting, list them again and compare them one by one.
- Keep every heading's text exactly, because anchors and the site's README routes depend on it. Keep every link target, every code block byte for byte, and every table's rows, columns and facts. Cell prose may be reworded only where a cell packs two ideas, without changing its facts.
- Where a test pins a sentence (for example tests/unit/completesSpecDocs.test.ts and tests/unit/approvalRecordDocs.test.ts read README.md), either keep the pinned words or update only the expected text in the same commit. Never change what kind of assertion a test makes.
- Change no file under src/. This phase changes wording only.

### Planned files to create

- (none)

### Planned files to edit

- `README.md`
- `docs/interactive-phases.md`
- `docs/delegating.md`
- `docs/code-repository.md`
- `docs/agent-session-failures.md`

### Optional files that may be edited

- `tests/unit/completesSpecDocs.test.ts`
- `tests/unit/approvalRecordDocs.test.ts`

### Test strategy

- each rewritten file states the claims of its origin/main version and no other — small · example · the claim list of each file at origin/main, compared claim by claim in the handoff · in-phase · ac-claims-kept
- each page and README route of the phase is rewritten under its inventory type — small · example · the Type column of docs/briefs/docs-rewrite-splits.md and the write-docs type file · in-phase · ac-pages-rewritten
- the site builds, every link and anchor resolves, and headings, code blocks and tables are those of origin/main — medium · smoke · pnpm site:build with its link check, and a diff of headings, fences and table rows against origin/main · in-phase · ac-links-resolve
- the positioning places on docs/delegating.md stay word for word — small · example · tests/unit/site/positioningRepository.test.ts, unchanged · in-phase

### Implementation order

1. Read the pilot texts and the skill.
2. Rewrite the four docs/ pages, one at a time, each with its claim comparison.
3. Rewrite the README routes in document order.
4. Run the docs tests and the site build.

### Excluded scope

- The README's pilot opening, its other routes and its generated block.
- The how-to guides of phase-04 (assignment-bounds, acceptance-phases, release, CONTRIBUTING).
- Any file under src/.
- Any edit of tests/unit/site/positioningRepository.test.ts.

### Verification

For every file, the handoff's claim lists of the old and new version hold the same claims. A diff of headings, fenced blocks and table rows against origin/main shows no change beyond reworded cell prose.

### Expected handoff content

For each rewritten file and README route, its claim list before and after, with any claim that moved between sentences or sections and none added or dropped. Any test whose expected text changed, with the old and new sentence. Whether Install was in the pilot. Any deviation from the planned file lists, with the reason.

### Commit subject

`docs(howto): rewrite the README's how-to routes and four guides with write-docs`

### Commit body

Rewrite Install, Set up a project, Specs and plans, Run a plan, Review and land and Troubleshooting in the README, and docs/interactive-phases.md, docs/delegating.md, docs/code-repository.md and docs/agent-session-failures.md, under the how-to type of write-docs. Every claim stays and none is added. Headings, links, code blocks and tables are kept, and the agent pitch on the delegating page stays word for word.

---

## phase-04 — Rewrite the remaining how-to guides and CONTRIBUTING.md {#phase-04-howto-remaining}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** Rewriting prose under write-docs while keeping every claim takes judgment on each sentence; the brief assigns claude-opus-5-5 at medium to the prose phases.

Rewrite docs/assignment-bounds.md, docs/acceptance-phases.md, docs/release.md and CONTRIBUTING.md with write-docs, the new Security checks section included, so that each says exactly what it said before, one idea per clause. That is about 7,200 words.

### Detailed instructions

- Load .claude/skills/write-docs/SKILL.md and .claude/skills/write-docs/types/how-to.md, plus types/explanation.md for the four orientation sections of CONTRIBUTING.md (The binary, The behaviour corpus, The state machine, Telemetry), which the inventory marks as explanation inside a how-to hub. Read the pilot texts on main first: README.md up to `## Install`, the 0.48.0 entry of docs/upgrading.md, docs/phax-home.md and docs/structured-answers.md.
- Rewrite docs/assignment-bounds.md, docs/acceptance-phases.md (what is left after phase-02 moved the provider protocol out), docs/release.md (what is left after phase-02 moved the release notes out) and CONTRIBUTING.md in full, including the `## Security checks` section phase-01 added.
- tests/unit/acceptanceDocs.test.ts checks the title 'Acceptance phases' and the page map entry of docs/acceptance-phases.md. Keep them.
- Keep every claim and add none. Before editing a file, list the claims of its origin/main version. For the text that phase-01 or phase-02 moved, the 'before' version is the moved text as it stands at the start of this phase. After rewriting, list the claims again and compare.
- Keep every heading's text, every link target, every code block byte for byte (the CI job example included) and every table's rows, columns and facts.
- Where a test pins a sentence, keep the pinned words or update only the expected text in the same commit.
- Change no file under src/.

### Planned files to create

- (none)

### Planned files to edit

- `docs/assignment-bounds.md`
- `docs/acceptance-phases.md`
- `docs/release.md`
- `CONTRIBUTING.md`

### Optional files that may be edited

- `tests/unit/acceptanceDocs.test.ts`

### Test strategy

- each rewritten file states the claims of its version before the phase and no other — small · example · the claim list of each file at the phase's start, compared claim by claim in the handoff · in-phase · ac-claims-kept
- each page of the phase is rewritten under its inventory type — small · example · the Type column of docs/briefs/docs-rewrite-splits.md and the write-docs type files · in-phase · ac-pages-rewritten
- the site builds, every link and anchor resolves, and headings, code blocks and tables are kept — medium · smoke · pnpm site:build with its link check, and a diff of headings, fences and table rows against the phase's start · in-phase · ac-links-resolve

### Implementation order

1. Read the pilot texts and the skill.
2. Rewrite docs/assignment-bounds.md, then docs/acceptance-phases.md, then docs/release.md.
3. Rewrite CONTRIBUTING.md, section by section.
4. Run the docs tests and the site build.

### Excluded scope

- docs/acceptance-provider.md and docs/release-notes.md (reference, phase-06).
- Any file under src/.

### Verification

For every file, the handoff's claim lists of the old and new version hold the same claims. Headings, fenced blocks and table rows match the phase's start.

### Expected handoff content

For each rewritten file, its claim list before and after, with any claim that moved and none added or dropped. Any test whose expected text changed. Any deviation from the planned file lists, with the reason.

### Commit subject

`docs(howto): rewrite assignment bounds, acceptance phases, release and CONTRIBUTING with write-docs`

### Commit body

Rewrite docs/assignment-bounds.md, docs/acceptance-phases.md, docs/release.md and CONTRIBUTING.md, its Security checks section included, under the how-to type of write-docs, with the explanation type for CONTRIBUTING's orientation sections. Every claim stays and none is added, and headings, links, code blocks and tables are kept.

---

## phase-05 — Rewrite the command manuals {#phase-05-manuals}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** Rewriting prose under write-docs while keeping every claim takes judgment on each sentence; the brief assigns claude-opus-5-5 at medium to the prose phases.

Rewrite the six pages that document one command family each with write-docs: docs/findings.md, docs/arbitration.md, docs/revising-drafts.md, docs/plan-estimate.md, docs/plan-overview.md and docs/phase-handoff.md. Each still says exactly what it said before, one idea per clause. That is about 13,500 words.

### Detailed instructions

- Load .claude/skills/write-docs/SKILL.md, types/manual.md and types/reference.md before editing. The inventory types findings, arbitration, revising-drafts, plan-estimate and plan-overview as manual, and phase-handoff as reference (the manual of the `phax handoff` commands). Read the pilot texts on main first: README.md up to `## Install`, the 0.48.0 entry of docs/upgrading.md, docs/phax-home.md (the reference pilot) and docs/structured-answers.md.
- Rewrite the six pages in full. A manual may open with when to use the command and an example, as its type asks. Keep each page's order of sections.
- Keep every claim and add none. Each of these pages names checks, outputs, --json fields and exit codes: each one is a claim. Before editing a file, list the claims of its origin/main version. After rewriting, list them again and compare them one by one.
- Keep every heading's text (other pages link to their anchors, such as plan-estimate.md#interactive-phases), every link target, every code block and sample output byte for byte, and every table's rows, columns and facts.
- Where a test pins a sentence of these pages, keep the pinned words or update only the expected text in the same commit.
- Change no file under src/.

### Planned files to create

- (none)

### Planned files to edit

- `docs/findings.md`
- `docs/arbitration.md`
- `docs/revising-drafts.md`
- `docs/plan-estimate.md`
- `docs/plan-overview.md`
- `docs/phase-handoff.md`

### Optional files that may be edited

- `tests/unit/acceptanceDocs.test.ts`

### Test strategy

- each rewritten manual states the claims of its origin/main version and no other — small · example · the claim list of each file at origin/main, compared claim by claim in the handoff · in-phase · ac-claims-kept
- each page of the phase is rewritten under its inventory type — small · example · the Type column of docs/briefs/docs-rewrite-splits.md and the write-docs type files · in-phase · ac-pages-rewritten
- the site builds, every link and anchor resolves, and headings, code blocks and tables are kept — medium · smoke · pnpm site:build with its link check, and a diff of headings, fences and table rows against origin/main · in-phase · ac-links-resolve

### Implementation order

1. Read the pilot texts and the skill.
2. Rewrite the shorter manuals first (revising-drafts, plan-overview, plan-estimate, phase-handoff), then arbitration and findings.
3. Run the docs tests and the site build.

### Excluded scope

- The reference pages of phases 06 and 07.
- Any change to what a command does or prints: a page that disagrees with the code is reported in the handoff, not fixed.
- Any file under src/.

### Verification

For every file, the handoff's claim lists of the old and new version hold the same claims. Headings, fenced blocks and table rows match origin/main.

### Expected handoff content

For each rewritten file, its claim list before and after, with any claim that moved and none added or dropped. Any place where a page disagreed with the code, left as it was. Any test whose expected text changed. Any deviation from the planned file lists, with the reason.

### Commit subject

`docs(manuals): rewrite the command manuals with write-docs`

### Commit body

Rewrite docs/findings.md, docs/arbitration.md, docs/revising-drafts.md, docs/plan-estimate.md, docs/plan-overview.md and docs/phase-handoff.md under the manual and reference types of write-docs. Every claim stays and none is added, and headings, links, sample outputs and tables are kept.

---

## phase-06 — Rewrite the reference pages of docs/ {#phase-06-reference-docs}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** Rewriting prose under write-docs while keeping every claim takes judgment on each sentence; the brief assigns claude-opus-5-5 at medium to the prose phases.

Rewrite six reference pages with write-docs: docs/json-output.md, docs/architecture-provider.md, docs/acceptance-provider.md, docs/gate-profiles.md, docs/model-catalog.md and docs/release-notes.md. Each still says exactly what it said before, one idea per clause. That is about 11,000 words.

### Detailed instructions

- Load .claude/skills/write-docs/SKILL.md and types/reference.md before editing. Read the pilot texts on main first, docs/phax-home.md above all, which is the reference pilot. Also read README.md up to `## Install`, the 0.48.0 entry of docs/upgrading.md and docs/structured-answers.md.
- Rewrite the six pages in full, including what phase-01 and phase-02 moved in: the run-list JSON in docs/json-output.md, the new pages docs/acceptance-provider.md and docs/release-notes.md, and the cut-down docs/model-catalog.md.
- docs/model-catalog.md: keep the `## 2.`, `## 3.` and `## 4.` heading texts and the `### codex-cli` and `### mistral-vibe` headings. tests/unit/routing/catalogRefresh.test.ts reads the codex-cli table between them, including the 'real call' column's exact openings `not confirmed by a real call` and `confirmed by a real call on 2026-12-01:`. Keep those tables as they are.
- docs/gate-profiles.md: the inventory flags `## Before-gate steps and protected writers` as serving a second reader, but its move was not approved. Keep it on the page.
- Keep every claim and add none. Every field, key, exit code and default on these pages is a claim. Before editing a file, list the claims of its version at the start of the phase. After rewriting, list them again and compare.
- Keep every heading's text, every link target, every code block and JSON sample byte for byte, and every table's rows, columns and facts.
- Where a test pins a sentence, keep the pinned words or update only the expected text in the same commit.
- Change no file under src/.

### Planned files to create

- (none)

### Planned files to edit

- `docs/json-output.md`
- `docs/architecture-provider.md`
- `docs/acceptance-provider.md`
- `docs/gate-profiles.md`
- `docs/model-catalog.md`
- `docs/release-notes.md`

### Optional files that may be edited

- `tests/unit/routing/catalogRefresh.test.ts`

### Test strategy

- each rewritten page states the claims of its version before the phase and no other — small · example · the claim list of each file at the phase's start, compared claim by claim in the handoff · in-phase · ac-claims-kept
- each page of the phase is rewritten under the reference type — small · example · the Type column of docs/briefs/docs-rewrite-splits.md and types/reference.md · in-phase · ac-pages-rewritten
- the site builds, every link and anchor resolves, and headings, code blocks and tables are kept — medium · smoke · pnpm site:build with its link check, and a diff of headings, fences and table rows against the phase's start · in-phase · ac-links-resolve
- the catalog tests still read the tables they check — small · example · tests/unit/routing/catalogRefresh.test.ts, unchanged · in-phase · ac-behaviour-same

### Implementation order

1. Read the pilot texts and the skill.
2. Rewrite the two short new pages, then architecture-provider, model-catalog, json-output and gate-profiles.
3. Run the docs tests and the site build.

### Excluded scope

- docs/security.md and the README's reference routes (phase-07).
- docs/model-catalog-record.md (phase-08).
- Moving the before-gate section of docs/gate-profiles.md.
- Any file under src/.

### Verification

For every file, the handoff's claim lists of the old and new version hold the same claims. Headings, fenced blocks and table rows match the phase's start, and the catalog tests pass unchanged.

### Expected handoff content

For each rewritten file, its claim list before and after, with any claim that moved and none added or dropped. Any test whose expected text changed. Any deviation from the planned file lists, with the reason.

### Commit subject

`docs(reference): rewrite json-output, providers, gate profiles, model catalog and release notes with write-docs`

### Commit body

Rewrite docs/json-output.md, docs/architecture-provider.md, docs/acceptance-provider.md, docs/gate-profiles.md, docs/model-catalog.md and docs/release-notes.md under the reference type of write-docs. Every claim stays and none is added, and headings, links, samples and tables are kept, including the catalog tables the routing tests read.

---

## phase-07 — Rewrite security.md and the README's reference routes {#phase-07-reference-security-readme}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** Rewriting prose under write-docs while keeping every claim takes judgment on each sentence; the brief assigns claude-opus-5-5 at medium to the prose phases.

Rewrite docs/security.md and the README's reference routes with write-docs. The routes are Records with its new `### The record of a stop`, Extend phax, Persisted formats, Read phax files from code, Exit codes and Environment. Each still says exactly what it said before, one idea per clause. That is about 13,000 words.

### Detailed instructions

- Load .claude/skills/write-docs/SKILL.md and types/reference.md before editing. Read the pilot texts on main first, docs/phax-home.md above all, plus README.md up to `## Install`, the 0.48.0 entry of docs/upgrading.md and docs/structured-answers.md.
- Rewrite docs/security.md in full, as it stands after phase-01 and phase-02. tests/unit/securityDocs.test.ts reads the MCP capability table and matches these phrases: 'Unsafe sessions read `unsupported` wherever their flags carry no MCP', 'leaves out every other key of `$CODEX_HOME/config.toml`', '`provider-default` is the mode that keeps them' and 'Sealed Codex completions do not get it yet. Plan extraction'. It also checks the unsafe banner. Keep those phrases and the table, or update only the test's expected text in the same commit if a pinned sentence must change.
- Rewrite these README sections: `## Records`, including `### The record of a stop` from phase-02, `## Extend phax`, `## Persisted formats`, `## Read phax files from code`, `## Exit codes` and `## Environment`. Do not touch any other README section, nor the generated block under `## CLI command reference`. tests/unit/approvalRecordDocs.test.ts expects the README to contain '**Approval records are per-artifact files.**': keep it or update the expected text.
- Keep every claim and add none. Exit codes, schema URLs, file paths, config keys and protocol fields are all claims. Before editing, list the claims of each file or section as it stands at the start of the phase. After rewriting, list them again and compare.
- Keep every heading's text (the README routes are split by their `##` headings, and many pages link to `../README.md#...` and `security.md#...` anchors), every link target, every code block and JSON sample byte for byte, and every table's rows, columns and facts.
- Change no file under src/.

### Planned files to create

- (none)

### Planned files to edit

- `docs/security.md`
- `README.md`

### Optional files that may be edited

- `tests/unit/securityDocs.test.ts`
- `tests/unit/approvalRecordDocs.test.ts`
- `tests/unit/completesSpecDocs.test.ts`

### Test strategy

- docs/security.md and each README reference route state the claims they held at the phase's start and no other — small · example · the claim list of each file or section at the phase's start, compared claim by claim in the handoff · in-phase · ac-claims-kept
- each page and route of the phase is rewritten under the reference type — small · example · the Type column of docs/briefs/docs-rewrite-splits.md and types/reference.md · in-phase · ac-pages-rewritten
- the site builds, every link and anchor resolves, and headings, code blocks and tables are kept — medium · smoke · pnpm site:build with its link check, and a diff of headings, fences and table rows against the phase's start · in-phase · ac-links-resolve
- the security docs test still finds the table, sentences and banner it checks — small · example · tests/unit/securityDocs.test.ts, with at most its expected text updated · in-phase · ac-behaviour-same

### Implementation order

1. Read the pilot texts and the skill.
2. Rewrite docs/security.md section by section.
3. Rewrite the README's reference routes in document order.
4. Run the docs tests and the site build.

### Excluded scope

- The README's how-to routes (phase-03), its explanation routes (phase-08), its pilot opening and its generated block.
- docs/protected-paths.md (phase-08).
- Any file under src/.

### Verification

For every file and route, the handoff's claim lists of the old and new version hold the same claims. Headings, fenced blocks and table rows match the phase's start, and the security docs test passes.

### Expected handoff content

For docs/security.md and each README route, its claim list before and after, with any claim that moved and none added or dropped. Any test whose expected text changed, with the old and new sentence. Any deviation from the planned file lists, with the reason.

### Commit subject

`docs(reference): rewrite security.md and the README's reference routes with write-docs`

### Commit body

Rewrite docs/security.md and the README's Records, Extend phax, Persisted formats, Read phax files from code, Exit codes and Environment under the reference type of write-docs. Every claim stays and none is added, and headings, links, samples and tables are kept, including the passages the security docs test reads.

---

## phase-08 — Rewrite the explanation pages and the 1.0 blog post {#phase-08-explanations}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** Rewriting prose under write-docs while keeping every claim takes judgment on each sentence; the brief assigns claude-opus-5-5 at medium to the prose phases.

Rewrite the explanations that are not comparisons with write-docs. These are the README's Concepts and Providers and security, docs/protected-paths.md, docs/model-catalog-record.md and the 1.0 blog post. Each still says exactly what it said before, one idea per clause. That is about 12,900 words.

### Detailed instructions

- Load .claude/skills/write-docs/SKILL.md and types/explanation.md before editing. Read the pilot texts on main first, docs/structured-answers.md above all, which is the explanation pilot. Also read README.md up to `## Install`, the 0.48.0 entry of docs/upgrading.md and docs/phax-home.md.
- Rewrite the README's `## Concepts` and `## Providers and security`. Touch no other README section.
- Rewrite docs/protected-paths.md in full. The inventory types it as an explanation with reference: write the reference parts by types/reference.md, and keep the page whole.
- Rewrite docs/model-catalog-record.md in full. Keep its `## 1.` to `## 6.` heading texts, the spokes-and-anchors table with its Basis column, the cost table and the jobs table with its Justification column as they are. tests/unit/modelCatalogDefaults.test.ts and tests/unit/routing/catalogRefresh.test.ts read them, including the phrases 'AA Intelligence Index v5.0.2, read 2026-12-01', 'FrontierCode-AA 2.0' and the recorded basis of each deprecated spoke. The refresh checklist inside it is a how-to: write it by types/how-to.md.
- Rewrite docs/blog/announcing-phax-1.0.md. It is a blog post that tells a story. Keep its order and its story, and rewrite sentence by sentence. Never change a sentence equal to PERSON_PITCH or AGENT_PITCH (site/build/positioning.ts).
- Keep every claim and add none. Before editing, list the claims of each file or section as it stands at the start of the phase. After rewriting, list them again and compare.
- Keep every heading's text, every link target, every code block byte for byte and every table's rows, columns and facts.
- Change no file under src/.

### Planned files to create

- (none)

### Planned files to edit

- `README.md`
- `docs/protected-paths.md`
- `docs/model-catalog-record.md`
- `docs/blog/announcing-phax-1.0.md`

### Optional files that may be edited

- `tests/unit/modelCatalogDefaults.test.ts`
- `tests/unit/routing/catalogRefresh.test.ts`

### Test strategy

- each rewritten file and README route states the claims it held at the phase's start and no other — small · example · the claim list of each file or section at the phase's start, compared claim by claim in the handoff · in-phase · ac-claims-kept
- each page and route of the phase is rewritten under its inventory type — small · example · the Type column of docs/briefs/docs-rewrite-splits.md and the write-docs type files · in-phase · ac-pages-rewritten
- the site builds, every link and anchor resolves, and headings, code blocks and tables are kept — medium · smoke · pnpm site:build with its link check, and a diff of headings, fences and table rows against the phase's start · in-phase · ac-links-resolve
- the catalog tests still read the record's tables and phrases they check — small · example · tests/unit/modelCatalogDefaults.test.ts and tests/unit/routing/catalogRefresh.test.ts, unchanged · in-phase · ac-behaviour-same

### Implementation order

1. Read the pilot texts and the skill.
2. Rewrite the two README routes, then docs/protected-paths.md, then docs/model-catalog-record.md.
3. Rewrite the blog post.
4. Run the docs tests and the site build.

### Excluded scope

- The comparisons (phases 09 and 10).
- PERSON_PITCH and AGENT_PITCH wherever they are held.
- Any file under src/.

### Verification

For every file and route, the handoff's claim lists of the old and new version hold the same claims. The record's tables match the phase's start, and the catalog tests pass unchanged.

### Expected handoff content

For each rewritten file and README route, its claim list before and after, with any claim that moved and none added or dropped. Any test whose expected text changed. Any deviation from the planned file lists, with the reason.

### Commit subject

`docs(explanation): rewrite concepts, protected paths, the catalog record and the 1.0 post with write-docs`

### Commit body

Rewrite the README's Concepts and Providers and security, docs/protected-paths.md, docs/model-catalog-record.md and docs/blog/announcing-phax-1.0.md under the explanation type of write-docs. The record's checklist follows the how-to type and the reference parts of protected paths follow the reference type. Every claim stays and none is added, and the record's tables, which the catalog tests read, are kept as they are.

---

## phase-09 — Rewrite the first six comparisons {#phase-09-comparisons-first}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** Rewriting prose under write-docs while keeping every claim takes judgment on each sentence; the brief assigns claude-opus-5-5 at medium to the prose phases.

Rewrite six comparison pages with write-docs: OpenSpec, Spec Kit, Claude Code, Codex, Kiro and BMad Loop against phax. Each still says exactly what it said before, one idea per clause. That is about 14,900 words.

### Detailed instructions

- Load .claude/skills/write-docs/SKILL.md and types/explanation.md before editing. Read the pilot texts on main first, docs/structured-answers.md above all, plus README.md up to `## Install`, the 0.48.0 entry of docs/upgrading.md and docs/phax-home.md.
- Rewrite docs/comparisons/openspec-vs-phax.md, spec-kit-vs-phax.md, claude-code-vs-phax.md, codex-vs-phax.md, kiro-vs-phax.md and bmad-loop-vs-phax.md in full.
- tests/unit/site/positioningRepository.test.ts reads three passages of these pages as places that name phax. The first is the paragraph opening the `The one-line difference` section. The second is the paragraph starting 'So <name> is closer' (So OpenSpec, So Spec Kit, So Claude Code, So Codex, So Kiro, So BMad Loop). The third is the paragraph starting 'They are composable' where the page has one. Each of these must name 'verified delegation' and give phax no rejected name. Leave these paragraphs word for word, as positioning and not wording, and keep the heading `The one-line difference` exactly. Never change a sentence equal to PERSON_PITCH or AGENT_PITCH.
- A comparison states facts about another tool, each with its source. These facts are claims: keep each one and its link exactly. Do not refresh a fact about another tool, even if it looks outdated. Report it in the handoff instead.
- Keep every claim and add none. Before editing, list the claims of each page at origin/main. After rewriting, list them again and compare.
- Keep every heading's text, every link target, every code block byte for byte and every table's rows, columns and facts.
- Change no file under src/, and do not edit tests/unit/site/positioningRepository.test.ts.

### Planned files to create

- (none)

### Planned files to edit

- `docs/comparisons/openspec-vs-phax.md`
- `docs/comparisons/spec-kit-vs-phax.md`
- `docs/comparisons/claude-code-vs-phax.md`
- `docs/comparisons/codex-vs-phax.md`
- `docs/comparisons/kiro-vs-phax.md`
- `docs/comparisons/bmad-loop-vs-phax.md`

### Optional files that may be edited

- (none)

### Test strategy

- each rewritten comparison states the claims of its origin/main version and no other — small · example · the claim list of each page at origin/main, compared claim by claim in the handoff · in-phase · ac-claims-kept
- each comparison is rewritten under the explanation type — small · example · the Type column of docs/briefs/docs-rewrite-splits.md and types/explanation.md · in-phase · ac-pages-rewritten
- the positioning passages stay word for word and still name verified delegation — small · example · tests/unit/site/positioningRepository.test.ts, unchanged · in-phase
- the site builds, every link and anchor resolves, and headings, code blocks and tables are kept — medium · smoke · pnpm site:build with its link check, and a diff of headings, fences and table rows against origin/main · in-phase · ac-links-resolve

### Implementation order

1. Read the pilot texts, the skill and the positioning test.
2. Rewrite the six pages one at a time, each with its claim comparison.
3. Run the tests and the site build.

### Excluded scope

- The seven other comparisons (phase-10).
- The positioning passages the positioning test reads, and the pitches.
- Refreshing any fact about another tool.

### Verification

For every page, the handoff's claim lists of the old and new version hold the same claims. The positioning test passes unchanged.

### Expected handoff content

For each page, its claim list before and after, with any claim that moved and none added or dropped. The positioning passages left word for word, by page. Any fact about another tool that looked outdated, left as it was. Any deviation from the planned file lists, with the reason.

### Commit subject

`docs(comparisons): rewrite six comparisons with write-docs`

### Commit body

Rewrite the OpenSpec, Spec Kit, Claude Code, Codex, Kiro and BMad Loop comparisons under the explanation type of write-docs. Every claim stays and none is added, every fact about another tool keeps its source, and the positioning passages the positioning test reads stay word for word.

---

## phase-10 — Rewrite the remaining comparisons {#phase-10-comparisons-rest}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** Rewriting prose under write-docs while keeping every claim takes judgment on each sentence; the brief assigns claude-opus-5-5 at medium to the prose phases.

Rewrite the last seven comparison pages with write-docs: Archon, zeroshot, Fabro, Bernstein, Goose and Entire against phax, and phax and agentic practice. Each still says exactly what it said before, one idea per clause. That is about 15,600 words.

### Detailed instructions

- Load .claude/skills/write-docs/SKILL.md and types/explanation.md before editing. Read the pilot texts on main first, docs/structured-answers.md above all, plus README.md up to `## Install`, the 0.48.0 entry of docs/upgrading.md and docs/phax-home.md.
- Rewrite docs/comparisons/archon-vs-phax.md, zeroshot-vs-phax.md, fabro-vs-phax.md, bernstein-vs-phax.md, goose-vs-phax.md, entire-vs-phax.md and agentic-practices.md in full. agentic-practices.md links to `../protected-paths.md` since phase-01: keep that link.
- tests/unit/site/positioningRepository.test.ts reads three passages of these pages as places that name phax. The first is the paragraph opening the `The one-line difference` section. The second is the paragraph starting 'So <name> is closer' (So Archon, So zeroshot, So Fabro, So Bernstein, So Goose, So Entire). The third is the paragraph starting 'They are composable' where the page has one. Each must name 'verified delegation' and give phax no rejected name. Leave these paragraphs word for word, as positioning and not wording, and keep the heading `The one-line difference` exactly. Never change a sentence equal to PERSON_PITCH or AGENT_PITCH.
- A comparison states facts about another tool, each with its source. These facts are claims: keep each one and its link exactly. Do not refresh a fact about another tool. Report one that looks outdated in the handoff instead. The closing 'Next steps' of the OpenSpec page is not in this phase.
- Keep every claim and add none. Before editing, list the claims of each page at the start of the phase. After rewriting, list them again and compare.
- Keep every heading's text, every link target, every code block byte for byte and every table's rows, columns and facts.
- Change no file under src/, and do not edit tests/unit/site/positioningRepository.test.ts.

### Planned files to create

- (none)

### Planned files to edit

- `docs/comparisons/archon-vs-phax.md`
- `docs/comparisons/zeroshot-vs-phax.md`
- `docs/comparisons/fabro-vs-phax.md`
- `docs/comparisons/bernstein-vs-phax.md`
- `docs/comparisons/goose-vs-phax.md`
- `docs/comparisons/entire-vs-phax.md`
- `docs/comparisons/agentic-practices.md`

### Optional files that may be edited

- (none)

### Test strategy

- each rewritten comparison states the claims it held at the phase's start and no other — small · example · the claim list of each page at the phase's start, compared claim by claim in the handoff · in-phase · ac-claims-kept
- each comparison is rewritten under the explanation type — small · example · the Type column of docs/briefs/docs-rewrite-splits.md and types/explanation.md · in-phase · ac-pages-rewritten
- the positioning passages stay word for word and still name verified delegation — small · example · tests/unit/site/positioningRepository.test.ts, unchanged · in-phase
- the site builds, every link and anchor resolves, and headings, code blocks and tables are kept — medium · smoke · pnpm site:build with its link check, and a diff of headings, fences and table rows against the phase's start · in-phase · ac-links-resolve

### Implementation order

1. Read the pilot texts, the skill and the positioning test.
2. Rewrite the seven pages one at a time, each with its claim comparison.
3. Run the tests and the site build.

### Excluded scope

- The six comparisons of phase-09.
- The positioning passages the positioning test reads, and the pitches.
- Refreshing any fact about another tool.

### Verification

For every page, the handoff's claim lists of the old and new version hold the same claims. The positioning test passes unchanged.

### Expected handoff content

For each page, its claim list before and after, with any claim that moved and none added or dropped. The positioning passages left word for word, by page. Any fact about another tool that looked outdated, left as it was. Any deviation from the planned file lists, with the reason.

### Commit subject

`docs(comparisons): rewrite the remaining comparisons with write-docs`

### Commit body

Rewrite the Archon, zeroshot, Fabro, Bernstein, Goose and Entire comparisons and the agentic practice page under the explanation type of write-docs. Every claim stays and none is added, every fact about another tool keeps its source, and the positioning passages the positioning test reads stay word for word.

---

## phase-11 — Freeze the help-form acceptance test {#phase-11-help-form-acceptance}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** high
**Assignment reason:** The frozen rules decide whether phase-12 can pass at all, and a rule that misjudges a correct line pauses the run, so the test design needs more effort than the default.
**Acceptance phase:** passed by phase-12
**Acceptance test files:** `tests/integration/helpForm.test.ts`

Write the acceptance test that judges every command's help against the help type of write-docs. Summary and option lines must open with an imperative verb, never with 'This option' or the option's own name, and an option with a default must name it. Each per-command test that fails today is marked as expected to fail, so the gate stays green until phase-12 rewrites the help.

### Detailed instructions

- Load .claude/skills/write-docs/types/help.md and read the help of `phax run`, the pilot, in src/cli/definitions/run.ts and as `phax run --help` prints it.
- Create tests/integration/helpForm.test.ts. Enumerate the commands as tests/integration/helpBudget.test.ts does, with `catalogue(phaxProgram).commands` from src/cli/commandLibrary/contract/index.js, and print each one's help in process with `phaxCall([...words, '--help'])` from tests/helpers/runnerCall.js. Write one `it` per command, named `phax <words>: help follows the help type`.
- In the printed help, find the command's summary line and every option line. Read the command library's help layout (src/cli/commandLibrary/) and tests/fixtures/help/phax-root-help.txt to locate them. Where the catalogue exposes a command's summary and each option's description directly, prefer those values and use the printed help only for what the catalogue lacks. The root program's summary is AGENT_PITCH, held word for word by the positioning test, so exempt it, and say so in a comment.
- For the summary and each option description, assert these rules, each failure naming the command, the line and the rule. Rule 1: the first character is an uppercase letter. Rule 2: the first word is not one of This, The, A, An, It, Its, Whether, If, When, Only, Is, Was, Has, Does. Rule 3: the text does not open with 'This option'. Rule 4: the first word is not the option's own name, compared case-insensitively with its dashes dropped and with hyphens read as spaces, nor the flag itself. Rule 5: the first word does not match /^[A-Za-z]+[^su]s$/, a third-person form such as 'Extracts', while 'Pass', 'Process' and 'Focus' pass. Rule 6: the first word does not end in 'ing', except 'Bring'. Keep these lists in the test file as constants, so that they are frozen with the test.
- Defaults: for every option that declares a default, as the usage spec writes `default="..."` from its schema (see the conformance cases in src/cli/commandLibrary/contract/conformance/cases.ts), assert that the option's printed help line contains the default value. Read the default from the catalogue or from the definition's schema, never from phax.usage.kdl, which phase-12 regenerates.
- Run the test against the current code. Mark every per-command `it` that fails with vitest's expected-failure marker (`it.fails`), and leave unmarked every one that already passes, `phax run`'s included. Each marked test must fail on one of the assertions above, never on a missing import or a thrown error. Check this by reading each failure message before you mark it.
- The test must be deterministic and touch no network or provider. `pnpm test` must pass with the markers in place.
- Change no file under src/.

### Planned files to create

- `tests/integration/helpForm.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Boundary contracts

The test (consumer) reads each command's summary, option descriptions and declared defaults from the command catalogue and the printed help (producer: src/cli/commandLibrary/contract and src/cli/definitions/). It depends on the catalogue's shape and the help layout, not on any one wording.

### Test strategy

- every command's summary and option lines open with an imperative verb, never with 'This option' or the option's own name, and every option with a default names it — medium · table · the six opening rules and the declared defaults, frozen in the test · acceptance · ac-help-form

### Implementation order

1. Read the help type, the pilot help and the help layout.
2. Write the rule constants and the per-command test.
3. Run it, read each failure, and mark the failing tests.

### Excluded scope

- Any change to a help string (phase-12).
- Raising the 300-word help budget.
- Checking the description's sentence count, which review checks.

### Verification

`pnpm test` passes with the markers in place. Each marked test's failure message names a line and a rule, and no unmarked test fails.

### Expected handoff content

The list of commands whose test is marked as expected to fail, each with the lines and rules it fails on today, so that phase-12 knows the work. The commands that already pass. Where the summary, option descriptions and defaults are read from (catalogue fields or printed help). Any deviation from the planned file lists, with the reason.

### Commit subject

`test(cli): freeze the help-form acceptance test for every command`

### Commit body

Add tests/integration/helpForm.test.ts, which checks every command's help against the help type of write-docs. Summary and option lines open with an imperative verb, never with 'This option' or the option's own name, and an option with a default names it. Commands that fail today are marked as expected failures until their help is rewritten.

---

## phase-12 — Rewrite every command's help and regenerate the CLI reference {#phase-12-help-strings}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** Rewriting the help of every command under write-docs while keeping every claim takes judgment on each line; the brief assigns claude-opus-5-5 at medium to the prose phases.

Rewrite the help of every command family with the help type of write-docs: a summary line that starts with a verb, a description of two or three sentences, and one option line per option that starts with an imperative verb and gives its default. docs/cli/reference.md, phax.usage.kdl and the README's generated block are regenerated from the new strings, and the frozen help-form test passes.

### Detailed instructions

- Load .claude/skills/write-docs/SKILL.md and types/help.md. Read the pilot help of `phax run` in src/cli/definitions/run.ts and as `phax run --help` prints it: it is the reference for tone. Do not rewrite it again. Read the handoff of phase-11 for the failing commands and rules.
- Rewrite the summary, description, option, argument, exit-code and example lines of every command family in the definition files listed in this phase. Keep every claim: each default, each choice, each constraint between options, each exit code and each example stays, and none is added.
- Keep each command's --help within the 300-word budget that tests/integration/helpBudget.test.ts holds. The budget is not raised. When a rewrite runs over, shorten by cutting packed asides into the manual page the help already points to, only when that page already states the claim. Otherwise keep the claim in the help.
- The root program's summary in src/cli/definitions/program.ts is AGENT_PITCH. Leave it word for word, because the positioning test holds it in tests/fixtures/help/phax-root-help.txt and phax.usage.kdl.
- Help topics: tests/integration/helpTopics.test.ts and tests/unit/helpTopicsPreserved.test.ts check the help topics. Keep each topic, and update only expected text where a test pins a sentence.
- Remove the expected-failure markers from tests/integration/helpForm.test.ts, and make no other change to that file. Every per-command test must pass.
- Regenerate the generated texts with `pnpm gen:usage-spec` (writes phax.usage.kdl) and `pnpm docs:cli` (writes docs/cli/reference.md and the README's generated block). Never edit docs/cli/reference.md, phax.usage.kdl or the README's generated block by hand. Update tests/fixtures/help/phax-root-help.txt to the new root help, whose command summaries change.
- Change no option name, choice, default, positional or exit code. Only the words of descriptions change. Where a page under docs/ or the README quotes a help line word for word, outside the generated block, update the quote in the same commit and list it in the handoff.
- Where any other test or the behaviour corpus pins a help sentence, update only its expected text in the same commit. Never change what kind of assertion a test makes.

### Planned files to create

- (none)

### Planned files to edit

- `tests/integration/helpForm.test.ts`
- `src/cli/definitions/program.ts`
- `src/cli/definitions/shared.ts`
- `src/cli/definitions/adjustPlan.ts`
- `src/cli/definitions/agent.ts`
- `src/cli/definitions/architecture.ts`
- `src/cli/definitions/archive.ts`
- `src/cli/definitions/artifact.ts`
- `src/cli/definitions/artifactDecide.ts`
- `src/cli/definitions/artifactMigrations.ts`
- `src/cli/definitions/artifactNew.ts`
- `src/cli/definitions/artifactRevise.ts`
- `src/cli/definitions/artifactSchema.ts`
- `src/cli/definitions/artifactStatus.ts`
- `src/cli/definitions/artifactTransitions.ts`
- `src/cli/definitions/brief.ts`
- `src/cli/definitions/completions.ts`
- `src/cli/definitions/cost.ts`
- `src/cli/definitions/finding.ts`
- `src/cli/definitions/handoff.ts`
- `src/cli/definitions/init.ts`
- `src/cli/definitions/ls.ts`
- `src/cli/definitions/path.ts`
- `src/cli/definitions/plansEstimate.ts`
- `src/cli/definitions/plansLint.ts`
- `src/cli/definitions/plansOverlap.ts`
- `src/cli/definitions/plansOverview.ts`
- `src/cli/definitions/plansStatus.ts`
- `src/cli/definitions/prune.ts`
- `src/cli/definitions/publishPr.ts`
- `src/cli/definitions/records.ts`
- `src/cli/definitions/recordsExplain.ts`
- `src/cli/definitions/report.ts`
- `src/cli/definitions/resetPhase.ts`
- `src/cli/definitions/resume.ts`
- `src/cli/definitions/review.ts`
- `src/cli/definitions/schema.ts`
- `src/cli/definitions/security.ts`
- `src/cli/definitions/sessionInfo.ts`
- `src/cli/definitions/sessions.ts`
- `src/cli/definitions/skills.ts`
- `src/cli/definitions/unlock.ts`
- `src/cli/definitions/validate.ts`
- `docs/cli/reference.md`
- `phax.usage.kdl`
- `README.md`
- `tests/fixtures/help/phax-root-help.txt`

### Optional files that may be edited

- `src/cli/definitions/run.ts`
- `src/cli/definitions/runOutcome.ts`
- `docs/cli/inventory.md`
- `tests/integration/helpTopics.test.ts`
- `tests/unit/helpTopicsPreserved.test.ts`
- `tests/unit/commandLibrary/commander/helpTopics.test.ts`
- `tests/integration/rootHelp.test.ts`
- `tests/integration/usageOutput.test.ts`
- `tests/integration/usageSpecExamples.test.ts`
- `tests/unit/recordsUsage.test.ts`
- `tests/unit/acceptanceWords.test.ts`
- `tests/unit/approvalRecordDocs.test.ts`
- `tests/unit/completesSpecDocs.test.ts`
- `tests/behaviourCorpus/baseline/snapshot-digests.json`

### Boundary contracts

The help strings in src/cli/definitions/ (producer) feed three consumers: the printed --help, `pnpm gen:usage-spec` (phax.usage.kdl) and `pnpm docs:cli` (docs/cli/reference.md and the README's generated block). The drift tests require the committed generated files to equal what the scripts write from the same strings.

### Test strategy

- the committed reference, usage spec and README block equal what the generators write from the new strings — medium · example · tests/integration/docsCliDrift.test.ts and tests/integration/usageSpecDrift.test.ts · in-phase · ac-generated-in-step
- every command's help stays within 300 words, and --help and phax help print the same text — medium · table · tests/integration/helpBudget.test.ts, unchanged · in-phase · ac-help-form
- each command's help states the claims of its 0.48.0 version and no other — small · example · the claim list of each command's --help at origin/main, compared in the handoff · in-phase · ac-claims-kept
- option names, choices, defaults and exit codes are unchanged, and tests change only expected text — medium · example · pnpm test and a diff of phax.usage.kdl limited to help= strings · in-phase · ac-behaviour-same

### Implementation order

1. Read the pilot help, the help type and phase-11's handoff.
2. Rewrite the help family by family, checking each against the help-form test and the budget as you go.
3. Remove the markers from the help-form test.
4. Regenerate phax.usage.kdl, docs/cli/reference.md and the README block, and update the root help fixture.
5. Update any pinned expected text and any page that quotes a help line, then run the tests.

### Excluded scope

- Refusal and error texts (phases 13 to 16).
- The root summary (AGENT_PITCH) and the pilot help of `phax run`, unless the help-form test fails on it.
- Any change to an option, choice, default or exit code.
- Raising the help budget.

### Verification

The help-form test passes with no marker left. The diff of phax.usage.kdl changes only help strings, never a flag, choice or default. The handoff's claim lists of each command's help before and after hold the same claims.

### Expected handoff content

For each command family, the claim list of its help before and after, with none added or dropped. Each command's word count against the budget. Each page or test whose quoted or expected text changed, with the old and new line. Any deviation from the planned file lists, with the reason.

### Commit subject

`docs(cli): rewrite every command's help with write-docs`

### Commit body

Rewrite the summary, description, option and example lines of every command family under the help type of write-docs. Each summary and option line opens with an imperative verb and each option with a default names it. Every claim stays, every flag, choice, default and exit code is unchanged, and each help stays within its 300-word budget. The help-form acceptance test now passes, and the CLI reference, usage spec and README block are regenerated from the new strings.

---

## phase-13 — Rewrite the configuration and setup refusals {#phase-13-config-refusals}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** Rewriting refusals under write-docs while keeping every claim takes judgment on each message; the brief assigns claude-opus-5-5 at medium to the prose phases.

Rewrite every refusal phax prints for a configuration or setup problem with the error type of write-docs: the problem first in the operator's terms, then where and why, then a help line. The commands that wrap a configuration error in their own `Config error:` text use the shared renderer, so the older-configuration refusal reads problem first in every command.

### Detailed instructions

- Load .claude/skills/write-docs/SKILL.md and types/error.md. Read the pilot refusal first, the older-configuration refusal in src/domain/errors.ts (olderConfigLayersMessage) and its renderer in src/cli/commands/reportConfigError.ts. It is the reference, and its words do not change.
- Rewrite the generic configuration lines in src/cli/commands/reportConfigError.ts: `Config error: <message>`, the `at:` line and the remedy sentence. They follow the error type: a lowercase problem line under the renderer's label, the path as the operator wrote it, and a `help:` line that keeps the remedy it gives today (fix the field in the named layer, then run `phax validate`; the editor checks each layer against its `$schema`). Keep the older-configuration branch as it is.
- In each definition file that builds its own `Config error: ${...message}` (adjustPlan, archive, artifactDecide, artifactMigrations, artifactNew, artifactRevise, cost, ls, plansEstimate, plansLint, plansOverlap, plansOverview, plansStatus, report, review, unlock), render the configuration error through configErrorText from src/cli/commands/reportConfigError.ts. Then an OlderConfigLayersError reads problem first everywhere. Keep each command's error class, exit code and --json fields. Where a command wraps a different error class (EstimateConfigError, ReportConfigError, ArchiveConfigError, ReviewConfigError, UnlockConfigError, HandoverRefusedError, sessionCommandRefusal), keep the class and change only the text it carries.
- Rewrite `Config validation failed:` in src/cli/definitions/validate.ts the same way, keeping one line per problem and the path.
- Rewrite the refusal texts built in src/app/loadConfig.ts, src/app/loadRouting.ts, src/app/loadTelemetryConfig.ts, src/app/configSnapshot.ts, src/app/configureRecords.ts, src/app/initWizard.ts, src/app/setup.ts, src/app/skills/installSkill.ts and src/schemas/recordsConfig.ts.
- Each refusal keeps every claim: the condition, each path, key and flag, and each remedy. A help line gives the remedy phax already states for that condition, in that refusal, another refusal or the docs. Where none is stated, it names the fix that the where-and-why lines imply, and the handoff lists each such line. Never write 'invalid' or 'wrong'. Show names in backticks, as the operator wrote them.
- Change no condition, exit code or --json field. A refusal's --json output keeps its fields, and only the human-readable text changes.
- Where a test or the behaviour corpus pins a sentence, update only its expected text in the same commit. tests/unit/acceptanceWords.test.ts holds allowlist patterns that a change of capitals can break: update a pattern only to match the new text. Where a page under docs/ or the README quotes a refusal word for word, update the quote in the same commit.

### Planned files to create

- (none)

### Planned files to edit

- `src/cli/commands/reportConfigError.ts`
- `src/cli/definitions/validate.ts`
- `src/cli/definitions/adjustPlan.ts`
- `src/cli/definitions/archive.ts`
- `src/cli/definitions/artifactDecide.ts`
- `src/cli/definitions/artifactMigrations.ts`
- `src/cli/definitions/artifactNew.ts`
- `src/cli/definitions/artifactRevise.ts`
- `src/cli/definitions/cost.ts`
- `src/cli/definitions/ls.ts`
- `src/cli/definitions/plansEstimate.ts`
- `src/cli/definitions/plansLint.ts`
- `src/cli/definitions/plansOverlap.ts`
- `src/cli/definitions/plansOverview.ts`
- `src/cli/definitions/plansStatus.ts`
- `src/cli/definitions/report.ts`
- `src/cli/definitions/review.ts`
- `src/cli/definitions/unlock.ts`
- `src/app/loadConfig.ts`
- `src/app/loadRouting.ts`
- `src/app/loadTelemetryConfig.ts`
- `src/app/configSnapshot.ts`
- `src/app/configureRecords.ts`
- `src/app/initWizard.ts`
- `src/app/setup.ts`
- `src/app/skills/installSkill.ts`
- `src/schemas/recordsConfig.ts`

### Optional files that may be edited

- `tests/integration/cliErrors.test.ts`
- `tests/unit/acceptanceWords.test.ts`
- `tests/behaviourCorpus/baseline/snapshot-digests.json`
- `tests/unit/telemetry/errors.test.ts`
- `README.md`
- `docs/json-output.md`
- `docs/phax-home.md`

### Boundary contracts

Each command (consumer) renders a ConfigValidationError through configErrorText (producer: src/cli/commands/reportConfigError.ts). The contract is a string of lines, problem first, and the error's class, exit code and --json fields stay as they are.

### Test strategy

- a 0.47-shaped phax.json makes every configuration-loading command exit 2 with the problem first, each layer by path, then a help line naming phax schema upgrade — medium · table · the pilot's line order, checked per command in the existing integration tests extended to the commands that wrapped Config error · in-phase · ac-refusal-form
- each rewritten refusal states the claims of its 0.48.0 text and no other — small · example · the claim list of each refusal at origin/main, compared in the handoff · in-phase · ac-claims-kept
- exit codes, --json fields and conditions are unchanged, and tests change only expected text — medium · example · pnpm check:full and the diff of every test file limited to expected strings · in-phase · ac-behaviour-same

### Implementation order

1. Rewrite the generic renderer in reportConfigError.ts.
2. Route each command's Config error wrapper through configErrorText.
3. Rewrite validate.ts, then the src/app and src/schemas configuration refusals.
4. Update pinned expected text and quoted pages, then run the tests.

### Excluded scope

- The older-configuration refusal's own text (the pilot).
- Refusals of runs, sessions, artifacts, plans, records and reviews (phases 14 to 16).
- src/schemas/history/**, src/infra/fakes/** and the command library's parse errors.
- Any change of condition, exit code or --json field.

### Verification

A repository with a 0.47-shaped phax.json makes each configuration-loading command print the pilot refusal problem first, with exit 2. The diff of every test file changes only expected strings, and the handoff's claim lists match.

### Expected handoff content

For each rewritten refusal, its old and new text with the claims of each and none added or dropped. Each help line whose remedy was not stated before, with what it is derived from. Each test, corpus entry or page whose expected or quoted text changed. Any deviation from the planned file lists, with the reason.

### Commit subject

`fix(config): rewrite the configuration and setup refusals with write-docs`

### Commit body

Rewrite the generic configuration error, phax validate's report and the configuration and setup refusals under the error type of write-docs: the problem first, then where and why, then a help line. Commands that wrapped a configuration error in their own Config error text now render it through the shared renderer, so the older-configuration refusal reads the same in every command. Exit codes, --json fields and conditions are unchanged.

---

## phase-14 — Rewrite the run, resume and gate refusals {#phase-14-run-refusals}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** Rewriting refusals under write-docs while keeping every claim takes judgment on each message; the brief assigns claude-opus-5-5 at medium to the prose phases.

Rewrite every refusal phax prints while starting, resuming, holding, gating or resetting a run with the error type of write-docs: the problem first, then where and why, then a help line. Exit codes, --json fields and conditions stay as they are.

### Detailed instructions

- Load .claude/skills/write-docs/SKILL.md and types/error.md. Read the pilot refusal (olderConfigLayersMessage in src/domain/errors.ts and src/cli/commands/reportConfigError.ts) and the refusals phase-13 rewrote, as the reference for tone.
- Rewrite the message texts in src/domain/errors.ts other than the older-configuration refusal, together with the refusal texts in src/domain/hold.ts, src/domain/resetPhaseRefusal.ts, src/domain/routing/refusal.ts (renderRefusal) and src/domain/gate/pipeRefusals.ts.
- Rewrite the refusal texts built in src/app/executePlan.ts, src/app/runPreflight.ts, src/app/resumePreflight.ts, src/app/resume.ts, src/app/gates.ts, src/app/beforeGate.ts, src/app/fixLoop.ts, src/app/gateAttribution.ts, src/app/closeStop.ts and src/app/resetPhase.ts. Also rewrite the stop and outcome texts in src/cli/commands/stopOutput.ts, src/cli/definitions/runOutcome.ts and src/cli/definitions/resetPhase.ts.
- Do not change the help of `phax run`, which is the pilot, nor any help string, which phase-12 rewrote.
- Each refusal keeps every claim: the condition, each path, key, flag, phase id and count, each remedy and each command it names. A help line gives the remedy phax already states for that condition, in that refusal, another refusal or the docs. Where none is stated, it names the fix that the where-and-why lines imply, and the handoff lists each such line. Never write 'invalid' or 'wrong'. Show names in backticks.
- Change no condition, exit code, error class or --json field. Only the human-readable text changes.
- Where a test, a golden file or the behaviour corpus pins a sentence, update only its expected text in the same commit. tests/unit/acceptanceWords.test.ts holds allowlist patterns that a change of capitals can break: update a pattern only to match the new text. Where a page under docs/ or the README quotes a refusal word for word, update the quote in the same commit.

### Planned files to create

- (none)

### Planned files to edit

- `src/domain/errors.ts`
- `src/domain/hold.ts`
- `src/domain/resetPhaseRefusal.ts`
- `src/domain/routing/refusal.ts`
- `src/domain/gate/pipeRefusals.ts`
- `src/app/executePlan.ts`
- `src/app/runPreflight.ts`
- `src/app/resumePreflight.ts`
- `src/app/resume.ts`
- `src/app/gates.ts`
- `src/app/beforeGate.ts`
- `src/app/fixLoop.ts`
- `src/app/gateAttribution.ts`
- `src/app/closeStop.ts`
- `src/app/resetPhase.ts`
- `src/cli/commands/stopOutput.ts`
- `src/cli/definitions/runOutcome.ts`
- `src/cli/definitions/resetPhase.ts`

### Optional files that may be edited

- `tests/integration/preflightRefusalGoldens.test.ts`
- `tests/integration/gateRefusal.test.ts`
- `tests/integration/resumeRoutingRefusal.test.ts`
- `tests/integration/freshRunRefusalLeavesNothing.test.ts`
- `tests/integration/cliErrors.test.ts`
- `tests/unit/resetPhaseRefusal.test.ts`
- `tests/unit/pipeRefusals.test.ts`
- `tests/unit/reducerGateRefusal.test.ts`
- `tests/unit/acceptanceWords.test.ts`
- `tests/behaviourCorpus/baseline/snapshot-digests.json`
- `README.md`
- `docs/agent-session-failures.md`
- `docs/gate-profiles.md`
- `docs/interactive-phases.md`

### Test strategy

- each rewritten refusal states the claims of its 0.48.0 text and no other — small · example · the claim list of each refusal at origin/main, compared in the handoff · in-phase · ac-claims-kept
- each rewritten refusal names the problem first, then where and why, then a help line, without 'invalid' or 'wrong' — small · example · types/error.md and the pilot refusal's order · in-phase
- exit codes, --json fields and conditions are unchanged, and tests change only expected text — medium · example · pnpm check:full and the diff of every test and golden file limited to expected strings · in-phase · ac-behaviour-same

### Implementation order

1. Rewrite the domain refusals (errors.ts, hold, reset, routing, pipe).
2. Rewrite the src/app refusals of run, resume and gates.
3. Rewrite the stop and outcome texts in src/cli.
4. Update pinned expected text and quoted pages, then run the tests.

### Excluded scope

- Configuration refusals (phase-13).
- Session, handoff, worktree and provider refusals (phase-15).
- The pilot help and refusal.
- Any change of condition, exit code, error class or --json field.

### Verification

The diff of every test and golden file changes only expected strings. The handoff's claim lists of each refusal before and after hold the same claims.

### Expected handoff content

For each rewritten refusal, its old and new text with the claims of each and none added or dropped. Each help line whose remedy was not stated before, with what it is derived from. Each test, golden, corpus entry or page whose expected or quoted text changed. Any deviation from the planned file lists, with the reason.

### Commit subject

`fix(run): rewrite the run, resume and gate refusals with write-docs`

### Commit body

Rewrite the refusals phax prints while starting, resuming, holding, gating or resetting a run under the error type of write-docs: the problem first, then where and why, then a help line. Every claim stays, and exit codes, --json fields and conditions are unchanged. Tests change only their expected text.

---

## phase-15 — Rewrite the session, handoff, worktree and provider refusals {#phase-15-session-refusals}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** Rewriting refusals under write-docs while keeping every claim takes judgment on each message; the brief assigns claude-opus-5-5 at medium to the prose phases.

Rewrite every refusal phax prints about an agent session, a phase handoff, a worktree, a lock or a provider with the error type of write-docs: the problem first, then where and why, then a help line. Exit codes, --json fields and conditions stay as they are.

### Detailed instructions

- Load .claude/skills/write-docs/SKILL.md and types/error.md. Read the pilot refusal (olderConfigLayersMessage in src/domain/errors.ts and src/cli/commands/reportConfigError.ts) and the refusals phases 13 and 14 rewrote, as the reference for tone.
- Rewrite the refusal texts in src/domain/handoff/judge.ts, src/domain/handoff/draft.ts, src/domain/session/claudeOutcome.ts and src/domain/session/codexFlags.ts.
- Rewrite the refusal texts built in src/app/worktree.ts, src/app/interactiveFiles.ts, src/app/phaseFolder.ts, src/app/phaseStatusUpdates.ts, src/app/runStatusStore.ts, src/app/cleanup.ts, src/app/commit.ts, src/app/agentBinding.ts, src/app/handoffGeneration.ts, src/app/handoffInjection.ts, src/app/generateGlobalReconciliation.ts, src/app/providerQuery.ts and src/app/effectRunner.ts.
- Rewrite the session-failure text in src/cli/commands/sessionFailureOutput.ts, and the refusal texts of src/cli/definitions/agent.ts and src/cli/definitions/sessions.ts, but not their help strings, which phase-12 rewrote.
- Rewrite the texts phax adds around a tool's failure in src/infra/git.ts, src/infra/lock.ts, src/infra/terminal.ts, src/infra/providers/dispatcher.ts and src/infra/providers/mistralVibe.ts. Keep any output of the tool itself (git's or a provider's stderr) exactly as the tool gives it. Leave src/infra/fakes/** as it is, unless a contract test requires a fake's message to equal the real adapter's. Then change the fake's text to match and say so in the handoff.
- Each refusal keeps every claim: the condition, each path, branch, session id, retry hint and exit code, and each remedy. A help line gives the remedy phax already states for that condition, in that refusal, another refusal or docs/agent-session-failures.md. Where none is stated, it names the fix that the where-and-why lines imply, and the handoff lists each such line. Never write 'invalid' or 'wrong'. Show names in backticks.
- Change no condition, exit code, error class, retry hint value or --json field. Only the human-readable text changes.
- Where a test, a golden file or the behaviour corpus pins a sentence, update only its expected text in the same commit. Where a page under docs/ or the README quotes a refusal word for word, update the quote in the same commit.

### Planned files to create

- (none)

### Planned files to edit

- `src/domain/handoff/judge.ts`
- `src/domain/handoff/draft.ts`
- `src/domain/session/claudeOutcome.ts`
- `src/domain/session/codexFlags.ts`
- `src/app/worktree.ts`
- `src/app/interactiveFiles.ts`
- `src/app/phaseFolder.ts`
- `src/app/phaseStatusUpdates.ts`
- `src/app/runStatusStore.ts`
- `src/app/cleanup.ts`
- `src/app/commit.ts`
- `src/app/agentBinding.ts`
- `src/app/handoffGeneration.ts`
- `src/app/handoffInjection.ts`
- `src/app/generateGlobalReconciliation.ts`
- `src/app/providerQuery.ts`
- `src/app/effectRunner.ts`
- `src/cli/commands/sessionFailureOutput.ts`
- `src/cli/definitions/agent.ts`
- `src/cli/definitions/sessions.ts`
- `src/infra/git.ts`
- `src/infra/lock.ts`
- `src/infra/terminal.ts`
- `src/infra/providers/dispatcher.ts`
- `src/infra/providers/mistralVibe.ts`

### Optional files that may be edited

- `src/domain/session/failureError.ts`
- `src/infra/fakes/git.ts`
- `src/infra/fakes/lock.ts`
- `src/infra/fakes/terminal.ts`
- `tests/integration/cliErrors.test.ts`
- `tests/unit/acceptanceWords.test.ts`
- `tests/behaviourCorpus/baseline/snapshot-digests.json`
- `docs/agent-session-failures.md`
- `docs/phase-handoff.md`
- `README.md`

### Boundary contracts

A fake adapter (consumer of the contract suite) must agree with the real adapter (producer) wherever a contract test compares their messages. A fake changes only when the real adapter's text changes under such a test.

### Test strategy

- each rewritten refusal states the claims of its 0.48.0 text and no other — small · example · the claim list of each refusal at origin/main, compared in the handoff · in-phase · ac-claims-kept
- a real adapter and its fake still agree wherever the contract suite compares their messages — medium · contract · the existing adapter contract suites · in-phase
- exit codes, retry hints, --json fields and conditions are unchanged, and tests change only expected text — medium · example · pnpm check:full and the diff of every test and golden file limited to expected strings · in-phase · ac-behaviour-same

### Implementation order

1. Rewrite the domain refusals (handoff, session).
2. Rewrite the src/app refusals.
3. Rewrite the src/cli session-failure and command refusals.
4. Rewrite the infra wrappers, matching a fake only where a contract test requires it.
5. Update pinned expected text and quoted pages, then run the tests.

### Excluded scope

- Configuration, run and gate refusals (phases 13 and 14).
- The text a tool prints itself (git, a provider CLI).
- src/infra/fakes/** beyond what a contract test requires.
- Any change of condition, exit code, retry hint or --json field.

### Verification

The contract suites pass. The diff of every test and golden file changes only expected strings, and the handoff's claim lists match.

### Expected handoff content

For each rewritten refusal, its old and new text with the claims of each and none added or dropped. Each help line whose remedy was not stated before, with what it is derived from. Each fake changed to match its real adapter, with the contract test that required it. Each test, corpus entry or page whose expected or quoted text changed. Any deviation from the planned file lists, with the reason.

### Commit subject

`fix(sessions): rewrite the session, handoff, worktree and provider refusals with write-docs`

### Commit body

Rewrite the refusals phax prints about agent sessions, phase handoffs, worktrees, locks and providers under the error type of write-docs: the problem first, then where and why, then a help line. A tool's own output is kept as it is. Every claim stays, and exit codes, retry hints, --json fields and conditions are unchanged.

---

## phase-16 — Rewrite the artifact, plan, records and review refusals {#phase-16-artifact-records-refusals}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** Rewriting refusals under write-docs while keeping every claim takes judgment on each message; the brief assigns claude-opus-5-5 at medium to the prose phases.

Rewrite the remaining refusals with the error type of write-docs: those of specs and plans (creating, deciding, revising, approving, linting and extracting them), records, findings, reviews, the run registry and the remaining commands. Exit codes, --json fields and conditions stay as they are.

### Detailed instructions

- Load .claude/skills/write-docs/SKILL.md and types/error.md. Read the pilot refusal (olderConfigLayersMessage in src/domain/errors.ts and src/cli/commands/reportConfigError.ts) and the refusals phases 13 to 15 rewrote, as the reference for tone.
- Artifacts and plans: rewrite the refusal and finding texts in src/app/createArtifact.ts, decideArtifact.ts, decideVerdicts.ts, artifactStatus.ts, authorArtifact.ts, reviseArtifact.ts, approvalRecordStore.ts, migrateApprovals.ts, extractPlan.ts, loadOrExtractPlan.ts, loadPlan.ts, planLink.ts, codeLink.ts, planStaleness.ts, analyzePlanOverlap.ts, estimatePlan.ts, adjustPlan.ts and resolveDoctrine.ts. Do the same in src/domain/artifact/document.ts, src/domain/artifact/sidecar.ts, src/domain/decide/model.ts, src/domain/decide/verdicts.ts, src/domain/plan/lint.ts, src/domain/plan/parsePlanMarkdown.ts, src/domain/plan/phaseHeader.ts, src/domain/plan/planTree.ts and src/domain/plan/finalize.ts, and in the live decoders src/schemas/questions.ts, src/schemas/specDocument.ts and src/schemas/phaxPlan.ts. A lint finding is printed to the operator, so it follows the error type too. Keep its check id, severity and phase id exactly.
- Records, findings, reviews and the rest: rewrite the refusal texts in src/app/recordsExplain.ts, recordsSync.ts, recordPlumbing.ts, findingFateRecords.ts, findingFix.ts, findingList.ts, findingSettle.ts, reviewCode.ts, reviewHandoff.ts, runReviews.ts, loadReviewHandoffInputs.ts, resolveLandedRun.ts, resolveRunRef.ts, registry.ts, lsScope.ts, archive.ts and report.ts. Do the same in src/domain/findings/landed.ts, src/domain/records/destination.ts and src/domain/branded.ts, in src/schemas/persisted.ts, src/schemas/githubRepoView.ts and src/schemas/architecture.ts, and in the refusal texts (not the help strings) of src/cli/definitions/architecture.ts, archive.ts, brief.ts, completions.ts, init.ts, path.ts, prune.ts, publishPr.ts, records.ts, recordsExplain.ts, review.ts, skills.ts and unlock.ts.
- Leave src/schemas/history/** as it is: those are frozen copies of past formats. Leave the command library's parse errors as they are.
- Each refusal keeps every claim: the condition, each path, status, question id, phase id and count, and each remedy and command it names. A help line gives the remedy phax already states for that condition, in that refusal, another refusal or the docs. Where none is stated, it names the fix that the where-and-why lines imply, and the handoff lists each such line. Never write 'invalid' or 'wrong'. Show names in backticks.
- Change no condition, exit code, error class, lint check id, severity or --json field. Only the human-readable text changes.
- Where a test, a golden file or the behaviour corpus pins a sentence, update only its expected text in the same commit. The behaviour corpus encodes plan-lint findings, so its snapshot digests may move: regenerate them only through the corpus's own command or script, and explain each changed digest. tests/unit/acceptanceWords.test.ts holds allowlist patterns that a change of capitals can break. Where a page under docs/ or the README quotes a refusal or a lint finding word for word, update the quote in the same commit.

### Planned files to create

- (none)

### Planned files to edit

- `src/app/createArtifact.ts`
- `src/app/decideArtifact.ts`
- `src/app/decideVerdicts.ts`
- `src/app/artifactStatus.ts`
- `src/app/authorArtifact.ts`
- `src/app/reviseArtifact.ts`
- `src/app/approvalRecordStore.ts`
- `src/app/migrateApprovals.ts`
- `src/app/extractPlan.ts`
- `src/app/loadOrExtractPlan.ts`
- `src/app/loadPlan.ts`
- `src/app/planLink.ts`
- `src/app/codeLink.ts`
- `src/app/planStaleness.ts`
- `src/app/analyzePlanOverlap.ts`
- `src/app/estimatePlan.ts`
- `src/app/adjustPlan.ts`
- `src/app/resolveDoctrine.ts`
- `src/domain/artifact/document.ts`
- `src/domain/artifact/sidecar.ts`
- `src/domain/decide/model.ts`
- `src/domain/decide/verdicts.ts`
- `src/domain/plan/lint.ts`
- `src/domain/plan/parsePlanMarkdown.ts`
- `src/domain/plan/phaseHeader.ts`
- `src/domain/plan/planTree.ts`
- `src/domain/plan/finalize.ts`
- `src/schemas/questions.ts`
- `src/schemas/specDocument.ts`
- `src/schemas/phaxPlan.ts`
- `src/app/recordsExplain.ts`
- `src/app/recordsSync.ts`
- `src/app/recordPlumbing.ts`
- `src/app/findingFateRecords.ts`
- `src/app/findingFix.ts`
- `src/app/findingList.ts`
- `src/app/findingSettle.ts`
- `src/app/reviewCode.ts`
- `src/app/reviewHandoff.ts`
- `src/app/runReviews.ts`
- `src/app/loadReviewHandoffInputs.ts`
- `src/app/resolveLandedRun.ts`
- `src/app/resolveRunRef.ts`
- `src/app/registry.ts`
- `src/app/lsScope.ts`
- `src/app/archive.ts`
- `src/app/report.ts`
- `src/domain/findings/landed.ts`
- `src/domain/records/destination.ts`
- `src/domain/branded.ts`
- `src/schemas/persisted.ts`
- `src/schemas/githubRepoView.ts`
- `src/schemas/architecture.ts`
- `src/cli/definitions/architecture.ts`
- `src/cli/definitions/archive.ts`
- `src/cli/definitions/brief.ts`
- `src/cli/definitions/completions.ts`
- `src/cli/definitions/init.ts`
- `src/cli/definitions/path.ts`
- `src/cli/definitions/prune.ts`
- `src/cli/definitions/publishPr.ts`
- `src/cli/definitions/records.ts`
- `src/cli/definitions/recordsExplain.ts`
- `src/cli/definitions/review.ts`
- `src/cli/definitions/skills.ts`
- `src/cli/definitions/unlock.ts`

### Optional files that may be edited

- `tests/integration/approvalLedgerRefusal.test.ts`
- `tests/integration/documentMigrationRefusal.test.ts`
- `tests/integration/summaryPlaceholderRefusal.test.ts`
- `tests/integration/reviewRefusals.test.ts`
- `tests/integration/cliErrors.test.ts`
- `tests/unit/schemas/codeReviewRefusals.test.ts`
- `tests/unit/acceptanceWords.test.ts`
- `tests/behaviourCorpus/baseline/snapshot-digests.json`
- `README.md`
- `docs/arbitration.md`
- `docs/revising-drafts.md`
- `docs/findings.md`
- `docs/plan-overview.md`

### Boundary contracts

The behaviour corpus (consumer) encodes plan-lint findings and other answers whose text this phase changes. Their structure (check id, severity, phase id, fields) is the contract and stays, and only message strings move.

### Test strategy

- each rewritten refusal and lint finding states the claims of its 0.48.0 text and no other — small · example · the claim list of each message at origin/main, compared in the handoff · in-phase · ac-claims-kept
- the behaviour corpus passes, and each changed case differs only in message strings — small · example · tests/behaviourCorpus/corpus.ts and the diff of its cases and digests · in-phase · ac-behaviour-same
- exit codes, lint ids, severities, --json fields and conditions are unchanged, and tests change only expected text — medium · example · pnpm check:full and the diff of every test and golden file limited to expected strings · in-phase · ac-behaviour-same

### Implementation order

1. Rewrite the domain and schema messages of artifacts and plans.
2. Rewrite the src/app refusals of artifacts and plans.
3. Rewrite the records, findings, reviews and registry refusals in src/domain, src/schemas and src/app.
4. Rewrite the remaining refusals in src/cli/definitions.
5. Update pinned expected text, corpus digests and quoted pages, then run the tests.

### Excluded scope

- Refusals of phases 13 to 15.
- src/schemas/history/** and the command library's parse errors.
- Help strings (phase-12).
- Any change of condition, exit code, lint id, severity or --json field.

### Verification

The behaviour corpus and the rest of the tests pass, and every diff of a test, case or golden file changes only message strings. The handoff's claim lists match.

### Expected handoff content

For each rewritten refusal or lint finding, its old and new text with the claims of each and none added or dropped. Each help line whose remedy was not stated before, with what it is derived from. Each test, corpus case, digest or page whose expected or quoted text changed. Any deviation from the planned file lists, with the reason.

### Commit subject

`fix(cli): rewrite the artifact, plan, records and review refusals with write-docs`

### Commit body

Rewrite the refusals and lint findings phax prints about specs and plans, records, findings, reviews, the run registry and the remaining commands under the error type of write-docs: the problem first, then where and why, then a help line. Every claim stays, and exit codes, lint ids, severities, --json fields and conditions are unchanged. Tests and the behaviour corpus change only their expected text.

---

## phase-17 — Tell later edits to follow write-docs, and check the sweep {#phase-17-agents-and-sweep-check}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium

AGENTS.md tells any agent or contributor who edits a page, the README, a help string or a refusal to follow write-docs and to rewrite the whole paragraph they change. The phase also checks that every page has been rewritten and that no phase touched a pilot text.

### Detailed instructions

- In AGENTS.md, under the Project skills table, add the bullet from §6 of the spec, with its words: '- Any edit to a docs page, the README, a help string or a refusal follows `write-docs`. When a change touches a paragraph, rewrite the whole paragraph instead of inserting the new detail into a sentence.' Keep the table row for `write-docs` as it is. Keep AGENTS.md lean, and add nothing else.
- Check the sweep with `git log origin/main..HEAD --name-only`. Every page that site/pages.ts lists, every README route and CONTRIBUTING.md must have a commit in this run that rewrites it, except the pilot texts and docs/cli/reference.md, which phase-12 regenerated. Record the list, page by page, with the commit that rewrote it. If a page was missed, report it in the handoff and do not rewrite it in this phase.
- Check that no phase touched a pilot text. These are README.md from the top to the `## Install` heading, docs/upgrading.md (which gets nothing in this run, because no user action is asked), docs/phax-home.md, docs/structured-answers.md, the help of `phax run` in src/cli/definitions/run.ts and olderConfigLayersMessage in src/domain/errors.ts. A difference that is only a link repointed by a split, or a quote updated to a new help line, is not a rewrite: record it.
- Do not edit docs/upgrading.md, NEXT_STEPS or the release notes.

### Planned files to create

- (none)

### Planned files to edit

- `AGENTS.md`

### Optional files that may be edited

- (none)

### Test strategy

- AGENTS.md names write-docs for any edit of a page, the README, a help string or a refusal, and states the whole-paragraph rule — small · example · the normative AGENTS.md text in §6 of the spec · in-phase · ac-agents-names-skill
- every page site/pages.ts lists, and the README, has a commit in this run that rewrites it — small · table · site/pages.ts against git log origin/main..HEAD --name-only · in-phase · ac-pages-rewritten
- no phase of the run rewrote a pilot text — small · example · git diff origin/main on the pilot passages, limited to repointed links and updated quotes · in-phase · ac-pilot-first

### Implementation order

1. Add the bullet to AGENTS.md.
2. Build the page-by-page table of rewrites from git log.
3. Check the pilot passages against origin/main.

### Excluded scope

- Rewriting any page found missed: it is reported, not fixed here.
- docs/upgrading.md, NEXT_STEPS and release notes.
- Editing the write-docs skill.

### Verification

AGENTS.md holds the §6 bullet, word for word. The handoff's table names a rewriting commit for every page site/pages.ts lists, and the pilot passages show no rewrite.

### Expected handoff content

The table of every page and README route with the commit that rewrote it, and any page missed. The result of the pilot check, with each non-rewrite difference explained. A summary for the reviewer: where each phase's claim comparison is, and the splits with their claim maps (phases 01 and 02). Any deviation from the planned file lists, with the reason.

### Commit subject

`docs(agents): tell later edits to follow write-docs and rewrite whole paragraphs`

### Commit body

Add to AGENTS.md the rule that any edit to a docs page, the README, a help string or a refusal follows write-docs, and that a change to a paragraph rewrites the whole paragraph. The run's handoff records that every page was rewritten in this change and that no pilot text was touched.
