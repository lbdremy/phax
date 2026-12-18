// The Mistral 5 families in the persisted formats: model-routing.json's
// requestedModelNormalization admits mistral-flash and mistral-nano, and a
// model-resolution.json naming either reads at the current stamp in phax and in
// the schemas package. One stamped 0.47.0 reads through its frozen module,
// which refuses the new families; one without $schema reads as before.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { Result } from "effect";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { snapshotPath } from "../../../packages/schemas/build/snapshots.js";
import { parseModelResolution } from "../../../packages/schemas/src/index.js";
import {
  encodeModelResolutionFile,
  type ModelResolution,
} from "../../../src/schemas/modelResolution.js";
import { decodeModelRouting } from "../../../src/schemas/modelRouting.js";
import { readModelResolutionFile } from "../../../src/schemas/persisted.js";
import { CURRENT_STAMPS } from "../../../src/schemas/release.js";
import { schemaUrl } from "../../../src/schemas/schemaUrl.js";

const file = "/work/garden/.phax/runs/garden-sync/phase-01/model-resolution.json";
const currentStamp = schemaUrl("model-resolution", CURRENT_STAMPS["model-resolution"]);
// The package names the current shape `next` until the release cut renames its snapshot to the
// release, then by that release: the label follows the snapshot on disk.
const REPO_ROOT = join(import.meta.dirname, "..", "..", "..");
const currentPackageShape = existsSync(join(REPO_ROOT, snapshotPath("model-resolution", "next")))
  ? "next"
  : CURRENT_STAMPS["model-resolution"];
const stamp047 = schemaUrl("model-resolution", "0.47.0");

// A resolution phax 0.47.0 could have written: its families are among the seven it knew.
const sonnet = {
  requested: { model: "claude-sonnet-5-5", family: "claude-sonnet", effort: "high" },
  selected: {
    provider: "claude-code",
    family: "claude-sonnet",
    thinking: "high",
    concreteModel: "claude-sonnet-5-5",
  },
  relationship: "exact",
  route: { kind: "direct" },
  reason: "claude-code serves claude-sonnet at high",
} as const;

const nano = {
  requested: { model: "mistral-5-0-nano", family: "mistral-nano", effort: "low" },
  selected: {
    provider: "mistral-vibe",
    family: "mistral-nano",
    thinking: "low",
    concreteModel: "mistral-5-0-nano",
  },
  relationship: "exact",
  route: { kind: "direct" },
  reason: "mistral-vibe serves mistral-nano at low",
} as const;

describe("model-routing.json with the Mistral 5 families", () => {
  it("maps requested ids to mistral-flash and mistral-nano", () => {
    const decoded = decodeModelRouting({
      version: 2,
      providerPriority: ["mistral-vibe", "claude-code"],
      allowDowngrade: true,
      equivalence: {},
      requestedModelNormalization: { "my-flash": "mistral-flash", "my-nano": "mistral-nano" },
    });
    if (Result.isFailure(decoded)) throw new Error(String(decoded.failure));
    expect(decoded.success.requestedModelNormalization).toEqual({
      "my-flash": "mistral-flash",
      "my-nano": "mistral-nano",
    });
  });
});

describe("model-resolution.json across its shapes", () => {
  it("is stamped above 0.47.0 at the current release", () => {
    expect(CURRENT_STAMPS["model-resolution"]).not.toBe("0.47.0");
  });

  it.each([
    {
      name: "a current document naming mistral-nano",
      document: { $schema: currentStamp, ...nano },
      phaxShape: "current",
      phaxValue: nano,
      packageShape: currentPackageShape,
    },
    {
      name: "a 0.47.0 document",
      document: { $schema: stamp047, ...sonnet },
      phaxShape: "current",
      phaxValue: sonnet,
      packageShape: "0.47.0",
    },
    {
      name: "a pre-schema document",
      document: sonnet,
      phaxShape: "pre-schema",
      phaxValue: sonnet,
      packageShape: "pre-schema",
    },
  ])("reads $name in phax and in the package", (row) => {
    expect(readModelResolutionFile(file, row.document)).toEqual(
      Result.succeed({ shape: row.phaxShape, value: row.phaxValue }),
    );
    const parsed = parseModelResolution(row.document);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.shape).toBe(row.packageShape);
    expect(parsed.value).toEqual(row.document);
  });

  it("refuses a 0.47.0 document naming mistral-nano in phax and in the package, naming the family", () => {
    const document = { $schema: stamp047, ...nano };
    const read = readModelResolutionFile(file, document);
    expect(Result.isFailure(read)).toBe(true);
    if (Result.isSuccess(read)) return;
    expect(read.failure.format).toBe("model-resolution");
    expect(read.failure.reason).toBe("unreadable");
    expect(read.failure.message.startsWith(`${file}: `)).toBe(true);
    expect(read.failure.message).toContain("mistral-nano");

    const parsed = parseModelResolution(document);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.error.path).toBe("requested.family");
    expect(parsed.error.message).toContain("mistral-nano");
  });

  it("round-trips a resolution naming mistral-flash in requested and selected", () => {
    const effort = fc.constantFrom("off", "low", "medium", "high", "xhigh", "max" as const);
    fc.assert(
      fc.property(effort, fc.option(effort, { nil: undefined }), (requested, thinking) => {
        const value: ModelResolution = {
          requested: { model: "mistral-5-0-flash", family: "mistral-flash", effort: requested },
          selected: {
            provider: "mistral-vibe",
            family: "mistral-flash",
            ...(thinking === undefined ? {} : { thinking }),
            concreteModel: "mistral-5-0-flash",
          },
          relationship: "exact",
          route: { kind: "direct" },
          reason: `mistral-vibe serves mistral-flash at ${requested}`,
        };
        const encoded = encodeModelResolutionFile({ $schema: currentStamp, ...value });
        expect(readModelResolutionFile(file, encoded)).toEqual(
          Result.succeed({ shape: "current", value }),
        );
      }),
      { seed: 51, numRuns: 50 },
    );
  });
});
