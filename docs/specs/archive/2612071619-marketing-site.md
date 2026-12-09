---
status: Abandoned
date: 2026-12-07
audience: implementation planning with Claude Code
scope: functional behavior and consumption surface
approved:
  date: 2026-12-07
  baseline: 49d7ea4
---
# Marketing site at phax.run: two names, one per reader

## 1. Context

phax has one site, docs.phax.run, built from this repository by `pnpm site:build` (Rspress) and served by the `phax-docs` Cloudflare Worker. The release workflow deploys it from each release tag in four steps (guard, upload to a preview alias, check the preview, promote). `docs-deploy.yml` repeats those steps for a tag by hand. Both workflows are protected: they belong to the operator.

The docs home does two jobs. It sells: "The golden path, just facts.", the person pitch as tagline, the install command, a live run, the tour video and four feature cards (author, run, review, keep). It also documents: the README's intro and Quickstart. Thirteen `/compare/*` pages sit among the guides.

The `positioning` spec (Completed, 2026-11-22) fixed one name, "verified delegation", for every place, and two pitches. The person pitch reads "phax is verified delegation for AI coding agents: hand work to Claude Code, OpenAI Codex or Mistral Vibe and get back facts, not claims. …". The agent pitch reads "phax is verified delegation for AI coding agents: delegate a change to another coding agent and get results you can verify." `site/build/positioning.ts` stores both pitches, the agent detail, the four moments, every claim with its proof (a docs route or a phax command) and the rejected names. `software factory` is among the rejected names, matched anywhere as a whole word. Its two test files run the checks inside `pnpm check:full`.

How this spec revises positioning, requirement by requirement:
- §5.1 One name in every place: replaced. The agent places and the comparison pages keep "verified delegation". The person places carry the title and the new person pitch, which does not say it.
- §5.2 The person pitch in the person places: replaced. The wording is new. The places are the phax.run home, the README's opening, both package.json descriptions and both sites' meta descriptions. The docs home's tagline is no longer a place.
- §5.3 The agent pitch: kept in the same places. Its wording drops "another".
- §5.4 The agent detail under the pitch: kept as is.
- §5.5 The phax-cli skill's description: kept, and its wording follows the agent pitch.
- §5.6 The tagline stays: replaced by q-tagline.
- §5.7 Four moments on the home: retired. The docs home shows no feature cards, and the phax.run home shows one overview per reader.
- §5.8 A page for agents: kept on docs.phax.run (/guide/delegating). phax.run's delegation page links to it.
- §5.9 and §5.10 Claims and their proofs: kept, and extended to every claim phax.run makes.
- §5.11 Drift: kept, over the new place lists.
- §5.12 Rejected names: kept, with one exact exception (q-factory-exception).

The positioning checks change as follows:
- The store gains the title, the new person pitch, the reworded agent pitch, the phax.run reader overviews and reader pages, and their claims. HOME_FEATURES leaves the store.
- The person places become the phax.run home (title, then pitch), the README opening, package.json, npm/package.json, the phax.run meta description and the docs meta description.
- checkName runs over the agent and name places only.
- The name places read each /compare page's description from phax.run's page map.
- REJECTED_NAMES keeps "software factory" and exempts the exact exception texts.
- The claims are checked against the docs site's built routes and phax's command tree, wherever the claim appears.

Ground read:

