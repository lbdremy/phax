---
status: Completed
source-spec: null
approved:
  date: 2026-12-22
  baseline: 11a597d
---
# Catalog: Opus 5.6, Sonnet 5.6 and GPT-6.3 Astra

> No source spec: this is a catalog refresh, not a feature. Its template is `docs/plans/archive/2610051453-catalog-sonnet-5-5-plan.md`. Phases 01, 02 and 03 write skill files (`.claude/skills/phax-planning/SKILL.md` through `pnpm gen:model-catalog`, `.claude/skills/model-routing/SKILL.md` and `.claude/skills/phax-cli/SKILL.md`), so run the plan with `phax run --allow-skill-edits`.

Add Claude Opus 5.6 and Claude Sonnet 5.6 to the catalog, catalogue GPT-6.3 Astra on Fable 5.2, re-read the Codex anchors on AA's Intelligence Index v5.1, and move the built-in defaults to 5.6 at the same effort.

- **Claude Opus 5.6** (`claude-opus-5-6`) and **Claude Sonnet 5.6** (`claude-sonnet-5-6`) head `claude-opus` and `claude-sonnet`, so the `opus` and `sonnet` aliases resolve to them, as they already do in Claude Code 2.1.355. Their ladder is `low medium high xhigh max ultracode`. Opus 5.5 and Sonnet 5.5 stay `active`.
- **GPT-6.3 Astra** (`gpt-6.3-astra`, efforts `low` to `ultra`) anchors on `claude-fable-5-2` ahead of `gpt-6.2-astra`, so a Fable 5.2 request reaches it first. Opus 5.6 and Sonnet 5.6 get no Codex route.
- **The other anchors keep their Claude entry**, with relations re-read on v5.1. Only `gpt-6.1-terra` at `high` changes, from `upgrade` to `equivalent`.
- **Defaults.** Code review, plan adjustment, decide and headless authoring move to `claude-opus-5-6` at `high`. Compliance review, decide verdicts and the planning skill's default phase assignment move to `claude-sonnet-5-6` at `medium`. Plan extraction stays on `claude-haiku-5-5` at `low`.

**Ground truth.** Every figure comes from `docs/research/catalog-reading-2026-12-22.md`, which the operator's session read on 2026-12-22. Cite it as given. No phase reads the web, the installed clients or `~/.codex`, and a phase uses no figure the reading does not hold. Its sections are: §1 Claude Code 2.1.355 and the real calls, §2 Anthropic (ids, prices, status, breaking changes), §3 AA Intelligence Index v5.1 (scores, output tokens and cost to run the index, per effort), §4 things to watch, §5 Codex 0.179.0's bundled catalog.

**Where things are recorded.** `docs/model-catalog.md` is the reference page: §2 entries, §3 which Claude entries reach Codex, §4 defaults. `docs/model-catalog-record.md` is the decision record: §1 sources, §2 a pointer to the entries, §3 anchors, §4 cost basis and defaults, §5 refresh checklist, §6 log. A phase records each change in them in the same phase that makes it. `docs/model-routing.md` and `.claude/skills/model-routing/SKILL.md` explain how routing works.

**Architecture seams (read 2026-12-22 against `main`).**

- **Catalog and edges.** These live only in `src/domain/routing/defaults.ts`. `ModelFamily`, the effort schemas, the `ultra` effort and `requestedModelNormalization` already cover every id this plan adds, so no schema or type changes.
- **Alias resolution.** `pickActiveEntry` (`src/domain/routing/resolve.ts`) resolves an alias or an unknown id of a family to the family's first active entry. Prepending an entry is therefore enough to move `opus`, `sonnet`, the unknown-id fallback (`totally-unknown-model` → `claude-sonnet`) and any unknown `claude-opus-*` id.
- **Hub → spoke.** This takes the first exact edge in the equivalence table's key order (`hubToSpoke`, `src/domain/routing/catalog.ts`). Keys are listed newest first, so placing `gpt-6.3-astra` first gives Fable 5.2 to it at every effort. A Fable 5.2 request at `max` takes Astra 6.3's `max` edge, which comes before its `ultra` edge. No code in `catalog.ts` or `resolve.ts` changes.
- **Prices.** These are in `CLAUDE_LIST_PRICES` (`src/domain/routing/prices.ts`), keyed by catalog id.
- **Defaults.** `DEFAULT_CODE_REVIEW_MODEL`, `DEFAULT_COMPLIANCE_REVIEW_MODEL`, `DEFAULT_AUTHORING_MODEL`, `DEFAULT_DECIDE_MODEL`, `DEFAULT_VERDICTS_MODEL` and `DEFAULT_EXTRACT_MODEL` are in `src/schemas/phaxConfig.ts`. `DEFAULT_MODEL` is in `src/cli/definitions/adjustPlan.ts`, and `PHASE_MODEL_POLICY` is in `src/domain/routing/phaseModelPolicy.ts`. Help strings name the defaults in `src/cli/definitions/adjustPlan.ts`, `src/cli/definitions/review.ts` and `src/cli/definitions/artifactDecide.ts`.
- **Tests pinned to the decision record.**
  - `tests/unit/modelCatalogDefaults.test.ts` requires the record's §4 cost table to list every active Claude entry. It also requires every §4 job row to match its constant and to name the reading date and the index version.
  - `tests/unit/routing/catalogRefresh.test.ts` pins the Codex list, the anchors and §3's basis wording.
  - `tests/unit/routing/mistralFiveRouting.test.ts` pins the built-in defaults.
- **Fixtures that use `claude-opus-5-5` or `claude-sonnet-5-5` as an arbitrary valid id stay as they are**, because both stay active. That covers the behaviour corpus, plan fixtures, records tests and integration tests that pass an explicit model. Change a test only when it pins a family head, an alias resolution, an anchor or a built-in default.
- **Structured answers.** Claude Code receives each answer schema as `--json-schema` (`src/infra/providers/claudeCode.ts`), after `claudeAnswerSchema` (`src/domain/session/structuredCalls.ts`) strips the root `$schema`. The schemas come from `answerJsonSchema` (`src/schemas/answerSchemas.ts`, nine formats). phax passes `--effort` and sets no thinking option. `projectOnlyEnvironment` (`src/domain/session/claudeProjectOnly.ts`) passes the operator's environment through unchanged.
- **Leave alone:** archived plans and specs, `docs/blog/`, `docs/research/`, and `tests/fixtures/usage/phax.usage.before-command-contracts.kdl`.

**Plan runtime.** Phases run through `claude-code`, on models the installed phax 0.51.0 catalogs. The gates never call a real provider, so the new ids, prices and defaults are exercised by unit tests only. 5.6 changed API behaviour: Opus 5.6 needs 30-day retention, Sonnet 5.6 cannot turn thinking off, and nonstandard JSON Schema keywords answer 400. So the operator's post-merge check, named in phase-03's handoff, is one real `phax review-compliance` and one real `phax review-code --headless` on the new defaults. No phase runs it.

## Gate profile

`standard`

## Required commands

- `pnpm gen:model-catalog`
- `pnpm gen:usage-spec`
- `pnpm docs:cli`

`pnpm gen:model-catalog` rewrites two marker-delimited regions of `.claude/skills/phax-planning/SKILL.md` from `DEFAULT_PROVIDER_CONFIG` and `PHASE_MODEL_POLICY`: the catalog table and the phase-model-policy block. The `standard` gate runs it with `--check`, so every phase that changes the catalog or the policy regenerates them. Phase-03 changes CLI help strings that name a default, so it also runs `pnpm gen:usage-spec` (which writes `phax.usage.kdl`) and `pnpm docs:cli` (which writes `docs/cli/reference.md`). All three commands are already in `security.agentCommands` in `phax.json`, so no security configuration change is needed.

## Technical arbitrations

