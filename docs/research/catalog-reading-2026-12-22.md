# Catalog reading, 2026-12-22: Claude Opus 5.6 and Claude Sonnet 5.6

The facts a catalog refresh needs to add `claude-opus-5-6` and `claude-sonnet-5-6`, read on **2026-12-22** by a delegated agent of the operator's session. Same shape as `docs/research/catalog-reading-2026-12-01.md`. Every figure below was read on 2026-12-22 unless stated otherwise; "not published" means the source has no value for that cell.

**Two things change the ground under the catalog, not only the two new entries:**

1. **AA's Intelligence Index is now v5.1, and AA says "Scores are not directly comparable with v5.0.2."** Every v5.0.2 figure in `docs/model-catalog-record.md` (§3 anchors, §4 defaults) is on the old scale. §3 below re-reads all Claude heads and the Codex anchors on v5.1.
2. **On v5.1, two of the current Codex anchor targets no longer have a score:** GPT-6.2 Astra (AA: deprecated, `deprecatedTo: gpt-6-3-astra`) and GPT-6 Sol. GPT-6.1 Sol and GPT-6 Astra have none either. AA now lists GPT-6.3 Astra (released 2026-12-11), which the installed codex does not ship (context only).

## 1. The installed client: Claude Code 2.1.355

`claude --version` → `2.1.355 (Claude Code)`; binary `~/.local/share/claude/versions/2.1.355` (a symlink into `bundles/2.1.355@ade3ec381d7f.3fc5b8c9/claude.app/Contents/MacOS/claude`).

**The embedded model table.** It is not readable as a structured table any more: the binary holds the ids, pricing-tier names and `latest_per_family` only as interned strings with no structure around them. `claude-opus-5-6` and `claude-sonnet-5-6` occur in it, next to the tier names `tier_4_20_cache_read_0_20` and `tier_2_10_cache_read_0_10`, but which tier belongs to which id cannot be read from the bytes. Nothing was taken from it. The id ↔ price link is confirmed below from the cost each real call reported.

**Claude Code changelog** (https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md, latest version listed 2.1.355):

- **2.1.354**: "Added Claude Opus 5.6 (`claude-opus-5-6`), now the default Opus model on most plans and providers"; "Added Claude Sonnet 5.6 (`claude-sonnet-5-6`), now the default Sonnet model on most plans and providers"; "Changed Opus 5.5 and Sonnet 5.5 picks saved to your account to move to 5.6"; "Changed effort to start at medium on Opus 5.6 and Sonnet 5.6"; "On Enterprise plans, Opus 5.6 and Sonnet 5.6 are off at first, and an admin can turn them on"; "Changed (breaking) `sonnet`: Sonnet 5.6 gives an error if `CLAUDE_CODE_EXTRA_BODY` sets thinking to `disabled`"; "Changed the default Opus to one that requires data retention, unless your organization …" (cut off in the source excerpt); "Opus 5.6 and Sonnet 5.6 aren't available yet on Amazon Bedrock's Mantle endpoint".
- **2.1.355**: "Updated the `/claude-api` skill for Opus 5.6 and Sonnet 5.6 …"; alias fixes (`model: opus`/`sonnet` in skills; `/model` keeping a saved alias).
- **So the minimal Claude Code version for both ids is 2.1.354.** The changelog does not mention `ultracode` in 2.1.347–2.1.355; the excerpt read did not reach versions before 2.1.347.

**Effort flag.** `claude --help` lists `--effort <level>  Effort level for the current session (low, medium, high, xhigh, max)`. `ultracode` is not in the help.

### Real Claude Code calls, one per level

`claude -p --model <id> --effort <level> --output-format json "Reply with the single word OK." </dev/null`, run in an empty scratch folder on 2026-12-22 with Claude Code 2.1.355 (`--output-format json` was added so that `modelUsage` shows the model that answered). Every call wrote nothing to stderr unless the table says so.

| Model | Level | Exit | Answer | `modelUsage` key |
| --- | --- | --- | --- | --- |
| `claude-opus-5-6` | low | 0 | OK | `claude-opus-5-6` |
| `claude-opus-5-6` | medium | 0 | OK | `claude-opus-5-6` |
| `claude-opus-5-6` | high | 0 | OK | `claude-opus-5-6` |
| `claude-opus-5-6` | xhigh | 0 | OK | `claude-opus-5-6` |
| `claude-opus-5-6` | max | 0 | OK | `claude-opus-5-6` |
| `claude-sonnet-5-6` | low | 0 | OK | `claude-sonnet-5-6` |
| `claude-sonnet-5-6` | medium | 0 | OK | `claude-sonnet-5-6` |
| `claude-sonnet-5-6` | high | 0 | OK | `claude-sonnet-5-6` |
| `claude-sonnet-5-6` | xhigh | 0 | OK | `claude-sonnet-5-6` |
| `claude-sonnet-5-6` | max | 0 | OK | `claude-sonnet-5-6` |
| `claude-opus-5-6` | ultracode | 0 | OK, no warning | `claude-opus-5-6` |
| `claude-sonnet-5-6` | bogus (control) | 0 | OK; stderr: `Warning: Unknown --effort value 'bogus' — ignoring it and using the default effort. Valid values: low, medium, high, xhigh, max.` | `claude-sonnet-5-6` |
| `--model opus` (no effort) | — | 0 | OK | **`claude-opus-5-6`** |
| `--model sonnet` (no effort) | — | 0 | OK | **`claude-sonnet-5-6`** |

