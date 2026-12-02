# Catalog reading, 2026-12-01

The facts the `catalog-refresh` spec (`docs/specs/2612011048-catalog-refresh.md`, §10) asks the plan to obtain, read on one date by the operator's session before the run, because a phase cannot read the web or the installed clients. Every phase of the catalog-refresh plan takes its figures from here; a figure not here is not used.

## 1. The installed clients

### codex 0.165.0, its bundled catalog

Read from the installed binary (`/opt/homebrew/Caskroom/codex/0.165.0/bin/codex`, the `"models": [` JSON it embeds), not run.

| Slug | Visibility | Efforts | Default | Upgrade to | Min. client | Context |
| --- | --- | --- | --- | --- | --- | --- |
| `gpt-6-astra` | list | low, medium, high, xhigh, max, ultra | low | — | 0.153.0 | 272,000 |
| `gpt-6.1-sol` | list | low, medium, high, xhigh, max, ultra | low | — | 0.153.0 | 272,000 |
| `gpt-6.1-terra` | list | low, medium, high, xhigh, max, ultra | low | — | 0.153.0 | 500,000 |
| `gpt-6-sol` | list | low, medium, high, xhigh, max, ultra | medium | — | 0.155.0 | 272,000 |
| `gpt-6-luna` | list | low, medium, high, xhigh, max | medium | — | 0.155.0 | 272,000 |
| `gpt-5.6-sol` | list | low, medium, high, xhigh, max, ultra | low | gpt-6-sol | 0.144.0 | 272,000 |
| `gpt-5.6-terra` | list | low, medium, high, xhigh, max, ultra | medium | gpt-6-sol | 0.144.0 | 272,000 |
| `gpt-5.6-luna` | list | low, medium, high, xhigh, max | medium | gpt-6-luna | 0.144.0 | 272,000 |
| `gpt-daybreak-blue-latest` | hide | low, medium, high, xhigh, max, ultra | low | — | 0.142.2 | 272,000 |
| `gpt-daybreak-red-latest` | hide | low, medium, high, xhigh, max, ultra | medium | — | 0.142.2 | 372,000 |
| `gpt-5.5` | list | low, medium, high, xhigh | medium | gpt-6-sol | 0.124.0 | 272,000 |
| `codex-auto-review` | hide | low, medium, high, xhigh, max | medium | — | 0.98.0 | 272,000 |

New since the catalog's last Codex read (codex 0.156.1, 2026-09-23): `gpt-6.1-sol` and `gpt-6.1-terra`, both listed. `gpt-daybreak-*` and `codex-auto-review` are hidden. No `retirement_at` is set on any upgrade.

### The models this operator's account serves

From `~/.codex/models_cache.json` (model slugs and visibility only; no credential was read): `gpt-6-luna`, `gpt-5.6-terra` and `gpt-5.6-luna` are listed; `gpt-reserve` and `codex-auto-review` are hidden. The account is a free ChatGPT account.

### Real Codex calls, one per level

`codex exec --skip-git-repo-check -s read-only --model <slug> -c model_reasoning_effort="<level>" "Reply with the single word OK."`, in an empty folder, 2026-12-01, codex 0.165.0. Codex's own header line `reasoning effort: <level>` confirmed the level it sent.

| Model | Level | Exit | Answer |
| --- | --- | --- | --- |
| `gpt-6-luna` | low | 0 | OK |
| `gpt-6-luna` | medium | 0 | OK |
| `gpt-6-luna` | high | 0 | OK |
| `gpt-6-luna` | xhigh | 0 | OK |
| `gpt-6-luna` | max | 0 | OK |
| `gpt-5.6-terra` | low | 0 | OK |
| `gpt-5.6-terra` | medium | 0 | OK |
| `gpt-5.6-terra` | high | 0 | OK |
| `gpt-5.6-terra` | xhigh | 0 | OK |
| `gpt-5.6-terra` | max | 0 | OK |
| `gpt-5.6-terra` | ultra | 0 | OK |
| `gpt-5.6-luna` | low | 0 | OK |
| `gpt-5.6-luna` | medium | 0 | OK |
| `gpt-5.6-luna` | high | 0 | OK |
| `gpt-5.6-luna` | xhigh | 0 | OK |
| `gpt-5.6-luna` | max | 0 | OK |
| `gpt-6-sol` | low | 1 | ERROR: The 'gpt-6-sol' model is not supported when using Codex with a ChatGPT account. |
| `gpt-6.1-sol` | low | 1 | ERROR: The 'gpt-6.1-sol' model is not supported when using Codex with a ChatGPT account. |
| `gpt-6-luna` | ultra | 0 | OK |

Reading:

- Every level the bundled catalog lists for the three served models is accepted.
- `gpt-6-luna` also accepted `ultra`, which its bundled entry does not list: an API leniency, like Mistral Large 4's `off`; the catalog follows the publisher's list.
- An unserved model is refused before any turn with exactly `ERROR: The '<model>' model is not supported when using Codex with a ChatGPT account.` (exit 1): the text phax's clear refusal recognises.
- The levels of the unserved models (`gpt-6-astra`, `gpt-6.1-sol`, `gpt-6.1-terra`, `gpt-6-sol`, `gpt-5.6-sol`, `gpt-5.5`) are as read from the bundled catalog only (q-codex-uncalled-efforts).

### Claude Code 2.1.332, its embedded model table

Read from the installed binary (`~/.local/share/claude/versions/2.1.332`), not run. `latest_per_family`: fable → `claude-fable-5-2`, opus → `claude-opus-5-5`, sonnet → `claude-sonnet-5-5`, haiku → `claude-haiku-5-5`.

| Id | Family | Pricing tier | Efforts (effort / xhigh / max) | Default effort |
| --- | --- | --- | --- | --- |
| `claude-haiku-4-5` | haiku | `haiku_45` | no / no / no | — |
| `claude-haiku-5-5` | haiku | `haiku_55` | yes / yes / yes | medium |
| `claude-sonnet-4-6` | sonnet | `tier_3_15` | yes / no / yes | — |
| `claude-sonnet-5` | sonnet | `tier_2_10` | yes / yes / yes | high |
| `claude-sonnet-5-5` | sonnet | `tier_2_10_cache_read_0_10` | yes / yes / yes | medium |
| `claude-opus-4-8` | opus | `tier_5_25` | yes / yes / yes | high |
| `claude-opus-5` | opus | `tier_5_25` | yes / yes / yes | high |
| `claude-opus-5-5` | opus | `tier_4_20_cache_read_0_20` | yes / yes / yes | medium |
| `claude-fable-5` | fable | `tier_10_50` | yes / yes / yes | high |
| `claude-fable-5-1` | fable | `tier_10_50_cache_read_0_25` | yes / yes / yes | high |
| `claude-fable-5-2` | fable | `tier_8_40_cache_read_0_20` | yes / yes / yes | medium |

Claude Fable 5.2: efforts low to max, default medium, the latest Fable.

### Mistral Vibe 3.1.3

Mistral Large 4's efforts come from the real calls of 2026-11-24 recorded in `docs/briefs/mistral-large-4.md` (low, medium, high served; xhigh and max refused with HTTP 400; off accepted, omitted from Vibe's table). Mistral lists `mistral-medium-3.5` as deprecated since 2026-10-31, retiring 2027-04-30, replaced by Large 4 (see §2).

## 2. The web reading

Collected for this reading by a delegated agent and kept as it was read. Two differences from the spec's expectations: AA's Intelligence Index is **v5.0.2** (Terminal-Bench 4.1 replaced 4.0, FrontierCode-AA 2.0 regraded), not v5.0.1, so every anchor rests on v5.0.2; and OpenAI and AA list GPT-6.2 Astra and Sol, which codex 0.165.0 does not ship: context only, outside this refresh (the installed client is the ground truth).

