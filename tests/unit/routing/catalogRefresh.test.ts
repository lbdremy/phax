import { unfilteredRouting } from "../../../src/domain/routing/resolve.js";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { renderCatalogTable } from "../../../scripts/generate-model-catalog.js";
import { entryFor, isClaudeFamily } from "../../../src/domain/routing/catalog.js";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../../src/domain/routing/defaults.js";
import {
  PHASE_MODEL_POLICY,
  phaseModelPolicyFindings,
} from "../../../src/domain/routing/phaseModelPolicy.js";
import { preflightPhaseModels } from "../../../src/domain/routing/preflight.js";
import { resolvedModel } from "../../helpers/resolution.js";
import type { ThinkingLevel } from "../../../src/domain/routing/types.js";
import type { ModelRouting } from "../../../src/schemas/modelRouting.js";
import type { ProviderConfig } from "../../../src/schemas/providerConfig.js";

// The catalog refresh of 2026-12-01 (docs/research/catalog-reading-2026-12-01.md):
// the built-in catalog, its anchors and the decision record, checked against the
// reading. Expected values are hard-coded from the reading, never derived from the
// catalog under test.

const REPO = join(import.meta.dirname, "../../..");
const readRepoFile = (path: string): string => readFileSync(join(REPO, path), "utf8");

const providers = DEFAULT_PROVIDER_CONFIG.providers;

function withEnabled(enabled: Readonly<Record<string, boolean>>): ProviderConfig {
  return {
    providers: Object.fromEntries(
      Object.entries(providers).map(([id, entry]) => [
        id,
        { ...entry, enabled: enabled[id] ?? false },
      ]),
    ),
  };
}

const UP_TO_ULTRA = ["low", "medium", "high", "xhigh", "max", "ultra"];
const UP_TO_MAX = ["low", "medium", "high", "xhigh", "max"];

// codex 0.165.0's bundled catalog, the `list` slugs (reading §1), newest first,
// with GPT-6.2 Sol and Astra prepended on the operator's decision (reading §3),
// and GPT-6.3 Astra, read from codex 0.179.0's bundled catalog (reading of
// 2026-12-22 §5), ahead of them.
const EXPECTED_CODEX = [
  { id: "gpt-6.3-astra", efforts: UP_TO_ULTRA, status: "active" },
  { id: "gpt-6.2-sol", efforts: UP_TO_ULTRA, status: "active" },
  { id: "gpt-6.2-astra", efforts: UP_TO_ULTRA, status: "active" },
  { id: "gpt-6.1-sol", efforts: UP_TO_ULTRA, status: "active" },
  { id: "gpt-6.1-terra", efforts: UP_TO_ULTRA, status: "active" },
  { id: "gpt-6-sol", efforts: UP_TO_ULTRA, status: "active" },
  { id: "gpt-6-luna", efforts: UP_TO_MAX, status: "active" },
  { id: "gpt-6-astra", efforts: UP_TO_ULTRA, status: "active" },
  { id: "gpt-5.6-luna", efforts: UP_TO_MAX, status: "deprecated" },
  { id: "gpt-5.6-terra", efforts: UP_TO_ULTRA, status: "deprecated" },
  { id: "gpt-5.6-sol", efforts: UP_TO_ULTRA, status: "deprecated" },
  { id: "gpt-5.5", efforts: ["low", "medium", "high", "xhigh"], status: "deprecated" },
];

// Slugs with an `upgrade` pointer in codex 0.165.0's bundled catalog.
const UPGRADE_POINTER_SLUGS = ["gpt-5.6-sol", "gpt-5.6-terra", "gpt-5.6-luna", "gpt-5.5"];

// `hide` slugs: the bundled catalog's three and the models cache's one.
const HIDDEN_SLUGS = [
  "gpt-daybreak-blue-latest",
  "gpt-daybreak-red-latest",
  "codex-auto-review",
  "gpt-reserve",
];

// Every id the catalog listed before the refresh.
const PRE_REFRESH_IDS = [
  "claude-haiku-5-5",
  "claude-haiku-4-5-20251001",
  "claude-sonnet-5-5",
  "claude-sonnet-5",
  "claude-sonnet-4-6",
  "claude-opus-5-5",
  "claude-opus-5",
  "claude-opus-4-8",
  "claude-fable-5-1",
  "claude-fable-5",
  "mistral-medium-3.5",
  "gpt-6-sol",
  "gpt-6-luna",
  "gpt-6-astra",
  "gpt-5.6-luna",
  "gpt-5.6-terra",
  "gpt-5.6-sol",
  "gpt-5.5",
];

