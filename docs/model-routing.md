# Multi-provider model routing

PHAX routes phase execution through three provider families — Claude Code, Mistral Vibe, and OpenAI Codex — using a **versioned model catalog** and a **Claude-hub equivalence table**. A concrete versioned model id and effort resolve natively when a provider serves the same family; they translate through the Claude hub when they don't.

This page explains how routing works. Why the catalog contains what it contains — where each id was read from, what the cross-provider anchors are based on, and the cost basis behind phax's built-in default models — is recorded in [`docs/model-catalog-record.md`](model-catalog-record.md); update it in the same change as any catalog edit.

## Model families

Nine families span the three providers:

| Family           | Providers                                                       |
| ---------------- | --------------------------------------------------------------- |
| `claude-haiku`   | claude-code, codex-cli (Haiku 5.5 → gpt-6-luna, downgrade)      |
| `claude-sonnet`  | claude-code, codex-cli (Sonnet 5.5 → gpt-6.1-terra)             |
| `claude-opus`    | claude-code, codex-cli (Opus 5.5 → gpt-6.2-sol, Opus 5 → gpt-6-sol) |
| `claude-fable`   | claude-code, codex-cli (Fable 5.2 → gpt-6.3-astra)              |
| `mistral-flash`  | mistral-vibe (Sonnet 5.5 → mistral-5-0-flash, `downgrade`)      |
| `mistral-nano`   | mistral-vibe (`by-name` only — see below)                       |
| `mistral-large`  | mistral-vibe (`by-name` only — see below)                       |
| `mistral-medium` | mistral-vibe                                                    |
| `openai-gpt`     | codex-cli                                                       |

`claude-sonnet-5-5` reaches Mistral Vibe at `low`, `high` and `max`, through `mistral-5-0-flash`, labelled `downgrade`; no other Claude request reaches it. `mistral-5-0-nano` and `mistral-large-4-0` are `by-name` and `mistral-medium-3.5` is deprecated, so enabling Vibe otherwise serves only the plans and jobs that name one of those three ids directly. The Codex routes in the table hold with `codex-cli` enabled and ahead of `claude-code` in priority; the relation of each step is in [`docs/model-catalog.md`](model-catalog.md).

`mistral-large` is Mistral's current line: Vibe's default model, Mistral API id `mistral-large-4-0` (alias `mistral-large`). It is listed before `mistral-medium` because it is the line Mistral replaces Medium with; `mistral-medium-3.5` is deprecated.

## Versioned catalog

The provider config (`~/.phax/providers.json`) holds the catalog. Every entry is a concrete versioned model id with its own effort set and status:

```json
{
  "providers": {
    "claude-code": {
      "enabled": true,
      "executable": "claude",
      "families": {
        "claude-sonnet": {
          "models": [
            { "id": "claude-sonnet-5-6", "efforts": ["low", "medium", "high", "xhigh", "max", "ultracode"], "status": "active" },
            { "id": "claude-sonnet-5-5", "efforts": ["low", "medium", "high", "xhigh", "max", "ultracode"], "status": "active" },
            { "id": "claude-sonnet-5", "efforts": ["low", "medium", "high", "xhigh", "max", "ultracode"], "status": "active" },
            { "id": "claude-sonnet-4-6", "efforts": ["low", "medium", "high", "max"], "status": "active" }
          ]
        },
        "claude-opus": {
          "models": [
            { "id": "claude-opus-5-6", "efforts": ["low", "medium", "high", "xhigh", "max", "ultracode"], "status": "active" },
            { "id": "claude-opus-5-5", "efforts": ["low", "medium", "high", "xhigh", "max", "ultracode"], "status": "active" },
            { "id": "claude-opus-5", "efforts": ["low", "medium", "high", "xhigh", "max", "ultracode"], "status": "active" },
            { "id": "claude-opus-4-8", "efforts": ["low", "medium", "high", "xhigh", "max", "ultracode"], "status": "active" }
          ]
        }
      }
    }
  }
}
```

Efforts are **per catalog entry** (per versioned id), not per family. A deprecated entry stays in the catalog so existing plans referencing it get an actionable error with current alternatives rather than a silent miss.

Entries within a family are listed newest-first; a family alias (`opus`, `sonnet`, `fable`, `haiku`, `gpt`) or any other unrecognized id resolves to the first **`active`** entry of its family — never a `by-name` one — so it always means the family's current model. `mistral` is no longer an alias: an id that is not in the catalog and contains `mistral` (case-insensitive) is refused instead, naming the catalogued Mistral ids — `mistral-5-0-flash`, `mistral-5-0-nano`, `mistral-large-4-0` and `mistral-medium-3.5` with the built-in config (see [Refusals](#refusals)).

