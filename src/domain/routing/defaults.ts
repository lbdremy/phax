import type { ModelRouting } from "../../schemas/modelRouting.js";
import type { ProviderConfig } from "../../schemas/providerConfig.js";

export const DEFAULT_MODEL_ROUTING: ModelRouting = {
  version: 2,
  providerPriority: ["mistral-vibe", "codex-cli", "claude-code"],
  allowDowngrade: true,
  equivalence: {
    // Keys are listed newest first, in catalog order: hub → spoke takes the
    // first exact edge in this order, so a Claude entry anchored by several
    // spokes reaches the newest one.
    //
    // Every active Codex spoke is anchored on the Artificial Analysis
    // Intelligence Index v5.0.2, read 2026-12-01
    // (docs/research/catalog-reading-2026-12-01.md), to the Claude entry
    // closest on the efforts both sides score. Efforts map straight across and
    // `ultra` anchors to `max`, so `ultracode` stays Claude-only. `equivalent`
    // within one point; otherwise the honest relation, stated hub → spoke (a
    // spoke above its anchor is an `upgrade`). An effort AA does not score
    // (every `ultra`, GPT-6 Sol below `max`) takes the relation measured at its
    // nearest scored effort and is marked inferred in docs/model-catalog-record.md §3.
    //
    // GPT-6.2 Sol, low/medium/high/xhigh/max: 40.55/52.43/54.84/55.63/57.26 vs
    // Opus 5.5 34.75/48.26/51.79/57.52/59.12.
    "gpt-6.2-sol": {
      low: { claude: "claude-opus-5-5", effort: "low", relation: "upgrade" },
      medium: { claude: "claude-opus-5-5", effort: "medium", relation: "upgrade" },
      high: { claude: "claude-opus-5-5", effort: "high", relation: "upgrade" },
      xhigh: { claude: "claude-opus-5-5", effort: "xhigh", relation: "downgrade" },
      max: { claude: "claude-opus-5-5", effort: "max", relation: "downgrade" },
      ultra: { claude: "claude-opus-5-5", effort: "max", relation: "downgrade" },
    },
    // GPT-6.2 Astra: 45.65/57.05/60.29/61.76/62.19 vs Fable 5.2
    // 53.89/56.32/61.87/62.22/64.77.
    "gpt-6.2-astra": {
      low: { claude: "claude-fable-5-2", effort: "low", relation: "downgrade" },
      medium: { claude: "claude-fable-5-2", effort: "medium", relation: "equivalent" },
      high: { claude: "claude-fable-5-2", effort: "high", relation: "downgrade" },
      xhigh: { claude: "claude-fable-5-2", effort: "xhigh", relation: "equivalent" },
      max: { claude: "claude-fable-5-2", effort: "max", relation: "downgrade" },
      ultra: { claude: "claude-fable-5-2", effort: "max", relation: "downgrade" },
    },
    // GPT-6.1 Sol: 34.80/46.35/50.28/52.41/54.66 vs Opus 5.5
    // 34.75/48.26/51.79/57.52/59.12.
    "gpt-6.1-sol": {
      low: { claude: "claude-opus-5-5", effort: "low", relation: "equivalent" },
      medium: { claude: "claude-opus-5-5", effort: "medium", relation: "downgrade" },
      high: { claude: "claude-opus-5-5", effort: "high", relation: "downgrade" },
      xhigh: { claude: "claude-opus-5-5", effort: "xhigh", relation: "downgrade" },
      max: { claude: "claude-opus-5-5", effort: "max", relation: "downgrade" },
      ultra: { claude: "claude-opus-5-5", effort: "max", relation: "downgrade" },
    },
    // GPT-6.1 Terra: 29.42/38.11/42.54/45.25/51.39 vs Sonnet 5.5
    // 25.60/30.87/41.48/49.87/54.73.
    "gpt-6.1-terra": {
      low: { claude: "claude-sonnet-5-5", effort: "low", relation: "upgrade" },
      medium: { claude: "claude-sonnet-5-5", effort: "medium", relation: "upgrade" },
      high: { claude: "claude-sonnet-5-5", effort: "high", relation: "upgrade" },
      xhigh: { claude: "claude-sonnet-5-5", effort: "xhigh", relation: "downgrade" },
      max: { claude: "claude-sonnet-5-5", effort: "max", relation: "downgrade" },
      ultra: { claude: "claude-sonnet-5-5", effort: "max", relation: "downgrade" },
    },
    // GPT-6 Sol: AA scores `max` only, 44.10, against Opus 5 `max` 44.16, the
    // closest Claude entry scored there. Every other effort is inferred from
    // `max`.
    "gpt-6-sol": {
      low: { claude: "claude-opus-5", effort: "low", relation: "equivalent" },
      medium: { claude: "claude-opus-5", effort: "medium", relation: "equivalent" },
      high: { claude: "claude-opus-5", effort: "high", relation: "equivalent" },
      xhigh: { claude: "claude-opus-5", effort: "xhigh", relation: "equivalent" },
      max: { claude: "claude-opus-5", effort: "max", relation: "equivalent" },
      ultra: { claude: "claude-opus-5", effort: "max", relation: "equivalent" },
    },
    // GPT-6 Luna: 9.67/18.45/21.48/23.45/27.86 vs Haiku 5.5
    // 18.62/24.60/29.98/34.59/36.54, the closest Claude entry, 6 to 11 points
    // above. Luna's ladder caps at `max`.
    "gpt-6-luna": {
      low: { claude: "claude-haiku-5-5", effort: "low", relation: "downgrade" },
      medium: { claude: "claude-haiku-5-5", effort: "medium", relation: "downgrade" },
      high: { claude: "claude-haiku-5-5", effort: "high", relation: "downgrade" },
      xhigh: { claude: "claude-haiku-5-5", effort: "xhigh", relation: "downgrade" },
      max: { claude: "claude-haiku-5-5", effort: "max", relation: "downgrade" },
    },
    // GPT-6 Astra: 43.49/51.71/54.90/55.36/56.85 vs Opus 5.5
    // 34.75/48.26/51.79/57.52/59.12. GPT-6.2 Sol, earlier in this table, takes
    // Opus 5.5's hub → spoke route.
    "gpt-6-astra": {
      low: { claude: "claude-opus-5-5", effort: "low", relation: "upgrade" },
      medium: { claude: "claude-opus-5-5", effort: "medium", relation: "upgrade" },
      high: { claude: "claude-opus-5-5", effort: "high", relation: "upgrade" },
      xhigh: { claude: "claude-opus-5-5", effort: "xhigh", relation: "downgrade" },
      max: { claude: "claude-opus-5-5", effort: "max", relation: "downgrade" },
      ultra: { claude: "claude-opus-5-5", effort: "max", relation: "downgrade" },
    },
    // OpenAI GPT-5.6 (Sol / Terra / Luna variants) — deprecated upstream (codex
    // 0.165.0 still gives Sol and Terra `upgrade: gpt-6-sol`, Luna
    // `gpt-6-luna`). Their entries and edges are kept, never deleted: a
    // deprecated spoke still falls back to its Claude anchor (spoke → hub),
    // while `hubToSpoke` skips it, so a Claude phase is never routed onto one.
    // Anchors are the ones set in July 2026 on the Artificial Analysis Agentic
    // Index — a single axis scoring both vendors at top effort (avg of
    // GDPval-AA v2 + τ³-Banking; source: https://artificialanalysis.ai/):
    // Sol 54.0 ≈ Fable 5 52.8, Terra 47.4 ≈ Opus 4.8 47.2, Luna 45.6 ≈ Sonnet 5
    // 46.7 — all within ~1 point, so `equivalent`. Efforts map straight across;
    // each variant's top `ultra` tier anchors to its Claude peer's `max`. (Not
    // opus/ultracode: ultracode stays Claude's exclusive ceiling, never routed
    // cross-provider — see sameFamilyPreservation tests.)
    "gpt-5.6-luna": {
      low: { claude: "claude-sonnet-5", effort: "low", relation: "equivalent" },
      medium: { claude: "claude-sonnet-5", effort: "medium", relation: "equivalent" },
      high: { claude: "claude-sonnet-5", effort: "high", relation: "equivalent" },
      xhigh: { claude: "claude-sonnet-5", effort: "xhigh", relation: "equivalent" },
      max: { claude: "claude-sonnet-5", effort: "max", relation: "equivalent" },
    },
    "gpt-5.6-terra": {
      low: { claude: "claude-opus-4-8", effort: "low", relation: "equivalent" },
      medium: { claude: "claude-opus-4-8", effort: "medium", relation: "equivalent" },
      high: { claude: "claude-opus-4-8", effort: "high", relation: "equivalent" },
      xhigh: { claude: "claude-opus-4-8", effort: "xhigh", relation: "equivalent" },
      max: { claude: "claude-opus-4-8", effort: "max", relation: "equivalent" },
      ultra: { claude: "claude-opus-4-8", effort: "max", relation: "equivalent" },
    },
    "gpt-5.6-sol": {
      low: { claude: "claude-fable-5", effort: "low", relation: "equivalent" },
      medium: { claude: "claude-fable-5", effort: "medium", relation: "equivalent" },
      high: { claude: "claude-fable-5", effort: "high", relation: "equivalent" },
      xhigh: { claude: "claude-fable-5", effort: "xhigh", relation: "equivalent" },
      max: { claude: "claude-fable-5", effort: "max", relation: "equivalent" },
      ultra: { claude: "claude-fable-5", effort: "max", relation: "equivalent" },
    },
    // OpenAI GPT-5.5 — deprecated (codex 0.165.0 gives it `upgrade:
    // gpt-6-sol`). Its original spec §12 edges are kept for the spoke → hub
    // fallback only.
    "gpt-5.5": {
      low: { claude: "claude-sonnet-4-6", effort: "low", relation: "equivalent" },
      medium: { claude: "claude-sonnet-4-6", effort: "medium", relation: "equivalent" },
      high: { claude: "claude-sonnet-4-6", effort: "high", relation: "equivalent" },
      xhigh: { claude: "claude-opus-4-8", effort: "medium", relation: "equivalent" },
    },
    // Mistral 5 Flash — the operator's reading of 2026-12-18 on Artificial
    // Analysis's Progression Index: at `max` it stands where Opus 4.8 stood,
    // and where Fable 5 stood at its release, below the current Sonnet, Opus
    // and Fable. Anchored on `claude-sonnet-5-5` straight across, `downgrade`
    // (§9b q-flash-anchor). `gpt-6.1-terra`, anchored on the same entry, keeps
    // `medium` and `xhigh`; at `low`, `high` and `max` providerPriority decides
    // between the two.
    "mistral-5-0-flash": {
      low: { claude: "claude-sonnet-5-5", effort: "low", relation: "downgrade" },
      high: { claude: "claude-sonnet-5-5", effort: "high", relation: "downgrade" },
      max: { claude: "claude-sonnet-5-5", effort: "max", relation: "downgrade" },
    },
    // Mistral 5 Nano — Mistral compares it to Haiku 5.5, and no independent
    // index scores it yet: anchored on `claude-haiku-5-5` straight across,
    // `downgrade` (q-nano-relation). The entry is `by-name`: hub → spoke skips
    // it, so these edges serve its spoke → hub fallback only.
    "mistral-5-0-nano": {
      low: { claude: "claude-haiku-5-5", effort: "low", relation: "downgrade" },
      high: { claude: "claude-haiku-5-5", effort: "high", relation: "downgrade" },
      max: { claude: "claude-haiku-5-5", effort: "max", relation: "downgrade" },
    },
    // Mistral Large 4 — placed on FrontierCode-AA 2.0, the code-writing
    // component of AA's Coding Agent Index v2.1 (reading §4): high 20 and
    // medium 18 against Haiku 5.5 `max` 23, so it sits in Haiku 5.5's class,
    // below it. Straight across, `downgrade`; `low` has no FrontierCode row
    // and is placed with the other two. The entry is `by-name`: hub → spoke
    // skips it, so no Claude request reaches it; these edges serve its
    // spoke → hub fallback only.
    "mistral-large-4-0": {
      low: { claude: "claude-haiku-5-5", effort: "low", relation: "downgrade" },
      medium: { claude: "claude-haiku-5-5", effort: "medium", relation: "downgrade" },
      high: { claude: "claude-haiku-5-5", effort: "high", relation: "downgrade" },
    },
    // Mistral Vibe's `mistral-medium-3.5` at the two levels the Mistral API
    // serves (`off` and `high`), chosen per run with `--thinking`. Deprecated
    // (Mistral: since 2026-10-31, retiring 2027-04-30, replaced by Large 4):
    // its edges are kept for the spoke → hub fallback only.
    "mistral-medium-3.5": {
      off: { claude: "claude-haiku-4-5-20251001", effort: "none", relation: "equivalent" },
      high: { claude: "claude-sonnet-4-6", effort: "high", relation: "equivalent" },
    },
  },
  requestedModelNormalization: {
    haiku: "claude-haiku",
    sonnet: "claude-sonnet",
    opus: "claude-opus",
    fable: "claude-fable",
  },
};