- Decided with the operator on 2026-12-22, from `docs/research/catalog-reading-2026-12-22.md`.
- **`claude-opus-5-6` and `claude-sonnet-5-6` head `claude-opus` and `claude-sonnet`, `active`, and `claude-opus-5-5` and `claude-sonnet-5-5` stay `active`.** The `opus` and `sonnet` aliases, and the unknown-id fallback, then resolve as Claude Code 2.1.355 already does. Anthropic lists the 5.5 models as Active, retiring not sooner than 2027-09-22 and 2027-09-28, and only AA marks them deprecated. Both 5.6 models join `CLAUDE_LIST_PRICES`: Opus 5.6 at 4 / 20 / 0.20 / 5 / 8 and Sonnet 5.6 at 2 / 10 / 0.10 / 2.50 / 4, the same tiers as 5.5. Claude Code's reported cost matched these prices on every call. Accepted loss: the catalog keeps two same-priced, weaker heads that AA marks deprecated.
- **`gpt-6.3-astra` enters the Codex catalog, anchored on `claude-fable-5-2`, ahead of `gpt-6.2-astra` in table order.** Efforts are `low medium high xhigh max ultra`, and the status is `active`. On v5.1, under §3's rule (`equivalent` means at most 1.00 apart), the edges are: `low` 38.63 vs 50.64 `downgrade`; `medium` 53.68 vs 53.54, `high` 57.64 vs 58.05, `xhigh` 58.93 vs 58.99 and `max` 61.46 vs 61.62, each `equivalent`; and `ultra` → `max` `equivalent` (inferred). `gpt-6.2-astra` stays `active` and keeps its edges, recorded on v5.0.2, for the spoke → hub fallback. Accepted loss: **Opus 5.6 and Sonnet 5.6 get no Codex route**, and so neither do the new defaults. GPT-6.3 Astra sits 3 to 5 points under Opus 5.6 from `medium` up and 20 points under it at `low`. Rejected: anchoring GPT-6.3 Astra on Opus 5.6. Every effort would be a `downgrade`, so the route would never serve under `allowDowngrade: false`, and Fable 5.2 would keep a deprecated anchor. `persistent` is left out, because no AA score places it and no other entry offers it. It is a follow-up named in phase-02's handoff.
- **GPT-6.3 Astra is catalogued from codex 0.179.0's bundled catalog.** The catalog was read unpacked from the npm package, not run (reading §5). The installed codex 0.172.0 does not ship the model, and its minimal client is 0.177.0. This is the same kind of departure from the installed-client rule as GPT-6.2 was, and the record says so. Accepted loss: no real call confirms its efforts, and an operator on codex older than 0.177.0 sees the phase fail loudly. `docs/upgrading.md` names the version.
- **The other anchors keep their Claude entry, re-read on v5.1.**
    - `gpt-6.2-sol` → `claude-opus-5-5` stays `upgrade` / `upgrade` / `upgrade` / `downgrade` / `downgrade` (35.91/47.89/51.06/51.79/53.81 against 31.77/44.71/47.64/53.57/55.13). Sonnet 5.6 sits closer at `medium` and `high`, but Opus 5.5 is closer over the whole ladder: a total distance of 13.84 points against 25.32.
    - `gpt-6.1-terra` → `claude-sonnet-5-5` becomes `upgrade` / `upgrade` / **`equivalent`** / `downgrade` / `downgrade` (`high` is 37.93 vs 37.67).
    - `gpt-6-luna` → `claude-haiku-5-5` stays `downgrade` at every effort.
    - An anchor with no v5.1 score keeps its v5.0.2 figures, with the scale named beside them. These are `gpt-6.2-astra`, `gpt-6.1-sol`, `gpt-6-astra` and `gpt-6-sol`, plus the Mistral Flash and Large rows.
    - Accepted loss: §3 rests on two scales that AA says are not comparable, each named on its row.
- **Built-in defaults move to 5.6 at the same effort.**
    - Code review, plan adjustment, decide and headless authoring move from `claude-opus-5-5` `high` to `claude-opus-5-6` `high`. On v5.1 that is 61.20 against 47.64, at $1,561.21 against $2,703.71 to run the index.
    - Compliance review, decide verdicts and `PHASE_MODEL_POLICY.defaultAssignment` move from `claude-sonnet-5-5` `medium` to `claude-sonnet-5-6` `medium`: 49.07 against 27.87, at $509.91 against $607.46.
    - Plan extraction stays on `claude-haiku-5-5` `low`.
    - Accepted loss: an organisation under zero data retention gets a 400 on every Opus default, so it must set `review.code` and `authoring.*` itself and pass `--model` to adjust-plan and decide. An Enterprise organisation must first turn the models on. With the default priority (`mistral-vibe`, `codex-cli`, `claude-code`), a default phase that reaches Codex as `gpt-6.1-terra` today stays on Claude Code.
    - Rejected: Opus 5.6 at `medium`, which gives up 2.29 points (58.91 against 61.20) to save 25% of the index cost ($1,173.36 against $1,561.21).
- **The planning skill's model-choice lines follow the family heads.** `PHASE_MODEL_POLICY.stronger` moves from `claude-opus-5-5` to `claude-opus-5-6`, because it names the Opus head. `lighter` stays `claude-haiku-5-5`. The rendered block is regenerated by `pnpm gen:model-catalog`, never edited by hand. Accepted loss: the same zero-data-retention 400 on a phase that takes the stronger recommendation.
- **Structured answers on 5.6.** Phase-03 checks, with a test, that every answer schema handed to Claude Code uses only standard JSON Schema keywords and never `nullable`. It also checks that phax sets no thinking-off option. If a nonstandard keyword turns up, it is removed in `claudeAnswerSchema`, the one Claude-only transform, and never in the published answer schemas, whose shapes are released. An operator's own `CLAUDE_CODE_EXTRA_BODY` still passes through unchanged, and `docs/upgrading.md` warns about it. Accepted loss: phax does not guard an operator's environment.
- **Every active Claude entry stays listed in the record's §4 cost table.** `tests/unit/modelCatalogDefaults.test.ts` requires this, so phase-01 adds price-only rows for the two 5.6 entries, marked not scored on v5.0.2. Phase-03 then rebuilds the whole table on v5.1. Accepted loss: for the length of one phase, §4 shows the 5.6 entries without scores.
- **The real-provider check stays out of the gates.** The gates never call a real provider. Phase-03's handoff names one real `phax review-compliance` and one real `phax review-code --headless` on the new defaults as the operator's post-merge check. Accepted loss: the merged defaults are unexercised against the live models until the operator runs it.
- **This plan's phases name only models in phax 0.51.0's catalog** (`claude-sonnet-5-5`), because the run-start preflight checks phases against the installed binary's catalog, which does not know the 5.6 ids.

---

## phase-01 — Claude Opus 5.6 and Sonnet 5.6 at the head of their families {#phase-01-claude-entries}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium

Register `claude-opus-5-6` and `claude-sonnet-5-6` as the first entries of `claude-opus` and `claude-sonnet`, with their list prices. The `opus` and `sonnet` aliases and the unknown-id fallbacks then resolve to 5.6, while Opus 5.5 and Sonnet 5.5 stay active and resolve exactly.

### Detailed instructions

- Read `docs/research/catalog-reading-2026-12-22.md` §1 and §2 first. Use only the figures they hold.
- **Catalog** (`src/domain/routing/defaults.ts`, `DEFAULT_PROVIDER_CONFIG.providers["claude-code"]`):
    - Prepend `{ id: "claude-opus-5-6", efforts: ["low", "medium", "high", "xhigh", "max", "ultracode"], status: "active" }` to `claude-opus`. The order becomes `claude-opus-5-6`, `claude-opus-5-5`, `claude-opus-5`, `claude-opus-4-8`.
    - Prepend the same shape with id `claude-sonnet-5-6` to `claude-sonnet`. The order becomes `claude-sonnet-5-6`, `claude-sonnet-5-5`, `claude-sonnet-5`, `claude-sonnet-4-6`.
    - Leave every other entry unchanged.
    - Rewrite the comment above `families` to say three things: every entry is active; the 5.6 entries rest on real Claude Code 2.1.355 calls of 2026-12-22, because 2.1.355 holds its model table as bytecode; and the other entries rest on 2.1.332's table, read 2026-12-01.
    - Do not touch the equivalence table (phase-02), `requestedModelNormalization`, the families' types or the effort schemas.
