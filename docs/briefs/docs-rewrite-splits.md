# Pages that mix types

This report covers every page that `site/pages.ts` renders, plus `README.md`. It leaves out `docs/cli/**`, which is generated, and the release notes. Each README route counts as a page of its own, because the site renders each `##` section of the README on its own route.

I read each page section by section and gave every section one of the types from the write-docs skill. A page is mixed when a second type holds about 15% of the page or more and sits in sections of its own, so that those sections could move. When the second type is smaller than that, or is spread through every section, the page is marked "minor". The word counts come from `wc -w`. The README routes are the sums of their sections, so they are close but not exact.

One type needs a word before the table. The skill's manual type is reference written as a page about one command or one command family. Such a page may open with when to use the command and give an example, because the manual type asks for both. Several pages that the sandbox calls how-to guides are manuals in this sense, so they are reference and not mixed.

## All pages

| Page | Words | Type | Sandbox type | Mixed? | Note |
|---|---|---|---|---|---|
| `README.md`, whole file on GitHub | 22467 | pitch, then every other type | explanation | yes | The site splits it by route. No split is proposed here. See the end of this report. |
| `/` (README intro and Quickstart) | 793 | pitch | explanation | minor | The Quickstart is a short tutorial, which the pitch's "first action" allows. |
| `/guide/install` (README Install) | 382 | how-to | explanation | no | |
| `/guide/concepts` (README Concepts) | 558 | explanation | explanation | no | |
| `/guide/set-up` (README Set up a project) | 591 | how-to | explanation | minor | The list of `phax.json` keys is reference. |
| `/guide/specs-and-plans` (README Specs and plans) | 2019 | how-to | explanation | minor | The lifecycle table is reference. |
| `/guide/run` (README Run a plan) | 3542 | how-to | explanation | yes | Split 3. |
| `/guide/review-and-land` (README Review and land) | 1228 | how-to | explanation | no | |
| `/guide/records` (README Records) | 1048 | reference | explanation | minor | It opens with a paragraph of explanation, and `phax records sync` is described as steps. |
| `/guide/providers-and-security` (README Providers and security) | 572 | explanation | explanation | no | |
| `/guide/extend` (README Extend phax) | 3545 | reference | explanation | no | Every subsection describes a protocol. |
| `/reference/formats` (README Persisted formats, Read phax files from code) | 1800 | reference | explanation | no | |
| `/reference/exit-codes` (README Exit codes, Environment) | 392 | reference | explanation | no | |
| `/guide/troubleshooting` (README Troubleshooting) | 1028 | how-to | explanation | no | |
| `docs/json-output.md` | 2607 | reference | reference | no | The closing Examples section is 93 words. |
| `docs/delegating.md` | 425 | how-to | how-to | minor | It opens with a five-item pitch list. |
| `docs/findings.md` | 4772 | manual | explanation | minor | It is the manual of `phax finding`. The id and fate sections are concept reference. |
| `docs/code-repository.md` | 1875 | how-to | how-to | minor | The sections on staleness, records, lint and limits describe what the setup changes, which a how-to may state. |
| `docs/arbitration.md` | 3011 | manual | how-to | minor | It is the manual of `phax artifact decide`. The flow and the session are the usage that a manual opens with. |
| `docs/revising-drafts.md` | 1239 | manual | how-to | no | It is the manual of `phax artifact revise`. |
| `docs/phax-home.md` | 867 | reference | explanation | no | |
| `docs/upgrading.md` | 15940 | how-to | how-to | minor | Some release entries record changes that ask for nothing. Much of the 0.36.0 entry, which is 3841 words, describes new refusal wording. |
| `docs/agent-session-failures.md` | 986 | how-to | how-to | minor | The exit code table is 184 words of reference. |
| `docs/structured-answers.md` | 1168 | explanation | reference | minor | The table of how each provider gets the schema is reference. |
| `docs/phase-handoff.md` | 1624 | reference | explanation | no | It is the manual of the `phax handoff` commands and the handoff judge, with a worked example. |
| `docs/plan-estimate.md` | 1615 | manual | how-to | minor | The sections on history, windows and capacity explain the method behind the numbers, and a reader needs them to read the table. |
| `docs/plan-overview.md` | 1279 | manual | how-to | no | It describes the output of `phax plans overview` line by line. |
| `docs/architecture-provider.md` | 1484 | reference | explanation | no | |
| `docs/acceptance-phases.md` | 2067 | how-to and reference | explanation | yes | Split 4. |
| `docs/assignment-bounds.md` | 1239 | how-to | explanation | no | |
| `docs/gate-profiles.md` | 3576 | reference | reference | minor | It has one type but two topics. See the end of this report. |
| `docs/model-catalog.md` | 5962 | reference, explanation and a maintainer how-to | reference | yes | Split 2. |
| `docs/security.md` | 9250 | reference, explanation and a maintainer how-to | explanation | yes | Split 1. |
| `CONTRIBUTING.md` | 1243 | how-to | not listed | minor | It holds four short sections that explain. See the end of this report. |
| `docs/release.md` | 3248 | how-to and reference | how-to | yes | Split 5. |
| `docs/comparisons/openspec-vs-phax.md` | 2997 | explanation | explanation | no | The closing Next steps section is 35 words of roadmap. |
| `docs/comparisons/spec-kit-vs-phax.md` | 3053 | explanation | explanation | no | |
| `docs/comparisons/claude-code-vs-phax.md` | 2245 | explanation | explanation | no | |
| `docs/comparisons/codex-vs-phax.md` | 2299 | explanation | explanation | no | |
| `docs/comparisons/kiro-vs-phax.md` | 2202 | explanation | explanation | no | |
| `docs/comparisons/bmad-loop-vs-phax.md` | 2147 | explanation | explanation | no | |
| `docs/comparisons/archon-vs-phax.md` | 2450 | explanation | explanation | no | |
| `docs/comparisons/zeroshot-vs-phax.md` | 2389 | explanation | explanation | no | |
| `docs/comparisons/fabro-vs-phax.md` | 2332 | explanation | explanation | no | |
| `docs/comparisons/bernstein-vs-phax.md` | 1967 | explanation | explanation | no | |
| `docs/comparisons/goose-vs-phax.md` | 2231 | explanation | explanation | no | |
| `docs/comparisons/entire-vs-phax.md` | 1975 | explanation | explanation | no | |
| `docs/comparisons/agentic-practices.md` | 2265 | explanation | explanation | no | |
| `docs/blog/announcing-phax-1.0.md` | 5616 | explanation | explanation | no | It is a blog post, which tells a story rather than follows one type. |