- `docs/briefs/marketing-site.md` — The operator's direction of 2026-12-07: the title and both pitches word for word, phax.run as the marketing site in this repository, docs.phax.run as documentation only, facts not claims, and the five questions for §9.
- `docs/specs/archive/2611220953-positioning.md` — The spec this one revises: one name in every place, the person and agent pitches, the places per reader, the agent detail, the tagline kept, four moments on the docs home, the agent page, claims with proofs, and the drift and rejected-name checks (§5.1–§5.12).
- `site/build/positioning.ts` — The store: PERSON_PITCH, AGENT_PITCH (still says "another coding agent"), AGENT_DETAIL, HOME_FEATURES (the four moments), CLAIMS with route or command proofs, REJECTED_NAMES (software factory among them, matched as a whole word anywhere), and the checks checkPitches, checkName, checkRejectedNames, checkAgentDetail, checkClaims.
- `tests/unit/site/positioningRepository.test.ts` — Runs the checks against the real files: PERSON_PLACES (README, both package.json, the docs home tagline, the site description), NAME_PLACES (each comparison's one-line difference, key distinction and /compare page description), AGENT_PLACES (llms.txt, docs/delegating.md, phax --help, context7.json, phax.usage.kdl, the phax-cli skill), the docs home's tagline, OG alt text and four moments.
- `tests/unit/site/positioning.test.ts` — Unit tests of the pure checks and readers, and of the store: four moments in order, every claim said by what it backs, both pitches name verified delegation.
- `site/pages.ts` — The docs page map: the home at / renders README's intro and Quickstart with text "The golden path, just facts.", the person pitch as tagline, the install command, the tour video and HOME_FEATURES; thirteen /compare/* file pages from docs/comparisons/.
- `site/rspress.config.ts` — One Rspress config for docs.phax.run: meta description is the person pitch, llms.txt opens with the agent pitch through site/build/llms.ts, no analytics or remote resource.
- `site/theme/index.tsx` — The docs home's components: install command, live run, golden path, tour video, then the README's intro and Quickstart under the features.
- `site/build/site.ts` — pnpm site:build: generate, Rspress build into site/doc_build, then post-build checks (built pages, link anchors, served schemas, llms.txt); every finding fails the build.
- `site/wrangler.jsonc` — The phax-docs Worker: assets only, site/doc_build, 404-page handling, preview URLs on; the custom domain is attached by hand.
- `site/build/deploy-guard.ts` — Refuses a build holding a Git LFS pointer, or one that drops a schema URL docs.phax.run serves.
- `site/build/preview-check.ts` — Reads wrangler's upload output, requires the preview to serve the release's registry schema and a home labelled with the release, hands the version id to promote.
- `.github/workflows/release.yml` — Protected. Gate runs pnpm site:build; then "Deploy docs": guard, upload to a preview alias, check preview, promote, with CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID; checkout uses lfs: true.
- `.github/workflows/docs-deploy.yml` — Protected. Redeploys docs.phax.run from a tag by hand, repeating the four deploy steps verbatim.
- `docs/release.md` — The one-time, by-hand Cloudflare setup of the phax-docs Worker and docs.phax.run, and the release workflow's deploy steps.
- `README.md` — Opens on the current person pitch, then the four moments, the delegation paragraph, and "How phax compares" linking every docs/comparisons/*.md; line 593 shows the generated PR footer "the golden path, just facts".
- `docs/comparisons/spec-kit-vs-phax.md` — Comparison pages link docs pages relatively (../findings.md, ../delegating.md) and each other (./openspec-vs-phax.md).
- `docs/research/market/market.md` — "What stands between phax and its users": nobody searches "verified delegation" yet.

## 2. Problem

The docs home does two jobs, and both suffer. Someone looking for a command has to scroll past a pitch, and someone discovering phax lands in a manual.

One pitch per reader no longer fits, because the readers want different things. A technical lead wants to build a factory and keep its memory. A developer wants a pull request whose every step was checked. Whoever delegates, a person at a terminal or an agent, wants a result it can verify. One home page cannot tell three stories.

"Verified delegation" is exact, but nobody searches for it yet (market research, "What stands between phax and its users"). A person needs words they already know on the first line. The current checks block those words: "software factory" is a rejected name everywhere, and every person place must name verified delegation.

The agent pitch says "another coding agent". That leaves out the person who reads `phax --help`.

Nothing stops the new site from claiming unshipped features. Nothing collects inbound links to the `/compare/*` pages once those pages move.

## 3. Product goal

phax gets a marketing site of its own at phax.run. It is built and deployed from this repository, opens on "Build your software factory with phax." and the person pitch, and speaks to each reader on a page of their own: the technical lead, the developer, and whoever delegates. The comparisons and a short "Work with us" page also live there. docs.phax.run becomes the documentation only and opens on its contents. Each reader gets the name that fits them: the person gets the title and the person pitch, and whoever delegates gets verified delegation. Every claim on either site names the docs route or the phax command that proves it ships, and the same checks fail the build when one does not.

> phax.run may say anything a shipped docs page or phax command proves, in words the reader already knows, and "software factory" always names what the reader builds, never phax.

## 4. Terminology

- **marketing site** — phax.run: the site that speaks to readers about phax. It is built from this repository and served by its own Worker, separate from the docs site.
- **docs site** — docs.phax.run: the documentation only, with guides, reference and release notes, served by the `phax-docs` Worker.
- **title** — The fixed line "Build your software factory with phax.", shown first on the phax.run home and at the README's opening.
- **person pitch** — Fixed word for word: "phax is the backbone of your software factory: it drives your AI coding agents (Claude Code, OpenAI Codex, Mistral Vibe) phase by phase through your project's own checks. You approve the plan, it ships verified code, and you keep the whole memory. Every phase passed your gates, every file is accounted for, every finding has a fate: facts, not claims."
- **agent pitch** — Fixed word for word: "phax is verified delegation for AI coding agents: delegate a change to a coding agent and get results you can verify." It addresses whoever delegates, a person at a terminal or an agent.
- **agent detail** — Unchanged from positioning: the five items under the agent pitch on the docs agent page and in the phax-cli skill's "What phax is" section.
- **reader** — One of exactly three: the technical lead (builds and owns the factory, approves plans, keeps the memory), the developer (wants a pull request whose every step was checked), the delegator (a person at a terminal or an agent that hands a change to phax).
- **reader page** — The phax.run page written for one reader. The phax.run home links each one through a short overview.
- **place** — A spot where phax states what it is, assigned to one reader as in positioning. Person places: the phax.run home (title, then the person pitch), the README's opening, the package.json and npm/package.json descriptions, and the meta descriptions of both sites. Agent places: unchanged from positioning. Name places: the comparison pages' one-line difference, key distinction summary and page description.
- **claim** — One fact a pitch, the agent detail, a reader overview or a reader page asserts, such as "every finding has a fate".
- **proof** — What a claim names to show it ships: a route the docs site builds (for example /guide/findings) or a command in phax's command tree (for example phax finding list).
- **rejected name** — A word that must not name phax: harness, orchestrator, orchestration engine, control plane, software factory.
- **factory exception** — The exact texts in which "software factory" is allowed because it names what the reader builds: the title and, per q-factory-exception, the person pitch. Any other occurrence in a place or on phax.run is a rejected name.
- **old route** — A URL docs.phax.run served before this change that it no longer renders: each /compare/<name> page.

## 5. Functional requirements

### 5.1 The title and the person pitch open phax.run

The phax.run home shall show the title as its heading and the person pitch, word for word, right under it.

### 5.2 The person pitch in the person places

The system shall carry the person pitch, word for word, as the README's opening paragraph after the title, as the description in package.json and npm/package.json, and as the meta description of phax.run and of docs.phax.run.

### 5.3 The agent pitch, reworded, in the agent places

The system shall carry the agent pitch, word for word, in every agent place positioning named: the paragraph under `Usage:` in `phax --help`, the usage spec's about line, the context7.json description, the opening of the phax-cli skill's "What phax is" section, the llms.txt introduction and the opening of the docs agent page.

### 5.4 The agent detail stays under the agent pitch

The system shall keep the agent detail, item for item, right under the agent pitch on the docs agent page and in the phax-cli skill's "What phax is" section, and out of `phax --help` and llms.txt.

### 5.5 The phax-cli skill's description

The phax-cli skill's description shall name verified delegation, say "delegate a change to a coding agent" without "another", and keep its "Use when" sentence.

### 5.6 Verified delegation where the mechanism is named

The system shall state "verified delegation" in every agent place and every name place, the comparison pages included.

### 5.7 Verified says against what

IF a person place or a phax.run page says "verified code" in a paragraph that names neither "your project's own checks" nor "your gates" THEN `pnpm check:full` SHALL fail and name the page and the paragraph.

### 5.8 No "proven"

IF a person place or a phax.run page uses the word "proven" THEN `pnpm check:full` SHALL fail and name the page.

### 5.9 One page per reader

phax.run shall have one reader page for each reader: the technical lead (the factory, approvals, the memory kept in the repository in open, versioned formats), the developer (a pull request every step of which was checked, findings with a fate) and the delegator (verified delegation).

### 5.10 An overview per reader on the home

The phax.run home shall show, under the person pitch, one short overview per reader, each linking to that reader's page.

### 5.11 The delegation page points into the docs

The delegator's page on phax.run shall open with the agent pitch and link https://docs.phax.run/guide/delegating and https://docs.phax.run/llms.txt.

### 5.12 Work with us

phax.run shall have a page titled "Work with us" that says in one or two sentences that the maintainer helps teams set phax up, and shows hey@phax.run as a mailto link.

### 5.13 Nothing collects data

IF the built phax.run contains a form element, a script or stylesheet loaded from another origin, or an analytics or tracking call THEN the site build SHALL fail and name the page and the element.

### 5.14 The comparisons live on phax.run

phax.run shall render every comparison page at the same /compare/<name> path docs.phax.run used, and docs.phax.run shall no longer render any /compare/* page.

### 5.15 Old comparison routes redirect

WHEN a request for an old route /compare/<name> reaches docs.phax.run THE system SHALL answer a permanent (301) redirect to https://phax.run/compare/<name>.

### 5.16 No comparison left without its redirect

IF a comparison page phax.run builds has no redirect from docs.phax.run, or a docs.phax.run redirect targets a phax.run route that phax.run does not build, THEN the site build SHALL fail and name the route.

### 5.17 phax.run links into the docs that exist

IF a link on phax.run points to a docs.phax.run page or anchor that the docs site does not build THEN the site build SHALL fail and name the phax.run page and the link.

### 5.18 The docs home is the contents

The docs.phax.run home shall open on its contents (start, guides, reference) and show neither the person pitch, nor feature cards, nor comparisons.

### 5.19 The home's old section anchor keeps working

The docs.phax.run home shall keep the Quickstart section and its #quickstart anchor, so an inbound link to docs.phax.run/#quickstart still lands on it.

### 5.20 No documentation page is cut

docs.phax.run shall build every route it built before this change, except the /compare/* routes, which redirect.

### 5.21 Every claim names its proof

Every claim in a pitch, in the agent detail, in a reader overview and on a reader page shall name its proof: a route the docs site builds or a command in phax's command tree.

### 5.22 A claim without a shipped proof fails

IF a claim's proof names a docs route that the docs site does not build, or a phax command that the command tree does not have, THEN `pnpm check:full` SHALL fail and name the claim and its proof.

### 5.23 A place that drifts fails

IF a person place, an agent place, or the phax.run home's heading does not carry its pitch or the title word for word THEN `pnpm check:full` SHALL fail and name the place.

### 5.24 No rejected name for phax, one exact exception

IF a place, a phax.run page or a phax-cli skill description uses a rejected name outside the factory exception's exact texts THEN `pnpm check:full` SHALL fail and name the place and the word.

### 5.25 The tagline's place

The system shall show "The golden path, just facts." right under the title on the phax.run home and keep the open-graph alt text "phax — the golden path, just facts", and the docs home shall not show the tagline.

### 5.26 The README's opening

The README shall open, after its badges, with the title, then the person pitch, keep its author, run, review and keep paragraphs, and replace its comparisons paragraph with one sentence linking https://phax.run/compare.

### 5.27 A phax.run preview is checked before it is promoted

WHEN the phax.run preview check runs against an uploaded preview THE system SHALL pass only if the preview's home shows the title and every /compare/<name> page and the "Work with us" page answer 200, and SHALL hand the version id on for promotion.

## 6. Surface

### file: phax.run home — normative

Summary: A person who opens phax.run reads, in words they already know, what they build with phax, then a short overview for each kind of reader.

    Build your software factory with phax.
    The golden path, just facts.

    phax is the backbone of your software factory: it drives your AI coding agents (Claude Code, OpenAI Codex, Mistral Vibe) phase by phase through your project's own checks. You approve the plan, it ships verified code, and you keep the whole memory. Every phase passed your gates, every file is accounted for, every finding has a fate: facts, not claims.

    $ npm install -g @lbdremy/phax        [Read the docs → docs.phax.run]

    For technical leads — Approve every spec and plan, and keep the factory's memory in your repository.  → /tech-leads
    For developers      — A pull request every step of which passed your gates.                          → /developers
    For delegators      — Hand a change to a coding agent and get results you can verify.               → /delegation

    Compare · Work with us · Docs · GitHub

### file: phax.run reader pages — indicative

Summary: Each reader gets a page that tells their own story and names the docs page or command behind each claim.

    /tech-leads   Build your software factory
      Specs and plans with a status and an approval      → phax artifact approve
      The memory stays in your repository, in open,
      versioned formats                                  → /reference/formats
      Each phase's record on phax/records/v1             → /guide/records
      A cost ledger per run                              → phax cost

    /developers   A pull request whose every step was checked
      Nothing moves until your gates pass                → /guide/run
      Every file planned vs. done                        → /guide/concepts
      Every finding has a fate                           → phax finding list
      A pull request that explains itself                → phax publish-pr

    /delegation   Verified delegation
      phax is verified delegation for AI coding agents: delegate a change to a coding agent and get results you can verify.
      How to delegate → https://docs.phax.run/guide/delegating
      For agents      → https://docs.phax.run/llms.txt

### file: phax.run/work-with-us — normative

Summary: A team that wants help setting phax up finds a page titled Work with us and an address to write to, with no form to fill.

    # Work with us

    The maintainer of phax helps teams set it up on their own repository: gates, specs and plans, review.
    Write to hey@phax.run.

    (hey@phax.run is a mailto: link; the page has no form and loads no script from another origin)

### file: phax.run/compare/<name> — normative

Summary: The comparison pages now live on phax.run at the paths they had on the docs site, and their links into the docs still work.

before:

    https://docs.phax.run/compare/spec-kit-vs-phax
      … see [Review findings](../findings.md) …

after:

    https://phax.run/compare/spec-kit-vs-phax
      … see [Review findings](https://docs.phax.run/guide/findings) …

### file: docs.phax.run/_redirects — normative

Summary: An old link to a comparison page on docs.phax.run now lands on the same page on phax.run.

    $ curl -sI https://docs.phax.run/compare/spec-kit-vs-phax
    HTTP/2 301
    location: https://phax.run/compare/spec-kit-vs-phax

    # served by the phax-docs Worker's assets, one line per comparison:
    /compare/spec-kit-vs-phax   https://phax.run/compare/spec-kit-vs-phax   301
    /compare/openspec-vs-phax   https://phax.run/compare/openspec-vs-phax   301
    …

### file: docs.phax.run home — indicative

Summary: Someone opening the docs lands on its contents and the Quickstart, with no sales pitch to scroll past.

before:

    The golden path, just facts.
    phax is verified delegation for AI coding agents: hand work to Claude Code, OpenAI Codex or Mistral Vibe and get back facts, not claims. …
    [live run] [Watch the 26-second tour]
    Author · Run · Review · Keep
    <README intro> <Quickstart>

after:

    phax documentation

    Start       Installation · How phax works · Project setup · Quickstart ↓
    Guides      Writing specs and plans · Running a plan · Reviewing and landing · Run records · Delegating from an agent · …
    Reference   CLI reference · Machine answers · File formats · Exit codes and environment · Model catalog

    What phax is, for whom, and how it compares → phax.run

    ## Quickstart        (#quickstart)
    …

### cli: phax --help — normative

Summary: Running `phax --help` addresses whoever delegates, a person at the terminal included, without saying "another" agent.

before:

    Usage: phax [options] [command]

    phax is verified delegation for AI coding agents: delegate a change to another
    coding agent and get results you can verify.

after:

    Usage: phax [options] [command]

    phax is verified delegation for AI coding agents: delegate a change to a coding
    agent and get results you can verify.

### file: docs.phax.run/llms.txt — normative

Summary: An agent reading llms.txt first gets the agent pitch, now addressed to any delegator.

before:

    # phax

    > phax is verified delegation for AI coding agents: delegate a change to another coding agent and get results you can verify.

after:

    # phax

    > phax is verified delegation for AI coding agents: delegate a change to a coding agent and get results you can verify.

### file: README.md — normative

Summary: The README now opens on the title and the person pitch, and points to phax.run for the comparisons.

before:

    phax is verified delegation for AI coding agents: hand work to Claude Code, OpenAI Codex or Mistral Vibe and get back facts, not claims. Every phase passed your checks, every file is accounted for, every finding has a fate, and the history stays in Git.
    …
    **How phax compares.** Spec-driven tools such as GitHub Spec Kit and OpenSpec … [GitHub Spec Kit vs. phax](docs/comparisons/spec-kit-vs-phax.md) …

after:

    **Build your software factory with phax.**

    phax is the backbone of your software factory: it drives your AI coding agents (Claude Code, OpenAI Codex, Mistral Vibe) phase by phase through your project's own checks. You approve the plan, it ships verified code, and you keep the whole memory. Every phase passed your gates, every file is accounted for, every finding has a fate: facts, not claims.

    **Site:** [phax.run](https://phax.run) · **Documentation:** [docs.phax.run](https://docs.phax.run) · **npm:** [`@lbdremy/phax`](https://www.npmjs.com/package/@lbdremy/phax)
    …
    How phax compares with Spec Kit, OpenSpec, Claude Code, Codex and others, axis by axis: [phax.run/compare](https://phax.run/compare).

### file: package.json — normative

Summary: The npm page for @lbdremy/phax describes phax with the person pitch.

before:

    "description": "phax is verified delegation for AI coding agents: hand work to Claude Code, OpenAI Codex or Mistral Vibe and get back facts, not claims. …"

after:

    "description": "phax is the backbone of your software factory: it drives your AI coding agents (Claude Code, OpenAI Codex, Mistral Vibe) phase by phase through your project's own checks. You approve the plan, it ships verified code, and you keep the whole memory. Every phase passed your gates, every file is accounted for, every finding has a fate: facts, not claims."

### file: .claude/skills/phax-cli/SKILL.md — indicative

Summary: An agent choosing skills sees that phax-cli is how it delegates a change to a coding agent, with results it can verify.

before:

    description: Verified delegation through the phax CLI — delegate a change to another coding agent and get results you can verify; …

after:

    description: Verified delegation through the phax CLI — delegate a change to a coding agent and get results you can verify; its concepts, run lifecycle and the init → plan → run → review → publish flow. Use when driving phax, explaining it to a developer, or scripting against it. …

### config: phax-www Worker — normative

Summary: The operator can deploy phax.run with its own Worker, named phax-www, serving the built marketing site the same way phax-docs serves the docs.

    {
      "name": "phax-www",
      "compatibility_date": "2026-09-25",
      "assets": { "directory": "./doc_build", "not_found_handling": "404-page" },
      "preview_urls": true
    }

### internal: the phax.run deploy steps the operator adds — normative

Summary: The operator gets the exact steps to add to the protected release workflow so phax.run deploys from each release tag before the docs.

    # release.yml, after "Verify package versions match tag", before "Deploy docs: guard"
    # (docs-deploy.yml: the same four steps, before its docs steps)
    - name: "Deploy phax.run: guard"            # refuses Git LFS pointers
      run: pnpm exec tsx <www>/build/deploy-guard.ts
    - name: "Deploy phax.run: upload"
      run: pnpm exec wrangler versions upload --config <www>/wrangler.jsonc --preview-alias "${RELEASE_TAG//./-}" --tag "$RELEASE_TAG"
      env:
        WRANGLER_OUTPUT_FILE_PATH: ${{ runner.temp }}/wrangler-www-output.ndjson
        CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}
        CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
    - name: "Deploy phax.run: check preview"
      id: www-preview
      run: pnpm exec tsx <www>/build/preview-check.ts --upload-output "$WRANGLER_OUTPUT_FILE_PATH" --tag "$RELEASE_TAG"
      env: { WRANGLER_OUTPUT_FILE_PATH: ${{ runner.temp }}/wrangler-www-output.ndjson }
    - name: "Deploy phax.run: promote"
      run: pnpm exec wrangler versions deploy "${VERSION_ID}@100%" --config <www>/wrangler.jsonc --yes
      env:
        VERSION_ID: ${{ steps.www-preview.outputs.version-id }}
        CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}
        CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
    # Gate: unchanged — pnpm site:build builds both sites. Checkout keeps lfs: true.
    # Once, by hand: create the phax-www Worker, attach phax.run in Cloudflare, set up hey@phax.run's redirect.

### internal: the positioning store's claims — indicative

Summary: Every claim phax.run and the pitches make names the docs page or command that shows it, so a claim about an unshipped feature fails the check.

before:

    person pitch
      hand work to Claude Code, OpenAI Codex or Mistral Vibe  → /guide/providers-and-security
      the history stays in Git                               → /guide/records
    home feature author … keep                               → (four moments)

after:

    person pitch
      drives your AI coding agents (Claude Code, OpenAI Codex, Mistral Vibe) → /guide/providers-and-security
      phase by phase through your project's own checks       → /guide/run
      You approve the plan                                   → phax artifact approve
      you keep the whole memory                              → /guide/records
      Every phase passed your gates                          → /guide/run
      every file is accounted for                            → /guide/concepts
      every finding has a fate                               → /guide/findings
    agent pitch
      results you can verify                                 → /guide/delegating
    reader tech-leads · developers · delegation              → (see the reader pages)

    ✗ claim "an inbox of finished delegations" (reader delegation): proof phax inbox is not a command phax has
    ✗ phax.run /developers: names phax "software factory"

## 7. Non-goals

- Any change to phax's code or commands beyond the strings the pitches live in: the program's summary (and the usage spec, CLI reference and help fixture regenerated from it) and the phax-cli skill.
- Editing .github/workflows/**: the phax.run deploy steps are the operator's to write from §6. Creating the Cloudflare Worker, attaching the phax.run zone and route, and setting up hey@phax.run's redirect are the operator's too.
- Pricing, the services offer's terms and target customers: they stay in the operator's private documents.
- Analytics, forms, newsletters and any tracking on either site.
- Cutting or rewriting documentation pages beyond the docs home, the moved comparisons' links, and the phax.run setup steps in docs/release.md.
- Announcing anything unshipped: phax-do, the inbox, a compliance file per release and steme as a gate appear only when they ship, each in its own pull request.
- Changing the comparison pages' titles, axes, "last checked" notes or their upkeep rule (they compare shipped phax only).
- The logo and its double cut, the colours, the tour video and the open-graph image itself.
- Redirecting URL fragments other than #quickstart: a fragment never reaches the server.
- A separate llms.txt for phax.run: agents read docs.phax.run's.

## 8. Acceptance criteria

### phax.run opens on the title and the person pitch

Given the built phax.run, when its home is read, then its heading is "Build your software factory with phax." and the next paragraph of text, after the tagline per r-tagline, is the person pitch word for word. (refs §5.1)

### The person pitch is the same in every person place

Given the repository and both built sites, when the README's first paragraph after the title, the descriptions in package.json and npm/package.json, and the meta descriptions of phax.run and docs.phax.run are read, then all five are the person pitch word for word. (refs §5.2)

### The reworded agent pitch is the same everywhere

Given phax built from the change and the built docs site, when `phax --help` runs and the usage spec, context7.json, llms.txt, the phax-cli skill and docs/delegating.md are read, then the paragraph under `Usage:` with its lines joined by spaces, each line at most 80 columns, the about line, the context7.json description, the blockquote under llms.txt's title, and the first paragraphs of the skill's "What phax is" section and of the agent page are each exactly "phax is verified delegation for AI coding agents: delegate a change to a coding agent and get results you can verify.". (refs §5.3)

### The detail stays under the pitch, not in the help

Given phax built from the change and the built docs site, when the agent page, the skill's "What phax is" section, `phax --help` and llms.txt are read, then the agent page and the skill list the five agent-detail items right after the pitch, in order, and neither `phax --help` nor llms.txt contains any of them. (refs §5.4)

### phax-cli's description follows the pitch

Given the phax-cli skill installed by `phax skills install`, when its description is read, then it contains "verified delegation", "delegate a change to a coding agent", a sentence beginning "Use when", and not "another coding agent". (refs §5.5)

### The mechanism keeps its name

Given the repository and both built sites, when each agent place and each comparison page's one-line difference, key distinction summary and page description are read, then each contains "verified delegation", and no person place is required to. (refs §5.6)

### "Verified code" without its checks fails

Given a phax.run reader page given the paragraph "Acme Widgets ships verified code every week.", when `pnpm check:full` runs, then it fails and names the page and that paragraph; with the person pitch's own paragraph it passes. (refs §5.7)

### "Proven" fails

Given a phax.run reader page edited to say "proven code", when `pnpm check:full` runs, then it fails and names the page. (refs §5.8)

### Three reader pages, three overviews

Given the built phax.run, when its home and routes are read, then the home shows exactly three overviews, for the technical lead, the developer and the delegator, in that order, each linking to a reader page phax.run builds; the technical lead's page names approvals and the repository's open, versioned formats; the developer's page names a checked pull request and findings with a fate. (refs §5.9, §5.10)

### The delegation page points into the docs

Given the built phax.run, when the delegator's page is read, then its first paragraph is the agent pitch and it links https://docs.phax.run/guide/delegating and https://docs.phax.run/llms.txt. (refs §5.11)

### Work with us shows an address and nothing more

Given the built phax.run, when the page at /work-with-us is read, then its title is "Work with us", it holds at most two sentences of body text, and it has a link whose href is "mailto:hey@phax.run". (refs §5.12)

### A form or a tracker fails the build

Given a phax.run page edited to add a <form>, or a <script src="https://tracker.example.test/t.js">, when the site build runs, then it fails and names the page and the element; the unedited build has neither on any page. (refs §5.13)

### The comparisons moved, and the old links follow them

Given both built sites and the docs site's redirects, when each /compare/<name> the docs site built before the change is requested from docs.phax.run and from phax.run, then phax.run renders the page at that path, docs.phax.run renders none of them, and docs.phax.run answers 301 with location https://phax.run/compare/<name> for each. (refs §5.14, §5.15)

### A missing redirect fails the build

Given a new comparison page added to phax.run with no matching docs.phax.run redirect, or a redirect to /compare/acme-vs-phax, which phax.run does not build, when the site build runs, then it fails and names the route. (refs §5.16)

### A dead link into the docs fails

Given a moved comparison page whose link to ../findings.md points to /guide/findings-old, a route the docs site does not build, when the site build runs, then it fails and names the phax.run page and the link; unedited, every docs link on phax.run is an absolute https://docs.phax.run URL to a built route or anchor. (refs §5.17)

### The docs home is the contents

Given the built docs site, when its home is read, then it shows links grouped as start, guides and reference, a link to phax.run, no feature cards, no comparison link, neither the old nor the new person pitch in its body, and a Quickstart heading with the id "quickstart". (refs §5.18, §5.19)

### No documentation page is cut

Given the list of routes the docs site built before the change, when the changed docs site is built, then every route of that list is built, except the /compare/* routes, each of which has its redirect. (refs §5.20)

### Every claim has a shipped proof

Given the repository as the change leaves it, when `pnpm check:full` runs, then it passes, and every claim of both pitches, the agent detail, the three reader overviews and the three reader pages names a route the docs site builds or a command phax's tree has, and is said by the text it backs. (refs §5.21)

### A claim about an unshipped feature fails

Given a claim "an inbox of finished delegations" added to the delegator's page with the proof `phax inbox`, or with the proof /guide/inbox, when `pnpm check:full` runs, then it fails and names the claim and the missing command or route. (refs §5.22)

### A place that drifts fails

Given package.json's description edited away from the person pitch, or the phax.run home's heading edited to "Build your factory with phax.", when `pnpm check:full` runs, then it fails and names package.json, or the phax.run home, as the place that drifted. (refs §5.23)

### Software factory names the reader's factory only

Given the repository as the change leaves it, then a phax.run page edited to say "phax is a software factory" and a comparison page edited to call phax "a harness", when `pnpm check:full` runs, then unedited it passes with the title and the factory exception's texts in place; edited it fails, naming each page and its rejected word. (refs §5.24)

### The tagline sits under the title

Given both built sites, when the phax.run home, its link-preview tags and the docs home are read, then the phax.run home shows "The golden path, just facts." right under the title, og:image:alt is "phax — the golden path, just facts", and the docs home does not show the tagline. (refs §5.25)

### The README opens on the title

Given README.md as the change leaves it, when it is read past its badges, then its first paragraph is "Build your software factory with phax." in bold, its second is the person pitch, its author, run, review and keep paragraphs remain, and it has no per-tool comparison links, only a sentence linking https://phax.run/compare. (refs §5.26)

### The phax.run preview is checked before promotion

Given wrangler upload output naming a version and a preview URL, and a fake preview that serves the home with the title but answers 404 for /compare/spec-kit-vs-phax, when the phax.run preview check runs, then it exits 1 naming /compare/spec-kit-vs-phax and writes no version id; against a preview serving all of them it exits 0 and writes `version-id` to the step output. (refs §5.27)

## 9. Open questions

None.

## 9b. Arbitrated questions

### q-tagline — Where does "The golden path, just facts." go: under the title on phax.run, on the docs home only, or nowhere?

- phax-run — Keep it right under the title on the phax.run home, with the open-graph alt text unchanged — abandons: A single first line: the title and the tagline sit together, and a reader meets a metaphor before the plain pitch.
- docs-only — Keep it on the docs home only — abandons: A docs home that is only the contents: the one sentence of brand on it is the kind of selling this spec moves out.
- retire — Retire it from both sites and the open-graph alt text — abandons: Brand continuity: the generated pull-request footer ("the golden path, just facts") and the alt text would quote a line the sites no longer show, unless code changes that this spec rules out.

Recommendation: phax-run — The tagline is the marketing site's line, and the pull-request footer still quotes it. Keeping it under the title costs one line of competition with the title, which the title wins by size. If docs-only is chosen, r-tagline and ac-tagline move the tagline to the docs home and r-docs-home allows it. If retire is chosen, they require its absence everywhere except the pull-request footer.

Decision: phax-run — by operator (Rémy Loubradou), 2026-12-07
Why: Decided by the operator on 2026-12-07. Advocate: The strongest case for docs-only: the title already carries the pitch on phax.run, and a metaphor under it delays the plain words; keeping the one brand line on the docs home leaves the marketing home a single clean first line. Principles: S1. Reversibility: cheap. Revised: none.

### q-build — How is phax.run built: as a second Rspress configuration that shares the theme and the positioning store, or as a small static build of its own?

- rspress-second — A second Rspress configuration run by `pnpm site:build`, sharing the theme tokens, the og card, the link checks and the positioning store — abandons: The lightest possible page: phax.run ships Rspress's JavaScript runtime and a docs-shaped layout it has to override.
- static-own — A small static build of its own: templates rendered to plain HTML and CSS, no client JavaScript — abandons: Reuse: the Markdown rendering of the moved comparisons, the link and anchor checks, the og tags, the sitemap and the theme's identity are rebuilt a second time and drift apart.

Recommendation: rspress-second — The comparisons are Markdown that already goes through the docs build's link and anchor checks. r-cross-links and r-redirects-complete need those checks to see both sites at once. One `pnpm site:build` building both sites also leaves the protected Gate step unchanged. The cost is page weight, which the brief does not bound.

Decision: rspress-second — by operator (Rémy Loubradou), 2026-12-07
Why: Decided by the operator on 2026-12-07. Advocate: The strongest case for static-own: a marketing site is read by strangers on first contact, and plain HTML and CSS with no client JavaScript loads fastest and carries no docs-shaped layout to override. Principles: S1, S4. Reversibility: costly. Revised: none.

### q-deploy — When does phax.run deploy: from release tags like the docs, or on every merge to main?

- tags — From release tags, in the release workflow before the docs, and from a tag by hand like docs-deploy — abandons: Instant copy fixes: a typo on phax.run waits for the next release or a manual redeploy of the last tag.
- main — On every merge to main — abandons: The match between claims and released phax: a claim whose proof is a command merged but not yet released would go live before anyone can install it, with the claims checks as the only guard.

Recommendation: tags — "Nothing unshipped is announced" is a guiding rule here, and the proofs are checked against the tree being built. Only a tag makes that tree the released one. phax releases often, and a manual redeploy from a tag covers an urgent fix.

Decision: tags — by operator (Rémy Loubradou), 2026-12-07
Why: Decided by the operator on 2026-12-07. Advocate: The strongest case for main: copy fixes should go live at once, and a site that waits on releases serves a typo or a stale sentence for days while the claims checks already guard against unshipped proofs. Principles: S1, C4. Reversibility: cheap. Revised: none.

### q-reader-pages — Does phax.run open with all three reader pages, or with fewer (home plus the delegation page), adding the others as their claims are written?

- three — All three reader pages from the start — abandons: A smaller first release: three pages of claims to write and check before phax.run first deploys.
- fewer — Home and the delegation page first; the technical lead's and developer's pages later — abandons: The title's own reader: "Build your software factory" speaks to the technical lead, and without their page the home's first promise links to nothing.

Recommendation: three — Every claim the three pages need already has a shipped proof: approvals, formats, records, cost ledgers, gates, findings and the pull request. The writing is bounded and checked. If fewer is chosen, r-reader-pages and ac-reader-pages name the delegator only, and the home shows one overview.

Decision: three — by operator (Rémy Loubradou), 2026-12-07
Why: Decided by the operator on 2026-12-07. Advocate: The strongest case for fewer: a smaller first release ships sooner, and each further page is added only once its claims are written and checked, so nothing on phax.run is rushed. Principles: S1, S5. Reversibility: cheap. Revised: none.

### q-readme — The README opens on the title and the person pitch. Does it keep its four moments and its comparisons paragraph, or point to phax.run for them?

- moments-link-compare — Keep the four moments; replace the comparisons paragraph with one sentence linking phax.run/compare — abandons: The per-tool comparison links on GitHub and npm: a reader there gets one link instead of twelve.
- keep-both — Keep both as they are — abandons: One home for the comparisons: the README repeats phax.run's index and its links go to the Markdown sources rather than the pages.
- point-both — Point to phax.run for both — abandons: A README that explains phax on its own: GitHub and npm readers, who are most of the README's readers, see a pitch and a link, and no picture of what phax does.

Recommendation: moments-link-compare — The four moments are what a GitHub or npm reader needs to decide, and they stay true without upkeep. The comparisons moved to phax.run, and one link there avoids keeping two lists in step.

Decision: moments-link-compare — by operator (Rémy Loubradou), 2026-12-07
Why: Decided by the operator on 2026-12-07. Advocate: The strongest case for keep-both: a reader on GitHub or npm who never leaves the README still finds every comparison one click away, and the README stays complete without depending on another site. Principles: S1, S4, C5. Reversibility: cheap. Revised: none.

### q-factory-exception — The operator's note grants the REJECTED_NAMES exception for the title only, but the fixed person pitch also says "the backbone of your software factory". Which exact texts does the exception cover?

- title-and-pitch — The title and the person pitch, matched as exact strings; any other "software factory" fails — abandons: The narrowest exception the operator named: one more fixed sentence is allowed to say "software factory".
- title-only — The title only, as the note says — abandons: The person pitch as fixed: the check would fail on every person place, so the pitch would have to be reworded, which the brief forbids.
- possessive — Any "your software factory" or "the reader's software factory" anywhere — abandons: An exact, reviewable exception: copy on phax.run could repeat the phrase freely, and the check would judge grammar instead of strings.

Recommendation: title-and-pitch — Both texts are fixed word for word by the operator, and both name what the reader builds. Exempting exactly those two strings keeps the exception as narrow as a string match can be. "phax is a software factory" still fails everywhere.

Decision: title-and-pitch — by operator (Rémy Loubradou), 2026-12-07
Why: Decided by the operator on 2026-12-07. Advocate: The strongest case for title-only: the operator's note named the title alone, and an exception limited to one string is the narrowest possible, so any other occurrence, the pitch included, is a finding to review. Principles: S1, C2, E0. Reversibility: cheap. Revised: none.

## 10. Implementation-planning note

Settled:

- The title, the person pitch and the agent pitch are fixed word for word as in §4. The comparison pages keep "verified delegation" where they compare the mechanism.
- phax.run is the marketing site, built and deployed from this repository by a second Worker named `phax-www`. docs.phax.run stays on `phax-docs`.
- The /compare/* pages move to phax.run at the same paths. docs.phax.run answers 301 for each old route from a `_redirects` file in its built assets, served by the Worker's static assets. No page and no client script is involved. The one old home anchor, #quickstart, keeps working because the docs home keeps the Quickstart section.
- The "Work with us" page is titled "Work with us" at /work-with-us. It shows hey@phax.run as a mailto link and holds no form, no analytics and no third-party script. The address's redirect is the operator's, in Cloudflare.
- Positioning's agent detail, agent page (/guide/delegating), claims-with-proofs rule and drift check are kept. Its one-name rule, person pitch and places, tagline-on-docs rule and four-moments home are replaced, as listed in §1.
- No documentation page is cut, and docs/release.md gains the phax.run one-time setup and deploy steps.

Left open:

- The answers to q-tagline, q-build, q-deploy, q-reader-pages, q-readme and q-factory-exception. Each names the requirements it changes.
- The reader pages' routes and copy (§6 is indicative), within the claims rule.
- Where phax.run's sources, config and wrangler file live (`<www>` in §6), as long as `pnpm site:build` builds both sites and the operator's steps can name the paths.
- Whether docs-deploy.yml gains the phax.run steps or a sibling workflow redeploys phax.run from a tag. That choice is the operator's. The spec only requires that a tag can redeploy phax.run by hand.

Constraints:

- Split, in the operator's order: (1) the positioning store and its checks; (2) the phax.run build; (3) its pages: home, reader pages, Work with us, moved comparisons; (4) the docs home and the redirects; (5) the README's restructuring and the package descriptions' final review. Every phase leaves `pnpm check:full` green. The drift check compares places with the store word for word, so phase 1 moves the pitch strings in the places compared today: the README opening paragraph, both package.json descriptions, the CLI program summary with its regenerated usage spec, CLI reference and help fixture, context7.json, the phax-cli skill and docs/delegating.md. Phase 5 does the README's title line, moments and comparisons sentence.
- No phase edits .github/workflows/**. The §6 deploy steps are handed to the operator in the pull request description. The worker name `phax-www` and the reuse of CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID are normative so the operator can write them. The operator confirms the token's scope covers a second Worker.
- The phax.run preview check and deploy guard need no live credentials and are tested with fakes. The guard refuses Git LFS pointers. The schema-URL guard stays docs-only.
- The tour video and the live run move to phax.run with the rest of the home's selling parts. The checkout keeps `lfs: true`.
- Changing the program summary means regenerating the usage spec (`pnpm gen:usage-spec`), docs/cli/reference.md and the root-help fixture. Don't hand-edit them.
- Fixtures and examples use made-up names (Acme Widgets, tracker.example.test). Never use a real customer, person or company.
- The comparison pages' links into the docs become absolute https://docs.phax.run URLs on phax.run. Their sources under docs/comparisons/ keep working on GitHub.

## 11. Docs page

Page: Releasing (/contributing/release)

Reader: The maintainer who cuts a release or redeploys a site from a tag

Example: Once, by hand: create the phax-www Worker and attach phax.run to it in Cloudflare. Then, on each release tag, the workflow guards, uploads, checks the preview of phax.run (title, every /compare page, Work with us), promotes it, and only then deploys docs.phax.run, whose old /compare routes now redirect to phax.run.

## 12. Decision log

- 2026-12-07 q-tagline decided phax-run — operator (Rémy Loubradou)
- 2026-12-07 q-build decided rspress-second — operator (Rémy Loubradou)
- 2026-12-07 q-deploy decided tags — operator (Rémy Loubradou)
- 2026-12-07 q-reader-pages decided three — operator (Rémy Loubradou)
- 2026-12-07 q-readme decided moments-link-compare — operator (Rémy Loubradou)
- 2026-12-07 q-factory-exception decided title-and-pitch — operator (Rémy Loubradou)