- **Prices** (`src/domain/routing/prices.ts`, `CLAUDE_LIST_PRICES`): add `"claude-opus-5-6": price(4, 20, 0.2, 5, 8)` above `claude-opus-5-5`, and `"claude-sonnet-5-6": price(2, 10, 0.1, 2.5, 4)` above `claude-sonnet-5-5`. The figures are from reading §2's price table and §1's costUSD check.
- **Regenerate** with `pnpm gen:model-catalog`. Never edit the generated regions of `.claude/skills/phax-planning/SKILL.md` by hand. `PHASE_MODEL_POLICY` does not change in this phase.
- **Reference page, §2 claude-code** (`docs/model-catalog.md`):
    - Add a `claude-opus-5-6` row above `claude-opus-5-5`, and a `claude-sonnet-5-6` row above `claude-sonnet-5-5`. Efforts: `low medium high xhigh max ultracode`.
    - Read from: real Claude Code 2.1.355 calls on 2026-12-22, `claude -p --model <id> --effort <level> --output-format json`. Each of `low`/`medium`/`high`/`xhigh`/`max` exited 0, answered OK and had `modelUsage` keyed on the id. Opus 5.6 also took `ultracode` with no warning, and `ultracode` is listed because §2's rule puts it wherever `xhigh` is. The `costUSD` matched `tier_4_20_cache_read_0_20` (Opus) or `tier_2_10_cache_read_0_10` (Sonnet). Context 1,000,000, max output 128,000. Released 2026-12-21, no dated variant. First Claude Code version that knows the id: 2.1.354.
    - Since: 2026-12-22 refresh.
- **Reference page, §2 claude-code prose** (`docs/model-catalog.md`):
    - Rewrite the paragraph above the table. Claude Code 2.1.355 holds its model table as bytecode, so the 5.6 rows rest on real calls. The other rows keep their 2.1.332 table reading of 2026-12-01.
    - In the newest-first paragraph under the table, `opus` now resolves to `claude-opus-5-6` and `sonnet` to `claude-sonnet-5-6`. Name the reading §1's alias calls as the check.
    - Append to the `claude-opus-5-5` and `claude-sonnet-5-5` rows that each is kept active on purpose. Anthropic lists them as Active, retiring not sooner than 2027-09-22 and 2027-09-28 respectively, and only AA marks them deprecated (reading §2).
    - Follow the write-docs skill: rewrite a whole paragraph when you touch it.
- **Decision record, §1** (`docs/model-catalog-record.md`): rewrite the Claude Code row.
    - The binary's model table can no longer be read from 2.1.355 on.
    - A Claude entry is now read from four sources: one real call per effort (`claude -p --model <id> --effort <level> --output-format json "Reply with the single word OK."` in an empty folder); the `modelUsage` key; the stderr warning Claude Code prints for an effort it does not know; and the reported `costUSD` against the list price.
    - The changelog gives the first version that knows an id, and alias calls (`--model opus`, `--model sonnet`) give the alias targets.
    - Keep the 2.1.332 reading as the source of the entries read on 2026-12-01.
    - Leave the Capability axis row to phase-02.
- **Decision record, §5 step 2** (`docs/model-catalog-record.md`): say how the next refresh reads a Claude entry, by the real calls described in §1. Note that the JSON output does not echo the effort sent, so a call shows that Claude Code accepted the level, not what the API received.
- **Decision record, §4 cost table** (`docs/model-catalog-record.md`): `tests/unit/modelCatalogDefaults.test.ts` requires every active Claude entry to be listed, so add one row each.
    - `claude-opus-5-6`: price `4 / 20 (cache hit 0.20)`, Intelligence Index cell `not scored on v5.0.2`, the other cells `no row`.
    - `claude-sonnet-5-6`: price `2 / 10 (cache hit 0.10)`, the same placeholders.
    - Do not change the table header, the job table or any justification. Phase-03 rebuilds §4 on v5.1.
- **Routing doc** (`docs/model-routing.md`): in the versioned catalog JSON excerpt, prepend `claude-sonnet-5-6` and `claude-opus-5-6` to their families with their real efforts. Wherever the page states what `opus` or `sonnet` resolves to, say 5.6.
- **Model-routing skill** (`.claude/skills/model-routing/SKILL.md`): the worked-example row for `claude-opus-5-5` / `ultracode` becomes `claude-opus-5-6` / `ultracode` → claude-code, `claude-opus-5-6`, `ultracode`, `exact`, route `direct`. Change nothing else in the skill.
- **Tests.** Write these first and confirm they fail on the current catalog.
    - `tests/unit/routing/effortLevels.test.ts`: `effortsFor` of each 5.6 id equals `["low", "medium", "high", "xhigh", "max", "ultracode"]`, and both ids join the active-status list.
    - `tests/unit/routing/catalog.test.ts`: `familyOfId` maps `claude-opus-5-6` → `claude-opus` and `claude-sonnet-5-6` → `claude-sonnet`.
    - `tests/unit/routing/resolve.test.ts`: update the alias tests. `opus`/`high` → `claude-opus-5-6` and `sonnet`/`medium` → `claude-sonnet-5-6`, both `equivalent`, via `requestedModelNormalization`.
    - Also in `resolve.test.ts`: update the unknown-id fallback (`totally-unknown-model` → `claude-sonnet-5-6`) and the unknown opus id (`claude-opus-9-9` → `claude-opus-5-6`). Add exact resolution, claude-only priority, for `claude-opus-5-6`/`high` and `claude-sonnet-5-6`/`medium`. Keep `claude-opus-5-5`/`xhigh` and `claude-sonnet-5-5`/`medium` resolving to themselves `exact`.
    - `tests/unit/routing/sameFamilyPreservation.test.ts`: `claude-opus-5-6`/`ultracode` and `claude-sonnet-5-6`/`ultracode` stay on claude-code at `ultracode`, with every provider enabled and codex or vibe first.
    - `tests/unit/routing/prices.test.ts`: `listPriceFor("claude-opus-5-6")` and `listPriceFor("claude-sonnet-5-6")` return the prices above, including through a `[1m]` suffix.
    - `tests/unit/skills.test.ts`: the generated table contains `claude-opus-5-6` and `claude-sonnet-5-6`.
    - Fix any other test that depended on 5.5 being its family's first entry, and name each one in the handoff. Leave tests that use a 5.5 id as an arbitrary valid id alone.

### Planned files to create

- (none)

### Planned files to edit

- `src/domain/routing/defaults.ts`
- `src/domain/routing/prices.ts`
- `.claude/skills/phax-planning/SKILL.md`
- `.claude/skills/model-routing/SKILL.md`
- `docs/model-catalog.md`
- `docs/model-catalog-record.md`
- `docs/model-routing.md`
- `tests/unit/routing/effortLevels.test.ts`
- `tests/unit/routing/catalog.test.ts`
- `tests/unit/routing/resolve.test.ts`
- `tests/unit/routing/sameFamilyPreservation.test.ts`
- `tests/unit/routing/prices.test.ts`
- `tests/unit/skills.test.ts`

### Optional files that may be edited

- `tests/unit/routing/preflight.test.ts`
- `tests/unit/routing/catalogRefresh.test.ts`
- `tests/unit/routing/providerSetup.test.ts`
- `tests/unit/routing/securityFallback.test.ts`
- `tests/unit/decide/model.test.ts`
- `tests/unit/cli/agent.test.ts`
- `tests/unit/generateModelCatalog.test.ts`
- `tests/unit/modelCatalogDefaults.test.ts`
- `tests/integration/agentSetupProviders.test.ts`
- `tests/integration/routing.test.ts`

### Boundary contracts

Producer: `DEFAULT_PROVIDER_CONFIG` lists `claude-opus-5-6` first in `claude-opus` and `claude-sonnet-5-6` first in `claude-sonnet`, each with the six-effort ladder, and `CLAUDE_LIST_PRICES` prices both. Consumers:

- `pickActiveEntry`, which treats the first active entry as the target of an alias and of the unknown-id fallback;
- the run preflight and `phax plans lint`, which accept the ids at each listed effort;
- the cost ledger, which prices a stream naming them;
- phase-03's defaults, which name both ids;
- `pnpm gen:model-catalog`, which renders them into the planner's table.

### Test strategy

- each 5.6 id lists exactly low, medium, high, xhigh, max and ultracode and is active — small · example · the expected effort array and status · in-phase
- opus and sonnet aliases, and the unknown-id fallbacks of both families, resolve to the 5.6 entry — small · table · expected concrete model and relationship per request · in-phase
- Opus 5.5, Sonnet 5.5, Opus 5.6 and Sonnet 5.6 each resolve exactly to themselves on claude-code — small · table · selected model equals requested model, relationship exact · in-phase
- ultracode on either 5.6 entry never leaves claude-code, whatever the priority — small · example · selected provider claude-code at ultracode · in-phase
- both 5.6 ids are priced at the reading's list prices, with or without a bracketed suffix — small · example · the reading §2 price table · in-phase
- the planner's generated table lists both 5.6 ids and the record's §4 cost table still lists every active Claude entry — small · example · skill content and modelCatalogDefaults.test.ts · in-phase