For the decided Large 4 anchor (q-ml4-anchor): Mistral Large 4 high 26.12 and Claude Sonnet 5.5 low 25.60 on v5.0.2, within about one point, so the decided `equivalent` edge stands.


All sources read on **2026-12-01**. Numbers were taken from the data embedded in each page (Next.js / Astro payloads) or from the rendered table, never estimated. "not listed" means the source has no value for that cell. Sources were limited to artificialanalysis.ai, epoch.ai and the vendors' own pages.

### 1. Artificial Analysis Intelligence Index

- **Version shown by the site: `Artificial Analysis Intelligence Index v5.0.2`**, not v5.0.1. The site's changelog badge says: "Intelligence Index v5.0.2: Terminal-Bench 4.1 replaces Terminal-Bench 4.0, and FrontierCode-AA 2.0 is regraded".
- Index page: https://artificialanalysis.ai/evaluations/artificial-analysis-intelligence-index. It embeds only the 29 default-selected variants.
- The per-effort values come from each model's page, `https://artificialanalysis.ai/models/<release-slug>`, which embeds every variant of the release: claude-fable-5-2, claude-fable-5-1, claude-fable-5, claude-opus-5-5, claude-opus-5, claude-opus-4-8, claude-sonnet-5-5, claude-sonnet-5, claude-sonnet-4-6, claude-haiku-5-5, claude-4-5-haiku, gpt-6-astra, gpt-6-1-sol, gpt-6-1-terra, gpt-6-sol, gpt-6-luna, gpt-5-6-sol, gpt-5-6-terra, gpt-5-6-luna, gpt-5-5, mistral-large-4, mistral-medium-3-5. For example: https://artificialanalysis.ai/models/claude-fable-5-2
- AA's effort names are low / medium / high / xhigh / max, plus "Non-reasoning". No "ultra" variant exists for any of these models. The site displays the scores rounded; the raw value is shown in brackets.
- "not listed (null)" means AA lists the variant but publishes no v5.0.2 score for it (`intelligenceIndex: null`). These are older, deprecated variants that lack v5.0.2 component results.

