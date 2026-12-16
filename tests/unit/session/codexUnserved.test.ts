import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { checkCodexEffort, codexEffortOf } from "../../../src/domain/session/codexFlags.js";
import {
  renderUnservedRefusal,
  unservedCodexModel,
} from "../../../src/domain/session/codexUnserved.js";
import type { ThinkingLevel } from "../../../src/domain/routing/types.js";
import { servedCodexModels } from "../../../src/schemas/codexModelsCache.js";

const EVERY_LEVEL: Readonly<Record<ThinkingLevel, string | null>> = {
  none: null,
  off: null,
  low: "low",
  medium: "medium",
  high: "high",
  xhigh: "xhigh",
  max: "max",
  ultracode: null,
  ultra: "ultra",
};

const LUNA_EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;

describe("the codex effort mapping", () => {
  for (const [level, expected] of Object.entries(EVERY_LEVEL)) {
    it(`maps ${level} to ${expected ?? "no counterpart"}`, () => {
      expect(codexEffortOf(level)).toBe(expected);
    });
  }
});

describe("checkCodexEffort", () => {
  it("answers a listed effort that codex runs, unchanged", () => {
    for (const effort of LUNA_EFFORTS) {
      expect(checkCodexEffort("gpt-6-luna", effort, LUNA_EFFORTS)).toEqual({
        kind: "level",
        level: effort,
      });
    }
  });

  it("refuses an effort the entry does not list, in the spec's wording", () => {
    expect(checkCodexEffort("gpt-6-luna", "off", LUNA_EFFORTS)).toEqual({
      kind: "refused",
      message: [
        "codex refused `gpt-6-luna`, because it has no effort `off`",
        "  it takes low, medium, high, xhigh, max",
        "help: give it one of the efforts it takes",
      ].join("\n"),
    });
    expect(checkCodexEffort("gpt-6-luna", "ultra", LUNA_EFFORTS).kind).toBe("refused");
  });

  it("refuses a listed effort codex has no counterpart for, naming only the runnable ones", () => {
    expect(checkCodexEffort("gpt-x", "none", ["none", "low", "high"])).toEqual({
      kind: "refused",
      message: [
        "codex refused `gpt-x`, because it has no effort `none`",
        "  it takes low, high",
        "help: give it one of the efforts it takes",
      ].join("\n"),
    });
  });

  it("refuses a model the entry does not list", () => {
    const check = checkCodexEffort("gpt-unknown", "high", null);
    expect(check.kind).toBe("refused");
    expect(check.kind === "refused" ? check.message : "").toContain("gpt-unknown");
  });
});

describe("unservedCodexModel", () => {
  it("extracts the model from Codex's unserved wording", () => {
    expect(
      unservedCodexModel(
        "ERROR: The 'gpt-6-sol' model is not supported when using Codex with a ChatGPT account.",
      ),
    ).toBe("gpt-6-sol");
    expect(
      unservedCodexModel(
        "stream error: The 'gpt-6.2-astra' model is not supported when using Codex with a ChatGPT account.\n",
      ),
    ).toBe("gpt-6.2-astra");
  });

  it("ignores every other failure", () => {
    for (const message of [
      "",
      "boom",
      "codex ended its turn with no answer message: no answer was found",
      "The 'gpt-6-sol' model is not supported.",
      "You've hit your usage limit.",
    ]) {
      expect(unservedCodexModel(message)).toBeNull();
    }
  });
});

describe("renderUnservedRefusal", () => {
  const path = "/home/me/.codex/models_cache.json";

  it("names the served models in cache order and the cache path", () => {
    expect(renderUnservedRefusal("gpt-6-sol", ["gpt-6-luna", "gpt-5.6-terra"], path)).toBe(
      "codex refused gpt-6-sol: your Codex account does not serve it\n" +
        `served: gpt-6-luna, gpt-5.6-terra (${path})`,
    );
  });

  it("says the served models could not be read", () => {
    expect(renderUnservedRefusal("gpt-6-sol", "unreadable", path)).toBe(
      "codex refused gpt-6-sol: your Codex account does not serve it\n" +
        `the served models could not be read from ${path}`,
    );
  });
});

describe("servedCodexModels", () => {
  it("answers the slugs whose visibility is not hide, in cache order, ignoring unknown keys", () => {
    const cache = {
      fetched_at: "2026-12-01T00:00:00Z",
      models: [
        { slug: "gpt-6-luna", visibility: "list", display_name: "GPT-6 Luna" },
        { slug: "gpt-reserve", visibility: "hide" },
        { slug: "gpt-5.6-terra", visibility: "list" },
      ],
    };
    expect(servedCodexModels(JSON.stringify(cache))).toEqual(["gpt-6-luna", "gpt-5.6-terra"]);
  });

  it("answers unreadable for text that is not JSON or not the cache shape", () => {
    for (const text of ["", "{ not json", "null", "[]", '{"models":[{"slug":1}]}']) {
      expect(servedCodexModels(text)).toBe("unreadable");
    }
  });

  it("never throws on arbitrary JSON or text (fixed seed)", () => {
    const verdict = (text: string): void => {
      const served = servedCodexModels(text);
      expect(
        served === "unreadable" ||
          (Array.isArray(served) && served.every((s) => typeof s === "string")),
      ).toBe(true);
    };
    fc.assert(
      fc.property(fc.jsonValue(), (value) => verdict(JSON.stringify(value) ?? "")),
      { seed: 20261201, numRuns: 300 },
    );
    fc.assert(fc.property(fc.string(), verdict), { seed: 20261202, numRuns: 300 });
    fc.assert(
      fc.property(
        fc.array(
          fc.record({ slug: fc.jsonValue(), visibility: fc.jsonValue() }, { requiredKeys: [] }),
        ),
        (models) => verdict(JSON.stringify({ models })),
      ),
      { seed: 20261203, numRuns: 300 },
    );
  });
});

describe("phax reads no Codex credential", () => {
  const srcRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "src");
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)],
    );

  it("names auth.json in no module under src/", () => {
    const naming = files(srcRoot).filter((file) =>
      readFileSync(file, "utf8").includes("auth.json"),
    );
    expect(naming).toEqual([]);
  });
});
