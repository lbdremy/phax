Write the phax spec `marketing-site`: phax gets a site of its own at `phax.run`, built and deployed from this
repository like the docs site, that speaks to each reader in turn and opens on "Build your software factory with
phax". docs.phax.run becomes the documentation only, lighter, opening on its contents. The spec revises
`positioning` (`docs/specs/archive/2611220953-positioning.md`): one name becomes two, one per reader.

## Why

The operator, 2026-12-07, after writing the vision document (phax and steme: vision, positioning and business
model). Three things came out of it.

- **The docs home does two jobs.** It sells (the person pitch, the four moments, the dozen `/compare/*` pages) and
  it documents. A person looking for a command crosses the pitch; a person discovering phax lands in a manual.
- **One pitch per reader is not enough when the readers want different things.** A technical lead wants to build a
  factory and keep its memory; a developer wants a pull request whose every step was checked; whoever delegates,
  a person at a terminal or an agent, wants a result it can verify. One home page cannot tell three stories.
- **"Verified delegation" is exact but unknown.** The market research says it plainly: nobody searches it yet
  (`docs/research/market/market.md`, "What stands between phax and its users"). A person needs words they already
  know on the first line.

## The direction (the operator's, 2026-12-07)

1. **Two names, one per reader.**
   - **A person discovering phax:** the title is "Build your software factory with phax." Under it, the person
     pitch: "phax is the backbone of your software factory: it drives your AI coding agents (Claude Code, OpenAI
     Codex, Mistral Vibe) phase by phase through your project's own checks. You approve the plan, it ships verified
     code, and you keep the whole memory. Every phase passed your gates, every file is accounted for, every finding
     has a fate: facts, not claims." It goes on the `phax.run` home, the README's opening and `package.json`.
   - **Whoever delegates, a person at a terminal or an agent:** "phax is verified delegation for AI coding agents:
     delegate a change to a coding agent and get results you can verify." The word "another" is dropped so a person
     reading `phax --help` is addressed too. It stays where the agent pitch is today (`phax --help`, the usage spec,
     the phax-cli skill, `llms.txt`, the agent page).
   - The comparison pages keep "verified delegation" where they compare the mechanism.
2. **"Software factory" names what the reader builds, never phax.** `positioning` rejected it because "it reads as
   a factory with nobody in the loop". The title answers that: the reader builds and owns the factory, approves the
   plan and keeps the memory; phax is its backbone. `REJECTED_NAMES` keeps refusing "phax is a software factory" and
   allows the title. "Backbone" was chosen over "framework" (a developer reads it as a library to code against) and
   "skeleton" (it reads as unfinished).
3. **"Verified" means checked by the reader's own gates**, never formal proof. Every place that says "verified code"
   says against what, as the pitch does ("through your project's own checks"). "Proven" is not used.
4. **`phax.run` is the marketing site, in this repository**, built and deployed like the docs site.
   - Its home: the title, the person pitch, a short overview for each reader.
   - One page per reader: the technical lead (the factory, approvals, the memory kept in the repository in open,
     versioned formats), the developer (a pull request every step of which was checked, findings with a fate), and
     whoever delegates (verified delegation, linking to the docs' `delegating.md` and `llms.txt`).
   - The `/compare/*` pages move there; docs.phax.run redirects their old routes.
   - A short "Work with us" page (its exact title is the spec's) that says in a sentence or two that the maintainer
     helps teams set phax up, and gives `hey@phax.run`. The address is a Cloudflare redirect the operator sets up;
     the site only shows it. No form, no tracking.
5. **docs.phax.run is the documentation only.** Its home becomes the contents (start, guides, reference). The
   marketing parts leave it: the person pitch, the four moments' feature cards, the comparisons. No documentation
   page is cut by this spec.
6. **"Facts, not claims" holds for the marketing site too.** Every claim it makes names the docs route or the phax
   command that proves it ships, as `CLAIMS` does today in `site/build/positioning.ts`, and the same checks fail the
   build on a claim without a proof. Nothing unshipped is announced: `phax-do`, the inbox, a compliance file per
   release and steme as a gate appear only once they ship.

## What exists (read it first)

- `docs/specs/archive/2611220953-positioning.md` and `docs/briefs/archive/positioning.md`: the one name, the two
  pitches, the places and their readers, `REJECTED_NAMES`, the claims and their proofs, the tagline kept.
- `site/build/positioning.ts` (`PERSON_PITCH`, `AGENT_PITCH`, `AGENT_DETAIL`, `HOME_FEATURES`, `CLAIMS`,
  `REJECTED_NAMES`, the checks), `tests/unit/site/positioning.test.ts`, `tests/unit/site/positioningRepository.test.ts`.
- `site/rspress.config.ts`, `site/pages.ts` (the routes, the home, the `/compare/*` pages), `site/theme/` (the home's
  components), `site/build/` (generation, llms.txt, open graph, the deploy guard), `site/wrangler.jsonc` (the
  `phax-docs` worker).
- `.github/workflows/release.yml` ("Deploy docs": guard, upload to a preview alias, check, promote) and
  `.github/workflows/docs-deploy.yml`, which repeats those steps for a tag. Both are protected: a deploy change for
  `phax.run` is the operator's, and the spec says exactly what it is.
- `docs/comparisons/*-vs-phax.md` and the comparison pages' upkeep rule (they compare shipped phax only).

## Questions for the spec's §9

1. **The tagline "The golden path, just facts."** Kept under the title on `phax.run`, kept on the docs home only, or
   retired. The logo and its double cut are kept either way.
2. **How `phax.run` is built.** A second rspress configuration sharing the theme and the positioning store, or a
   small static build of its own. Recommendation first, each option framed by what it abandons.
3. **When `phax.run` deploys.** From release tags like the docs (nothing announced before it ships, one rhythm), or
   on every merge to main (copy fixes go out at once, and the claims checks are the only guard).
4. **The reader pages' set.** The three above, or fewer at first (home plus the delegation page), adding the others
   as their claims are written.
5. **The README.** It opens on the title and the person pitch; does it keep its four moments and comparisons
   paragraph, or point to `phax.run` for them?

## Out of scope

- Any change to phax's code or commands beyond the strings the pitches live in (`phax --help`'s about, the skill).
- Pricing, the services offer's terms and target customers: they stay in the operator's private documents.
- Cutting or rewriting documentation pages beyond the docs home and the moved comparisons.
- Analytics and forms.
