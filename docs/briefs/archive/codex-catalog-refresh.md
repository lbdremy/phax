# Brief — refresh the Codex catalog, and route only to models the account serves

Status: landed, 2026-12-02 (#292, `catalog-refresh`). Owner: roadmap session.

## Why

The Codex adapter went unused for weeks: until #282 (2026-11-30) it ran the first `openai-gpt`
model of `providers.json` whatever routing chose, and the real e2e's Codex suite ran on Claude Code.
Now that routing's choice reaches Codex, two gaps show:

1. **The catalog is stale.** The last Codex refresh in `docs/model-catalog.md` is 2026-09-23, read
   from the codex 0.156.1 bundled catalog. The installed codex is 0.165.0. The catalog lists
   `gpt-6-sol`, `gpt-6-luna`, `gpt-6-astra` and `gpt-5.5` as active and `gpt-5.6-luna`,
   `gpt-5.6-terra`, `gpt-5.6-sol` as deprecated; ids, effort ladders, statuses, anchors and costs
   have not been checked since.
2. **phax does not know which models an account serves.** On this machine, a free ChatGPT-account
   Codex serves `gpt-6-luna`, `gpt-5.6-terra` and `gpt-5.6-luna` only (listed in
   `~/.codex/models_cache.json`; `gpt-reserve` and `codex-auto-review` are hidden there). Codex
   refuses `gpt-6-sol` and `gpt-5.5` with "The '<model>' model is not supported when using Codex
   with a ChatGPT account." Routing still picks them for most anchors, so a Codex phase fails on
   such an account unless its anchor lands on Luna (claude-sonnet-5 at medium and above).

## What to settle

- **The refresh.** Read the codex binary's bundled catalog (the installed one; `docs/model-catalog.md`
  §1 names the sources) for ids, effort ladders, `visibility`, `upgrade` and `minimal_client_version`;
  update `src/domain/routing/defaults.ts`, re-anchor against the Claude hub on the current
  Artificial Analysis read, follow "defaults follow the catalog on cost", and add the refresh log row.
- **Effort mapping.** `mapReasoningEffort` (src/domain/session/codexFlags.ts) clamps `xhigh` and
  `max` to `high` ("Codex does not accept xhigh") and sends an unknown level such as `ultra` as
  `medium`, while the catalog lists `xhigh`, `max` and `ultra` for GPT-6 models. Check what codex
  0.165.0 accepts and map each level straight across, or refuse it.
- **Models the account serves.** The open question. Candidates, each to be framed by what it
  abandons:
  - read the account-served list from `~/.codex/models_cache.json` at routing time (Codex's own
    cache, not its credentials; it may be stale or absent);
  - let the operator declare it, as the `openai-gpt` models of `providers.json`, which
    `phax agent setup providers --write` could fill from that cache;
  - leave routing as is and turn Codex's refusal into a clear phax refusal naming the served models.
- **The e2e.** `tests/e2e/helpers/providers.ts` pins Codex's suite to claude-sonnet-5 at medium
  (gpt-6-luna) because of the free account. Whatever the refresh decides, keep a pair any account
  tier serves, and say so there.

## Constraints

- Never read `~/.codex/auth.json` or any credential; `models_cache.json` lists models only.
- Do not run a downloaded binary; read the installed one's bundled catalog.
- A catalog change that moves a built-in default needs the closing phase re-pointing the defaults
  by cost (review, compliance, adjust, extract).
- New persisted fields are required, enums explicit per variant, no back-compat shims.