| Model | AA variant slug | AA variant name | Effort | Intelligence Index v5.0.2 | AA deprecated flag |
|---|---|---|---|---|---|
| Claude Fable 5.2 | `claude-fable-5-2-low` | Claude Fable 5.2 (Low, Default Fallback) | low | 53.89 (raw 53.8923138799182) | False |
| Claude Fable 5.2 | `claude-fable-5-2-medium` | Claude Fable 5.2 (Medium, Default Fallback) | medium | 56.32 (raw 56.3220356596468) | False |
| Claude Fable 5.2 | `claude-fable-5-2-high` | Claude Fable 5.2 (High, Default Fallback) | high | 61.87 (raw 61.8723835945334) | False |
| Claude Fable 5.2 | `claude-fable-5-2-xhigh` | Claude Fable 5.2 (Xhigh, Default Fallback) | xhigh | 62.22 (raw 62.2167392403357) | False |
| Claude Fable 5.2 | `claude-fable-5-2` | Claude Fable 5.2 (Max, Default Fallback) | max | 64.77 (raw 64.7656159586463) | False |
| Claude Fable 5.1 | `claude-fable-5-1-low` | Claude Fable 5.1 (Low, Default Fallback) | low | 38.68 (raw 38.683648810734) | True |
| Claude Fable 5.1 | `claude-fable-5-1-medium` | Claude Fable 5.1 (Medium, Default Fallback) | medium | 43.22 (raw 43.222102878789) | True |
| Claude Fable 5.1 | `claude-fable-5-1-high` | Claude Fable 5.1 (High, Default Fallback) | high | 47.17 (raw 47.174988245604) | True |
| Claude Fable 5.1 | `claude-fable-5-1-xhigh` | Claude Fable 5.1 (Xhigh, Default Fallback) | xhigh | 50.04 (raw 50.0408215056713) | True |
| Claude Fable 5.1 | `claude-fable-5-1` | Claude Fable 5.1 (Max, Default Fallback) | max | 49.28 (raw 49.2782199915657) | True |
| Claude Fable 5 | `claude-fable-5` | Claude Fable 5 (Max, Opus 4.8 Fallback) | max | not listed (null) | True |
| Claude Opus 5.5 | `claude-opus-5-5-low` | Claude Opus 5.5 (Low, Default Fallback) | low | 34.75 (raw 34.752785007759) | False |
| Claude Opus 5.5 | `claude-opus-5-5-medium` | Claude Opus 5.5 (Medium, Default Fallback) | medium | 48.26 (raw 48.2586075465741) | False |
| Claude Opus 5.5 | `claude-opus-5-5-high` | Claude Opus 5.5 (High, Default Fallback) | high | 51.79 (raw 51.7854907722244) | False |
| Claude Opus 5.5 | `claude-opus-5-5-xhigh` | Claude Opus 5.5 (Xhigh, Default Fallback) | xhigh | 57.52 (raw 57.5154105625052) | False |
| Claude Opus 5.5 | `claude-opus-5-5` | Claude Opus 5.5 (Max, Default Fallback) | max | 59.12 (raw 59.1249717392035) | False |
| Claude Opus 5 | `claude-opus-5-low` | Claude Opus 5 (Low) | low | not listed (null) | True |
| Claude Opus 5 | `claude-opus-5-medium` | Claude Opus 5 (Medium) | medium | not listed (null) | True |
| Claude Opus 5 | `claude-opus-5-high` | Claude Opus 5 (High) | high | not listed (null) | True |
| Claude Opus 5 | `claude-opus-5-xhigh` | Claude Opus 5 (Xhigh) | xhigh | not listed (null) | True |
| Claude Opus 5 | `claude-opus-5` | Claude Opus 5 (Max) | max | 44.16 (raw 44.1646231569372) | True |
| Claude Opus 4.8 | `claude-opus-4-8` | Claude Opus 4.8 (Max) | max | not listed (null) | True |
| Claude Sonnet 5.5 | `claude-sonnet-5-5-low` | Claude Sonnet 5.5 (Low, Default Fallback) | low | 25.60 (raw 25.599199499284) | False |
| Claude Sonnet 5.5 | `claude-sonnet-5-5-medium` | Claude Sonnet 5.5 (Medium, Default Fallback) | medium | 30.87 (raw 30.8700572653482) | False |
| Claude Sonnet 5.5 | `claude-sonnet-5-5-high` | Claude Sonnet 5.5 (High, Default Fallback) | high | 41.48 (raw 41.4835446931087) | False |
| Claude Sonnet 5.5 | `claude-sonnet-5-5-xhigh` | Claude Sonnet 5.5 (Xhigh, Default Fallback) | xhigh | 49.87 (raw 49.8735277282191) | False |
| Claude Sonnet 5.5 | `claude-sonnet-5-5` | Claude Sonnet 5.5 (Max, Default Fallback) | max | 54.73 (raw 54.7282014953324) | False |
| Claude Sonnet 5 | `claude-sonnet-5-non-reasoning` | Claude Sonnet 5 (Non-reasoning, High) | non-reasoning (none) | not listed (null) | True |
| Claude Sonnet 5 | `claude-sonnet-5-low` | Claude Sonnet 5 (Low) | low | not listed (null) | True |
| Claude Sonnet 5 | `claude-sonnet-5-medium` | Claude Sonnet 5 (Medium) | medium | not listed (null) | True |
| Claude Sonnet 5 | `claude-sonnet-5-high` | Claude Sonnet 5 (High) | high | not listed (null) | True |
| Claude Sonnet 5 | `claude-sonnet-5-xhigh` | Claude Sonnet 5 (Xhigh) | xhigh | not listed (null) | True |
| Claude Sonnet 5 | `claude-sonnet-5` | Claude Sonnet 5 (Max) | max | not listed (null) | True |
| Claude Sonnet 4.6 | `claude-sonnet-4-6-non-reasoning-low-effort` | Claude Sonnet 4.6 (Non-reasoning, Low) | non-reasoning (low) | not listed (null) | True |
| Claude Sonnet 4.6 | `claude-sonnet-4-6` | Claude Sonnet 4.6 (Non-reasoning, High) | non-reasoning (none) | not listed (null) | True |
| Claude Sonnet 4.6 | `claude-sonnet-4-6-adaptive` | Claude Sonnet 4.6 (Max) | max | not listed (null) | True |
| Claude Haiku 5.5 | `claude-haiku-5-5-low` | Claude Haiku 5.5 (Low) | low | 18.62 (raw 18.6180055310996) | False |
| Claude Haiku 5.5 | `claude-haiku-5-5-medium` | Claude Haiku 5.5 (Medium) | medium | 24.60 (raw 24.6013254343023) | False |
| Claude Haiku 5.5 | `claude-haiku-5-5-high` | Claude Haiku 5.5 (High) | high | 29.98 (raw 29.9753255687531) | False |
| Claude Haiku 5.5 | `claude-haiku-5-5-xhigh` | Claude Haiku 5.5 (Xhigh) | xhigh | 34.59 (raw 34.5882708981578) | False |
| Claude Haiku 5.5 | `claude-haiku-5-5` | Claude Haiku 5.5 (Max) | max | 36.54 (raw 36.5350486385192) | False |
| Claude Haiku 4.5 | `claude-4-5-haiku` | Claude 4.5 Haiku (Non-reasoning) | non-reasoning (none) | not listed (null) | True |
| Claude Haiku 4.5 | `claude-4-5-haiku-reasoning` | Claude 4.5 Haiku (Reasoning) | reasoning (no effort level named) | 7.43 (raw 7.43033851624488) | True |
| GPT-6 Astra | `gpt-6-astra-low` | GPT-6 Astra (Low) | low | 43.49 (raw 43.4864974743676) | True |
| GPT-6 Astra | `gpt-6-astra-medium` | GPT-6 Astra (Medium) | medium | 51.71 (raw 51.7063545379264) | True |
| GPT-6 Astra | `gpt-6-astra-high` | GPT-6 Astra (High) | high | 54.90 (raw 54.900343373011) | True |
| GPT-6 Astra | `gpt-6-astra-xhigh` | GPT-6 Astra (Xhigh) | xhigh | 55.36 (raw 55.3562519074731) | True |
| GPT-6 Astra | `gpt-6-astra` | GPT-6 Astra (Max) | max | 56.85 (raw 56.8538559596797) | True |
| GPT-6.1 Sol | `gpt-6-1-sol-low` | GPT-6.1 Sol (Low) | low | 34.80 (raw 34.8029244314559) | True |
| GPT-6.1 Sol | `gpt-6-1-sol-medium` | GPT-6.1 Sol (Medium) | medium | 46.35 (raw 46.3468797067114) | True |
| GPT-6.1 Sol | `gpt-6-1-sol-high` | GPT-6.1 Sol (High) | high | 50.28 (raw 50.2786181431485) | True |
| GPT-6.1 Sol | `gpt-6-1-sol-xhigh` | GPT-6.1 Sol (Xhigh) | xhigh | 52.41 (raw 52.407714202786) | True |
| GPT-6.1 Sol | `gpt-6-1-sol` | GPT-6.1 Sol (Max) | max | 54.66 (raw 54.6592388643199) | True |
| GPT-6.1 Terra | `gpt-6-1-terra-non-reasoning` | GPT-6.1 Terra (Non-reasoning) | non-reasoning (none) | 30.47 (raw 30.465393816852) | False |
| GPT-6.1 Terra | `gpt-6-1-terra-low` | GPT-6.1 Terra (Low) | low | 29.42 (raw 29.4169280792131) | False |
| GPT-6.1 Terra | `gpt-6-1-terra-medium` | GPT-6.1 Terra (Medium) | medium | 38.11 (raw 38.1147026172924) | False |
| GPT-6.1 Terra | `gpt-6-1-terra-high` | GPT-6.1 Terra (High) | high | 42.54 (raw 42.5354609722664) | False |
| GPT-6.1 Terra | `gpt-6-1-terra-xhigh` | GPT-6.1 Terra (Xhigh) | xhigh | 45.25 (raw 45.250051789066) | False |
| GPT-6.1 Terra | `gpt-6-1-terra` | GPT-6.1 Terra (Max) | max | 51.39 (raw 51.3907865344692) | False |
| GPT-6 Sol | `gpt-6-sol-non-reasoning` | GPT-6 Sol (Non-reasoning) | non-reasoning (none) | not listed (null) | True |
| GPT-6 Sol | `gpt-6-sol-low` | GPT-6 Sol (Low) | low | not listed (null) | True |
| GPT-6 Sol | `gpt-6-sol-medium` | GPT-6 Sol (Medium) | medium | not listed (null) | True |
| GPT-6 Sol | `gpt-6-sol-high` | GPT-6 Sol (High) | high | not listed (null) | True |
| GPT-6 Sol | `gpt-6-sol-xhigh` | GPT-6 Sol (Xhigh) | xhigh | not listed (null) | True |
| GPT-6 Sol | `gpt-6-sol` | GPT-6 Sol (Max) | max | 44.10 (raw 44.1049959799214) | True |
| GPT-6 Luna | `gpt-6-luna-non-reasoning` | GPT-6 Luna (Non-reasoning) | non-reasoning (none) | 9.44 (raw 9.44244373619813) | False |
| GPT-6 Luna | `gpt-6-luna-low` | GPT-6 Luna (Low) | low | 9.67 (raw 9.66610812336462) | False |
| GPT-6 Luna | `gpt-6-luna-medium` | GPT-6 Luna (Medium) | medium | 18.45 (raw 18.4542156192416) | False |
| GPT-6 Luna | `gpt-6-luna-high` | GPT-6 Luna (High) | high | 21.48 (raw 21.4795221369633) | False |
| GPT-6 Luna | `gpt-6-luna-xhigh` | GPT-6 Luna (Xhigh) | xhigh | 23.45 (raw 23.4508728089378) | False |
| GPT-6 Luna | `gpt-6-luna` | GPT-6 Luna (Max) | max | 27.86 (raw 27.8552004938153) | False |
| GPT-5.6 Sol | `gpt-5-6-sol-non-reasoning` | GPT-5.6 Sol (Non-reasoning) | non-reasoning (none) | not listed (null) | True |
| GPT-5.6 Sol | `gpt-5-6-sol-low` | GPT-5.6 Sol (Low) | low | not listed (null) | True |
| GPT-5.6 Sol | `gpt-5-6-sol-medium` | GPT-5.6 Sol (Medium) | medium | not listed (null) | True |
| GPT-5.6 Sol | `gpt-5-6-sol-high` | GPT-5.6 Sol (High) | high | not listed (null) | True |
| GPT-5.6 Sol | `gpt-5-6-sol-xhigh` | GPT-5.6 Sol (Xhigh) | xhigh | not listed (null) | True |
| GPT-5.6 Sol | `gpt-5-6-sol` | GPT-5.6 Sol (Max) | max | not listed (null) | True |
| GPT-5.6 Terra | `gpt-5-6-terra-non-reasoning` | GPT-5.6 Terra (Non-reasoning) | non-reasoning (none) | not listed (null) | True |
| GPT-5.6 Terra | `gpt-5-6-terra-low` | GPT-5.6 Terra (Low) | low | not listed (null) | True |
| GPT-5.6 Terra | `gpt-5-6-terra-medium` | GPT-5.6 Terra (Medium) | medium | not listed (null) | True |
| GPT-5.6 Terra | `gpt-5-6-terra-high` | GPT-5.6 Terra (High) | high | not listed (null) | True |
| GPT-5.6 Terra | `gpt-5-6-terra-xhigh` | GPT-5.6 Terra (Xhigh) | xhigh | not listed (null) | True |
| GPT-5.6 Terra | `gpt-5-6-terra` | GPT-5.6 Terra (Max) | max | 32.24 (raw 32.242346264636) | True |
| GPT-5.6 Luna | `gpt-5-6-luna-non-reasoning` | GPT-5.6 Luna (Non-reasoning) | non-reasoning (none) | not listed (null) | True |
| GPT-5.6 Luna | `gpt-5-6-luna-low` | GPT-5.6 Luna (Low) | low | not listed (null) | True |
| GPT-5.6 Luna | `gpt-5-6-luna-medium` | GPT-5.6 Luna (Medium) | medium | not listed (null) | True |
| GPT-5.6 Luna | `gpt-5-6-luna-high` | GPT-5.6 Luna (High) | high | not listed (null) | True |
| GPT-5.6 Luna | `gpt-5-6-luna-xhigh` | GPT-5.6 Luna (Xhigh) | xhigh | not listed (null) | True |
| GPT-5.6 Luna | `gpt-5-6-luna` | GPT-5.6 Luna (Max) | max | 23.79 (raw 23.7902433286348) | True |
| GPT-5.5 | `gpt-5-5-non-reasoning` | GPT-5.5 (Non-reasoning) | non-reasoning (none) | not listed (null) | True |
| GPT-5.5 | `gpt-5-5-low` | GPT-5.5 (Low) | low | not listed (null) | True |
| GPT-5.5 | `gpt-5-5-medium` | GPT-5.5 (Medium) | medium | not listed (null) | True |
| GPT-5.5 | `gpt-5-5-high` | GPT-5.5 (High) | high | not listed (null) | True |
| GPT-5.5 | `gpt-5-5` | GPT-5.5 (Xhigh) | xhigh | not listed (null) | True |
| Mistral Large 4 | `mistral-large-4-medium` | Mistral Large 4 (Medium) | medium | 23.08 (raw 23.0772271237215) | False |
| Mistral Large 4 | `mistral-large-4` | Mistral Large 4 (High) | high | 26.12 (raw 26.1249946754784) | False |
| Mistral Medium 3.5 | `mistral-medium-3-5` | Mistral Medium 3.5 | high | 4.65 (raw 4.64508756526957) | False |

