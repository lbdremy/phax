Write the phax plan "Catalog: Opus 5.6, Sonnet 5.6 and GPT-6.3 Astra". There is no source spec, because this is a
catalog refresh like `docs/plans/archive/2610051453-catalog-sonnet-5-5-plan.md`. Read that plan first and follow its
shape and conventions. `docs/model-catalog.md` is the reference page and `docs/model-catalog-record.md` is the
decision record (§1 sources, §2 entries, §3 anchors, §4 cost basis and defaults, §5 refresh checklist, §6 log). A
phase records each change in them in the same phase that makes it.

## Ground truth

Every figure comes from `docs/research/catalog-reading-2026-12-22.md`, which the operator's session read on
2026-12-22. Cite it as given and do not re-derive a figure from memory. The points that the plan acts on are these.

- **Claude Opus 5.6 and Claude Sonnet 5.6.** The ids are `claude-opus-5-6` and `claude-sonnet-5-6`, with no dated
  variant. Both were released on 2026-12-21. Claude Code 2.1.355 accepted both ids at `low`, `medium`, `high`,
  `xhigh` and `max` in real calls, and it accepted `ultracode` without a warning. Their ladder is therefore
  `low medium high xhigh max ultracode`, under §2's rule that `ultracode` goes wherever `xhigh` does. The first
  Claude Code version that knows them is 2.1.354.
- **Claude Code's model table can no longer be read from the binary**, because 2.1.355 holds it as bytecode.
  The real calls replace that reading, so §2's "Read from" column cites them, and §1 and §5 of the record say
  how the next refresh reads a Claude entry.
- **Prices.** Opus 5.6 costs $4 / $20 per million tokens with a $0.20 cache read, and Sonnet 5.6 costs $2 / $10 with
  a $0.10 cache read. Both match their 5.5 predecessors, and Claude Code's reported cost matched them on every call.
  GPT-6.3 Astra costs $8 / $40, as AA lists it.
- **Status.** Anthropic lists Opus 5.5 and Sonnet 5.5 as Active, retiring not sooner than 2027-09-22 and
  2027-09-28. Only AA marks them deprecated.
- **AA's Intelligence Index is now v5.1**, and AA says that its scores are not comparable with v5.0.2. Every score
  in the record's §3 and §4 is on v5.0.2.
- **GPT-6.3 Astra.** Codex 0.179.0's bundled catalog lists `gpt-6.3-astra` with the efforts `low`, `medium`,
  `high`, `xhigh`, `max`, `ultra` and `persistent`. Its default is `low` and its minimal client is 0.177.0. Codex
  still lists `gpt-6.2-astra` with no upgrade, although AA marks it deprecated and gives it no v5.1 score.
- **Breaking API changes in 5.6.** Opus 5.6 requires 30-day data retention and answers 400 to an organisation under
  zero data retention. Sonnet 5.6 cannot turn thinking off. On both, most nonstandard JSON Schema keywords, such as
  `nullable`, answer 400. On Enterprise plans, both models stay off until an admin turns them on.

## Decided with the operator on 2026-12-22

Record each decision in the plan's `## Technical arbitrations`, together with the loss that it accepts.

1. **`claude-opus-5-6` and `claude-sonnet-5-6` head their families** in `DEFAULT_PROVIDER_CONFIG`
   (`src/domain/routing/defaults.ts`), so that the `opus` and `sonnet` aliases resolve to them, as they already do
   in Claude Code. Both are `active`. `claude-opus-5-5` and `claude-sonnet-5-5` stay `active`, because Anthropic
   still serves them. Add both new models to the price table (`src/domain/routing/prices.ts`).
2. **`gpt-6.3-astra` enters the Codex catalog, anchored on `claude-fable-5-2`**, ahead of `gpt-6.2-astra` in table
   order, so that a Fable 5.2 request reaches it first. Its efforts are `low`, `medium`, `high`, `xhigh`, `max`
   and `ultra`, and its status is `active`. Under §3's rule, `equivalent` means at most 1.00 apart on the
   two-decimal figures. The relations from the v5.1 scores are these:
   - `low`: 38.63 against 50.64, so `downgrade`.
   - `medium`: 53.68 against 53.54, so `equivalent`.
   - `high`: 57.64 against 58.05, so `equivalent`.
   - `xhigh`: 58.93 against 58.99, so `equivalent`.
   - `max`: 61.46 against 61.62, so `equivalent`.
   - `ultra` maps to `max`, so `equivalent` (inferred, as for `gpt-6.2-astra`).

   `gpt-6.2-astra` stays `active` and keeps its edges, recorded on v5.0.2, for the spoke → hub fallback.
   - Loss accepted: **Opus 5.6 and Sonnet 5.6 get no Codex route**, and so neither do the new defaults below.
     GPT-6.3 Astra sits 3 to 5 points under Opus 5.6 at every effort. Record this in §3's paragraph on the Claude
     entries that have no Codex route.
   - Rejected: anchoring GPT-6.3 Astra on Opus 5.6. Every effort would be a `downgrade`, so the route would never
     serve under `allowDowngrade: false`, and Fable 5.2 would keep a deprecated anchor.
   - `persistent` is left out, because no AA score places it and no other entry offers it. Name it in the
     handoff as a follow-up.
