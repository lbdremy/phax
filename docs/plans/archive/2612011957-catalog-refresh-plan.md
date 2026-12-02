---
status: Abandoned
source-spec: docs/specs/2612011048-catalog-refresh.md
completes-spec: true
---
# Catalog refresh

Implements the approved spec `catalog-refresh` (docs/specs/2612011048-catalog-refresh.md) in full, in one run. The work comes in three parts, as the spec's planning note suggests. First, the catalog data and its decision record: Codex re-read from codex 0.165.0 plus GPT-6.2, Claude Fable 5.2, Mistral Large 4 in a new `mistral-large` family, mistral-medium-3.5 deprecated, every active anchor on one AA read, the planner table, and the real e2e pairs. Second, the routing behaviour: a disabled provider never runs, Codex runs at the routed effort or refuses, a clear refusal of a Codex model the account does not serve, and setup bringing catalog additions into an existing providers.json. Third, a closing phase that re-points the built-in defaults by cost and adds the refresh-log row, followed by the docs.

Every figure comes from `docs/research/catalog-reading-2026-12-01.md` (committed), read on 2026-12-01. No phase reads the web, the installed clients or `~/.codex`, and a figure that is not in the reading is not used. AA's Intelligence Index on the reading date is **v5.0.2**, not v5.0.1. Every anchor, doc and log row says v5.0.2.

An `acceptance` provider is configured, so the plan uses three acceptance pairs: the catalog routing (phase-02 → phase-03), a disabled provider never runs (phase-04 → phase-05), and Codex effort and unserved refusal (phase-06 → phase-07). Acceptance tests are written against stable entries: `resolveModel` and `preflightPhaseModels` with the built-in config, `phax agent resolve` through the in-process `phaxCall` helper, `buildCodexArgs`, and the codex adapter driven by the fake codex of `tests/helpers/fakeProviderCli.ts`.

Real-provider checks (a real call per Codex effort, a real Vibe session per Large 4 effort, a one-phase run on Large 4) are written as `pnpm test:e2e:real` tests in phase-09. The operator runs them deliberately after the run; the gate only typechecks them.

Phases 03, 10 and 11 write `.claude/skills/` files (the generated phax-planning catalog table and the model-routing skill), so run this plan with `phax run --allow-skill-edits`.

## Gate profile

`standard`

## Required commands

- `pnpm gen:model-catalog`
- `pnpm test:unit`
- `pnpm test:integration`

All three are already in `security.agentCommands` in phax.json (`pnpm gen:model-catalog`, `pnpm test:unit`, `pnpm test:integration`); no PHAX security configuration change is needed. `pnpm test:e2e:real` is not required: the operator runs it after the run.

## Technical arbitrations