Reading:

- Both ids accept all five levels low, medium, high, xhigh and max (exit 0, answer OK). The JSON output does not echo the effort that was sent, so a call shows that Claude Code accepted the level, not what the API received.
- **Claude Code validates `--effort`:** an unknown value is ignored with a warning on stderr and the default is used, and the exit code stays 0. `ultracode` drew no warning, so Claude Code knows it as a level even though `--help` does not list it. Its prompt was also larger: the request wrote 19,965 tokens to the cache against 13,425 at low to max (the cache read was 14,403 in both), so about 6.5K more prompt tokens. That fits ultracode adding its dynamic-workflow instructions. It was tried on Opus 5.6 only.
- **Aliases:** `opus` now resolves to `claude-opus-5-6` and `sonnet` to `claude-sonnet-5-6` on this account.
- **Prices applied by Claude Code:** for every call, the `costUSD` that Claude Code reported equals input × list price + output × list price + cache read + 5m/1h cache writes, at Opus 5.6 $4 / $20 / $0.20 / $5 / $8 and Sonnet 5.6 $2 / $10 / $0.10 / $2.50 / $4 per MTok, to the last digit. Those are the `tier_4_20_cache_read_0_20` and `tier_2_10_cache_read_0_10` prices, the same tiers as Opus 5.5 and Sonnet 5.5.
- `modelUsage` reports `contextWindow` 1,000,000 and `maxOutputTokens` 128,000 for both ids.

## 2. Anthropic

Sources: https://platform.claude.com/docs/en/about-claude/models/overview (served as /docs/en/models/overview), https://platform.claude.com/docs/en/models/opus-5-6/overview, https://platform.claude.com/docs/en/models/sonnet-5-6/overview, https://platform.claude.com/docs/en/about-claude/pricing, https://platform.claude.com/docs/en/about-claude/model-deprecations, https://platform.claude.com/docs/en/build-with-claude/effort, the two "What's new" pages, and the announcement https://www.anthropic.com/claude-opus-5-6-and-sonnet-5-6 (read through a summarising fetch, so its figures are quoted as that fetch returned them; they match AA's data in §3).

### Ids, dates, limits

| Fact | Claude Opus 5.6 | Claude Sonnet 5.6 |
| --- | --- | --- |
| Claude API id | `claude-opus-5-6` | `claude-sonnet-5-6` |
| Dated variant | **None.** "Every Claude model ID is a pinned snapshot, including the dateless IDs used from the 4.6 generation on." The alias row repeats the same id | same |
| Bedrock id | `global.anthropic.claude-opus-5-6` (bedrock-runtime only; not yet on Mantle) | `global.anthropic.claude-sonnet-5-6` |
| Released | December 21, 2026 | December 21, 2026 |
| Status | Active (latest) | Active (latest) |
| Retirement | Not sooner than December 21, 2027 | Not sooner than December 21, 2027 |
| Context window | 1M tokens | 1M tokens |
| Max output | 128K tokens (sync Messages API). The `output-300k-2026-03-24` batch beta has **no effect** on it | same |
| Thinking | Adaptive (always on) | Adaptive (always on) |
| Efforts | "supports all five effort levels" (low, medium, high, xhigh, max) | "supports all five effort levels" |
| API default effort | `medium` | `medium` |
| Knowledge cutoff | Oct 2026 (reliable and training) | Oct 2026 |
| Comparative latency | Moderate | Fast |
| Data retention | **Requires 30-day data retention** unless the org is eligible for ZDR; otherwise the API answers 400 | no such requirement stated |

The models overview now recommends starting with Opus 5.6 "for most workloads", and Fable 5.2 "when your evals on Claude Opus 5.6 at higher effort still fall short". Its latest-models table is Fable 5.2, Opus 5.6, Sonnet 5.6 and Haiku 5.5.

### Prices (USD per MTok, standard tier, from the pricing page's "Model pricing" table)