### Implementation order

1. Failing tests.
2. Prepend the two catalog entries and their comment.
3. Add the two prices.
4. `pnpm gen:model-catalog`.
5. `docs/model-catalog.md` §2, the record's §1, §4 rows and §5, then `docs/model-routing.md` and the model-routing skill row.

### Excluded scope

- The equivalence table, GPT-6.3 Astra and the v5.1 anchor re-read (phase-02).
- The built-in defaults, `PHASE_MODEL_POLICY`, help strings, `docs/upgrading.md`, the record's §4 rebuild and the §6 log row (phase-03).
- Deprecating Opus 5.5 or Sonnet 5.5, or changing any other family.
- Rewriting fixtures that use a 5.5 id as an arbitrary valid id.

### Verification

Run from the repository root, a resolution of `opus` at `high` lands on `claude-opus-5-6` and one of `sonnet` at `medium` on `claude-sonnet-5-6`. `claude-opus-5-5` at `high` still resolves to itself `exact`. The unit tests above show this, and `pnpm gen:model-catalog --check` reports no drift.

### Expected handoff content

- The committed `claude-opus` and `claude-sonnet` arrays, in order, and the two `CLAUDE_LIST_PRICES` lines.
- Every test changed because a 5.6 entry now heads its family, with the reason.
- The text of the record's new §1 Claude Code row and §5 step 2.
- The two placeholder rows added to the record's §4 cost table, for phase-03 to replace.
- Confirmation that `pnpm gen:model-catalog --check` passed.
- Any deviation from the planned file lists, with the reason.

### Commit subject

`feat(routing): add Claude Opus 5.6 and Sonnet 5.6 at the head of their families`

### Commit body

Register claude-opus-5-6 and claude-sonnet-5-6 with the
low|medium|high|xhigh|max|ultracode ladder, first in claude-opus and
claude-sonnet, and price them at Opus 5.5's and Sonnet 5.5's tiers.
Claude Code 2.1.355 holds its model table as bytecode, so the entries
rest on real calls of 2026-12-22: each level answered on the id, and
the reported cost matched the list price.

pickActiveEntry resolves aliases and unknown ids to a family's first
active entry, so opus and sonnet now resolve to 5.6, as in Claude Code.
Opus 5.5 and Sonnet 5.5 stay active: Anthropic still serves them.
Regenerate the planner table and record the entries and the new way
to read a Claude entry in the model catalog pages.

---

## phase-02 — GPT-6.3 Astra on Fable 5.2 and the anchors re-read on v5.1 {#phase-02-codex-anchors}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium

Catalogue `gpt-6.3-astra` and anchor it on `claude-fable-5-2` ahead of `gpt-6.2-astra`, so a Fable 5.2 request with Codex ahead reaches GPT-6.3 Astra, labelled per effort. Re-read every other Codex anchor on AA's Intelligence Index v5.1, so that `gpt-6.1-terra` at `high` becomes `equivalent`. Opus 5.6 and Sonnet 5.6 stay without a Codex route.

### Detailed instructions

- Read `docs/research/catalog-reading-2026-12-22.md` §3 and §5 first, and the record's §3 rules (`docs/model-catalog-record.md`): efforts straight across, `ultra` → `max`, `ultracode` never anchored, `equivalent` at most 1.00 apart, keys newest first. Use only the reading's figures.
- **Codex catalog** (`src/domain/routing/defaults.ts`, `codex-cli` → `openai-gpt`): prepend `{ id: "gpt-6.3-astra", efforts: ["low", "medium", "high", "xhigh", "max", "ultra"], status: "active" }`. Leave `persistent` out, and leave every other entry and its status unchanged; `gpt-6.2-astra` stays `active`. Rewrite the family comment. GPT-6.3 Astra is read from codex 0.179.0's bundled catalog: the npm package `@openai/codex@0.179.0-darwin-arm64`, unpacked and not run, with default `low`, minimal client 0.177.0 and context 272,000. The installed codex 0.172.0 does not ship it, so its efforts are unconfirmed by a real call, as GPT-6.2's were.
- **Equivalence** (`DEFAULT_MODEL_ROUTING.equivalence`): add `"gpt-6.3-astra"` as the first key, above `gpt-6.2-sol`.
    - `low` → `claude-fable-5-2` `low` `downgrade`.
    - `medium`, `high`, `xhigh` and `max` → `claude-fable-5-2` at the same effort, `equivalent`.
    - `ultra` → `claude-fable-5-2` `max` `equivalent`.
    - Its comment: GPT-6.3 Astra 38.63/53.68/57.64/58.93/61.46 against Fable 5.2 50.64/53.54/58.05/58.99/61.62 on v5.1. Mean gap to Fable 5.2 is 2.56, against 3.83 to Sonnet 5.6 and 7.06 to Opus 5.6. It is listed first so that Fable 5.2 reaches it before `gpt-6.2-astra`.
- **Re-read on v5.1**, keeping each anchor's Claude entry. Rewrite each comment with the v5.1 figures and name the scale.
    - `gpt-6.2-sol` → `claude-opus-5-5`: relations unchanged, `upgrade` / `upgrade` / `upgrade` / `downgrade` / `downgrade`, and `ultra` `downgrade`. Figures: 35.91/47.89/51.06/51.79/53.81 against 31.77/44.71/47.64/53.57/55.13. Opus 5.5 is closer over the ladder, at a total distance of 13.84 against 25.32 for Sonnet 5.6, though Sonnet 5.6 is closer at `medium` and `high`.
    - `gpt-6.1-terra` → `claude-sonnet-5-5`: `high` becomes `equivalent` (37.93 vs 37.67). The rest stays `upgrade` / `upgrade` / … / `downgrade` / `downgrade`, and `ultra` `downgrade`. Figures: 25.02/33.70/37.93/41.07/46.99 against 23.09/27.87/37.67/46.40/51.96.
    - `gpt-6-luna` → `claude-haiku-5-5`: `downgrade` at every effort. Figures: 8.92/16.28/18.77/20.57/24.39 against 17.17/22.10/26.26/31.21/34.05.
    - `gpt-6.2-astra`, `gpt-6.1-sol`, `gpt-6-astra` and `gpt-6-sol` have no v5.1 score. Keep their edges and v5.0.2 figures, and say in each comment that the figures are v5.0.2, read 2026-12-01.
    - Rewrite the table's header comment to say the same: active anchors on v5.1 where AA scores the spoke, else v5.0.2.
    - Do not touch the GPT-5.6, `gpt-5.5` or Mistral edges.
- **Do not change** `hubToSpoke`, `spokeToHub`, `equivalentFor` or `resolveModel`.
- **Regenerate** with `pnpm gen:model-catalog`, which adds `gpt-6.3-astra` to the skill's table.
- **Reference page** (`docs/model-catalog.md`):
    - §2 codex-cli: add a `gpt-6.3-astra` row first. Efforts `low medium high xhigh max ultra`, status `active`. Read from: codex 0.179.0's bundled catalog from the npm package, not run (reading §5), with `visibility: list`, default `low`, minimal client 0.177.0 and context 272,000 (max 872,000). Its `persistent` effort is not catalogued: no AA score places it and no other entry offers it. Real call: not confirmed, because the installed codex 0.172.0 does not ship it. Since: 2026-12-22 refresh.
    - Rewrite the GPT-6.2 departure paragraph so that it covers GPT-6.3 Astra too.
    - Add to the `gpt-6.2-astra` row that codex 0.179.0 still lists it with no `upgrade`, while AA marks it deprecated, `deprecatedTo: gpt-6-3-astra`, and gives it no v5.1 score. It stays `active`.