- Reading date and scale: every AA figure is the Intelligence Index **v5.0.2** read of 2026-12-01 (`docs/research/catalog-reading-2026-12-01.md`), with the Coding Agent Index v2.1 and Epoch ECI from the same reading. Mistral Large 4 high 26.12 against Claude Sonnet 5.5 low 25.60 keeps the decided `equivalent` edge. Loss accepted: the spec's text says v5.0.1; the docs say v5.0.2 and note why.
- GPT-6.2 Astra and Sol (`gpt-6.2-astra`, `gpt-6.2-sol`) are catalogued on the operator's decision of 2026-12-01, although codex 0.165.0 (installed) does not ship them. Their facts come from §3 of the reading: efforts low, medium, high, xhigh, max and ultra; prices; AA v5.0.2 per effort; Coding Agent rows. Their efforts are marked unconfirmed by a bundled catalog and by a real call. Loss accepted: for these two entries only, this departs from the spec's settled point that the installed clients are the ground truth. The departure is recorded here and in docs/model-catalog.md.
- Codex order and statuses (newest first, frozen by phase-02's acceptance test): gpt-6.2-sol, gpt-6.2-astra, gpt-6.1-sol, gpt-6.1-terra, gpt-6-sol, gpt-6-luna, gpt-6-astra, gpt-5.6-luna, gpt-5.6-terra, gpt-5.6-sol, gpt-5.5. Only entries with a bundled `upgrade` pointer become deprecated: the three GPT-5.6 entries and gpt-5.5 (→ gpt-6-sol), which is newly deprecated. gpt-6-astra, gpt-6.1-sol and gpt-6-sol stay active, because codex 0.165.0 gives them no upgrade pointer, although AA flags them as superseded. The `gpt` alias resolves to gpt-6.2-sol. Efforts are as read: low..ultra for every GPT-6.x entry except gpt-6-luna (low..max). gpt-5.5 is low..xhigh. gpt-6-luna's API leniency for ultra is not catalogued.
- Claude entries: claude-fable-5-2 is first in claude-fable, with efforts low, medium, high, xhigh, max and ultracode (ultracode follows the existing rule for every entry that supports xhigh). Every other Claude entry stays active, because Claude Code 2.1.332's table still lists it. Haiku 4.5 now stays active for its own `none` level, not for a Mistral anchor.
- Anchor method for re-anchored spokes, applied by phase-01 and implemented by phase-03. Each active spoke takes one Claude anchor entry, chosen as the closest entry on the efforts both sides score on v5.0.2. Efforts run straight across, ultra anchors to max, and ultracode is never anchored. An edge is `equivalent` within about one point, `downgrade` when the spoke is lower and `upgrade` when it is higher. Where a spoke effort is unscored, its relation is the relation at the nearest scored effort of that pair, marked as such. Deprecated spokes (GPT-5.6, gpt-5.5, mistral-medium-3.5) keep their recorded basis. When several Codex spokes have an exact edge on the same (Claude id, effort), the key order of `DEFAULT_MODEL_ROUTING.equivalence` decides which one is hub-first, and the record states the winner.
- Mistral Large 4 edges: high → claude-sonnet-5-5 low, `equivalent` (decided). Low and medium sit below Sonnet 5.5 low on v5.0.2, and neither is `equivalent` to it. Phase-01 picks their anchors under the method above, so that a Large 4 low or medium request has a Claude fallback with a stated relation. The q-ml4-anchor verdict also revises the Mistral brief's settled points 2 and 3, as the operator confirmed on 2026-12-01: Large 4 is placed by AA within one read, and the ECI (154.60) stays as documentation of its level.
- Real e2e pairs: the Vibe suite moves to claude-sonnet-5-5 @ low, the only Claude request that reaches Large 4 hub-first. The Codex suite keeps a pair that routes hub-first to gpt-6-luna, which any ChatGPT account serves. Phase-03 picks it from the new anchors, because Luna's anchor moves off Sonnet 5, which v5.0.2 does not score. The Claude Code suite keeps claude-haiku-4-5-20251001 @ none.
- Disabled provider refusal shape: `resolveModel` stays the one resolver. It answers either a resolution or a typed refusal, which names the request, each disabled provider that would have served it, and the providers.json setting. Every caller (estimatePlan, executePlan, reviseArtifact, decide's model choice, `agent resolve`, `artifact new`, `review`) handles the refusal by type before any agent starts. Loss accepted: every call site changes in one phase. A separate guard that each caller must remember to call would leave the exact gap the spec closes.
- The acceptance criterion `ac-disabled-claude-never` assumes that claude-opus-5-5 @ high has no Codex route. After re-anchoring on v5.0.2, a Codex spoke such as gpt-6.1-sol may anchor on Opus 5.5. The tests therefore use claude-opus-5-5 @ ultracode, which never routes cross-provider by rule, as the request with no Codex route. Loss accepted: the test's request differs from the criterion's example; the guarantee is the same.
- Served-model read: on recognising Codex's refusal "The '<model>' model is not supported when using Codex with a ChatGPT account.", in stderr or in a `--json` error event, the codex adapter reads `$HOME/.codex/models_cache.json` only. It decodes it through an Effect Schema that keeps slugs and visibility and ignores every other key. A served model is one whose visibility is not `hide`. The adapter never opens `auth.json` or any other file under `~/.codex`. Routing never reads the cache (q-codex-served: refusal-only).
- Codex effort: the routed effort passes straight to `model_reasoning_effort` when it is one of codex's levels (low, medium, high, xhigh, max, ultra) and the model's catalog entry lists it. Otherwise phax refuses before spawning codex, naming the model, the effort and the efforts the entry lists. This covers none, off and ultracode, and any effort the entry does not list. `mapReasoningEffort`'s clamp is removed.
- Setup merge (`phax agent setup providers --write` on an existing file): each provider keeps its `enabled` flag and its other fields. Each family lists every built-in entry, in built-in order, with its built-in efforts and status, followed by any entry only the file lists, in file order. A built-in family or provider missing from the file is added; an added provider keeps the built-in `enabled: false`. `catalogAdded` names every id the file did not list, in built-in order. No persisted field is added: `catalogAdded` is setup output, not file content.
- Plan extraction stays hard-coded on Claude and unrouted, as today. It is not a routed job, so a disabled claude-code does not gate it. Decide's interactive launch stays Claude-only. Decide's model choice (src/domain/decide/model.ts) routes, so it refuses.
- Protected baselines the operator may want to lift before the run (phases are told never to edit them). lint-baseline.json: `typescript/no-unsafe-type-assertion` in src/domain/routing/resolve.ts (2), src/domain/routing/catalog.ts (4), src/domain/routing/preflight.ts (1) and src/infra/providers/codexCli.ts (1), plus `typescript/no-unnecessary-type-arguments` in src/infra/providers/codexCli.ts (1), all likely to shrink where phases 03, 05 and 07 rewrite those functions. Also the diagnostics baselined for tests/unit/routing/{catalog,loadRouting,preflight,providerSetup,resolve,sameFamilyPreservation,securityFallback,vibeModelCatalog}.test.ts, tests/integration/routing.test.ts, tests/unit/providers/codexCli.test.ts and tests/unit/generateModelCatalog.test.ts, which those phases edit. knip-baseline.json: the `src/cli/definitions/agent.ts` exports (REAL_AGENT_LAYERS, makeAgentGroup, makeAgentResolveCommand), `src/domain/routing/catalog.ts` `isDeprecated`, `src/domain/routing/prices.ts` `CLAUDE_LIST_PRICES`, and `src/infra/providers/codexCli.ts` `buildCodexArgs` / `buildCodexCompletionArgs`, which may become used or change. A phase that removes a baselined diagnostic reports it in its handoff for the operator to prune.

## Open questions

### q-ml4-hub-first — How does routing keep every current Claude request other than claude-sonnet-5-5 @ low from reaching mistral-large-4-0, given that hubToSpoke today takes an anchor's nearest-effort edge and any exact edge, downgrades included, while the spec forbids a new persisted field?

- family-equivalent-only — A built-in routing rule in src/domain/routing/catalog.ts: hub → spoke into the mistral-large family takes only an exact edge whose relation is `equivalent`; its nearest-effort and non-equivalent edges serve spoke → hub fallback only — abandons: a rule visible in model-routing.json: the exception lives in code, keyed on a family name, and an operator's own equivalence table cannot make Large 4's low or medium edges hub-first
- equivalent-only-everywhere — Change hub → spoke for every spoke: only an exact `equivalent` edge routes hub-first, with no nearest-effort and no downgrade edge — abandons: today's Codex reach: with allowDowngrade, most Claude requests that now land on a Codex downgrade edge (every gpt-6-luna edge after re-anchoring) run on Claude instead, and the Codex e2e pair can no longer reach gpt-6-luna
- no-low-medium-edges — Give Large 4 only its high edge; record the placement of low and medium in docs/model-catalog.md without edges — abandons: a stated fallback for a by-name Large 4 low or medium request when Vibe is disabled: it falls to the Sonnet terminal as `no_equivalent`, and `phax agent resolve` cannot show where low and medium sit

Recommendation: family-equivalent-only — It is the narrowest change that meets §5.12 and the planning note's constraint, and it leaves the Codex routing the spec does not touch unchanged. The rule is explicit per variant, as the schema policy wants, and adds no persisted field. Its loss, that the rule cannot be configured, matches the operator's settled point that routing to Large 4 is explicit.

### q-spoke-to-spoke — When a request names a spoke model whose provider is disabled (for example mistral-large-4-0 @ high with mistral-vibe and claude-code disabled and codex-cli enabled), may routing still translate it spoke → Claude hub → another spoke, today's equivalentFor path, and run it on Codex?

- anchor-only — A spoke request translates only to its own Claude anchor (spoke → hub); the spoke → hub → spoke path is removed, so with claude-code disabled the request is refused — abandons: a cross-spoke route: a Codex-only install with Vibe disabled refuses a Mistral-named job (and a Vibe-only install refuses a GPT-named job) instead of running it on the other spoke's equivalent
- keep-spoke-to-spoke — Keep spoke → hub → spoke: Codex serves a Mistral-named request when an edge composes, and the refusal applies only when no enabled provider, Codex included, composes a route — abandons: the spec's acceptance criterion as written (`ac-disabled-refused` expects a refusal with codex-cli enabled), and the operator's settled point that routing to another vendor's model is explicit; its tests would run with codex-cli disabled instead

Recommendation: anchor-only — The acceptance criterion and §6's surface were written for a refusal with codex-cli enabled. After re-anchoring, a Codex spoke will very likely sit on claude-sonnet-5-5 low, Large 4 high's anchor, so keeping the path would silently run a Mistral-configured job on GPT. A request that names a model should reach that model, or its documented Claude anchor, or a clear refusal.

---

## phase-01 — Decision record of the catalog on the 2026-12-01 read {#phase-01-decision-record}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief sets claude-opus-5-5 as this plan's default phase model. High effort because placing every spoke against the Claude hub on a new scale is a cross-provider judgment that the rest of the run implements.

docs/model-catalog.md §1–§3 states, on one reading date, every catalog entry phax ships and where each fact came from, and every cross-provider anchor with its AA v5.0.2 numbers and relation. Later phases implement exactly this record.

### Detailed instructions

- Read docs/research/catalog-reading-2026-12-01.md in full first. It is the only source of figures; use no figure that is not in it, and read no web page, installed client or ~/.codex.
- Read the current docs/model-catalog.md, src/domain/routing/defaults.ts and src/domain/routing/catalog.ts (hubToSpoke, spokeToHub), and the plan preamble's Technical arbitrations, which fix the Codex order, the statuses, the anchor method, the Large 4 edges and the GPT-6.2 departure.
- §1 Sources of truth: name codex 0.165.0's bundled catalog (read from the installed binary, not run), the served set from ~/.codex/models_cache.json (slugs and visibility only, no credential read), the real Codex calls of 2026-12-01, Claude Code 2.1.332's embedded table, Mistral's real calls of 2026-11-24 (docs/briefs/mistral-large-4.md), AA Intelligence Index **v5.0.2** and Coding Agent Index v2.1, Epoch ECI and vendor prices, all read 2026-12-01. Say plainly that AA was v5.0.2 on the reading date, not the v5.0.1 the spec names, and why (Terminal-Bench 4.1, FrontierCode-AA 2.0 regraded).
- §2 Catalog entries: per provider and family, newest first, list each id with its efforts and status, and cite per id and per effort the client version or real call it came from. For Codex, mark each level `confirmed by a real call (2026-12-01)` for gpt-6-luna (low..max), gpt-5.6-terra (low..ultra) and gpt-5.6-luna (low..max), and every other level `read from the bundled catalog only` (q-codex-uncalled-efforts). Record GPT-6.2 Astra and Sol as the operator's decided departure: not in codex 0.165.0 (first listed by codex 0.171.0), efforts from OpenAI's guidance and AA's variants, unconfirmed by a bundled catalog or a real call. Record gpt-5.5 as newly deprecated (bundled upgrade → gpt-6-sol), mistral-medium-3.5 as deprecated (Mistral deprecated it 2026-10-31, retiring 2027-04-30, replaced by Large 4), and claude-fable-5-2 first in claude-fable (latest_per_family fable → claude-fable-5-2). Record mistral-large-4-0 in a new mistral-large family with low, medium and high. off is omitted (accepted by the API, absent from Vibe's table: q-ml4-off), and xhigh and max are refused with HTTP 400.
- §3 Cross-provider anchors: replace the anchors section with one Markdown table per spoke, or one table for all spokes, with exactly these columns, so that phase-03's test can parse it: `| Spoke | Spoke effort | Anchor | Anchor effort | Relation | Spoke AA v5.0.2 | Anchor AA v5.0.2 | Basis |`. Write one row for every effort of every spoke in the catalog: active and deprecated, Codex and Mistral. For an active spoke, Basis is `AA v5.0.2, read 2026-12-01`; for a deprecated spoke it is its previously recorded basis, unchanged (for example `AA Agentic Index, July 2026`). Write `—` for a score AA does not publish. Ids are plain code spans, such as `gpt-6-luna`.
- Derive each active spoke's anchors with the method in the preamble's Technical arbitrations: one anchor entry per spoke, chosen on the efforts both sides score, efforts straight across, ultra → max, ultracode never anchored, `equivalent` within about one point, else `downgrade` or `upgrade` from the spoke's side. For a spoke effort with no score, take the relation at the nearest scored effort of the pair, and say so in the row's Basis. Only scored Claude entries are anchor candidates (q-unscored-anchors): Fable 5.2, Fable 5.1, Opus 5.5, Sonnet 5.5 and Haiku 5.5 on every effort, and Opus 5 at max only.
- Mistral Large 4: high → claude-sonnet-5-5 low, `equivalent` (26.12 against 25.60). Place low and medium below Sonnet 5.5 low on the same read, under the method, with a relation that is not `equivalent` to Sonnet 5.5 low, and cite the ECI 154.60 (CI 151.88–157.42) beside them as documentation of its level. State that the q-ml4-anchor verdict revises the Mistral brief's settled points 1, 2 and 3 (operator confirmation of 2026-12-01), and that only claude-sonnet-5-5 @ low reaches Large 4 hub-first. Describe the mechanism as the operator answered q-ml4-hub-first (see the plan preamble).
- After the tables, state the hub-first winner: for each (Claude id, effort) that more than one active Codex spoke anchors exactly, which spoke routing selects first. Phase-03 orders the equivalence keys to match. Name the (Claude id, effort) whose hub-first route lands on gpt-6-luna, so phase-03 can set the Codex e2e pair.
- Leave §4 (cost basis and defaults), §5 (refresh checklist) and §6 (refresh log) unchanged: phase-10 rewrites them.
- Keep the existing prose style: short declarative sentences, and vendor figures labelled as such.

### Planned files to create

- (none)

### Planned files to edit

- `docs/model-catalog.md`

### Optional files that may be edited

- (none)

### Test strategy

- (none)

### Implementation order

1. §1 sources
2. §2 entries per provider
3. §3 anchor tables, Large 4 first, then active Codex spokes, then deprecated spokes unchanged
4. hub-first winners and the gpt-6-luna pair

### Excluded scope

- Any code change: phase-03 implements the record.
- §4–§6 of docs/model-catalog.md (phase-10).
- docs/model-routing.md, README.md, docs/upgrading.md (phase-11).

### Verification

Every row of the §3 table names v5.0.2 and 2026-12-01 for an active spoke, or the spoke's earlier basis for a deprecated one. Every number in §2 and §3 appears in docs/research/catalog-reading-2026-12-01.md. The Large 4 high row reads claude-sonnet-5-5 low, equivalent, 26.12 against 25.60.

### Expected handoff content

The complete anchor table as written: every (spoke, effort) → (anchor, effort, relation). The hub-first winners per (Claude id, effort). The (Claude id, effort) that lands on gpt-6-luna. The chosen anchors and relations of Large 4 low and medium. Any spoke effort whose relation was inferred from a neighbouring scored effort. Any deviation from the planned files, with the reason.

### Commit subject

`docs(model-catalog): entries and anchors on the 2026-12-01 AA v5.0.2 read`

### Commit body

Rewrite the catalog decision record's sources, entries and anchors on one reading date (docs/research/catalog-reading-2026-12-01.md): codex 0.165.0's bundled catalog with the served models' real calls, GPT-6.2 Astra and Sol as the operator's decided departure, Claude Fable 5.2, Mistral Large 4 in its own family with high equivalent to Sonnet 5.5 low, and mistral-medium-3.5 and gpt-5.5 deprecated. Every active anchor is re-read on AA Intelligence Index v5.0.2 in one parseable table; deprecated spokes keep their recorded basis.

---

## phase-02 — Acceptance tests for the refreshed catalog and its routing {#phase-02-catalog-acceptance}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief sets claude-opus-5-5 as this plan's default phase model; medium effort, as the tests follow the existing routing test patterns.
**Acceptance phase:** passed by phase-03
**Acceptance test files:** `tests/unit/routing/catalogRefresh.test.ts`

Frozen acceptance tests state what the refreshed catalog must route. They cover the Codex entries as read, Fable 5.2 as the current Fable, Large 4 at its efforts and only by name or from Sonnet 5.5 low, its Claude fallback, and mistral-medium-3.5 as fallback-only. All are written against the built-in config before the data changes.

### Detailed instructions

- Create tests/unit/routing/catalogRefresh.test.ts. Drive only stable entries: `resolveModel` (src/domain/routing/resolve.ts), `preflightPhaseModels` (src/domain/routing/preflight.ts), `DEFAULT_PROVIDER_CONFIG` and `DEFAULT_MODEL_ROUTING` (src/domain/routing/defaults.ts). Vary only `enabled` flags, `providerPriority` and `allowDowngrade`, by spreading copies. Never import a helper that does not exist yet.
- Mark every test with vitest's expected-failure marker (`it.fails`), so the test command stays green until phase-03 removes the markers. Each test must fail today on an assertion, not on a missing export. Where a guarantee would pass today (no current Claude request reaches Large 4, trivially true while Large 4 is absent), put it in the same test as its positive counterpart (Sonnet 5.5 low does reach Large 4), so the test fails now.
- ac-codex-entries: freeze, inline in the test, the expected openai-gpt list in this exact order with efforts and status. gpt-6.2-sol, gpt-6.2-astra, gpt-6.1-sol, gpt-6.1-terra, gpt-6-sol: low, medium, high, xhigh, max, ultra, active. gpt-6-luna: low..max, active. gpt-6-astra: low..ultra, active. gpt-5.6-luna: low..max, deprecated. gpt-5.6-terra and gpt-5.6-sol: low..ultra, deprecated. gpt-5.5: low..xhigh, deprecated. Assert the built-in family equals it, and that no hidden slug (gpt-reserve, codex-auto-review, gpt-daybreak-blue-latest, gpt-daybreak-red-latest) is listed.
- ac-fable-5-2: `resolveModel({model: "fable", effort: "high"})` with the built-in config selects claude-fable-5-2. A phase naming claude-fable-5-2 at each of low, medium, high, xhigh, max and ultracode has no preflight failure.
- ac-ml4-lint: with mistral-vibe enabled, `preflightPhaseModels` on phases naming mistral-large-4-0 at low, medium and high reports no failure. At off, xhigh and max it reports one failure each, and that failure names low, medium and high as the supported efforts, in its reasons or in its alternative for mistral-large-4-0 (read preflight.ts for the failure shape).
- ac-ml4-equivalent and ac-ml4-no-implicit, one table test. With mistral-vibe enabled and first, codex-cli disabled and allowDowngrade true, resolve every active Claude catalog entry at each of its efforts. Exactly one resolution, claude-sonnet-5-5 @ low, selects mistral-large-4-0, with selected thinking high, family mistral-large and relationship equivalent. Enumerate the Claude entries from DEFAULT_PROVIDER_CONFIG's claude-code families, so Fable 5.2 is covered once phase-03 adds it.
- ac-ml4-equivalent, fallback side, and ac-claude-terminal, resolve side. With mistral-vibe disabled and claude-code enabled, mistral-large-4-0 @ high resolves to claude-code, claude-sonnet-5-5 @ low, relationship equivalent. mistral-large-4-0 @ low and @ medium each resolve to claude-code with a relationship other than no_equivalent, and neither is claude-sonnet-5-5 @ low with relationship equivalent.
- Large 4 by name: with mistral-vibe enabled and first, mistral-large-4-0 @ high resolves to mistral-vibe, family mistral-large, concrete mistral-large-4-0, thinking high, relationship exact.
- ac-medium-deprecated: the built-in mistral-medium-3.5 entry is deprecated. With mistral-vibe enabled, a phase naming it fails preflight with a reason saying it is deprecated, and its alternatives include mistral-large-4-0. With mistral-vibe enabled and first, claude-haiku-4-5-20251001 @ none does not select mistral-medium-3.5.
- Comparisons against the family name use string literals (`toBe("mistral-large")`), which type-check before the literal exists in ModelFamily. If one does not, compare through `String(...)`.

### Planned files to create

- `tests/unit/routing/catalogRefresh.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Boundary contracts

Consumer: the acceptance tests. Producer: the routing domain's public entries (resolveModel, preflightPhaseModels, the built-in DEFAULT_* configs). The tests depend on the resolution's requested/selected/relationship shape and on preflight failures carrying reasons and alternatives, not on any helper inside catalog.ts.

### Test strategy

- the openai-gpt family lists every picker-visible codex 0.165.0 slug plus GPT-6.2 newest first with their read efforts, deprecates exactly those with an upgrade pointer, lists no hidden slug and keeps every earlier id — small · example · the expected list frozen in the test from the reading · acceptance · ac-codex-entries
- the fable alias resolves to claude-fable-5-2 and preflight accepts it at every effort Claude Code's table lists — small · table · expected concrete model and an empty failure list · acceptance · ac-fable-5-2
- preflight accepts mistral-large-4-0 at low, medium and high and refuses off, xhigh and max naming the supported efforts — small · boundary · preflight failures and their named efforts · acceptance · ac-ml4-lint
- over every active Claude entry and effort, only claude-sonnet-5-5 at low reaches mistral-large-4-0, at high and as equivalent — small · table · the single expected (entry, effort) row · acceptance · ac-ml4-no-implicit
- with Vibe disabled, Large 4 high falls back to claude-sonnet-5-5 low as equivalent and Large 4 low and medium fall back below it, never as its equivalent — small · example · expected selection and relationship · acceptance · ac-ml4-equivalent
- with Vibe disabled and Claude enabled, a Large 4 high request runs on Claude as claude-sonnet-5-5 low with relationship equivalent — small · example · expected selection and relationship · acceptance · ac-claude-terminal
- mistral-medium-3.5 is deprecated, refused by preflight with mistral-large-4-0 offered, and never chosen for a Haiku 4.5 none request — small · example · catalog status, preflight reasons and alternatives, resolution · acceptance · ac-medium-deprecated

### Implementation order

1. catalog entry tests
2. preflight tests
3. resolution table
4. fallback and deprecated tests

### Excluded scope

- Any change under src/ (phase-03).
- Disabled-provider refusal tests (phase-04).
- Codex effort and refusal tests (phase-06).

### Verification

Each test is marked `it.fails` and the unit suite stays green. With a marker removed locally, each test fails on an assertion about the catalog or a resolution, never on a missing module or export.

### Expected handoff content

The test file path and the list of test names with the criterion each covers. Any assertion that had to be combined with its positive counterpart to fail today. Any deviation from the planned files, with the reason.

### Commit subject

`test(routing): acceptance tests for the refreshed catalog`

### Commit body

Freeze, as expected-failure tests, what the refreshed catalog must route: the Codex entries as codex 0.165.0 and GPT-6.2 read, Fable 5.2 as the current Fable, Mistral Large 4 at low/medium/high and reachable only by name or from Sonnet 5.5 low, its Claude fallback, and mistral-medium-3.5 as fallback-only.

---

## phase-03 — Refreshed catalog, mistral-large family and anchors in code {#phase-03-catalog-data}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief sets claude-opus-5-5 as this plan's default phase model. High effort because the family literal crosses schema, domain and run records, and the hub-first rule changes routing semantics that frozen tests judge.

The built-in catalog and equivalence table match the phase-01 decision record. Fable 5.2 is the current Fable, Large 4 runs by name or from Sonnet 5.5 low, mistral-medium-3.5 and gpt-5.5 are deprecated, the planner sees the new ids, and the real e2e pairs route to models every account serves.

### Detailed instructions

- Read docs/model-catalog.md §2–§3 (written by phase-01) and docs/research/catalog-reading-2026-12-01.md. The code implements the record exactly.
- Family literal: add "mistral-large" to `ModelFamily` in src/domain/routing/types.ts and to `ModelFamilySchema` in src/schemas/modelRouting.ts, explicit and with no shim. Update every exhaustive switch or Record over ModelFamily that the typechecker flags, such as src/domain/telemetry/events.ts and catalog.ts.
- src/domain/routing/defaults.ts, DEFAULT_PROVIDER_CONFIG: prepend claude-fable-5-2 (low, medium, high, xhigh, max, ultracode; active) to claude-fable. Under mistral-vibe, add the family "mistral-large" before "mistral-medium", with mistral-large-4-0 (low, medium, high; active), and set mistral-medium-3.5 to deprecated. Rewrite openai-gpt in the order and with the statuses in the plan preamble's Technical arbitrations. Update the comments, including why Haiku 4.5 stays active.
- DEFAULT_MODEL_ROUTING.equivalence: rewrite every active spoke's edges from the §3 table. Keep deprecated spokes' edges and their basis comments. Order the keys so that the hub-first winners match the record. Each spoke's comment cites its v5.0.2 numbers and the reading date.
- Large 4 hub-first rule: implement the operator's answer to q-ml4-hub-first (see the plan preamble). Under the recommended answer, `hubToSpoke` in src/domain/routing/catalog.ts takes, for a spoke in the mistral-large family, only an exact edge whose relation is `equivalent`, and skips its nearest-effort and other edges. Keep it a named, commented domain rule, not a persisted field.
- Heuristic: in src/domain/routing/resolve.ts `resolveFamily`, an uncatalogued id containing "mistral" resolves to the Mistral family whose first catalog entry is active (mistral-large today), not to a hard-coded mistral-medium.
- Prices: in src/domain/routing/prices.ts add claude-fable-5-2 at 8 / 40, cache read 0.20, 5m write 10, 1h write 16, and correct any Claude row that differs from §4 of the reading (for example Sonnet 5.5's cache read, 0.10).
- Remove the `it.fails` markers from tests/unit/routing/catalogRefresh.test.ts. That is the only change allowed to that file. Every test in it must pass.
- Create tests/unit/routing/catalogRecord.test.ts. It reads docs/model-catalog.md, parses the §3 table (columns as phase-01 wrote them), and asserts that every edge in DEFAULT_MODEL_ROUTING.equivalence has exactly one row with the same anchor, anchor effort and relation, and every row has an edge. It also asserts that every active spoke's row names v5.0.2 and 2026-12-01 in Basis.
- Real e2e pairs: in tests/e2e/helpers/providers.ts, set the Vibe pair to claude-sonnet-5-5 @ low (it routes to mistral-large-4-0). Set the Codex pair to the (Claude id, effort) the record names as landing on gpt-6-luna. Keep the Claude Code pair. Beside each pair, write a comment giving the reason (served by any ChatGPT account; reaches the active Mistral entry). Update tests/unit/routing/e2eFixtureRouting.test.ts so each forced-first pair is asserted to select gpt-6-luna and mistral-large-4-0 respectively.
- Run `pnpm gen:model-catalog` to regenerate the planner table in .claude/skills/phax-planning/SKILL.md. Extend tests/unit/generateModelCatalog.test.ts so the rendered table lists claude-fable-5-2 and mistral-large-4-0 as active and mistral-medium-3.5 as deprecated, and the phase policy names only Claude models. PHASE_MODEL_POLICY is not changed here.
- Update existing tests that pin the old catalog or anchors (resolve, catalog, sameFamilyPreservation, vibeModelCatalog, preflight, securityFallback, integration routing, behaviour corpus) to the new data. Change an expectation only where the record changed the data, and name each changed expectation in the handoff.
- Do not edit lint-baseline.json, knip-baseline.json or tests/unit/architecturalGuards*.test.ts. If a baselined diagnostic disappears, say so in the handoff.

### Planned files to create

- `tests/unit/routing/catalogRecord.test.ts`

### Planned files to edit

- `src/domain/routing/types.ts`
- `src/schemas/modelRouting.ts`
- `src/domain/routing/defaults.ts`
- `src/domain/routing/catalog.ts`
- `src/domain/routing/resolve.ts`
- `src/domain/routing/prices.ts`
- `tests/unit/routing/catalogRefresh.test.ts`
- `tests/e2e/helpers/providers.ts`
- `tests/unit/routing/e2eFixtureRouting.test.ts`
- `tests/unit/generateModelCatalog.test.ts`
- `.claude/skills/phax-planning/SKILL.md`
- `tests/unit/routing/resolve.test.ts`

### Optional files that may be edited

- `src/domain/telemetry/events.ts`
- `src/domain/routing/preflight.ts`
- `tests/unit/routing/catalog.test.ts`
- `tests/unit/routing/sameFamilyPreservation.test.ts`
- `tests/unit/routing/vibeModelCatalog.test.ts`
- `tests/unit/routing/preflight.test.ts`
- `tests/unit/routing/securityFallback.test.ts`
- `tests/unit/routing/loadRouting.test.ts`
- `tests/integration/routing.test.ts`
- `tests/integration/modelPreflight.test.ts`
- `tests/behaviourCorpus/cases/config/model-routing.json`
- `tests/type/routing.ts`
- `tests/unit/telemetry/modelResolved.test.ts`
- `tests/unit/cli/adjustPlanDefaults.test.ts`
- `tests/integration/vibeModelRecords.test.ts`
- `tests/unit/providers/vibeModelFlags.test.ts`
- `scripts/generate-model-catalog.ts`

### Boundary contracts

Producer: the routing domain (catalog, equivalence table, resolveFamily, hubToSpoke). Consumers: preflight, resolveModel's callers, the run record (it persists `selected.family` through ModelFamilySchema, now with mistral-large), and the generated planner table. The contract is the catalog shape (family → ordered entries with efforts and status) and the edge shape (claude, effort, relation). Neither changes shape; only the data and one hub-first rule change.

### Test strategy

- every equivalence edge in code has exactly one matching row in the decision record's anchor table and every active row names AA v5.0.2 and 2026-12-01 — medium · table · the parsed §3 table of docs/model-catalog.md · in-phase · ac-one-read
- the rendered planner table lists claude-fable-5-2 and mistral-large-4-0 active and mistral-medium-3.5 deprecated, and the phase policy names only Claude models — small · example · expected table rows and policy ids · in-phase · ac-planner-table
- the Codex e2e pair forced first selects gpt-6-luna and the Vibe pair forced first selects mistral-large-4-0, each with its reason beside it — small · example · expected concrete models from the resolver · in-phase · ac-e2e-pairs
- an uncatalogued Mistral id falls to the Mistral family whose first entry is active — small · example · expected family mistral-large · in-phase
- hub to spoke into mistral-large takes only an exact equivalent edge, never a nearest-effort or downgrade edge — small · boundary · expected undefined substitution for each neighbouring effort · in-phase · ac-ml4-no-implicit

### Implementation order

1. family literal in types and schema
2. catalog entries
3. equivalence edges and key order
4. hubToSpoke rule and resolveFamily heuristic
5. prices
6. remove acceptance markers and fix pinned tests
7. catalogRecord test
8. e2e pairs and fixture test
9. regenerate planner table

### Excluded scope

- Disabled-provider refusal and terminal fallback (phase-05).
- Codex effort pass-through and refusals (phase-07).
- Setup merging catalog additions (phase-08).
- Built-in default models and efforts (phase-10).
- Any docs prose beyond what the generator writes (phases 10 and 11).

### Verification

`phax agent resolve --model mistral-large-4-0 --effort high` with mistral-vibe enabled answers mistral-vibe / mistral-large / mistral-large-4-0 / exact. `--model fable --effort high` answers claude-fable-5-2. tests/unit/routing/catalogRefresh.test.ts passes with no expected-failure marker left.

### Expected handoff content

The final openai-gpt order and statuses. The equivalence key order and why. The exact shape and location of the Large 4 hub-first rule (function, constant name). The Codex and Vibe e2e pairs chosen. Every pre-existing test expectation changed, each with the record row that changed it. Any baselined lint or knip finding that disappeared. Any deviation from the planned files, with the reason.

### Commit subject

`feat(routing): refresh the catalog on the 2026-12-01 read`

### Commit body

List claude-fable-5-2 as the current Fable, Mistral Large 4 in a new mistral-large family (low/medium/high), GPT-6.2 Sol and Astra and GPT-6.1 Sol and Terra, and deprecate mistral-medium-3.5 and gpt-5.5. Re-anchor every active spoke on AA Intelligence Index v5.0.2 as docs/model-catalog.md records, with Large 4 high equivalent to Sonnet 5.5 low and reachable hub-first from that request only. Regenerate the planner table, move the real e2e pairs to models every account serves, and check the code's edges against the decision record.

---

## phase-04 — Acceptance tests: a disabled provider never runs {#phase-04-disabled-acceptance}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief sets claude-opus-5-5 as this plan's default phase model; medium effort, as the tests reuse the existing phaxCall harness.
**Acceptance phase:** passed by phase-05
**Acceptance test files:** `tests/integration/disabledProviderRefusal.test.ts`

Frozen acceptance tests state, at `phax agent resolve`, that a request no enabled provider serves is refused before any agent starts. The refusal names the request, each disabled provider that would have served it, and the providers.json setting that enables it.

### Detailed instructions

- Create tests/integration/disabledProviderRefusal.test.ts. Drive `phax agent resolve` through `phaxCall` (tests/helpers/runnerCall.ts), with `env` pointing HOME and PHAX_HOME at a fresh temporary directory per test. Read src/app/loadRouting.ts to see where the providers.json the command reads lives, and write it there.
- Build each providers.json from DEFAULT_PROVIDER_CONFIG (src/domain/routing/defaults.ts), overriding only the `enabled` flags, so the fixture always carries the refreshed catalog. Write a model-routing.json from DEFAULT_MODEL_ROUTING only if the loader needs one.
- Mark every test with vitest's `it.fails`. Each one fails today on its exit-code assertion: today the command answers a Claude Sonnet fallback with exit 0.
- Case 1 (ac-disabled-refused): mistral-vibe and claude-code disabled, codex-cli enabled, `agent resolve --model mistral-large-4-0 --effort high`. The exit code is non-zero, and stderr names `mistral-large-4-0 @ high`, says mistral-vibe is disabled, says claude-code is disabled, and names the `"enabled"` setting and providers.json. If the operator answered q-spoke-to-spoke with keep-spoke-to-spoke, disable codex-cli in this case too, and say so in a comment.
- Case 2 (ac-disabled-claude-never): claude-code disabled, codex-cli enabled, mistral-vibe disabled, `--model claude-opus-5-5 --effort ultracode` (ultracode never routes cross-provider, so no Codex route exists; see the plan preamble). The exit code is non-zero, and stderr names `claude-opus-5-5 @ ultracode` and claude-code as disabled.
- Case 3: every provider disabled, `--model claude-sonnet-5-5 --effort medium`. The exit code is non-zero, and stdout carries no `Selected provider` line.
- Assert on content (substrings and the exit code being non-zero), not on exact wording or the exact exit code. The spec marks both as indicative.
- Every test runs in its own temporary directory and never reads the developer's ~/.phax.

### Planned files to create

- `tests/integration/disabledProviderRefusal.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Boundary contracts

Consumer: the operator at `phax agent resolve`. Producer: the agent CLI definition rendering the resolver's answer. The contract is that a refusal exits non-zero before any agent and names the request, the disabled providers and the providers.json `enabled` setting.

### Test strategy

- a Mistral-named request with Vibe and Claude disabled is refused at agent resolve, naming the request, both disabled providers and the enabled setting — medium · example · non-zero exit and the named substrings on stderr · acceptance · ac-disabled-refused
- a Claude request with claude-code disabled and no Codex route is refused naming claude-code as disabled — medium · example · non-zero exit and the named substrings on stderr · acceptance · ac-disabled-claude-never
- with every provider disabled no provider is selected — medium · boundary · non-zero exit and no Selected provider line · acceptance

### Implementation order

1. temp home and providers.json fixture helper inside the test
2. case 1
3. case 2
4. case 3

### Excluded scope

- Any change under src/ (phase-05).
- Tests of routed jobs other than agent resolve (phase-05, in-phase).

### Verification

Each test is marked `it.fails` and the integration suite stays green. With a marker removed locally, each test fails on its exit-code assertion.

### Expected handoff content

The test file path, the fixture layout (where providers.json is written), and the three cases with the criterion each covers. Whether case 1 runs with codex-cli enabled or disabled, per q-spoke-to-spoke. Any deviation from the planned files, with the reason.

### Commit subject

`test(routing): acceptance tests for refusing a request no enabled provider serves`

### Commit body

Freeze, as expected-failure tests at `phax agent resolve`, that a request only disabled providers could serve exits non-zero before any agent starts, naming the request, each disabled provider and the providers.json `enabled` setting, including when claude-code is the provider the operator disabled.

---

## phase-05 — A disabled provider never runs {#phase-05-disabled-never-runs}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief sets claude-opus-5-5 as this plan's default phase model. High effort because the resolver's contract changes and every layer that routes must handle the new variant.

Routing never selects a disabled provider. claude-code is the terminal fallback only while it is enabled. When nothing enabled serves a request, every routed job refuses before starting an agent, with a refusal that names what to enable.

### Detailed instructions

- Read src/domain/routing/resolve.ts, catalog.ts, types.ts and preflight.ts, and every caller of `resolveModel`: src/app/estimatePlan.ts, src/app/executePlan.ts (phase, fix loop, handoff, code review and compliance resolutions), src/app/reviseArtifact.ts, src/cli/definitions/agent.ts, src/cli/definitions/artifactNew.ts, src/cli/definitions/review.ts and src/domain/decide/model.ts.
- Change `resolveModel` to answer a discriminated union: the existing resolution, or a refusal value carrying the request (model, effort), the list of disabled providers that would have served it (each with what it would have selected, such as `claude-code, its fallback (claude-sonnet-5-5 @ low)`), and the setting (`"enabled": true` under `providers` in the providers.json path). Keep it pure; the providers.json path is passed in or rendered by the CLI, never read in the domain.
- `terminalClaudeCode` runs only when claude-code is enabled. When it is disabled, compute what each disabled provider (in priority order, then claude-code) would have served, and return the refusal. The Sonnet `no_equivalent` default and the 'requested id verbatim' last resort apply only while claude-code is enabled.
- Implement the operator's answer to q-spoke-to-spoke (see the plan preamble). Under the recommended anchor-only, a non-Claude request translates only to its own Claude anchor. `tryProviderCrossFamily` no longer composes spoke → hub → spoke for a non-Claude request, so the spoke → hub → spoke branch of `equivalentFor` is removed or no longer reached. Keep the security filter's `skippedForSecurity` behaviour.
- Every caller handles the refusal before starting any agent. Phase, fix loop and handoff (executePlan) fail the phase with the refusal. Code review and compliance refuse with `code review refused: <refusal>` (`compliance review refused: …`). Headless authoring and revise (artifactNew, reviseArtifact) and decide verdicts and model choice refuse the same way. estimatePlan reports the phase as unservable rather than pricing a provider that will not run. `phax agent resolve` prints the refusal lines of the spec's §6 (`✗ <model> @ <effort> cannot run: no enabled provider serves it`, one line per disabled provider, then the enable line) to stderr and exits non-zero; with `--json`, add a refusal variant to its answer schema.
- Preflight (src/domain/routing/preflight.ts) keeps its disabled-provider-without-route failure. Make it agree with the resolver, so a plan phase the resolver would refuse also fails preflight.
- Remove the `it.fails` markers from tests/integration/disabledProviderRefusal.test.ts; that is the only change allowed to that file, and every test in it must pass.
- Create tests/integration/disabledProviderJobs.test.ts with fakes and the fake provider CLI (tests/helpers/fakeProviderCli.ts; see tests/integration/providerSessionFailures.test.ts for the pattern). With claude-code disabled, codex-cli enabled and a request of claude-opus-5-5 @ ultracode, each routed job (phase, fix loop, handoff, code review, compliance, headless authoring, revise, decide verdicts) refuses, and the fake CLI log records no `claude` invocation. With mistral-vibe disabled, claude-code enabled and review.code.model mistral-large-4-0 @ high, a headless code review runs on claude-code as claude-sonnet-5-5 @ low, and the record names relationship equivalent. With mistral-vibe and claude-code disabled, codex-cli enabled and review.code.model mistral-large-4-0 @ high, the code review exits non-zero before any agent starts.
- Update tests/unit/routing/resolve.test.ts with small cases for the union: refusal when claude-code is disabled and nothing else serves, the terminal fallback while it is enabled, and refusal contents. Update tests/type/routing.ts if it pins resolveModel's return type.
- Do not edit lint-baseline.json, knip-baseline.json or the architectural guards.

### Planned files to create

- `tests/integration/disabledProviderJobs.test.ts`

### Planned files to edit

- `src/domain/routing/resolve.ts`
- `src/domain/routing/types.ts`
- `src/domain/routing/catalog.ts`
- `src/app/executePlan.ts`
- `src/app/estimatePlan.ts`
- `src/app/reviseArtifact.ts`
- `src/cli/definitions/agent.ts`
- `src/cli/definitions/artifactNew.ts`
- `src/cli/definitions/review.ts`
- `src/domain/decide/model.ts`
- `tests/unit/routing/resolve.test.ts`
- `tests/integration/disabledProviderRefusal.test.ts`

### Optional files that may be edited

- `src/domain/routing/preflight.ts`
- `src/domain/errors.ts`
- `src/domain/telemetry/events.ts`
- `tests/type/routing.ts`
- `tests/unit/routing/preflight.test.ts`
- `tests/unit/routing/securityFallback.test.ts`
- `tests/unit/routing/sameFamilyPreservation.test.ts`
- `tests/unit/routing/catalog.test.ts`
- `tests/unit/routing/catalogRefresh.test.ts`
- `tests/integration/routing.test.ts`
- `tests/integration/resumeRoutingRefusal.test.ts`
- `tests/integration/modelPreflight.test.ts`
- `tests/unit/telemetry/modelResolved.test.ts`
- `tests/integration/providerSessionFailures.test.ts`

### Boundary contracts

Producer: `resolveModel` (domain), which now answers resolution | refusal. Consumers: app use cases (executePlan, estimatePlan, reviseArtifact), decide's model choice, and the CLI definitions agent, artifactNew and review, which only render. Contract: a refusal is a value (never a thrown error) carrying the request, the disabled providers with what each would have served, and the setting to change; a consumer starts no agent on a refusal. The CLI renders, and contains no routing logic.

### Test strategy

- the resolver refuses when nothing enabled serves a request, keeps claude-code as terminal fallback only while enabled, and names every disabled provider that would have served it — small · table · expected union variant and refusal contents per provider-flag combination · in-phase · ac-disabled-claude-never
- each routed job refuses before starting an agent when claude-code is disabled and no Codex route exists, and no claude process starts — medium · example · the fake CLI invocation log and the job's refusal · in-phase · ac-disabled-claude-never
- a code review configured on Large 4 with Vibe and Claude disabled refuses before any agent — medium · example · non-zero exit and empty fake CLI log · in-phase · ac-disabled-refused
- a code review configured on Large 4 with Vibe disabled runs on claude-sonnet-5-5 low and records relationship equivalent — medium · example · the fake claude argv and the recorded resolution · in-phase · ac-claude-terminal

### Implementation order

1. refusal type in routing types
2. resolveModel and terminal fallback
3. spoke to spoke per q-spoke-to-spoke
4. preflight agreement
5. app callers
6. CLI renderers
7. remove acceptance markers
8. jobs integration test

### Excluded scope

- Codex effort and unserved-model refusals (phase-07).
- Plan extraction and decide's interactive launch, which stay Claude-only and unrouted.
- A new persisted field in providers.json or model-routing.json.

### Verification

`phax agent resolve --model mistral-large-4-0 --effort high` with mistral-vibe and claude-code disabled exits non-zero with the four refusal lines. With claude-code re-enabled, the same command answers claude-sonnet-5-5 @ low, equivalent. tests/integration/disabledProviderRefusal.test.ts passes with no marker left.

### Expected handoff content

The refusal type's name, module and fields. The `agent resolve --json` refusal shape. Each caller's refusal message prefix. How q-spoke-to-spoke was implemented. Any test expectation changed in existing routing tests, and why. Any baselined finding that disappeared. Any deviation from the planned files, with the reason.

### Commit subject

`feat(routing): never run a disabled provider`

### Commit body

resolveModel now answers a refusal when no enabled provider serves a request. claude-code is the terminal fallback only while it is enabled, and every routed job (phase, fix loop, handoff, code review, compliance, headless authoring and revise, decide verdicts) refuses before starting an agent. The refusal names the request, each disabled provider that would have served it, and the providers.json setting that enables it.

---

## phase-06 — Acceptance tests: Codex effort straight across and unserved-model refusal {#phase-06-codex-acceptance}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief sets claude-opus-5-5 as this plan's default phase model; medium effort, as the tests follow the existing fake-codex harness.
**Acceptance phase:** passed by phase-07
**Acceptance test files:** `tests/unit/providers/codexEffortAcross.test.ts`, `tests/integration/codexUnservedRefusal.test.ts`

Frozen acceptance tests state that codex is started at exactly the routed effort, and that a model the Codex account does not serve fails with a phax refusal. The refusal names the refused model and the served models from the model cache, or says the cache could not be read, and no credential is ever read.

### Detailed instructions

- Mark every test with vitest's `it.fails`; each must fail today on an assertion.
- Create tests/unit/providers/codexEffortAcross.test.ts (ac-codex-effort-across). Call `buildCodexArgs` and `buildCodexCompletionArgs` (src/infra/providers/codexCli.ts) the way tests/unit/providers/codexCli.test.ts does, for gpt-6-sol at xhigh, max and ultra. The argv carries `model_reasoning_effort="xhigh"`, `"max"` and `"ultra"` respectively. Today they map to high and medium, so the assertions fail.
- Create tests/integration/codexUnservedRefusal.test.ts (ac-codex-unserved, ac-codex-unserved-no-cache). Follow tests/integration/providerSessionFailures.test.ts: use `makeFakeProviderCli` (tests/helpers/fakeProviderCli.ts) with a codex script that writes `ERROR: The 'gpt-6-sol' model is not supported when using Codex with a ChatGPT account.` to stderr and exits 1, and run the codex adapter's agent session for gpt-6-sol with HOME at the test's temp home.
- With cache: write `$HOME/.codex/models_cache.json` listing gpt-6-luna, gpt-5.6-terra and gpt-5.6-luna as visible and gpt-reserve and codex-auto-review as hidden. Use a minimal shape with `slug` and `visibility` per model, plus one unrelated key to show it is ignored; check the reading's §1 for visibility values (`list`, `hide`). The failure names gpt-6-sol as refused and exactly gpt-6-luna, gpt-5.6-terra and gpt-5.6-luna as served, and names the cache path. gpt-reserve is not named.
- No credential read: also write `$HOME/.codex/auth.json`. Record every path the session opens by wrapping `node:fs` and `node:fs/promises` with `vi.mock` passthrough spies that log paths, and assert that no recorded path ends in `auth.json`.
- Without cache: no models_cache.json. The failure names gpt-6-sol and says the served models could not be read, naming the `.codex/models_cache.json` path.
- Assert on content (substrings), not exact wording; the spec marks the wording as indicative. Each test gets its own temporary HOME.

### Planned files to create

- `tests/unit/providers/codexEffortAcross.test.ts`
- `tests/integration/codexUnservedRefusal.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Boundary contracts

Consumer: the phase runner, which needs codex started at the routed effort and a refusal it can show. Producer: the codex adapter (src/infra/providers/codexCli.ts). Contract: the argv's `model_reasoning_effort` equals the routed level, and an unserved-model exit becomes a failure whose message names the refused and served models (or the unreadable cache path).

### Test strategy

- codex is started with model_reasoning_effort equal to the routed xhigh, max and ultra — small · table · expected argv entries per effort · acceptance · ac-codex-effort-across
- an unserved-model exit fails with a phax refusal naming gpt-6-sol and exactly the visible cached models, and auth.json is never opened — medium · example · failure message substrings and the recorded opened paths · acceptance · ac-codex-unserved
- without a model cache the refusal still names gpt-6-sol and says the served models could not be read, with the path — medium · example · failure message substrings · acceptance · ac-codex-unserved-no-cache

### Implementation order

1. effort argv tests
2. fake codex and cache fixture
3. with-cache test
4. no-cache test

### Excluded scope

- Any change under src/ (phase-07).
- The refusal of an effort with no Codex counterpart (phase-07, in-phase).

### Verification

Every test is marked `it.fails` and the suites stay green. With a marker removed locally, each test fails on its argv or message assertion, never on a missing export.

### Expected handoff content

Both test file paths, the adapter entry the integration test drives, the cache fixture shape, and how opened paths are recorded. Any deviation from the planned files, with the reason.

### Commit subject

`test(codex): acceptance tests for routed effort and unserved-model refusal`

### Commit body

Freeze, as expected-failure tests, that codex starts at exactly the routed effort (xhigh, max, ultra), and that a model the ChatGPT account does not serve fails with a phax refusal naming the refused model and the served models from ~/.codex/models_cache.json, or the unreadable cache path, without ever opening a credential file.

---

## phase-07 — Codex at the routed effort, and a clear refusal of an unserved model {#phase-07-codex-effort-refusal}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief sets claude-opus-5-5 as this plan's default phase model. High effort because the adapter gains a new external-file read and a refusal path at the security-sensitive edge of the codex integration.

phax starts codex at exactly the effort routing chose, or refuses before starting it. When Codex refuses a model the account does not serve, the phase or job fails with a phax refusal naming the served models read from Codex's model cache, never its credentials.

### Detailed instructions

- Read src/domain/session/codexFlags.ts, src/domain/session/codex.ts, src/domain/session/codexOutcome.ts, src/infra/providers/codexCli.ts and src/infra/providers/dispatcher.ts, and find where a codex session's model and effort come from the routing resolution.
- Effort: replace `mapReasoningEffort` with a pure function in a new src/domain/session/codexRefusal.ts. It takes (model, effort, listed efforts) and answers the effort unchanged when it is one of codex's levels (low, medium, high, xhigh, max, ultra) and the entry lists it, or otherwise a refusal rendering as `codex refused: <model> has no effort "<effort>" (it takes <listed efforts>)`. Use it in buildCodexArgs, buildCodexCompletionArgs and the interactive command in src/domain/session/codex.ts. Where the session is started, look the entry's efforts up from the provider config and refuse before spawning codex.
- Unserved model: in the same domain module, add a recogniser for `The '<model>' model is not supported when using Codex with a ChatGPT account.` that answers the model id, applied to stderr and to the message of a `--json` error event.
- Add src/schemas/codexModelsCache.ts: an Effect Schema decoding the cache's model list to `{ slug, visibility }` only, ignoring every other key. Check the field names against the reading's §1, and decode tolerant of extra keys.
- In src/infra/providers/codexCli.ts, when a session or completion ends non-zero and the recogniser matches, read `$HOME/.codex/models_cache.json` (and only that file) through the adapter's existing filesystem access, and decode it. Fail with an AgentInvocationError (or the existing session-failure path) whose message renders as the spec's §6 lines: `✗ codex refused <model>: your Codex account does not serve it`, then `served: <visible slugs, in cache order> (<path>)`, or `the served models could not be read from <path>` when the file is absent, unreadable or fails to decode. Never open auth.json or any other file under ~/.codex.
- Remove the `it.fails` markers from tests/unit/providers/codexEffortAcross.test.ts and tests/integration/codexUnservedRefusal.test.ts. That is the only change allowed to those files. Every test must pass.
- Update the effort-mapping test in tests/unit/providers/codexCli.test.ts to the straight-across behaviour.
- Create tests/unit/session/codexRefusal.test.ts. Cover the effort function over every ThinkingLevel against a listed set (none, off and ultracode refused; listed levels pass unchanged; unlisted levels refused with the listed efforts named), the recogniser on matching, near-miss and unrelated lines, and the cache decoder on valid, extra-key, empty and malformed input (fuzz on a fixed seed, never a crash).
- Check that the run record names the routed effort: extend the nearest existing record test if one covers codex sessions.
- Do not edit lint-baseline.json, knip-baseline.json or the architectural guards.

### Planned files to create

- `src/domain/session/codexRefusal.ts`
- `src/schemas/codexModelsCache.ts`
- `tests/unit/session/codexRefusal.test.ts`

### Planned files to edit

- `src/domain/session/codexFlags.ts`
- `src/domain/session/codex.ts`
- `src/infra/providers/codexCli.ts`
- `tests/unit/providers/codexCli.test.ts`
- `tests/unit/providers/codexEffortAcross.test.ts`
- `tests/integration/codexUnservedRefusal.test.ts`

### Optional files that may be edited

- `src/infra/providers/dispatcher.ts`
- `src/app/executePlan.ts`
- `src/domain/session/codexOutcome.ts`
- `src/domain/errors.ts`
- `tests/integration/providerSessionFailures.test.ts`
- `tests/unit/codexReadOnlyArgs.test.ts`
- `tests/integration/declaredStopProviderArgv.test.ts`
- `tests/integration/structuredAnswerFlags.test.ts`

### Boundary contracts

Domain (codexRefusal.ts) produces two pure decisions: the effort to pass or a refusal, and the refused model id recognised in codex output. Schema (codexModelsCache.ts) decodes the external cache file at the boundary. Infra (codexCli.ts) is the only place that reads the file and spawns codex. The app/dispatcher supplies the entry's listed efforts from the provider config. No routing decision reads the cache.

### Test strategy

- every ThinkingLevel against a listed set passes unchanged or is refused naming the model, the effort and the listed efforts — small · table · expected pass or refusal per level · in-phase · ac-codex-effort-refuse
- an effort with no Codex counterpart is refused before any codex process starts — medium · example · empty fake CLI log and the refusal message · in-phase · ac-codex-effort-refuse
- the unserved-model recogniser matches Codex's exact sentence in stderr or a json error event and nothing else — small · example · expected model id or no match · in-phase · ac-codex-unserved
- the models cache decodes or is refused with a typed error, never a crash, keeping only slug and visibility — small · fuzz · the decoder's typed refusal · in-phase
- the run record names the effort codex was started at — small · example · expected effort in the recorded resolution · in-phase · ac-codex-effort-across

### Implementation order

1. domain effort function and recogniser
2. cache schema
3. adapter argv and pre-spawn refusal
4. adapter post-exit refusal with cache read
5. remove acceptance markers
6. unit tests

### Excluded scope

- Routing by what the account serves, and declaring served models through setup (a later step recorded in NEXT_STEPS by phase-11).
- Comparing the installed codex version with a slug's minimal client version.
- Reading ~/.codex/auth.json or any credential.

### Verification

The two acceptance test files pass with no marker left. A codex session for gpt-6-luna at off fails before the fake codex is invoked, naming low, medium, high, xhigh and max.

### Expected handoff content

The new module and function names, where the entry efforts are looked up, the exact refusal texts, and the cache path resolution. Which existing argv tests changed. Any baselined finding that disappeared. Any deviation from the planned files, with the reason.

### Commit subject

`feat(codex): run at the routed effort and refuse unserved models clearly`

### Commit body

Pass codex the routed effort unchanged, and refuse before starting it when the effort has no Codex counterpart or the model's entry does not list it. When Codex refuses a model the ChatGPT account does not serve, fail with a phax refusal naming the refused model and the served models read from ~/.codex/models_cache.json (slugs and visibility only, no credential read), or say the cache could not be read.

---

## phase-08 — Setup brings catalog additions into an existing providers.json {#phase-08-setup-additions}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief sets claude-opus-5-5 as this plan's default phase model; medium effort, as the change extends an existing planner function.

`phax agent setup providers --write` on an existing providers.json writes every built-in catalog entry with its built-in efforts and status, keeps each provider's enabled flag, and reports the ids it added.

### Detailed instructions

- Read src/domain/routing/providerSetup.ts (`planProviderConfig`, `withoutRetiredModels`), src/app/providerSetup.ts, and the `setup providers` command in src/cli/definitions/agent.ts.
- In `planProviderConfig`, after dropping retired ids, merge each provider's families with the built-in catalog as the plan preamble's Technical arbitrations say. Built-in entries come first, in built-in order, with built-in efforts and status. Entries only the file lists follow, in file order. A missing built-in family or provider is added, a provider added this way takes the built-in `enabled`, and an existing provider's `enabled` and other fields are kept. Do this for both sources ('file' and 'built-in').
- Add `catalogAdded: readonly string[]` to `ProviderConfigPlan`: every id the current config did not list, in built-in order, with retired successors already reported in `retiredReplaced` not repeated.
- Surface it: the `--json` answer gains `catalogAdded`, and the text output gains `  added from phax's catalog: <ids>` when it is non-empty (spec §6). The CLI only renders.
- Update tests/unit/routing/providerSetup.test.ts with small cases: an old file gains claude-fable-5-2 first in claude-fable, mistral-large-4-0 in mistral-large and every built-in Codex entry; mistral-medium-3.5 becomes deprecated; enabled flags are unchanged; a file-only entry is kept after the built-ins; a second run adds nothing (idempotence).
- Create tests/integration/setupCatalogAdditions.test.ts. Drive `phax agent setup providers --write --json` through `phaxCall` with HOME and PHAX_HOME at a temp directory holding a pre-refresh providers.json (mistral-vibe enabled, claude-code disabled, mistral-medium-3.5 active, no Fable 5.2, no Large 4). Assert the written file and the answer's `catalogAdded`.
- No new persisted field: catalogAdded is output only.

### Planned files to create

- `tests/integration/setupCatalogAdditions.test.ts`

### Planned files to edit

- `src/domain/routing/providerSetup.ts`
- `src/app/providerSetup.ts`
- `src/cli/definitions/agent.ts`
- `tests/unit/routing/providerSetup.test.ts`

### Optional files that may be edited

- `tests/integration/vibeProviderUpgrade.test.ts`
- `tests/integration/vibeInstallerRemoved.test.ts`

### Boundary contracts

Producer: `planProviderConfig` (domain), which answers the merged config and `catalogAdded`. Consumers: the setup use case, which writes the file, and the CLI, which renders `catalogAdded` in text and JSON. The written providers.json keeps its existing schema.

### Test strategy

- setup on a pre-refresh file adds every built-in entry with built-in efforts and status, keeps both enabled flags and reports every added id — medium · example · the written providers.json and the catalogAdded answer · in-phase · ac-setup-adds-entries
- merging is idempotent and keeps file-only entries after the built-ins — small · property · a second plan equals the first and adds nothing · in-phase

### Implementation order

1. domain merge and catalogAdded
2. use case
3. CLI rendering
4. unit tests
5. integration test

### Excluded scope

- Declaring the Codex served models through setup (a later step).
- Any change to routing.

### Verification

On a copy of a pre-refresh providers.json, `phax agent setup providers --write` prints `added from phax's catalog:` followed by the new ids, and a second run prints no such line.

### Expected handoff content

The merge order rule as implemented, the `catalogAdded` field in the plan and JSON answer, and the text line. Any deviation from the planned files, with the reason.

### Commit subject

`feat(setup): bring catalog additions into an existing providers.json`

### Commit body

`phax agent setup providers --write` now writes every built-in catalog entry, with its built-in efforts and status, into an existing providers.json, keeping each provider's enabled flag and any entry only the file lists, and reports the ids it added (`catalogAdded`, and an 'added from phax's catalog' line).