| Model | Input | 5m cache write | 1h cache write | Cache hit | Output |
| --- | --- | --- | --- | --- | --- |
| **Claude Opus 5.6** | $4 | $5 | $8 | $0.20 (0.05×) | $20 |
| Claude Opus 5.5 | $4 | $5 | $8 | $0.20 (0.05×) | $20 |
| **Claude Sonnet 5.6** | $2 | $2.50 | $4 | $0.10 (0.05×) | $10 |
| Claude Sonnet 5.5 | $2 | $2.50 | $4 | $0.10 (0.05×) | $10 |
| Claude Fable 5.2 | $8 | $10 | $16 | $0.20 (0.025×) | $40 |
| Claude Haiku 5.5 (prompt ≤100K / >100K) | $0.10 / $0.50 | $0.125 / $0.625 | $0.20 / $1 | $0.01 / $0.05 | $0.50 / $2.50 |

Same prices as the 5.5 generation: the 5.6 models sit in the same tiers. Batch is 50% (Opus 5.6 $2 / $10, Sonnet 5.6 $1 / $5). Fast mode for Opus 5.6 is $8 / $40, applied on Claude Models on Google Cloud (Anthropic managed); the announcement says it is "coming soon to the native Claude Platform". Sonnet 5.6 has no fast-mode price. US-only inference is 1.1×. The whole 1M context is at the standard price.

### Status of Opus 5.5 and Sonnet 5.5

