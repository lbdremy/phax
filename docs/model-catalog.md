# Model catalog decision record

This document backs the contents of `DEFAULT_PROVIDER_CONFIG` and
`DEFAULT_MODEL_ROUTING.equivalence` (`src/domain/routing/defaults.ts`) and the
built-in default models phax uses for its own jobs. `docs/model-routing.md`
explains **how** routing works; this file records **why the catalog says what
it says**: where each id and effort ladder was read from, what the
cross-provider anchors are based on, and the cost basis behind every default.
Update it in the same change that touches the catalog or a default, and append
a row to the refresh log at the bottom.

**State described:** the catalog as it stands after
`docs/plans/2612020810-catalog-refresh-plan.md` landed (§1–§3: the catalog
data and anchors of the 2026-12-01 reading). Every figure in §1–§3 comes from
`docs/research/catalog-reading-2026-12-01.md`; a figure not there is not used.

## 1. Sources of truth

Never add an id or effort from memory. Read it from the provider, then cite it
here.

| Provider        | Ground truth |
| --------------- | ------------ |
| Claude Code     | Claude Code 2.1.332's embedded model table, read from the installed binary (`~/.local/share/claude/versions/2.1.332`), not run. Per id: `family`, the `pricing` tier, the `effort` / `xhigh_effort` / `max_effort` capabilities and the default effort. `latest_per_family` says which id an alias resolves to: fable → `claude-fable-5-2`, opus → `claude-opus-5-5`, sonnet → `claude-sonnet-5-5`, haiku → `claude-haiku-5-5`. `ultracode` is xhigh + dynamic workflows and is refused only when xhigh is not allowed for the model or org. |
| Codex           | The bundled catalog of the installed codex 0.165.0, read from the binary (`/opt/homebrew/Caskroom/codex/0.165.0/bin/codex`, the `"models": [` JSON it embeds), not run and not npm-packed: per slug the efforts, default effort, `visibility`, `upgrade` and `minimal_client_version`. A slug with an `upgrade` pointer is deprecated upstream; a `hide` slug is not catalogued. The account's served set is `~/.codex/models_cache.json`, read for model slugs and visibility only (no credential was read). A real call per level (`codex exec --skip-git-repo-check -s read-only --model <slug> -c model_reasoning_effort="<level>"`, 2026-12-01, codex 0.165.0) is the check of an effort: Codex's header line `reasoning effort: <level>` confirms the level it sent, and an unserved model is refused before any turn. |
| Mistral Vibe    | Vibe 3.1.3; phax passes the model with `--model` and the level with `--thinking`. A real call per level is the check: the API answers HTTP 400 for a level it does not serve. Mistral Large 4's levels come from the real calls of 2026-11-24 (`docs/briefs/mistral-large-4.md`); Mistral's models overview gives `mistral-medium-3.5`'s deprecation. |
| Capability axis | Artificial Analysis Intelligence Index **v5.0.2**, per effort from each model's page (`artificialanalysis.ai/models/<slug>`), read 2026-12-01, places every active Codex spoke and the Claude hub. Its code-writing component **FrontierCode-AA 2.0** (one of the three components of AA's Coding Agent Index v2.1), read 2026-12-01 (Vibe rows) and 2026-12-02 (Claude Code and Codex rows), places Mistral Large 4. The Epoch AI Capabilities Index (**ECI**, `epoch.ai/data/eci_scores.csv`, one score per model, not per effort) is recorded beside Large 4 as documentation. |
| Energy          | No provider publishes per-model energy or carbon figures (checked 2026-09-07: Anthropic and OpenAI disclose aggregate data-centre numbers only; third-party estimates cover older models). Inference energy scales with tokens generated, so **output tokens per task** (AA "verbosity" on the Intelligence Index run) and Claude Code's `effort_cost_index` are the proxy. |

## 2. Catalog entries and where each came from

Efforts are per entry, never per family. Status `active` unless stated.

### claude-code

No Claude effort was confirmed by a real call in this refresh: every id and
effort below is read from Claude Code 2.1.332's embedded table (`effort` /
`xhigh_effort` / `max_effort`), with `ultracode` on every entry that offers
`xhigh`. Every entry stays `active`: 2.1.332's table still lists each one.