**AA has no v5.0.2 score for these:**
- Claude Fable 5: the only variant is "Max, Opus 4.8 Fallback", and it has no score. AA has no low/medium/high/xhigh variants.
- Claude Opus 5: low, medium, high and xhigh have no score. Only max is scored (44.16).
- Claude Opus 4.8: the only variant is Max, and it has no score.
- Claude Sonnet 5: no variant is scored (low, medium, high, xhigh, max, non-reasoning).
- Claude Sonnet 4.6: no variant is scored (Max, Non-reasoning High, Non-reasoning Low).
- Claude Haiku 4.5: the Non-reasoning variant has no score. The only scored variant is "Reasoning" (7.43), which carries no effort level.
- Claude Fable 5.2 / 5.1, Opus 5.5, Sonnet 5.5, Haiku 5.5: AA has no non-reasoning variant.
- GPT-6 Sol: low, medium, high, xhigh and non-reasoning have no score. Only max is scored (44.10).
- GPT-5.6 Sol: no variant is scored.
- GPT-5.6 Terra and GPT-5.6 Luna: only max is scored (32.24 and 23.79). Low, medium, high, xhigh and non-reasoning have no score.
- GPT-5.5: no variant is scored (non-reasoning, low, medium, high, xhigh). AA labels the default `gpt-5-5` variant "Xhigh", and AA lists no GPT-5.5 max variant.
- GPT-6 Astra and GPT-6.1 Sol: no non-reasoning variant is listed.
- Mistral Large 4: only medium and high are listed. AA lists no low, xhigh, max or non-reasoning variant.
- Mistral Medium 3.5: one variant, effort "high" (4.65). No other effort is listed.

AA marks these variants "deprecated" even though their vendors still sell them: GPT-6 Astra and GPT-6.1 Sol (superseded by GPT-6.2), Fable 5.1, Opus 5, GPT-6 Sol, and all GPT-5.6 / 5.5 variants. Two models outside the requested list are relevant context. **GPT-6.2 Astra (Max) scores 62.19 and GPT-6.2 Sol (Max) scores 57.26**, both on the index page.

### 2. Artificial Analysis Coding Agent Index

- **Version shown: `Artificial Analysis Coding Agent Index v2.1`.** The index has three components: FrontierCode 2.0, SWE-Atlas QnA and Terminal-Bench v4.
- Source: https://artificialanalysis.ai/agents. Values come from its embedded `benchmarkRows` payload: `indexScore` (0–1, shown ×100 below), `mean.costUsd` (mean pay-per-token API cost per task) and `mean.agentWallTimeSec`. The harness version is the one AA records for each row.
- The table lists every Claude Code, Codex and Mistral Vibe row whose model is in the requested list. The same harnesses also have rows with models outside the list (GLM-5.3-Flash, Qwen3.8 Max, Step 5 Preview, and GPT-6.2 Astra/Sol at low through max); those rows are omitted.

| Harness (version) | Model (AA name) | Effort | Coding Agent Index v2.1 (×100) | raw indexScore (0–1) | Mean cost per task (USD) | Mean wall time per task (s) | AA default row |
|---|---|---|---|---|---|---|---|
| Claude Code (2.1.259, 2.1.263) | Claude Fable 5.1 (Max, Default Fallback) | max | 52.49 | 0.524899565547953 | 11.70 (raw 11.704592829641319) | 2181 | False |
| Claude Code (2.1.291) | Claude Fable 5.2 (Low, Default Fallback) | low | 47.96 | 0.479626849136527 | 2.49 (raw 2.4949967536178352) | 801 | False |
| Claude Code (2.1.291) | Claude Fable 5.2 (Medium, Default Fallback) | medium | 53.04 | 0.530418705875964 | 2.89 (raw 2.89038509425835) | 908 | False |
| Claude Code (2.1.291) | Claude Fable 5.2 (High, Default Fallback) | high | 58.24 | 0.582357078853046 | 7.51 (raw 7.506833848955203) | 1879 | False |
| Claude Code (2.1.291) | Claude Fable 5.2 (Xhigh, Default Fallback) | xhigh | 58.47 | 0.584719045291626 | 15.47 (raw 15.469299652229711) | 3195 | True |
| Claude Code (2.1.291) | Claude Fable 5.2 (Max, Default Fallback) | max | 55.74 | 0.557395478983382 | 44.22 (raw 44.22449825671103) | 7768 | False |
| Claude Code (2.1.289) | Claude Haiku 5.5 (Max) | max | 29.59 | 0.295910380688606 | 2.25 (raw 2.25403965932735) | 4646 | False |
| Claude Code (2.1.280) | Claude Opus 5.5 (Max, Default Fallback) | max | 58.16 | 0.581586322906484 | 12.61 (raw 12.613182516098568) | 3919 | True |
| Claude Code (2.1.280) | Claude Sonnet 5.5 (Max, Default Fallback) | max | 56.33 | 0.563314945150429 | 11.40 (raw 11.39857189877927) | 5207 | True |
| Claude Code (2.1.318) | GPT-6 Luna (Max) | max | 22.22 | 0.222159313565765 | 0.18 (raw 0.17850353848202455) | 1381 | False |
| Codex (0.151.0, 0.153.4) | GPT-6 Astra (Max) | max | 53.10 | 0.530999198979038 | 7.63 (raw 7.625489243747186) | 1559 | False |
| Codex (0.154.0) | GPT-6 Luna (Max) | max | 25.89 | 0.25893788421853 | 0.19 (raw 0.19217143913195675) | 1412 | False |
| Codex (0.154.0) | GPT-6.1 Sol (Max) | max | 52.16 | 0.52159890300858 | 1.51 (raw 1.5065869065928608) | 1314 | False |
| Codex (0.163.0, 0.166.0) | GPT-6.1 Terra (Max) | max | 48.65 | 0.486481600955794 | 1.53 (raw 1.5308471982459535) | 1686 | False |
| Mistral Vibe (3.1.0) | GPT-6 Luna (Max) | max | 21.35 | 0.213530167264038 | 0.23 (raw 0.2264507848656755) | 1957 | False |
| Mistral Vibe (3.0.0-v14) | Mistral Large 4 (Medium) | medium | 29.61 | 0.296112186379928 | 1.02 (raw 1.02273104493918) | 2583 | False |
| Mistral Vibe (3.0.0-v14) | Mistral Large 4 (High) | high | 40.59 | 0.405885380688606 | 1.34 (raw 1.34308297720647) | 2942 | True |

