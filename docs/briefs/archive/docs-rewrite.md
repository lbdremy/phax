Write the phax spec `docs-rewrite`: phax's documentation and the words its command line prints read the first time.
Every page of the site, the README, each command's help and the refusals phax prints are rewritten with the
`write-docs` skill, for 0.49.0, without losing or adding a single claim.

## Why

Readers said they had to read our pages twice. The readability sandbox of steme-corpus
(`sandbox/readability/`) measured why, against six documentation sets that developers praised before 2023 (Django,
PostgreSQL, the FreeBSD Handbook, Vue 2, React's 2022 docs and the Rust Book). Our sentences are no longer than
theirs and our words no rarer, but each of our sentences carries two or three ideas, packed with appositions,
colons, semicolons and parentheses. The writing skill that came out of it, `write-docs`, says how to give each idea
its own clause and keep the sentences linked, with one file per page type. holdline's pages were rewritten with it
first.

The operator decided on 2026-12-15 to ship 0.48.0 as it is and to rewrite the documentation for 0.49.0: the docs
site is published from release tags, so the rewrite reaches readers with that release.

## What phax has today, to read first

- `.claude/skills/write-docs/` (copied from steme-corpus at `6c71875`): `SKILL.md`, the rules for every page, and
  `types/` (tutorial, how-to, explanation, reference, help, manual, error, pitch).
- The pages: `README.md` (about 22,000 words) and the site's pages under `docs/` that `site/pages.ts` renders (about
  150,000 words in 47 pages, without specs, plans, briefs, ideas and release notes). The sandbox's `corpus.toml`
  already classifies them: `docs/cli/**` as cli (generated), `json-output`, `model-catalog`, `gate-profiles` and
  `structured-answers` as reference, `docs/comparisons/**` and the README as explanation, nine pages as how-to
  (`agent-session-failures`, `arbitration`, `code-repository`, `delegating`, `plan-estimate`, `plan-overview`,
  `release`, `revising-drafts`, `upgrading`), and the rest of `docs/*.md` as explanation.
- The command line's words: the help strings of the 44 command families in `src/cli/definitions/`, from which
  `docs/cli/reference.md`, the usage spec and the README's generated blocks are written (`pnpm docs:cli`,
  `pnpm gen:usage-spec`); and the refusals, rendered from phax's own issue model (`src/domain/errors.ts`, the
  renderer in `src/cli/`). Tests and the behaviour corpus assert many of these sentences word for word.
- The sandbox's measures: `uv run python run.py sample phax <page>` and `compare` give a page's measures beside the
  praised sets. They run in steme-corpus, which this repository does not drive.

## What to decide

- **The vehicle.** A phax run whose phases each rewrite one type of page (docs only, then the command line's
  words), or pull requests written by hand from this session, a type at a time. The run gives records and the
  review; the code part needs a run anyway, since tests assert the messages.
- **A pilot first.** One page of each type rewritten and read by the operator before the rest: the README's opening,
  one how-to (`docs/upgrading.md`), one explanation, one reference page, `phax run --help`, and one refusal (the
  older-configuration one of 0.48.0). The tone is settled on those before the sweep.
- **Pages that mix two types.** The skill keeps such a page whole and says it could be split; splitting is the
  operator's call. The spec lists them, and says whether any split happens in this run.
- **The command line's words in the same spec or a second one.** Help strings and refusals are code, with tests and
  the behaviour corpus asserting them; the pages are text. One spec keeps the voice consistent; two keep the docs
  part from waiting on the code part.
- **Keeping it.** A rewrite holds only while later edits follow the skill ("rewrite the whole paragraph"). Whether a
  check guards it (a measure of packed sentences per page in CI, or only the skill named in AGENTS.md), and how the
  copy of the skill follows steme-corpus's draft.

## Out of scope

- Specs, plans, briefs, ideas and release notes of past releases.
- What a page says: no claim is added or dropped, no behaviour changes.
- The marketing site, postponed on 2026-12-09.