The table has 49 rows. Six pages are mixed, and five of them get a proposed split below. The sixth is the whole README, which the site already splits.

## Sandbox types that look wrong

The sandbox gives one type per file, so it calls every README route an explanation. Only the Concepts and Providers and security routes are explanations. The opening of the README is a pitch, and the other routes are how-to guides or reference.

These files have another type than the sandbox gives:

- `docs/findings.md`, `docs/phax-home.md`, `docs/phase-handoff.md` and `docs/architecture-provider.md` are reference, not explanation. Each one describes a command, a file or a protocol entry by entry.
- `docs/assignment-bounds.md` is a how-to guide, not an explanation. Its sections are the steps to declare bounds, see them, fix a departure and state a reason.
- `docs/acceptance-phases.md` is a how-to guide with a protocol reference inside it, not an explanation.
- `docs/security.md` is mostly reference, not explanation.
- `docs/arbitration.md`, `docs/revising-drafts.md`, `docs/plan-estimate.md` and `docs/plan-overview.md` are manuals, not how-to guides. Each one describes one command in full, with its checks, its output, its `--json` and its exit codes.
- `docs/structured-answers.md` reads as an explanation rather than reference. It says how phax hands each provider a schema and why phax's own decoder is the only judge. This one is a closer call than the others.
- `docs/model-catalog.md` is reference for the user who opens `/reference/model-catalog`. Most of its words are a decision record for maintainers, which is why it is split below.

## Split 1: `docs/security.md`

The page has 9250 words for three different readers. A user looks up a security setting or a provider's capability. The same user may want to understand why a protected file matters and what the check cannot stop. A maintainer of phax wants to know how phax audits its own code. The page gives no sign of which section is for whom. For example, "Run the audit in CI" under Keeping security high reads as advice for the user's own project, but it describes phax's own repository.