- **Reference page, §3** (`docs/model-catalog.md`):
    - The `claude-fable-5-2` row of 'Which Claude entries reach Codex' becomes `gpt-6.3-astra`, `downgrade` / `equivalent` / `equivalent` / `equivalent` / `equivalent`. The `claude-sonnet-5-5` row becomes `upgrade` / `upgrade` / `equivalent` / `downgrade` / `downgrade`.
    - Say that `gpt-6.2-astra`'s edges now serve its own spoke → hub fallback only.
    - In the no-Codex-route list, add `claude-opus-5-6` and `claude-sonnet-5-6`. No Codex spoke anchors them: GPT-6.3 Astra sits 3 to 5 points under Opus 5.6 from `medium` up and 20 points under it at `low`, so it was anchored on Fable 5.2.
    - Rewrite the `allowDowngrade: false` paragraph for the new edges: Fable 5.2 now routes at `medium` to `max`, and Sonnet 5.5 at `high` routes as `equivalent`. Leave its sentence on the planning skill's default phase assignment to phase-03.
- **Decision record, §1** (`docs/model-catalog-record.md`):
    - The Capability axis row becomes AA Intelligence Index **v5.1**, read 2026-12-22. Note AA's statement that v5.1 is not comparable with v5.0.2, and what changed: FrontierPhysics replaces CritPt v2, AutomationBench-AA moves to v1.5, and GDP.pdf moves to v1.1. Anchors without a v5.1 score keep their v5.0.2 basis of 2026-12-01.
    - Rewrite the Codex row to add codex 0.179.0's bundled catalog from the npm package as the source of `gpt-6.3-astra`.
- **Decision record, §3** (`docs/model-catalog-record.md`):
    - Rewrite the 'One read' paragraph: two scales now, each named on its row.
    - Replace the hub score list with the v5.1 figures of reading §3: Opus 5.6, Sonnet 5.6, Fable 5.2, Opus 5.5, Sonnet 5.5 and Haiku 5.5. The other Claude entries are not scored on v5.1.
    - Add a `gpt-6.3-astra` row first: anchor `claude-fable-5-2`, the per-effort edges with their figures and relations, `ultra` → `max` `equivalent` (inferred). Basis: 'AA Intelligence Index v5.1, read 2026-12-22 (reading §3)', with mean gaps of 2.56 to Fable 5.2, 3.83 to Sonnet 5.6 and 7.06 to Opus 5.6. Since: 2026-12-22 refresh.
    - Rewrite the `gpt-6.2-sol`, `gpt-6.1-terra` and `gpt-6-luna` rows on v5.1 with the figures above. Their basis reads 'AA Intelligence Index v5.1, read 2026-12-22'.
    - The Sol row states the 13.84 against 25.32 total distance to Opus 5.5 and Sonnet 5.6. The Terra row says `high` turned `equivalent` on the re-read. Append 're-read 2026-12-22' to each Since cell.
    - Leave the `gpt-6.2-astra`, `gpt-6.1-sol`, `gpt-6-astra` and `gpt-6-sol` rows on their v5.0.2 basis, and add that AA publishes no v5.1 score for them. Keep the Mistral and deprecated rows' basis as is.
    - Add a paragraph: Opus 5.6 and Sonnet 5.6 have no Codex route, and why (the GPT-6.3 Astra gaps above, and the rejected Opus 5.6 anchor, which would be `downgrade` at every effort and leave Fable 5.2 on a deprecated anchor).
- **Decision record, §5:** add a step. When AA changes its index version, re-read every anchor on the new version, and keep an unscored spoke on its last scale with that scale named on its row.
- **Routing doc** (`docs/model-routing.md`):
    - The families table's `claude-fable` row names `gpt-6.3-astra`.
    - Example 8 (`claude-sonnet-5-5`/`high`, codex-cli first) now reads relation `equivalent`, and it routes under `allowDowngrade: false` as well.
    - Fix any other sentence that names Fable 5.2's spoke or Terra's `high` relation.
- **Tests.** Write these first.
    - `tests/unit/routing/catalog.test.ts`, hub → spoke, table-driven: `claude-fable-5-2` at `low`/`medium`/`high`/`xhigh`/`max` → `gpt-6.3-astra` at the same effort, `downgrade` at `low` and `equivalent` elsewhere. This replaces the two tests that expect `gpt-6.2-astra`. `claude-fable-5-2`/`ultracode` has no openai-gpt anchor.
    - In `catalog.test.ts`, for each of `claude-opus-5-6` and `claude-sonnet-5-6` and each effort `low` to `max` plus `ultracode`, `equivalentFor(…, "openai-gpt", …)` is `undefined`.
    - Also in `catalog.test.ts`: `claude-sonnet-5-5`/`high` → `gpt-6.1-terra`/`high` `equivalent`, with the table-driven Terra test updated. Spoke → hub: `gpt-6.3-astra`/`ultra` → `claude-fable-5-2`/`max` `equivalent`, never `ultracode`, and `gpt-6.2-astra` still falls back to `claude-fable-5-2`.
    - `tests/unit/routing/resolve.test.ts`, with codex-cli enabled and first and mistral-vibe disabled: `claude-fable-5-2`/`high` → `codex-cli` `gpt-6.3-astra` `equivalent` under `allowDowngrade` true and false. `claude-fable-5-2`/`low` → `gpt-6.3-astra` `downgrade` under true, and stays on claude-code under false.
    - Also in `resolve.test.ts`: `claude-opus-5-6`/`high` and `claude-sonnet-5-6`/`medium` stay on `claude-code` `exact`. `claude-sonnet-5-5`/`high` → `gpt-6.1-terra` `equivalent`, also under `allowDowngrade: false`. `gpt-6.3-astra`/`medium` with codex disabled → `claude-code` `claude-fable-5-2` `medium` `equivalent`.
    - `tests/unit/routing/sameFamilyPreservation.test.ts`: `gpt-6.3-astra`/`ultra` falling back to Claude lands on `claude-fable-5-2` at `max`, never `ultracode`.
    - `tests/unit/routing/catalogRefresh.test.ts`: prepend `gpt-6.3-astra` to `EXPECTED_CODEX`, and update the header comment. The anchors test adds `gpt-6.3-astra` → `claude-fable-5-2`. The §3 basis test now expects 8 active openai-gpt spokes. The rows of `gpt-6.3-astra`, `gpt-6.2-sol`, `gpt-6.1-terra` and `gpt-6-luna` must name 'AA Intelligence Index v5.1, read 2026-12-22'. The other four must name 'AA Intelligence Index v5.0.2, read 2026-12-01'.
    - `tests/unit/routing/effortLevels.test.ts`: `gpt-6.3-astra`'s efforts, and the id joins the active list.
    - Any other test pinned to Fable 5.2 → GPT-6.2 Astra or to Terra's `high` relation moves to the new edge. Name each one in the handoff.

### Planned files to create

- (none)

### Planned files to edit

- `src/domain/routing/defaults.ts`
- `.claude/skills/phax-planning/SKILL.md`
- `docs/model-catalog.md`
- `docs/model-catalog-record.md`
- `docs/model-routing.md`
- `tests/unit/routing/catalog.test.ts`
- `tests/unit/routing/resolve.test.ts`
- `tests/unit/routing/sameFamilyPreservation.test.ts`
- `tests/unit/routing/catalogRefresh.test.ts`
- `tests/unit/routing/effortLevels.test.ts`

### Optional files that may be edited

- `tests/unit/routing/preflight.test.ts`
- `tests/unit/routing/securityFallback.test.ts`
- `tests/unit/routing/providerSetup.test.ts`
- `tests/unit/routing/mistralFiveRouting.test.ts`
- `tests/unit/routing/mistralFiveRecord.test.ts`
- `tests/unit/routing/e2eFixtureRouting.test.ts`
- `tests/unit/cli/agentResolveRoute.test.ts`
- `tests/unit/cli/agent.test.ts`
- `tests/integration/routing.test.ts`
- `tests/integration/agentSetupProviders.test.ts`
- `.claude/skills/model-routing/SKILL.md`
- `README.md`

### Boundary contracts

Producer: `DEFAULT_PROVIDER_CONFIG` lists `gpt-6.3-astra` first in `openai-gpt`. `DEFAULT_MODEL_ROUTING.equivalence` lists `gpt-6.3-astra` first, anchored on `claude-fable-5-2`, which must exist. It also re-labels Terra's `high` edge. Consumers, all unchanged in code:

- `hubToSpoke`/`equivalentFor`, which take the first exact edge in key order;
- `resolveModel` and `phax agent resolve`;
- `preflightPhaseModels`, which finds a Codex route for Fable 5.2 through GPT-6.3 Astra and none for Opus 5.6 or Sonnet 5.6;
- `phax agent setup providers`, which brings `gpt-6.3-astra` into an existing providers.json.