| Id                          | Family          | Efforts                                          | Read from                                                                                              | Since                    |
| --------------------------- | --------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------ | ------------------------ |
| `claude-haiku-5-5`          | `claude-haiku`  | `low medium high xhigh max ultracode`            | Claude Code 2.1.332 table: effort / xhigh / max yes, default `medium`, pricing `haiku_55`; `latest_per_family.haiku` | 2026-10-13 refresh; re-read 2026-12-01 |
| `claude-haiku-4-5-20251001` | `claude-haiku`  | `none`                                           | Claude Code 2.1.332 lists it (as `claude-haiku-4-5`, pricing `haiku_45`) with no effort capability, so no ladder. Kept `active` on purpose: it is the only Claude entry offering `none` | initial catalog; kept active 2026-10-13 |
| `claude-sonnet-5-5`         | `claude-sonnet` | `low medium high xhigh max ultracode`            | Claude Code 2.1.332 table: effort / xhigh / max yes, default `medium`, pricing `tier_2_10_cache_read_0_10`; `latest_per_family.sonnet` | 2026-10-05 refresh; re-read 2026-12-01 |
| `claude-sonnet-5`           | `claude-sonnet` | `low medium high xhigh max ultracode`            | Claude Code 2.1.332 table: effort / xhigh / max yes, default `high`, pricing `tier_2_10`. AA v5.0.2 scores none of its variants | `0667c17`; ultracode 2026-09-07 refresh; re-read 2026-12-01 |
| `claude-sonnet-4-6`         | `claude-sonnet` | `low medium high max`                            | Claude Code 2.1.332 table: effort yes, xhigh no, max yes, pricing `tier_3_15`; no xhigh, hence no `ultracode` | initial catalog; re-read 2026-12-01 |
| `claude-opus-5-5`           | `claude-opus`   | `low medium high xhigh max ultracode`            | Claude Code 2.1.332 table: effort / xhigh / max yes, default `medium`, pricing `tier_4_20_cache_read_0_20`; `latest_per_family.opus` | 2026-09-23 refresh; re-read 2026-12-01 |
| `claude-opus-5`             | `claude-opus`   | `low medium high xhigh max ultracode`            | Claude Code 2.1.332 table: effort / xhigh / max yes, default `high`, pricing `tier_5_25`. AA v5.0.2 scores its `max` only (44.16) | 2026-09-07 refresh; re-read 2026-12-01 |
| `claude-opus-4-8`           | `claude-opus`   | `low medium high xhigh max ultracode`            | Claude Code 2.1.332 table: effort / xhigh / max yes, default `high`, pricing `tier_5_25`                | initial catalog; re-read 2026-12-01 |
| `claude-fable-5-2`          | `claude-fable`  | `low medium high xhigh max ultracode`            | Claude Code 2.1.332 table: effort / xhigh / max yes, default `medium`, pricing `tier_8_40_cache_read_0_20`; `latest_per_family.fable` | 2026-12-01 refresh |
| `claude-fable-5-1`          | `claude-fable`  | `low medium high xhigh max ultracode`            | Claude Code 2.1.332 table: effort / xhigh / max yes, default `high`, pricing `tier_10_50_cache_read_0_25` | 2026-09-07 refresh; re-read 2026-12-01 |
| `claude-fable-5`            | `claude-fable`  | `low medium high xhigh max ultracode`            | Claude Code 2.1.332 table: effort / xhigh / max yes, default `high`, pricing `tier_10_50`               | `0667c17`; ultracode 2026-09-07 refresh; re-read 2026-12-01 |

Order inside a family is newest first: `pickActiveEntry` resolves an alias
(`opus`, `sonnet`, `fable`, `haiku`, `gpt`, …) or any id it doesn't recognize
to the first active entry, so the first entry is the family's current model.
`opus` resolves to `claude-opus-5-5`, `sonnet` to `claude-sonnet-5-5`,
`fable` to `claude-fable-5-2` and `haiku` to `claude-haiku-5-5`. Adding a
version means prepending it, never appending.

