# Model catalog

This page is the reference for the models that phax routes to. It lists the entries of each provider, how Claude entries reach Codex, and the built-in default model of each job. The [Model catalog decision record](model-catalog-record.md) says why the catalog says what it says.

## 2. Catalog entries and where each came from

Efforts are set per entry, never per family. An entry's status is `active` unless the table states another one.

### claude-code

Claude Code 2.1.355 holds its model table as bytecode, so the two 5.6 rows rest on real calls of 2026-12-22 instead of a table. Every other row keeps the reading of 2026-12-01, taken from the table that Claude Code 2.1.332 embeds, in its `effort`, `xhigh_effort` and `max_effort` fields. Every entry that offers `xhigh` also has `ultracode`. Every entry stays `active`: Claude Code answered on both 5.6 ids, and the table of 2.1.332 still lists each of the others.

| Id                          | Family          | Efforts                                          | Read from                                                                                              | Since                    |
| --------------------------- | --------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------ | ------------------------ |
| `claude-haiku-5-5`          | `claude-haiku`  | `low medium high xhigh max ultracode`            | Claude Code 2.1.332 table: effort / xhigh / max yes, default `medium`, pricing `haiku_55`; `latest_per_family.haiku` | 2026-10-13 refresh; re-read 2026-12-01 |
| `claude-haiku-4-5-20251001` | `claude-haiku`  | `none`                                           | Claude Code 2.1.332 lists it (as `claude-haiku-4-5`, pricing `haiku_45`) with no effort capability, so no ladder. Kept `active` on purpose: it is the only Claude entry offering `none` | initial catalog; kept active 2026-10-13 |
| `claude-sonnet-5-6`         | `claude-sonnet` | `low medium high xhigh max ultracode`            | Real Claude Code 2.1.355 calls on 2026-12-22, `claude -p --model <id> --effort <level> --output-format json`: each of `low`, `medium`, `high`, `xhigh` and `max` exited 0, answered OK and had `modelUsage` keyed on the id. `ultracode` is listed because the rule puts it wherever `xhigh` is (it was tried on Opus 5.6 only). `costUSD` matched `tier_2_10_cache_read_0_10`. Context 1,000,000, max output 128,000. Released 2026-12-21, no dated variant. First Claude Code version that knows the id: 2.1.354 | 2026-12-22 refresh |
| `claude-sonnet-5-5`         | `claude-sonnet` | `low medium high xhigh max ultracode`            | Claude Code 2.1.332 table: effort / xhigh / max yes, default `medium`, pricing `tier_2_10_cache_read_0_10`. Kept `active` on purpose: Anthropic lists it as Active, retiring not sooner than 2027-09-28, and only AA marks it deprecated (reading 2026-12-22 §2) | 2026-10-05 refresh; re-read 2026-12-01 |
| `claude-sonnet-5`           | `claude-sonnet` | `low medium high xhigh max ultracode`            | Claude Code 2.1.332 table: effort / xhigh / max yes, default `high`, pricing `tier_2_10`. AA v5.0.2 scores none of its variants | `0667c17`; ultracode 2026-09-07 refresh; re-read 2026-12-01 |
| `claude-sonnet-4-6`         | `claude-sonnet` | `low medium high max`                            | Claude Code 2.1.332 table: effort yes, xhigh no, max yes, pricing `tier_3_15`; no xhigh, hence no `ultracode` | initial catalog; re-read 2026-12-01 |
| `claude-opus-5-6`           | `claude-opus`   | `low medium high xhigh max ultracode`            | Real Claude Code 2.1.355 calls on 2026-12-22, `claude -p --model <id> --effort <level> --output-format json`: each of `low`, `medium`, `high`, `xhigh` and `max` exited 0, answered OK and had `modelUsage` keyed on the id. `ultracode` also exited 0 with no warning, and it is listed because the rule puts it wherever `xhigh` is. `costUSD` matched `tier_4_20_cache_read_0_20`. Context 1,000,000, max output 128,000. Released 2026-12-21, no dated variant. First Claude Code version that knows the id: 2.1.354 | 2026-12-22 refresh |
| `claude-opus-5-5`           | `claude-opus`   | `low medium high xhigh max ultracode`            | Claude Code 2.1.332 table: effort / xhigh / max yes, default `medium`, pricing `tier_4_20_cache_read_0_20`. Kept `active` on purpose: Anthropic lists it as Active, retiring not sooner than 2027-09-22, and only AA marks it deprecated (reading 2026-12-22 §2) | 2026-09-23 refresh; re-read 2026-12-01 |
| `claude-opus-5`             | `claude-opus`   | `low medium high xhigh max ultracode`            | Claude Code 2.1.332 table: effort / xhigh / max yes, default `high`, pricing `tier_5_25`. AA v5.0.2 scores its `max` only (44.16) | 2026-09-07 refresh; re-read 2026-12-01 |
| `claude-opus-4-8`           | `claude-opus`   | `low medium high xhigh max ultracode`            | Claude Code 2.1.332 table: effort / xhigh / max yes, default `high`, pricing `tier_5_25`                | initial catalog; re-read 2026-12-01 |
| `claude-fable-5-2`          | `claude-fable`  | `low medium high xhigh max ultracode`            | Claude Code 2.1.332 table: effort / xhigh / max yes, default `medium`, pricing `tier_8_40_cache_read_0_20`; `latest_per_family.fable` | 2026-12-01 refresh |
| `claude-fable-5-1`          | `claude-fable`  | `low medium high xhigh max ultracode`            | Claude Code 2.1.332 table: effort / xhigh / max yes, default `high`, pricing `tier_10_50_cache_read_0_25` | 2026-09-07 refresh; re-read 2026-12-01 |
| `claude-fable-5`            | `claude-fable`  | `low medium high xhigh max ultracode`            | Claude Code 2.1.332 table: effort / xhigh / max yes, default `high`, pricing `tier_10_50`               | `0667c17`; ultracode 2026-09-07 refresh; re-read 2026-12-01 |