### Test strategy

- Fable 5.2 at each effort from low to max reaches gpt-6.3-astra at the same effort, downgrade at low and equivalent above — small · table · the operator's per-effort relation table on v5.1 · in-phase
- Opus 5.6 and Sonnet 5.6 have no openai-gpt spoke at any effort, and stay on claude-code with codex first — small · table · equivalentFor undefined and resolution exact on claude-code · in-phase
- Sonnet 5.5 at high reaches gpt-6.1-terra labelled equivalent, under allowDowngrade true and false — small · example · expected selected model and relationship · in-phase
- every ultra edge maps to max with max's relation, and gpt-6.3-astra ultra falls back to Fable 5.2 max, never ultracode — small · example · equivalence table and fallback resolution · in-phase
- the Codex catalog lists gpt-6.3-astra first with its six efforts, keys stay newest first, and each active spoke's §3 row names its scale and read date — small · table · EXPECTED_CODEX and the record's §3 rows · in-phase

### Implementation order

1. Failing tests.
2. Catalog entry and the `gpt-6.3-astra` edges.
3. Re-labelled Terra edge and the v5.1 comments.
4. `pnpm gen:model-catalog`.
5. `docs/model-catalog.md` §2 and §3.
6. `docs/model-catalog-record.md` §1, §3 and §5.
7. `docs/model-routing.md`.

### Excluded scope

- Re-anchoring any spoke on another Claude entry, including GPT-6.2 Sol on Sonnet 5.6.
- Cataloguing the `persistent` effort.
- Deprecating `gpt-6.2-astra` or any other entry.
- Any change to `hubToSpoke`, `equivalentFor` or the resolution algorithm.
- Defaults, the planning skill's prose, `docs/upgrading.md`, the record's §4 and §6 (phase-03).
- Any live Codex call.

### Verification

With codex-cli enabled and first, `claude-fable-5-2` at `high` resolves to `gpt-6.3-astra` labelled `equivalent`, and `claude-opus-5-6` at `high` stays on claude-code `exact`. `claude-sonnet-5-5` at `high` resolves to `gpt-6.1-terra` labelled `equivalent` even with `allowDowngrade: false`. The unit tests above show each case. `pnpm gen:model-catalog --check` reports no drift.

### Expected handoff content

- The committed `gpt-6.3-astra` catalog entry and equivalence block, and the re-labelled `gpt-6.1-terra` block.
- Which Claude (entry, effort) pairs now reach which Codex spoke, and confirmation that no edge targets `claude-opus-5-6` or `claude-sonnet-5-6`.
- The anchors kept on v5.0.2 and the ones re-read on v5.1.
- **Follow-up, not done:** GPT-6.3 Astra's `persistent` effort is not catalogued. No AA score places it and no other entry offers it. Revisit it when an index scores it or phax maps it.
- Every test changed, with the reason.
- Any deviation from the planned file lists, with the reason.

### Commit subject

`feat(routing): anchor GPT-6.3 Astra on Fable 5.2 and re-read the anchors on AA v5.1`

### Commit body

Catalogue gpt-6.3-astra from codex 0.179.0's bundled catalog
(low|medium|high|xhigh|max|ultra; persistent left out) and anchor it on
claude-fable-5-2 ahead of gpt-6.2-astra: downgrade at low, equivalent
from medium up on the AA Intelligence Index v5.1, read 2026-12-22.
Fable 5.2 now reaches GPT-6.3 Astra first; gpt-6.2-astra stays active
for its spoke-to-hub fallback.

Re-read the scored anchors on v5.1 without moving them: GPT-6.2 Sol
stays on Opus 5.5, Luna on Haiku 5.5, and Terra on Sonnet 5.5 turns
equivalent at high. Unscored spokes keep their v5.0.2 basis, named on
their rows. Opus 5.6 and Sonnet 5.6 have no Codex route.

---

## phase-03 — Defaults to 5.6, skills, upgrade notes and the record {#phase-03-defaults-and-record}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** high
**Assignment reason:** High effort on the default model: this phase spans code constants, help strings and their generated docs, three skills, the 5.6 safety checks on structured answers, a fan-out of tests pinned to defaults, and a rebuild of the record's §4 on a new index scale, each of which must stay consistent with the others.

Make `claude-opus-5-6` at `high` phax's default for code review, plan adjustment, decide and headless authoring, and `claude-sonnet-5-6` at `medium` its default for compliance review, decide verdicts and the planning skill's default phase assignment. Check that the structured answers phax hands Claude Code are 5.6-safe. Then close the refresh: help strings, skills, README, `docs/upgrading.md`, and the record's §4 rebuilt on v5.1 with its §6 log row.

### Detailed instructions

- Read `docs/research/catalog-reading-2026-12-22.md` §2 (breaking changes) and §3 (v5.1 scores, output tokens, cost to run the index). Use only its figures.
- **Defaults in code:**
    - In `src/schemas/phaxConfig.ts`, set `DEFAULT_CODE_REVIEW_MODEL`, `DEFAULT_AUTHORING_MODEL` and `DEFAULT_DECIDE_MODEL` to `"claude-opus-5-6"`, keeping effort `high`. Set `DEFAULT_COMPLIANCE_REVIEW_MODEL` and `DEFAULT_VERDICTS_MODEL` to `"claude-sonnet-5-6"`, keeping effort `medium`. Leave `DEFAULT_EXTRACT_MODEL` at `claude-haiku-5-5`.
    - In `src/cli/definitions/adjustPlan.ts`, set `DEFAULT_MODEL` to `"claude-opus-5-6"`, keeping `high`.
    - In `src/domain/routing/phaseModelPolicy.ts`, set `defaultAssignment` to `{ model: "claude-sonnet-5-6", effort: "medium" }` and `stronger` to `{ model: "claude-opus-5-6" }`. `lighter` stays `claude-haiku-5-5`.
    - Update each constant's source comment to the 2026-12-22 v5.1 figures.
- **Help strings.** These name a default: `src/cli/definitions/adjustPlan.ts` (`--model` description), `src/cli/definitions/review.ts` (review-code `--model`) and `src/cli/definitions/artifactDecide.ts` (the interactive and verdicts help texts). Move each to the new default. Leave the decide example that passes `--model claude-sonnet-5-5` explicitly as it is. Then run `pnpm gen:usage-spec` and `pnpm docs:cli`, which rewrite `phax.usage.kdl` and `docs/cli/reference.md`. Never edit those two files by hand.
- **Regenerate** with `pnpm gen:model-catalog`, which rewrites the phase-model-policy block of `.claude/skills/phax-planning/SKILL.md`. Outside the generated regions of that skill, move the example phase's `**Recommended model:** claude-sonnet-5-5` line to `claude-sonnet-5-6`, along with any other prose that names the default or stronger model.
- **Other skills.** In `.claude/skills/phax-cli/SKILL.md`, the headless writer default becomes `claude-sonnet-5-6` at `medium`. Change any other line of that skill that names a default this phase moves.
- **Structured answers on 5.6.** In `tests/unit/session/structuredCalls.test.ts`, add a test over every `AnswerFormatId` of `ANSWER_FORMATS` (`src/schemas/answerSchemas.ts`).
    - Walk `claudeAnswerSchema(answerJsonSchema(format))` recursively. Visit only schema positions: the root, values under `properties`, `patternProperties`, `$defs` and `definitions`, `items`, `prefixItems`, `additionalProperties` when it is an object, `not`, `contains`, `propertyNames`, and each member of `anyOf`, `oneOf` and `allOf`.
    - Assert that every keyword used at a schema position is in this allowlist of standard JSON Schema keywords: `$schema`, `$id`, `$ref`, `$defs`, `definitions`, `$comment`, `title`, `description`, `default`, `examples`, `type`, `enum`, `const`, `properties`, `patternProperties`, `additionalProperties`, `required`, `propertyNames`, `minProperties`, `maxProperties`, `items`, `prefixItems`, `contains`, `minItems`, `maxItems`, `uniqueItems`, `anyOf`, `oneOf`, `allOf`, `not`, `pattern`, `minLength`, `maxLength`, `format`, `minimum`, `maximum`, `exclusiveMinimum`, `exclusiveMaximum`, `multipleOf`.
    - Assert in a separate test that `nullable` appears nowhere.
    - If a keyword is found, remove or rewrite it in `claudeAnswerSchema` (`src/domain/session/structuredCalls.ts`), the one Claude-only transform. Never change a published answer schema. Name the keyword in the handoff.