Haiku 5.5 has no `none` effort, so a `haiku` request at `none` resolves to
`claude-haiku-5-5` at `low` (`equivalent`): `nearestSupportedEffort` clamps to
the nearest effort, ties going to the lower one. The undated `claude-haiku-4-5`
(the id Claude Code's table uses) is not a catalog id, so the heuristic
resolves it to Haiku 5.5 as well. To get Haiku 4.5 at `none`, name
`claude-haiku-4-5-20251001`.

### codex-cli

Rows are newest first, same rule as the Claude families. The last column says
whether a real call of 2026-12-01 confirmed the efforts. Only the three models
this operator's free ChatGPT account serves could be called: the models cache
lists `gpt-6-luna`, `gpt-5.6-terra` and `gpt-5.6-luna` (and hides `gpt-reserve`
and `codex-auto-review`). Every level of every other model is as read, not
confirmed.

| Id              | Efforts                            | Status       | Read from                                                                 | Real call, 2026-12-01 | Since     |
| --------------- | ---------------------------------- | ------------ | ------------------------------------------------------------------------- | --------------------- | --------- |
| `gpt-6.2-sol`   | `low medium high xhigh max ultra`  | `active`     | **Not in codex 0.165.0's bundled catalog** (codex 0.171.0, 2026-11-20, added it). Catalogued on the operator's decision of 2026-12-01: efforts from OpenAI's GPT-6.2 guidance (Low, Medium, High, Extra High, Ultra; no per-model list is published) and AA's variants (low to max); minimal client version not published | not confirmed by a real call: `low` was refused, the account does not serve the model (plans Plus and up) | 2026-12-01 refresh |
| `gpt-6.2-astra` | `low medium high xhigh max ultra`  | `active`     | **Not in codex 0.165.0's bundled catalog**, same as GPT-6.2 Sol: OpenAI's guidance and AA's variants, on the operator's decision of 2026-12-01 | not confirmed by a real call: `low` was refused, the account does not serve the model | 2026-12-01 refresh |
| `gpt-6.1-sol`   | `low medium high xhigh max ultra`  | `active`     | codex 0.165.0 bundled catalog: `visibility: list`, default `low`, `minimal_client_version` 0.153.0, 272,000 context | not confirmed by a real call: `low` was refused, the account does not serve the model | 2026-12-01 refresh |
| `gpt-6.1-terra` | `low medium high xhigh max ultra`  | `active`     | codex 0.165.0 bundled catalog: `visibility: list`, default `low`, `minimal_client_version` 0.153.0, 500,000 context | not confirmed by a real call: the account does not serve the model | 2026-12-01 refresh |
| `gpt-6-sol`     | `low medium high xhigh max ultra`  | `active`     | codex 0.165.0 bundled catalog: `visibility: list`, default `medium`, `minimal_client_version` 0.155.0 | not confirmed by a real call: `low` was refused, the account does not serve the model | 2026-09-23 refresh; re-read 2026-12-01 |
| `gpt-6-luna`    | `low medium high xhigh max`        | `active`     | codex 0.165.0 bundled catalog: `visibility: list`, default `medium`, `minimal_client_version` 0.155.0 | confirmed by a real call on 2026-12-01: `low medium high xhigh max`. It also accepted `ultra`, which its bundled entry does not list: an API leniency, not catalogued | 2026-09-23 refresh; re-read 2026-12-01 |
| `gpt-6-astra`   | `low medium high xhigh max ultra`  | `active`     | codex 0.165.0 bundled catalog: `visibility: list`, default `low`, `minimal_client_version` 0.153.0 | not confirmed by a real call: the account does not serve the model | 2026-09-07 refresh; re-read 2026-12-01 |
| `gpt-5.6-luna`  | `low medium high xhigh max`        | `deprecated` | codex 0.165.0 bundled catalog: `upgrade: gpt-6-luna`, no `retirement_at` | confirmed by a real call on 2026-12-01: `low medium high xhigh max` | `0667c17`; deprecated 2026-09-23 refresh |
| `gpt-5.6-terra` | `low medium high xhigh max ultra`  | `deprecated` | codex 0.165.0 bundled catalog: `upgrade: gpt-6-sol`, no `retirement_at` | confirmed by a real call on 2026-12-01: `low medium high xhigh max ultra` | `0667c17`; deprecated 2026-09-23 refresh |
| `gpt-5.6-sol`   | `low medium high xhigh max ultra`  | `deprecated` | codex 0.165.0 bundled catalog: `upgrade: gpt-6-sol`, no `retirement_at` | not confirmed by a real call: the account does not serve the model | `0667c17`; deprecated 2026-09-23 refresh |
| `gpt-5.5`       | `low medium high xhigh`            | `deprecated` | codex 0.165.0 bundled catalog: `upgrade: gpt-6-sol`, default `medium`, `minimal_client_version` 0.124.0 | not confirmed by a real call: the account does not serve the model | initial; deprecated 2026-12-01 refresh |

**GPT-6.2 departs from the installed-client rule.** The installed codex
0.165.0 does not ship GPT-6.2 Sol or Astra; they are catalogued anyway on the
operator's decision of 2026-12-01. Their two entries rest on vendor
documentation, not on the client phax drives: their efforts are unconfirmed by
a bundled catalog and by a real call, and a level codex 0.171+ does not list
fails its phase loudly.

New since the previous Codex read (codex 0.156.1, 2026-09-23): `gpt-6.1-sol`
and `gpt-6.1-terra`, both listed. `gpt-5.5` now carries `upgrade: gpt-6-sol`,
so it is `deprecated`. No slug is deleted.

Not catalogued on purpose: hidden slugs (`gpt-daybreak-blue-latest`,
`gpt-daybreak-red-latest` and `codex-auto-review` in the bundled catalog,
`gpt-reserve` in the models cache), and, from earlier reads, `gpt-5.4` /
`gpt-5.4-mini` (upstream `upgrade` pointers to Terra / Luna), `gpt-5.6-pro`
and `gpt-5.5-pro` (not in the codex picker).

### mistral-vibe

| Id                   | Family           | Efforts            | Status       | Read from | Real call | Since |
| -------------------- | ---------------- | ------------------ | ------------ | --------- | --------- | ----- |
| `mistral-large-4-0`  | `mistral-large`  | `low medium high`  | `by-name`    | Vibe 3.1.3's default model; Mistral API id `mistral-large-4-0` (alias `mistral-large`, v26.10) | confirmed by real calls on 2026-11-24: `low`, `medium` and `high` served; `xhigh` and `max` refused with HTTP 400. `off` was accepted but Vibe's own table omits it, so it is not catalogued (q-ml4-off) | 2026-12-01 refresh |
| `mistral-medium-3.5` | `mistral-medium` | `off high`         | `deprecated` | Mistral: deprecated since 2026-10-31, retiring 2027-04-30, replaced by Mistral Large 4 | confirmed by real calls on 2026-10-28: `low`, `medium` and `max` refused with HTTP 400 ("supported values: high, none") | 2026-11-18; deprecated 2026-12-01 refresh |

`mistral-large` is listed before `mistral-medium`: it is the line Mistral
replaces Medium with, and the heuristic for an uncatalogued Mistral id picks
it.

**`by-name`.** Mistral Large 4 is reached only by its id: a phase or a
configured job that names `mistral-large-4-0` runs it, natively on Vibe. Hub →
spoke routing skips a `by-name` entry as it skips a `deprecated` one, and an
alias never picks it, so no Claude request reaches Large 4 by equivalence.
Preflight accepts it, and its spoke → hub edges serve its fallback when Vibe
is disabled. Large 4 is the only `by-name` entry.

## 3. Cross-provider anchors

Every spoke edge is stated hub-centric (`spoke id + effort → claude id +
effort + relation`), the relation read from the Claude side: a spoke above its
anchor is an `upgrade`, below it a `downgrade`. `equivalentFor` inverts
`downgrade ↔ upgrade` for spoke → hub lookups. Rules:

- Efforts map straight across; a spoke's `ultra` anchors to its peer's `max`.
- `ultracode` is never an anchor target: it stays Claude-only and is never
  routed cross-provider (`tests/unit/routing/sameFamilyPreservation.test.ts`).
- `equivalent` is used when the two sit within about one index point (here:
  at most 1.00 on the two-decimal figures); otherwise the honest relation is
  stored and `allowDowngrade` decides.
- An active spoke anchors on the Claude entry closest to it on the efforts both
  sides score (the smallest mean gap). An effort AA does not score takes the
  relation measured at its nearest scored effort and is marked **inferred**.
  AA has no `ultra` variant for any model, so every `ultra` edge is inferred
  from `max`.
- Keys are listed newest first, in catalog order. Hub → spoke takes the first
  exact edge in that order, so a Claude entry anchored by several spokes
  reaches the newest one.

**One read.** Every active anchor rests on the AA Intelligence Index v5.0.2,
read 2026-12-01 (v5.0.2: Terminal-Bench 4.1 replaced 4.0 and FrontierCode-AA
2.0 was regraded). Figures from the earlier reads (the 2026-09-07 and
2026-09-23 scales) are not comparable with it; they survive only in the basis
of deprecated spokes.

The Claude hub on that read, low/medium/high/xhigh/max:

- `claude-fable-5-2`: 53.89/56.32/61.87/62.22/64.77.
- `claude-opus-5-5`: 34.75/48.26/51.79/57.52/59.12.
- `claude-sonnet-5-5`: 25.60/30.87/41.48/49.87/54.73.
- `claude-fable-5-1`: 38.68/43.22/47.17/50.04/49.28.
- `claude-haiku-5-5`: 18.62/24.60/29.98/34.59/36.54.
- `claude-opus-5`: `max` only, 44.16.
- Not scored: `claude-fable-5`, `claude-opus-4-8`, `claude-sonnet-5`,
  `claude-sonnet-4-6`. `claude-haiku-4-5-20251001` is scored only on a
  "Reasoning" variant with no effort level (7.43), so it cannot be placed
  straight across.

| Spoke                | Anchor                      | Edges: spoke vs anchor, relation | Basis | Since |
| -------------------- | --------------------------- | -------------------------------- | ----- | ----- |
| `gpt-6.2-sol`        | `claude-opus-5-5`           | low 40.55 vs 34.75 `upgrade`; medium 52.43 vs 48.26 `upgrade`; high 54.84 vs 51.79 `upgrade`; xhigh 55.63 vs 57.52 `downgrade`; max 57.26 vs 59.12 `downgrade`; ultra → max `downgrade` (inferred) | AA Intelligence Index v5.0.2, read 2026-12-01 (reading §3). Mean gap 3.35 to Opus 5.5; Fable 5.1 6.46, Fable 5.2 7.67 | 2026-12-01 refresh |
| `gpt-6.2-astra`      | `claude-fable-5-2`          | low 45.65 vs 53.89 `downgrade`; medium 57.05 vs 56.32 `equivalent`; high 60.29 vs 61.87 `downgrade`; xhigh 61.76 vs 62.22 `equivalent`; max 62.19 vs 64.77 `downgrade`; ultra → max `downgrade` (inferred) | AA Intelligence Index v5.0.2, read 2026-12-01 (reading §3). Mean gap 2.72 to Fable 5.2; Opus 5.5 7.10 | 2026-12-01 refresh |
| `gpt-6.1-sol`        | `claude-opus-5-5`           | low 34.80 vs 34.75 `equivalent`; medium 46.35 vs 48.26 `downgrade`; high 50.28 vs 51.79 `downgrade`; xhigh 52.41 vs 57.52 `downgrade`; max 54.66 vs 59.12 `downgrade`; ultra → max `downgrade` (inferred) | AA Intelligence Index v5.0.2, read 2026-12-01. Mean gap 2.61 to Opus 5.5; Fable 5.1 3.57, Sonnet 5.5 7.22 | 2026-12-01 refresh |
| `gpt-6.1-terra`      | `claude-sonnet-5-5`         | low 29.42 vs 25.60 `upgrade`; medium 38.11 vs 30.87 `upgrade`; high 42.54 vs 41.48 `upgrade`; xhigh 45.25 vs 49.87 `downgrade`; max 51.39 vs 54.73 `downgrade`; ultra → max `downgrade` (inferred) | AA Intelligence Index v5.0.2, read 2026-12-01. Mean gap 4.02 to Sonnet 5.5; Fable 5.1 5.18, Opus 5 (max only) 7.23, Opus 5.5 8.95 | 2026-12-01 refresh |
| `gpt-6-sol`          | `claude-opus-5`             | max 44.10 vs 44.16 `equivalent`; low, medium, high, xhigh `equivalent` (inferred from max); ultra → max `equivalent` (inferred) | AA Intelligence Index v5.0.2, read 2026-12-01: AA scores GPT-6 Sol at `max` only. Closest scored there: Opus 5 (gap 0.06); Fable 5.1 5.18, Haiku 5.5 7.56, Sonnet 5.5 10.63 | 2026-09-23 refresh; re-anchored 2026-12-01 refresh |
| `gpt-6-luna`         | `claude-haiku-5-5`          | low 9.67 vs 18.62 `downgrade`; medium 18.45 vs 24.60 `downgrade`; high 21.48 vs 29.98 `downgrade`; xhigh 23.45 vs 34.59 `downgrade`; max 27.86 vs 36.54 `downgrade` | AA Intelligence Index v5.0.2, read 2026-12-01. Mean gap 8.68 to Haiku 5.5, the closest Claude entry; Sonnet 5.5 20.33 | 2026-09-23 refresh; re-anchored 2026-12-01 refresh |
| `gpt-6-astra`        | `claude-opus-5-5`           | low 43.49 vs 34.75 `upgrade`; medium 51.71 vs 48.26 `upgrade`; high 54.90 vs 51.79 `upgrade`; xhigh 55.36 vs 57.52 `downgrade`; max 56.85 vs 59.12 `downgrade`; ultra → max `downgrade` (inferred) | AA Intelligence Index v5.0.2, read 2026-12-01. Mean gap 3.95 to Opus 5.5; Fable 5.1 6.78, Fable 5.2 7.35 | 2026-09-07 refresh; re-anchored 2026-12-01 refresh |
| `mistral-large-4-0`  | `claude-haiku-5-5`          | low → low `downgrade` (inferred: no FrontierCode row at low); medium → medium `downgrade` (18 vs Haiku 5.5 max 23); high → high `downgrade` (20 vs 23) | FrontierCode-AA 2.0, the code-writing component of AA's Coding Agent Index v2.1 (reading §4): Large 4 high 20, medium 18 against Haiku 5.5 max 23 (Haiku 5.5 has a max row only). Beside it, as documentation: AA Intelligence Index v5.0.2 high 26.12, medium 23.08; Coding Agent Index v2.1 high 40.59, medium 29.61; ECI 154.60 (CI 151.88–157.42). Placed on code writing by q-ml4-code-placement (2026-12-02). `by-name`: edges serve the spoke → hub fallback only | 2026-12-01 refresh |
| `gpt-5.6-luna`       | `claude-sonnet-5`           | `equivalent` at every effort | AA Agentic Index, July 2026: Luna 45.6 vs Sonnet 5 46.7. Spoke deprecated — edge kept for fallback only. | `0667c17` |
| `gpt-5.6-terra`      | `claude-opus-4-8`           | `equivalent` at every effort; ultra → max | AA Agentic Index, July 2026: Terra 47.4 vs Opus 4.8 47.2. Spoke deprecated — edge kept for fallback only. | `0667c17` |
| `gpt-5.6-sol`        | `claude-fable-5`            | `equivalent` at every effort; ultra → max | AA Agentic Index, July 2026: Sol 54.0 vs Fable 5 52.8. Spoke deprecated — edge kept for fallback only. | `0667c17` |
| `gpt-5.5`            | `claude-sonnet-4-6` (low/medium/high), `claude-opus-4-8` medium (xhigh) | `equivalent` | Original spec §12 table. Spoke deprecated 2026-12-01 — edge kept for fallback only. | initial |
| `mistral-medium-3.5` | `claude-haiku-4-5-20251001` none (off), `claude-sonnet-4-6` high (high) | `equivalent` | Kept as set by the 2026-10-28 and 2026-11-18 refreshes (§2), not re-read. The ECI of 2026-12-01 puts it below its high anchor (141.65 against Sonnet 4.6's 152.88). Spoke deprecated — edge kept for fallback only. | 2026-10-28 refresh |

**Deprecated and by-name spokes are one-way.** `hubToSpoke`
(`src/domain/routing/catalog.ts`) skips any spoke whose catalog entry is not
`active`, so a Claude phase is never routed onto a retired provider model nor
onto one reached only by name; `spokeToHub` does not check status, so a phase
that names a deprecated or by-name id falls back to its Claude anchor. (Naming
a deprecated id in a plan is a separate preflight failure; a by-name id
passes.)

**Which Claude entries reach Codex** (hub → spoke, the first exact edge in
table order):

| Claude entry        | Codex spoke     | Relation by effort (low / medium / high / xhigh / max) |
| ------------------- | --------------- | ------------------------------------------------------ |
| `claude-fable-5-2`  | `gpt-6.2-astra` | `downgrade` / `equivalent` / `downgrade` / `equivalent` / `downgrade` |
| `claude-opus-5-5`   | `gpt-6.2-sol`   | `upgrade` / `upgrade` / `upgrade` / `downgrade` / `downgrade` |
| `claude-sonnet-5-5` | `gpt-6.1-terra` | `upgrade` / `upgrade` / `upgrade` / `downgrade` / `downgrade` |
| `claude-opus-5`     | `gpt-6-sol`     | `equivalent` at every effort (inferred below `max`) |
| `claude-haiku-5-5`  | `gpt-6-luna`    | `downgrade` at every effort |

`gpt-6.1-sol` and `gpt-6-astra` also anchor Opus 5.5, but `gpt-6.2-sol` comes
first in table order and takes every Opus 5.5 effort; their edges serve their
own spoke → hub fallback. No Codex route: `claude-fable-5-1` (GPT-6 Astra now
sits closer to Opus 5.5), `claude-sonnet-5` (GPT-6 Luna now anchors Haiku 5.5),
`claude-fable-5`, `claude-opus-4-8`, `claude-sonnet-4-6` and
`claude-haiku-4-5-20251001` (their only spokes are deprecated), and `ultracode`
on every entry.

With `allowDowngrade: false`, only the `equivalent` and `upgrade` edges route:
Opus 5.5 and Sonnet 5.5 at `low`/`medium`/`high`, Fable 5.2 at
`medium`/`xhigh`, and Opus 5 at every effort. The planning skill's default
phase assignment, `claude-sonnet-5-5` at `medium`, reaches Codex as
`gpt-6.1-terra` (`upgrade`) under both settings.

**Haiku 5.5 reaches Codex through GPT-6 Luna.** On v5.0.2 Luna sits closest to
Haiku 5.5, 6 to 11 points below it at every effort, so a Haiku 5.5 phase with
Codex first runs as `gpt-6-luna`, labelled `downgrade`; with `allowDowngrade:
false` it stays on Claude. Luna is the one active Codex model every ChatGPT
account tier serves (the free one included), so it carries the real e2e's
Codex pair (`claude-haiku-5-5` at `medium`). Haiku 5.5 is no longer
Claude-only, as the 2026-10-13 refresh had it.

**No Claude request reaches Vibe.** `mistral-large-4-0` is `by-name` and
`mistral-medium-3.5` is deprecated, and hub → spoke skips both. A Large 4
request whose provider is disabled falls back spoke → hub to
`claude-haiku-5-5` at the same effort, labelled `upgrade`.

## 4. Cost basis and phax's built-in defaults

Per-token prices are Claude Code's embedded `pricing` tiers (equal to
Anthropic's list prices). `effort_cost_index` is Claude Code's relative
token-spend multiplier per effort (`high` = 1). Intelligence Index, cost per
task and output tokens are from the Artificial Analysis model pages for the
max-effort variant (read 2026-09-07). AA's cost-per-task figures come from
different index revisions and are **not comparable across models**; they are
listed for completeness, not used to rank.

`claude-opus-5-5` is the exception: its figure is from the 2026-09-23 read,
after AA **re-scaled** the index (Fable 5.1 at max went from 57 to 53), so it
is not comparable with the 2026-09-07 figures in the rest of the column. On
the 2026-09-23 scale, low/medium/high/xhigh/max: Opus 5.5 42/51/54/56/58,
Fable 5.1 47/49/51/53/53. Claude Code does not publish an
`effort_cost_index` for Opus 5.5 yet; token spend comes from Anthropic's
launch page (<https://www.anthropic.com/claude-opus-5-5>, read 2026-09-23):
~40% lower cost than Opus 5 on typical workloads, and one customer matched
Opus 5's quality in about half the output tokens. These are vendor figures,
not independent measurements.

Sonnet 5.5's figures are from the 2026-10-05 read, on the same scale as
2026-09-23. On that scale, low/medium/high/xhigh/max, with max-effort index
tokens:

- Sonnet 5.5: 36/41/47/52/56, 420M.
- Sonnet 5: 24/28/32/34/38, 370M; AA now lists it deprecated.
- Opus 5.5: 42/51/54/56/58, 260M.
- Fable 5.1: 47/49/51/53/53, 190M.

Claude Code 2.1.289 publishes no `effort_cost_index` for Sonnet 5.5.
Anthropic's announcement (<https://www.anthropic.com/claude-sonnet-5-5>, read
2026-10-05) claims it is 30%+ faster than Sonnet 5 and up to 30% cheaper per
task; these are vendor figures. The announcement also lists breaking API
changes from Sonnet 5, including that forced tool use now errors.

Haiku 5.5's figures are from the 2026-10-13 read, on the same scale as
2026-09-23. Low/medium/high/xhigh/max: 29/34/38/41/43. Tokens and cost: 32M
tokens and $0.02/task at `low`; 97M and $0.08 at `high`; 180M and $0.12 at
`xhigh`; 440M and $0.21 at `max`. For comparison, Sonnet 5.5 at `medium`
scores 41, with 31M tokens and $0.48/task. AA has no score for Haiku 4.5 on
this scale. Claude Code 2.1.296 publishes no `effort_cost_index` for Haiku
5.5. Anthropic's page (<https://www.anthropic.com/claude-haiku-5-5>, read
2026-10-13): released 2026-10-07; $0.10 / $0.50 per million input / output
tokens for prompts up to 100k tokens and $0.50 / $2.50 above, with cache
reads at $0.01 / $0.05; the first Haiku with an adjustable effort setting.
Against Haiku 4.5 it costs around 75% less to run on average, with slightly
more tokens per task from an updated tokenizer. Anthropic says Sonnet 5.5 and
Opus 5.5 remain better choices for complex agentic coding (Terminal-Bench
4.0: Haiku 5.5 39.2%, Sonnet 5.5 70.6%). These are vendor figures.

| Model                       | $/1M in / out | AA Intelligence (max) | AA $/task | Output tokens on index run | effort_cost_index low / medium / high / xhigh / max |
| --------------------------- | ------------- | --------------------- | --------- | -------------------------- | --------------------------------------------------- |
| `claude-haiku-5-5`          | 0.10 / 0.50 (≤100k prompt; 0.50 / 2.50 above; cache read 0.01 / 0.05) | 43 (2026-10-13 scale) | 0.21 (2026-10-13) | 440M (2026-10-13) | not published |
| `claude-haiku-4-5-20251001` | 1 / 5         | —                     | —         | —                          | no ladder                                           |
| `claude-sonnet-4-6`         | 3 / 15        | 29                    | n/a (AA: deprecated) | n/a              | 0.47 / 0.74 / 1 / 2.41 / 5.59                       |
| `claude-sonnet-5-5`         | 2 / 10        | 56 (2026-10-05 scale) | —         | 420M (2026-10-05)          | not published                                       |
| `claude-sonnet-5`           | 2 / 10        | 45 (2026-09-07 scale) | 3.31      | 320M (2026-09-07)          | 0.47 / 0.74 / 1 / 2.41 / 5.59                       |
| `claude-opus-4-8`           | 5 / 25        | 48                    | 2.60      | 130M                       | 0.72 / 0.90 / 1 / 1.65 / 1.88                       |
| `claude-opus-5`             | 5 / 25        | 54                    | 4.21      | 120M                       | 0.67 / 0.76 / 1 / 1.60 / 1.70                       |
| `claude-opus-5-5`           | 4 / 20 (cache read 0.20) | 58 (2026-09-23 scale) | —   | 260M (2026-10-05)          | not published                                       |
| `claude-fable-5`            | 10 / 50       | 53                    | —         | —                          | 0.60 / 0.77 / 1 / 1.74 / 1.91                       |
| `claude-fable-5-1`          | 10 / 50 (cache read 0.25) | 57        | 6.12      | 160M                       | 0.60 / 0.77 / 1 / 1.74 / 1.91                       |

Rule for a default: **the cheapest entry that does the job at least as well
as the current default**, judged on per-token price first, then tokens
generated (the energy proxy), then the index. Efforts change only when the
data says so.

| Job                | Where                                                      | Default                        | Effort   | Justification                                                                                                                                                          | Previous            |
| ------------------ | ---------------------------------------------------------- | ------------------------------ | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| Code review        | `DEFAULT_CODE_REVIEW_MODEL`, `src/schemas/phaxConfig.ts`   | `claude-opus-5-5`              | `high`   | 20% cheaper per token than Opus 5 (4/20 vs 5/25). On the 2026-09-23 index it beats Fable 5.1 from `medium` up (54 vs 51 at `high`); Opus 5 is no longer listed. Fewer tokens too: Anthropic's launch page reports a ~40% cost drop vs Opus 5 on typical workloads and Opus 5 quality in about half the output tokens. Fable 5.1 rejected: 2.5× per token for a lower score at `high`; a customer migration on the launch page cost 51% less on Opus 5.5. Re-checked 2026-10-05, unchanged: Sonnet 5.5 beats Opus 5.5 `high` (54) only at `max` (56), where Sonnet 5's cost index was 5.59× `high`, and it spent 420M index tokens against Opus 5.5's 260M. Re-checked 2026-10-13, unchanged: Haiku 5.5 tops out at 43 (`max`), below Opus 5.5 `high` (54). | `claude-opus-5`     |
| Plan adjustment    | `DEFAULT_MODEL`, `src/cli/commands/adjustPlan.ts`          | `claude-opus-5-5`              | `high`   | Same reasoning as code review. Re-checked 2026-10-05, unchanged: Sonnet 5.5 beats Opus 5.5 `high` (54) only at `max` (56), where Sonnet 5's cost index was 5.59× `high`, and it spent 420M index tokens against Opus 5.5's 260M. Re-checked 2026-10-13, unchanged: Haiku 5.5 tops out at 43 (`max`), below Opus 5.5 `high` (54). | `claude-opus-5`     |
| Decide             | `DEFAULT_DECIDE_MODEL`, `src/schemas/phaxConfig.ts`        | `claude-opus-5-5`              | `high`   | Same reasoning as plan adjustment, the other interactive judgment session. Claude Code only: decide has no interactive launch for Codex or Vibe. `--model` and `--effort` override it; no `phax.json` key. Accepted loss: about twice Sonnet 5.5's per-token price (4/20 vs 2/10) on every decide session. | —                   |
| Compliance review  | `DEFAULT_COMPLIANCE_REVIEW_MODEL`, `src/schemas/phaxConfig.ts` | `claude-sonnet-5-5`        | `medium` | Same $2/$10 per token as Sonnet 5, and 41 vs 28 at `medium` on the 2026-10-05 index. Accepted loss: about 13% more output tokens on the max-effort index run (420M vs 370M); no per-effort figure exists. Opus 5.5 is still 2× per token. Re-checked 2026-10-13, unchanged: Haiku 5.5 reaches the same 41 only at `xhigh`. That is about 4× cheaper per task ($0.12 vs $0.48), but it generates about 6× the tokens (180M vs 31M), the energy proxy, and Anthropic ranks Haiku below Sonnet for agentic work. | `claude-sonnet-5`   |
| Plan extraction    | `DEFAULT_EXTRACT_MODEL`, `src/schemas/phaxConfig.ts`       | `claude-haiku-5-5`             | `low`    | A tenth of Haiku 4.5's per-token price (0.10/0.50 vs 1/5 for prompts up to 100k; still half above 100k) for a newer model. It is the cheapest scored entry: 29 at `low` on the 2026-10-13 index, with 32M tokens and $0.02/task. Accepted loss: slightly more tokens per task from the new tokenizer (a vendor figure). Haiku 4.5 has no score on this scale. | `claude-haiku-4-5-20251001` |
| Planning skill default phase assignment | `PHASE_MODEL_POLICY`, `src/domain/routing/phaseModelPolicy.ts` | `claude-sonnet-5-5` | `medium` | Guidance rendered into the phax-planning skill by `pnpm gen:model-catalog`; phax never applies it to a phase. Chosen after a strong planner's plan carried Sonnet 5.5 (half Opus 5.5's per-token price, 2/10 vs 4/20) and Haiku 5.5. The policy also names `claude-opus-5-5` as the stronger model and `claude-haiku-5-5` as the lighter one. | `claude-opus-5-5` (skill prose) |