The Claude Code row for Claude Haiku 5.5 carries `hasTieredPricing: true`, because of Haiku 5.5's prompt-length pricing tiers.

**Not in the Coding Agent Index:**
- **Claude Code:** no rows for Fable 5, Opus 5, Opus 4.8, Sonnet 5, Sonnet 4.6 or Haiku 4.5.
  - Fable 5.1, Opus 5.5, Sonnet 5.5 and Haiku 5.5 have a max row only.
  - Fable 5.2 is the only Claude model with all five efforts (low, medium, high, xhigh, max).
- **Codex:** no rows for GPT-6 Sol, GPT-5.6 Sol/Terra/Luna or GPT-5.5. GPT-6 Astra, GPT-6.1 Sol, GPT-6.1 Terra and GPT-6 Luna have a max row only.
- **Mistral Vibe:** Large 4 has medium and high rows only. Mistral Medium 3.5 has no row.
- **Other harnesses:** GPT-6 Luna (Max) also appears in DeepSeek Harness, Devin CLI, GitHub Copilot CLI, Grok Build, Kimi Code CLI, Muse Code, OpenCode, Pi, Qwen Code, ZCode and mini-swe-agent. These are outside the harness scope.

### 3. Epoch AI Capabilities Index (ECI)

Source: https://epoch.ai/data/eci_scores.csv (columns `eci`, `eci_ci_low`, `eci_ci_high`, `date`).

| Model | ECI | CI low | CI high | Date (CSV) |
|---|---|---|---|---|
| Claude Fable 5.2 | 173.16 | 169.73 | 176.88 | 2026-11-09 |
| Claude Fable 5.1 | 166.94 | 164.28 | 169.86 | 2026-09-01 |
| Claude Fable 5 | 164.12 | 161.77 | 166.72 | 2026-06-09 |
| Claude Opus 5.5 | 168.51 | 165.72 | 171.64 | 2026-09-22 |
| Claude Opus 5 | 164.63 | 162.16 | 167.33 | 2026-07-24 |
| Claude Opus 4.8 | 159.87 | 157.83 | 162.10 | 2026-05-28 |
| Claude Sonnet 5.5 | 166.43 | 163.80 | 169.41 | 2026-09-28 |
| Claude Sonnet 5 | 156.87 | 154.82 | 159.04 | 2026-06-30 |
| Claude Sonnet 4.6 | 152.88 | 151.22 | 154.65 | 2026-02-17 |
| Claude Haiku 5.5 | 160.19 | 158.11 | 162.53 | 2026-10-07 |
| Claude Haiku 4.5 | 142.76 | 141.07 | 144.36 | 2025-10-15 |
| Mistral Large 4 | 154.60 | 151.88 | 157.42 | 2026-10-29 |
| Mistral Medium 3.5 | 141.65 | 138.47 | 144.68 | 2026-04-28 |

Notes:
- The CSV contains the Claude Fable 5.2 row twice, with identical values.
- The CSV also has a separate "Mistral Large 4 Preview" row (152.78, CI 150.93–154.73, 2026-10-06). It is a different entry from Mistral Large 4.
- ECI has one score per model; it does not break scores down by effort.

### 4. Vendor prices (USD per million tokens, standard tier)

#### Anthropic

Source: https://platform.claude.com/docs/en/about-claude/pricing (the "Model pricing" table). The Fable 5.2, Opus 5.5, Sonnet 5.5, Haiku 5.5, Fable 5.1 and Haiku 4.5 rows were cross-checked against https://claude.com/pricing (www.anthropic.com/pricing redirects there), and they match.

| Model | Input | Output | Cache hit (cached input) | 5m cache write | 1h cache write |
|---|---|---|---|---|---|
| **Claude Fable 5.2** | $8 | $40 | $0.20 | $10 | $16 |
| Claude Fable 5.1 | $10 | $50 | $0.25 | $12.50 | $20 |
| Claude Fable 5 | $10 | $50 | $1 | $12.50 | $20 |
| Claude Opus 5.5 | $4 | $20 | $0.20 | $5 | $8 |
| Claude Opus 5 | $5 | $25 | $0.50 | $6.25 | $10 |
| Claude Opus 4.8 | $5 | $25 | $0.50 | $6.25 | $10 |
| Claude Sonnet 5.5 | $2 | $10 | $0.10 | $2.50 | $4 |
| Claude Sonnet 5 | $2 | $10 | $0.20 | $2.50 | $4 |
| Claude Sonnet 4.6 | $3 | $15 | $0.30 | $3.75 | $6 |
| Claude Haiku 5.5 (prompt ≤100K tokens) | $0.10 | $0.50 | $0.01 | $0.125 | $0.20 |
| Claude Haiku 5.5 (prompt >100K tokens) | $0.50 | $2.50 | $0.05 | $0.625 | $1 |
| Claude Haiku 4.5 | $1 | $5 | $0.10 | $1.25 | $2 |

Notes from the same page:
- **Cache-hit multipliers.** Fable 5.2 and 5.1 pay 0.025x input for a cache hit, Opus 5.5 and Sonnet 5.5 pay 0.05x, and all other models pay 0.1x.
- **Fast mode** costs $16 / $80 for Fable 5.2, $8 / $40 for Opus 5.5, and $10 / $50 for Opus 5 (research preview).
- **Batch** is 50% off; for example, Fable 5.2 batch is $4 / $20.
- **US-only inference** (`inference_geo: "us"`) multiplies all prices by 1.1x for Claude 4.6 and later models.
- **Context window.** Claude 4.6 and later models, except Haiku 5.5, include the full 1M context at standard price.
- **Tokenizer.** Claude 4.7 and later models use a newer tokenizer that produces about 30% more tokens for the same text; Sonnet 4.6 and earlier use the previous one.
- The page also lists Claude Mythos 5.2 at the same price as Fable 5.2.

#### OpenAI

Source: https://developers.openai.com/api/docs/pricing ("Flagship models", Standard tier; https://platform.openai.com/docs/pricing redirects there). The page renders only the first 4 rows by default. The remaining rows come from the page's embedded table data, whose column order (input, cached input, cache write, output) matches the rendered rows and the `longContextRows` keys `input/cachedInput/cacheWrite/output`.

| API id | Input | Output | Cached input | 30m cache write |
|---|---|---|---|---|
| gpt-6-astra | $10.00 | $50.00 | $1.00 | $12.50 |
| gpt-6.1-sol | $2.00 | $10.00 | $0.10 | $2.50 |
| gpt-6.1-terra | $1.00 | $5.00 | $0.05 | $1.25 |
| gpt-6-sol | $2.00 | $10.00 | $0.20 | $2.50 |
| gpt-6-luna | $0.10 | $0.50 | $0.01 | $0.125 |
| gpt-5.6-sol | $5.00 | $30.00 | $0.50 | $6.25 |
| gpt-5.6-terra | $2.00 | $12.00 | $0.20 | $2.50 |
| gpt-5.6-luna | $0.20 | $1.20 | $0.02 | $0.25 |
| gpt-5.5 (<272K context length) | $5.00 | $30.00 | $0.50 | not listed ("-") |