- **Thinking.** In `tests/unit/providers/claudeCode.test.ts`, add a check. For a run, a completion and a resume spawn, the argv phax builds holds no `thinking` token and no `--thinking` flag. The environment phax adds over the inherited one sets neither `CLAUDE_CODE_EXTRA_BODY` nor `MAX_THINKING_TOKENS`. Test this with `projectOnlyEnvironment` (`src/domain/session/claudeProjectOnly.ts`) on an empty inherited environment, which yields only `CLAUDE_CODE_DISABLE_AUTO_MEMORY`. If phax does set one, remove it and say so in the handoff.
- **Tests pinned to a default.** Update each to the new value, keeping its catalog-presence assertion.
    - `tests/unit/schemas/complianceReviewConfig.test.ts`.
    - `tests/unit/cli/adjustPlanDefaults.test.ts`: rename the test to the new model.
    - `tests/unit/loadConfig.test.ts`, the code review pin.
    - `tests/unit/decide/model.test.ts`: the decide and verdicts defaults and their resolutions, with the claude-code-routed verdicts resolution now `claude-sonnet-5-6`. Under the default priority with codex enabled, Sonnet 5.6 at `medium` has no Codex edge, so the result stays on claude-code. Fix any case that expected `gpt-6.1-terra` for the default.
    - `tests/unit/generateModelCatalog.test.ts`: the policy inline snapshot, and the drift test's replaced string, which becomes `` `claude-sonnet-5-6` ``.
    - `tests/unit/routing/mistralFiveRouting.test.ts`: `RECORDED_DEFAULTS` takes the 2026-12-22 values, its comment says they come from §4 as of this refresh, and the no-Mistral-5 check is kept.
    - Run the whole unit and integration suites. Fix every other test that asserts a built-in default in output, such as review, decide, verdicts, authoring and adjust-plan reports, or a `(built-in default)` line, and name each one in the handoff. Leave tests that pass a 5.5 id explicitly alone.
- **README** (`README.md`): the decide default (`claude-opus-5-6` at `high`), the verdicts writer default (`claude-sonnet-5-6` at `medium`), the code review default (`review.code`, `claude-opus-5-6` at `high`) and the compliance review default (`review.compliance`, `claude-sonnet-5-6` at `medium`). Leave example outputs that show an explicitly chosen model.
- **Other docs:**
    - `docs/arbitration.md` names the decide and verdicts defaults and a `(built-in default)` model line; move them.
    - In `docs/model-catalog.md`, the §4 defaults table gets the new picks with their Previous values. Rewrite §3's sentence on the planning skill's default phase assignment: `claude-sonnet-5-6` at `medium` has no Codex or Vibe route, so it stays on Claude Code. Before this refresh, Sonnet 5.5 reached `gpt-6.1-terra` when `codex-cli` was enabled and ahead.
    - Grep `docs/` (except archive, research and blog) for any other sentence that states one of the moved defaults, and fix it.
- **Upgrade notes** (`docs/upgrading.md`): add a section for the release under way, `### 0.52.0` (the version in `package.json`), above `### 0.51.0`. Create it if it does not exist yet. It says four things:
    - **The defaults moved.** Code review, plan adjustment, decide and headless authoring now use `claude-opus-5-6` at `high`. Compliance review, decide verdicts and the planning skill's default phase assignment now use `claude-sonnet-5-6` at `medium`. `opus` and `sonnet` now resolve to 5.6. A default phase no longer reaches Codex as `gpt-6.1-terra`. Name the `phax.json` keys and flags that keep the old models.
    - **Opus 5.6 needs 30-day data retention.** An organisation under zero data retention gets a 400, so it must set `review.code`, `authoring.spec` and `authoring.plan` and pass `--model` to adjust-plan and decide. On Enterprise plans, an admin must turn both 5.6 models on. Sonnet 5.6 cannot turn thinking off, so an operator's own `CLAUDE_CODE_EXTRA_BODY` that disables thinking makes it fail.
    - **Claude Code 2.1.354 or later** is needed for the 5.6 ids.
    - **Codex 0.177.0 or later** is needed for `gpt-6.3-astra`, which Fable 5.2 now reaches first. `phax agent setup providers --yes` brings it into an existing providers.json.
    - Follow the write-docs skill.
- **Decision record, State described** (`docs/model-catalog-record.md`): the record now describes the catalog after this plan, `docs/plans/<this plan's file name>`, using this plan's own stamp. Its figures come from `docs/research/catalog-reading-2026-12-22.md`, except the anchors and rows kept on the 2026-12-01 reading, which are named as such.
- **Decision record, §4 prose:**
    - Every figure now comes from the 2026-12-22 reading on AA Intelligence Index v5.1, which is not comparable with v5.0.2.
    - Prices come from reading §2, plus GPT-6.3 Astra at $8 / $40 as AA lists it.
    - The energy proxy is now the output tokens to run the index (reading §3), since the reading has per-effort token counts.
    - Drop the Coding Agent Index and FrontierCode columns' 2026-12-01 figures. The Coding Agent Index was not read, so say so.
- **Decision record, §4 cost table:** rebuild it. The header names 'AA Intelligence Index v5.1, read 2026-12-22'.
    - Columns: Model; $/1M in / out; Intelligence Index v5.1 low / medium / high / xhigh / max; output tokens to run the index (M) per effort; cost to run the index (USD) per effort.
    - Rows with the reading's figures: `claude-opus-5-6`, `claude-sonnet-5-6`, `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-fable-5-2`, `claude-haiku-5-5`, `gpt-6.3-astra` and `gpt-6.2-sol`. GPT-6.2 Sol's price is the 2026-12-01 reading's 2 / 10, so cite it as the previous reading's §3.5, without a 2026-01 to 2026-11 date.
    - Every other active Claude entry gets a row with its price and `not scored on v5.1`. Replace phase-01's placeholder rows.
- **Decision record, §4 job table.** Every row's justification cites 'AA Intelligence Index v5.1' and '2026-12-22'.
    - **Code review, Plan adjustment, Decide, Headless authoring** → `claude-opus-5-6` `high`, previous `claude-opus-5-5` `high`. Opus 5.6 `high` scores 61.20 against Opus 5.5 `high` 47.64, at the same 4/20. Its index run cost $1,561.21 against $2,703.71, with 35.2M against 54.3M output tokens. Sonnet 5.6 tops out at 59.14 at `max` ($4,953.58). Fable 5.2 `high` scores 58.05 at $7,218.60.
    - The same four rows' rejected option: Opus 5.6 `medium` (58.91, $1,173.36), which gives up 2.29 points to save 25%. Accepted loss: a zero-data-retention organisation gets a 400 and must set the keys or flags itself, and an Enterprise admin must turn the models on.
    - **Compliance review, Decide verdicts, Planning skill default phase assignment** → `claude-sonnet-5-6` `medium`, previous `claude-sonnet-5-5` `medium`. Sonnet 5.6 `medium` scores 49.07 against 27.87, at the same 2/10. Its index run cost $509.91 against $607.46, with 23.2M against 27.3M tokens. Haiku 5.5 tops out at 34.05 at `max` ($1,440.89).
    - The planning skill row also names `stronger` → `claude-opus-5-6` and `lighter` unchanged.
    - **Plan extraction** → `claude-haiku-5-5` `low`, unchanged: the cheapest per token (0.10/0.50), 17.17 at `low` and $111.49 on v5.1.
    - Above the job table, replace 'no default moves' with what moved.
- **Decision record, §6:** append `| 2026-12-22 | Claude Opus 5.6 and Sonnet 5.6 (`opus` → Opus 5.6, `sonnet` → Sonnet 5.6; Opus 5.5 and Sonnet 5.5 kept active; Claude entries now read from real Claude Code calls); GPT-6.3 Astra (`low`…`ultra`, anchored on Fable 5.2: `downgrade` at low, `equivalent` above; ahead of GPT-6.2 Astra); anchors re-read on AA Intelligence Index v5.1 (GPT-6.1 Terra `equivalent` at high; unscored spokes kept on v5.0.2); Opus 5.6 and Sonnet 5.6 without Codex route; defaults → Opus 5.6 `high` (code review, adjust, decide, authoring) and Sonnet 5.6 `medium` (compliance, verdicts, phase default); extraction unchanged | `phax/catalog-opus-sonnet-5-6` |`.
- **`tests/unit/modelCatalogDefaults.test.ts`:** move its date and scale to the new read. Justifications contain '2026-12-22', the cost table's index column contains 'v5.1' and '2026-12-22', and an Intelligence Index justification contains 'Intelligence Index v5.1'. Update the describe names and the header comment. Keep the 'no figure from an earlier read' check. The previous-reading citation of GPT-6.2 Sol's price must stay outside its forbidden date pattern.