The model-deprecations table lists `claude-opus-5-5` as **Active**, not deprecated, retiring not sooner than September 22, 2027, and `claude-sonnet-5-5` as **Active**, not deprecated, retiring not sooner than September 28, 2027. Neither is marked legacy. The announcement says they "remain available with their existing classifiers" and act as server-side fallbacks: Opus 5.6's cryptography and LLM-pretraining refusals go to Opus 5.5, and Sonnet 5.6's biology and cryptography refusals go to Sonnet 5.5. Anthropic now recommends `claude-opus-5-6` as the replacement for the deprecated Opus 4.5 ("or `claude-opus-5-5`" for organisations that cannot meet 5.6's retention requirement), and `claude-sonnet-5-6` for Sonnet 4.5.

Only AA (§3) flags Opus 5.5 and Sonnet 5.5 as deprecated (`deprecatedTo` 5.6). The vendor does not.

### Breaking API changes vs 5.5 (from the "What's new" pages)

Both say they accept the same thinking, effort and tool-choice settings as 5.5, with the exceptions below.

- **Both:** editing earlier turns returns a 400 "bound to a different conversation" error by default when thinking blocks are sent back; structured outputs or strict tools can end with the `schema_enforcement_failed` stop reason; most nonstandard JSON-Schema keywords (for example `nullable`) answer 400; `computer_20251124` answers 400 (use `computer_toolset_20260801`); MCP-connector server names such as `localhost:8080` answer 400; the batch extended-output beta is not available.
- **Opus 5.6 only:** 30-day data retention is required (400 otherwise); `speed: "fast"` errors where fast mode is unavailable.
- **Sonnet 5.6 only:** **thinking cannot be disabled**: `thinking: {"type": "between_tools"}`, which turned thinking off on Sonnet 5.5, answers 400 (`"thinking.type.between_tools" is not supported for this model.`), and so does `"disabled"`. Responses can start with thinking blocks, which count toward `max_tokens`. The advisor tool refuses Sonnet 5.5 as an advisor. **The default effort drops from `high` (Sonnet 5.5 on the API) to `medium`.**
- **Behaviour:** "a level doesn't mean the same amount of thinking" as on 5.5, so retest effort. Thinking summaries arrive after the reasoning ends, not streamed. 5.6 thinking blocks do not carry over to other models (Sonnet 5.6's carry over to Opus 5.6 only). Opus 5.6 writes more concisely and may read more in research. The API adds a note on the model's writing speed to the system prompt (not billed, but it counts toward the context window).

For phax, the one that can bite is the Claude Code changelog's "`sonnet`: Sonnet 5.6 gives an error if `CLAUDE_CODE_EXTRA_BODY` sets thinking to `disabled`".

### Vendor claims on speed and cost per task

From the announcement:

- **AA Intelligence Index:** Opus 5.6 at medium scores 59, against 45 for Opus 5.5, and Sonnet 5.6 at medium scores 49, against 28 for Sonnet 5.5, "both at lower cost per task". At high effort, Opus 5.6 "matches GPT-6.3 Astra's best score (61) at about one-third of the cost".
- **FrontierCode 2.0:** Opus 5.6 at medium scores 56% "at a lower cost per rollout than" Opus 5.5's 31%. Sonnet 5.6 at medium scores 47% for $0.59 per rollout, against 15% for $0.37 on Sonnet 5.5. At low effort, Sonnet 5.6 scores 42% for $0.48.
- **Claude Code:** Sonnet 5.6 "costs around 10% more at default levels in Claude Code" because it pulls more tools into its context.
- **Customer claims:**
  - Factory: Sonnet 5.6 at medium used about 45% fewer output tokens than at high, with similar output.
  - Samaya: Sonnet 5.6 gave Opus 5.5-level results in about half the time.
  - Tenable: Opus 5.6 took 6–9 turns, against 16–24 for Opus 5.5.
- **Benchmark table** ("highest effort setting where reported"):
  - AA Intelligence Index v5.1: Opus 5.6 65, Opus 5.5 55, Sonnet 5.6 59, Sonnet 5.5 52.
  - FrontierCode 2.0 Main: Opus 5.6 57.6% (xhigh), Opus 5.5 47.3%, Sonnet 5.6 52.1% (xhigh), Sonnet 5.5 42.2%.
  - Terminal-Bench 4.1: Opus 5.6 73.0%, Opus 5.5 69.2%, Sonnet 5.6 67.9%, Sonnet 5.5 68.8%.

## 3. Artificial Analysis Intelligence Index v5.1

- **Version shown: `Artificial Analysis Intelligence Index v5.1`.** The site's changelog badge, which AA removes after 2027-01-01, reads: "Intelligence Index v5.0.2 → v5.1: FrontierPhysics replaces CritPt v2 (Hard Subset) at 10% in the Science category, AutomationBench-AA moves from v1.0.6 to v1.5, and GDP.pdf v1.0 becomes GDP.pdf v1.1. **Scores are not directly comparable with v5.0.2.**"
- v5.1 incorporates 9 evaluations: AA-Briefcase v1.1, AutomationBench-AA v1.5, Terminal-Bench 4.1, FrontierCode-AA 2.0, AA-Omniscience v1.1, GDP.pdf v1.1, HLE-Diamond, FrontierPhysics and Terminal-Bench-Science.
- **Where the values come from:** the per-variant data embedded in each model page, `https://artificialanalysis.ai/models/<release-slug>`, read on 2026-12-22. The fields are `intelligenceIndex`, `canonicalIntelligenceIndexTokenCount` (the tokens used to run the whole index, the verbosity and energy proxy) and `intelligenceIndexCost.total` (the USD cost to run the index). `frontiercode20` is the FrontierCode-AA 2.0 score from the Intelligence Index run, not from a Coding Agent Index harness row. Slugs read: claude-opus-5-6, claude-sonnet-5-6, claude-opus-5-5, claude-sonnet-5-5, claude-fable-5-2, claude-haiku-5-5, gpt-6-2-sol, gpt-6-2-astra, gpt-6-1-terra, gpt-6-sol, gpt-6-luna, gpt-6-1-sol, gpt-6-astra, gpt-6-3-astra. gpt-6-3-sol returned 404.
- **Effort names and defaults:** AA uses low, medium, high, xhigh and max, plus non-reasoning. There is no ultra or ultracode variant. GPT-6.3 Astra also has a "persistent" variant, which has no index score. AA's `defaultEffort` is medium for Opus 5.6, Sonnet 5.6, Opus 5.5 and Haiku 5.5, and **high** for Sonnet 5.5 and Fable 5.2.
- **Releases:** AA gives a `releaseDate` of 2026-12-21 for both 5.6 models, and 2026-12-11 for GPT-6.3 Astra.

| Model | AA variant slug | Effort | Intelligence Index v5.1 | Output tokens to run the index (of which reasoning) | Cost to run the index (USD) | FrontierCode-AA 2.0 (×100) | AA deprecated flag |
|---|---|---|---|---|---|---|---|
| Claude Opus 5.6 | `claude-opus-5-6-low` | low | 58.71 (raw 58.7071304407288) | 23.4M (8.8M) | 1029.64 | 54.3 | False |
| Claude Opus 5.6 | `claude-opus-5-6-medium` | medium | 58.91 (raw 58.9123694324357) | 27.0M (11.4M) | 1173.36 | 52.9 | False |
| Claude Opus 5.6 | `claude-opus-5-6-high` | high | 61.20 (raw 61.2017898455013) | 35.2M (16.4M) | 1561.21 | 53.2 | False |
| Claude Opus 5.6 | `claude-opus-5-6-xhigh` | xhigh | 61.99 (raw 61.9853089762242) | 52.5M (27.5M) | 2410.05 | 53.2 | False |
| Claude Opus 5.6 | `claude-opus-5-6` | max | 64.82 (raw 64.8220829086377) | 154.2M (100.3M) | 7844.13 | 50.9 | False |
| Claude Sonnet 5.6 | `claude-sonnet-5-6-low` | low | 45.92 (raw 45.9235210984581) | 17.9M (7.1M) | 390.64 | 44.6 | False |
| Claude Sonnet 5.6 | `claude-sonnet-5-6-medium` | medium | 49.07 (raw 49.0657375386896) | 23.2M (10.2M) | 509.91 | 48.2 | False |
| Claude Sonnet 5.6 | `claude-sonnet-5-6-high` | high | 54.25 (raw 54.2498241094267) | 41.9M (22.8M) | 964.63 | 52.4 | False |
| Claude Sonnet 5.6 | `claude-sonnet-5-6-xhigh` | xhigh | 57.40 (raw 57.3980468690018) | 74.4M (46.6M) | 1862.13 | 51.1 | False |
| Claude Sonnet 5.6 | `claude-sonnet-5-6` | max | 59.14 (raw 59.1400012794192) | 158.5M (107.7M) | 4953.58 | 48.9 | False |
| Claude Opus 5.5 | `claude-opus-5-5-low` | low | 31.77 (raw 31.7665146569328) | 17.2M (6.5M) | 785.80 | 15.8 | True |
| Claude Opus 5.5 | `claude-opus-5-5-medium` | medium | 44.71 (raw 44.7075793419515) | 39.6M (20.6M) | 1909.44 | 33.1 | True |
| Claude Opus 5.5 | `claude-opus-5-5-high` | high | 47.64 (raw 47.6419973115874) | 54.3M (31.2M) | 2703.71 | 35.9 | True |
| Claude Opus 5.5 | `claude-opus-5-5-xhigh` | xhigh | 53.57 (raw 53.5729037882185) | 101.1M (68.3M) | 5019.27 | 44.2 | True |
| Claude Opus 5.5 | `claude-opus-5-5` | max | 55.13 (raw 55.1326026904028) | 212.2M (168.2M) | 9364.86 | 46.9 | True |
| Claude Sonnet 5.5 | `claude-sonnet-5-5-low` | low | 23.09 (raw 23.0915454560917) | 18.8M (7.2M) | 413.97 | 7.1 | True |
| Claude Sonnet 5.5 | `claude-sonnet-5-5-medium` | medium | 27.87 (raw 27.8701246680907) | 27.3M (12.7M) | 607.46 | 11.0 | True |
| Claude Sonnet 5.5 | `claude-sonnet-5-5-high` | high | 37.67 (raw 37.6668881691849) | 54.8M (33.1M) | 1272.62 | 25.5 | True |
| Claude Sonnet 5.5 | `claude-sonnet-5-5-xhigh` | xhigh | 46.40 (raw 46.3952173084171) | 116.0M (81.0M) | 3141.51 | 35.6 | True |
| Claude Sonnet 5.5 | `claude-sonnet-5-5` | max | 51.96 (raw 51.9579804656421) | 338.3M (272.8M) | 8676.14 | 41.9 | True |
| Claude Fable 5.2 | `claude-fable-5-2-low` | low | 50.64 (raw 50.6421645700685) | 31.8M (14.7M) | 2468.28 | 38.4 | False |
| Claude Fable 5.2 | `claude-fable-5-2-medium` | medium | 53.54 (raw 53.5376399869308) | 38.7M (19.1M) | 3033.91 | 41.3 | False |
| Claude Fable 5.2 | `claude-fable-5-2-high` | high | 58.05 (raw 58.0533971742478) | 86.7M (52.9M) | 7218.60 | 49.1 | False |
| Claude Fable 5.2 | `claude-fable-5-2-xhigh` | xhigh | 58.99 (raw 58.9850085111108) | 147.3M (99.9M) | 12391.18 | 47.6 | False |
| Claude Fable 5.2 | `claude-fable-5-2` | max | 61.62 (raw 61.6210085199667) | 272.7M (202.5M) | 23285.61 | 48.8 | False |
| Claude Haiku 5.5 | `claude-haiku-5-5-low` | low | 17.17 (raw 17.1695616775473) | 29.3M (17.5M) | 111.49 | 8.0 | False |
| Claude Haiku 5.5 | `claude-haiku-5-5-medium` | medium | 22.10 (raw 22.1049688065803) | 52.9M (35.1M) | 273.45 | 16.1 | False |
| Claude Haiku 5.5 | `claude-haiku-5-5-high` | high | 26.26 (raw 26.2634377735964) | 90.6M (65.8M) | 500.97 | 23.2 | False |
| Claude Haiku 5.5 | `claude-haiku-5-5-xhigh` | xhigh | 31.21 (raw 31.206458614232) | 152.5M (121.1M) | 814.24 | 29.9 | False |
| Claude Haiku 5.5 | `claude-haiku-5-5` | max | 34.05 (raw 34.0514162343535) | 304.1M (260.2M) | 1440.89 | 34.9 | False |
| GPT-6.2 Sol | `gpt-6-2-sol-low` | low | 35.91 (raw 35.9125644548588) | 5.6M (1.2M) | 150.11 | 31.4 | False |
| GPT-6.2 Sol | `gpt-6-2-sol-medium` | medium | 47.89 (raw 47.8942122420326) | 12.6M (4.8M) | 324.08 | 41.4 | False |
| GPT-6.2 Sol | `gpt-6-2-sol-high` | high | 51.06 (raw 51.0594778465979) | 20.4M (10.6M) | 466.81 | 40.2 | False |
| GPT-6.2 Sol | `gpt-6-2-sol-xhigh` | xhigh | 51.79 (raw 51.7941421673906) | 30.2M (19.4M) | 598.09 | 42.8 | False |
| GPT-6.2 Sol | `gpt-6-2-sol` | max | 53.81 (raw 53.8089402758824) | 57.3M (43.5M) | 1014.39 | 44.4 | False |
| GPT-6.2 Astra | `gpt-6-2-astra-low` | low | not published (null) | not published | not published | 32.7 | True |
| GPT-6.2 Astra | `gpt-6-2-astra-medium` | medium | not published (null) | not published | not published | 46.6 | True |
| GPT-6.2 Astra | `gpt-6-2-astra-high` | high | not published (null) | not published | not published | 47.1 | True |
| GPT-6.2 Astra | `gpt-6-2-astra-xhigh` | xhigh | not published (null) | not published | not published | 49.0 | True |
| GPT-6.2 Astra | `gpt-6-2-astra` | max | not published (null) | not published | not published | 45.4 | True |
| GPT-6.1 Terra | `gpt-6-1-terra-non-reasoning` | non-reasoning | 28.21 (raw 28.2089352768765) | 7.9M (0.0M) | 179.68 | 33.4 | False |
| GPT-6.1 Terra | `gpt-6-1-terra-low` | low | 25.02 (raw 25.0242179884643) | 4.7M (1.5M) | 62.58 | 24.5 | False |
| GPT-6.1 Terra | `gpt-6-1-terra-medium` | medium | 33.70 (raw 33.6983098706993) | 11.3M (5.3M) | 148.52 | 34.5 | False |
| GPT-6.1 Terra | `gpt-6-1-terra-high` | high | 37.93 (raw 37.9312786790921) | 18.1M (10.2M) | 228.90 | 37.5 | False |
| GPT-6.1 Terra | `gpt-6-1-terra-xhigh` | xhigh | 41.07 (raw 41.0686596540158) | 31.5M (21.6M) | 356.48 | 36.9 | False |
| GPT-6.1 Terra | `gpt-6-1-terra` | max | 46.99 (raw 46.9858536044553) | 94.2M (78.2M) | 932.54 | 42.1 | False |
| GPT-6 Sol | `gpt-6-sol-non-reasoning` | non-reasoning | not published (null) | not published | not published | not published | True |
| GPT-6 Sol | `gpt-6-sol-low` | low | not published (null) | not published | not published | not published | True |
| GPT-6 Sol | `gpt-6-sol-medium` | medium | not published (null) | not published | not published | not published | True |
| GPT-6 Sol | `gpt-6-sol-high` | high | not published (null) | not published | not published | not published | True |
| GPT-6 Sol | `gpt-6-sol-xhigh` | xhigh | not published (null) | not published | not published | not published | True |
| GPT-6 Sol | `gpt-6-sol` | max | not published (null) | not published | not published | 35.6 | True |
| GPT-6 Luna | `gpt-6-luna-non-reasoning` | non-reasoning | 9.00 (raw 8.99641589286335) | 8.9M (0.0M) | 91.58 | 1.6 | False |
| GPT-6 Luna | `gpt-6-luna-low` | low | 8.92 (raw 8.92492523894711) | 4.3M (2.1M) | 4.71 | 2.2 | False |
| GPT-6 Luna | `gpt-6-luna-medium` | medium | 16.28 (raw 16.2768997184439) | 20.2M (13.2M) | 35.13 | 12.8 | False |
| GPT-6 Luna | `gpt-6-luna-high` | high | 18.77 (raw 18.7714935364878) | 35.7M (26.1M) | 68.08 | 18.6 | False |
| GPT-6 Luna | `gpt-6-luna-xhigh` | xhigh | 20.57 (raw 20.5705904258077) | 50.1M (38.9M) | 102.55 | 18.4 | False |
| GPT-6 Luna | `gpt-6-luna` | max | 24.39 (raw 24.3862418614957) | 98.8M (84.3M) | 180.51 | 25.2 | False |
| GPT-6.1 Sol | `gpt-6-1-sol-low` | low | not published (null) | not published | not published | 20.2 | True |
| GPT-6.1 Sol | `gpt-6-1-sol-medium` | medium | not published (null) | not published | not published | 33.4 | True |
| GPT-6.1 Sol | `gpt-6-1-sol-high` | high | not published (null) | not published | not published | 36.7 | True |
| GPT-6.1 Sol | `gpt-6-1-sol-xhigh` | xhigh | not published (null) | not published | not published | 38.5 | True |
| GPT-6.1 Sol | `gpt-6-1-sol` | max | not published (null) | not published | not published | 40.6 | True |
| GPT-6 Astra | `gpt-6-astra-low` | low | not published (null) | not published | not published | 26.2 | True |
| GPT-6 Astra | `gpt-6-astra-medium` | medium | not published (null) | not published | not published | 36.6 | True |
| GPT-6 Astra | `gpt-6-astra-high` | high | not published (null) | not published | not published | 40.1 | True |
| GPT-6 Astra | `gpt-6-astra-xhigh` | xhigh | not published (null) | not published | not published | 41.4 | True |
| GPT-6 Astra | `gpt-6-astra` | max | not published (null) | not published | not published | 42.4 | True |
| GPT-6.3 Astra | `gpt-6-3-astra-low` | low | 38.63 (raw 38.6282534911332) | 3.3M (0.3M) | 320.62 | 23.3 | False |
| GPT-6.3 Astra | `gpt-6-3-astra-medium` | medium | 53.68 (raw 53.6787721354343) | 7.6M (1.7M) | 832.75 | 44.8 | False |
| GPT-6.3 Astra | `gpt-6-3-astra-high` | high | 57.64 (raw 57.6399601431962) | 14.6M (5.8M) | 1688.99 | 45.0 | False |
| GPT-6.3 Astra | `gpt-6-3-astra-xhigh` | xhigh | 58.93 (raw 58.9294033955331) | 23.5M (12.6M) | 2491.69 | 44.6 | False |
| GPT-6.3 Astra | `gpt-6-3-astra` | max | 61.46 (raw 61.4582919833131) | 62.1M (45.7M) | 6134.97 | 48.4 | False |
| GPT-6.3 Astra | `gpt-6-3-astra-persistent` | persistent | not published (null) | not published | not published | 48.1 | False |

**Not published on v5.1:**

- **GPT-6.2 Astra:** no variant has a score. AA marks it deprecated, `deprecatedTo: gpt-6-3-astra`. Its FrontierCode-AA 2.0 values are still listed.
- **GPT-6.1 Sol and GPT-6 Astra:** no variant has a score. Both are deprecated on AA.
- **GPT-6 Sol:** no variant has a score, and only max has a FrontierCode value.
- **No v5.1 token or cost figures** exist for the variants above.
- **Missing variants:** AA lists no non-reasoning variant for any Claude model.
- **The Coding Agent Index (https://artificialanalysis.ai/agents) was not read.** The download broke off twice (curl exit 56), and the text capture has no Claude Code rows. Its version string is still "Coding Agent Index v2.1". Whether AA has Claude Code rows for 5.6 is unknown.

**Comparisons on v5.1 (low / medium / high / xhigh / max):**

| Model | Intelligence Index v5.1 | Output tokens to run the index (M) |
| --- | --- | --- |
| Claude Opus 5.6 | 58.71 / 58.91 / 61.20 / 61.99 / 64.82 | 23.4 / 27.0 / 35.2 / 52.5 / 154.2 |
| Claude Opus 5.5 | 31.77 / 44.71 / 47.64 / 53.57 / 55.13 | 17.2 / 39.6 / 54.3 / 101.1 / 212.2 |
| Claude Sonnet 5.6 | 45.92 / 49.07 / 54.25 / 57.40 / 59.14 | 17.9 / 23.2 / 41.9 / 74.4 / 158.5 |
| Claude Sonnet 5.5 | 23.09 / 27.87 / 37.67 / 46.40 / 51.96 | 18.8 / 27.3 / 54.8 / 116.0 / 338.3 |
| Claude Fable 5.2 | 50.64 / 53.54 / 58.05 / 58.99 / 61.62 | 31.8 / 38.7 / 86.7 / 147.3 / 272.7 |
| Claude Haiku 5.5 | 17.17 / 22.10 / 26.26 / 31.21 / 34.05 | — |
| GPT-6.2 Sol | 35.91 / 47.89 / 51.06 / 51.79 / 53.81 | — |
| GPT-6.1 Terra | 25.02 / 33.70 / 37.93 / 41.07 / 46.99 | — |
| GPT-6 Luna | 8.92 / 16.28 / 18.77 / 20.57 / 24.39 | — |

Reading:

- **Opus 5.6 scores above Fable 5.2 at every effort** on v5.1, at half Fable's per-token price and with fewer output tokens at every effort. Its ladder is nearly flat from low (58.71) to medium (58.91). Its FrontierCode-AA 2.0 is highest at low (54.3) and lowest at max (50.9).
- **Sonnet 5.6 scores above Opus 5.5 at every effort**, for example low 45.92 against Opus 5.5 medium 44.71, and medium 49.07 against Opus 5.5 high 47.64. This bears on the built-in defaults: Opus 5.5 high for code review, adjust, decide and authoring, and Sonnet 5.5 medium for compliance and verdicts.
- Against their predecessors at the same effort, Opus 5.6 uses fewer output tokens from medium up, and Sonnet 5.6 uses fewer at every level.
- The 5.6 models give the Codex anchors new nearest neighbours. GPT-6.2 Sol (53.81 at max) now sits between Sonnet 5.6 high (54.25) and Sonnet 5.6 medium (49.07), and below Opus 5.6 at every effort. GPT-6.1 Terra at max (46.99) sits below Sonnet 5.6 at medium. These are figures only; the catalog's re-anchoring rule decides.
- Every v5.0.2 → v5.1 shift of the existing heads is downward (for example Opus 5.5 max 59.12 → 55.13, Sonnet 5.5 max 54.73 → 51.96, Fable 5.2 max 64.77 → 61.62). Checked for the current anchor pairs (GPT-6.2 Sol ↔ Opus 5.5, GPT-6.1 Terra ↔ Sonnet 5.5), each effort keeps the same side, so the change of scale alone flips no existing upgrade/downgrade edge; GPT-6.2 Astra ↔ Fable 5.2 cannot be checked (Astra unscored).

## 4. Things to watch

- **Sonnet 5.5's default effort:** the API default is `high` (effort page; AA agrees), while phax's catalog records `medium` as Claude Code 2.1.332's table default. Claude Code may start Sonnet 5.5 at a different level from the API. Fable 5.2 has the same split: the API default is `high`, the catalog says `medium`.
- **Opus 5.6 requires 30-day data retention.** A ZDR organisation that is not eligible gets a 400 error on `opus`. Claude Code 2.1.354 says the default Opus now "requires data retention, unless your organization …".
- **Enterprise plans:** both 5.6 models are off until an admin turns them on (Claude Code 2.1.354). On such an org, the `opus` and `sonnet` aliases may not reach 5.6.
- **GPT-6.3 Astra** (AA 61.46 at max, $8 / $40) is the model Anthropic compares against. Codex 0.179.0's bundled catalog lists it (§5); the installed 0.172.0 does not.

## 5. Codex 0.179.0, its bundled catalog

Read by the operator's session on 2026-12-22 from the npm package `@openai/codex@0.179.0-darwin-arm64` (published 2026-12-17, the `latest` dist-tag), unpacked and not run: the `"models": [` JSON that the binary embeds. The installed Codex is 0.172.0, whose catalog has no `gpt-6.3-astra`.

| Slug | Visibility | Efforts | Default | Upgrade to | Min. client | Context |
| --- | --- | --- | --- | --- | --- | --- |
| `gpt-6.3-astra` | list | low, medium, high, xhigh, max, ultra, persistent | low | — | 0.177.0 | 272,000 (max 872,000) |
| `gpt-6.2-sol` | list | low, medium, high, xhigh, max, ultra | low | — | 0.166.0 | 500,000 |
| `gpt-6.2-astra` | list | low, medium, high, xhigh, max, ultra | low | — | 0.166.0 | 272,000 |
| `gpt-6.1-terra` | list | low, medium, high, xhigh, max, ultra | low | — | 0.153.0 | 500,000 |
| `gpt-6-luna` | list | low, medium, high, xhigh, max | medium | — | 0.155.0 | 272,000 |

`gpt-6.3-astra` is the only slug new since codex 0.172.0. Codex still lists `gpt-6.2-astra`, with no upgrade, although AA marks it deprecated. `persistent` is a new Codex effort ("Keep working on long-running tasks"), and no other slug offers it. AA prices GPT-6.3 Astra at $8 / $40 per million tokens.

## Sources (all read 2026-12-22)

- Claude Code 2.1.355: `claude --help`, `claude --version`, the real calls in §1; https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md
- https://platform.claude.com/docs/en/about-claude/models/overview
- https://platform.claude.com/docs/en/models/opus-5-6/overview
- https://platform.claude.com/docs/en/models/sonnet-5-6/overview
- https://platform.claude.com/docs/en/models/opus-5-6/whats-new-opus-5-6
- https://platform.claude.com/docs/en/models/sonnet-5-6/whats-new-sonnet-5-6
- https://platform.claude.com/docs/en/about-claude/pricing
- https://platform.claude.com/docs/en/about-claude/model-deprecations
- https://platform.claude.com/docs/en/build-with-claude/effort
- https://www.anthropic.com/claude-opus-5-6-and-sonnet-5-6
- https://artificialanalysis.ai/models/<slug> for each slug listed in §3
- https://artificialanalysis.ai/evaluations/artificial-analysis-intelligence-index (version strings only)
- https://artificialanalysis.ai/agents (not read; see §3)