Inside a family, the entries are ordered newest first. `pickActiveEntry` resolves an alias such as `opus`, `sonnet`, `fable`, `haiku` or `gpt` to the first active entry of its family. It does the same for any id that it does not recognize. So the first entry is the family's current model. `opus` resolves to `claude-opus-5-6` and `sonnet` to `claude-sonnet-5-6`, as the alias calls of reading 2026-12-22 §1 show for Claude Code 2.1.355. `fable` to `claude-fable-5-2` and `haiku` to `claude-haiku-5-5`. To add a version, prepend it, and never append it.

Haiku 5.5 has no `none` effort. So a `haiku` request at `none` resolves to `claude-haiku-5-5` at `low`, and the relation is `equivalent`. That is because `nearestSupportedEffort` clamps to the nearest effort, and a tie goes to the lower one. Claude Code's table uses the undated id `claude-haiku-4-5`, which is not a catalog id, so the heuristic resolves it to Haiku 5.5 as well. To get Haiku 4.5 at `none`, name `claude-haiku-4-5-20251001`.

### codex-cli

The rows are ordered newest first, by the same rule as the Claude families. The `Real call, 2026-12-01` column says whether a real call of 2026-12-01 confirmed the efforts. Only the three models that the operator's free ChatGPT account serves could be called. The models cache lists them as `gpt-6-luna`, `gpt-5.6-terra` and `gpt-5.6-luna`, and it hides `gpt-reserve` and `codex-auto-review`. Every level of every other model is as read, not confirmed.