---

## phase-09 — Real e2e checks for the refreshed catalog {#phase-09-real-e2e}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief sets claude-opus-5-5 as this plan's default phase model; medium effort, as the suite follows the existing real e2e patterns.

`pnpm test:e2e:real` checks what only a real call can show: each served Codex model at each catalogued effort, a Vibe session on Large 4 at low, medium and high, and a one-phase run on Large 4 recorded with provider, model, effort, relationship and cost.

### Detailed instructions

- Read tests/e2e/helpers/providers.ts, runCli.ts, tempEnv.ts, operatorPhaxHome.ts and tests/e2e/vibeSecure.test.ts and semanticTrace.providers.test.ts to follow how real suites gate on an installed, signed-in provider and skip otherwise.
- Create tests/e2e/catalogRefreshReal.test.ts with three describe blocks, each skipped when its provider is not installed or signed in, following the existing helpers.
- Codex (ac-codex-real-efforts): for each served model (gpt-6-luna, gpt-5.6-terra, gpt-5.6-luna) and each effort its built-in catalog entry lists, run `codex exec --skip-git-repo-check -s read-only --model <slug> -c model_reasoning_effort="<level>" "Reply with the single word OK."` in an empty temp folder. Assert exit 0 and an answer containing OK. Derive the levels from DEFAULT_PROVIDER_CONFIG, so the test follows the catalog.
- Vibe (ac-ml4-real-sessions): run a Vibe session on mistral-large-4-0 at low, medium and high, the way vibeSecure.test.ts starts one. Assert each exits 0 and its export records the asked level under `config.models.mistral-large-4-0.thinking`.
- Run on Large 4 (ac-ml4-run): with mistral-vibe enabled, run a one-phase plan naming mistral-large-4-0 @ high through `phax run`, the way the existing real flow tests do. Assert the run record names provider mistral-vibe, model mistral-large-4-0, effort high, relationship exact, and a cost.
- These tests never run in the gate. The gate only typechecks them (`pnpm test:type`). Do not run `pnpm test:e2e:real` in this phase.