/**
 * Catalog ids phax used to ship and no longer routes to, with why. A
 * providers.json written by an older phax may still list them:
 * `loadProviderConfig` refuses such a file and `phax agent setup providers
 * --yes` drops them.
 */
export const RETIRED_MODEL_IDS: Readonly<Record<string, string>> = {
  "phax-mistral-medium-3.5-low": "the Mistral API refuses low reasoning for mistral-medium-3.5",
  "phax-mistral-medium-3.5-medium":
    "the Mistral API refuses medium reasoning for mistral-medium-3.5",
  "phax-mistral-medium-3.5-max": "the Mistral API refuses max reasoning for mistral-medium-3.5",
  "phax-mistral-medium-3.5-off": "phax runs Vibe's mistral-medium-3.5 with --thinking off",
  "phax-mistral-medium-3.5-high": "phax runs Vibe's mistral-medium-3.5 with --thinking high",
};

/**
 * The catalog id that takes the place of a retired one: `phax agent setup providers --yes`
 * lists it where the retired id stood, and a routing table keyed on the retired id is told to
 * use it.
 */
export const RETIRED_MODEL_SUCCESSORS: Readonly<Record<string, string>> = {
  "phax-mistral-medium-3.5-low": "mistral-medium-3.5",
  "phax-mistral-medium-3.5-medium": "mistral-medium-3.5",
  "phax-mistral-medium-3.5-max": "mistral-medium-3.5",
  "phax-mistral-medium-3.5-off": "mistral-medium-3.5",
  "phax-mistral-medium-3.5-high": "mistral-medium-3.5",
};

