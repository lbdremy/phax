---
status: Completed
source-spec: docs/specs/2612071619-marketing-site.md
completes-spec: true
approved:
  date: 2026-12-08
  baseline: bd36cf0
---
# Marketing site

Give phax a marketing site at phax.run, built from this repository by a second Rspress configuration under `pnpm site:build`. docs.phax.run becomes documentation only. The work follows the spec's §10 order. (1) The positioning store and its checks. An acceptance pair (phase-01 writes the tests, phase-02 passes them) brings the title, the new person pitch, the reworded agent pitch, the exact-string factory exception, and the "verified code" and "proven" checks. Phase-02 also moves the pitch strings into every place compared today. (2) The phax.run build, with its no-collection and docs-link checks (phase-03). (3) Its pages: the home, three reader pages, Work with us and the moved comparisons (phase-04). (4) The docs home as contents, plus the 301 redirects of the old /compare routes and their completeness check (phase-05). (5) phax.run's deploy guard, its preview check, its Worker config, and the operator's deploy steps in docs/release.md (phase-06). (6) The README's title line and comparisons sentence, and a final review of the package descriptions (phase-07). Every phase leaves the gate green.

The footprint in src/ is one file: `src/cli/definitions/program.ts`, whose program summary carries the agent pitch (phase-02), so `phax plans overlap` can check this plan against run-state-truth. No phase edits .github/workflows/**, phax.json, knip.json, knip-baseline.json, lint-baseline.json, .oxlintrc.json, .oxfmtrc.json, tsconfig*.json, vitest configs or the architectural guards. A phase that finds it needs one of them stops and names the exact change in its handoff. Phase-02 edits `.claude/skills/phax-cli/SKILL.md`, so run this plan with `phax run --allow-skill-edits`.

## Gate profile

`standard`

## Required commands

- `pnpm gen:usage-spec`
- `pnpm docs:cli`
- `pnpm site:build`

Each of these is already covered. `pnpm gen:usage-spec` and `pnpm docs:cli` are in `security.agentCommands`, and `pnpm site:build` is a terminal step of the `standard` gate profile. Phase-02 regenerates the root-help fixture with `pnpm exec tsx src/cli/main.ts --help`, which the configured `pnpm exec tsx` allowance covers. No change to the phax security configuration is needed.

## Technical arbitrations

- Where phax.run lives (`<www>` in the spec): `site/www/` holds the phax.run page map (`site/www/pages.ts`), the Worker config (`site/www/wrangler.jsonc`, Worker `phax-www`, assets `./doc_build`, as the spec's normative config says) and the build output (`site/www/doc_build/`, gitignored). Its generated Rspress sources go under the already-ignored `site/generated/www/`. Its build code and its two deploy scripts go in `site/build/` (`www.ts`, `www-rspress.config.ts`, `www-deploy-guard.ts`, `www-preview-check.ts`), because `site/build/*.ts` is a knip entry glob and knip.json is protected. Loss accepted: the operator's deploy steps name two directories (`site/www/` for the wrangler file, `site/build/` for the scripts) instead of one `<www>` prefix.
- phax.run shares the docs theme directory (`site/theme/`): its home layout is a component reached from `site/theme/index.tsx` and chosen by the page's frontmatter. A separate theme directory would not be a knip entry. Loss accepted: until phase-05 removes the docs home's hero, one theme entry serves two home layouts.
- The reader pages' copy and their claims live in the positioning store (`site/build/positioning.ts`, a `READERS` list), and the phax.run generator renders the pages from it. Markdown sources would be easier to edit, but then the checks would have to parse back what the generator rendered. Loss accepted: copy edits happen in a TypeScript file, not in Markdown.
- Reader routes follow the spec's indicative surface: `/tech-leads`, `/developers`, `/delegation`, plus `/work-with-us`, `/compare` (an index of the comparisons) and `/compare/<name>`. Loss accepted: none beyond the spec's own wording.
- The comparisons move in two steps. Phase-04 renders them on phax.run from a `COMPARISONS` list exported by `site/www/pages.ts`, and the docs page map still spreads that list. Phase-05 drops them from docs.phax.run and adds the `_redirects` file in the same commit, so no state ever leaves a /compare route without its page or its redirect. Loss accepted: between phase-04 and phase-05 both sites render the comparisons.
- The 301 redirects are a generated `_redirects` file in docs.phax.run's public assets, derived from the same `COMPARISONS` list that phax.run renders. Both sides read one list, so the completeness check (§5.16) compares the generated redirects with phax.run's built routes. Loss accepted: a redirect cannot be hand-tuned apart from the list.
- HOME_FEATURES (the docs home's four moments) and their claims stay in the store until phase-05 retires the docs home's cards, so the cards are never shown with unchecked claims. Loss accepted: the store briefly holds the retired moments alongside the new texts.
- The build output `site/www/doc_build/` is kept out of lint, format, knip and typecheck through `.gitignore` alone (the existing `site/doc_build` entries in .oxfmtrc.json and .oxlintrc.json are protected). Phase-03 verifies that oxlint, oxfmt and knip skip it after a build. If any tool does not, the phase stops and names the ignorePatterns line the operator must add. Loss accepted: a possible stop in phase-03 rather than a workaround.
- The acceptance pair covers the store's pure checks only: exact texts, the factory exception, verified-against, proven and drift. These are the requirements the spec states as input/output rules. The site build checks, the page rendering and the preview check are tested in-phase, because their shape is the build's design, not the spec's surface. Loss accepted: those guarantees are not frozen before their code exists.

## Arbitrated questions

### q-compare-checks — The phax.run-page checks (no "proven" §5.8, "verified code" without its checks §5.7, rejected names §5.24): do they read the full text of the moved comparison pages, or phax.run's own pages plus the comparisons' name places (one-line difference, key distinction, description, composability note) as today?

- own-pages — Full text of phax.run's own pages (home, the three reader pages, Work with us, the /compare index); the comparisons are checked through their name places and composability notes, as positioning does today — abandons: Coverage of a comparison's body: a sentence deep in a comparison that calls phax "a harness" or says "proven" in phax's own voice passes, unless it sits in a name place.
- full-text-quotes-exempt — Full text of every phax.run page, the comparisons included, with quoted material (blockquotes, text in quotation marks, link text and headings naming other tools' concepts) exempted — abandons: An exact, reviewable check: the comparisons quote other vendors ("proven adapters", "agent harness", "Harness engineering") and name a section "The loop and the harness". The exemption becomes a heuristic that judges grammar and needs an allowlist of headings the spec forbids changing.

Recommendation: own-pages — The comparisons describe other tools in their own words and quote them, and the spec forbids changing their titles and axes. A string check over their full text either fails on those quotes or needs a heuristic exemption, which is the kind of judging grammar that q-factory-exception rejected. The places where a comparison speaks for phax (one-line difference, key distinction, description, composability note) are already checked, and ac-rejected's edited comparison is caught there.

Decision: own-pages — by operator (Rémy Loubradou), 2026-12-08
Why: Decided by the operator on 2026-12-08. Advocate: The strongest case for full-text-quotes-exempt: a sentence deep in a comparison that calls phax a harness or says proven in phax's own voice would slip past the name-place checks, and only a full-text check over every phax.run page would catch it. Principles: C1, C2. Reversibility: cheap. Revised: none. Phase: phase-04.

## Decision log

- 2026-12-08 q-compare-checks decided own-pages — operator (Rémy Loubradou)

---

## phase-01 — Acceptance tests for the positioning store's new checks {#phase-01-store-acceptance}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief makes claude-opus-5-5 this plan's default, and freezing a check's surface before its code exists is design work a frozen test cannot recover from.
**Acceptance phase:** passed by phase-02
**Acceptance test files:** `tests/unit/site/positioningMarketing.test.ts`

Freeze, as failing acceptance tests, what the positioning store must say and refuse once phax has two names. The tests pin the title and both pitches word for word, the exact-string factory exception, a "verified code" that names no checks, the word "proven", and a place that drifts from its text. phase-02 then implements them unchanged.

### Detailed instructions

- Read `site/build/positioning.ts`, `tests/unit/site/positioning.test.ts` and `tests/unit/site/positioningRepository.test.ts` first. The new tests call the store's exported pure functions only, never its private helpers.
- In `site/build/positioning.ts`, add the stubs the tests compile against, without implementing behaviour: (a) `export const TITLE = "Build your software factory with phax.";`. (b) `export interface PageText { readonly label: string; readonly paragraphs: ReadonlyArray<string> }`, the text of one page or place, paragraph by paragraph. (c) `export function checkVerifiedAgainst(pages: ReadonlyArray<PageText>): ReadonlyArray<string>` and `export function checkProven(pages: ReadonlyArray<PageText>): ReadonlyArray<string>`, each with a body that throws `new Error("not implemented: <name>")`. (d) Widen `Reader` to `"person" | "agent" | "name" | "title"` and add `title: TITLE` to the `PITCHES` record so it still typechecks. Leave `PERSON_PITCH`, `AGENT_PITCH`, `checkRejectedNames` and `checkPitches` as they are.
- Create `tests/unit/site/positioningMarketing.test.ts`. Every test in it is `it.fails(...)` (Vitest's expected-failure marker, which the acceptance provider requires). Put no `skip`, `todo`, `only`, `skipIf` or `runIf` on any test or `describe`. Copy the spec's literal texts into the test file as constants; do not import them from the store, because the store's values are what the tests judge.
- Test 1 (ac-person-places): `TITLE` equals "Build your software factory with phax." and `PERSON_PITCH` equals the spec's person pitch, word for word: "phax is the backbone of your software factory: it drives your AI coding agents (Claude Code, OpenAI Codex, Mistral Vibe) phase by phase through your project's own checks. You approve the plan, it ships verified code, and you keep the whole memory. Every phase passed your gates, every file is accounted for, every finding has a fate: facts, not claims."
- Test 2 (ac-agent-pitch): `AGENT_PITCH` equals "phax is verified delegation for AI coding agents: delegate a change to a coding agent and get results you can verify." and does not contain "another".
- Test 3 (ac-verified-against): `checkVerifiedAgainst([{ label: "phax.run /developers", paragraphs: ["Acme Widgets ships verified code every week."] }])` returns exactly one finding, and that finding contains both "phax.run /developers" and "Acme Widgets ships verified code every week.". In the same test, a page whose only paragraph is the literal person pitch returns `[]`, and so does a paragraph "Acme Widgets ships verified code: every phase passed your gates.".
- Test 4 (ac-no-proven): `checkProven` on `{ label: "phax.run /tech-leads", paragraphs: ["Acme Widgets runs proven code."] }` returns one finding containing "phax.run /tech-leads" and "proven". The literal person pitch returns `[]`, and "Provenance stays in the repository." returns `[]` (a whole word only).
- Test 5 (ac-rejected): `checkRejectedNames` returns `[]` for a place whose text is the literal title, and for one whose text is the literal person pitch. It returns one finding containing the label and "software factory" for `{ label: "phax.run /developers", reader: "name", text: "phax is a software factory for Acme Widgets." }`. It returns one finding containing the label and "harness" for `{ label: "docs/comparisons/spec-kit-vs-phax.md", reader: "name", text: "phax is a harness for verified delegation." }`. A text holding the title plus "phax is a software factory" returns exactly one finding: the exception covers the exact texts only.
- Test 6 (ac-drift): `checkPitches` returns one finding containing "package.json" for `{ label: "package.json", reader: "person", text: <the old person pitch "phax is verified delegation for AI coding agents: hand work to Claude Code, OpenAI Codex or Mistral Vibe and get back facts, not claims. Every phase passed your checks, every file is accounted for, every finding has a fate, and the history stays in Git."> }`. It returns one finding containing "phax.run home" for `{ label: "phax.run home", reader: "title", text: "Build your factory with phax." }`. It returns `[]` for the person place carrying the literal new person pitch together with the title place carrying the literal title.
- Run `pnpm test:unit` and confirm that every one of the six tests fails on its own: each must fail on an assertion or on the stub's not-implemented error, never on a missing import or a type error. A test that would pass today must be rewritten so that it judges something the current store does not do. Then run `pnpm test:type`, `pnpm lint` and `pnpm knip`: the stubs are exported and used by the test, so knip must stay clean.
- Do not change any place (README, package.json, CLI summary, skill), any other test, or any check's behaviour in this phase.

### Planned files to create

- `tests/unit/site/positioningMarketing.test.ts`

### Planned files to edit

- `site/build/positioning.ts`

### Optional files that may be edited

- (none)

### Boundary contracts

Producer: `site/build/positioning.ts`, the store. Consumers: the repository checks in `tests/unit/site/positioningRepository.test.ts`, and later the phax.run generator. The contract frozen here is the store's exported pure surface: `TITLE`, `PERSON_PITCH` and `AGENT_PITCH` as exact strings; `PageText { label, paragraphs }`; `checkVerifiedAgainst`, `checkProven`, `checkRejectedNames` and `checkPitches`, each returning `✗ …` findings that name the label and the offending word or paragraph. The exact wording of a finding is free, as long as it contains the label and the offending text.

### Test strategy

- the store holds the title and the person pitch word for word — small · example · the spec's literal texts · acceptance · ac-person-places
- the store's agent pitch is the reworded one, without "another" — small · example · the spec's literal agent pitch · acceptance · ac-agent-pitch
- "verified code" in a paragraph naming neither your project's own checks nor your gates is a finding naming the page and the paragraph — small · example · expected findings for the Acme paragraph, none for the person pitch · acceptance · ac-verified-against
- the whole word "proven" is a finding naming the page — small · boundary · finding for "proven", none for "Provenance" or the pitch · acceptance · ac-no-proven
- software factory passes only inside the title and the person pitch, and harness never passes — small · example · expected findings naming label and word · acceptance · ac-rejected
- a person place or the phax.run home heading that drifts from its text is a finding naming the place — small · example · finding naming package.json, then phax.run home · acceptance · ac-drift

### Implementation order

1. Add the stubs and the widened Reader type to site/build/positioning.ts.
2. Write the six it.fails tests in tests/unit/site/positioningMarketing.test.ts.
3. Run the unit tests and confirm that each test fails for the reason it states.

### Excluded scope

- Implementing any check or changing any pitch string (phase-02).
- Editing any place that carries a pitch (phase-02).
- Tests of the claims, the reader pages or the built sites (in-phase in later phases).

### Verification

With the six `.fails` markers in place, the unit tests are green. Removing any one marker turns its test red, through an assertion or the stub's not-implemented error, never through a missing module or type.

### Expected handoff content

The exact exported names and signatures added to `site/build/positioning.ts` (`TITLE`, `PageText`, `checkVerifiedAgainst`, `checkProven`, the `title` reader), the path `tests/unit/site/positioningMarketing.test.ts` and, per test, the reason it fails today. Any deviation from the planned files, with the reason.

### Commit subject

`test(site): freeze the two-name positioning checks as acceptance tests`

### Commit body

Add acceptance tests, marked .fails, for the store's new rules: the title and the person and agent pitches word for word, software factory allowed only inside the title and the person pitch, "verified code" required to name your checks or your gates, no "proven", and a drifting place named. The store gains the title and stubs for the two new checks, so the tests fail on their assertions until the next phase implements them.

---

## phase-02 — Two names in the positioning store and every compared place {#phase-02-two-names}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief makes claude-opus-5-5 this plan's default. The phase must pass frozen acceptance tests and keep many generated places in step, at the default effort.

Make phax say the new texts everywhere it says what it is. The store carries the title, the new person pitch and the reworded agent pitch, with the exact factory exception and the "verified code" and "proven" checks. Every place compared today (README opening, both package descriptions, `phax --help` and its generated twins, context7.json, the phax-cli skill, the agent page) carries the new text, and the acceptance tests of phase-01 pass unchanged.

### Detailed instructions

- Remove every `.fails` marker from `tests/unit/site/positioningMarketing.test.ts`. That is the only change allowed to that file.
- In `site/build/positioning.ts`: set `PERSON_PITCH` and `AGENT_PITCH` to the spec's §4 texts word for word. Add `FACTORY_EXCEPTIONS = [TITLE, PERSON_PITCH]`. Make `checkRejectedNames` remove every exact occurrence of an exception text from a place's text before matching `REJECTED_PATTERN`, so "phax is a software factory" anywhere else still fails, the exception texts included. Implement `checkVerifiedAgainst`: a paragraph matching /\bverified\s+code\b/i that contains neither "your project's own checks" nor "your gates" (case-insensitive, whitespace-normalised) gives `✗ <label>: says "verified code" without naming your project's own checks or your gates: "<paragraph>"`. Implement `checkProven`: /\bproven\b/i gives `✗ <label>: says "proven"`. Update the file's header comment to the new places.
- Widen `ClaimOf` with `` `overview ${string}` `` and `` `reader ${string}` ``, for the phax.run claims phase-04 adds. Replace the person pitch's claims with the spec's §6 list: "drives your AI coding agents (Claude Code, OpenAI Codex, Mistral Vibe)" → /guide/providers-and-security; "phase by phase through your project's own checks" → /guide/run; "You approve the plan" → `phax artifact approve`; "you keep the whole memory" → /guide/records; "Every phase passed your gates" → /guide/run; "every file is accounted for" → /guide/concepts; "every finding has a fate" → /guide/findings. Keep the agent pitch, agent detail and HOME_FEATURES claims (HOME_FEATURES leaves in phase-05).
- Make `readmeOpening` (positioning.ts) and `readmeDescription` (`site/build/generate.ts`) skip a first non-badge paragraph whose plain text equals `TITLE`. Phase-07 puts the bold title line first in README.md, and the opening and the docs meta description must stay the person pitch.
- Replace the person pitch, word for word, in: README.md's opening paragraph (line 7; nothing else in README changes here), the `description` of `package.json` and of `npm/package.json`.
- Replace the agent pitch in: the program summary in `src/cli/definitions/program.ts` (the only src/ change of this plan); `context7.json`'s description; the first paragraph under "What phax is" in `.claude/skills/phax-cli/SKILL.md`; the opening paragraph of `docs/delegating.md`. In the skill's frontmatter description, change "delegate a change to another coding agent" to "delegate a change to a coding agent" and keep its "Use when" sentence. Then regenerate, never hand-edit: `pnpm gen:usage-spec` for `phax.usage.kdl`, `pnpm docs:cli` for `docs/cli/reference.md`, and the root-help fixture `tests/fixtures/help/phax-root-help.txt` as the stdout of `pnpm exec tsx <repo>/src/cli/main.ts --help`, run from a fresh temporary directory with COLUMNS=80, as `tests/integration/rootHelp.test.ts` describes. Check that each line of the paragraph under `Usage:` is at most 80 columns.
- Search the repository for the old agent pitch ("another coding agent") and the old person pitch outside docs/specs, docs/plans, docs/briefs, docs/releases and docs/research. Every remaining hit in a place the checks compare must be updated; report any other hit in the handoff without changing it.
- In `tests/unit/site/positioningRepository.test.ts`: drop the "home tagline" person place (the docs home tagline is no longer a place); keep README.md, package.json, npm/package.json and the docs "site description". Run `checkName` over the agent and name places only, not the person places. Run `checkVerifiedAgainst` and `checkProven` over the person places (one paragraph each). Run the skill-description test for "delegate a change to a coding agent" and the absence of "another coding agent". Make the claims check include a case where a `reader delegation` claim "an inbox of finished delegations" with proof `phax inbox`, and the same claim with route /guide/inbox, are each a finding naming the claim and the missing command or route.
- Update `tests/unit/site/positioning.test.ts` where it pins the old store: only the agent pitch names verified delegation now; the person pitch does not have to.
- The docs home still shows `PERSON_PITCH` as its tagline (now the new text) until phase-05 removes it; that is expected.

### Planned files to create

- (none)

### Planned files to edit

- `tests/unit/site/positioningMarketing.test.ts`
- `site/build/positioning.ts`
- `site/build/generate.ts`
- `README.md`
- `package.json`
- `npm/package.json`
- `src/cli/definitions/program.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`
- `tests/fixtures/help/phax-root-help.txt`
- `context7.json`
- `.claude/skills/phax-cli/SKILL.md`
- `docs/delegating.md`
- `tests/unit/site/positioningRepository.test.ts`
- `tests/unit/site/positioning.test.ts`

### Optional files that may be edited

- `tests/unit/site/generate.test.ts`
- `tests/unit/site/llms.test.ts`

### Boundary contracts

Producer: the store (`site/build/positioning.ts`). Consumers: `site/pages.ts`, `site/build/llms.ts`, the repository test and, from phase-03 on, the phax.run generator. They read `TITLE`, `PERSON_PITCH`, `AGENT_PITCH`, `FACTORY_EXCEPTIONS` and `CLAIMS`, and the checks that return `✗` findings. Producer: the CLI program summary. Consumers: the generated usage spec, the CLI reference and the root-help fixture, regenerated from it, never edited by hand.

### Test strategy

- every person place carries the new person pitch word for word, the docs meta description included — small · example · checkPitches over the real files returns no finding · in-phase · ac-person-places
- every agent place, the help paragraph wrapped at 80 columns included, carries the reworded agent pitch — small · example · checkPitches and the fixture paragraph joined by spaces · in-phase · ac-agent-pitch
- phax --help prints the regenerated root help byte for byte — medium · smoke · tests/fixtures/help/phax-root-help.txt · in-phase · ac-agent-pitch
- the agent detail stays right under the pitch in the skill and on the agent page, and out of the help and llms.txt — small · example · AGENT_DETAIL item for item · in-phase · ac-agent-detail
- the phax-cli description names verified delegation, delegates to a coding agent, keeps Use when and drops another — small · example · the description's text · in-phase · ac-skill-description
- every agent and name place says verified delegation, and no person place is required to — small · example · checkName over agent and name places returns no finding · in-phase · ac-name
- every claim of both pitches and the agent detail names a shipped route or command and is said by its text — small · example · checkClaims against builtRoutes and commandPaths · in-phase · ac-claims-proof
- a reader claim proven by phax inbox or /guide/inbox is a finding naming the claim and the missing proof — small · example · expected finding text · in-phase · ac-claims-unshipped
- the README opening and the docs description skip a leading title paragraph — small · example · a README fixture with and without the bold title · in-phase

### Implementation order

1. Implement the store: texts, exception, the two checks, claims, readers that skip the title.
2. Remove the .fails markers and run the acceptance tests.
3. Move the strings into README, both package.json files, context7.json, the skill and the agent page.
4. Change the program summary, then regenerate the usage spec, the CLI reference and the help fixture.
5. Update the repository and store tests.

### Excluded scope

- The README's bold title line, its comparisons sentence and its Site link (phase-07).
- Removing HOME_FEATURES or the docs home's tagline and cards (phase-05).
- Any phax.run page or build (phase-03 and phase-04).
- Any other src/ file than src/cli/definitions/program.ts.

### Verification

The six acceptance tests pass with their markers removed and their bodies unchanged. The root-help integration test passes on the regenerated fixture. A search for "another coding agent" finds no hit in any compared place.

### Expected handoff content

The store's new exports and their semantics (`FACTORY_EXCEPTIONS`, `checkVerifiedAgainst`, `checkProven`, the widened `ClaimOf`), the list of places changed, the exact commands used to regenerate the usage spec, the CLI reference and the help fixture, any old-pitch hits left outside the compared places, and any deviation from the planned files, with the reason.

### Commit subject

`feat(site): give phax two names, the title and person pitch for people, verified delegation for delegators`

### Commit body

The positioning store now holds the title "Build your software factory with phax.", the new person pitch and the agent pitch without "another". software factory is allowed only inside the title and the person pitch. "verified code" must name your project's own checks or your gates, and "proven" is refused. README, both package descriptions, the CLI summary (with the usage spec, the CLI reference and the help fixture regenerated), context7.json, the phax-cli skill and the agent page carry the new texts. The person pitch's claims name their new proofs.

---

## phase-03 — Build phax.run beside the docs under pnpm site:build {#phase-03-www-build}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief makes claude-opus-5-5 this plan's default. A second site build beside the docs, under protected tooling configs, is a design the repository does not show yet.

Make `pnpm site:build` build a second site, phax.run, from a second Rspress configuration that shares the theme and the positioning store. The build fails when a phax.run page holds a form, loads something from another origin, makes a tracking call, or links into a docs.phax.run route or anchor the docs site does not build.

### Detailed instructions

- Read `site/build/site.ts`, `site/build/generate.ts`, `site/build/postbuild.ts`, `site/build/og.ts`, `site/rspress.config.ts` and `site/theme/index.tsx` first. Reuse their helpers (frontmatter, `writeGeneratedSite`, `readBuiltSite`, `remoteLoads`, `metaContent`, `canonicalHrefs`, `socialHead`) rather than copying them; parametrise a helper by origin or label where it is hard-wired to docs.phax.run.
- Create `site/www/pages.ts`, the phax.run page map, typed by a small interface in `site/build/www.ts`. In this phase it holds the home only: route `/`, title from `TITLE`, the tagline "The golden path, just facts." and the person pitch from the store. Phase-04 adds the other pages, the comparisons and the home's full surface.
- Create `site/build/www.ts`, pure and with no I/O except in the functions explicitly named as readers. It holds: (a) `generateWww(input)`, which renders the phax.run page map and the store into generated files (Markdown with frontmatter plus a `site.json` of routes and heading ids, like the docs generator's). (b) `WWW_ORIGIN = "https://phax.run"`. (c) `checkNoCollection(built)`: a finding `✗ site/www/doc_build/<path>: <element>` for every `<form>`, every script, stylesheet or other resource loaded from another origin (reuse `remoteLoads`), and every analytics or tracking call (`navigator.sendBeacon`, `gtag(`, `XMLHttpRequest` or `fetch` to an absolute other-origin URL). (d) `checkDocsLinks(wwwLinks, docsSite)`: every link on a phax.run page to `https://docs.phax.run/<path>[#anchor]` must name a route the docs site.json lists (or a file present in `site/doc_build`, such as `/llms.txt`), and its anchor must be one of that route's heading ids. A finding names the phax.run page and the link.
- Create `site/build/www-rspress.config.ts`: root `site/generated/www/docs`, outDir `site/www/doc_build`, themeDir `site/theme`, `description: PERSON_PITCH`, siteOrigin `WWW_ORIGIN`, the social head with phax.run's page URLs and the unchanged `OG_IMAGE_ALT`, clean URLs, local search off or on as fits, and no llms.txt (a non-goal). The config must load no remote resource.
- Edit `site/build/site.ts` so that `build` (1) generates and builds the docs as today, (2) generates phax.run into `site/generated/www/` (after the docs generation, so the docs writer cannot clear it), (3) runs Rspress with the www config, and (4) runs the docs post-build checks plus `checkBuiltSite` (parametrised with phax.run's origin and label, and with the release-label requirement dropped or kept as phax.run's layout allows), `checkNoCollection` and `checkDocsLinks` against the docs `site.json` and `site/doc_build`. Every finding fails the build. `dev` and `preview` keep serving the docs; add `www` variants only if trivial.
- Copy the public assets the phax.run pages need (logo, favicon, og card) into phax.run's public directory from `site/public` through the generator, as the docs build does.
- Add `site/www/doc_build/` to `.gitignore`. After running `pnpm site:build`, run `pnpm lint`, `pnpm format:check`, `pnpm knip` and `pnpm test:type`, and confirm that none of them reads `site/www/doc_build/`. If one does, stop and report in the handoff the exact ignorePatterns line the operator must add to the protected file. Do not work around it.
- Every new module must be reachable from knip's entries (`site/build/*.ts`, `site/pages.ts`, `site/theme/index.tsx`) without editing knip.json. `site/www/pages.ts` is reached through `site/build/www.ts`.
- Create `tests/unit/site/www.test.ts` with small tests of `generateWww` and both checks. Use made-up names only (Acme Widgets, tracker.example.test): a page given a `<form>`, a page given `<script src="https://tracker.example.test/t.js">`, a page with `navigator.sendBeacon("https://tracker.example.test/c")`, a link to https://docs.phax.run/guide/findings-old, and a link to an anchor the docs route lacks. Each gives a finding naming the page and the element or link; the clean cases give none.

### Planned files to create

- `site/www/pages.ts`
- `site/build/www.ts`
- `site/build/www-rspress.config.ts`
- `tests/unit/site/www.test.ts`

### Planned files to edit

- `site/build/site.ts`
- `site/build/postbuild.ts`
- `site/build/og.ts`
- `.gitignore`

### Optional files that may be edited

- `site/build/generate.ts`
- `site/build/links.ts`
- `site/build/discovery.ts`
- `site/build/pageMap.ts`
- `site/theme/index.tsx`
- `site/rspress.config.ts`
- `tests/unit/site/postbuild.test.ts`
- `tests/unit/site/og.test.ts`
- `tests/unit/site/generate.test.ts`

### Boundary contracts

Consumer: the release workflow's Gate step, protected and unchanged, which runs `pnpm site:build` and needs it to build both sites and fail on any finding. Producer: `site/build/site.ts`. Consumer: phase-04's pages and phase-06's deploy steps. Producer: `site/build/www.ts` (the `generateWww` input shape, `WWW_ORIGIN`, `checkNoCollection`, `checkDocsLinks`) and `site/www/pages.ts` (the page map). The output directory `site/www/doc_build` is what the future `phax-www` Worker serves.

### Test strategy

- a phax.run page with a form, an other-origin script or a tracking call fails the build naming the page and the element, and the clean build has none — small · example · expected findings over Acme fixtures · in-phase · ac-no-collection
- a phax.run link to a docs route or anchor the docs site does not build is a finding naming the page and the link — small · example · a docs site.json fixture of routes and heading ids · in-phase · ac-cross-links
- pnpm site:build builds both sites and the phax.run home carries the person pitch as its meta description — medium · smoke · site/www/doc_build/index.html meta description equals PERSON_PITCH · in-phase · ac-person-places
- the phax.run generator renders the home from the store and lists its routes — small · example · expected generated files and site.json · in-phase

### Implementation order

1. Write the page map type and site/www/pages.ts.
2. Write generateWww and the two checks with their unit tests.
3. Write the www Rspress config.
4. Wire site/build/site.ts to generate, build and check both sites.
5. Add the gitignore line and confirm that the tools skip the output.

### Excluded scope

- The reader pages, Work with us, the comparisons and the home's overviews, install command, live run and video (phase-04).
- Any change to the docs home or the docs page map (phase-05).
- The Worker config, the deploy guard and the preview check for phax.run (phase-06).
- Any edit to knip.json, .oxlintrc.json, .oxfmtrc.json or tsconfig*.json.

### Verification

`pnpm site:build` writes both `site/doc_build` and `site/www/doc_build` and exits 0. Adding a `<form>` to the generated phax.run home by a test fixture makes the check name it. `git status` after a build shows no file under `site/www/doc_build`.

### Expected handoff content

The page-map interface and its module, the exact signatures of `generateWww`, `checkNoCollection` and `checkDocsLinks`, the generated and output directories, how the theme tells the phax.run home apart, whether every tool skips `site/www/doc_build/` (or the exact protected-file change needed), and any deviation from the planned files, with the reason.

### Commit subject

`feat(site): build phax.run beside the docs under pnpm site:build`

### Commit body

pnpm site:build now also generates and builds phax.run from a second Rspress configuration that shares the theme and the positioning store, into site/www/doc_build. Its post-build checks fail the build on a form, a resource loaded from another origin, a tracking call, or a link into a docs.phax.run route or anchor the docs site does not build. The phax.run home carries the person pitch as its meta description.

---

## phase-04 — phax.run pages: home, reader pages, Work with us and the comparisons {#phase-04-www-pages}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief makes claude-opus-5-5 this plan's default. The phase couples claim-checked copy with link rewriting and built checks across both sites.

Fill phax.run with what each reader needs. The home opens on the title, the tagline and the person pitch, with one overview per reader. There are three reader pages whose every claim names its proof, a Work with us page with a mailto link and nothing more, and the thirteen comparisons at their old /compare paths, with links into the docs as absolute docs.phax.run URLs.

### Detailed instructions

- In `site/build/positioning.ts`, add `READERS`, in this order: tech-leads, developers, delegation. Each entry has `key`, `route` (`/tech-leads`, `/developers`, `/delegation`), the overview label ("For technical leads", "For developers", "For delegators"), the overview sentence, the page title and the page's items. Write the copy from the spec's §6 surface. The technical lead's page names approvals and the memory kept in the repository in open, versioned formats; the developer's names a pull request every step of which was checked, and findings with a fate; the delegator's page opens with `AGENT_PITCH` as its first paragraph and links https://docs.phax.run/guide/delegating and https://docs.phax.run/llms.txt. Add one claim per fact, `overview <key>` or `reader <key>`, each naming a route the docs site builds or a command of phax's tree. Start from §6's proofs: `phax artifact approve`, /reference/formats, /guide/records, `phax cost`, /guide/run, /guide/concepts, `phax finding list`, `phax publish-pr`, /guide/delegating. Extend `claimTexts` so that each overview and each reader page's text is what its claims are checked against. Use only made-up names in examples. Say nothing about unshipped features (no phax-do, no inbox). Copy must not say "proven"; "verified code" must name your gates or your project's own checks; no rejected name for phax.
- Add the Work with us page (`/work-with-us`, title "Work with us"). Its body is at most two sentences, saying that the maintainer of phax helps teams set phax up on their own repository (gates, specs and plans, review), with `hey@phax.run` as a link whose href is `mailto:hey@phax.run`. No form.
- Comparisons: move the thirteen /compare `FilePage` entries (route, title, source, description) from `site/pages.ts` into an exported `COMPARISONS` list in `site/www/pages.ts`. Make `site/pages.ts` spread `COMPARISONS` at the same place, so docs.phax.run still renders them until phase-05. Render each one on phax.run at the same route. Rewrite the links in a comparison: a link to a docs source becomes the absolute https://docs.phax.run/<route>[#anchor] of the page that renders it (reuse `site/build/links.ts`, or parametrise it); a link to another comparison stays `/compare/<name>`; a link to a repository file the docs do not render goes to its GitHub blob URL, as the docs build does. The sources under docs/comparisons/ stay unchanged. Add a `/compare` index page listing every comparison with its title and description.
- The home, rendered by a component reached from `site/theme/index.tsx` (for example `site/theme/MarketingHome.tsx`) and chosen by the page's frontmatter, has, in order: the h1 `TITLE`; the tagline "The golden path, just facts." right under it; the person pitch as the next paragraph; the install command `npm install -g @lbdremy/phax` and a "Read the docs" link to https://docs.phax.run; the live run and the tour video, moved from the docs home's components (`LiveRun`, `WatchVideo`, `playback`; reuse them, the docs home keeps them until phase-05); the three overviews in READERS order, each linking its reader page; and a footer row Compare · Work with us · Docs · GitHub. Keep `og:image:alt` equal to `OG_IMAGE_ALT`.
- Built checks in `site/build/www.ts`, run by `site/build/site.ts`, each finding naming the page: the home's h1 is `TITLE`, the first text after it is the tagline, and the next paragraph is the person pitch; the home links exactly three reader routes, in order, each a route phax.run builds; `/delegation`'s first paragraph is `AGENT_PITCH` and it links both docs URLs; `/work-with-us` has the title, at most two sentences of body text and the mailto href; every `/compare/<name>` of `COMPARISONS` is built; `og:image:alt` is `OG_IMAGE_ALT` on the home. Also run `checkVerifiedAgainst`, `checkProven` and `checkRejectedNames` over the text of phax.run's own pages (home, reader pages, Work with us, /compare index). The comparisons stay checked through their name places, unless the operator's answer to q-compare-checks says otherwise; in that case follow the answer.
- In `tests/unit/site/positioningRepository.test.ts`, add the places: a `title` place "phax.run home" read from the phax.run page map's home heading; person places "phax.run home" (the pitch under the tagline) and "phax.run meta description"; and the phax.run own pages as `PageText` for the verified, proven and rejected-name checks. Run every claim, overviews and reader pages included, through `checkClaims`.
- Extend `tests/unit/site/www.test.ts` for the rendering of the home, the reader pages, Work with us, the compare index and the link rewriting of a comparison (a fixture whose `../findings.md` becomes https://docs.phax.run/guide/findings). Extend `tests/unit/site/positioning.test.ts` for READERS' order and the claim coverage of every overview and reader page.

### Planned files to create

- `site/theme/MarketingHome.tsx`

### Planned files to edit

- `site/build/positioning.ts`
- `site/www/pages.ts`
- `site/pages.ts`
- `site/build/www.ts`
- `site/build/site.ts`
- `site/theme/index.tsx`
- `site/theme/home.css`
- `tests/unit/site/www.test.ts`
- `tests/unit/site/positioningRepository.test.ts`
- `tests/unit/site/positioning.test.ts`

### Optional files that may be edited

- `site/build/links.ts`
- `site/build/generate.ts`
- `site/build/pageMap.ts`
- `site/build/og.ts`
- `site/build/postbuild.ts`
- `site/theme/InstallCommand.tsx`
- `site/theme/LiveRun.tsx`
- `site/theme/WatchVideo.tsx`
- `site/theme/playback.tsx`
- `tests/unit/site/links.test.ts`
- `tests/unit/site/pageMap.test.ts`

### Boundary contracts

Producer: the store's `READERS` and their claims. Consumers: the phax.run generator, the built checks and the repository test, all reading the same text. Producer: `COMPARISONS` in `site/www/pages.ts`. Consumers: the phax.run build now; the docs page map until phase-05; the docs redirects (phase-05); phax.run's preview check (phase-06). Its shape is route, title, source and description per comparison.

### Test strategy

- the built phax.run home's heading is the title, the tagline sits right under it and the next paragraph is the person pitch — medium · smoke · the built-home check over site/www/doc_build/index.html · in-phase · ac-home-title
- the home shows exactly three overviews in reader order, each linking a built reader page whose copy names what the spec requires — small · example · READERS order and the rendered page texts · in-phase · ac-reader-pages
- the delegation page opens with the agent pitch and links the docs agent page and llms.txt — small · example · AGENT_PITCH and the two URLs · in-phase · ac-delegation-page
- Work with us has its title, at most two sentences and a mailto:hey@phax.run link — small · example · the rendered page · in-phase · ac-work-with-us
- every comparison renders on phax.run at its old /compare path — medium · smoke · COMPARISONS routes against the built pages · in-phase · ac-compare-moved
- a comparison's relative links into the docs become absolute docs.phax.run URLs to built routes — small · example · rewritten link for ../findings.md · in-phase · ac-cross-links
- every overview and reader-page claim names a shipped route or command and is said by its text — small · example · checkClaims against builtRoutes and commandPaths · in-phase · ac-claims-proof
- the phax.run home heading and pitch are places checked word for word — small · example · checkPitches over the title and person places · in-phase · ac-drift
- phax.run's own pages say no proven, no unqualified verified code and no rejected name outside the exception — small · example · the three checks return no finding · in-phase · ac-rejected
- the phax.run home shows the tagline under the title and keeps the open-graph alt text — medium · smoke · built home and og:image:alt equal to OG_IMAGE_ALT · in-phase · ac-tagline

### Implementation order

1. Write READERS and their claims in the store.
2. Move the comparisons into COMPARISONS and spread it in the docs map.
3. Render the reader pages, Work with us, the compare index and the comparisons with rewritten links.
4. Build the marketing home component.
5. Add the built checks and the repository places.

### Excluded scope

- Removing the comparisons, the hero, the tagline or the cards from docs.phax.run, and the redirects (phase-05).
- The phax.run deploy guard, preview check and Worker config (phase-06).
- Any change to the comparison sources' text, titles or axes.

### Verification

`pnpm site:build` builds every phax.run route: /, /tech-leads, /developers, /delegation, /work-with-us, /compare and each /compare/<name>. Pointing a fixture claim at `phax inbox` makes the repository test name it. Changing the home heading in the page map to "Build your factory with phax." makes the drift check name the phax.run home.

### Expected handoff content

The `READERS` shape and each claim's proof, the `COMPARISONS` export and where the docs map spreads it, the marketing home component's path and how it is selected, the built checks added, how the comparisons are judged (per q-compare-checks), and any deviation from the planned files, with the reason.

### Commit subject

`feat(site): give phax.run its home, reader pages, Work with us and the comparisons`

### Commit body

phax.run opens on the title, the tagline and the person pitch, then one overview each for technical leads, developers and delegators. Each reader has a page whose claims name the docs route or phax command that proves them. Work with us shows hey@phax.run as a mailto link with no form. The thirteen comparisons render at their old /compare paths, with links into the docs rewritten to docs.phax.run URLs, and the build checks each of these.

---

## phase-05 — docs.phax.run as contents, with redirects for the old comparison routes {#phase-05-docs-contents}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief makes claude-opus-5-5 this plan's default. The phase changes the docs page map's home and its contents rendering and couples both sites through the redirects check.

Make docs.phax.run the documentation only. Its home opens on its contents, keeps the Quickstart at #quickstart, and shows no pitch, no tagline, no cards and no comparisons. It no longer renders any /compare page and answers 301 to phax.run for each one. The build fails when a phax.run comparison lacks its redirect or a redirect targets a route phax.run does not build, and no other documentation route is lost.

### Detailed instructions

- Before any other edit, write the sorted list of `builtRoutes(pageMap)` as the docs map stands now into `tests/unit/site/fixtures/docs-routes-before-marketing-site.json`, the reference for §5.20.
- In `site/pages.ts`: the `/` entry gets the title "phax documentation" and no `home` hero. It renders a generated contents section, then the README's "Quickstart" section. Omit the README intro (`INTRO`) with the reason "what phax is lives on phax.run". Remove the `COMPARISONS` spread and add one file omission per docs/comparisons/*.md, with the reason "rendered on phax.run".
- The contents section (a new `generated` value on ReadmePage, for example "contents", rendered by `site/build/generate.ts`) groups links as Start (Installation, How phax works, Project setup, Quickstart ↓), Guides and Reference, taken from the page map's routes. It ends with a line linking https://phax.run ("What phax is, for whom, and how it compares → phax.run"). The Quickstart heading keeps the id `quickstart`.
- Generate `/_redirects` into the docs public files from `COMPARISONS`, one line per comparison: `/compare/<name> https://phax.run/compare/<name> 301`. Put the pure functions in `site/build/redirects.ts`: `redirectsFile(comparisons)` and `checkRedirects(redirectLines, wwwRoutes)`. The check gives a finding naming the route for every phax.run `/compare/<name>` route without a redirect, and for every redirect whose target is not a route phax.run builds. Run it from `site/build/site.ts` against the built `site/doc_build/_redirects` and phax.run's site.json.
- Remove HOME_FEATURES and their `home feature …` claims from the store, together with any `Home`, `HomeFeature` or `homeFrontmatter` code the docs no longer uses. Remove the docs branch of the theme's home layout, and the docs-home tagline and features. Keep the live run and the video components, which phax.run's home now uses. knip must find no unused export or file afterwards.
- A docs page that links a comparison source must link https://phax.run/compare/<name>. Extend the link rewriting so that this holds, or fix the link at its source if it is a docs page (not a comparison).
- In `tests/unit/site/positioningRepository.test.ts`, read the name places' /compare descriptions from `COMPARISONS` in phax.run's page map. Replace the "home page" tests (docs text and four moments) with: the docs home shows no tagline, and `OG_IMAGE_ALT` is unchanged. Update `tests/unit/site/positioning.test.ts`, `tests/unit/site/pageMap.test.ts` and `tests/unit/site/generate.test.ts` where they pin the old docs home.
- Add `tests/unit/site/redirects.test.ts`: the file for the real `COMPARISONS`; a missing redirect for a made-up `/compare/acme-vs-phax` page phax.run builds; and a redirect to `/compare/acme-vs-phax`, which phax.run does not build. Each gives a finding naming the route. Also add a docs-route test: every route of the fixture list is in the changed docs map's built routes, except /compare/* routes, each of which has its redirect line.

### Planned files to create

- `tests/unit/site/fixtures/docs-routes-before-marketing-site.json`
- `site/build/redirects.ts`
- `tests/unit/site/redirects.test.ts`

### Planned files to edit

- `site/pages.ts`
- `site/build/generate.ts`
- `site/build/pageMap.ts`
- `site/build/positioning.ts`
- `site/build/site.ts`
- `site/theme/index.tsx`
- `tests/unit/site/positioningRepository.test.ts`
- `tests/unit/site/positioning.test.ts`
- `tests/unit/site/pageMap.test.ts`
- `tests/unit/site/generate.test.ts`

### Optional files that may be edited

- `site/build/links.ts`
- `site/build/postbuild.ts`
- `site/build/www.ts`
- `site/www/pages.ts`
- `site/theme/home.css`
- `site/theme/MarketingHome.tsx`
- `site/rspress.config.ts`
- `tests/unit/site/links.test.ts`
- `tests/unit/site/postbuild.test.ts`
- `tests/unit/site/www.test.ts`

### Boundary contracts

Producer: `COMPARISONS` (phax.run's page map). Consumers: the docs `_redirects` generator and the completeness check in `site/build/redirects.ts`. Consumer: the `phax-docs` Worker's static assets, which serve `_redirects` as 301s with no script. Consumer: inbound links to docs.phax.run/#quickstart, which need the Quickstart heading id `quickstart` on the docs home.

### Test strategy

- the docs home shows the start, guides and reference contents and a phax.run link, and no cards, no comparison link, no pitch, with a Quickstart heading id quickstart — medium · smoke · the built site/doc_build/index.html · in-phase · ac-docs-home
- the docs home does not show the tagline while the open-graph alt text stays — small · example · generated home page and OG_IMAGE_ALT · in-phase · ac-tagline
- docs.phax.run renders no /compare page and redirects each one with 301 to the same phax.run path — small · example · the generated _redirects lines for COMPARISONS · in-phase · ac-compare-moved
- a phax.run comparison with no redirect, or a redirect to a route phax.run does not build, fails the build naming the route — small · example · expected findings for acme-vs-phax · in-phase · ac-redirects-complete
- every docs route built before the change is still built, except /compare/* routes, which each redirect — small · table · the frozen route list fixture · in-phase · ac-no-doc-cut
- each comparison's page description, read from phax.run's page map, still names verified delegation — small · example · checkName over the name places · in-phase · ac-name

### Implementation order

1. Freeze the current docs routes into the fixture.
2. Write the redirects module and its tests.
3. Change the docs page map, the generator's contents section and the home.
4. Remove HOME_FEATURES, the docs home's hero and its theme branch.
5. Point the name places at phax.run's map and update the tests.

### Excluded scope

- phax.run's Worker config, deploy guard and preview check, and docs/release.md (phase-06).
- The README's title line and comparisons sentence (phase-07).
- Redirecting any fragment other than #quickstart (a non-goal).

### Verification

`pnpm site:build` writes `site/doc_build/_redirects` with one 301 line per comparison and no `/compare` page under `site/doc_build`. Removing one line from the generated file in a test makes the check name that route.

### Expected handoff content

The path and signatures of `site/build/redirects.ts`, the fixture's path and route count, the new `generated` value of the docs home, what was removed from the store and the theme, how docs pages now link the comparisons, and any deviation from the planned files, with the reason.

### Commit subject

`feat(site): make docs.phax.run the contents and redirect old comparison routes to phax.run`

### Commit body

The docs home now opens on its contents (start, guides, reference), links phax.run, and keeps the Quickstart at #quickstart. The pitch, the tagline and the four feature cards are gone, and HOME_FEATURES leaves the store. The comparisons are no longer rendered on docs.phax.run. A generated _redirects answers 301 to phax.run for each one, and the build fails when a phax.run comparison has no redirect or a redirect targets a route phax.run does not build. A frozen route list proves that no other docs route was lost.

---

## phase-06 — phax.run deploy guard, preview check and the operator's deploy steps {#phase-06-www-deploy}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium

Give the operator everything needed to deploy phax.run from a release tag: a Worker config named `phax-www`, a deploy guard that refuses Git LFS pointers, and a preview check that passes only when the uploaded preview shows the title and serves every comparison and Work with us, then hands the version id on. The operator also gets the exact steps, with the one-time setup, in docs/release.md.

### Detailed instructions

- Create `site/www/wrangler.jsonc` with the spec's normative config, with a comment like `site/wrangler.jsonc`'s: `name` `phax-www`, `compatibility_date` `2026-09-25`, assets directory `./doc_build` with `not_found_handling` `404-page`, `preview_urls` true, and the `$schema` path relative to `site/www/`.
- Create `site/build/www-deploy-guard.ts`: it reuses `guardLfsPointers` from `site/build/deploy-guard.ts` on `site/www/doc_build` and exits 1 naming the first pointer. It does no schema-URL check (that stays docs-only), reads no credential and uploads nothing.
- Create `site/build/www-preview-check.ts`, modelled on `site/build/preview-check.ts`, and reuse its exported `readUpload` and `Fetch`. Export a pure `checkWwwPreview({ fetch, sleep, previewUrl, attempts? })` that probes, with retries, the preview's `/` (200, and the body contains `TITLE`), every `/compare/<name>` of `COMPARISONS` and `/work-with-us`, each answering 200. It returns the last failure naming the URL path, or undefined. Export a `runWwwPreviewCheck({ argv, readFile, fetch, sleep, appendOutput, env })` (or an equivalent injectable entry) returning the exit code. It writes `version-id=<id>` through `appendOutput` only on success, and nothing on failure. `main` wires it to the real process, as preview-check.ts does. Usage: `--upload-output <file> --tag vX.Y.Z`.
- Create `tests/unit/site/wwwPreviewCheck.test.ts` with a fake fetch: given wrangler upload output naming a version and a preview URL, a preview that serves the home with the title but answers 404 for `/compare/spec-kit-vs-phax` makes the check exit 1, naming `/compare/spec-kit-vs-phax`, with no version id written; a preview serving every route exits 0 and writes `version-id`. Create `tests/unit/site/wwwDeployGuard.test.ts`: a temporary build directory holding an LFS pointer is refused by name, and a clean one passes.
- In `docs/release.md`: extend the one-time setup under Prerequisites with a phax.run subsection, stated as by hand: create the `phax-www` Worker, attach phax.run to it in Cloudflare, confirm that the existing CLOUDFLARE_API_TOKEN's scope covers a second Worker, set up hey@phax.run's forwarding. Keep the existing docs-site subsection as it is. In the release process, describe the four phax.run steps the operator adds to release.yml after "Verify package versions match tag" and before "Deploy docs: guard". Give each as the exact YAML of the spec's §6, with `<www>` resolved: `pnpm exec tsx site/build/www-deploy-guard.ts`; `pnpm exec wrangler versions upload --config site/www/wrangler.jsonc --preview-alias "${RELEASE_TAG//./-}" --tag "$RELEASE_TAG"` with `WRANGLER_OUTPUT_FILE_PATH` set to `${{ runner.temp }}/wrangler-www-output.ndjson` and both secrets reused; `pnpm exec tsx site/build/www-preview-check.ts --upload-output "$WRANGLER_OUTPUT_FILE_PATH" --tag "$RELEASE_TAG"` with id `www-preview`; `pnpm exec wrangler versions deploy "${VERSION_ID}@100%" --config site/www/wrangler.jsonc --yes` with `VERSION_ID: ${{ steps.www-preview.outputs.version-id }}`. State that the Gate is unchanged (`pnpm site:build` builds both sites) and that the checkout keeps `lfs: true`. In "Redeploying the docs site by hand", add how a tag redeploys phax.run by hand: the same four steps in docs-deploy.yml before its docs steps, or a sibling workflow, which is the operator's choice. State that phax.run is checked at the preview (title, every /compare page, Work with us) and promoted before docs.phax.run deploys, whose old /compare routes now redirect.
- Extend `tests/unit/site/releaseDocs.test.ts`: the phax.run setup names `phax-www`, phax.run, CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID and hey@phax.run; the release process names the four phax.run steps before the docs deploy, and the two script paths and the wrangler path exist in the repository. Keep the existing assertions passing.
- Do not edit .github/workflows/**. The handoff must carry the same four steps verbatim for the pull request description.

### Planned files to create

- `site/www/wrangler.jsonc`
- `site/build/www-deploy-guard.ts`
- `site/build/www-preview-check.ts`
- `tests/unit/site/wwwPreviewCheck.test.ts`
- `tests/unit/site/wwwDeployGuard.test.ts`

### Planned files to edit

- `docs/release.md`
- `tests/unit/site/releaseDocs.test.ts`

### Optional files that may be edited

- `site/build/preview-check.ts`
- `site/build/deploy-guard.ts`

### Boundary contracts

Consumer: the operator's release.yml and the by-hand redeploy workflow (protected, written by the operator). Producer: two scripts with fixed command lines, `site/build/www-deploy-guard.ts` (exit 0 or 1) and `site/build/www-preview-check.ts --upload-output <file> --tag vX.Y.Z` (exit 0 with `version-id=<id>` appended to `$GITHUB_OUTPUT`, or exit 1 naming the failing path). Also the Worker config at `site/www/wrangler.jsonc`, which serves `./doc_build`. The secrets reused are CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.

### Test strategy

- a preview missing /compare/spec-kit-vs-phax fails naming it and writes no version id, and a full preview passes and writes version-id — small · example · exit code, failure text and appended output against a fake fetch · in-phase · ac-preview-check
- the preview check reads the version id and preview URL from wrangler's upload output — small · example · the shared readUpload result · in-phase · ac-preview-check
- the phax.run deploy guard refuses a build holding a Git LFS pointer and passes a clean one — medium · example · the named pointer path in a temporary directory · in-phase
- docs/release.md documents the phax.run one-time setup and its four steps before the docs deploy, naming paths that exist — small · example · the document's sections and the repository's files · in-phase

### Implementation order

1. Write the Worker config.
2. Write the deploy guard and its test.
3. Write the preview check and its test.
4. Document the setup and the steps in docs/release.md and extend its test.

### Excluded scope

- Any edit to .github/workflows/**.
- Creating the Worker, attaching the zone or setting up hey@phax.run's forwarding (the operator's, by hand).
- A schema-URL guard for phax.run (docs-only by the spec).

### Verification

Running the preview check's injectable entry against the fake preview gives exit 1 with the missing path, then exit 0 with `version-id` appended. Running `pnpm exec tsx site/build/www-deploy-guard.ts` after a site build exits 0.

### Expected handoff content

The four release.yml steps verbatim, ready for the pull request description, plus the by-hand redeploy note and the one-time setup list. The two script paths and the wrangler path. The exported functions of the preview check. Any deviation from the planned files, with the reason.

### Commit subject

`feat(site): add phax.run's Worker config, deploy guard and preview check`

### Commit body

site/www/wrangler.jsonc declares the phax-www Worker, which serves site/www/doc_build. www-deploy-guard refuses a build holding a Git LFS pointer. www-preview-check passes an uploaded preview only when its home shows the title and every comparison and Work with us answer 200, then hands the version id to the promote step. docs/release.md gives the operator the one-time phax.run setup and the exact four steps to add before the docs deploy.

---

## phase-07 — README opens on the title and points to phax.run for the comparisons {#phase-07-readme-title}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium

Make the README speak to a person first. After its badges, the bold title, then the person pitch, then a Site · Documentation · npm line, with the author, run, review and keep paragraphs kept. One sentence links https://phax.run/compare instead of twelve per-tool links. Both package descriptions are reviewed against the store a last time.

### Detailed instructions

- In README.md, after the badges: insert `**Build your software factory with phax.**` as its own paragraph before the person pitch (the pitch paragraph is already the new one). Change the links line to `**Site:** [phax.run](https://phax.run) · **Documentation:** [docs.phax.run](https://docs.phax.run) · **npm:** [`@lbdremy/phax`](https://www.npmjs.com/package/@lbdremy/phax)`. Keep the author, run, review and keep paragraphs and the delegation paragraph unchanged. Replace the whole "How phax compares" paragraph with exactly one sentence: "How phax compares with Spec Kit, OpenSpec, Claude Code, Codex and others, axis by axis: [phax.run/compare](https://phax.run/compare)." No other README section changes; the generated PR footer quoting "the golden path, just facts" stays.
- Confirm that `readmeOpening` and the docs description (`readmeDescription`) still read the person pitch, and not the title, now that the title paragraph comes first.
- Review `package.json` and `npm/package.json`: each description is `PERSON_PITCH` word for word (the person-place check already enforces it). Change nothing else in them.
- In `tests/unit/site/positioningRepository.test.ts`, add a README test. Past the badges, the first paragraph is the title in bold (its plain text equals `TITLE` and it is a single strong node) and the second is `PERSON_PITCH`. The paragraphs starting "**Author.**", "**Run.**", "**Review.**" and "**Keep.**" (or however the README labels the four moments; read it first) remain. README.md holds no link to `docs/comparisons/` and exactly one link to https://phax.run/compare.
- Make sure the docs and phax.run builds still pass. The README intro is omitted from docs.phax.run since phase-05, so its new links need no docs route.

### Planned files to create

- (none)

### Planned files to edit

- `README.md`
- `tests/unit/site/positioningRepository.test.ts`

### Optional files that may be edited

- `package.json`
- `npm/package.json`
- `site/build/positioning.ts`
- `site/build/generate.ts`

### Test strategy

- past its badges, the README's first paragraph is the bold title and its second the person pitch, with the four moments kept and one phax.run/compare link instead of per-tool links — small · example · README.md parsed against TITLE and PERSON_PITCH · in-phase · ac-readme
- README, both package descriptions and both meta descriptions still carry the person pitch after the title line — small · example · checkPitches over the person places · in-phase · ac-person-places
- the title in the README and the person pitch in every place pass the rejected-names check through the exception — small · example · checkRejectedNames returns no finding · in-phase · ac-rejected

### Implementation order

1. Edit README.md's opening, links line and comparisons paragraph.
2. Add the README test and rerun the place checks.
3. Review both package descriptions.

### Excluded scope

- Any other README section, the four moments' wording or the PR footer.
- The comparison sources under docs/comparisons/.

### Verification

The README test passes. `pnpm site:build` still builds both sites, and the docs meta description is still the person pitch.

### Expected handoff content

The README's new opening lines and the replaced sentence, confirmation that the opening reader and the docs description skip the title, the package-description review result, and any deviation from the planned files, with the reason.

### Commit subject

`docs(readme): open on the title and link phax.run for the comparisons`

### Commit body

README.md now opens, after its badges, on "Build your software factory with phax." in bold, then the person pitch and a Site · Documentation · npm line. The author, run, review and keep paragraphs stay. The per-tool comparison links give way to one sentence linking phax.run/compare, and a test pins this opening.
