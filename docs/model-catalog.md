# Model catalog

This page is the reference of the models phax routes to: the entries of each provider, how Claude entries reach Codex, and the built-in default model of each job. [Model catalog decision record](model-catalog-record.md) holds why the catalog says what it says.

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

**No Claude request reaches Vibe.** `mistral-large-4-0` is `by-name` and
`mistral-medium-3.5` is deprecated, and hub → spoke skips both. A Large 4
request whose provider is disabled falls back spoke → hub to
`claude-haiku-5-5` at the same effort, labelled `upgrade`.

## 4. phax's built-in defaults

| Job                | Where                                                      | Default                        | Effort   | Previous            |
| ------------------ | ---------------------------------------------------------- | ------------------------------ | -------- | ------------------- |
| Code review        | `DEFAULT_CODE_REVIEW_MODEL`, `src/schemas/phaxConfig.ts`   | `claude-opus-5-5`              | `high`   | `claude-opus-5-5` `high` (unchanged) |
| Plan adjustment    | `DEFAULT_MODEL`, `src/cli/definitions/adjustPlan.ts`       | `claude-opus-5-5`              | `high`   | `claude-opus-5-5` `high` (unchanged) |
| Decide             | `DEFAULT_DECIDE_MODEL`, `src/schemas/phaxConfig.ts`        | `claude-opus-5-5`              | `high`   | `claude-opus-5-5` `high` (unchanged) |
| Decide verdicts    | `DEFAULT_VERDICTS_MODEL`, `src/schemas/phaxConfig.ts`      | `claude-sonnet-5-5`            | `medium` | `claude-sonnet-5-5` `medium` (unchanged) |
| Compliance review  | `DEFAULT_COMPLIANCE_REVIEW_MODEL`, `src/schemas/phaxConfig.ts` | `claude-sonnet-5-5`        | `medium` | `claude-sonnet-5-5` `medium` (unchanged) |
| Headless authoring | `DEFAULT_AUTHORING_MODEL`, `DEFAULT_AUTHORING_EFFORT`, `src/schemas/phaxConfig.ts` | `claude-opus-5-5` | `high` | `claude-opus-5-5` `high` (unchanged) |
| Plan extraction    | `DEFAULT_EXTRACT_MODEL`, `src/schemas/phaxConfig.ts`       | `claude-haiku-5-5`             | `low`    | `claude-haiku-5-5` `low` (unchanged) |
| Planning skill default phase assignment | `PHASE_MODEL_POLICY`, `src/domain/routing/phaseModelPolicy.ts` | `claude-sonnet-5-5` | `medium` | `claude-sonnet-5-5` `medium` (unchanged) |

Explicit `review.code`, `review.compliance`, `authoring.spec`,
`authoring.plan` and `agent.extractPlan` settings in `phax.json` always win
over these defaults. Decide and its verdicts have no `phax.json` key: only
their flags override them.