### Planned files to create

- `tests/e2e/catalogRefreshReal.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- `tests/e2e/helpers/providers.ts`
- `tests/e2e/helpers/runCli.ts`
- `tests/e2e/helpers/tempEnv.ts`

### Test strategy

- each served Codex model answers OK with exit 0 at every catalogued effort — large · table · exit code and answer text per call · in-phase · ac-codex-real-efforts
- a real Vibe session on Large 4 exits 0 at low, medium and high and its export records the asked level — large · smoke · exit code and the export's thinking value · in-phase · ac-ml4-real-sessions
- a one-phase run on Large 4 records mistral-vibe, mistral-large-4-0, high, exact and a cost — large · smoke · the run record fields · in-phase · ac-ml4-run

### Implementation order

1. provider gating
2. Codex per-effort calls
3. Vibe per-effort sessions
4. one-phase run

### Excluded scope

- Running the real suite (the operator runs `pnpm test:e2e:real` after the run).
- Changing the e2e pairs (phase-03).

### Verification

The new file typechecks under `pnpm test:type`, and is picked up by the e2e vitest config but not by the unit or integration configs.

### Expected handoff content

The test file path, the skip conditions, and the exact command the operator runs (`pnpm test:e2e:real tests/e2e/catalogRefreshReal.test.ts`). Any deviation from the planned files, with the reason.

### Commit subject

`test(e2e): real checks for Codex efforts and Mistral Large 4`

### Commit body

Add a real e2e suite, run deliberately with `pnpm test:e2e:real`, that calls each served Codex model once per catalogued effort, runs a Vibe session on Mistral Large 4 at low, medium and high, and runs a one-phase plan on Large 4, checking the recorded provider, model, effort, relationship and cost.

---

## phase-10 — Built-in defaults re-pointed by cost and the refresh-log row {#phase-10-defaults-by-cost}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief sets claude-opus-5-5 as this plan's default phase model. High effort because the cost rule is a judgment over several models and every built-in default.

docs/model-catalog.md §4–§6 re-applies the cost rule to every built-in default on the 2026-12-01 figures, and each built-in default in code equals its recorded pick. The refresh log has one row naming the reading date.

### Detailed instructions

- Read docs/model-catalog.md (§2–§3 as phase-01 wrote them, and the current §4–§6) and docs/research/catalog-reading-2026-12-01.md §2–§4 (AA v5.0.2, Coding Agent Index v2.1, prices).
- §4: rewrite the cost table on the reading date. Give per-token prices from the reading's vendor tables, AA Intelligence Index v5.0.2 per effort, and Coding Agent Index v2.1 cost per task where AA publishes it, all labelled `read 2026-12-01`. Drop the mixed-scale figures; a figure the reading does not have is `—`.
- Re-apply the rule as written: the cheapest entry that does the job at least as well as the current default, judged on per-token price first, then tokens generated, then the index. Efforts change only when the data says so. Do this for every built-in default: code review (`DEFAULT_CODE_REVIEW_MODEL`), compliance (`DEFAULT_COMPLIANCE_REVIEW_MODEL`), plan adjustment (`DEFAULT_MODEL`/`DEFAULT_EFFORT` in src/cli/definitions/adjustPlan.ts), extraction (`DEFAULT_EXTRACT_MODEL`), decide (`DEFAULT_DECIDE_MODEL`/`EFFORT`), headless authoring (`DEFAULT_AUTHORING_MODEL`/`EFFORT`), decide verdicts (`DEFAULT_VERDICTS_MODEL`/`EFFORT`) in src/schemas/phaxConfig.ts, and the planner's default phase assignment (`PHASE_MODEL_POLICY` in src/domain/routing/phaseModelPolicy.ts, Claude models only).
- Consider Claude Fable 5.2 explicitly (8/40, AA 53.89/56.32/61.87/62.22/64.77, Coding Agent 47.96 → 58.47). Each row names the reading date, its pick, the previous value and a justification on that read, including any loss accepted. Add a row for each default the current table lacks (headless authoring, decide verdicts). Extraction and decide stay on Claude.
- Change a constant in code only where its row's pick moved. If PHASE_MODEL_POLICY moves, run `pnpm gen:model-catalog` so .claude/skills/phax-planning/SKILL.md follows.
- §5 refresh checklist: add the steps this refresh showed are needed. Read every AA figure on one date and name the index version. Record a departure from the installed clients as a decided exception. Run `phax agent setup providers --write` so that an existing providers.json gains the entries.
- §6 refresh log: add one row, in the spec's §6 form, with the date 2026-12-01 and AA v5.0.2. It covers: Codex re-read from codex 0.165.0 plus GPT-6.2 by decision (efforts straight across, clear refusal of unserved models); Claude Fable 5.2 (`fable` → 5.2); Mistral Large 4 (low/medium/high, `high` ≡ Sonnet 5.5 `low`); mistral-medium-3.5 and gpt-5.5 deprecated; every active anchor re-read; a disabled provider never runs; setup brings catalog additions; defaults re-checked on cost. Branch `phax/catalog-refresh`.
- Extend tests/unit/routing/catalogRecord.test.ts (created in phase-03; it reads docs/model-catalog.md). Parse the §4 default-job table, and assert that each row's pick and effort equal the code constant it names, and that each row names 2026-12-01. Import the constants from src/schemas/phaxConfig.ts, src/cli/definitions/adjustPlan.ts and src/domain/routing/phaseModelPolicy.ts.
- Update any test pinning a default that moved.

### Planned files to create

- (none)

### Planned files to edit

- `docs/model-catalog.md`
- `tests/unit/routing/catalogRecord.test.ts`

### Optional files that may be edited

- `src/schemas/phaxConfig.ts`
- `src/cli/definitions/adjustPlan.ts`
- `src/domain/routing/phaseModelPolicy.ts`
- `.claude/skills/phax-planning/SKILL.md`
- `tests/unit/cli/adjustPlanDefaults.test.ts`
- `tests/unit/generateModelCatalog.test.ts`

### Test strategy

- each default-job row in the decision record names 2026-12-01 and its pick equals the built-in default in code — medium · table · the parsed §4 table of docs/model-catalog.md · in-phase · ac-defaults
- every AA figure in the cost table and default justifications names v5.0.2 and the reading date — medium · example · the parsed §4 table and its column headers · in-phase · ac-one-read

### Implementation order

1. §4 cost table
2. re-apply the rule per default
3. constants that moved
4. §5 checklist
5. §6 log row
6. record test

### Excluded scope

- Routing, catalog or anchor changes (phases 03, 05, 07).
- docs/model-routing.md, README.md and docs/upgrading.md (phase-11).

### Verification

Each default constant in code matches its §4 row, which names 2026-12-01, the previous value and a justification. The §6 log holds exactly one new row, dated 2026-12-01.

### Expected handoff content

For each default: the pick, the previous value and a one-line reason. Every constant that moved, and whether the planner policy changed. Any deviation from the planned files, with the reason.

### Commit subject

`docs(model-catalog): re-point built-in defaults by cost on the 2026-12-01 read`

### Commit body

Re-apply the cost rule to every built-in default (code review, compliance, plan adjustment, extraction, decide, headless authoring, decide verdicts, planner default) on AA Intelligence Index v5.0.2 and vendor prices read 2026-12-01, align the code constants with the recorded picks, extend the refresh checklist, and add the refresh-log row. A test keeps each default equal to its recorded pick.

---

## phase-11 — Docs for routing, upgrading and the next step {#phase-11-docs}

**Recommended model:** claude-sonnet-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief names claude-sonnet-5 for mechanical doc phases, and this phase transcribes facts that earlier phases settled.

Operators reading docs/model-routing.md, the README, docs/upgrading.md and the model-routing skill find the new mistral-large family, both refusals, the Large 4 equivalence, the terminal fallback that applies only while enabled, and setup bringing catalog additions. NEXT_STEPS records the later served-models step.

### Detailed instructions

- Read the handoffs of phases 03, 05, 07, 08 and 10 for the exact names, texts and picks. Read docs/model-catalog.md as it now stands. Describe only what the code does.
- docs/model-routing.md (the spec's docs page). Add mistral-large to the family table and the heuristic. Describe the Large 4 equivalence (high ≡ claude-sonnet-5-5 low, the only hub-first route to it) and the rule that keeps other requests off it. Replace 'resolveModel is total' and the unconditional claude-code terminal with: claude-code is the terminal fallback only while enabled, and otherwise the request is refused. Show both refusals with the spec §11 examples (the unserved Codex refusal and the disabled-provider refusal). Describe spoke requests as the operator answered q-spoke-to-spoke. State that Codex runs at the routed effort or refuses.
- README.md, Vibe section: Mistral Large 4 (low, medium, high), mistral-medium-3.5 deprecated, and Sonnet 5.5 at low may run on Large 4 when Vibe is enabled and first. Codex section: the catalogued models, efforts passed straight across, the clear refusal on a ChatGPT account that does not serve a model, and that phax reads only `~/.codex/models_cache.json` for that message.
- docs/upgrading.md: a new entry saying that mistral-medium-3.5 is deprecated, that `phax agent setup providers --write` now brings catalog entries into an existing providers.json and reports `catalogAdded`, that Sonnet 5.5 at low may run on Large 4, that a disabled provider (claude-code included) now refuses instead of running, that Codex no longer clamps xhigh/max/ultra, and every default that moved in phase-10.
- .claude/skills/model-routing/SKILL.md: update the worked examples to the new catalog (Fable 5.2, Large 4 by name and from Sonnet 5.5 low, a disabled-provider refusal, the Codex pair to gpt-6-luna) and the family list.
- NEXT_STEPS.md: mark codex-catalog-refresh, mistral-large-4 and 'Catalog refresh on AA v5.0.1' as landed by `catalog-refresh` (on v5.0.2). Add the later step: declaring the served Codex models through `phax agent setup providers --write`, with preflight naming an unlisted model (q-codex-served's declare-via-setup option).
- Keep the style of each file; refer to the plan by its slug `catalog-refresh`.

### Planned files to create

- (none)

### Planned files to edit

- `docs/model-routing.md`
- `README.md`
- `docs/upgrading.md`
- `.claude/skills/model-routing/SKILL.md`
- `NEXT_STEPS.md`

### Optional files that may be edited

- `docs/security.md`

### Test strategy

- (none)

### Implementation order

1. docs/model-routing.md
2. README.md
3. docs/upgrading.md
4. model-routing skill
5. NEXT_STEPS.md

### Excluded scope

- Any code or test change.
- docs/model-catalog.md (phases 01 and 10).

### Verification

Every refusal text quoted in the docs matches the one the code prints (phase-05 and phase-07 handoffs). Every default named matches docs/model-catalog.md §4. NEXT_STEPS names the served-models step.

### Expected handoff content

The sections changed in each file, and any statement left out because the code does not support it. Any deviation from the planned files, with the reason.

### Commit subject

`docs(routing): Mistral Large 4, refusals and setup additions`

### Commit body

Document the mistral-large family and Large 4's equivalence to Sonnet 5.5 low, the refusal when no enabled provider serves a request (claude-code is the fallback only while enabled), Codex efforts passed straight across and the clear refusal of an unserved model, and setup bringing catalog additions into an existing providers.json. Add the upgrade notes, and record in NEXT_STEPS the later step of declaring the served Codex models through setup.