Explicit `review.code`, `review.compliance` and `agent.extractPlan` settings
in `phax.json` always win over these defaults. Decide has no `phax.json`
key: only its flags override it.

## 5. Refresh checklist

Run through this each time a provider ships or retires a model:

1. Read the ground truth for each provider (section 1); note the client
   version you read it from. Check `upgrade` pointers and `visibility` for
   retirements; a retired id becomes `status: "deprecated"`, never deleted.
2. Add entries newest-first inside their family (prepend); the first active
   entry is what an alias resolves to. Efforts exactly as read.
3. Anchor every new spoke effort straight across to the closest Claude entry
   on one capability axis; record the numbers and the relation in section 3.
   Keep `ultracode` unanchored.
4. Rebuild the cost table in section 4 and re-apply the default rule to each
   job; record the pick, the previous value and the justification.
5. `pnpm gen:model-catalog` renders the planner's catalog table and the
   phase model policy block, and fails when the policy names a model or effort
   the catalog does not list. If a help string changed, also run
   `pnpm gen:usage-spec` + `pnpm docs:cli`.
6. Update `docs/model-routing.md` if a family or effort value was added, and
   append a row to the refresh log below.

## 6. Refresh log

| Date       | Change                                                                                                                             | Where                                     |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| 2026-07-13 | GPT-5.6 Sol/Terra/Luna, Claude Fable 5, Claude Sonnet 5, `ultra` effort; anchors on AA Agentic Index                              | `0667c17`                                 |
| 2026-09-07 | Claude Fable 5.1, Claude Opus 5, GPT-6 Astra (→ Fable 5.1, `downgrade`); `ultracode` on every xhigh-capable Claude entry; defaults re-pointed on cost (Opus 5, Sonnet 5) | `phax/catalog-fable-5-1-opus-5-gpt-6-astra` |
| 2026-09-23 | Claude Opus 5.5; Claude families newest-first (aliases → current model); GPT-6 Sol → Opus 5.5 (downgrade), GPT-6 Luna → Sonnet 5; GPT-5.6 deprecated; Astra ↔ Fable 5.1 equivalent; review/adjust-plan defaults → Opus 5.5; planning skill recommends Opus 5.5 | `phax/catalog-opus-5-5-gpt-6-sol-and-luna` |
| 2026-10-05 | Claude Sonnet 5.5 (`sonnet` alias → Sonnet 5.5; Sonnet 5 kept active); GPT-6 Sol re-anchored Opus 5.5 → Sonnet 5.5 (`equivalent` at medium, else `downgrade`), Opus 5.5 left with no codex route; compliance default → Sonnet 5.5; planning skill recommends Sonnet 5.5 for mechanical phases | `phax/catalog-sonnet-5-5` |
| 2026-10-13 | Claude Haiku 5.5 (`haiku` alias → Haiku 5.5, `none` clamps to `low`; Haiku 4.5 kept active, still anchors Vibe `off`); no Codex or Vibe anchor moved (Haiku 5.5 considered for GPT-6 Luna, not closer); plan-extraction default → Haiku 5.5 `low`; compliance, code review and plan adjustment re-checked, unchanged | `phax/catalog-haiku-5-5` |
| 2026-10-19 | No catalog change; the planning skill's default phase assignment → Sonnet 5.5 `medium` (was Opus 5.5), stronger Opus 5.5, lighter Haiku 5.5, from `PHASE_MODEL_POLICY`, rendered and drift-checked by `pnpm gen:model-catalog` | `phax/planning-skill-defaults` |
| 2026-10-28 | Mistral Vibe keeps only `phax-mistral-medium-3.5-off` and `-high` (the API refuses low, medium and max reasoning); hub → spoke takes the anchor's nearest-effort edge when no exact one exists, recording `upgrade`/`downgrade` (never for `ultracode`); a providers.json listing a dropped id is refused | `phax/mistral-vibe-3` |
| 2026-11-18 | The `phax-mistral-medium-3.5-*` alias ids are retired: `mistral-medium-3.5` (efforts `off`, `high`) replaces them, and Vibe is driven with `--model`/`--thinking` instead of installed aliases | `phax/vibe-model-and-thinking-level-by-vibe-s-own-flags` |
