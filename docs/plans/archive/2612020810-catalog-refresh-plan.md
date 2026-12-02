---
status: Completed
source-spec: docs/specs/2612011048-catalog-refresh.md
completes-spec: true
approved:
  date: 2026-12-02
  baseline: 7d94914
---
# Catalog refresh

Implements the approved spec docs/specs/2612011048-catalog-refresh.md in full, as one run of eleven phases. The work runs inside-out. First the catalog vocabulary: the `by-name` status and the `mistral-large` family. Then the catalog data and its decision record, all on one reading. Then Codex efforts passed straight across, with the clear refusal of an unserved model (an acceptance pair). Then setup bringing catalog additions into an existing providers.json. Then the routing behaviour (an acceptance pair): a disabled provider never runs, a disabled spoke follows its anchor path in providerPriority order, and every resolution names its route. Then the route in the authoring, revision and review records, the real e2e, the defaults re-pointed by cost with the refresh-log row, and the docs last.

Every figure comes from docs/research/catalog-reading-2026-12-01.md, read 2026-12-01, with §4 added 2026-12-02. No phase reads the web, the installed clients or ~/.codex, and a figure not in the reading is not used. AA's Intelligence Index is v5.0.2 everywhere. Mistral Large 4 is placed on FrontierCode-AA 2.0 instead: anchored on claude-haiku-5-5, efforts straight across, relation `downgrade`, status `by-name`.

Run prerequisites:
- Phases 02, 10 and 11 write skill files (.claude/skills/phax-planning/SKILL.md through `pnpm gen:model-catalog`, and .claude/skills/model-routing/SKILL.md), so the run needs `phax run --allow-skill-edits`.
- Before the run, the operator lifts the protected guard entries and baselines listed in the Technical arbitrations.
- The real e2e (`pnpm test:e2e:real`) is not part of the gate. The operator runs it deliberately after the run: it confirms the Vibe levels of Mistral Large 4 and the served Codex efforts against the real providers.

## Gate profile

`standard`

## Required commands

- `pnpm gen:model-catalog`
- `pnpm exec tsx`

Both commands are already in `security.agentCommands` in phax.json: `pnpm gen:model-catalog` renders the planner's catalog table and policy block, and `pnpm exec tsx` runs `scripts/schemas-check.ts --write` when phase-08 freezes the record shapes. No security configuration change is needed.

## Technical arbitrations