| Id              | Efforts                            | Status       | Read from                                                                 | Real call, 2026-12-01 | Since     |
| --------------- | ---------------------------------- | ------------ | ------------------------------------------------------------------------- | --------------------- | --------- |
| `gpt-6.3-astra` | `low medium high xhigh max ultra`  | `active`     | **Not in the installed codex 0.172.0.** Read from codex 0.179.0's bundled catalog, from the npm package, not run (reading of 2026-12-22 §5): `visibility: list`, default `low`, minimal client 0.177.0, 272,000 context (max 872,000). Its `persistent` effort is not catalogued: no AA score places it and no other entry offers it | not confirmed by a real call: the installed codex 0.172.0 does not ship the model | 2026-12-22 refresh |
| `gpt-6.2-sol`   | `low medium high xhigh max ultra`  | `active`     | **Not in codex 0.165.0's bundled catalog** (codex 0.171.0, 2026-11-20, added it). Catalogued on the operator's decision of 2026-12-01: efforts from OpenAI's GPT-6.2 guidance (Low, Medium, High, Extra High, Ultra; no per-model list is published) and AA's variants (low to max); minimal client version not published | not confirmed by a real call: `low` was refused, the account does not serve the model (plans Plus and up) | 2026-12-01 refresh |
| `gpt-6.2-astra` | `low medium high xhigh max ultra`  | `active`     | **Not in codex 0.165.0's bundled catalog**, same as GPT-6.2 Sol: OpenAI's guidance and AA's variants, on the operator's decision of 2026-12-01. Codex 0.179.0 still lists it with no `upgrade`, while AA marks it deprecated (`deprecatedTo: gpt-6-3-astra`) and gives it no v5.1 score. It stays `active` | not confirmed by a real call: `low` was refused, the account does not serve the model | 2026-12-01 refresh |
| `gpt-6.1-sol`   | `low medium high xhigh max ultra`  | `active`     | codex 0.165.0 bundled catalog: `visibility: list`, default `low`, `minimal_client_version` 0.153.0, 272,000 context | not confirmed by a real call: `low` was refused, the account does not serve the model | 2026-12-01 refresh |
| `gpt-6.1-terra` | `low medium high xhigh max ultra`  | `active`     | codex 0.165.0 bundled catalog: `visibility: list`, default `low`, `minimal_client_version` 0.153.0, 500,000 context | not confirmed by a real call: the account does not serve the model | 2026-12-01 refresh |
| `gpt-6-sol`     | `low medium high xhigh max ultra`  | `active`     | codex 0.165.0 bundled catalog: `visibility: list`, default `medium`, `minimal_client_version` 0.155.0 | not confirmed by a real call: `low` was refused, the account does not serve the model | 2026-09-23 refresh; re-read 2026-12-01 |
| `gpt-6-luna`    | `low medium high xhigh max`        | `active`     | codex 0.165.0 bundled catalog: `visibility: list`, default `medium`, `minimal_client_version` 0.155.0 | confirmed by a real call on 2026-12-01: `low medium high xhigh max`. It also accepted `ultra`, which its bundled entry does not list: an API leniency, not catalogued | 2026-09-23 refresh; re-read 2026-12-01 |
| `gpt-6-astra`   | `low medium high xhigh max ultra`  | `active`     | codex 0.165.0 bundled catalog: `visibility: list`, default `low`, `minimal_client_version` 0.153.0 | not confirmed by a real call: the account does not serve the model | 2026-09-07 refresh; re-read 2026-12-01 |
| `gpt-5.6-luna`  | `low medium high xhigh max`        | `deprecated` | codex 0.165.0 bundled catalog: `upgrade: gpt-6-luna`, no `retirement_at` | confirmed by a real call on 2026-12-01: `low medium high xhigh max` | `0667c17`; deprecated 2026-09-23 refresh |
| `gpt-5.6-terra` | `low medium high xhigh max ultra`  | `deprecated` | codex 0.165.0 bundled catalog: `upgrade: gpt-6-sol`, no `retirement_at` | confirmed by a real call on 2026-12-01: `low medium high xhigh max ultra` | `0667c17`; deprecated 2026-09-23 refresh |
| `gpt-5.6-sol`   | `low medium high xhigh max ultra`  | `deprecated` | codex 0.165.0 bundled catalog: `upgrade: gpt-6-sol`, no `retirement_at` | not confirmed by a real call: the account does not serve the model | `0667c17`; deprecated 2026-09-23 refresh |
| `gpt-5.5`       | `low medium high xhigh`            | `deprecated` | codex 0.165.0 bundled catalog: `upgrade: gpt-6-sol`, default `medium`, `minimal_client_version` 0.124.0 | not confirmed by a real call: the account does not serve the model | initial; deprecated 2026-12-01 refresh |