// The levels the real calls of 2026-12-01 confirmed (reading §1), per served model.
const REAL_CALL_CONFIRMED: Readonly<Record<string, readonly string[]>> = {
  "gpt-6-luna": UP_TO_MAX,
  "gpt-5.6-terra": UP_TO_ULTRA,
  "gpt-5.6-luna": UP_TO_MAX,
};

/** The lines of `doc` from the first line starting with `from` up to the next starting with `to`. */
function sectionOf(doc: string, from: string, to: string): string {
  const start = doc.indexOf(`\n${from}`);
  const end = doc.indexOf(`\n${to}`, start + 1);
  expect(start, from).toBeGreaterThanOrEqual(0);
  expect(end, to).toBeGreaterThan(start);
  return doc.slice(start, end);
}

/** A markdown table's rows whose first cell is a backticked id, keyed by that id. */
function rowsById(section: string): ReadonlyMap<string, readonly string[]> {
  const rows = new Map<string, readonly string[]>();
  for (const line of section.split("\n")) {
    const match = /^\|\s*`([^`]+)`\s*\|/.exec(line);
    if (!match?.[1]) continue;
    rows.set(
      match[1],
      line
        .split("|")
        .slice(1, -1)
        .map((cell) => cell.trim()),
    );
  }
  return rows;
}

describe("ac-codex-entries: the Codex catalog is codex 0.165.0's, plus GPT-6.2", () => {
  it("lists every picker-visible slug and GPT-6.2 newest first, with the read efforts", () => {
    expect(providers["codex-cli"]?.families?.["openai-gpt"]?.models).toEqual(EXPECTED_CODEX);
  });

  it("marks every upgrade-pointer slug deprecated", () => {
    for (const id of UPGRADE_POINTER_SLUGS) {
      expect(entryFor(id, DEFAULT_PROVIDER_CONFIG)?.entry.status, id).toBe("deprecated");
    }
  });

  it("lists no hidden slug", () => {
    for (const id of HIDDEN_SLUGS) {
      expect(entryFor(id, DEFAULT_PROVIDER_CONFIG), id).toBeUndefined();
    }
  });

  it("keeps every previously catalogued id", () => {
    for (const id of PRE_REFRESH_IDS) {
      expect(entryFor(id, DEFAULT_PROVIDER_CONFIG), id).toBeDefined();
    }
  });
});

describe("ac-fable-5-2: Claude Fable 5.2 is the current Fable", () => {
  it("the fable alias at high resolves to claude-fable-5-2", () => {
    const resolution = resolvedModel(
      { model: "fable", effort: "high" },
      { ...DEFAULT_MODEL_ROUTING, providerPriority: ["claude-code"] },
      DEFAULT_PROVIDER_CONFIG,
      unfilteredRouting("catalog-preflight"),
    );
    expect(resolution.selected.provider).toBe("claude-code");
    expect(resolution.selected.concreteModel).toBe("claude-fable-5-2");
    expect(resolution.selected.thinking).toBe("high");
  });

  it("preflight accepts claude-fable-5-2 at each effort Claude Code's table lists", () => {
    const efforts: readonly ThinkingLevel[] = [
      "low",
      "medium",
      "high",
      "xhigh",
      "max",
      "ultracode",
    ];
    const result = preflightPhaseModels(
      efforts.map((effort) => ({ id: `phase-${effort}`, model: "claude-fable-5-2", effort })),
      DEFAULT_MODEL_ROUTING,
      DEFAULT_PROVIDER_CONFIG,
      "/phax-home/providers.json",
    );
    expect(result.failures).toEqual([]);
  });
});

describe("ac-ml4-lint: Mistral Large 4 passes lint at the levels it serves", () => {
  const vibeOn = withEnabled({ "claude-code": true, "mistral-vibe": true });

  it.each(["low", "medium", "high"] as const)("passes mistral-large-4-0 at %s", (effort) => {
    const result = preflightPhaseModels(
      [{ id: "phase-01", model: "mistral-large-4-0", effort }],
      DEFAULT_MODEL_ROUTING,
      vibeOn,
      "/phax-home/providers.json",
    );
    expect(result.failures).toEqual([]);
  });

  it.each(["off", "xhigh", "max"] as const)(
    "fails mistral-large-4-0 at %s, naming low, medium, high",
    (effort) => {
      const result = preflightPhaseModels(
        [{ id: "phase-01", model: "mistral-large-4-0", effort }],
        DEFAULT_MODEL_ROUTING,
        vibeOn,
        "/phax-home/providers.json",
      );
      expect(result.failures).toHaveLength(1);
      expect(result.failures[0]?.reasons).toContain(
        `effort "${effort}" is not supported by mistral-large-4-0 (supports: low, medium, high)`,
      );
    },
  );
});

describe("ac-ml4-no-implicit: no Claude request reaches Mistral Large 4", () => {
  it("with mistral-vibe enabled and first and allowDowngrade true, no active Claude entry at any effort selects it", () => {
    const routing: ModelRouting = {
      ...DEFAULT_MODEL_ROUTING,
      providerPriority: ["mistral-vibe", "codex-cli", "claude-code"],
      allowDowngrade: true,
    };
    const config = withEnabled({ "claude-code": true, "mistral-vibe": true });
    let checked = 0;
    for (const family of Object.values(providers["claude-code"]?.families ?? {})) {
      for (const entry of family.models) {
        if (entry.status !== "active") continue;
        for (const effort of entry.efforts) {
          const resolution = resolvedModel(
            { model: entry.id, effort },
            routing,
            config,
            unfilteredRouting("catalog-preflight"),
          );
          expect(resolution.selected.concreteModel, `${entry.id}/${effort}`).not.toBe(
            "mistral-large-4-0",
          );
          checked += 1;
        }
      }
    }
    expect(checked).toBeGreaterThan(50);
  });
});

describe("ac-medium-deprecated: mistral-medium-3.5 is deprecated in favour of Large 4", () => {
  const vibeFirst: ModelRouting = {
    ...DEFAULT_MODEL_ROUTING,
    providerPriority: ["mistral-vibe", "codex-cli", "claude-code"],
  };
  const vibeOn = withEnabled({ "claude-code": true, "mistral-vibe": true });

  it("preflight fails it as deprecated and offers mistral-large-4-0", () => {
    const result = preflightPhaseModels(
      [{ id: "phase-01", model: "mistral-medium-3.5", effort: "high" }],
      vibeFirst,
      vibeOn,
      "/phax-home/providers.json",
    );
    expect(result.failures).toHaveLength(1);
    expect(result.failures[0]?.reasons).toContain('model "mistral-medium-3.5" is deprecated');
    expect(result.failures[0]?.alternatives.map((alt) => alt.id)).toContain("mistral-large-4-0");
  });

  it("claude-haiku-4-5-20251001 at none with Vibe first does not select it", () => {
    const resolution = resolvedModel(
      { model: "claude-haiku-4-5-20251001", effort: "none" },
      vibeFirst,
      vibeOn,
      unfilteredRouting("catalog-preflight"),
    );
    expect(resolution.selected.concreteModel).not.toBe("mistral-medium-3.5");
    expect(resolution.selected.concreteModel).toBe("claude-haiku-4-5-20251001");
  });
});

describe("ac-planner-table: the planner's catalog table and policy", () => {
  it("lists claude-fable-5-2 active, mistral-large-4-0 by-name and mistral-medium-3.5 deprecated", () => {
    const rows = renderCatalogTable(DEFAULT_PROVIDER_CONFIG).split("\n");
    const row = (id: string): string | undefined => rows.find((r) => r.startsWith(`| \`${id}\` |`));
    expect(row("claude-fable-5-2")).toContain("| `claude-fable` | active |");
    expect(row("mistral-large-4-0")).toContain("| `mistral-large` | by-name |");
    expect(row("mistral-medium-3.5")).toContain("| `mistral-medium` | deprecated |");
  });

  it("the phase model policy names catalogued Claude models only", () => {
    expect(phaseModelPolicyFindings(PHASE_MODEL_POLICY, DEFAULT_PROVIDER_CONFIG)).toEqual([]);
    for (const { model } of [
      PHASE_MODEL_POLICY.defaultAssignment,
      PHASE_MODEL_POLICY.stronger,
      PHASE_MODEL_POLICY.lighter,
    ]) {
      expect(entryFor(model, DEFAULT_PROVIDER_CONFIG)?.provider, model).toBe("claude-code");
    }
  });
});

