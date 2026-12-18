Write the phax spec `mistral-5`: catalog Mistral 5 Flash and Mistral 5 Nano for Mistral Vibe, reached only by
name, each in a model family of its own.

## Why

The operator, 2026-12-18. Mistral released Mistral 5 Flash and Mistral 5 Nano on 2026-12-17, in public preview
(mistral.ai/news/mistral-5). Flash is strong for its price, but well below today's Claude models: on Artificial
Analysis's Progression Index, Flash at `max` stands where Claude Fable 5 stood when it came out, below the current
Sonnet, Opus and Fable. Nano is the cheap end of the line; Mistral compares it to Claude Haiku 5.5. A phase or a job
that wants one should name it; no Claude request should reach either by equivalence. Today naming either fails the
run-start preflight, because the catalog does not list them.

## What was checked (2026-12-18, real calls)

- **Ids.** Mistral's API serves `mistral-5-flash` and `mistral-5-nano`. Vibe 3.2.1's model catalog (downloaded into
  `VIBE_HOME/model_catalog_cache.json`) lists them as `mistral-5-0-flash` (aliases `mistral-5-flash`,
  `mistral-flash-5-0`) and `mistral-5-0-nano`, labelled "(Preview)", not `recommended`, with a 1M-token context.
  `vibe --model mistral-5-flash` runs a session whose `active_model` is `mistral-5-0-flash`. The catalog ids follow
  Vibe's, as `mistral-large-4-0` does.
- **Levels.** For both models the API serves `reasoning_effort` `low`, `high` and `max`, and refuses `none`, `medium`
  and `xhigh` with HTTP 400 ("supported values: low, high, max"). Vibe's catalog lists the same three
  (`parameters.reasoning`), and `vibe --thinking low|high|max` runs each.
- **Prices** (Mistral, preview, per million tokens): Flash $0.21 in, $0.025 cached, $0.60 out; Nano $0.105 in,
  $0.0125 cached, $0.30 out.

## The direction (the operator's, 2026-12-18)

1. **`by-name`, both.** Like Mistral Large 4: hub → spoke routing skips them, an alias never picks them, preflight
   accepts them, and a phase or job that names one runs it on Vibe.
2. **A family each: `mistral-flash` and `mistral-nano`.** A phase's `model-resolution.json` names the family it ran,
   and a family stands for one line of models (explicit per-variant enums, not a permissive superset). Putting them
   under `mistral-large` was rejected: a Flash phase would be recorded as Large.

## What phax has today, to read first

- `src/domain/routing/defaults.ts`: the `mistral-vibe` families, `mistral-large-4-0`'s `by-name` entry and its
  spoke → hub edges (to `claude-haiku-5-5`, `downgrade`), and the comments that record where each fact was read.
- `src/domain/routing/types.ts`, `src/schemas/modelResolution.ts` and `src/schemas/modelRouting.ts`: the family
  literals. `model-resolution` is a stamped persisted format with a frozen history
  (`src/schemas/history/model-resolution/`); a new literal is a new release of the format.
- The `guard-lifts` skill: a format change trips the protected guards (the schemas closure, the bridge-only decoders,
  every map keyed by format id); lift them before the run and restore them after the merge.
- `docs/model-catalog.md`: the catalog record (the per-provider table, sources, real calls, the anchors, the refresh
  log), updated in the same change as any catalog edit.
- The catalog-refresh spec (`docs/specs/archive/2612011048-catalog-refresh.md`) for how Large 4 was added, and
  `tests/unit/routing/vibeModelCatalog.test.ts` for the catalog's tests.
- `tests/e2e/vibeSecure.test.ts`: the "model and level" direct cases check that a session at each catalogued level
  of `mistral-large-4-0` reports the model and level phax set.

## What the spec must cover

- **The entries**: ids, families, efforts, status, and the comment recording the real calls.
- **The fallback edges**: what a Flash or Nano request falls back to when Vibe is disabled (spoke → hub), per effort,
  with its relation. The operator's reading above is the anchor: Flash `max` at Fable 5's level when it came out;
  Nano compared by Mistral to Haiku 5.5.
- **The formats**: the new release of `model-resolution` and `model-routing` that admits the two families, the frozen
  modules, the schema snapshots, `docs/upgrading.md`.
- **The family heuristic**: a Mistral id that is not in the catalog picks `mistral-large` today; whether that stays.
- **The generated tables**: the planning skill's model catalog (`pnpm gen:model-catalog`) and the docs.
- **The proof**: a real-CLI case per model that a session at each of `low`, `high` and `max` reports the model and
  level phax set, beside Large 4's (needs MISTRAL_API_KEY).
- **Costs**: whether the cost ledger and `phax plans estimate` know Vibe prices at all, and if not, that they stay
  out of scope.

## Open questions

- **The fallback anchors**, per effort and per model (above).
- **Preview status.** Mistral may change or withdraw a preview model; whether `by-name` is enough, or the catalog
  records that it is a preview.
- **Defaults.** No built-in job default moves to either model (they are reached by name only); the spec says so.

## Out of scope

- Hub → spoke routing to either model (no equivalence, by the operator's decision).
- The other publishers' models in Vibe's catalog (`deepseek-v4-1-flash-1017`, `zai-glm-5-3`, `zai-glm-5-3-flash`).
- Retiring `mistral-medium-3.5` (deprecated, retiring 2027-04-30).