### Planned files to create

- (none)

### Planned files to edit

- `src/schemas/phaxConfig.ts`
- `src/cli/definitions/adjustPlan.ts`
- `src/cli/definitions/review.ts`
- `src/cli/definitions/artifactDecide.ts`
- `src/domain/routing/phaseModelPolicy.ts`
- `phax.usage.kdl`
- `docs/cli/reference.md`
- `.claude/skills/phax-planning/SKILL.md`
- `.claude/skills/phax-cli/SKILL.md`
- `README.md`
- `docs/arbitration.md`
- `docs/upgrading.md`
- `docs/model-catalog.md`
- `docs/model-catalog-record.md`
- `tests/unit/session/structuredCalls.test.ts`
- `tests/unit/providers/claudeCode.test.ts`
- `tests/unit/schemas/complianceReviewConfig.test.ts`
- `tests/unit/cli/adjustPlanDefaults.test.ts`
- `tests/unit/loadConfig.test.ts`
- `tests/unit/decide/model.test.ts`
- `tests/unit/generateModelCatalog.test.ts`
- `tests/unit/routing/mistralFiveRouting.test.ts`
- `tests/unit/modelCatalogDefaults.test.ts`

### Optional files that may be edited

- `src/domain/session/structuredCalls.ts`
- `src/domain/session/claudeProjectOnly.ts`
- `src/infra/providers/claudeCode.ts`
- `tests/unit/routing/phaseModelPolicy.test.ts`
- `tests/unit/skills.test.ts`
- `tests/unit/doTask/project.test.ts`
- `tests/unit/cli/reviewCode.test.ts`
- `tests/unit/cli/reviewCompliance.test.ts`
- `tests/unit/cli/artifactDecideVerdicts.test.ts`
- `tests/unit/cli/artifact.test.ts`
- `tests/integration/adjustPlanCommand.test.ts`
- `tests/integration/artifactDecideVerdictsCommand.test.ts`
- `tests/integration/decideVerdicts.test.ts`
- `tests/integration/decideArtifact.test.ts`
- `tests/integration/reviewCompliance.test.ts`
- `tests/integration/reviewCodeHeadless.test.ts`
- `tests/integration/headlessCodeReviewRunEnd.test.ts`
- `tests/integration/authorArtifact.test.ts`
- `tests/integration/codeReviewRecord.test.ts`
- `tests/integration/complianceReviewRecord.test.ts`
- `tests/fixtures/helpTopics/artifact-plans-review.json`
- `docs/model-routing.md`
- `docs/assignment-bounds.md`
- `docs/phax-do.md`
- `docs/plan-estimate.md`
- `docs/revising-drafts.md`
- `.claude/skills/model-routing/SKILL.md`

### Boundary contracts

Producer: the built-in default constants (`src/schemas/phaxConfig.ts`, `src/cli/definitions/adjustPlan.ts`) and `PHASE_MODEL_POLICY`. Consumers:

- `phax review-code`, `phax review-compliance`, `phax adjust-plan`, `phax artifact decide` (interactive and `--verdicts`) and headless authoring, whenever neither `phax.json` nor a flag overrides them;
- `phax plans lint`'s default-assignment warnings;
- the rendered planning skill.

Producer: `claudeAnswerSchema`, which hands Claude Code each answer schema as `--json-schema`. Consumer: the Claude API, which on 5.6 refuses nonstandard keywords with a 400. The contract is the standard JSON Schema vocabulary.

### Test strategy

- each built-in default equals its §4 row, and every row names the 2026-12-22 reading and Intelligence Index v5.1 — small · table · the record's §4 job and cost tables against the constants in code · in-phase
- every answer schema handed to Claude Code uses only standard JSON Schema keywords and never nullable — small · table · a standard-keyword allowlist over all nine answer formats · in-phase
- no Claude Code spawn phax builds turns thinking off by flag or added environment variable — small · example · built argv and projectOnlyEnvironment output · in-phase
- decide verdicts with no flags resolves to claude-sonnet-5-6 at medium on claude-code, and decide to claude-opus-5-6 at high — small · example · expected resolution · in-phase
- the rendered phase-model-policy block names claude-sonnet-5-6 at medium, claude-opus-5-6 and claude-haiku-5-5, and the policy is valid against the catalog — small · example · inline snapshot and phaseModelPolicyFindings empty · in-phase

### Implementation order

1. Pinning tests and the schema-keyword and thinking checks (fix `claudeAnswerSchema` only if a keyword is found).
2. Default constants, the policy and their comments.
3. Help strings, then `pnpm gen:usage-spec` and `pnpm docs:cli`.
4. `pnpm gen:model-catalog`, then the planning and phax-cli skill prose.
5. Other tests that pin a default.
6. README, `docs/arbitration.md`, `docs/model-catalog.md` §3 sentence and §4.
7. `docs/upgrading.md`.
8. `docs/model-catalog-record.md`: State described, §4 prose and both tables, §6 row; then `tests/unit/modelCatalogDefaults.test.ts`.

### Excluded scope

- Any catalog entry or anchor change (phases 01 and 02).
- Changing plan extraction's default.
- Changing a published answer schema or its released snapshot.
- Guarding the operator's own environment variables.
- Running `pnpm test:e2e:real` or any live provider call.
- Archived plans and specs, `docs/blog/` and `docs/research/`.

### Verification

With no `review` or `authoring` key, `phax.json` resolves code review and authoring to `claude-opus-5-6` at `high`, and compliance review to `claude-sonnet-5-6` at `medium`. The unit tests on `resolveCodeReviewConfig`, `resolveComplianceReviewConfig`, `resolveAuthoringConfig` and the decide resolvers show it, and so does `modelCatalogDefaults.test.ts` against §4. The keyword test passes over all nine answer formats. `pnpm gen:model-catalog --check` reports no drift, and the regenerated `phax.usage.kdl` and `docs/cli/reference.md` name the new defaults.

### Expected handoff content

- The final value and effort of each built-in default: code review, plan adjustment, decide, decide verdicts, compliance review, headless authoring, plan extraction, and the planning skill's default, stronger and lighter.
- The result of the structured-answer check: the keywords found, if any, and what changed in `claudeAnswerSchema`. Also the result of the thinking check.
- Every help string changed and confirmation that `pnpm gen:usage-spec` and `pnpm docs:cli` were run.
- Every test changed because a default moved.
- The §6 row text.
- **Post-merge check for the operator, not run by any phase.** The gates never call a real provider, and 5.6 changed API behaviour: 30-day retention on Opus 5.6, thinking that cannot be turned off on Sonnet 5.6, and nonstandard schema keywords answering 400. Run one real `phax review-compliance` and one real `phax review-code --headless` on a finished run with no `review` key in `phax.json`. This confirms that both new defaults answer through `--json-schema` against the live models.
- Any deviation from the planned file lists, with the reason.

### Commit subject

`feat(defaults): move the built-in defaults to Opus 5.6 and Sonnet 5.6`

### Commit body

On the AA Intelligence Index v5.1 (read 2026-12-22), Opus 5.6 at high
scores 61.20 against Opus 5.5's 47.64 at the same per-token price and
about 58% of the index cost; Sonnet 5.6 at medium scores 49.07 against
Sonnet 5.5's 27.87, also cheaper to run. Code review, plan adjustment,
decide and headless authoring move to claude-opus-5-6 high; compliance
review, decide verdicts and the planning skill's default phase
assignment move to claude-sonnet-5-6 medium. Plan extraction stays on
Haiku 5.5 low.

A test now holds every answer schema handed to Claude Code to standard
JSON Schema keywords, which 5.6 requires, and checks that phax never
turns thinking off. Help strings, skills, README and the upgrade notes
follow; the decision record's cost basis is rebuilt on v5.1 and the
refresh is logged.