describe("ac-ml4-fallback-haiku: Large 4 is anchored on Claude Haiku 5.5", () => {
  it("anchors low, medium and high on claude-haiku-5-5 at the same effort, as a downgrade", () => {
    expect(DEFAULT_MODEL_ROUTING.equivalence["mistral-large-4-0"]).toEqual({
      low: { claude: "claude-haiku-5-5", effort: "low", relation: "downgrade" },
      medium: { claude: "claude-haiku-5-5", effort: "medium", relation: "downgrade" },
      high: { claude: "claude-haiku-5-5", effort: "high", relation: "downgrade" },
    });
  });

  it("mistral-large-4-0 at high with only claude-code enabled lands on claude-haiku-5-5 at high", () => {
    const resolution = resolvedModel(
      { model: "mistral-large-4-0", effort: "high" },
      DEFAULT_MODEL_ROUTING,
      withEnabled({ "claude-code": true }),
      unfilteredRouting("catalog-preflight"),
    );
    expect(resolution.selected.provider).toBe("claude-code");
    expect(resolution.selected.concreteModel).toBe("claude-haiku-5-5");
    expect(resolution.selected.thinking).toBe("high");
    expect(resolution.relationship).toBe("upgrade");
  });
});

describe("the refreshed anchors", () => {
  const equivalence = DEFAULT_MODEL_ROUTING.equivalence;

  it("every edge names a catalogued Claude entry at an effort it lists, never ultracode", () => {
    for (const [spoke, byEffort] of Object.entries(equivalence)) {
      for (const [effort, edge] of Object.entries(byEffort)) {
        const anchor = entryFor(edge.claude, DEFAULT_PROVIDER_CONFIG);
        expect(anchor?.provider, `${spoke}/${effort}`).toBe("claude-code");
        expect(anchor && isClaudeFamily(anchor.family)).toBe(true);
        expect(anchor?.entry.efforts, `${spoke}/${effort}`).toContain(edge.effort);
        expect(edge.effort, `${spoke}/${effort}`).not.toBe("ultracode");
      }
    }
  });

  it("every active spoke has an edge at every effort it lists", () => {
    for (const entry of EXPECTED_CODEX.filter((e) => e.status === "active")) {
      expect(Object.keys(equivalence[entry.id] ?? {}), entry.id).toEqual(entry.efforts);
    }
  });

  it("lists the Codex keys newest first, in catalog order", () => {
    const codexIds = EXPECTED_CODEX.map((e) => e.id);
    expect(Object.keys(equivalence).filter((key) => codexIds.includes(key))).toEqual(codexIds);
  });

  it("anchors the active Codex spokes on the closest Claude entry of AA v5.1, else v5.0.2", () => {
    const anchorOf = (spoke: string): ReadonlySet<string> =>
      new Set(Object.values(equivalence[spoke] ?? {}).map((edge) => edge.claude));
    expect(anchorOf("gpt-6.3-astra")).toEqual(new Set(["claude-fable-5-2"]));
    expect(anchorOf("gpt-6.2-sol")).toEqual(new Set(["claude-opus-5-5"]));
    expect(anchorOf("gpt-6.2-astra")).toEqual(new Set(["claude-fable-5-2"]));
    expect(anchorOf("gpt-6.1-sol")).toEqual(new Set(["claude-opus-5-5"]));
    expect(anchorOf("gpt-6.1-terra")).toEqual(new Set(["claude-sonnet-5-5"]));
    expect(anchorOf("gpt-6-sol")).toEqual(new Set(["claude-opus-5"]));
    expect(anchorOf("gpt-6-luna")).toEqual(new Set(["claude-haiku-5-5"]));
    expect(anchorOf("gpt-6-astra")).toEqual(new Set(["claude-opus-5-5"]));
  });

  it("maps every ultra edge to max", () => {
    for (const [spoke, byEffort] of Object.entries(equivalence)) {
      const ultra = byEffort["ultra"];
      if (ultra === undefined) continue;
      expect(ultra.effort, spoke).toBe("max");
      expect(ultra.relation, spoke).toBe(byEffort["max"]?.relation);
    }
  });
});