**GPT-6.2 and GPT-6.3 depart from the installed-client rule.** The installed codex does not ship GPT-6.2 Sol, GPT-6.2 Astra or GPT-6.3 Astra, but they are catalogued anyway. GPT-6.2 Sol and Astra are catalogued on the operator's decision of 2026-12-01, and rest on the vendor's documentation. GPT-6.3 Astra is catalogued on the operator's decision of 2026-12-22, and rests on codex 0.179.0's bundled catalog, which was read from the npm package and not run. Its minimal client is 0.177.0. No real call confirms the efforts of any of the three. When a phase asks for a level that the installed codex does not list, or runs on a codex older than 0.177.0 for GPT-6.3 Astra, that phase fails loudly.

The previous Codex read was of codex 0.156.1, on 2026-09-23. Since then, `gpt-6.1-sol` and `gpt-6.1-terra` are new, and both are listed. `gpt-5.5` now carries `upgrade: gpt-6-sol`, so it is `deprecated`. No slug is deleted.

Some slugs are left out of the catalog on purpose:

- The hidden slugs. The bundled catalog hides `gpt-daybreak-blue-latest`, `gpt-daybreak-red-latest` and `codex-auto-review`, and the models cache hides `gpt-reserve`.
- From earlier reads, `gpt-5.4` and `gpt-5.4-mini`, which upstream points to Terra and Luna with `upgrade`.
- From earlier reads too, `gpt-5.6-pro` and `gpt-5.5-pro`, which are not in the codex picker.

### mistral-vibe

| Id                   | Family           | Efforts            | Status       | Read from | Real call | Since |
| -------------------- | ---------------- | ------------------ | ------------ | --------- | --------- | ----- |
| `mistral-5-0-flash`  | `mistral-flash`  | `low high max`     | `active`     | Vibe 3.2.1's catalog id `mistral-5-0-flash` (Mistral API id `mistral-5-flash`), labelled "(Preview)" and not recommended, with a 1M context | confirmed by real calls on 2026-12-18: `low`, `high` and `max` served; `none`, `medium` and `xhigh` refused with HTTP 400 | 2026-12-18 refresh |
| `mistral-5-0-nano`   | `mistral-nano`   | `low high max`     | `by-name`    | Vibe 3.2.1's catalog id `mistral-5-0-nano` (Mistral API id `mistral-5-nano`), labelled "(Preview)" and not recommended, with a 1M context | confirmed by real calls on 2026-12-18: `low`, `high` and `max` served; `none`, `medium` and `xhigh` refused with HTTP 400 | 2026-12-18 refresh |
| `mistral-large-4-0`  | `mistral-large`  | `low medium high`  | `by-name`    | Vibe 3.1.3's default model; Mistral API id `mistral-large-4-0` (alias `mistral-large`, v26.10) | confirmed by real calls on 2026-11-24: `low`, `medium` and `high` served; `xhigh` and `max` refused with HTTP 400. `off` was accepted but Vibe's own table omits it, so it is not catalogued (q-ml4-off) | 2026-12-01 refresh |
| `mistral-medium-3.5` | `mistral-medium` | `off high`         | `deprecated` | Mistral: deprecated since 2026-10-31, retiring 2027-04-30, replaced by Mistral Large 4 | confirmed by real calls on 2026-10-28: `low`, `medium` and `max` refused with HTTP 400 ("supported values: high, none") | 2026-11-18; deprecated 2026-12-01 refresh |

Mistral 5 Flash and Nano are listed first, as Mistral's newest line; `mistral-large` is listed next, before `mistral-medium`, because it is the line Mistral replaces Medium with. An id that is not in the catalog and contains `mistral` is no longer picked up by a heuristic: it is refused outright, naming the catalogued Mistral ids (see [Refusals](model-routing.md#refusals)).

**`by-name`.** Mistral Large 4 and Mistral 5 Nano are reached only by their id. A phase or a configured job that names `mistral-large-4-0` or `mistral-5-0-nano` runs it, natively on Vibe. Hub → spoke routing skips a `by-name` entry, as it skips a `deprecated` one, and an alias never picks it. So no Claude request reaches Large 4 or Nano by equivalence. Preflight accepts each entry, and when Vibe is disabled, its spoke → hub edges serve its fallback. Large 4 and Nano are the catalog's only `by-name` entries.

## 3. Cross-provider anchors