Valid effort values: `none | off | low | medium | high | xhigh | max | ultracode | ultra`. Different entries support different subsets.

**Status `by-name`.** An entry marked `status: "by-name"` runs only when a phase or a configured job names its exact id, which resolves to the entry itself as an `active` entry's id does. An alias, an uncatalogued id or a `requestedModelNormalization` key never lands on a `by-name` entry, even when it resolves to a family whose only entries are `by-name`. The family's provider then has no entry to serve the request, so routing goes on as it does for a family that no provider serves. For example, a key mapped to `mistral-nano` or `mistral-large` resolves to the `claude-sonnet` default, labelled `no_equivalent`, while `claude-code` is enabled, and is refused when it is not. Hub → spoke equivalence lookups skip a `by-name` entry, as they skip a `deprecated` one, so no Claude request reaches it by substitution. The spoke → hub direction still works, so a phase that names a `by-name` entry falls back to its Claude anchor when its own provider is disabled. Mistral Large 4 (`mistral-large-4-0`) and Mistral 5 Nano (`mistral-5-0-nano`) are the catalog's only `by-name` entries today. See [Mistral Large 4](#mistral-large-4) and [Mistral 5 Flash and Nano](#mistral-5-flash-and-nano) below.

## Mistral Large 4

Mistral Large 4 (`mistral-large-4-0`) runs only when a plan or a configured job names it — no Claude request reaches it, since its entry is `by-name` (see above). On the measure that matches what phax's jobs do, writing code, it sits below Claude Haiku 5.5, so its Claude anchor is `claude-haiku-5-5` at the same effort, `downgrade`, straight across every effort it offers:

| Measure (reading 2026-12-01) | Mistral Large 4 | Claude neighbour |
| --- | --- | --- |
| FrontierCode-AA 2.0 (writing code) | high 20, medium 18 | Haiku 5.5 max 23, Sonnet 5.5 max 39 |
| AA Intelligence Index v5.0.2 (model alone) | high 26.12 | Sonnet 5.5 low 25.60 |
| AA Coding Agent Index v2.1 (composite) | high 40.59 | — |

The model-alone index puts Large 4 high level with Sonnet 5.5 low, and the Coding Agent composite is carried by its question-answering and terminal-task components, not code writing; anchoring on either would send a substituted Claude request to a model that writes code markedly worse than the one asked for. FrontierCode-AA 2.0 is the component that measures code writing, so Large 4 is anchored there instead, on `claude-haiku-5-5`, as a `downgrade`. See [`docs/model-catalog-record.md`](model-catalog-record.md) for the full reading and every other anchor.

When `mistral-vibe` is disabled, a request naming `mistral-large-4-0` falls back along its anchor path — see below.

## Mistral 5 Flash and Nano

Mistral 5 Flash (`mistral-5-0-flash`) and Nano (`mistral-5-0-nano`) are Vibe 3.2.1's two newest entries, both previews. Flash is `active`: besides running natively when named, it is the one Vibe entry a Claude request can reach by substitution. Nano is `by-name`, like Mistral Large 4: a phase or a configured job that names `mistral-5-0-nano` runs it, and no Claude request is ever substituted onto it.

On the operator's reading of the Artificial Analysis Progression Index (2026-12-18), Flash at `max` stands where Opus 4.8 stood, and where Fable 5 stood at its release — below the current Sonnet, Opus and Fable. So Flash is anchored on `claude-sonnet-5-5`, straight across every effort it offers (`low`, `high`, `max`), as a `downgrade`. Nano has no independent index score; Mistral compares it to Claude Haiku 5.5, so it is anchored on `claude-haiku-5-5` the same way, straight across, `downgrade` — but since Nano is `by-name`, that anchor serves its spoke → hub fallback only.

A phase naming `mistral-5-0-flash` at `high` runs on Vibe, and its `model-resolution.json` names the family `mistral-flash`. With `mistral-vibe` first in priority (the default) and `allowDowngrade: true` (the default), a `claude-sonnet-5-5` phase at `high` also runs on Flash, labelled `downgrade`:

```bash
$ phax agent resolve --model claude-sonnet-5-5 --effort high   # default priority, mistral-vibe enabled
Requested:        claude-sonnet-5-5 (claude-sonnet) @ high
Selected provider: mistral-vibe
Selected family:  mistral-flash
Selected thinking: high
Concrete model:   mistral-5-0-flash
Relationship:     downgrade
Reason:           Provider priority selected mistral-vibe; claude-sonnet/high translated via Claude hub to mistral-flash → mistral-5-0-flash/high (downgrade).
```