describe("ac-one-read: the decision record's anchors rest on one read", () => {
  const anchors = rowsById(
    sectionOf(readRepoFile("docs/model-catalog-record.md"), "## 3.", "## 4."),
  );

  // Narrowed to the openai-gpt spokes: Mistral 5 Flash's anchor rests on the operator's
  // Progression Index reading of 2026-12-18 (§9b q-flash-anchor), not on this read.
  it("every active openai-gpt spoke's row names its AA Intelligence Index scale and read date", () => {
    const active = Object.keys(DEFAULT_MODEL_ROUTING.equivalence).filter((id) => {
      const location = entryFor(id, DEFAULT_PROVIDER_CONFIG);
      return location?.entry.status === "active" && location.family === "openai-gpt";
    });
    expect(active).toHaveLength(8);
    const onV51 = ["gpt-6.3-astra", "gpt-6.2-sol", "gpt-6.1-terra", "gpt-6-luna"];
    for (const id of active) {
      const row = anchors.get(id)?.join(" | ");
      expect(row, id).toContain(
        onV51.includes(id)
          ? "AA Intelligence Index v5.1, read 2026-12-22"
          : "AA Intelligence Index v5.0.2, read 2026-12-01",
      );
    }
  });

  it("Large 4's row cites FrontierCode-AA 2.0, with its other scores beside it", () => {
    const row = anchors.get("mistral-large-4-0")?.join(" | ") ?? "";
    for (const fact of [
      "FrontierCode-AA 2.0",
      "high 20",
      "medium 18",
      "Haiku 5.5 max 23",
      "Intelligence Index v5.0.2 high 26.12",
      "Coding Agent Index v2.1 high 40.59",
      "ECI 154.60 (CI 151.88–157.42)",
    ]) {
      expect(row, fact).toContain(fact);
    }
  });

  it("deprecated spokes keep their recorded basis", () => {
    for (const [id, basis] of [
      ["gpt-5.6-luna", "AA Agentic Index, July 2026"],
      ["gpt-5.6-terra", "AA Agentic Index, July 2026"],
      ["gpt-5.6-sol", "AA Agentic Index, July 2026"],
      ["gpt-5.5", "Original spec §12 table"],
      ["mistral-medium-3.5", "2026-10-28"],
    ] as const) {
      expect(anchors.get(id)?.join(" | "), id).toContain(basis);
    }
  });
});