3. **The other anchors do not move.** Re-read each of them on v5.1 and store the relation that the rule gives:
   - `gpt-6.2-sol` → `claude-opus-5-5` stays `upgrade` / `upgrade` / `upgrade` / `downgrade` / `downgrade`. Sonnet
     5.6 sits closer at `medium` and `high`, but Opus 5.5 is closer over the whole ladder, at a total distance of
     13.84 points against 25.32. Say so in the record.
   - `gpt-6.1-terra` → `claude-sonnet-5-5` becomes `upgrade` / `upgrade` / **`equivalent`** / `downgrade` /
     `downgrade`, because `high` is 37.93 against 37.67 on v5.1.
   - `gpt-6-luna` → `claude-haiku-5-5` stays `downgrade` at every effort.
   - An anchor that has no v5.1 score keeps its v5.0.2 figures, with the scale named beside them. That covers
     `gpt-6.2-astra`, `gpt-6.1-sol`, `gpt-6-astra`, `gpt-6-sol`, and Mistral Flash and Large on Sonnet 5.5 and
     Haiku 5.5.
4. **Built-in defaults move to 5.6 at the same effort.**
   - Code review, plan adjustment, decide and headless authoring move from `claude-opus-5-5` `high` to
     `claude-opus-5-6` `high`. On v5.1 that is 61.20 against 47.64, and the index costs $1,561 against $2,704 to
     run.
   - Compliance review, decide verdicts and the planning skill's default phase assignment (`PHASE_MODEL_POLICY`,
     `src/domain/routing/phaseModelPolicy.ts`) move from `claude-sonnet-5-5` `medium` to `claude-sonnet-5-6`
     `medium`. That is 49.07 against 27.87, at $510 against $607.
   - Plan extraction stays on `claude-haiku-5-5` `low`.
   - Loss accepted: an organisation under zero data retention gets a 400 on every Opus default, so it must set
     `review.code` and `authoring.*` itself. An Enterprise organisation must first turn the models on. With
     the default priority (`mistral-vibe`, `codex-cli`, `claude-code`), a default phase that reaches Codex Terra
     today stays on Claude Code.
   - Rebuild §4's cost table on v5.1 from the reading's §3, with its token and cost-to-run figures.
   - Rejected: Opus 5.6 at `medium`, which gives up 2.3 points on code review to save 25%.

## What the plan must also cover

- **Structured answers on 5.6.** Check that the JSON Schemas phax hands to Claude Code for structured answers use
  no keyword that 5.6 refuses, such as `nullable`, and check that phax never turns thinking off. When the check
  finds one, fix it in the phase that moves the defaults.
- **The planning skill and the other skills.** `pnpm gen:model-catalog` refreshes the generated catalog table and
  the `phase-model-policy` block in `.claude/skills/phax-planning/SKILL.md`. No phase edits those by hand. The
  prose that names a family head or a default, in that skill's model-choice lines, in `phax-cli` and in
  `model-routing`'s examples, follows the move.
- **`docs/upgrading.md`.** It needs a section that says four things:
  - the defaults moved;
  - Opus 5.6 needs 30-day retention, and an Enterprise admin must turn the models on;
  - Claude Code 2.1.354 or later is needed for the 5.6 ids;
  - Codex 0.177.0 or later is needed for `gpt-6.3-astra`.
- **The record.** Update §1 with the new way to read a Claude entry and the switch to AA v5.1, and add one row to
  §6's refresh log.
- **Tests.** Update every test fixture that hard-codes a family head, an alias resolution or a default in the phase
  that changes it. Find them with `grep` for `claude-opus-5-5`, `claude-sonnet-5-5`, `gpt-6.2-astra` and the
  `DEFAULT_*` names across `tests/`. The routing tests must cover these cases:
  - `opus` → `claude-opus-5-6` and `sonnet` → `claude-sonnet-5-6`;
  - Fable 5.2 reaches `gpt-6.3-astra`, labelled per effort;
  - Opus 5.6 and Sonnet 5.6 have no Codex spoke;
  - Sonnet 5.5 at `high` reaches Terra as `equivalent`.
- **A real-provider check, outside the gates.** The gates never call a real provider, while 5.6 changed API
  behaviour. The last phase's handoff names the operator's post-merge check: one real `phax review-compliance`
  and one real `phax review-code --headless` on the new defaults. No phase runs it.

## Phase shape and constraints

- **Phases.** Use three phases:
  1. the two Claude entries and their prices;
  2. GPT-6.3 Astra, the anchors re-read on v5.1, and their routing tests;
  3. the defaults, the skills, `docs/upgrading.md` and the record.

  Merge or split phases only when the gates require it.
- **Phase models.** A plan that changes the catalog may name only models that are already in the installed
  binary's catalog (0.51.0), because the run-start preflight checks against it. So the phases use
  `claude-opus-5-5` or `claude-sonnet-5-5`, never a 5.6 id.
- **Ids and efforts.** Use them exactly as listed above.
- **Generated files.** Run `pnpm gen:model-catalog` after each catalog change. Run `pnpm gen:usage-spec` and
  `pnpm docs:cli` only when a help string changes.
- **Gate.** The plan must pass `phax plans lint`. The `standard` gate profile verifies every phase, and
  `phax.json` must allow every command that a phase names.