Moving `mistral-vibe` after `claude-code` in priority, or setting `allowDowngrade: false`, keeps that phase off Flash. The phase then goes to the next provider in priority that has a route for it. With `codex-cli` enabled and ahead of `claude-code`, as in the default order, that provider is Codex, running `gpt-6.1-terra` at the same effort. Its edge is an `upgrade` at `low`, `medium` and `high` and a `downgrade` at `xhigh` and `max`, so under `allowDowngrade: false` a phase at `xhigh` or `max` stays on Claude Code. With `codex-cli` disabled, the phase runs on Claude Code. A Sonnet 5.5 phase at `medium` or `xhigh` never reaches Flash, whatever the order, because hub → spoke takes only an exact edge and Flash has none at those efforts. Such a phase follows the same rule, so it goes to `gpt-6.1-terra` when Codex has a route for it and to Claude Code when Codex does not.

With `mistral-vibe` disabled, a request naming `mistral-5-0-flash` falls back along its anchor path, through `claude-sonnet-5-5` at the same effort. The first enabled provider in priority that the anchor reaches then serves it. With `codex-cli` enabled, that provider is Codex, running `gpt-6.1-terra` at the same effort, except at `max` under `allowDowngrade: false`, because that edge is a `downgrade`. With `codex-cli` disabled, as in the transcript below, it is `claude-code` running `claude-sonnet-5-5`:

```bash
$ phax agent resolve --model mistral-5-0-flash --effort high   # mistral-vibe and codex-cli disabled
Requested:        mistral-5-0-flash (mistral-flash) @ high
Through anchor:   claude-sonnet-5-5 @ high (upgrade)
Selected provider: claude-code
Selected family:  claude-sonnet
Selected thinking: high
Concrete model:   claude-sonnet-5-5
Relationship:     upgrade
Reason:           Provider priority selected claude-code; mistral-flash/high: mistral-vibe is disabled, so it went through its Claude anchor claude-sonnet-5-5/high (upgrade) to claude-code as claude-sonnet-5-5/high (upgrade).
```

## Claude-hub equivalence table

Cross-family translation uses a **star topology** rooted at Claude. Every edge in `model-routing.json`'s `equivalence` field is a directed edge from a non-Claude ("spoke") catalog id at a given effort to a Claude ("hub") catalog id at a given effort:

```json
{
  "equivalence": {
    "gpt-6.2-sol": {
      "high": { "claude": "claude-opus-5-5",  "effort": "high", "relation": "downgrade" }
    },
    "mistral-large-4-0": {
      "high": { "claude": "claude-haiku-5-5", "effort": "high", "relation": "downgrade" }
    }
  }
}
```

Resolution uses this table in three directions:

- **hub → spoke**: find the spoke id whose edge points at the requested Claude id + effort, exactly, and belongs to the target family. The stored relation applies as-is. Without an edge at that exact effort, hub → spoke does not reach the spoke at all — resolution falls through to the next priority provider or the `claude-code` terminal (q-hub-exact, exact-only). `ultracode` is never matched this way.
- **spoke → hub**: direct lookup `equivalence[id][effort]`; the relation is **inverted** (`downgrade ↔ upgrade`).
- **spoke → spoke**: compose the two hops (spoke1 → hub, hub → spoke2). The resulting relation is the composition of both hops.

A hub → spoke lookup **never selects a spoke whose catalog entry is `status: "deprecated"` or `status: "by-name"`**; the spoke → hub direction ignores status, so a phase that still names a retired id keeps its Claude fallback, and `mistral-large-4-0` keeps its anchor.