describe("ac-codex-real-efforts: the decision record marks what a real call confirmed", () => {
  const codexRows = rowsById(
    sectionOf(readRepoFile("docs/model-catalog.md"), "### codex-cli", "### mistral-vibe"),
  );

  it("has one row per Codex entry", () => {
    expect([...codexRows.keys()]).toEqual(EXPECTED_CODEX.map((e) => e.id));
  });

  it("marks each served level confirmed on 2026-12-01 and every other level read only", () => {
    for (const { id } of EXPECTED_CODEX) {
      // Columns: id, efforts, status, read from, real call, since.
      const realCall = codexRows.get(id)?.[4] ?? "";
      const confirmed = REAL_CALL_CONFIRMED[id];
      if (confirmed === undefined) {
        expect(realCall, id).toMatch(/^not confirmed by a real call/);
      } else {
        expect(realCall, id).toMatch(/^confirmed by a real call on 2026-12-01: `([a-z ]+)`/);
        expect(/`([a-z ]+)`/.exec(realCall)?.[1]?.split(" "), id).toEqual(confirmed);
      }
    }
  });
});

describe("ac-e2e-pairs: the real e2e pairs carry their reason", () => {
  const source = readRepoFile("tests/e2e/helpers/providers.ts");

  it("the Codex pair says any ChatGPT account tier serves Luna", () => {
    expect(source).toContain('phaseModel: { model: "claude-haiku-5-5", effort: "medium" }');
    expect(source).toMatch(/Any ChatGPT account\s+\/\/\s+tier serves Luna/);
  });

  it("the Vibe pair names Large 4 at medium and says no Claude pair routes to it", () => {
    expect(source).toContain('phaseModel: { model: "mistral-large-4-0", effort: "medium" }');
    expect(source).toContain("no Claude pair routes to it");
  });
});