Notes:
- **12h cache write.** The rendered rows show it as 2x the 30m write (for example, gpt-6-astra is $25.00). For the rows that are not rendered, the embedded data has no 12h value, so it is not recorded here.
- **Other tiers.** Batch and Flex are half of Standard for these models (for example, gpt-6-astra batch is $5 / $25 / $0.50). Fast (formerly "Priority") is 2x Standard for most rows (for example, gpt-6-astra fast is $20 / $100 / $2), but gpt-5.5 fast is 2.5x ($12.50 / $75 / $1.25).
- **Background requests.** For GPT-6.2 Astra, GPT-6.2 Sol, GPT-6.1 Terra and GPT-6 Luna, eligible background requests are 30% below Standard for the 2-hour completion window and 40% below for the 8-hour window.
- **Regional processing** costs 10% more for models released on or after March 5, 2026.
- **Long-context rates.** For gpt-5.5, the >272K rates are behind a client-side toggle and are not in the static data, so they are not listed.
- **For reference:** gpt-6.2-astra is $8 / $40 / $0.40 and gpt-6.2-sol is $2 / $10 / $0.10.
- **Codex-specific SKUs.** The "Codex" group lists only the deprecated gpt-5.3-codex. None of the requested models has a separate Codex price.

#### Mistral

Sources:
- https://docs.mistral.ai/inference/pricing (the API pricing link at https://mistral.ai/pricing/api redirects there): Generalist models, Standard tier.
- https://docs.mistral.ai/models/mistral-large-4-0 (model card).
- https://docs.mistral.ai/models/mistral-medium-3-5-26-04 (model card).

https://mistral.ai/pricing itself shows only plan prices; it has no per-token table.

| Model (API id) | Input | Output | Cached input | Where |
|---|---|---|---|---|
| Mistral Large 4 (`mistral-large-4-0`, alias `mistral-large`, v26.10) | $0.7 | $2.1 | $0.07 | Rendered on the pricing table and the model card (EUR: €0.595 / €1.785 / €0.0595) |
| Mistral Medium 3.5 (`mistral-medium-3-5-26-04`, aliases `mistral-medium-3-5`, `mistral-medium-latest`) | $1.5 (embedded, not rendered) | $7.5 (embedded, not rendered) | not listed | Not in the pricing table |

About Mistral Medium 3.5:
- **Price.** The $1.5 / $7.5 figures (EUR €1.275 / €6.375) appear only in the model card's embedded data. The rendered card shows no price block, and no cached-input price exists in that data.
- **Deprecation.** The card says "This model is deprecated since October 31, 2026. Use Mistral Large 4 for new integrations." The models overview gives a retirement date of Apr 30, 2027, with Mistral Large 4 as the replacement.

### Sources (all read 2026-12-01)

- https://artificialanalysis.ai/evaluations/artificial-analysis-intelligence-index
- https://artificialanalysis.ai/models/<slug> for each slug listed in §1
- https://artificialanalysis.ai/agents
- https://epoch.ai/data/eci_scores.csv
- https://platform.claude.com/docs/en/about-claude/pricing
- https://claude.com/pricing
- https://developers.openai.com/api/docs/pricing
- https://docs.mistral.ai/inference/pricing
- https://docs.mistral.ai/models/mistral-large-4-0
- https://docs.mistral.ai/models/mistral-medium-3-5-26-04
- https://docs.mistral.ai/models (models overview, for deprecation dates)

## 3. GPT-6.2 Astra and Sol (added on the operator's request)

The operator asked on 2026-12-01 to catalog GPT-6.2 Astra and Sol, which codex 0.165.0 (installed)
does not ship: codex 0.171.0 (2026-11-20) added them to its bundled catalog. Their entries rest on
OpenAI's documentation and AA's variants, not on an installed client's bundled catalog:

- **Efforts**: low, medium, high, xhigh, max and ultra. AA scores low to max; OpenAI's guidance for
  GPT-6.2 names Low, Medium, High, Extra High and Ultra; no per-model list is published. Marked
  unconfirmed by a bundled catalog and by a real call.