| File | Title | Type | Words |
|---|---|---|---|
| `docs/security.md` | Security | reference | about 6300 |
| `docs/protected-paths.md` (new) | Protected paths | explanation with reference | 2184 |
| `CONTRIBUTING.md`, new section `## Security checks` | Security checks | how-to for maintainers | 766 |

These sections stay in `docs/security.md`: Overview, Configuration with its three subsections, CLI Override, and Provider Capabilities with Provider-Specific Behavior, What a Claude Code session loads, Skill edit grants (Claude Code), Shell command execution and Read-only review sessions. Security Artifacts also stays with its three subsections. So do Final Report Security Section, Verification, What phax does not take from the worktree, Resuming a run, Unsafe Mode Warning, Routing and Security, Supply-chain and distribution security, and the first six items of Best Practices.

The whole `### Protected paths` section moves to `docs/protected-paths.md`. It is the page's largest block of explanation. It says why a gate's configuration records a human decision, what the check guarantees, what it does not resist and what residual risk remains.

These sections move to the new section of `CONTRIBUTING.md`: Auditing the codebase (`pnpm audit:security`), Keeping security high with its Example CI job, and the seventh item of Best Practices. They hold only 8% of the page, which is below the line. They move anyway, because their reader is a different person.

These links need to change:

- `docs/comparisons/agentic-practices.md:40` links to `../security.md#protected-paths`. It becomes `../protected-paths.md`.
- `docs/security.md:329` and `docs/security.md:333` link to `#protected-paths` from Shell command execution. They become `protected-paths.md`.
- The moved Protected paths section links to `#shell-command-execution`, which becomes `security.md#shell-command-execution`. Its link to `gate-profiles.md#before-gate-steps-and-protected-writers` keeps working, because both files sit in `docs/`.
- The moved maintainer text links to `property-tests.md`. From `CONTRIBUTING.md` that link becomes `docs/property-tests.md`.

These links stay as they are, because their targets stay in `docs/security.md`:

- `docs/gate-profiles.md:213` to `#shell-command-execution`
- `docs/structured-answers.md:33` to `#read-only-review-sessions`
- `docs/upgrading.md:68` to `#resuming-a-run`
- `docs/upgrading.md:391` to `#what-a-claude-code-session-loads`

The new page needs an entry in the `files` list of `site/pages.ts` and in `SOURCE_FILES` of `site/build/sources.ts`. `tests/unit/securityDocs.test.ts` reads three things from `docs/security.md`, which are the MCP capability table, the Codex settings sentence and the unsafe banner. All three stay on the page.

## Split 2: `docs/model-catalog.md`

The site lists this page as the reference of the models phax routes to, at `/reference/model-catalog`. The page itself opens as a decision record for maintainers. It says "Update it in the same change that touches the catalog", and its first section says "Never add an id or effort from memory". A user who wants the model list must read the sources, the benchmark scores and the cost reasoning to find it. A maintainer who refreshes the catalog finds the user's tables mixed in with the reasons.

| File | Title | Type | Words |
|---|---|---|---|
| `docs/model-catalog.md` | Model catalog | reference | about 1900 |
| `docs/model-catalog-record.md` (new) | Model catalog decision record | explanation for maintainers, ending with their checklist | about 4000 |

These parts stay in `docs/model-catalog.md`:

- `## 2. Catalog entries and where each came from`, with the claude-code, codex-cli and mistral-vibe tables.
- From `## 3. Cross-provider anchors`, the table under "Which Claude entries reach Codex" and the paragraph "No Claude request reaches Vibe".
- From `## 4. Cost basis and phax's built-in defaults`, the table of defaults without its Justification column, and the closing paragraph that says explicit `phax.json` settings win.

These parts move to `docs/model-catalog-record.md`:

- The opening paragraph and its "State described" paragraph.
- `## 1. Sources of truth`.
- From `## 3. Cross-provider anchors`, the rules, "One read", the Claude hub scores, the table of spokes and anchors with its Basis column, "Deprecated and by-name spokes are one-way" and "Haiku 5.5 reaches Codex through GPT-6 Luna".
- From `## 4. Cost basis and phax's built-in defaults`, the list of sources, the cost table, "Rule for a default", the paragraph on the candidates and the Justification column.
- `## 5. Refresh checklist` and `## 6. Refresh log`.