On the 2026-12-22 catalog, hub → spoke picks the first exact edge in table order: `claude-fable-5-2` → `gpt-6.3-astra` (`gpt-6.2-astra` also anchors it, but comes later, so its edges serve the spoke → hub fallback only), `claude-opus-5-5` → `gpt-6.2-sol`, `claude-sonnet-5-5` → `gpt-6.1-terra`, `claude-opus-5` → `gpt-6-sol`, and `claude-haiku-5-5` → `gpt-6-luna` (`downgrade` at every effort). `mistral-large-4-0` is anchored on `claude-haiku-5-5` too, but as a `by-name` entry it is never a substitute — see [Mistral Large 4](#mistral-large-4). `claude-sonnet-4-6`, `claude-sonnet-5`, `claude-fable-5-1`, `claude-fable-5` and `claude-haiku-4-5-20251001` have no active Codex spoke left (their spokes are deprecated and serve the spoke → hub fallback only), so a phase on one of those entries never leaves Claude Code through this table. Under `allowDowngrade: false`, only `equivalent` or `upgrade` edges route; see [`docs/model-catalog.md`](model-catalog.md#3-cross-provider-anchors) for the full table and every relation by effort.

## Resolution algorithm

```
resolveModel(request, routing, providerCfg, securityFilter?) → RoutingOutcome
```

`RoutingOutcome` is `{ kind: "resolved", resolution }` or `{ kind: "refused", refusal }` — **`resolveModel` is no longer total**: a request nothing enabled serves is refused rather than silently defaulted to Claude. Every caller refuses before starting an agent; see [Refusals](#refusals) below.

1. **Derive plan family** from `request.model`: catalog lookup first. An id not in the catalog that contains `mistral` (case-insensitive) is refused outright, naming the catalogued Mistral ids, before any of the steps below runs. Otherwise: `requestedModelNormalization` → substring heuristic → default `claude-sonnet`.
2. **Own provider first**: if the request names a spoke whose own provider is enabled, it runs there natively, whatever `providerPriority` says — `providerPriority` orders only the substitutes, not a spoke's own enabled provider.
3. **Same-family provider**: otherwise, walk `routing.providerPriority`, skipping a provider that is disabled or that a caller-supplied `securityFilter` refuses. If the provider serves the plan family, resolve the concrete id and effort directly from the catalog. Relationship is `exact` (id + effort match) or `equivalent` (effort clamped to the entry's supported set).
4. **Cross-family provider**: look up the equivalent via the Claude hub using `equivalentFor`. Skip when `allowDowngrade: false` and the relation is `downgrade` or `no_equivalent`.
5. **A disabled spoke's own provider**: when the request names a spoke whose own provider is disabled, resolution follows its **anchor path** (see below) instead of the terminal fallback directly.
6. **Terminal `claude-code` fallback**: for a Claude request, if no priority provider resolves, fall back to `claude-code` — but only while `claude-code` is enabled; a disabled `claude-code` is no longer used as a silent fallback. Same-family Claude requests resolve natively; spoke requests translate through the hub. Relationship `no_equivalent` on a complete miss.
7. **Refusal**: if nothing enabled is reachable, `resolveModel` answers `{ kind: "refused", refusal }` instead of resolving.

## The `route` field

Every resolution names its route in a required `route` field, either:

- `{ kind: "direct" }` — the selected provider serves the request itself, natively or through a hub → spoke edge.
- `{ kind: "anchor", anchor: { model, effort }, toAnchor, fromAnchor }` — the request's own provider was disabled, so resolution went through the spoke's Claude anchor. `toAnchor` is the requested spoke → anchor relation, stated from the spoke's side; `fromAnchor` is the anchor → selected relation (`exact` when `claude-code` runs the anchor itself, else the hub → spoke edge's relation).

The top-level `relationship` keeps its existing meaning: the composition of the route's steps. `phax agent resolve` shows the anchor step as `Through anchor:   <model> @ <effort> (<toAnchor>)`, and the anchor → selected step is under `route.fromAnchor` (shown in `--json`, not on its own line in the text output — the `Relationship:` line is the composed relation, not the last step). See the anchor-path example below.

## Anchor path of a disabled spoke

A request naming a spoke whose own provider is disabled is served along its **anchor path**: through its Claude anchor at the anchored effort, to either `claude-code` running that anchor or another spoke linked from that anchor at that effort. Among the enabled providers reachable this way, **`providerPriority` order picks the first** — exactly as it orders substitutes for a Claude request. The path never lands on a `by-name` entry, and `claude-code` is the terminal only while it is itself enabled.

For example, with `mistral-vibe` disabled, `codex-cli` and `claude-code` enabled, and the default priority (`mistral-vibe`, `codex-cli`, `claude-code`), a request for `mistral-large-4-0` at `high` goes through its Claude anchor `claude-haiku-5-5` at `high` (`upgrade`), then to `codex-cli`, which is reached from that anchor as `gpt-6-luna` at `high` (`downgrade`) and comes before `claude-code` in priority. The relationship is the composition of the two steps, `downgrade`:

```
$ phax agent resolve --model mistral-large-4-0 --effort high
Requested:        mistral-large-4-0 (mistral-large) @ high
Through anchor:   claude-haiku-5-5 @ high (upgrade)
Selected provider: codex-cli
Selected family:  openai-gpt
Selected thinking: high
Concrete model:   gpt-6-luna
Relationship:     downgrade
Reason:           Provider priority selected codex-cli; mistral-large/high: mistral-vibe is disabled, so it went through its Claude anchor claude-haiku-5-5/high (upgrade) to codex-cli as gpt-6-luna/high (downgrade).
```

With `allowDowngrade: false`, that `downgrade` route is below the floor, so the same request runs on `claude-code` as the anchor itself, `claude-haiku-5-5` at `high`, relationship `upgrade`.

With `claude-code` ahead of `codex-cli` in priority instead, the same request resolves to `claude-code` running the anchor itself, `claude-haiku-5-5` at `high`, relationship `upgrade`, route `fromAnchor: "exact"`.

## Refusals

A request nothing enabled serves is refused before any agent starts — no silent fallback to Claude. The refusal names the request and every disabled provider its path met, with its role (the request's own provider, `claude-code` as fallback on the anchor, or a spoke linked from the anchor):

```
$ phax agent resolve --model mistral-large-4-0 --effort high   # mistral-vibe, claude-code and codex-cli disabled
✗ `mistral-large-4-0 @ high` cannot run, because no enabled provider serves it
  `mistral-vibe` serves it, and is disabled
  `claude-code` serves its fallback `claude-haiku-5-5 @ high`, and is disabled
  `codex-cli` is linked from `claude-haiku-5-5 @ high`, and is disabled
help: enable one with `"enabled": true` under `"providers"` in `~/.phax/providers.json`
$ echo $?
1
```

An id that is not in the catalog and contains `mistral` is refused differently: before `resolveModel` tries any provider, naming the id and the catalogued Mistral ids, with no help line, since no provider setting serves it:

```bash
$ phax agent resolve --model mistral-6-giant --effort high
✗ `mistral-6-giant` is not in the model catalog
  catalogued Mistral ids: mistral-5-0-flash, mistral-5-0-nano, mistral-large-4-0, mistral-medium-3.5
$ echo $?
1
```

Every caller of `resolveModel` — `phax run` preflight, `phax agent resolve`, headless authoring and revise, code review, compliance review, decide verdicts — refuses the same way before starting an agent. `phax review-code --headless` and `phax review-compliance` prefix the message with `✗ code review refused:` or `✗ compliance review refused:`; the other commands print it as is, and a review at the end of `phax run` is skipped with a warning naming the refusal.

A separate refusal covers a Codex model your account does not serve. Codex runs at exactly the effort routing chose; when it refuses a model outright, phax turns that into its own refusal naming the served models read from `~/.codex/models_cache.json` (slugs and visibility only — no credential is read, and `CODEX_HOME` is not consulted):

```
codex refused gpt-6-sol: your Codex account does not serve it
served: gpt-6-luna, gpt-5.6-terra, gpt-5.6-luna (/Users/you/.codex/models_cache.json)
```

With no readable model cache:

```
codex refused gpt-6-sol: your Codex account does not serve it
the served models could not be read from /Users/you/.codex/models_cache.json
```

## Relationship semantics

| Relationship    | Meaning                                                   |
| --------------- | --------------------------------------------------------- |
| `exact`         | Same id, same effort                                      |
| `equivalent`    | Different provider/family, same capability level          |
| `upgrade`       | Spoke → hub direction of a hub-to-spoke `downgrade` edge  |
| `fallback`      | Same provider family at a lower effort                    |
| `downgrade`     | Different provider, lower capability level                |
| `no_equivalent` | No meaningful mapping; fell through to claude-code        |

The `relation` stored in the `equivalence` table is stated **hub-centric**. A hub → spoke lookup uses it directly; a spoke → hub lookup inverts it (`downgrade ↔ upgrade`).

## `allowDowngrade` floor

`allowDowngrade` in `model-routing.json` is the sole policy knob for cross-family capability decisions:

- **`true`** (default): `downgrade` and `no_equivalent` relations are permitted. A spoke provider with a weaker Claude anchor is still selected.
- **`false`**: edges with `downgrade` or `no_equivalent` are skipped. Resolution falls through to the next priority provider or the `claude-code` terminal.

`allowDowngrade` has no effect on same-family resolution — that path is always permitted.

## Run-start preflight

Before any phase agent spawns, `phax run` validates every phase's model and effort against the catalog:

- The model id exists in the catalog.
- The effort is in that entry's supported effort set.
- The entry is not marked `deprecated`.
- The entry's provider is enabled (or a permitted cross-family equivalence route exists under `allowDowngrade`).

If any phase fails, the run exits non-zero with the offending phase ids, failure reasons, and catalog-derived alternatives — so the planning agent can self-correct without starting any expensive work.

An id not in the catalog fails with `model id "<id>" not found in catalog`. When that id contains `mistral`, the failure adds a second reason, `catalogued Mistral ids: <ids>`. `phax plans lint` shares `preflightPhaseModels`, so it reports the same two lines.

## Default routing config (`~/.phax/model-routing.json`)

Config version 2. Old `tiers`, `normalization`, and `defaultTier` fields are rejected with an error — there is no back-compat shim.

An excerpt of the built-in table (`src/domain/routing/defaults.ts` holds it whole):

```json
{
  "version": 2,
  "providerPriority": ["mistral-vibe", "codex-cli", "claude-code"],
  "allowDowngrade": true,
  "equivalence": {
    "gpt-6-luna": {
      "low":    { "claude": "claude-haiku-5-5", "effort": "low",    "relation": "downgrade" },
      "medium": { "claude": "claude-haiku-5-5", "effort": "medium", "relation": "downgrade" },
      "high":   { "claude": "claude-haiku-5-5", "effort": "high",   "relation": "downgrade" },
      "xhigh":  { "claude": "claude-haiku-5-5", "effort": "xhigh",  "relation": "downgrade" },
      "max":    { "claude": "claude-haiku-5-5", "effort": "max",    "relation": "downgrade" }
    },
    "mistral-large-4-0": {
      "low":    { "claude": "claude-haiku-5-5", "effort": "low",    "relation": "downgrade" },
      "medium": { "claude": "claude-haiku-5-5", "effort": "medium", "relation": "downgrade" },
      "high":   { "claude": "claude-haiku-5-5", "effort": "high",   "relation": "downgrade" }
    }
  },
  "requestedModelNormalization": {
    "haiku":  "claude-haiku",
    "sonnet": "claude-sonnet",
    "opus":   "claude-opus"
  }
}
```

**Non-breaking default**: `mistral-vibe` and `codex-cli` ship `enabled: false` in the default provider config. Resolution skips disabled providers, so every phase routes through Claude Code on a clean install. Enabling them via `phax agent setup providers --yes` activates the richer routing with no config edit.

`phax run` and `phax resume <run> --yes` both load `model-routing.json` and `providers.json` from the home as part of their preflight, and both refuse rather than resume on the defaults when either file does not load: `Failed to load routing config: <reason>`, exit 2. Repair the file, then resume again.

## Default provider config (`~/.phax/providers.json`)

```json
{
  "providers": {
    "claude-code":   { "enabled": true,  "executable": "claude", "families": { ... } },
    "mistral-vibe":  { "enabled": false, "executable": "vibe",   "families": { ... } },
    "codex-cli":     { "enabled": false, "executable": "codex",  "families": { ... } }
  }
}
```

Each `families` entry contains a `models` array of versioned entries with `id`, `efforts`, and `status`.

`gpt-6-astra` requires codex ≥ 0.153.0 (its `minimal_client_version`), and `gpt-6-sol` / `gpt-6-luna` require codex ≥ 0.155.0; an older installed codex will not serve them even when `codex-cli` is enabled.

## Worked examples

### Example 1 — claude-sonnet-4-6/medium, claude-code only (native passthrough)

- Request: `claude-sonnet-4-6` / `medium`
- Plan family: `claude-sonnet` (catalog lookup)
- Priority: `claude-code` (others disabled)
- Provider serves `claude-sonnet` natively → entry `claude-sonnet-4-6`, effort `medium` ✓
- **Result**: `claude-code`, `claude-sonnet-4-6`, effort `medium`, relationship `exact`

### Example 2 — claude-sonnet-5-5/low, mistral-vibe first (reaches Flash)

- Request: `claude-sonnet-5-5` / `low`, `mistral-vibe` enabled and first
- Plan family: `claude-sonnet`; Vibe serves `mistral-flash`, `mistral-nano`, `mistral-large` and `mistral-medium`, not `claude-sonnet` → hub → spoke lookup
- `mistral-5-0-flash` has an exact edge on `{claude: "claude-sonnet-5-5", effort: "low"}`, relation `downgrade`; `mistral-5-0-nano` and `mistral-large-4-0` are `by-name` and `mistral-medium-3.5` is `deprecated`, so hub → spoke skips all three
- **Result**: `mistral-vibe`, `mistral-5-0-flash`, effort `low`, relationship `downgrade`

### Example 3 — gpt-6.2-sol/high, codex-cli enabled (native passthrough)

- Request: `gpt-6.2-sol` / `high`
- Plan family: `openai-gpt` (catalog lookup)
- Priority: `codex-cli` enabled → serves `openai-gpt` natively
- **Result**: `codex-cli`, `gpt-6.2-sol`, effort `high`, relationship `exact`

If `codex-cli` is disabled, the request follows its anchor path: `equivalence["gpt-6.2-sol"]["high"]` → `{claude: "claude-opus-5-5", effort: "high"}`, relation `downgrade`.
- **Fallback result**: `claude-code`, `claude-opus-5-5`, effort `high`, relationship `downgrade`, route through the anchor (`fromAnchor: "exact"`)

### Example 4 — opus/max, cross-family lookup miss

- Request: `claude-opus-4-8` / `max`, `codex-cli` first (enabled)
- Plan family: `claude-opus`; provider serves `openai-gpt`, not `claude-opus` → hub → spoke lookup
- No `gpt-5.5` spoke has `{claude: "claude-opus-4-8", effort: "max"}` in its edge → no match
- Falls through to `claude-code` terminal → same-family natively
- **Result**: `claude-code`, `claude-opus-4-8`, effort `max`, relationship `exact`

### Example 5 — opus/ultracode, any priority

- Request: `claude-opus-4-8` / `ultracode`
- No spoke equivalence edge for any id at effort `ultracode`
- Falls to `claude-code` terminal → same-family natively
- **Result**: `claude-code`, `claude-opus-4-8`, effort `ultracode`, relationship `exact`

### Example 6 — gpt-6-astra/ultra, codex-cli disabled (anchor path)

- Request: `gpt-6-astra` / `ultra`
- Plan family: `openai-gpt` (catalog lookup)
- `codex-cli` disabled → anchor path: `ultra` anchors to `max`, `equivalence["gpt-6-astra"]["ultra"]` → `{claude: "claude-opus-5-5", effort: "max"}`, relation `upgrade`
- `claude-code` enabled → it runs the anchor itself
- **Result**: `claude-code`, `claude-opus-5-5`, effort `max`, relationship `upgrade`

### Example 7 — claude-haiku-5-5/high, codex-cli first (hub → spoke)

- Request: `claude-haiku-5-5` / `high`, `allowDowngrade: true`
- Plan family: `claude-haiku`; `codex-cli` serves `openai-gpt` → hub → spoke lookup
- `gpt-6-luna` anchors `{claude: "claude-haiku-5-5", effort: "high"}` with relation `downgrade`; `mistral-large-4-0` anchors the same entry but is `by-name`, so it is never a substitute
- **Result**: `codex-cli`, `gpt-6-luna`, effort `high`, relationship `downgrade`

With `allowDowngrade: false` the `downgrade` edge is skipped and the request falls through to the `claude-code` terminal.
- **Result**: `claude-code`, `claude-haiku-5-5`, effort `high`, relationship `exact`

### Example 8 — claude-sonnet-5-5/high, codex-cli first (equivalent edge)

- Request: `claude-sonnet-5-5` / `high`
- Plan family: `claude-sonnet`; `codex-cli` serves `openai-gpt` → hub → spoke lookup
- `gpt-6.1-terra` anchors `{claude: "claude-sonnet-5-5", effort: "high"}` with relation `equivalent`
- **Result**: `codex-cli`, `gpt-6.1-terra`, effort `high`, relationship `equivalent` — it routes under `allowDowngrade: false` as well, because only a `downgrade` is barred
- On a free ChatGPT account, which does not serve `gpt-6.1-terra`, Codex refuses the model and phax names the served models (see [Refusals](#refusals))

## Editing the routing config

**To enable Mistral Vibe**, for the plans and jobs that name `mistral-large-4-0` or `mistral-5-0-nano` directly, or to let a `claude-sonnet-5-5` phase reach `mistral-5-0-flash`:

1. Run `uv tool upgrade mistral-vibe` and `phax agent setup providers --yes`. phax needs Vibe 3.2.1 or later for every Vibe session, because 3.2.1 is the first release whose model catalog lists `mistral-5-0-flash` and `mistral-5-0-nano`, and phax refuses an older Vibe before the session starts. The second command lists `mistral-5-0-flash` with the efforts `low`, `high` and `max` and the status `active`, and `mistral-5-0-nano` with the same efforts and the status `by-name`. It also lists `mistral-large-4-0` with the efforts `low`, `medium` and `high` and the status `by-name`, and the deprecated `mistral-medium-3.5`. From an older `providers.json`, it drops `modelEnvVar` and the old `phax-mistral-medium-3.5-*` ids. It also brings into its family any catalog entry that your `providers.json` does not list yet, in built-in order and with the built-in efforts and status. The file's own extra entries and families are kept, and `catalogAdded` reports every id that the command added, as in `added from phax's catalog: claude-fable-5-2, mistral-5-0-flash, mistral-5-0-nano, mistral-large-4-0`. The command turns `mistral-vibe` on only when it writes `providers.json` for the first time. In an existing file, an entry with `"enabled": false` stays off, so set it to `true` by hand. A built-in provider that the existing file does not list is added with `"enabled": false`.
2. Name `mistral-large-4-0` or `mistral-5-0-nano` directly in a plan phase or a job's model setting to run it on Vibe, whatever `providerPriority` says. To keep a `claude-sonnet-5-5` phase at `low`, `high` or `max` off `mistral-5-0-flash`, move `mistral-vibe` after `claude-code` in `providerPriority`, or set `allowDowngrade: false` in `model-routing.json`. The phase then goes to Codex's `gpt-6.1-terra` when `codex-cli` is enabled and ahead of `claude-code`, as in the default order, and to Claude Code when it is not. Under `allowDowngrade: false`, a phase at `max` stays on Claude Code too, because `gpt-6.1-terra`'s `max` edge is a `downgrade`.

phax picks the model and level with Vibe's own flags. Each new session runs:

```bash
vibe -p … --agent accept-edits --model mistral-large-4-0 --thinking high --output streaming …
```

`mistral-large-4-0` is a model alias built into Vibe, so nothing in `~/.vibe/config.toml` is needed, and phax neither reads nor writes that file. A resumed turn passes neither flag: Vibe refuses `--model` on a resume and keeps the session's model and level. After each confined turn phax reads the export Vibe wrote and refuses the turn's result when its `active_model` or thinking level is not the one phax set. Once Vibe has cached its model catalog (`model_catalog_cache.json` in its home, written after its first turn), it may read an alias back under its canonical name (for the deprecated `mistral-medium-3.5`, `active_model` is `mistral-medium-latest`, and `models` is keyed by that name). phax accepts such a name only when the export's own `catalog_model_aliases` lists the alias phax set under it, and then checks the thinking level under it.

At a review stop, the fresh-start command sets `VIBE_ACTIVE_MODEL` to the phase's model (for example `VIBE_ACTIVE_MODEL=mistral-large-4-0`) and starts Vibe's interactive mode at the model's default thinking level, because interactive mode takes no `--thinking`. phax prints a note saying so under the command.

A `model-routing.json` whose equivalence table is still keyed on an old `phax-mistral-medium-3.5-*` id is refused, naming each key and what to do with it. Move the `off` and `high` edges into one `mistral-medium-3.5` key, and delete the `-low`, `-medium` and `-max` keys, whose levels `mistral-medium-3.5` does not offer. Do not rename each key: two keys named `mistral-medium-3.5` lose one's edges, because JSON keeps only the last. A 0.40 table becomes:

```json
"mistral-medium-3.5": {
  "off": { "claude": "claude-haiku-4-5-20251001", "effort": "none", "relation": "equivalent" },
  "high": { "claude": "claude-sonnet-4-6", "effort": "high", "relation": "equivalent" }
}
```

Vibe is confined per invocation and recorded as a strong jail, so a `secure` run keeps it first in the order instead of skipping it. That rests on checks around each turn: a user `accept-edits` agent profile, or Vibe config under an extra writable root, refuses the session, and a turn whose resolved config is not the one phax set is refused (see [security.md](security.md)).

**To disable a provider**: set `enabled: false` in `providers.json`. Resolution skips disabled providers even if they appear in `providerPriority`.

**No silent capability downgrade**: when `allowDowngrade: false`, resolution will not route to a weaker cross-family equivalent. It falls through to the next priority provider or the `claude-code` terminal, while `claude-code` is enabled.

### Per-invocation override with `--provider-priority`

Both `phax run` and `phax resume` accept a `--provider-priority <list>` flag that overrides `providerPriority`. The run records the list it starts with (source `flag`, or `model-routing` when none was given), in its run-status, and a plain `phax resume` keeps it: it routes by the recorded priority, not by `model-routing.json`. A priority given to `phax resume` replaces the recorded one, is recorded in turn, and is kept by every later resume. No file other than the run's own status is written:

```bash
phax run --provider-priority mistral-vibe,claude-code
phax resume my-run --yes --provider-priority codex-cli,claude-code
```

`<list>` is a comma-separated sequence of provider ids. Valid ids: `claude-code`, `mistral-vibe`, `codex-cli`. Whitespace around commas is trimmed; trailing commas and duplicates are silently dropped. An empty or invalid list fails fast with a non-zero exit and a descriptive error.

The flag replaces `routing.providerPriority` for the run, from that invocation on. A changed `model-routing.json` does not move a run that recorded its priority from it: the resume warns and keeps the recorded list. `claude-code` stays the terminal fallback while it is enabled, whatever the override; a disabled `claude-code` never runs, and a request nothing enabled serves is refused (see [Refusals](#refusals)).

## phax agent commands

```bash
phax agent models                             # print catalog + provider priority + equivalence table
phax agent resolve --model claude-sonnet-4-6 --effort medium [--json]
phax agent probe                              # check provider executable availability
phax agent setup providers --yes              # write providers.json; a first write enables the installed providers
phax agent setup providers --dry-run          # report what would change and write nothing
                                               # also brings catalog additions into an existing file, reporting catalogAdded
```