export const DEFAULT_PROVIDER_CONFIG: ProviderConfig = {
  providers: {
    "claude-code": {
      enabled: true,
      executable: "claude",
      // `ultracode` is listed on every entry that supports `xhigh`: Claude
      // Code gates ultracode on xhigh support, not on a specific model
      // (verified against 2.1.263).
      //
      // Entries within a family are listed newest-first: `pickActiveEntry`
      // (src/domain/routing/resolve.ts) resolves an alias or unknown id to
      // the first active entry of its family, so the first entry is the
      // family's current model. Every entry is active. The 5.6 entries rest on
      // real Claude Code 2.1.355 calls of 2026-12-22, because 2.1.355 holds
      // its model table as bytecode. The other entries rest on 2.1.332's
      // table, read 2026-12-01.
      families: {
        // Haiku 4.5 stays active: it is the only Claude entry offering `none`.
        "claude-haiku": {
          models: [
            {
              id: "claude-haiku-5-5",
              efforts: ["low", "medium", "high", "xhigh", "max", "ultracode"],
              status: "active",
            },
            {
              id: "claude-haiku-4-5-20251001",
              efforts: ["none"],
              status: "active",
            },
          ],
        },
        "claude-sonnet": {
          models: [
            {
              id: "claude-sonnet-5-6",
              efforts: ["low", "medium", "high", "xhigh", "max", "ultracode"],
              status: "active",
            },
            {
              id: "claude-sonnet-5-5",
              efforts: ["low", "medium", "high", "xhigh", "max", "ultracode"],
              status: "active",
            },
            {
              id: "claude-sonnet-5",
              efforts: ["low", "medium", "high", "xhigh", "max", "ultracode"],
              status: "active",
            },
            {
              id: "claude-sonnet-4-6",
              efforts: ["low", "medium", "high", "max"],
              status: "active",
            },
          ],
        },
        "claude-opus": {
          models: [
            {
              id: "claude-opus-5-6",
              efforts: ["low", "medium", "high", "xhigh", "max", "ultracode"],
              status: "active",
            },
            {
              id: "claude-opus-5-5",
              efforts: ["low", "medium", "high", "xhigh", "max", "ultracode"],
              status: "active",
            },
            {
              id: "claude-opus-5",
              efforts: ["low", "medium", "high", "xhigh", "max", "ultracode"],
              status: "active",
            },
            {
              id: "claude-opus-4-8",
              efforts: ["low", "medium", "high", "xhigh", "max", "ultracode"],
              status: "active",
            },
          ],
        },
        // Claude Fable 5.2 is `latest_per_family.fable` in Claude Code
        // 2.1.332 (`xhigh_effort` and `max_effort`), so `fable` resolves to it.
        "claude-fable": {
          models: [
            {
              id: "claude-fable-5-2",
              efforts: ["low", "medium", "high", "xhigh", "max", "ultracode"],
              status: "active",
            },
            {
              id: "claude-fable-5-1",
              efforts: ["low", "medium", "high", "xhigh", "max", "ultracode"],
              status: "active",
            },
            {
              id: "claude-fable-5",
              efforts: ["low", "medium", "high", "xhigh", "max", "ultracode"],
              status: "active",
            },
          ],
        },
      },
    },
    "mistral-vibe": {
      enabled: false,
      executable: "vibe",
      defaultAgent: "auto-approve",
      families: {
        // Mistral 5 Flash: Vibe 3.2.1's catalog id `mistral-5-0-flash` (Mistral
        // API id `mistral-5-flash`), labelled "(Preview)" and not recommended,
        // with a 1M context. Real calls of 2026-12-18 served `low`, `high` and
        // `max`, and refused `none`, `medium` and `xhigh` with HTTP 400. It is
        // `active`: Sonnet 5.5 at those three levels reaches it.
        "mistral-flash": {
          models: [{ id: "mistral-5-0-flash", efforts: ["low", "high", "max"], status: "active" }],
        },
        // Mistral 5 Nano: Vibe 3.2.1's catalog id `mistral-5-0-nano` (Mistral
        // API id `mistral-5-nano`), labelled "(Preview)" and not recommended,
        // with a 1M context. Real calls of 2026-12-18 served `low`, `high` and
        // `max`, and refused `none`, `medium` and `xhigh` with HTTP 400. It is
        // `by-name`: a phase or job that names it runs it, and no Claude
        // request reaches it.
        "mistral-nano": {
          models: [{ id: "mistral-5-0-nano", efforts: ["low", "high", "max"], status: "by-name" }],
        },
        // Mistral Large 4 serves low, medium and high (real calls of
        // 2026-11-24); xhigh and max are refused with HTTP 400, and `off`,
        // which the API accepts but Vibe's own table omits, is left out. It is
        // `by-name`: a phase or job that names it runs it, and no Claude
        // request reaches it.
        "mistral-large": {
          models: [
            { id: "mistral-large-4-0", efforts: ["low", "medium", "high"], status: "by-name" },
          ],
        },
        // Deprecated by Mistral since 2026-10-31 (retiring 2027-04-30),
        // replaced by Large 4. Kept, never deleted.
        "mistral-medium": {
          models: [{ id: "mistral-medium-3.5", efforts: ["off", "high"], status: "deprecated" }],
        },
      },
    },
    "codex-cli": {
      enabled: false,
      executable: "codex",
      families: {
        // Newest-first, like the Claude families: `pickActiveEntry` resolves
        // the `gpt` alias and unknown gpt ids to the first active entry. Ids
        // and efforts are read from codex 0.165.0's bundled catalog (read
        // 2026-12-01), every slug with `visibility: list`; hidden slugs are not
        // listed. A slug carrying an `upgrade` pointer (the GPT-5.6 variants
        // and gpt-5.5) is `deprecated`, never deleted.
        //
        // GPT-6.2 Sol and Astra are not in codex 0.165.0 (codex 0.171.0 added
        // them). They are catalogued on the operator's decision of 2026-12-01,
        // their efforts from OpenAI's guidance and AA's variants, unconfirmed
        // by a bundled catalog or a real call.
        "openai-gpt": {
          models: [
            {
              id: "gpt-6.2-sol",
              efforts: ["low", "medium", "high", "xhigh", "max", "ultra"],
              status: "active",
            },
            {
              id: "gpt-6.2-astra",
              efforts: ["low", "medium", "high", "xhigh", "max", "ultra"],
              status: "active",
            },
            {
              id: "gpt-6.1-sol",
              efforts: ["low", "medium", "high", "xhigh", "max", "ultra"],
              status: "active",
            },
            {
              id: "gpt-6.1-terra",
              efforts: ["low", "medium", "high", "xhigh", "max", "ultra"],
              status: "active",
            },
            {
              id: "gpt-6-sol",
              efforts: ["low", "medium", "high", "xhigh", "max", "ultra"],
              status: "active",
            },
            {
              id: "gpt-6-luna",
              efforts: ["low", "medium", "high", "xhigh", "max"],
              status: "active",
            },
            {
              id: "gpt-6-astra",
              efforts: ["low", "medium", "high", "xhigh", "max", "ultra"],
              status: "active",
            },
            {
              id: "gpt-5.6-luna",
              efforts: ["low", "medium", "high", "xhigh", "max"],
              status: "deprecated",
            },
            {
              id: "gpt-5.6-terra",
              efforts: ["low", "medium", "high", "xhigh", "max", "ultra"],
              status: "deprecated",
            },
            {
              id: "gpt-5.6-sol",
              efforts: ["low", "medium", "high", "xhigh", "max", "ultra"],
              status: "deprecated",
            },
            {
              id: "gpt-5.5",
              efforts: ["low", "medium", "high", "xhigh"],
              status: "deprecated",
            },
          ],
        },
      },
    },
  },
};