The checklist is a how-to inside the record. It is about 10% of the record and serves the same reader, so it can stay there.

These links need to change:

- `docs/model-routing.md:5` says that the catalog file records why the catalog says what it says. It points to the record.
- `docs/model-routing.md:21`, `:74` and `:103` each need a look. The link at `:103` targets `#3-cross-provider-anchors` and talks about table order, so it points to the route table on the reference page.
- The code comments that cite a section number point to the record. They are `src/domain/routing/defaults.ts:21` for §3, `src/schemas/phaxConfig.ts:78`, `:124`, `:147` and `:157` for §4, and `src/cli/definitions/adjustPlan.ts:39` for §4. If the record keeps the numbering of §1 to §6, only the file name in these comments changes.
- `README.md:706` says that the model catalog lists the models phax knows. That link stays on `docs/model-catalog.md`.

The record could stay off the site, like `docs/model-routing.md`, or go under `/contributing`. If it goes on the site, it needs entries in `site/pages.ts` and `site/build/sources.ts`.

## Split 3: README "Run a plan" (route `/guide/run`)

The route is a how-to guide for running a plan, at 3542 words. Its `### Interactive phases` subtree is 2481 words, which is 70% of the route. That subtree is a how-to guide of its own, about reviewing a phase in the middle of a run. About 880 of its words are reference about what a stop leaves behind. Two of those reference subsections repeat `docs/security.md` in a shorter form.

| File | Title | Type | Words |
|---|---|---|---|
| README `## Run a plan` | Running a plan | how-to | about 1060 |
| `docs/interactive-phases.md` (new) | Review a phase during a run | how-to | about 1600 |
| Pages that already hold this reference | | reference | about 880 |

These sections stay in the README route: the run commands and the flag table, the phase loop, `### The phase commit`, `### When a run stops` and `### See what it is doing`.

These sections move to `docs/interactive-phases.md`: the body of `### Interactive phases`, `#### Holding a run`, `#### Reviews inside an acceptance pair`, and the first paragraph of `#### Who closed the stop, and the transcripts`, which says that a close needs your git identity.

These sections move to pages that already hold the same kind of reference:

- `#### The record of a stop`, with the transcripts paragraph of Who closed the stop, moves to README `## Records` as `### The record of a stop`.
- `#### The security record` is dropped. `docs/security.md#a-stops-security-record` says the same thing and shows the JSON.
- `#### What phax reads from a provider's session store` is dropped. `docs/security.md` has a longer section with the same heading.
- `#### Review handoff, PR and run list` splits in two. The paragraphs on the review handoff and the pull request go to README `## Review and land`. The `run-list` JSON and the note on `.runs[]` go to `docs/json-output.md`. The closing sentence on the cost ledger becomes one sentence in the new page that links to `plan-estimate.md#interactive-phases`.

These links need to change:

- `README.md:397`, in When a run stops, links to `#interactive-phases`. It becomes `docs/interactive-phases.md`.
- `docs/acceptance-phases.md:154` and `docs/security.md:449` link to `../README.md#interactive-phases`. They become `interactive-phases.md`.
- `README.md:1008`, in Extend phax, links to `#reviews-inside-an-acceptance-pair`. It becomes `docs/interactive-phases.md#reviews-inside-an-acceptance-pair`.
- `README.md:475`, in Holding a run, links to `#the-record-of-a-stop`. From the new page it becomes `../README.md#the-record-of-a-stop`.
- `README.md:633` already sits in Records, so its link to `#the-record-of-a-stop` stays local.
- The moved text links to `#persisted-formats`, `docs/acceptance-phases.md`, `docs/plan-estimate.md` and `docs/upgrading.md`. From `docs/` these become `../README.md#persisted-formats`, `acceptance-phases.md`, `plan-estimate.md` and `upgrading.md`.

The skill `phax-planning` has links to `#interactive-phases`, but they point inside the skill, so they do not change. The README route keeps its `##` heading, so its entry in `site/pages.ts` does not change. The new page needs entries in `site/pages.ts` and `site/build/sources.ts`.