**Which Claude entries reach Codex.** Routing goes hub → spoke, and it takes the first exact edge in table order:

| Claude entry        | Codex spoke     | Relation by effort (low / medium / high / xhigh / max) |
| ------------------- | --------------- | ------------------------------------------------------ |
| `claude-fable-5-2`  | `gpt-6.3-astra` | `downgrade` / `equivalent` / `equivalent` / `equivalent` / `equivalent` |
| `claude-opus-5-5`   | `gpt-6.2-sol`   | `upgrade` / `upgrade` / `upgrade` / `downgrade` / `downgrade` |
| `claude-sonnet-5-5` | `gpt-6.1-terra` | `upgrade` / `upgrade` / `equivalent` / `downgrade` / `downgrade` |
| `claude-opus-5`     | `gpt-6-sol`     | `equivalent` at every effort (inferred below `max`) |
| `claude-haiku-5-5`  | `gpt-6-luna`    | `downgrade` at every effort |

`gpt-6.1-sol` and `gpt-6-astra` also anchor Opus 5.5. However, `gpt-6.2-sol` comes first in table order, so it takes every effort of Opus 5.5, and the edges of the other two serve their own spoke → hub fallback. In the same way, `gpt-6.2-astra` also anchors Fable 5.2, but `gpt-6.3-astra` comes first, so the edges of `gpt-6.2-astra` now serve its own spoke → hub fallback only.

These have no Codex route:

- `claude-opus-5-6` and `claude-sonnet-5-6`. No Codex spoke anchors them: GPT-6.3 Astra sits 3 to 5 points under Opus 5.6 from `medium` up and 20 points under it at `low`, so it was anchored on Fable 5.2.
- `claude-fable-5-1`, because GPT-6 Astra now sits closer to Opus 5.5.
- `claude-sonnet-5`, because GPT-6 Luna now anchors Haiku 5.5.
- `claude-fable-5`, `claude-opus-4-8`, `claude-sonnet-4-6` and `claude-haiku-4-5-20251001`, because their only spokes are deprecated.
- `ultracode`, on every entry.

With `allowDowngrade: false`, only the `equivalent` and `upgrade` edges route. That leaves Opus 5.5 and Sonnet 5.5 at `low`, `medium` and `high`, Fable 5.2 at `medium`, `high`, `xhigh` and `max`, and Opus 5 at every effort. Sonnet 5.5 at `high` routes as `equivalent` since the v5.1 re-read. The planning skill's default phase assignment is `claude-sonnet-5-5` at `medium`. Under both settings, it reaches Codex as `gpt-6.1-terra`, with the relation `upgrade`.

**`claude-sonnet-5-5` reaches Flash, and no other Claude request reaches Vibe.** `mistral-5-0-flash` is `active`, and it is anchored on `claude-sonnet-5-5` at `low`, `high` and `max` as a `downgrade`. Hub → spoke takes only an exact edge, so a Sonnet 5.5 request at `medium` or `xhigh` never reaches Flash. When `mistral-vibe` precedes `claude-code` in priority, as in the default order, and `allowDowngrade` is true, a Sonnet 5.5 phase at `low`, `high` or `max` runs on Flash. In every other case the phase goes to the next provider in priority that has a route for it. That provider is Codex, running `gpt-6.1-terra`, when `codex-cli` is enabled and ahead of `claude-code` and `allowDowngrade` lets its edge route, as the paragraph above describes. Otherwise it is Claude Code. The planning skill's default phase assignment, `claude-sonnet-5-5` at `medium`, has no Flash edge, so its route does not change: it reaches `gpt-6.1-terra` when `codex-cli` is enabled, and Claude Code when it is not. `mistral-5-0-nano` and `mistral-large-4-0` are `by-name`, and `mistral-medium-3.5` is deprecated. Hub → spoke skips all three, so no other Claude request reaches Vibe. When the provider of a Large 4 or a Nano request is disabled, the request falls back spoke → hub to its Claude anchor at the same effort, labelled `upgrade`.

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

An explicit `review.code`, `review.compliance`, `authoring.spec`, `authoring.plan` or `agent.extractPlan` setting in `phax.json` always wins over these defaults. Decide and its verdicts have no `phax.json` key, so only their flags override them.

