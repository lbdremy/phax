# Multi-provider model routing

PHAX routes phase execution through three provider families — Claude Code, Mistral Vibe, and OpenAI Codex — using a **versioned model catalog** and a **Claude-hub equivalence table**. A concrete versioned model id and effort resolve natively when a provider serves the same family; they translate through the Claude hub when they don't.

This page explains how routing works. Why the catalog contains what it contains — where each id was read from, what the cross-provider anchors are based on, and the cost basis behind phax's built-in default models — is recorded in [`docs/model-catalog.md`](model-catalog.md); update it in the same change as any catalog edit.

## Model families

Six families span the three providers:

| Family           | Providers                                                       |
| ---------------- | --------------------------------------------------------------- |
| `claude-haiku`   | claude-code                                                     |
| `claude-sonnet`  | claude-code, mistral-vibe (equivalent), codex-cli (equivalent) |
| `claude-opus`    | claude-code, codex-cli (equivalent)                             |
| `claude-fable`   | claude-code, codex-cli (equivalent)                             |
| `mistral-medium` | mistral-vibe                                                    |
| `openai-gpt`     | codex-cli                                                       |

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

Entries within a family are listed newest-first; a family alias (`opus`, `sonnet`, `fable`, `haiku`, `gpt`) or any unrecognized id resolves to the first active entry, so it always means the family's current model.

Valid effort values: `none | off | low | medium | high | xhigh | max | ultracode | ultra`. Different entries support different subsets.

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

The shipped table anchors `gpt-6-sol` → `claude-sonnet-5-5`, `equivalent` at `medium` and `downgrade` at every other effort (and uses `downgrade` for `gpt-6-luna` at `low`): under `allowDowngrade: false` a `claude-sonnet-5-5` phase reaches Codex only at `medium` and otherwise stays on Claude Code, while a `gpt-6-sol` phase always falls back to `claude-sonnet-5-5` because the inverted spoke → hub direction is `equivalent` or an `upgrade`. `claude-opus-5-5` has no Codex spoke, so an Opus 5.5 phase never leaves Claude Code. `gpt-6-astra` → `claude-fable-5-1` is `equivalent`, so it routes under both settings.

## Resolution algorithm

```
resolveModel(request, routing, providerCfg, securityFilter?) → RoutingResolution
```

1. **Derive plan family** from `request.model`: catalog lookup → `requestedModelNormalization` → substring heuristic → default `claude-sonnet`.
2. **Walk `routing.providerPriority`**; for each provider skip it when `providers.json` has `enabled: false` or a caller-supplied `securityFilter` returns `allowed: false`.
3. **Same-family provider**: if the provider serves the plan family, resolve the concrete id and effort directly from the catalog. Relationship is `exact` (id + effort match) or `equivalent` (effort clamped to the entry's supported set).
4. **Cross-family provider**: look up the equivalent via the Claude hub using `equivalentFor`. Skip when `allowDowngrade: false` and the relation is `downgrade` or `no_equivalent`.
5. **Terminal `claude-code` fallback**: if no priority provider resolves, fall back to `claude-code`. Same-family Claude requests resolve natively; spoke requests translate through the hub. Relationship `no_equivalent` on a complete miss.

`resolveModel` is total — it never throws and always returns a `RoutingResolution`.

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

1. Run `uv tool upgrade mistral-vibe` (phax needs Vibe 3.1.3 or later) and `phax agent setup providers --write`. The second command lists `mistral-medium-3.5` (efforts `off` and `high`, the two reasoning levels the Mistral API serves for it), and drops `modelEnvVar` and the old `phax-mistral-medium-3.5-*` ids from an older `providers.json`. It turns `mistral-vibe` on only when it writes `providers.json` for the first time: in an existing file, an entry with `"enabled": false` stays off, so set it to `true` by hand.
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
```