## Split 4: `docs/acceptance-phases.md`

The page teaches how to write a plan with an acceptance pair, and that part is a how-to guide. Four of its sections are instead the protocol that an acceptance provider has to follow. They hold 652 words, which is 32% of the page. `docs/architecture-provider.md` already gives the same kind of protocol a page of its own, so the acceptance provider can follow that shape.

| File | Title | Type | Words |
|---|---|---|---|
| `docs/acceptance-phases.md` | Acceptance phases | how-to | about 1415 |
| `docs/acceptance-provider.md` (new) | Acceptance provider | reference | 652 |

These sections stay: the opening, Write an acceptance-first plan, When an acceptance test cannot pass, Reviewing acceptance tests before they are passed, and What you see afterwards.

These sections move to `docs/acceptance-provider.md`: Configure a provider, The request, The answer, and An example provider.

No page links to the anchors of the four moved sections. The moved text links to `#write-an-acceptance-first-plan`, which becomes `acceptance-phases.md#write-an-acceptance-first-plan`. Its link to `../examples/vitest-acceptance/` keeps working from the same folder. The other links to `acceptance-phases.md` are about the feature, so they stay. They are in nine comparison pages, in `docs/plan-overview.md:43`, and in `README.md:415` and `README.md:479`.

README `### Acceptance provider` under Extend phax summarises the same protocol. It should link to the new page for the detail. The new page needs entries in `site/pages.ts` and `site/build/sources.ts`.

## Split 5: `docs/release.md`

This is the smallest split. The page is a how-to guide for the maintainer who cuts a release. Its `## Release notes` section is 745 words, which is 23% of the page. That section describes how the release cut builds the notes, what it refuses, what it only warns about and where the notes are published. It is a reference for the notes generator, and the maintainer reads it when a cut refuses.

| File | Title | Type | Words |
|---|---|---|---|
| `docs/release.md` | Releasing phax | how-to | about 2500 |
| `docs/release-notes.md` (new) | How the release notes are written | reference | 745 |

These sections stay: Prerequisites, Release process with its five steps, Redeploying the docs site by hand, macOS Gatekeeper, and Deleting and re-pushing a tag.

The `## Release notes` section moves with its four subsections, which are Where the notes come from, Refusals and warnings, Preview, and Where the notes are published. The Preview command is one step of a release, so it should stay in the step list as one line too.

`docs/release.md:78` links to `#release-notes` from step 2. It becomes `release-notes.md`. No other page links to the section. The new page needs entries in `site/pages.ts` and `site/build/sources.ts`.

## Flagged, with no split proposed

### `README.md` as a whole

On GitHub, the README is one page of 22467 words, and it holds every type. It opens with a pitch, gives a short tutorial, and then mixes how-to guides, explanation and reference. The site already splits it by `##` section into thirteen routes, so this report judges each route on its own. A later change could keep the README to the pitch, the Quickstart, Install and a map of links, and move each other section into `docs/`. That change is not proposed here, because every README section is a route in `site/pages.ts` and many pages link to `../README.md#…` anchors.

### `docs/gate-profiles.md`

The page is reference throughout, so its type does not mix. Its opening names two readers, though. One wants a plan to run under another profile. The other has a gate that reads a baseline that the phases must not change. `## Before-gate steps and protected writers` serves the second reader and is 1185 words. It could join `docs/protected-paths.md` from Split 1, because `docs/security.md` already sends readers to it for `beforeGate`. `### Pipes` describes the syntax of a step's command, so it should stay with the profiles.

### `CONTRIBUTING.md`

The page is a how-to hub for working on phax. Four of its sections explain rather than instruct: The binary, The behaviour corpus, The state machine and Telemetry. Together they are about 30% of the page. Each one is a short orientation paragraph that links out to a longer page, and none of them forms a topic of its own. So the page is marked minor and no split is proposed.

### `docs/upgrading.md`

The page is a how-to guide, and its release entries mostly give the step each release asks for. Some entries also record changes that ask for nothing. Most of the 0.36.0 entry describes new refusal wording, for example. That text belongs in the release notes. Trimming it is a better fix than a split.
