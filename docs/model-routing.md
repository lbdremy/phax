# Multi-provider model routing

PHAX routes phase execution through three provider families — Claude Code, Mistral Vibe, and OpenAI Codex — using a **versioned model catalog** and a **Claude-hub equivalence table**. A concrete versioned model id and effort resolve natively when a provider serves the same family; they translate through the Claude hub when they don't.

This page explains how routing works. Why the catalog contains what it contains — where each id was read from, what the cross-provider anchors are based on, and the cost basis behind phax's built-in default models — is recorded in [`docs/model-catalog.md`](model-catalog.md); update it in the same change as any catalog edit.

## Model families

Seven families span the three providers:

| Family           | Providers                                                       |
| ---------------- | --------------------------------------------------------------- |
| `claude-haiku`   | claude-code                                                     |
| `claude-sonnet`  | claude-code, mistral-vibe (equivalent), codex-cli (equivalent) |
| `claude-opus`    | claude-code, codex-cli (equivalent)                             |
| `claude-fable`   | claude-code, codex-cli (equivalent)                             |
| `mistral-large`  | mistral-vibe (`by-name` only — see below)                       |
| `mistral-medium` | mistral-vibe                                                    |
| `openai-gpt`     | codex-cli                                                       |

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
            { "id": "claude-sonnet-5-5", "efforts": ["low", "medium", "high", "xhigh", "max", "ultracode"], "status": "active" },
            { "id": "claude-sonnet-5", "efforts": ["low", "medium", "high", "xhigh", "max", "ultracode"], "status": "active" },
            { "id": "claude-sonnet-4-6", "efforts": ["low", "medium", "high", "max"], "status": "active" }
          ]
        },
        "claude-opus": {
          "models": [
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

Entries within a family are listed newest-first; a family alias (`opus`, `sonnet`, `fable`, `haiku`, `gpt`, `mistral`) or any unrecognized id resolves to the first **`active`** entry of its family — never a `by-name` one — so it always means the family's current model. An uncatalogued Mistral id resolves to `mistral-large`, the family Mistral replaces Medium with.

Valid effort values: `none | off | low | medium | high | xhigh | max | ultracode | ultra`. Different entries support different subsets.

**Status `by-name`.** An entry marked `status: "by-name"` runs only when a phase or a configured job names its id directly — `pickActiveEntry` resolves that exact id to itself, same as an `active` entry, but an alias or an uncatalogued id never lands on it. Hub → spoke equivalence lookups skip a `by-name` entry exactly as they skip a `deprecated` one, so no Claude request reaches it by substitution; the spoke → hub direction still works, so a phase that names it falls back to its Claude anchor when its own provider is disabled. Mistral Large 4 (`mistral-large-4-0`) is the only `by-name` entry today — see [Mistral Large 4](#mistral-large-4) below.

## Mistral Large 4

Mistral Large 4 (`mistral-large-4-0`) runs only when a plan or a configured job names it — no Claude request reaches it, since its entry is `by-name` (see above). On the measure that matches what phax's jobs do, writing code, it sits below Claude Haiku 5.5, so its Claude anchor is `claude-haiku-5-5` at the same effort, `downgrade`, straight across every effort it offers:

| Measure (reading 2026-12-01) | Mistral Large 4 | Claude neighbour |
| --- | --- | --- |
| FrontierCode-AA 2.0 (writing code) | high 20, medium 18 | Haiku 5.5 max 23, Sonnet 5.5 max 39 |
| AA Intelligence Index v5.0.2 (model alone) | high 26.12 | Sonnet 5.5 low 25.60 |
| AA Coding Agent Index v2.1 (composite) | high 40.59 | — |

The model-alone index puts Large 4 high level with Sonnet 5.5 low, but that composite is carried by question-answering and terminal-task components, not code writing; anchoring on it would send a substituted Claude request to a model that writes code markedly worse than the one asked for. FrontierCode-AA 2.0 is the component that measures code writing, so Large 4 is anchored there instead, on `claude-haiku-5-5`, as a `downgrade`. See [`docs/model-catalog.md`](model-catalog.md) for the full reading and every other anchor.

When `mistral-vibe` is disabled, a request naming `mistral-large-4-0` falls back along its anchor path — see below.

## Claude-hub equivalence table

Cross-family translation uses a **star topology** rooted at Claude. Every edge in `model-routing.json`'s `equivalence` field is a directed edge from a non-Claude ("spoke") catalog id at a given effort to a Claude ("hub") catalog id at a given effort:

```json
{
  "equivalence": {
    "gpt-5.5": {
      "low":    { "claude": "claude-sonnet-4-6", "effort": "low",    "relation": "equivalent" },
      "medium": { "claude": "claude-sonnet-4-6", "effort": "medium", "relation": "equivalent" },
      "high":   { "claude": "claude-sonnet-4-6", "effort": "high",   "relation": "equivalent" },
      "xhigh":  { "claude": "claude-opus-4-8",   "effort": "medium", "relation": "equivalent" }
    },
    "mistral-medium-3.5": {
      "high": { "claude": "claude-sonnet-4-6", "effort": "high", "relation": "equivalent" }
    }
  }
}
```

Resolution uses this table in three directions:

- **hub → spoke**: find the spoke id whose edge points at the requested Claude id + effort and belongs to the target family. The stored relation applies as-is. Without an edge for that effort, the edge anchored on the same Claude id whose effort is nearest is taken (ties prefer the lower), and the relation records the shift: `upgrade` when the spoke's Claude effort is higher than asked, `downgrade` when lower. `ultracode` is never matched this way.
- **spoke → hub**: direct lookup `equivalence[id][effort]`; the relation is **inverted** (`downgrade ↔ upgrade`).
- **spoke → spoke**: compose the two hops (spoke1 → hub, hub → spoke2). The resulting relation is the composition of both hops.

A hub → spoke lookup **never selects a spoke whose catalog entry is `status: "deprecated"`**; the spoke → hub direction ignores status, so a phase that still names a retired id keeps its Claude fallback.

On the 2026-12-01 catalog, hub → spoke picks the first exact edge in table order: `claude-fable-5-2` → `gpt-6.2-astra`, `claude-opus-5-5` → `gpt-6.2-sol`, `claude-sonnet-5-5` → `gpt-6.1-terra`, `claude-opus-5` → `gpt-6-sol`, and `claude-haiku-5-5` → `gpt-6-luna` (`downgrade` at every effort — see [Mistral Large 4](#mistral-large-4) and the anchor path below for how Haiku 5.5 carries both Codex and Vibe substitutes). `claude-sonnet-4-6`, `claude-sonnet-5`, `claude-fable-5-1`, `claude-fable-5` and `claude-haiku-4-5-20251001` have no active Codex spoke left (their spokes are deprecated and serve the spoke → hub fallback only), so a phase on one of those entries never leaves Claude Code through this table — it still reaches Codex through its anchor path if it is itself a disabled spoke. Under `allowDowngrade: false`, only `equivalent` or `upgrade` edges route; see [`docs/model-catalog.md`](model-catalog.md#3-cross-provider-anchors) for the full table and every relation by effort.

## Resolution algorithm

```
resolveModel(request, routing, providerCfg, securityFilter?) → RoutingOutcome
```

`RoutingOutcome` is `{ kind: "resolved", resolution }` or `{ kind: "refused", refusal }` — **`resolveModel` is no longer total**: a request nothing enabled serves is refused rather than silently defaulted to Claude. Every caller refuses before starting an agent; see [Refusals](#refusals) below.

1. **Derive plan family** from `request.model`: catalog lookup → `requestedModelNormalization` → substring heuristic → default `claude-sonnet`.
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

For example, with `mistral-vibe` disabled, `codex-cli` and `claude-code` enabled, and the default priority (`mistral-vibe`, `codex-cli`, `claude-code`), a request for `mistral-large-4-0` at `high` goes through its Claude anchor `claude-haiku-5-5` at `high` (`upgrade`), then to `codex-cli`, which is reached from that anchor as `gpt-6-luna` at `high` (`equivalent`) and comes before `claude-code` in priority:

```
$ phax agent resolve --model mistral-large-4-0 --effort high
Requested:        mistral-large-4-0 (mistral-large) @ high
Through anchor:   claude-haiku-5-5 @ high (upgrade)
Selected provider: codex-cli
Selected family:  openai-gpt
Selected thinking: high
Concrete model:   gpt-6-luna
Relationship:     equivalent
Reason:           mistral-vibe is disabled; mistral-large/high went through its Claude anchor claude-haiku-5-5/high (upgrade) to codex-cli, first in provider priority, as gpt-6-luna/high (equivalent).
```

With `claude-code` ahead of `codex-cli` in priority instead, the same request resolves to `claude-code` running the anchor itself, `claude-haiku-5-5` at `high`, relationship `upgrade`, route `fromAnchor: "exact"`.

## Refusals

A request nothing enabled serves is refused before any agent starts — no silent fallback to Claude. The refusal names the request and every disabled provider its path met, with its role (the request's own provider, `claude-code` as fallback on the anchor, or a spoke linked from the anchor):

```
$ phax agent resolve --model mistral-large-4-0 --effort high   # mistral-vibe, claude-code and codex-cli disabled
✗ mistral-large-4-0 @ high cannot run: no enabled provider serves it
  mistral-vibe serves it, and is disabled
  claude-code, its fallback (claude-haiku-5-5 @ high), is disabled
  codex-cli, linked from claude-haiku-5-5 @ high, is disabled
  Enable one with "enabled": true under "providers" in ~/.phax/providers.json
$ echo $?
1
```

Every caller of `resolveModel` — `phax run` preflight, `phax agent resolve`, headless authoring and revise, code review, compliance review, decide verdicts — refuses the same way before starting an agent; a routed job prints `✗ <job> refused: <same message>`.

A separate refusal covers a Codex model your account does not serve. Codex runs at exactly the effort routing chose; when it refuses a model outright, phax turns that into its own refusal naming the served models read from `~/.codex/models_cache.json` (slugs and visibility only — no credential is read, and `CODEX_HOME` is not consulted):

```
✗ codex refused gpt-6-sol: your Codex account does not serve it
  served: gpt-6-luna, gpt-5.6-terra, gpt-5.6-luna (~/.codex/models_cache.json)
```

With no readable model cache:

```
✗ codex refused gpt-6-sol: your Codex account does not serve it
  the served models could not be read from ~/.codex/models_cache.json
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

## Default routing config (`~/.phax/model-routing.json`)

Config version 2. Old `tiers`, `normalization`, and `defaultTier` fields are rejected with an error — there is no back-compat shim.

```json
{
  "version": 2,
  "providerPriority": ["mistral-vibe", "codex-cli", "claude-code"],
  "allowDowngrade": true,
  "equivalence": {
    "gpt-5.5": {
      "low":    { "claude": "claude-sonnet-4-6",         "effort": "low",    "relation": "equivalent" },
      "medium": { "claude": "claude-sonnet-4-6",         "effort": "medium", "relation": "equivalent" },
      "high":   { "claude": "claude-sonnet-4-6",         "effort": "high",   "relation": "equivalent" },
      "xhigh":  { "claude": "claude-opus-4-8",           "effort": "medium", "relation": "equivalent" }
    },
    "mistral-medium-3.5": {
      "off":  { "claude": "claude-haiku-4-5-20251001", "effort": "none", "relation": "equivalent" },
      "high": { "claude": "claude-sonnet-4-6",         "effort": "high", "relation": "equivalent" }
    }
  },
  "requestedModelNormalization": {
    "haiku":  "claude-haiku",
    "sonnet": "claude-sonnet",
    "opus":   "claude-opus"
  }
}
```

**Non-breaking default**: `mistral-vibe` and `codex-cli` ship `enabled: false` in the default provider config. Resolution skips disabled providers, so every phase routes through Claude Code on a clean install. Enabling them via `phax agent setup providers --write` activates the richer routing with no config edit.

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

### Example 2 — claude-sonnet-4-6/medium, mistral-vibe first (cross-family translation)

- Request: `claude-sonnet-4-6` / `medium`
- Plan family: `claude-sonnet`
- Priority: `mistral-vibe` first (enabled)
- Provider serves `mistral-medium`, not `claude-sonnet` → hub → spoke lookup
- No `mistral-medium` edge is `{claude: "claude-sonnet-4-6", effort: "medium"}`: the Mistral API serves only `none` and `high` reasoning for mistral-medium-3.5, so phax lists only the `off` and `high` efforts for `mistral-medium-3.5`
- Nearest edge anchored on `claude-sonnet-4-6`: `high` → `mistral-medium-3.5`, one effort above the request
- **Result**: `mistral-vibe`, `mistral-medium-3.5`, effort `high`, relationship `upgrade`

### Example 3 — gpt-5.5/xhigh, codex-cli enabled (native passthrough)

- Request: `gpt-5.5` / `xhigh`
- Plan family: `openai-gpt` (catalog lookup)
- Priority: `codex-cli` first (enabled) → serves `openai-gpt` natively
- **Result**: `codex-cli`, `gpt-5.5`, effort `xhigh`, relationship `exact`

If `codex-cli` is disabled, the terminal translates spoke → hub: `equivalence["gpt-5.5"]["xhigh"]` → `{claude: "claude-opus-4-8", effort: "medium"}` (relation inverted to `equivalent`).
- **Fallback result**: `claude-code`, `claude-opus-4-8`, effort `medium`, relationship `equivalent`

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

### Example 6 — gpt-6-astra/ultra, codex-cli disabled (spoke → hub)

- Request: `gpt-6-astra` / `ultra`
- Plan family: `openai-gpt` (catalog lookup)
- `codex-cli` disabled → falls through to the `claude-code` terminal
- Terminal translates spoke → hub: `equivalence["gpt-6-astra"]["ultra"]` → `{claude: "claude-fable-5-1", effort: "max"}`, stored relation `equivalent` (self-inverse)
- **Result**: `claude-code`, `claude-fable-5-1`, effort `max`, relationship `equivalent`

### Example 7 — claude-sonnet-5/medium, codex-cli first (deprecated spoke skipped)

- Request: `claude-sonnet-5` / `medium`
- Plan family: `claude-sonnet`; `codex-cli` serves `openai-gpt` → hub → spoke lookup
- Two spokes anchor `{claude: "claude-sonnet-5", effort: "medium"}`: `gpt-6-luna` and `gpt-5.6-luna`
- `gpt-5.6-luna` is `status: "deprecated"` → skipped
- **Result**: `codex-cli`, `gpt-6-luna`, effort `medium`, relationship `equivalent`

### Example 8 — claude-sonnet-5-5/high, codex-cli first (downgrade edge)

- Request: `claude-sonnet-5-5` / `high`, `allowDowngrade: true`
- Plan family: `claude-sonnet`; `codex-cli` serves `openai-gpt` → hub → spoke lookup
- `gpt-6-sol` anchors `{claude: "claude-sonnet-5-5", effort: "high"}` with relation `downgrade`
- **Result**: `codex-cli`, `gpt-6-sol`, effort `high`, relationship `downgrade`

With `allowDowngrade: false` the `downgrade` edge is skipped and the request falls through to the `claude-code` terminal.
- **Result**: `claude-code`, `claude-sonnet-5-5`, effort `high`, relationship `exact`

## Editing the routing config

**To enable Mistral Vibe** as first priority:

1. Run `uv tool upgrade mistral-vibe` (phax needs Vibe 3.1.3 or later) and `phax agent setup providers --write`. The second command lists `mistral-medium-3.5` (efforts `off` and `high`, the two reasoning levels the Mistral API serves for it), and drops `modelEnvVar` and the old `phax-mistral-medium-3.5-*` ids from an older `providers.json`. It also brings any catalog entry your `providers.json` does not yet list into its family, in built-in order with built-in efforts and status — the file's own extra entries and families are kept, and `catalogAdded` reports every id it added: `added from phax's catalog: claude-fable-5-2, mistral-large-4-0`. It turns `mistral-vibe` on only when it writes `providers.json` for the first time: in an existing file, an entry with `"enabled": false` stays off, so set it to `true` by hand.
2. Set `providerPriority: ["mistral-vibe", "claude-code"]` in `~/.phax/model-routing.json`.

phax picks the model and level with Vibe's own flags. Each new session runs:

```bash
vibe -p … --agent accept-edits --model mistral-medium-3.5 --thinking high --output streaming …
```

`mistral-medium-3.5` is a model alias built into Vibe, so nothing in `~/.vibe/config.toml` is needed, and phax neither reads nor writes that file. A resumed turn passes neither flag: Vibe refuses `--model` on a resume and keeps the session's model and level. After each confined turn phax reads the export Vibe wrote and refuses the turn's result when its `active_model` or thinking level is not the one phax set. Once Vibe has cached its model catalog (`model_catalog_cache.json` in its home, written after its first turn), it reads the alias back under its canonical name: `active_model` is `mistral-medium-latest`, and `models` is keyed by that name. phax accepts that name only when the export's own `catalog_model_aliases` lists `mistral-medium-3.5` under it, and then checks the thinking level under it.

At a review stop, the fresh-start command sets `VIBE_ACTIVE_MODEL=mistral-medium-3.5` and starts Vibe's interactive mode at the model's default thinking level, because interactive mode takes no `--thinking`. phax prints a note saying so under the command.

A `model-routing.json` whose equivalence table is still keyed on an old `phax-mistral-medium-3.5-*` id is refused, naming each key and what to do with it. Move the `off` and `high` edges into one `mistral-medium-3.5` key, and delete the `-low`, `-medium` and `-max` keys, whose levels `mistral-medium-3.5` does not offer. Do not rename each key: two keys named `mistral-medium-3.5` lose one's edges, because JSON keeps only the last. A 0.40 table becomes:

```json
"mistral-medium-3.5": {
  "off": { "claude": "claude-haiku-4-5-20251001", "effort": "none", "relation": "equivalent" },
  "high": { "claude": "claude-sonnet-4-6", "effort": "high", "relation": "equivalent" }
}
```

Vibe is confined per invocation and recorded as a strong jail, so a `secure` run keeps it first in the order instead of skipping it. That rests on checks around each turn: a user `accept-edits` agent profile, or Vibe config under an extra writable root, refuses the session, and a turn whose resolved config is not the one phax set is refused (see [security.md](security.md)).

**To disable a provider**: set `enabled: false` in `providers.json`. Resolution skips disabled providers even if they appear in `providerPriority`.

**No silent capability downgrade**: when `allowDowngrade: false`, resolution will not route to a weaker cross-family equivalent. It falls through to the next priority provider or the `claude-code` terminal.

### Per-invocation override with `--provider-priority`

Both `phax run` and `phax resume` accept a `--provider-priority <list>` flag that overrides `providerPriority` for that single invocation without writing any file on disk:

```bash
phax run --provider-priority mistral-vibe,claude-code
phax resume my-run --yes --provider-priority codex-cli,claude-code
```

`<list>` is a comma-separated sequence of provider ids. Valid ids: `claude-code`, `mistral-vibe`, `codex-cli`. Whitespace around commas is trimmed; trailing commas and duplicates are silently dropped. An empty or invalid list fails fast with a non-zero exit and a descriptive error.

The flag replaces `routing.providerPriority` in memory for that invocation only. `claude-code` remains the guaranteed terminal fallback in `resolveModel` regardless of the override.

## phax agent commands

```bash
phax agent models                             # print catalog + provider priority + equivalence table
phax agent resolve --model claude-sonnet-4-6 --effort medium [--json]
phax agent probe                              # check provider executable availability
phax agent setup providers [--write]          # write providers.json; a first write enables the installed providers
                                               # also brings catalog additions into an existing file, reporting catalogAdded
```