- GPT-6.2 Astra and Sol (gpt-6.2-astra, gpt-6.2-sol) are catalogued although the installed codex 0.165.0 does not ship them. The operator decided this on 2026-12-01, and it departs, for these two entries only, from the spec's settled point that the installed clients are the ground truth. Their efforts (low to ultra) come from OpenAI's guidance and AA's variants (§3 of the reading), marked unconfirmed by a bundled catalog and by a real call in docs/model-catalog.md. Loss accepted: two catalog entries rest on vendor documentation rather than the client phax drives, so a level codex 0.171+ does not list fails one phase loudly.
- An active Codex spoke that AA v5.0.2 scores at only some of its efforts (for example gpt-6-sol, scored at max only) is anchored at every effort to the Claude entry closest on the efforts both sides have scored, straight across. Each unscored effort takes the relation measured at its nearest scored effort and is marked `inferred` in docs/model-catalog.md §3. This follows from q-unscored-anchors (every active spoke re-anchored on one read). Loss accepted: some edges are inferred, not measured.
- Equivalence keys are listed newest-first, in catalog order, and hub → spoke keeps today's rule that the first exact edge in table order wins. The decision record names the spoke each Claude (entry, effort) reaches. Expected outcome, which phase-02 checks: gpt-6-luna is closest to claude-haiku-5-5 on v5.0.2, so Haiku 5.5 gains a Codex route through Luna. That route serves the spec's anchor-path example (Large 4 high → Haiku 5.5 high → gpt-6-luna) and the e2e Codex pair. Loss accepted: docs/model-catalog.md's 'Haiku 5.5 is Claude-only' no longer holds.
- The route shape (left open by the spec): RoutingResolution gains a required `route`, either `{ kind: "direct" }` or `{ kind: "anchor", anchor: { model, effort }, toAnchor, fromAnchor }`. `toAnchor` is the requested spoke → Claude anchor relation, stated from the spoke's side. `fromAnchor` is the anchor → selected relation: `exact` when claude-code runs the anchor itself, else the hub → spoke edge's relation. The top-level `relationship` keeps today's meaning, the composition of the steps. `phax agent resolve` shows `Through anchor: <model> @ <effort> (<toAnchor>)`, and the anchor → selected step under `route.fromAnchor`. Loss accepted: the indicative surface's `Relationship:` line for a Codex-via-anchor route reads the composed relation, not the last step.
- `resolveModel` stops being total: it returns `{ kind: "resolved", resolution }` or `{ kind: "refused", refusal }`. The refusal names the requested model and effort and every disabled provider the path met, with its role: the request's own provider, claude-code as fallback on the anchor, or a spoke linked from the anchor. Every caller refuses before starting an agent. The silent `defaulted to claude-code/claude-sonnet` survives only while claude-code is enabled. Loss accepted: every call site handles a refusal, and docs/model-routing.md drops 'resolveModel is total'.
- A request naming a spoke whose own provider is enabled runs on that provider natively, whatever providerPriority says. providerPriority orders only the substitutes, on the anchor path of a disabled spoke and for Claude requests. This is what §5.10 requires of Large 4, applied to every spoke. Loss accepted: an operator who put another provider before a spoke's own enabled provider no longer gets that spoke's request substituted onto it.
- `pickActiveEntry` resolves an exact id whose status is `active` or `by-name` to itself. An alias or uncatalogued id picks the first `active` entry of its family, never a `by-name` one. The `mistral` heuristic for an uncatalogued Mistral id now yields the `mistral-large` family, the line Mistral replaces Medium with. Loss accepted: a misspelled Mistral id resolves to the family's first entry (Large 4) as today's fallback-to-first-entry does, instead of being refused.
- The unserved-model refusal keeps the failure kind `provider-error` and replaces its message with phax's refusal: `codex refused <model>: your Codex account does not serve it` plus the served line, or the 'could not be read' line. It reads only `~/.codex/models_cache.json`, from os.homedir(), and decodes slugs and visibility only, with unknown keys ignored and an undecodable file treated as unreadable. CODEX_HOME is not consulted, and no other file under ~/.codex is ever opened. Loss accepted: no distinct persisted failure kind, which would change the decision and revision record formats, and an operator using CODEX_HOME sees the 'could not be read' wording. The cache shape `{ models: [{ slug, visibility }] }` is the bundled catalog's `"models": [` shape (§1 of the reading). The operator's real e2e confirms it.
- `phax agent setup providers --write` writes, for every built-in provider, the built-in families and entries in built-in order with built-in efforts and status. The file's own extra entries follow within their family, and its extra families and providers are kept. Enabled flags stay as the file had them. `catalogAdded` lists every id the file did not list, in config order. Loss accepted: an operator's hand edit to a built-in entry's efforts or status is overwritten (spec §5.6).
- Acceptance tests sit on stable entries that exist today: `phax agent resolve` driven in-process through `phaxCall` with the configs mocked, and `runCodexAgent` with the stand-in codex from tests/helpers/fakeProviderCli.ts. No stub module is planned, so knip's production run sees no test-only export. ac-disabled-claude-never's resolve test uses a routing fixture where claude-opus-5-5 has no Codex edge, the condition the criterion states, because the refreshed table may give Opus 5.5 one (GPT-6.2 Sol sits closest to it). The model cache shape is frozen in the codex acceptance tests as stated above.
- Operator lifts before the run (protected files). These assume q-route-in-records = manifest-field; another answer revises the plan first. (1) tests/unit/architecturalGuards.test.ts CLOSURE_SRC_ALLOWLIST gains src/schemas/routeRecord.ts, src/schemas/history/authoring-record-manifest/0.30.0.ts, src/schemas/history/review-record-manifest/0.29.0.ts and src/schemas/history/revision-record-manifest/0.38.0.ts (phase-08). (2) lint-baseline.json: entries a phase is likely to lower: src/domain/routing/catalog.ts no-unsafe-type-assertion (4, phases 01/07), src/domain/routing/resolve.ts no-unsafe-type-assertion (2, phases 01/07), src/domain/routing/preflight.ts no-unsafe-type-assertion (1, phases 01/07), src/cli/definitions/agent.ts no-unsafe-type-assertion and no-unnecessary-type-assertion (phases 05/07), src/infra/providers/codexCli.ts (2, phase-04), tests/e2e/vibeSecure.test.ts (3, phase-09), and the tests/unit/routing/*.test.ts and tests/unit/providers/codexCli.test.ts entries edited in phases 01, 02, 04 and 07. (3) knip-baseline.json: src/domain/routing/catalog.ts `isDeprecated` (phase-01 may use or drop it). A phase never edits a baseline. A finding it adds is fixed in the code, and a lowered entry is reported in its handoff.

## Arbitrated questions

### q-route-in-records — Where do the authoring, revision and review records name the route (requested model, Claude anchor, selected model, each step's relationship) that spec §5.18 requires? The phase record already carries model-resolution.json, which gains `route` in phase-07.

- manifest-field — A required `routing` field (requested model and effort, route, relationship) in the authoring, revision and review record manifests, each format's current shape frozen under src/schemas/history/ and its stamp moved — abandons: a light change: three persisted formats change shape at once, each with a frozen module, a schemas-package release entry, a property-test generator and a guard allowlist entry the operator writes before the run; an older phax refuses the new manifests
- resolution-file — Write model-resolution.json, made a new versioned format `model-resolution` born with `$schema`, into every authoring, revision and review record entry beside its existing files; the manifests stay as they are — abandons: the manifest as the one place a record's facts live: `phax records explain` on a manifest alone cannot say what was asked or which anchor was used, and the review entry stops carrying only its review file, a documented invariant readers rely on

Recommendation: manifest-field — The authoring and revision manifests already state provider, model and effort, and readers look there. Putting the route beside them, required and explicit per variant, follows the schema policy, while a side file splits one record's facts across two files. The cost is the frozen-shape machinery, which phax already has. The plan's phase-08 is written for this option, and the guard lift in the Technical arbitrations assumes it. Another answer revises phase-08 and that lift before approval.

Decision: manifest-field — by operator (Rémy Loubradou), 2026-12-02
Why: The authoring and revision manifests already state provider, model and effort, and readers look there. Putting the route beside them, required and explicit per variant, follows the schema policy, while a side file splits one record's facts across two files. The cost is the frozen-shape machinery, which phax already has. The plan's phase-08 is written for this option, and the guard lift in the Technical arbitrations assumes it. Another answer revises phase-08 and that lift before approval. Advocate: The strongest case for resolution-file: the three manifest formats keep their shapes, so no frozen module, release entry or guard lift is needed and an older phax goes on reading the manifests, while the records reuse the same resolution file the phase record already carries. Principles: E0, C1, C5. Reversibility: costly. Revised: none. Phase: phase-08.

## Decision log

- 2026-12-02 q-route-in-records decided manifest-field — operator (Rémy Loubradou)

---

## phase-01 — Catalog vocabulary: by-name status and mistral-large family {#phase-01-catalog-vocabulary}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief makes claude-opus-5-5 this plan's default for code phases; medium effort because the semantics are settled in the spec and the change is local to the routing domain.

Routing, preflight and `phax agent models` understand a third catalog status, `by-name` (reached only when named), and a new `mistral-large` family. Hub → spoke routing skips a by-name entry as it skips a deprecated one, while an exact request, preflight and the spoke → hub fallback accept it. No catalog entry uses either value yet.

### Detailed instructions

- src/schemas/providerConfig.ts: `CatalogEntryStatusSchema` becomes `Schema.Literals(["active", "by-name", "deprecated"])`. Required, explicit, no shim.
- src/schemas/modelRouting.ts `ModelFamilySchema` and src/domain/routing/types.ts `ModelFamily`: add `"mistral-large"` (place it before `"mistral-medium"`).
- src/domain/routing/catalog.ts `hubToSpoke`: skip a spoke whose catalog status is `deprecated` or `by-name`, for both the exact edge and the nearest-effort edge. `spokeToHub` and `spokeToHubAny` stay status-blind, so a by-name spoke falls back to its anchor. Update the doc comments: 'Deprecated spokes are one-way' now reads 'deprecated and by-name spokes'.
- src/domain/routing/resolve.ts `pickActiveEntry`: an exact id match is taken when its status is `active` or `by-name`. An alias or an id that is not the entry's id picks the first `active` entry and never a `by-name` one, then falls back to the first entry as today. `resolveFamily`'s heuristic maps an id containing `mistral` to `mistral-large`.
- src/domain/routing/preflight.ts: a by-name entry passes preflight like an active one. For a deprecated model, after the same-family active alternatives, also offer every non-deprecated (active or by-name) entry of the same provider in other families, with its efforts and in catalog order, so a deprecated mistral-medium-3.5 will offer mistral-large-4-0 once phase-02 adds it. The disabled-provider rule is unchanged in this phase.
- src/cli/definitions/agent.ts: `AgentModelsOutput`'s status literal gains `by-name`, and the text render prints ` (by-name)` beside such an entry as it prints ` (deprecated)`.
- Tests use hand-built ProviderConfig/ModelRouting fixtures, never DEFAULT_PROVIDER_CONFIG (phase-02 changes it). Cover: a by-name spoke anchored on a Claude entry is never selected for that Claude request at an exact or nearest effort, under allowDowngrade true and false; the same spoke requested by its own id resolves to itself exactly; with its provider disabled it falls back to its anchor; an alias in its family never picks it; preflight accepts it; a deprecated entry's alternatives include a by-name entry of another family of the same provider; providers.json with status `by-name` decodes and one with `retired` is refused.
- Do not add an export only tests use: knip's production run fails on it. Keep each new helper module-private or use it from production code.

### Planned files to create

- (none)

### Planned files to edit

- `src/schemas/providerConfig.ts`
- `src/schemas/modelRouting.ts`
- `src/domain/routing/types.ts`
- `src/domain/routing/catalog.ts`
- `src/domain/routing/resolve.ts`
- `src/domain/routing/preflight.ts`
- `src/cli/definitions/agent.ts`
- `tests/unit/routing/catalog.test.ts`
- `tests/unit/routing/resolve.test.ts`
- `tests/unit/routing/preflight.test.ts`
- `tests/unit/routing/schemas.test.ts`
- `tests/unit/cli/agent.test.ts`

### Optional files that may be edited

- `src/schemas/telemetryEvents.ts`
- `tests/unit/routing/sameFamilyPreservation.test.ts`
- `tests/unit/routing/securityFallback.test.ts`
- `tests/unit/telemetry/modelResolved.test.ts`

### Boundary contracts

providers.json (consumer: phax's loader; producer: the operator and `phax agent setup providers`) gains the status value `by-name`. The decode is strict, so the literal set is the contract. The routing domain (producer) gives `phax agent models` (consumer) an entry status it renders verbatim.

### Test strategy

- a by-name spoke is never reached hub → spoke at an exact or nearest effort, under allowDowngrade true and false — small · table · fixture catalog: every (Claude effort, allowDowngrade) pair selects no by-name entry · in-phase
- a by-name entry named by its own id resolves to itself, and falls back to its Claude anchor when its provider is disabled — small · example · expected selected provider, model and relationship · in-phase
- preflight accepts a by-name entry and offers it as an alternative to a deprecated entry of the same provider — small · example · preflight failures and alternatives lists · in-phase
- providers.json decodes the three statuses and refuses any other — small · boundary · decode success or typed refusal · in-phase

### Implementation order

1. Schemas and types (status and family literals)
2. catalog.ts hub → spoke skip
3. resolve.ts pickActiveEntry and heuristic
4. preflight.ts alternatives
5. agent.ts models output
6. tests

### Excluded scope

- Any change to DEFAULT_PROVIDER_CONFIG or DEFAULT_MODEL_ROUTING (phase-02).
- The anchor path, refusals and the route field (phase-07).
- Docs (phase-11).

### Verification

The unit tests show, on a fixture catalog with a by-name spoke anchored on a Claude entry, that no Claude request reaches it while its own id resolves to it exactly. `phax agent models` on such a fixture prints `(by-name)`.

### Expected handoff content

The exact literal sets now in ModelFamilySchema and CatalogEntryStatusSchema; how pickActiveEntry treats by-name (exact only); the preflight alternative order; any baselined lint or knip entry the change lowered (file, rule, count); any deviation from the planned files with its reason.

### Commit subject

`feat(routing): add the by-name catalog status and the mistral-large family`

### Commit body

A catalog entry can now be reached by name only: hub-to-spoke routing skips a by-name entry as it skips a deprecated one, while an exact request, preflight and the spoke-to-hub fallback accept it. The mistral-large family joins the family literals, and an uncatalogued Mistral id now falls to it. Preflight offers same-provider entries of other families as alternatives to a deprecated model. No catalog entry uses the new values yet.

---

## phase-02 — Catalog data on the 2026-12-01 reading {#phase-02-catalog-data}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief makes claude-opus-5-5 the default for this plan; high effort because placing every spoke on a new scale, with inferred edges and table-order ties, is judgment across the whole catalog that later phases and acceptance tests depend on.

The built-in catalog and equivalence table state what each provider offers on the 2026-12-01 reading: Codex re-read from codex 0.165.0 plus GPT-6.2, Claude Fable 5.2 as the current Fable, Mistral Large 4 by name, mistral-medium-3.5 and gpt-5.5 deprecated, every active anchor re-read on AA Intelligence Index v5.0.2 and Large 4 placed on FrontierCode-AA 2.0. The decision record §1–§3, the planner's catalog table and the real e2e pairs follow.

### Detailed instructions

- Read docs/research/catalog-reading-2026-12-01.md first. It is the only source: a figure not in it is not used. Read docs/model-catalog.md §1–§3 for the rules (newest first, efforts straight across, ultra → max, ultracode never anchored, `equivalent` within about one point).
- src/domain/routing/defaults.ts, claude-code: prepend `claude-fable-5-2` to claude-fable, efforts low, medium, high, xhigh, max, ultracode (xhigh_effort and max_effort, Claude Code 2.1.332), status active, so `fable` resolves to it. Every other Claude entry stays active: Claude Code 2.1.332's table still lists each one.
- mistral-vibe: a `mistral-large` family listed before `mistral-medium`, holding `mistral-large-4-0` with efforts low, medium and high and status `by-name`. Off is left out (q-ml4-off). `mistral-medium-3.5` keeps off and high, status `deprecated`.
- codex-cli openai-gpt, newest first: gpt-6.2-sol, gpt-6.2-astra (low, medium, high, xhigh, max, ultra; active; unconfirmed, see the Technical arbitrations), then gpt-6.1-sol and gpt-6.1-terra (bundled efforts low to ultra), then gpt-6-sol, gpt-6-luna and gpt-6-astra (efforts as bundled), then the deprecated gpt-5.6-luna, gpt-5.6-terra and gpt-5.6-sol. `gpt-5.5` becomes `deprecated`: its bundled entry carries `upgrade: gpt-6-sol`. No hidden slug is listed and no id is deleted. Update the comments to cite codex 0.165.0's bundled catalog, read 2026-12-01.
- DEFAULT_MODEL_ROUTING.equivalence: list the keys newest first. Re-anchor every active Codex spoke on AA Intelligence Index v5.0.2 to the closest Claude entry the read scores, straight across, with ultra → max. Use `equivalent` within about one point, else the honest relation. A spoke effort without a score takes the rule in the Technical arbitrations and is marked inferred. Expected, and checked by a test: gpt-6-luna anchors claude-haiku-5-5. Add `mistral-large-4-0`: low, medium and high → claude-haiku-5-5 at the same effort, relation `downgrade`. Keep the edges and recorded basis of gpt-5.6-*, gpt-5.5 and mistral-medium-3.5 unchanged. Every edge must name a Claude id in the catalog.
- src/domain/routing/prices.ts: add `claude-fable-5-2` at 8 / 40 / 0.20 / 10 / 16 and set `claude-sonnet-5-5`'s cache read to 0.10, both from §2.4 of the reading.
- docs/model-catalog.md, §1–§3 only (§4–§6 are phase-10's). 'State described' names this plan. §1: the bundled catalog was read from the installed codex 0.165.0 binary, not run and not npm-packed; the models cache, slugs and visibility only, as the served set; real calls; Claude Code 2.1.332; AA v5.0.2; FrontierCode-AA 2.0; ECI. §2: one row per entry citing the client version or real call its id and each effort came from. Mark every effort not confirmed by a real call, and name the GPT-6.2 departure. §3: anchors with their numbers and relation, each active spoke's basis naming 'AA Intelligence Index v5.0.2, read 2026-12-01', Large 4's row citing FrontierCode-AA 2.0 (high 20, medium 18 against Haiku 5.5 max 23) with its Intelligence Index 26.12, Coding Agent Index 40.59 and ECI 154.60 (CI 151.88–157.42) beside it, and deprecated rows keeping their basis. Rewrite the prose on which Claude entries reach Codex, by-name, and Haiku 5.5's new Luna route.
- Run `pnpm gen:model-catalog` to re-render the table in .claude/skills/phax-planning/SKILL.md. PHASE_MODEL_POLICY is unchanged and names Claude models only.
- tests/e2e/helpers/providers.ts: the Codex pair becomes the Claude pair that routes, with codex-cli forced first, to gpt-6-luna under the refreshed table (expected claude-haiku-5-5 @ medium), with a comment saying any ChatGPT account tier serves Luna. The Vibe pair becomes mistral-large-4-0 @ low, named directly, with a comment that no Claude pair routes to Large 4. Claude Code keeps its pair. Update tests/unit/routing/e2eFixtureRouting.test.ts to match.
- Update the existing tests that pin old catalog facts: catalog.test.ts, sameFamilyPreservation.test.ts (Haiku 5.5 now reaches Luna when codex is first), vibeModelCatalog.test.ts, and any other routing test the data change breaks. Change their expectations to the refreshed data, never their intent.
- Create tests/unit/routing/catalogRefresh.test.ts holding the in-phase criteria tests listed in the Test strategy. The expected Codex rows are hard-coded from the reading's §1 table.

### Planned files to create

- `tests/unit/routing/catalogRefresh.test.ts`

### Planned files to edit

- `src/domain/routing/defaults.ts`
- `src/domain/routing/prices.ts`
- `docs/model-catalog.md`
- `.claude/skills/phax-planning/SKILL.md`
- `tests/e2e/helpers/providers.ts`
- `tests/unit/routing/e2eFixtureRouting.test.ts`
- `tests/unit/routing/catalog.test.ts`
- `tests/unit/routing/sameFamilyPreservation.test.ts`
- `tests/unit/routing/vibeModelCatalog.test.ts`

### Optional files that may be edited

- `tests/unit/routing/resolve.test.ts`
- `tests/unit/routing/preflight.test.ts`
- `tests/unit/routing/securityFallback.test.ts`
- `tests/unit/routing/prices.test.ts`
- `tests/unit/routing/effortLevels.test.ts`
- `tests/unit/routing/providerSetup.test.ts`
- `tests/unit/routing/loadRouting.test.ts`
- `tests/unit/generateModelCatalog.test.ts`
- `tests/unit/skills/catalog.test.ts`
- `tests/unit/cli/agent.test.ts`
- `tests/integration/routing.test.ts`
- `tests/integration/agentSetupProviders.test.ts`
- `tests/integration/vibeProviderUpgrade.test.ts`
- `tests/integration/resumeRoutingRefusal.test.ts`

### Boundary contracts

DEFAULT_PROVIDER_CONFIG and DEFAULT_MODEL_ROUTING (producer) feed routing, preflight, setup and `pnpm gen:model-catalog` (consumers). The contract is the catalog's ordering (newest first; the first active entry is the alias target) and equivalence keyed by spoke id with hub-centric edges. The planner's skill table is generated from it and drift-checked by the gate.

### Test strategy

- every picker-visible codex 0.165.0 slug plus GPT-6.2 is listed newest first with its read efforts, upgrade-pointer slugs are deprecated, no hidden slug is listed, and every previously catalogued id remains — small · table · the reading's §1 bundled-catalog table and the pre-refresh id list, hard-coded · in-phase · ac-codex-entries
- the `fable` alias at high resolves to claude-fable-5-2, and preflight accepts claude-fable-5-2 at each effort Claude Code's table lists — small · table · expected concrete model and an empty failure list · in-phase · ac-fable-5-2
- preflight passes mistral-large-4-0 at low, medium and high and fails off, xhigh and max naming low, medium, high — small · boundary · preflight reasons naming the supported efforts · in-phase · ac-ml4-lint
- with mistral-vibe enabled and first and allowDowngrade true, no active Claude entry at any of its efforts resolves to mistral-large-4-0 — small · table · no resolution's concrete model is mistral-large-4-0 · in-phase · ac-ml4-no-implicit
- preflight fails mistral-medium-3.5 as deprecated offering mistral-large-4-0, and claude-haiku-4-5-20251001 at none with Vibe first does not select mistral-medium-3.5 — small · example · preflight reasons and alternatives; resolved concrete model · in-phase · ac-medium-deprecated
- the rendered planner table lists claude-fable-5-2 active, mistral-large-4-0 by-name and mistral-medium-3.5 deprecated, and the policy names Claude models only — small · example · renderCatalogTable rows and phaseModelPolicyFindings empty · in-phase · ac-planner-table
- every active spoke's anchor row in docs/model-catalog.md §3 names Intelligence Index v5.0.2 and 2026-12-01, and Large 4's names FrontierCode-AA 2.0 with its other scores beside it — small · table · §3 table rows matched against the spoke ids of DEFAULT_MODEL_ROUTING · in-phase · ac-one-read
- the decision record marks each served Codex level as confirmed by a real call on 2026-12-01 and every other Codex level as read from the bundled catalog only — small · table · §2 codex rows against the reading's real-call table · in-phase · ac-codex-real-efforts
- the Codex e2e pair, with codex-cli forced first, selects gpt-6-luna; the Vibe pair is mistral-large-4-0 at low; each pair carries its reason comment — small · example · resolved concrete model and the E2E_PROVIDERS entries · in-phase · ac-e2e-pairs
- Large 4 at low, medium and high anchors claude-haiku-5-5 at the same effort with relation downgrade — small · table · DEFAULT_MODEL_ROUTING edges · in-phase · ac-ml4-fallback-haiku

### Implementation order

1. Compute the anchors from the reading and write them down
2. defaults.ts catalog and equivalence
3. prices.ts
4. Fix the existing routing tests to the new data
5. catalogRefresh.test.ts
6. e2e helper pairs and e2eFixtureRouting
7. docs/model-catalog.md §1–§3
8. pnpm gen:model-catalog

### Excluded scope

- docs/model-catalog.md §4–§6 and every built-in default (phase-10).
- Routing behaviour changes: anchor path, refusals, route field (phase-07).
- Codex effort mapping and refusals (phase-04).
- Setup merging catalog entries (phase-05).
- The real e2e session tests in tests/e2e/vibeSecure.test.ts and a Codex efforts suite (phase-09).

### Verification

`pnpm gen:model-catalog -- --check` reports no drift. catalogRefresh.test.ts shows the Codex rows equal the reading's table and no Claude request reaches Large 4. A resolution of mistral-large-4-0 at high with only claude-code enabled lands on claude-haiku-5-5 at high.

### Expected handoff content

The full anchor table you wrote (spoke, effort → Claude id, effort, relation, numbers, measured or inferred); which Claude (entry, effort) pairs reach which Codex spoke; the Codex e2e pair chosen and its resolution; the catalog order of openai-gpt; every test whose expectation changed and why; any deviation from the planned files.

### Commit subject

`feat(catalog): refresh the catalog on the 2026-12-01 reading`

### Commit body

Codex entries are re-read from codex 0.165.0's bundled catalog, with GPT-6.2 Astra and Sol added on the operator's decision. gpt-5.5 is deprecated. Claude Fable 5.2 is the current Fable. Mistral Large 4 is catalogued by name in its own family, anchored on Claude Haiku 5.5 as a downgrade from FrontierCode-AA 2.0. mistral-medium-3.5 is deprecated. Every active anchor is re-read on AA Intelligence Index v5.0.2 (2026-12-01). The decision record's sources, entries and anchors, the planner table and the real e2e pairs follow.

---

## phase-03 — Acceptance tests: Codex effort straight across and clear refusals {#phase-03-codex-acceptance}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief makes claude-opus-5-5 the default for this plan's code phases; medium effort since the tests follow the existing stand-in codex pattern.
**Acceptance phase:** passed by phase-04
**Acceptance test files:** `tests/unit/providers/codexRoutedEffort.test.ts`

Frozen acceptance tests state what the Codex adapter must do, before the code: pass the routed effort to codex unchanged, refuse before starting codex an effort the entry does not list or codex has no counterpart for, and turn Codex's refusal of an unserved model into a phax refusal naming the served models read from the model cache, or saying they could not be read.

### Detailed instructions

- Create tests/unit/providers/codexRoutedEffort.test.ts. Every test is marked `it.fails` (the vitest-acceptance provider requires `.fails` on each added test, and no skip/todo/only).
- Drive the stable entry `runCodexAgent(prompt, options, entry)` from src/infra/providers/codexCli.ts with the stand-in codex from tests/helpers/fakeProviderCli.ts (`makeFakeProviderCli`, `setScript`/`setScripts`, `invocations()`), stubbing PHAX_FAKE_CLI_LOG, PHAX_FAKE_CLI_SCRIPT and HOME as tests/unit/providers/codexCli.test.ts does in 'the answer schema file'. Use a temporary HOME per test.
- The entry is a hand-built codex-cli provider entry: gpt-6-sol with low, medium, high, xhigh, max, ultra and gpt-6-luna with low, medium, high, xhigh, max.
- Effort straight across (ac-codex-effort-across): gpt-6-sol at xhigh, at max and at ultra. Each invocation's argv carries exactly `model_reasoning_effort="xhigh"` (and `max`, `ultra` respectively).
- Effort refused (ac-codex-effort-refuse): gpt-6-luna at off, at ultra and at ultracode, and gpt-6-sol at none. Each fails before any invocation (`invocations()` is empty), with a message naming the model, the effort and the efforts the entry lists, e.g. it contains `gpt-6-luna`, `"off"` and `low, medium, high, xhigh, max`.
- Unserved, with cache (ac-codex-unserved): the stand-in codex exits 1 with stderr `ERROR: The 'gpt-6-sol' model is not supported when using Codex with a ChatGPT account.`. HOME/.codex/models_cache.json is `{"models":[{"slug":"gpt-6-luna","visibility":"list"},{"slug":"gpt-5.6-terra","visibility":"list"},{"slug":"gpt-5.6-luna","visibility":"list"},{"slug":"gpt-reserve","visibility":"hide"}]}`, and HOME/.codex/auth.json holds a sentinel token. The run fails with a message containing `codex refused gpt-6-sol: your Codex account does not serve it` and `served: gpt-6-luna, gpt-5.6-terra, gpt-5.6-luna`, not containing `gpt-reserve` or the sentinel.
- Unserved, without cache (ac-codex-unserved-no-cache): the same stand-in and no models_cache.json. The message contains `codex refused gpt-6-sol: your Codex account does not serve it`, `could not be read` and the cache path under the temporary HOME. A second case with a cache file that is not JSON gives the same wording.
- Assert on the failure's message through `Effect.runPromiseExit` or `Effect.flip`, without depending on a new error type: the passing phase chooses the type.
- Each test must fail today on its assertion, not on a missing export or type: today the effort is clamped (high or medium), codex is spawned, and Codex's own message is passed through.

### Planned files to create

- `tests/unit/providers/codexRoutedEffort.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- `tests/helpers/fakeProviderCli.ts`

### Boundary contracts

The Codex adapter (producer) gives phase, fix-loop, handoff and job runners (consumers) one promise: a codex process is started only at an effort the routed entry lists and codex accepts, with that exact level, and a Codex refusal of an unserved model surfaces as a phax refusal naming the served models, read from ~/.codex/models_cache.json only.

### Test strategy

- codex is started at exactly the routed effort for xhigh, max and ultra — medium · example · the stand-in codex's recorded argv · acceptance · ac-codex-effort-across
- an effort the entry does not list, or with no Codex counterpart, is refused naming model, effort and listed efforts, with no codex process started — medium · boundary · failure message and an empty invocation log · acceptance · ac-codex-effort-refuse
- Codex's unserved-model refusal becomes a phax refusal naming exactly the visible served slugs from the model cache and nothing from auth.json — medium · example · the refusal text against the fixture cache · acceptance · ac-codex-unserved
- without a readable model cache the refusal still names the model and says the served models could not be read, naming the cache path — medium · example · the refusal text · acceptance · ac-codex-unserved-no-cache

### Implementation order

1. Fixture entry and stand-in setup
2. effort straight-across tests
3. effort refusal tests
4. unserved refusal tests

### Excluded scope

- Any production code (phase-04).
- The real e2e against the operator's account (phase-09).

### Verification

Each acceptance test runs and is red on its assertion against today's adapter, so its `.fails` marker keeps `pnpm test` green. The acceptance provider's `authored` verdict accepts the file.

### Expected handoff content

The test names and what each asserts; the exact refusal substrings frozen (so phase-04 matches them); the model-cache fixture shape assumed; confirmation that every test fails on its assertion today.

### Commit subject

`test(codex): add acceptance tests for routed efforts and clear refusals`

### Commit body

Frozen acceptance tests, marked expected-failure, for the Codex adapter. Codex must be started at exactly the routed effort (xhigh, max, ultra), and an effort the entry does not list or codex has no counterpart for must be refused before codex starts. Codex's refusal of a model the account does not serve must become a phax refusal naming the served models read from the model cache, or saying they could not be read. They drive runCodexAgent with the stand-in codex.

---

## phase-04 — Codex efforts straight across and clear refusals {#phase-04-codex-efforts-and-refusals}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief makes claude-opus-5-5 the default for this plan's code phases; medium effort because the shape is fixed by the acceptance tests and the adapter already has the stand-in pattern.

Codex runs at exactly the effort routing chose, or phax refuses before starting it, and when Codex refuses a model the account does not serve, the phase or job fails with phax's refusal naming the served models (or saying they could not be read), never reading a credential.

### Detailed instructions

- Remove the `.fails` markers from tests/unit/providers/codexRoutedEffort.test.ts. That is the only change allowed to that file.
- src/domain/session/codexFlags.ts: replace `mapReasoningEffort` with a pure mapping that passes low, medium, high, xhigh, max and ultra unchanged and has no counterpart for none, off and ultracode. Add a pure check: given the model, the effort and the efforts the routed entry lists, it answers the level, or a refusal message naming the model, the effort and the listed efforts (spec wording: `codex refused: gpt-6-luna has no effort "off" (it takes low, medium, high, xhigh, max)`). An effort the entry lists that has no counterpart is refused too, and so is a model the entry does not list.
- src/infra/providers/codexCli.ts: before every spawn (exec, exec resume, completion), look the model up in the provider entry's families and apply the check. On a refusal, fail with the adapter's existing invocation error carrying the message, and start no process. `buildCodexArgs` and `buildCodexCompletionArgs` emit the level unchanged.
- src/domain/session/codex.ts (stop commands): pass the effort straight across, and return `{ unsupported: <message> }` for an effort with no counterpart.
- Create src/domain/session/codexUnserved.ts (pure). It recognises Codex's text `The '<model>' model is not supported when using Codex with a ChatGPT account.` in a failure message and extracts the model. It renders the refusal: `codex refused <model>: your Codex account does not serve it`, then either `served: <slugs, cache order> (<cache path>)` or `the served models could not be read from <cache path>`.
- Create src/schemas/codexModelsCache.ts: a schema for `{ models: [{ slug, visibility }] }` that ignores unknown keys. Served slugs are those whose visibility is not `hide`.
- Create src/infra/providers/codexModelsCache.ts. It reads `join(os.homedir(), ".codex", "models_cache.json")` and nothing else, decodes it, and answers the served slugs, or 'unreadable' for an absent, unreadable or undecodable file. It never throws.
- In codexCli.ts, when a session's or completion's failure message is recognised as an unserved refusal, read the cache and replace the failure's message with the rendered refusal. The kind stays `provider-error` (see the Technical arbitrations), and every other failure is unchanged.
- Update tests/unit/providers/codexCli.test.ts and tests/unit/sessionAdapters.test.ts where they assert the old clamp. Add tests/unit/session/codexUnserved.test.ts for the pure parts, including a fuzz of the cache decode on a fixed seed, and a small check that no module under src/ names `auth.json`.

### Planned files to create

- `src/domain/session/codexUnserved.ts`
- `src/schemas/codexModelsCache.ts`
- `src/infra/providers/codexModelsCache.ts`
- `tests/unit/session/codexUnserved.test.ts`

### Planned files to edit

- `src/domain/session/codexFlags.ts`
- `src/domain/session/codex.ts`
- `src/infra/providers/codexCli.ts`
- `tests/unit/providers/codexRoutedEffort.test.ts`
- `tests/unit/providers/codexCli.test.ts`
- `tests/unit/sessionAdapters.test.ts`

### Optional files that may be edited

- `src/domain/session/codexOutcome.ts`
- `src/domain/session/failureError.ts`
- `src/infra/providers/agentErrorLog.ts`
- `tests/unit/codexReadOnlyArgs.test.ts`
- `tests/integration/declaredStopProviderArgv.test.ts`
- `tests/integration/providerSessionFailures.test.ts`
- `tests/helpers/fakeProviderCli.ts`

### Boundary contracts

Consumer: the phase, fix-loop, handoff and job runners. They need a Codex session at the routed level or a refusal before any process. Producer: the codex adapter, through the Backend port, unchanged in shape. Consumer: the operator reading a failed phase. They need the refused model and the served set. Producer: the adapter, from ~/.codex/models_cache.json decoded through src/schemas/codexModelsCache.ts, Codex's own file, read-only.

### Test strategy

- the effort mapping passes every Codex level unchanged and has no counterpart for none, off and ultracode — small · table · every ThinkingLevel against the expected level or refusal · in-phase · ac-codex-effort-across
- stop commands carry the routed effort and report unsupported for an effort with no counterpart — small · table · built argv or the unsupported message · in-phase · ac-codex-effort-refuse
- the unserved-refusal recogniser extracts the model from Codex's wording and ignores other failures — small · example · extracted model id or null · in-phase · ac-codex-unserved
- the model-cache decode never throws on arbitrary JSON or bytes and answers served slugs or unreadable — small · fuzz · a verdict on every input, fixed seed · in-phase · ac-codex-unserved-no-cache
- no module under src/ names auth.json, so phax reads no Codex credential — small · example · a scan of src/ finding no match · in-phase · ac-codex-unserved

### Implementation order

1. codexFlags.ts mapping and check
2. codexUnserved.ts and codexModelsCache schema
3. infra cache reader
4. codexCli.ts wiring (pre-spawn check, refusal rewrite)
5. codex.ts stop commands
6. tests, then remove the acceptance markers

### Excluded scope

- Routing by what the account serves, and declaring served models through setup (spec non-goals).
- Comparing the installed codex version with minimal_client_version.
- Real Codex calls (phase-09).

### Verification

The acceptance tests in codexRoutedEffort.test.ts pass with their markers removed, and the acceptance provider's `passed` verdict finds no other change to that file. codexCli.test.ts shows completions and resumes carry the routed level too.

### Expected handoff content

The exported functions and their module paths (the effort check in src/domain/session/codexFlags.ts, the recogniser and renderer in src/domain/session/codexUnserved.ts, the cache reader in src/infra/providers/codexModelsCache.ts); the error type a refused effort raises; the exact refusal wording; the cache shape assumed; any lowered baseline entry; any deviation from the planned files.

### Commit subject

`feat(codex): run codex at the routed effort and refuse clearly`

### Commit body

Codex is started at exactly the effort routing chose (xhigh, max and ultra are no longer clamped). An effort the routed entry does not list, or codex has no counterpart for, is refused before codex starts, naming the model, the effort and the listed efforts. When Codex refuses a model the account does not serve, the failure becomes phax's refusal naming the served models read from ~/.codex/models_cache.json, or saying they could not be read. No credential is read.

---

## phase-05 — Setup brings catalog additions into an existing providers.json {#phase-05-setup-adds-catalog}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief makes claude-opus-5-5 the default for this plan's code phases; medium effort for a contained merge in one domain function.

`phax agent setup providers --write` on an existing providers.json writes every built-in catalog entry with its built-in efforts and status, keeps each provider's enabled flag as the file had it, and reports the ids it added, so the refresh reaches an operator who already has the file.

### Detailed instructions

- src/domain/routing/providerSetup.ts `planProviderConfig`: after the retired-id handling, merge the built-in catalog into each provider. For a provider the built-in catalog defines, write its built-in families in built-in order, each with its built-in entries (id, efforts, status) in built-in order, then the file's own entries of that family that the built-in catalog lacks, in file order. Then the file's families the built-in catalog lacks. A built-in provider absent from the file is added with its built-in entry. A provider only the file has is kept as it is. Enabled flags follow today's rules: only a built-in source turns installed providers on, and prune turns unavailable ones off.
- `ProviderConfigPlan` gains a required `catalogAdded: readonly string[]`: every id the written config lists that the file did not, in config order. It is empty when the source is the built-in catalog.
- src/app/providerSetup.ts: pass the field through to the command's answer.
- src/cli/definitions/agent.ts `AgentSetupProvidersOutput`: add `catalogAdded` (array of strings). The text render prints `  added from phax's catalog: <ids, comma-separated>` when it is non-empty.
- Tests: extend tests/unit/routing/providerSetup.test.ts and tests/integration/agentSetupProviders.test.ts with a pre-refresh providers.json (no claude-fable-5-2, no mistral-large family, mistral-medium-3.5 active, the old Codex list, mistral-vibe enabled, claude-code disabled), and update tests/unit/cli/agent.test.ts for the new key and line.

### Planned files to create

- (none)

### Planned files to edit

- `src/domain/routing/providerSetup.ts`
- `src/app/providerSetup.ts`
- `src/cli/definitions/agent.ts`
- `tests/unit/routing/providerSetup.test.ts`
- `tests/integration/agentSetupProviders.test.ts`
- `tests/unit/cli/agent.test.ts`

### Optional files that may be edited

- `docs/json-output.md`
- `tests/integration/agentGroupJson.test.ts`

### Boundary contracts

`phax agent setup providers --json` (producer) gives scripts (consumers) a new required key, `catalogAdded`. The written providers.json stays decodable by the strict loader, and phax.json and model-routing.json are untouched.

### Test strategy

- setup on a pre-refresh file lists claude-fable-5-2 first in claude-fable, mistral-large-4-0 in mistral-large, every built-in Codex entry and mistral-medium-3.5 deprecated, keeps both enabled flags, and names every added id in catalogAdded — medium · example · the written file and the command's JSON · in-phase · ac-setup-adds-entries
- setup is idempotent: a second write changes nothing and adds no id — small · metamorphic · plan(plan(file)) equals plan(file) with catalogAdded empty · in-phase · ac-setup-adds-entries
- the file's own entries, families and providers outside the built-in catalog are kept — small · example · expected merged config · in-phase

### Implementation order

1. planProviderConfig merge and catalogAdded
2. app pass-through
3. agent.ts output and render
4. tests

### Excluded scope

- Declaring the served Codex models through setup (a later step, recorded in NEXT_STEPS by phase-10).
- Any new field in providers.json.

### Verification

The integration test writes a pre-refresh providers.json into a test home, runs setup with --write, and reads back the file and the JSON answer: the new entries are present, enabled flags are unchanged and catalogAdded lists exactly the added ids.

### Expected handoff content

The merge order rule as implemented; the `catalogAdded` field's place in ProviderConfigPlan and the JSON output; the text line; any deviation from the planned files.

### Commit subject

`feat(setup): bring catalog additions into an existing providers.json`

### Commit body

`phax agent setup providers --write` now writes every built-in catalog entry with its built-in efforts and status into an existing providers.json. It keeps each provider's enabled flag and the file's own extra entries. It reports the ids it added as `catalogAdded` and on an 'added from phax's catalog' line.

---

## phase-06 — Acceptance tests: anchor path, refusals and the named route {#phase-06-routing-acceptance}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief makes claude-opus-5-5 the default for this plan's code phases; high effort because these tests freeze the route shape and refusal wording the whole routing change must meet.
**Acceptance phase:** passed by phase-07
**Acceptance test files:** `tests/unit/cli/agentResolveRoute.test.ts`

Frozen acceptance tests state, through `phax agent resolve`, the routing the spec shows. A disabled spoke goes along its Claude anchor to the first enabled provider in providerPriority order. A disabled provider never serves. A request that nothing enabled serves is refused naming the disabled providers and the setting. Every resolution names its route.

### Detailed instructions

- Create tests/unit/cli/agentResolveRoute.test.ts. Every test is marked `it.fails`.
- Drive `phaxCall(["agent", "resolve", "--model", m, "--effort", e, "--json"])` (and without --json for one text check) from tests/helpers/runnerCall.ts. Mock src/app/loadRouting.js as tests/unit/cli/agent.test.ts does, returning DEFAULT_MODEL_ROUTING and DEFAULT_PROVIDER_CONFIG with `enabled` flags and `providerPriority` set per test. The default priority is mistral-vibe, codex-cli, claude-code.
- The route shape frozen here, from the Technical arbitrations: `route` is `{ kind: "direct" }` or `{ kind: "anchor", anchor: { model, effort }, toAnchor, fromAnchor }`. Top-level `relationship` is the composition.
- ac-ml4-fallback-haiku and ac-claude-terminal: mistral-vibe and codex-cli disabled, claude-code enabled. mistral-large-4-0 at low, medium and high each select claude-code, claude-haiku-5-5 at the same effort, relationship `upgrade`, route anchor claude-haiku-5-5 at that effort with toAnchor `upgrade` and fromAnchor `exact`.
- ac-mistral-via-anchor-to-codex: mistral-vibe disabled, codex-cli enabled, default priority, claude-code enabled and, in a second case, disabled. mistral-large-4-0 at high selects codex-cli with the Codex model DEFAULT_MODEL_ROUTING links from claude-haiku-5-5 at high, found by scanning the table for the active openai-gpt edge on that anchor (gpt-6-luna today). Route anchor claude-haiku-5-5 at high, toAnchor `upgrade`, fromAnchor equal to that edge's relation. The text output has a line containing `Through anchor:` and `claude-haiku-5-5 @ high`.
- ac-disabled-spoke-priority: mistral-vibe disabled, codex-cli and claude-code enabled, priority claude-code before codex-cli. mistral-large-4-0 at high selects claude-code as claude-haiku-5-5 at high.
- ac-ml4-stays-by-name: codex-cli and claude-code disabled, mistral-vibe enabled. A request for the Codex model anchored on claude-haiku-5-5 at high exits 1, its stderr names codex-cli and claude-code as disabled, and no output names mistral-large-4-0 as selected.
- ac-disabled-refused: mistral-vibe, claude-code and codex-cli disabled. mistral-large-4-0 at high exits 1. Stderr contains `mistral-large-4-0 @ high cannot run: no enabled provider serves it`, names mistral-vibe, claude-code (with claude-haiku-5-5 @ high) and codex-cli, and contains `"enabled": true` and `providers.json`. A second case: codex-cli enabled, with a routing fixture that drops every edge anchored on claude-haiku-5-5 at high, gives the same refusal.
- ac-disabled-claude-never: claude-code disabled, codex-cli enabled, and a routing fixture with no edge anchored on claude-opus-5-5. claude-opus-5-5 at high exits 1 naming claude-code as disabled.
- A direct case (no criterion): mistral-vibe enabled and first, claude-sonnet-5-5 at low selects claude-code, exact, with route `{ kind: "direct" }`.
- Each test must fail today on its assertion: today there is no `route` key, and the terminal fallback answers instead of refusing.

### Planned files to create

- `tests/unit/cli/agentResolveRoute.test.ts`

### Planned files to edit

- (none)

### Optional files that may be edited

- `tests/helpers/runnerCall.ts`

### Boundary contracts

`phax agent resolve` (producer) answers operators and scripts (consumers) with the resolution plus a required `route`, explicit per variant, or a refusal on stderr with exit 1 that names the request, each disabled provider on its path with its role, and the providers.json `enabled` setting.

### Test strategy

- with Vibe and Codex disabled, Large 4 at low, medium and high runs on claude-haiku-5-5 at the same effort through its anchor, upgrade from the spoke's side — small · table · expected JSON resolution and route per effort · acceptance · ac-ml4-fallback-haiku
- while claude-code is enabled it serves a disabled spoke on the anchor and the resolution names the substitution — small · example · expected route anchor and relationship · acceptance · ac-claude-terminal
- with Vibe disabled and Codex first, Large 4 at high runs on the Codex model linked from Haiku 5.5 at high, whether claude-code is enabled or not, naming the anchor and each step — small · example · the linked edge read from DEFAULT_MODEL_ROUTING and the expected route · acceptance · ac-mistral-via-anchor-to-codex
- with claude-code before codex-cli, the disabled spoke runs on claude-code at its anchor — small · example · expected selected provider and model · acceptance · ac-disabled-spoke-priority
- a Codex request with Codex and Claude disabled is refused and never lands on Large 4 — small · example · exit 1 and the refusal naming the disabled providers · acceptance · ac-ml4-stays-by-name
- Large 4 at high with nothing enabled on its path is refused naming each disabled provider and the enabled setting — small · example · exit 1 and the refusal lines · acceptance · ac-disabled-refused
- a Claude request with claude-code disabled and no spoke route is refused, never run on Claude — small · example · exit 1 naming claude-code disabled · acceptance · ac-disabled-claude-never

### Implementation order

1. Mock and config helpers inside the test file
2. resolved-route tests
3. refusal tests
4. text output check

### Excluded scope

- Any production code (phase-07).
- Job-level refusals (review, authoring, phases) and the records (phases 07 and 08).

### Verification

Each acceptance test runs and is red on its assertion against today's resolver, so `pnpm test` stays green with the `.fails` markers. The acceptance provider's `authored` verdict accepts the file.

### Expected handoff content

The test names with their criterion; the route shape and refusal substrings frozen (so phase-07 matches them); the config variations used; confirmation that each test fails on its assertion today.

### Commit subject

`test(routing): add acceptance tests for the anchor path and refusals`

### Commit body

Frozen acceptance tests, marked expected-failure, drive `phax agent resolve`. A disabled spoke goes through its Claude anchor to the first enabled provider in providerPriority order. A disabled provider never serves. A request nothing enabled serves is refused, naming the disabled providers and the enabled setting. Every resolution names its route, direct or through an anchor.

---

## phase-07 — Routing: anchor path in priority order, refusals, named route {#phase-07-routing-anchor-path}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief makes claude-opus-5-5 the default for this plan's code phases; high effort because it redesigns the resolution algorithm and changes its contract across every caller in app and cli.

A provider the operator disabled never runs anything. A request whose provider is disabled goes along its anchor path to the first enabled provider in providerPriority order, never to a by-name entry. A request is refused before any agent starts when nothing enabled serves it. Every resolution, in `phax agent resolve` and in the phase's model-resolution.json, names its route.

### Detailed instructions

- Remove the `.fails` markers from tests/unit/cli/agentResolveRoute.test.ts. That is the only change allowed to that file.
- src/domain/routing/types.ts: add `RoutingRoute` (direct | anchor with `anchor: { model, effort }`, `toAnchor`, `fromAnchor`) and make `route` a required field of `RoutingResolution`. Add `RoutingRefusal`: the requested model, family and effort, plus `blocked`, the disabled providers the path met, each with its role (`own`: it serves the request; `fallback`: claude-code on the anchor, with the anchor model and effort; `linked`: a spoke provider linked from the anchor) and what it would have run. Add `RoutingOutcome = { kind: "resolved"; resolution } | { kind: "refused"; refusal }`.
- src/domain/routing/resolve.ts: `resolveModel` returns RoutingOutcome. (1) A Claude-family request walks providerPriority, skipping disabled and security-filtered providers. claude-code serves it natively and a spoke provider through hub → spoke (by-name and deprecated skipped), both with route direct. Then claude-code is the terminal only while enabled, else the request is refused, blocked naming claude-code (own) and each disabled spoke provider with an edge for the request (linked). (2) A spoke request whose own provider is enabled runs there natively, route direct (see the Technical arbitrations). (3) A spoke request whose own provider is disabled takes its anchor from the spoke's edge at that effort, then walks providerPriority. claude-code serves the anchor itself (fromAnchor `exact`); another spoke provider serves through hub → spoke from the anchor, never a by-name or deprecated entry, with allowDowngrade applied to the composed relation as today. claude-code is the terminal while enabled, else the request is refused, blocked naming the own provider, claude-code (fallback) and every disabled spoke provider linked from the anchor. (4) An unknown or heuristic family keeps today's claude-sonnet default only while claude-code is enabled. Keep `skippedForSecurity` and the reason sentences, adding the anchor (`went through its Claude anchor <id>/<effort> (<relation>)`).
- Create src/domain/routing/refusal.ts: a pure renderer from a RoutingRefusal and the providers.json path to the lines of spec §6 (`✗ <model> @ <effort> cannot run: no enabled provider serves it`, one line per blocked provider, `Enable one with "enabled": true under "providers" in <path>`).
- src/domain/errors.ts: a tagged `RoutingRefusedError` carrying the refusal and the rendered message.
- src/domain/routing/preflight.ts: replace the disabled-provider-without-route rule with the outcome of resolveModel. A refused phase fails preflight with the refusal's lines as reasons. The catalog, effort, deprecated and by-name rules are unchanged.
- Every caller handles a refusal before starting any agent, failing with RoutingRefusedError: src/app/executePlan.ts (phase resolution, which the fix loop and handoff reuse, and both run reviews), src/app/estimatePlan.ts (a refused phase is reported as one it cannot price, never a crash), src/app/reviseArtifact.ts, src/cli/definitions/artifactNew.ts, src/cli/definitions/review.ts (both sites) and src/domain/decide/model.ts. Each command maps RoutingRefusedError to a non-zero exit. Record the codes in the handoff.
- src/cli/definitions/agent.ts resolve: the output schema gains `route`. The text render adds `Through anchor:   <model> @ <effort> (<toAnchor>)` after `Requested:` for an anchor route. A refusal exits 1 with the rendered lines, naming the providers.json path of the phax home in use.
- model-resolution.json in the phase folder is `JSON.stringify(resolution)`, so it carries `route` with no further change. Check that src/app/interactiveFiles.ts's partial read still decodes it.
- Tests: update tests/unit/routing/resolve.test.ts, securityFallback.test.ts, preflight.test.ts and sameFamilyPreservation.test.ts to the outcome shape. Add tests/unit/routing/anchorPath.test.ts (see the Test strategy) and tests/integration/disabledProviderJobs.test.ts, where every routed job refuses with the fake backend recording no session. Extend tests/integration/routing.test.ts with the one-phase run on mistral-large-4-0 at high.

### Planned files to create

- `src/domain/routing/refusal.ts`
- `tests/unit/routing/anchorPath.test.ts`
- `tests/integration/disabledProviderJobs.test.ts`

### Planned files to edit

- `src/domain/routing/types.ts`
- `src/domain/routing/resolve.ts`
- `src/domain/routing/catalog.ts`
- `src/domain/routing/preflight.ts`
- `src/domain/errors.ts`
- `src/domain/decide/model.ts`
- `src/app/executePlan.ts`
- `src/app/estimatePlan.ts`
- `src/app/reviseArtifact.ts`
- `src/cli/definitions/agent.ts`
- `src/cli/definitions/artifactNew.ts`
- `src/cli/definitions/review.ts`
- `tests/unit/cli/agentResolveRoute.test.ts`
- `tests/unit/routing/resolve.test.ts`
- `tests/unit/routing/securityFallback.test.ts`
- `tests/unit/routing/preflight.test.ts`
- `tests/unit/routing/sameFamilyPreservation.test.ts`
- `tests/integration/routing.test.ts`

### Optional files that may be edited

- `src/app/decideVerdicts.ts`
- `src/app/authorArtifact.ts`
- `src/app/reviewCode.ts`
- `src/app/reviewCompliance.ts`
- `src/app/interactiveFiles.ts`
- `src/cli/definitions/sessionInfo.ts`
- `src/cli/definitions/run.ts`
- `src/cli/definitions/decide.ts`
- `src/schemas/telemetryEvents.ts`
- `tests/unit/cli/agent.test.ts`
- `tests/unit/routing/e2eFixtureRouting.test.ts`
- `tests/unit/routing/catalogRefresh.test.ts`
- `tests/unit/telemetry/modelResolved.test.ts`
- `tests/unit/runPreflight.test.ts`
- `tests/unit/freshRunPreflight.test.ts`
- `tests/unit/resumePreflight.test.ts`
- `tests/integration/resumeRoutingRefusal.test.ts`
- `tests/integration/agentGroupJson.test.ts`

### Boundary contracts

Consumers: the run, every routed job and the CLI. They need either a resolution with its route or a refusal they can show, before any agent starts. Producer: the routing domain's `resolveModel` (src/domain/routing/resolve.ts), pure, with RoutingOutcome as the stable shape and src/domain/routing/refusal.ts as the one renderer. Consumer: the run preflight (src/domain/routing/preflight.ts). It needs the same refusal as its failure reasons, so `phax run` and `phax plans lint` agree with execution.

### Test strategy

- for any enabled flags and priority order, a resolution never selects a disabled provider nor a by-name entry the request did not name, and is refused only when no enabled provider is reachable on the path — small · property · a reference walk over the anchor path, fixed seed · in-phase · ac-disabled-claude-never
- every (requested provider state, claude-code state, linked spoke state, priority order) combination resolves or refuses as the anchor-path table says — small · table · hand-written anchor-path decision table · in-phase · ac-disabled-refused
- phase, fix loop, handoff, code review, compliance review, headless authoring and revise, decide verdicts and decide refuse before any session when claude-code is disabled and the request has no spoke route — medium · table · RoutingRefusedError and the fake backend's empty session log · in-phase · ac-disabled-claude-never
- a code review configured on Large 4 with Vibe disabled and Codex first runs on the linked Codex model and starts no vibe or claude session — medium · example · the fake backend's recorded provider and model · in-phase · ac-mistral-via-anchor-to-codex
- a code review configured on Large 4 with Vibe, Claude and Codex disabled refuses before any session — medium · example · RoutingRefusedError message and empty session log · in-phase · ac-disabled-refused
- a code review configured on Large 4 with only Claude enabled runs on claude-haiku-5-5 at high — medium · example · the fake backend's recorded provider and model · in-phase · ac-claude-terminal
- a one-phase run on mistral-large-4-0 at high with Vibe enabled records provider mistral-vibe, model mistral-large-4-0, effort high, relationship exact, route direct and the cost Vibe reported — medium · example · model-resolution.json and the phase record · in-phase · ac-ml4-run
- run-start preflight fails a refused phase with the refusal's lines — small · example · preflight failure reasons · in-phase · ac-disabled-refused

### Implementation order

1. types.ts outcome, route and refusal
2. resolve.ts walk
3. refusal.ts renderer and RoutingRefusedError
4. preflight.ts
5. agent.ts resolve
6. the app and CLI callers
7. tests, then remove the acceptance markers

### Excluded scope

- The route in the authoring, revision and review records (phase-08).
- Docs (phase-11).
- Any change to allowDowngrade's meaning or to Codex hub → spoke routing on downgrade edges.

### Verification

The acceptance tests in agentResolveRoute.test.ts pass with their markers removed, and the acceptance provider finds no other change to that file. disabledProviderJobs.test.ts shows no routed job starts a session on a disabled provider.

### Expected handoff content

The RoutingOutcome, RoutingRoute and RoutingRefusal types (src/domain/routing/types.ts) and the renderer's signature (src/domain/routing/refusal.ts), which phase-08 records; the exit code each command maps RoutingRefusedError to; how estimate reports a refused phase; the decision table used; any lowered baseline entry; any deviation from the planned files.

### Commit subject

`feat(routing): never run a disabled provider; follow the anchor path`

### Commit body

resolveModel now resolves or refuses. A request whose provider is disabled goes through its Claude anchor to the first enabled provider in providerPriority order (Claude on the anchor, or a spoke linked from it), never to a by-name entry. claude-code is the terminal fallback only while enabled. A request nothing enabled serves is refused before any agent starts, naming each disabled provider on its path and the providers.json setting. Every resolution carries its route (direct, or through an anchor with each step's relationship) in `phax agent resolve` and in the phase's model-resolution.json.

---

## phase-08 — The route in authoring, revision and review records {#phase-08-route-in-records}

**Recommended model:** claude-opus-5-5
**Recommended effort:** high
**Assignment reason:** The operator's brief makes claude-opus-5-5 the default for this plan's code phases; high effort because three persisted formats change shape at once through the frozen-shape machinery, where a mistake breaks old records.

The authoring, revision and review records name, for the resolution their session ran on, the requested model and effort, the route (direct, or the Claude anchor with each step's relationship) and the selected model, as a required field explicit per variant. Records written before this phase stay readable through their frozen shapes.

### Detailed instructions

- This phase implements q-route-in-records = manifest-field. If the operator chose otherwise, the plan was revised before approval.
- Create src/schemas/routeRecord.ts, self-contained (it imports only effect, since src/schemas/modelRouting.ts is outside the schemas package closure). It holds a `RoutingRecordSchema`: `requested { model, effort }`, `route` (a union of `{ kind: "direct" }` and `{ kind: "anchor", anchor { model, effort }, toAnchor, fromAnchor }`), `relationship`, with the relationship literals inline and the efforts as NonEmptyString like the manifests' `effort`.
- Freeze the current shapes before changing them, following how earlier shape changes were done (read src/schemas/history/authoring-record-manifest/0.23.0.ts, packages/schemas/src/formats/recordManifests.ts and src/schemas/persisted.ts). Create src/schemas/history/authoring-record-manifest/0.30.0.ts, src/schemas/history/review-record-manifest/0.29.0.ts and src/schemas/history/revision-record-manifest/0.38.0.ts as verbatim, self-contained copies of today's shapes, each with the header comment convention.
- Add a required `routing: RoutingRecordSchema` field to src/schemas/authoringRecord.ts, src/schemas/revisionRecord.ts and src/schemas/reviewRecord.ts. Register the frozen shapes in packages/schemas/src/formats/recordManifests.ts with an upgrade that cannot invent a route, and in src/schemas/persisted.ts. Then run `pnpm exec tsx scripts/schemas-check.ts --write` to refresh src/schemas/release.ts, packages/schemas/history.lock.json and the snapshots. Add each frozen shape's generator to tests/helpers/property/formatRegistry.ts.
- An upgraded older manifest has no recorded route. Do not guess one. If the in-memory type needs a value, choose an explicit variant such as `routing: null`, documented as 'not recorded', mirroring `gateProfile: null` in src/schemas/runRecord.ts, and state the choice in the handoff.
- Writers: src/app/authorArtifact.ts and src/app/reviseArtifact.ts record the routing from the RoutingResolution they ran on. The code review and compliance review entries (src/app/reviewCode.ts, src/app/reviewCompliance.ts, and wherever the review record manifest is encoded) record the routing of the review's resolution.
- The guard allowlist entries for routeRecord.ts and the three history modules are the operator's lift before the run (see the Technical arbitrations). If the guard still fails on them, do not edit it: report it in the handoff.

### Planned files to create

- `src/schemas/routeRecord.ts`
- `src/schemas/history/authoring-record-manifest/0.30.0.ts`
- `src/schemas/history/review-record-manifest/0.29.0.ts`
- `src/schemas/history/revision-record-manifest/0.38.0.ts`
- `tests/unit/routeRecord.test.ts`

### Planned files to edit

- `src/schemas/authoringRecord.ts`
- `src/schemas/revisionRecord.ts`
- `src/schemas/reviewRecord.ts`
- `src/schemas/persisted.ts`
- `src/schemas/release.ts`
- `packages/schemas/src/formats/recordManifests.ts`
- `packages/schemas/history.lock.json`
- `src/app/authorArtifact.ts`
- `src/app/reviseArtifact.ts`
- `src/app/reviewCode.ts`
- `src/app/reviewCompliance.ts`
- `tests/helpers/property/formatRegistry.ts`

### Optional files that may be edited

- `packages/schemas/src/index.ts`
- `tests/type/schemasPackage.ts`
- `tests/behaviourCorpus/subjects.ts`
- `tests/behaviourCorpus/cases/formats/authoring-record-manifest.json`
- `tests/behaviourCorpus/baseline/snapshot-digests.json`
- `src/app/runReviews.ts`
- `src/app/recordsExplain.ts`
- `src/cli/definitions/records.ts`
- `tests/integration/disabledProviderJobs.test.ts`
- `tests/integration/routing.test.ts`

### Boundary contracts

Persisted formats authoring-record-manifest, revision-record-manifest and review-record-manifest (producers: the authoring, revise and review use cases; consumers: phax's records readers and the published @lbdremy/phax-schemas package). Each gains a required `routing` field. The package reads every older shape through its frozen module, and a newer stamp is refused as today.

### Test strategy

- each changed manifest reads its written encoding back, never throws on any JSON, and still reads every frozen shape — small · property · the persisted-format property suite with the new frozen generators, fixed seed · in-phase
- a code review that went through Large 4's anchor to Codex writes a review record naming mistral-large-4-0, the anchor claude-haiku-5-5 at that effort, the selected Codex model and each step's relationship — medium · example · the decoded review record manifest · in-phase · ac-mistral-via-anchor-to-codex
- a code review on Large 4 with only Claude enabled records the substitution through the edge whose relation is downgrade (upgrade from the spoke's side) — medium · example · the decoded review record manifest · in-phase · ac-claude-terminal
- an authoring and a revise session record the routing they ran on — medium · example · the decoded authoring and revision manifests · in-phase

### Implementation order

1. routeRecord.ts
2. freeze the three current shapes
3. add the field and register the frozen shapes
4. schemas-check --write
5. writers
6. property generators and tests

### Excluded scope

- The phase record manifest: the phase record already carries model-resolution.json with `route`.
- Decision records (decide verdicts): the spec names run, review and authoring records only.
- Docs (phase-11).

### Verification

The persisted-format property suite passes for the three formats, including the new frozen shapes. A review run through the anchor writes a record whose `routing` names each step. `pnpm audit:architecture` passes once the operator's allowlist lift is in place.

### Expected handoff content

The RoutingRecordSchema module path and shape; the frozen modules and the release stamps the formats now carry; how an upgraded older manifest represents 'not recorded'; the writers changed; whether the guard needed entries beyond the lifted ones; any deviation from the planned files.

### Commit subject

`feat(records): name the routing route in authoring, revision and review records`

### Commit body

Authoring, revision and review record manifests gain a required `routing` field: the requested model and effort, the route (direct, or through a Claude anchor with each step's relationship) and the overall relationship. The previous shapes are frozen under src/schemas/history/ and still read. The phase record already names the route through model-resolution.json.

---

## phase-09 — Real e2e: Mistral Large 4 levels and served Codex efforts {#phase-09-real-eendtoend}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief makes claude-opus-5-5 the default for this plan's code phases; medium effort because both suites follow existing e2e patterns.

The real e2e, run deliberately by the operator, checks Mistral Large 4 at each catalogued level through Vibe and each catalogued effort of each Codex model the signed-in account serves, so the decision record's real-call claims can be re-confirmed on any machine.

### Detailed instructions

- tests/e2e/vibeSecure.test.ts: the 'model and level' direct-session test moves from mistral-medium-3.5 at off and high to mistral-large-4-0 at low, medium and high. For each level the export's `config.active_model` is mistral-large-4-0 and its `thinking` is the level asked for. Rename the test and its comment, and keep the config.toml byte-identity check. Every other test in the file that names mistral-medium-3.5 moves to mistral-large-4-0 at a catalogued level.
- Create tests/e2e/codexServedEfforts.test.ts. It is skipped unless `codex` answers `--version` (tests/e2e/helpers/providers.ts `probeProvider`) and ~/.codex/models_cache.json exists. For each served slug the built-in catalog lists, and for each effort its entry lists, it runs one session through `runCodexAgent` with the routed effort, a read-only temporary working directory and the prompt `Reply with the single word OK.`, and expects the session to succeed with an answer that is `OK` after trimming. It reads the cache through src/infra/providers/codexModelsCache.ts (phase-04), never auth.json.
- Follow the existing e2e patterns for timeouts, temporary repositories and HOME (keep the real HOME so sign-in works, as vibeSecure.test.ts does).
- These suites are not in the gate: `pnpm test:type` typechecks them, and the operator runs `pnpm test:e2e:real`.

### Planned files to create

- `tests/e2e/codexServedEfforts.test.ts`

### Planned files to edit

- `tests/e2e/vibeSecure.test.ts`

### Optional files that may be edited

- `tests/e2e/helpers/providers.ts`
- `docs/e2e-testing.md`

### Test strategy

- a real Vibe session on mistral-large-4-0 at low, medium and high exits 0 and its export records the level asked for — large · smoke · Vibe's export config.models.mistral-large-4-0.thinking · in-phase · ac-ml4-real-sessions
- every catalogued effort of every Codex model the signed-in account serves answers OK — large · smoke · session success and the answer text OK · in-phase · ac-codex-real-efforts

### Implementation order

1. vibeSecure.test.ts levels
2. codexServedEfforts.test.ts

### Excluded scope

- Running the real e2e: the operator runs it after the run.
- Any production code.

### Verification

`pnpm test:type` typechecks both suites. A read of the new Codex suite shows it skips cleanly without codex or without the model cache, and reads no file under ~/.codex other than models_cache.json.

### Expected handoff content

The test names; the skip conditions; the exact command the operator runs (`pnpm test:e2e:real` with any filter) and what each suite proves; any deviation from the planned files.

### Commit subject

`test(e2e): cover Mistral Large 4 levels and served Codex efforts`

### Commit body

The real Vibe suite runs Mistral Large 4 at low, medium and high and checks that each export records the level phax set, replacing the deprecated mistral-medium-3.5 off/high pair. A new real Codex suite runs every catalogued effort of each model the signed-in account serves and expects OK. Both run only under `pnpm test:e2e:real`.

---

## phase-10 — Built-in defaults re-checked on cost and the refresh log {#phase-10-defaults-on-cost}

**Recommended model:** claude-opus-5-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief makes claude-opus-5-5 the default for this plan; medium effort because re-applying the cost rule is a judgment per job on figures already gathered, not mechanical table work.

The decision record's cost basis and every built-in default rest on the 2026-12-01 reading. Each job row names the pick, the previous value and the justification on that read, each built-in default in code equals its row's pick, and one refresh-log row names the reading date.

### Detailed instructions

- docs/model-catalog.md §4: rebuild the cost table from the reading. Per-token prices come from §2.4 (Anthropic) and §3.5 (GPT-6.2). The Intelligence Index column is v5.0.2 per effort, read 2026-12-01. Coding Agent Index v2.1 and FrontierCode-AA 2.0 rows go where the reading has them. Drop every older-scale figure from the active rows.
- Re-apply the rule (the cheapest entry that does the job at least as well as the current default, judged on per-token price, then tokens generated, then the index) to every built-in default: code review (DEFAULT_CODE_REVIEW_MODEL), compliance review (DEFAULT_COMPLIANCE_REVIEW_MODEL and its effort), plan adjustment (DEFAULT_MODEL in src/cli/definitions/adjustPlan.ts), decide (DEFAULT_DECIDE_MODEL), decide verdicts (DEFAULT_VERDICTS_MODEL), headless authoring (DEFAULT_AUTHORING_MODEL and effort), plan extraction (DEFAULT_EXTRACT_MODEL) and the planner's default phase assignment (PHASE_MODEL_POLICY). Each row names the pick, the effort, the previous value and a justification citing the 2026-12-01 figures. Add rows for authoring and verdicts, which §4 lacks today. Plan extraction and decide stay Claude-only, and PHASE_MODEL_POLICY names Claude models only.
- Change a constant only when its row's pick moves, and update its source comment to the 2026-12-01 read. If PHASE_MODEL_POLICY moves, run `pnpm gen:model-catalog` so the skill's policy block follows.
- §5 checklist: add the reading-document step, the by-name status, FrontierCode-AA 2.0 placement for a model the Intelligence Index misplaces on code, and that setup now brings new entries into an existing providers.json.
- §6 refresh log: one row dated 2026-12-01 (the reading date). It names the single refresh on AA v5.0.2: Codex re-read from codex 0.165.0 with GPT-6.2 added; efforts straight across and the clear refusal of unserved models; Claude Fable 5.2 (`fable` → 5.2); Mistral Large 4 (low/medium/high, anchored on Haiku 5.5 as downgrade on FrontierCode-AA 2.0, by name only); mistral-medium-3.5 and gpt-5.5 deprecated; every active anchor re-read; a disabled provider never runs, and a disabled spoke goes through its Claude anchor in priority order; defaults re-checked on cost. Where: `phax/catalog-refresh`.
- NEXT_STEPS.md: record the later step, declaring the served Codex models through `phax agent setup providers --write` with preflight naming an unlisted model. Mark the items codex-catalog-refresh, mistral-large-4 and 'Catalog refresh on AA v5.0.1' as done by this refresh, following the file's own convention.
- Create tests/unit/modelCatalogDefaults.test.ts. It parses the §4 job table, checks each row's model and effort against the constants in code, and checks that each row names 2026-12-01 and that the cost table's index column names v5.0.2.

### Planned files to create

- `tests/unit/modelCatalogDefaults.test.ts`

### Planned files to edit

- `docs/model-catalog.md`
- `NEXT_STEPS.md`

### Optional files that may be edited

- `src/schemas/phaxConfig.ts`
- `src/cli/definitions/adjustPlan.ts`
- `src/domain/routing/phaseModelPolicy.ts`
- `.claude/skills/phax-planning/SKILL.md`
- `tests/unit/routing/phaseModelPolicy.test.ts`
- `tests/unit/phaxConfigJsonSchema.test.ts`
- `tests/integration/adjustPlanCommand.test.ts`

### Test strategy

- each default job row of docs/model-catalog.md §4 names the reading date, its pick, the previous value and a justification, and each built-in default in code equals its row's pick — small · table · the §4 job table against the constants in code · in-phase · ac-defaults
- every AA figure in the §4 cost table and default justifications names Intelligence Index v5.0.2 and the 2026-12-01 reading — small · table · the §4 tables' text · in-phase · ac-one-read

### Implementation order

1. Cost table
2. Re-apply the rule row by row
3. Constants that move
4. §5 checklist and §6 log row
5. NEXT_STEPS.md
6. modelCatalogDefaults.test.ts

### Excluded scope

- Any catalog entry or anchor change (phase-02).
- docs/model-routing.md, README.md, the model-routing skill and docs/upgrading.md (phase-11).

### Verification

modelCatalogDefaults.test.ts passes: every default row matches its constant and names the reading date. `pnpm gen:model-catalog -- --check` reports no drift.

### Expected handoff content

Each job's pick, previous value and whether it moved; the constants changed with their file paths; the refresh-log row text; the NEXT_STEPS entries added or closed; any deviation from the planned files.

### Commit subject

`docs(catalog): re-check the built-in defaults on the 2026-12-01 reading`

### Commit body

The decision record's cost table and every built-in default's justification now rest on the 2026-12-01 reading (AA Intelligence Index v5.0.2, vendor prices). Each job row names its pick, the previous value and why, and the defaults in code equal the picks. The refresh checklist and log record this refresh, and NEXT_STEPS records the later step of declaring the served Codex models through setup.

---

## phase-11 — Docs: routing, providers and upgrading {#phase-11-docs}

**Recommended model:** claude-sonnet-5
**Recommended effort:** medium
**Assignment reason:** The operator's brief assigns claude-sonnet-5 to mechanical doc phases; medium effort since the behaviour is settled and the wording follows the code and tests of earlier phases.

An operator reading docs/model-routing.md, the README, the model-routing skill and docs/upgrading.md learns what the refresh changed. They read when to name Mistral Large 4 and why no Claude request reaches it, that a disabled provider never runs, how a disabled spoke follows its anchor in priority order, how each refusal reads, and which record formats changed.

### Detailed instructions

- docs/model-routing.md: the new family `mistral-large` and the `by-name` status; Large 4 reached by name only, with the spec §11 placement table (FrontierCode-AA 2.0 high 20 and medium 18 against Haiku 5.5 max 23 and Sonnet 5.5 max 39; Intelligence Index v5.0.2 26.12 against Sonnet 5.5 low 25.60; Coding Agent Index v2.1 40.59). Document the anchor path of a disabled spoke in providerPriority order with the spec's example, and that claude-code is the terminal fallback only while enabled. Show both refusals as phax prints them and the `route` field of `phax agent resolve` (direct or anchor, toAnchor, fromAnchor). Replace 'resolveModel is total'. Note that a named spoke runs on its own provider while it is enabled, and that Codex runs at the routed effort or is refused.
- README.md: the Vibe section (Mistral Large 4 by name, mistral-medium-3.5 deprecated) and the Codex section (efforts straight across, the clear refusal of a model the account does not serve, which models a free account serves).
- .claude/skills/model-routing/SKILL.md: update the worked examples to the refreshed catalog. Large 4 by name, its anchor and fallback; the anchor path to Codex; a refusal; Haiku 5.5 → gpt-6-luna; Fable 5.2 as `fable`.
- docs/upgrading.md: mistral-medium-3.5 is deprecated (a plan naming it fails preflight, so name mistral-large-4-0); `phax agent setup providers --write` now brings catalog entries into an existing providers.json and reports `catalogAdded`; Mistral Large 4 is reached by name only; a disabled claude-code is no longer used as a silent fallback; and the changed record formats: model-resolution.json and `phax agent resolve --json` gain `route`, and the authoring, revision and review record manifests gain `routing`, with older records still read. An operator with their own model-routing.json keeps their table and does not get the new edges until they merge them or delete the file.
- Write every figure exactly as docs/model-catalog.md and the reading give it. Invent no command or flag.

### Planned files to create

- (none)

### Planned files to edit

- `docs/model-routing.md`
- `README.md`
- `.claude/skills/model-routing/SKILL.md`
- `docs/upgrading.md`

### Optional files that may be edited

- `docs/json-output.md`
- `docs/agent-session-failures.md`
- `docs/e2e-testing.md`

### Test strategy

- (none)

### Implementation order

1. docs/model-routing.md
2. README.md
3. model-routing skill
4. docs/upgrading.md

### Excluded scope

- docs/model-catalog.md (phases 02 and 10).
- Any code change.

### Verification

The docs show `phax agent resolve` output, refusals and setup output exactly as the code from phases 04, 05 and 07 prints them. Check them against those phases' tests. Every figure matches docs/model-catalog.md.

### Expected handoff content

The sections changed in each file; any wording taken from the tests' frozen strings; any deviation from the planned files.

### Commit subject

`docs(routing): document by-name models, the anchor path and refusals`

### Commit body

docs/model-routing.md, the README, the model-routing skill and the upgrade notes now describe the catalog refresh. They cover Mistral Large 4 by name only, its FrontierCode-AA 2.0 placement, a disabled provider that never runs, the anchor path of a disabled spoke in priority order, both refusals, the route every resolution names, setup bringing catalog entries into an existing providers.json, and the record formats that changed.