- **Real calls**: `codex exec --model gpt-6.2-sol` and `--model gpt-6.2-astra` at `low` from codex
  0.165.0 with this operator's free ChatGPT account: exit 1, `ERROR: The 'gpt-6.2-sol' model is not
  supported when using Codex with a ChatGPT account.` (and the same for Astra). Codex forwards the
  ids; the account does not serve them (Codex offers them on Plus, Pro, Business, Enterprise and
  Edu, not Free or Go).
- **Minimal client version**: not published; codex 0.171.0 is the first to list them.


All sources were read on **2026-12-01**. Sources are OpenAI's own pages, artificialanalysis.ai and epoch.ai only. Several developers.openai.com/codex/* URLs redirect to learn.chatgpt.com (OpenAI); the URL actually served is noted where that happens. "not listed" means the source does not have the value.

API ids: `gpt-6.2-astra` and `gpt-6.2-sol`. OpenAI's release date is 2026-11-17: Codex changelog entry "GPT-6.2 Astra and GPT-6.2 Sol in Work and Codex", and AA `releaseDate`.

### 1. Reasoning efforts, default effort, context window (OpenAI)

### API (Responses / Chat Completions)

Sources:
- https://developers.openai.com/api/docs/models/gpt-6.2-astra (and its `.md` version)
- https://developers.openai.com/api/docs/models/gpt-6.2-sol
- https://developers.openai.com/api/docs/guides/reasoning
- https://developers.openai.com/api/docs/guides/latest-model ("Using GPT-6.2")
- https://developers.openai.com/api/reference/resources/responses/methods/create
- https://developers.openai.com/api/docs/models/compare

| Fact | gpt-6.2-astra | gpt-6.2-sol |
|---|---|---|
| Supported `reasoning.effort` values | **Not enumerated per model.** The model page says only: "The API rejects requests that set reasoning effort to `none`." | Same: "The API rejects requests that set reasoning effort to `none`." |
| API effort enum (all models) | `none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`. The reasoning guide says "Supported values are model-dependent"; the API enum has no `ultra`. | same |
| Is `minimal` supported? | not listed | not listed |
| Default effort when omitted | **not listed for GPT-6.2.** The guide states defaults only for gpt-5.5, GPT-5.6, GPT-6.1 Sol, GPT-6 Sol and GPT-6 Luna (all medium). The "Using GPT-6.2" guide says: "Reasoning effort: Start with medium for a new integration. If you currently use none or minimal, use low instead." | same |
| Context window | 1,050,000 | 1,050,000 |
| Max input tokens | 922,000 | 922,000 |
| Max output tokens | 128,000 | 128,000 |
| Knowledge cutoff | May 18, 2026 | Jun 01, 2026 |
| Reasoning mode | standard (default) and `pro` ("GPT-5.6 and GPT-6 models support standard and pro reasoning modes"; the guide's pro example uses gpt-6.2-sol) | same |
| Flex processing | Not supported ("GPT-6.2 Astra and Sol don't support Flex processing") | same |

### Codex / ChatGPT Work

Sources:
- https://developers.openai.com/codex/models (served at https://learn.chatgpt.com/docs/models)
- https://developers.openai.com/codex/config-reference (served at https://learn.chatgpt.com/docs/config-file/config-reference)
- https://developers.openai.com/codex/learn/prompting-gpt-6-2-astra (served at https://learn.chatgpt.com/guides/prompting-gpt-6-2-astra)
- https://developers.openai.com/codex/model-selection (redirects to https://developers.openai.com/api/docs/guides/model-selection)

**Effort names in Codex:**
- The config key `model_reasoning_effort` takes "low, medium, high, xhigh, max, or ultra. Available levels depend on the model and client."
- The UI shows the efforts as Light/Low, Medium, High, Extra High, Max and Ultra. "Ultra uses subagents to handle separate parts of a complex task in parallel."

**Which efforts GPT-6.2 supports in Codex:** OpenAI does not list them per model. The only per-model statement is "GPT-6 Luna supports reasoning efforts up to Max, but not Ultra." OpenAI's own guidance names these combinations for GPT-6.2:
- Sol: Medium and Extra high.
- Astra: Low, Medium and Extra high.
- The GPT-6.2 prompting guide also mentions Medium, High, Extra High and Ultra for "the GPT-6.2 model family".

**Default effort:**
- In Codex: not listed. The page says "For GPT-6.2 Astra or GPT-6.2 Sol, start with the effort your client selects".
- In ChatGPT Work: "New Work chats start with GPT-6.2 Sol at Light on supported consumer plans or Medium in Enterprise workspaces with the model enabled."
- Codex CLI 0.171.0 made Sol the default catalog selection.

**Context in Codex:**

| | GPT-6.2 Astra | GPT-6.2 Sol |
|---|---|---|
| Default context in Codex | 272,000 tokens | 500,000 tokens |
| Maximum | "up to 1 million tokens", set with `model_context_window` in config.toml | same |

### 2. Codex CLI availability and ChatGPT plans

Sources:
- https://developers.openai.com/codex/changelog (served at https://learn.chatgpt.com/docs/changelog)
- https://developers.openai.com/codex/models
- https://developers.openai.com/codex/pricing (served at https://learn.chatgpt.com/docs/pricing)
- https://developers.openai.com/codex/speed (served at https://learn.chatgpt.com/docs/agent-configuration/speed)
- https://openai.com/index/introducing-gpt-6-2-astra-sol/

**Codex timeline:**
- **2026-11-17:** changelog entry "GPT-6.2 Astra and GPT-6.2 Sol are now available in ChatGPT Work and Codex."
- **2026-11-20, Codex CLI 0.171.0:** "Added GPT-6.2 Sol and Astra to model catalogs, with Sol as the default catalog selection. (#62106)"
- **2026-11-24, Codex CLI 0.172.0:** "The bundled openai-docs skill now covers migration to GPT-6.2 Astra and Sol" (#62447).
- **Codex app 26.1111:** "The November 18 update added GPT-6.2 Sol and GPT-6.2 Astra to the model picker for Amazon Bedrock in supported AWS Regions."

**Minimum Codex CLI version:** not listed. The models page states one for GPT-6.1 Terra ("requires Codex CLI 0.159.0 or later") but none for GPT-6.2. Both models are selected with `codex -m gpt-6.2-astra` or `codex -m gpt-6.2-sol`. For comparison only (AA data, not vendor): AA ran both models in Codex 0.166.0, which is older than 0.171.0.

**ChatGPT plans:**
- **Codex pricing page:** "GPT-6.2 Astra and GPT-6.2 Sol are available on Plus, Pro, Business, Enterprise, and Edu in ChatGPT Work on web, mobile, and desktop, and in the Codex app and CLI. Both models are off by default in Enterprise and Edu workspaces. An administrator must enable them in the workspace model settings."
- **API key:** "Model availability follows the API models available to your key."
- **Free and Go:** not included. Their plan cards list only "GPT-6 Luna at Standard speed in the desktop app".
- **Announcement:** "available to all Plus, Pro, Enterprise, and Edu users in ChatGPT Work and Codex". It does not mention Business, while the Codex pricing page includes Business.
- **Chat surface:** the Codex models page refers to the Help Center for Chat availability, so it is not listed here.

**Ultrafast:**
- Pro $200 can use GPT-6.2 Sol only.
- Pro $500 can use both models.
- Eligible Enterprise and Edu workspaces need an admin to enable it.
- In the API, Ultrafast was available for both models at launch.

**Codex usage:**

| | GPT-6.2 Astra | GPT-6.2 Sol |
|---|---|---|
| Local messages per 5h (Plus / Standard Business) | 6-50 | 17-180 |
| Credits per 1M tokens (input / cached / output) | 200 / 10 / 1,000 | 50 / 2.5 / 250 |

**Codex speed multipliers for GPT-6.2:**

| Mode | Included usage | Credits / PAYG |
|---|---|---|
| Fast | 2x | 2x |
| Ultrafast | 6x | 3x through 2027-02-28, then 6x |

### 3. AA Intelligence Index v5.0.2 (per effort)

Sources:
- https://artificialanalysis.ai/models/gpt-6-2-astra
- https://artificialanalysis.ai/models/gpt-6-2-sol

Values are the embedded `intelligenceIndex`, and the site shows the version string "v5.0.2". OpenAI's announcement chart is labelled "Artificial Analysis Intelligence Index v5.0.1", an older version, so the numbers below come from AA and not from that chart.

| Model | Effort | AA variant slug | Intelligence Index v5.0.2 |
|---|---|---|---|
| GPT-6.2 Astra | low | `gpt-6-2-astra-low` | 45.65 (raw 45.6504174923967) |
| GPT-6.2 Astra | medium | `gpt-6-2-astra-medium` | 57.05 (raw 57.0491302643707) |
| GPT-6.2 Astra | high | `gpt-6-2-astra-high` | 60.29 (raw 60.2902482358449) |
| GPT-6.2 Astra | xhigh | `gpt-6-2-astra-xhigh` | 61.76 (raw 61.762252739159) |
| GPT-6.2 Astra | max | `gpt-6-2-astra` | 62.19 (raw 62.189304109902) |
| GPT-6.2 Sol | low | `gpt-6-2-sol-low` | 40.55 (raw 40.552508943285) |
| GPT-6.2 Sol | medium | `gpt-6-2-sol-medium` | 52.43 (raw 52.4252053351351) |
| GPT-6.2 Sol | high | `gpt-6-2-sol-high` | 54.84 (raw 54.8393607736891) |
| GPT-6.2 Sol | xhigh | `gpt-6-2-sol-xhigh` | 55.63 (raw 55.6340966236337) |
| GPT-6.2 Sol | max | `gpt-6-2-sol` | 57.26 (raw 57.2576209885477) |

AA lists no non-reasoning, `minimal` or `ultra` variant for either model.

### 4. AA Coding Agent Index v2.1

Source: https://artificialanalysis.ai/agents (embedded `benchmarkRows`; harness version as AA records it). Codex is the only harness with GPT-6.2 rows. AA has no GPT-6.2 rows in Claude Code, Mistral Vibe or any other harness, and no ultra rows.

| Harness (version) | Model (AA name) | Effort | Coding Agent Index v2.1 (×100) | raw indexScore (0–1) | Mean cost per task (USD) | Mean wall time per task (s) | AA default row |
|---|---|---|---|---|---|---|---|
| Codex (0.166.0) | GPT-6.2 Astra (Low) | low | 35.58 | 0.355783061800804 | 0.70 (raw 0.7041831624949644) | 469 | False |
| Codex (0.166.0) | GPT-6.2 Astra (Medium) | medium | 49.06 | 0.490562984685565 | 1.20 (raw 1.202238571568918) | 695 | False |
| Codex (0.166.0) | GPT-6.2 Astra (High) | high | 52.28 | 0.522778597806017 | 2.37 (raw 2.371803913771108) | 947 | False |
| Codex (0.166.0) | GPT-6.2 Astra (Xhigh) | xhigh | 53.12 | 0.53121247963506 | 3.20 (raw 3.1979110852488017) | 992 | False |
| Codex (0.166.0) | GPT-6.2 Astra (Max) | max | 53.47 | 0.534702278157923 | 5.12 (raw 5.116919949371592) | 1507 | True |
| Codex (0.166.0) | GPT-6.2 Sol (Low) | low | 37.16 | 0.371599956554795 | 0.33 (raw 0.32526370956583217) | 432 | False |
| Codex (0.166.0) | GPT-6.2 Sol (Medium) | medium | 45.35 | 0.453516511893125 | 0.57 (raw 0.5717863807280066) | 506 | False |
| Codex (0.166.0) | GPT-6.2 Sol (High) | high | 47.46 | 0.47455238405561 | 0.76 (raw 0.7638440246776945) | 635 | False |
| Codex (0.166.0) | GPT-6.2 Sol (Xhigh) | xhigh | 49.79 | 0.497854108287173 | 0.90 (raw 0.8980194131553201) | 756 | True |
| Codex (0.166.0) | GPT-6.2 Sol (Max) | max | 48.62 | 0.486171442923862 | 1.22 (raw 1.2157296114476108) | 1051 | False |

### 5. Prices (USD per 1M tokens, Standard tier)

| API id | Input | Output | Cached input | 30m cache write | 12h cache write | Source |
|---|---|---|---|---|---|---|
| gpt-6.2-astra | $8.00 | $40.00 | $0.40 | $10.00 | $20.00 | https://developers.openai.com/api/docs/pricing (rendered table); confirmed on https://developers.openai.com/api/docs/models/gpt-6.2-astra and https://openai.com/index/introducing-gpt-6-2-astra-sol/ |
| gpt-6.2-sol | $2.00 | $10.00 | $0.10 | $2.50 | $5.00 | same pricing page; confirmed on https://developers.openai.com/api/docs/models/gpt-6.2-sol and the announcement |

**Your earlier figures are confirmed:** Astra $8 / $40 / $0.40 and Sol $2 / $10 / $0.10.

Other price facts from the same pages:
- **Long context:** "For requests with more than 272K input tokens, input and cache rates double and output costs 1.5 times the short-context rate for the full request." For Ultrafast the page gives explicit long-context rows: Astra $48 / $180 / $2.40, Sol $12 / $45 / $0.60 (promo).
- **Batch:** 50% of Standard. Astra is $4 / $20 / $0.20, Sol is $1 / $5 / $0.05.
- **Fast:** 2x Standard. Astra is $16 / $80 / $0.80, Sol is $4 / $20 / $0.20.
- **Ultrafast:** 3x Standard through 2027-02-28 (Astra $24 / $120 / $1.20, Sol $6 / $30 / $0.30), then 6x from 2027-03-01 (list: Astra $48 / $240 / $2.40, Sol $12 / $60 / $0.60).
- **Background requests:** eligible background requests are 30% below Standard for the 2h completion window and 40% below for the 8h window.
- **Regional processing:** 10% uplift.
- **AA:** the AA model pages embed the same prices (8 / 40 / 0.4 and 2 / 10 / 0.1) and list a context window of 1,000,000.

## 4. FrontierCode-AA 2.0, the code-writing component (added 2026-12-02)

The Coding Agent Index v2.1 is the equal-weight mean of three benchmarks: FrontierCode-AA 2.0 (writing code), Terminal-Bench 4.1 (terminal tasks) and SWE-Atlas-QnA-AA (answering questions about a codebase). phax's jobs write code, so the operator chose on 2026-12-02 to place Mistral Large 4 on FrontierCode-AA 2.0 (q-ml4-code-placement in the spec). AA shows these scores as integers.

Sources:

- Claude Code and Codex rows: https://artificialanalysis.ai/agents/coding-agents/comparisons/claude-code-vs-codex, its "Models" table (Index, FrontierCode-AA 2.0, Terminal-Bench 4.1, SWE-Atlas-QnA-AA, cost per task), read 2026-12-02. It gives no harness version.
- Mistral Vibe rows: AA's "FrontierCode-AA 2.0 Benchmark Score" chart of 2026-12-01, as the operator saved it. The chart gives FrontierCode only; Vibe's Terminal-Bench and QnA scores were not read.

| Harness | Model | Effort | FrontierCode-AA 2.0 | Terminal-Bench 4.1 | SWE-Atlas-QnA-AA | Index | Cost / task |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Claude Code | Claude Fable 5.2 | xhigh | 49 | 64 | 62 | 58 | $15.47 |
| Claude Code | Claude Fable 5.2 | high | 49 | 64 | 62 | 58 | $7.51 |
| Claude Code | Claude Opus 5.5 | max | 44 | 65 | 66 | 58 | $12.61 |
| Claude Code | Claude Fable 5.2 | max | 44 | 63 | 60 | 56 | $44.22 |
| Claude Code | Claude Sonnet 5.5 | max | 39 | 66 | 64 | 56 | $11.40 |
| Claude Code | Claude Fable 5.2 | medium | 36 | 60 | 64 | 53 | $2.89 |
| Claude Code | Claude Fable 5.1 | max | 33 | 58 | 66 | 52 | $11.70 |
| Claude Code | Claude Fable 5.2 | low | 31 | 53 | 60 | 48 | $2.49 |
| Claude Code | Claude Haiku 5.5 | max | 23 | 32 | 34 | 30 | $2.25 |
| Claude Code | GPT-6 Luna | max | 22 | 10 | 34 | 22 | $0.18 |
| Codex | GPT-6.2 Astra | max | 42 | 64 | 55 | 53 | $5.12 |
| Codex | GPT-6.2 Astra | xhigh | 43 | 62 | 54 | 53 | $3.20 |
| Codex | GPT-6.2 Astra | high | 42 | 60 | 55 | 52 | $2.37 |
| Codex | GPT-6.2 Astra | medium | 40 | 54 | 54 | 49 | $1.20 |
| Codex | GPT-6.2 Astra | low | 27 | 44 | 36 | 36 | $0.70 |
| Codex | GPT-6.2 Sol | max | 42 | 58 | 46 | 49 | $1.22 |
| Codex | GPT-6.2 Sol | xhigh | 40 | 58 | 51 | 50 | $0.90 |
| Codex | GPT-6.2 Sol | high | 38 | 54 | 51 | 47 | $0.76 |
| Codex | GPT-6.2 Sol | medium | 36 | 49 | 50 | 45 | $0.57 |
| Codex | GPT-6.2 Sol | low | 28 | 41 | 42 | 37 | $0.33 |
| Codex | GPT-6 Astra | max | 43 | 58 | 59 | 53 | $7.63 |
| Codex | GPT-6.1 Sol | max | 42 | 54 | 60 | 52 | $1.51 |
| Codex | GPT-6.1 Terra | max | 41 | 51 | 54 | 49 | $1.53 |
| Codex | GPT-6 Luna | max | 24 | 15 | 38 | 26 | $0.19 |
| Mistral Vibe | Mistral Large 4 | high | 20 | not read | not read | 41 (40.59, §2) | $1.34 (§2) |
| Mistral Vibe | Mistral Large 4 | medium | 18 | not read | not read | 30 (29.61, §2) | $1.02 (§2) |
| Mistral Vibe | GPT-6 Luna | max | 18 | not read | not read | 21 (21.35, §2) | $0.23 (§2) |

Reading:

- Mistral Large 4 at high (20) writes code at about half the level of Claude Sonnet 5.5 at max (39), and slightly below Claude Haiku 5.5 at max (23) and GPT-6 Luna in Codex (24). Its composite Index (41) rests on the two other components.
- On FrontierCode, Mistral Large 4 sits in Haiku 5.5's class, below it. Its Claude anchor is claude-haiku-5-5, efforts straight across, relation `downgrade`; no Claude request reaches it by equivalence (q-ml4-code-placement).
- Haiku 5.5 and Sonnet 5.5 have a max row only, and Large 4 has no low row: the placement compares the rows both sides have.
