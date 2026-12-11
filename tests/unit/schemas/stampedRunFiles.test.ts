// The run files of spec stamped-run-files, read through the bridge
// (src/schemas/persisted.ts): each reads its current document as `current` and
// the document an earlier phax wrote before `$schema` as `pre-schema`, to the
// same facts; refuses a stamped document carrying `version` (reason
// `unreadable`) and one stamped above the running phax (reason
// `newer-release`, which its callers never answer as an absent file); and its
// writer's document, `$schema` aside, is the
// pre-schema document without `version`. Stamps come from PHAX_RELEASE and
// currentSchemaUrl, never named literally.
import { Effect, Layer, Result } from "effect";
import { describe, expect, it } from "vitest";
import {
  configSnapshotPath,
  takeConfigSnapshot,
  writeConfigSnapshot,
} from "../../../src/app/configSnapshot.js";
import { FakeFileSystemImpl } from "../../../src/infra/fakes/fs.js";
import { FileSystem } from "../../../src/ports/fs.js";
import { encodeCodeReviewSessionFile } from "../../../src/schemas/codeReviewSession.js";
import { encodeAdjustPlanSessionFile } from "../../../src/schemas/adjustPlanSession.js";
import {
  currentSchemaUrl,
  currentShapeOnly,
  modelResolutionSelection,
  readAdjustPlanSessionFile,
  readAgentBindingFile,
  readCodeReviewSessionFile,
  readConfigSnapshotFile,
  readGlobalFileReconciliationFile,
  readModelResolutionFile,
  readPublicationFile,
  readSecurityPostureFile,
  withSchemaUrl,
} from "../../../src/schemas/persisted.js";
import type { SecurityPosture } from "../../../src/schemas/securityPosture.js";
import { writeSecurityFile } from "../../../src/app/interactiveFiles.js";
import { encodeAgentBindingFile } from "../../../src/schemas/phaseAgentBinding.js";
import { encodeModelResolutionFile } from "../../../src/schemas/modelResolution.js";
import { encodeGlobalFileReconciliationFile } from "../../../src/schemas/globalReconciliation.js";
import { encodePublicationFile } from "../../../src/schemas/publication.js";
import { PHAX_RELEASE } from "../../../src/schemas/release.js";
import { schemaUrl } from "../../../src/schemas/schemaUrl.js";

const [major = 0, minor = 0] = PHAX_RELEASE.split(".").map(Number);
/** One minor release above the running phax. */
const NEWER_RELEASE = `${major}.${minor + 1}.0`;

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A copy of `doc` without `key`. */
function withoutKey(doc: Readonly<Record<string, unknown>>, key: string) {
  const { [key]: _removed, ...rest } = doc;
  return rest;
}

describe("code-review-session", () => {
  const file = "/work/garden/.phax/runs/garden-sync/code-review-session.json";

  // The facts of the spec's §6 before and after examples.
  const session = {
    shortName: "garden-sync",
    runId: "20261210-0912-garden",
    provider: "claude-code",
    sessionId: "0b6f3c2e-5d41-4e7a-9c11-2f8a7d3e9b10",
    worktreePath: "/work/garden/.phax/worktrees/garden-sync/review",
    createdAt: "2026-12-10T11:20:00.000Z",
    updatedAt: "2026-12-10T11:41:37.000Z",
  } as const;
  const before = { version: 1, ...session };
  const after = { $schema: currentSchemaUrl("code-review-session"), ...session };

  it("reads the spec's after document as current, without its $schema", () => {
    expect(readCodeReviewSessionFile(file, after)).toEqual(
      Result.succeed({ shape: "current", value: session }),
    );
  });

  it("reads the spec's before document as pre-schema, to the after document's facts", () => {
    const read = readCodeReviewSessionFile(file, before);
    expect(read).toEqual(Result.succeed({ shape: "pre-schema", value: session }));
    if (Result.isFailure(read)) return;
    expect(read.success.value).toEqual(withoutKey(after, "$schema"));
  });

  it("refuses a document stamped at the current stamp that carries version, naming the file and version", () => {
    const read = readCodeReviewSessionFile(file, { ...after, version: 1 });
    expect(Result.isFailure(read)).toBe(true);
    if (Result.isSuccess(read)) return;
    expect(read.failure.format).toBe("code-review-session");
    expect(read.failure.reason).toBe("unreadable");
    expect(read.failure.message.startsWith(`${file}: `)).toBe(true);
    expect(read.failure.message).toContain("version");
  });

  it("refuses a document stamped above the running phax as newer-release, saying to upgrade", () => {
    const read = readCodeReviewSessionFile(file, {
      ...after,
      $schema: schemaUrl("code-review-session", NEWER_RELEASE),
    });
    expect(read).toEqual(
      Result.fail({
        _tag: "PersistedReadError",
        file,
        format: "code-review-session",
        reason: "newer-release",
        message: `${file}: code review session ${NEWER_RELEASE} is newer than this phax (${PHAX_RELEASE}) — upgrade phax to read it`,
      }),
    );
  });

  it("refuses a document without $schema that is not in the pre-schema shape, naming the file", () => {
    const read = readCodeReviewSessionFile(file, withoutKey(before, "version"));
    expect(Result.isFailure(read)).toBe(true);
    if (Result.isSuccess(read)) return;
    expect(read.failure.reason).toBe("unreadable");
    expect(read.failure.message.startsWith(`${file}: code review session without $schema`)).toBe(
      true,
    );
  });

  it("writes the spec's in-memory value as the before example without version, $schema first", () => {
    const written: unknown = JSON.parse(
      JSON.stringify(encodeCodeReviewSessionFile(withSchemaUrl("code-review-session", session))),
    );
    if (!isRecord(written)) throw new Error("the writer wrote no JSON object");
    expect(Object.keys(written)[0]).toBe("$schema");
    expect(written["$schema"]).toBe(currentSchemaUrl("code-review-session"));
    expect(withoutKey(written, "$schema")).toEqual(withoutKey(before, "version"));
  });
});

describe("adjust-plan-session", () => {
  const file =
    "/work/garden/.phax/runs/example.garden-sync/adjust-plan-sessions/work-garden-docs-plans-2612110930-garden-beds-plan-md/session.json";

  // The facts of the spec's §6 before and after examples.
  const session = {
    planPath: "/work/garden/docs/plans/2612110930-garden-beds-plan.md",
    landedRunKey: "example.garden-sync",
    provider: "claude-code",
    sessionId: "5c8e1d72-0a4b-4f39-b6e2-9d17c3a0f845",
    cwd: "/work/garden",
    createdAt: "2026-12-11T10:05:00.000Z",
    updatedAt: "2026-12-11T10:05:00.000Z",
  } as const;
  const before = { version: 1, ...session };
  const after = { $schema: currentSchemaUrl("adjust-plan-session"), ...session };

  it("reads the spec's after document as current, without its $schema", () => {
    expect(readAdjustPlanSessionFile(file, after)).toEqual(
      Result.succeed({ shape: "current", value: session }),
    );
  });

  it("reads the spec's before document as pre-schema, to the after document's facts", () => {
    const read = readAdjustPlanSessionFile(file, before);
    expect(read).toEqual(Result.succeed({ shape: "pre-schema", value: session }));
    if (Result.isFailure(read)) return;
    expect(read.success.value).toEqual(withoutKey(after, "$schema"));
  });

  it("refuses a document stamped at the current stamp that carries version, naming the file and version", () => {
    const read = readAdjustPlanSessionFile(file, { ...after, version: 1 });
    expect(Result.isFailure(read)).toBe(true);
    if (Result.isSuccess(read)) return;
    expect(read.failure.format).toBe("adjust-plan-session");
    expect(read.failure.reason).toBe("unreadable");
    expect(read.failure.message.startsWith(`${file}: `)).toBe(true);
    expect(read.failure.message).toContain("version");
  });

  it("refuses a document stamped above the running phax as newer-release, saying to upgrade", () => {
    const read = readAdjustPlanSessionFile(file, {
      ...after,
      $schema: schemaUrl("adjust-plan-session", NEWER_RELEASE),
    });
    expect(read).toEqual(
      Result.fail({
        _tag: "PersistedReadError",
        file,
        format: "adjust-plan-session",
        reason: "newer-release",
        message: `${file}: adjust-plan session ${NEWER_RELEASE} is newer than this phax (${PHAX_RELEASE}) — upgrade phax to read it`,
      }),
    );
  });

  it("refuses a document without $schema that is not in the pre-schema shape, naming the file", () => {
    const read = readAdjustPlanSessionFile(file, withoutKey(before, "version"));
    expect(Result.isFailure(read)).toBe(true);
    if (Result.isSuccess(read)) return;
    expect(read.failure.reason).toBe("unreadable");
    expect(read.failure.message.startsWith(`${file}: adjust-plan session without $schema`)).toBe(
      true,
    );
  });

  it("writes the spec's in-memory value as the before example without version, $schema first", () => {
    const written: unknown = JSON.parse(
      JSON.stringify(encodeAdjustPlanSessionFile(withSchemaUrl("adjust-plan-session", session))),
    );
    if (!isRecord(written)) throw new Error("the writer wrote no JSON object");
    expect(Object.keys(written)[0]).toBe("$schema");
    expect(written["$schema"]).toBe(currentSchemaUrl("adjust-plan-session"));
    expect(withoutKey(written, "$schema")).toEqual(withoutKey(before, "version"));
  });
});

describe("publication", () => {
  const file = "/work/garden/.phax/runs/garden-sync/publication.json";

  // The facts of the spec's §6 before and after examples.
  const publication = {
    enabled: true,
    provider: "github",
    remote: "origin",
    branch: "phax/garden-sync",
    baseBranch: "main",
    pushStatus: "pushed",
    prStatus: "created",
    pullRequestUrl: "https://github.com/example/garden/pull/42",
    createdAt: "2026-12-10T10:02:11.000Z",
  } as const;
  const before = { version: 1, ...publication };
  const after = { $schema: currentSchemaUrl("publication"), ...publication };

  it("reads the spec's after document as current, without its $schema", () => {
    expect(readPublicationFile(file, after)).toEqual(
      Result.succeed({ shape: "current", value: publication }),
    );
  });

  it("reads the spec's before document as pre-schema, to the after document's facts", () => {
    const read = readPublicationFile(file, before);
    expect(read).toEqual(Result.succeed({ shape: "pre-schema", value: publication }));
    if (Result.isFailure(read)) return;
    expect(read.success.value).toEqual(withoutKey(after, "$schema"));
  });

  it("reads a pre-schema document with a key phax never named, as phax read it", () => {
    expect(readPublicationFile(file, { ...before, note: "kept by hand" })).toEqual(
      Result.succeed({ shape: "pre-schema", value: publication }),
    );
  });

  it("refuses a document stamped at the current stamp that carries version, naming the file and version", () => {
    const read = readPublicationFile(file, { ...after, version: 1 });
    expect(Result.isFailure(read)).toBe(true);
    if (Result.isSuccess(read)) return;
    expect(read.failure.format).toBe("publication");
    expect(read.failure.reason).toBe("unreadable");
    expect(read.failure.message.startsWith(`${file}: `)).toBe(true);
    expect(read.failure.message).toContain("version");
  });

  it("refuses a document stamped above the running phax as newer-release, saying to upgrade", () => {
    const read = readPublicationFile(file, {
      ...after,
      $schema: schemaUrl("publication", NEWER_RELEASE),
    });
    expect(read).toEqual(
      Result.fail({
        _tag: "PersistedReadError",
        file,
        format: "publication",
        reason: "newer-release",
        message: `${file}: publication record ${NEWER_RELEASE} is newer than this phax (${PHAX_RELEASE}) — upgrade phax to read it`,
      }),
    );
  });

  it("refuses a document without $schema that is not in the pre-schema shape, naming the file", () => {
    const read = readPublicationFile(file, publication);
    expect(Result.isFailure(read)).toBe(true);
    if (Result.isSuccess(read)) return;
    expect(read.failure.reason).toBe("unreadable");
    expect(read.failure.message.startsWith(`${file}: publication record without $schema`)).toBe(
      true,
    );
  });

  it("writes the spec's in-memory value as the before example without version, $schema first", () => {
    const written: unknown = JSON.parse(
      JSON.stringify(encodePublicationFile(withSchemaUrl("publication", publication))),
    );
    if (!isRecord(written)) throw new Error("the writer wrote no JSON object");
    expect(Object.keys(written)[0]).toBe("$schema");
    expect(written["$schema"]).toBe(currentSchemaUrl("publication"));
    expect(withoutKey(written, "$schema")).toEqual(withoutKey(before, "version"));
  });
});

describe("agent-binding", () => {
  const file = "/work/garden/.phax/runs/garden-sync/phase-02/agent-binding.json";

  // The facts of the spec's §6 before and after examples.
  const binding = {
    shortName: "garden-sync",
    runId: "20261210-0912-garden",
    phaseId: "phase-02",
    phaseIndex: 1,
    phaseName: "Water the beds",
    provider: "claude-code",
    adapter: "claude",
    model: "claude-sonnet-5-5",
    effort: "high",
    sessionId: "7d2e9a40-1c3b-4f6e-8a5d-0e4b2c9f1a77",
    sessionHandle: null,
    worktreePath: "/work/garden/.phax/worktrees/garden-sync/phase-02",
    cwd: "/work/garden/.phax/worktrees/garden-sync/phase-02",
    launchedAt: "2026-12-10T09:30:12.000Z",
    status: "running",
  } as const;
  const before = { version: 1, ...binding };
  const after = { $schema: currentSchemaUrl("agent-binding"), ...binding };

  it("reads the spec's after document as current, without its $schema", () => {
    expect(readAgentBindingFile(file, after)).toEqual(
      Result.succeed({ shape: "current", value: binding }),
    );
  });

  it("reads the spec's before document as pre-schema, to the after document's facts", () => {
    const read = readAgentBindingFile(file, before);
    expect(read).toEqual(Result.succeed({ shape: "pre-schema", value: binding }));
    if (Result.isFailure(read)) return;
    expect(read.success.value).toEqual(withoutKey(after, "$schema"));
  });

  it("reads a pre-schema document with a key phax never named, as phax read it", () => {
    expect(readAgentBindingFile(file, { ...before, note: "kept by hand" })).toEqual(
      Result.succeed({ shape: "pre-schema", value: binding }),
    );
  });

  it("refuses a document stamped at the current stamp that carries version, naming the file and version", () => {
    const read = readAgentBindingFile(file, { ...after, version: 1 });
    expect(Result.isFailure(read)).toBe(true);
    if (Result.isSuccess(read)) return;
    expect(read.failure.format).toBe("agent-binding");
    expect(read.failure.reason).toBe("unreadable");
    expect(read.failure.message.startsWith(`${file}: `)).toBe(true);
    expect(read.failure.message).toContain("version");
  });

  it("refuses a document stamped above the running phax as newer-release, saying to upgrade", () => {
    const read = readAgentBindingFile(file, {
      ...after,
      $schema: schemaUrl("agent-binding", NEWER_RELEASE),
    });
    expect(read).toEqual(
      Result.fail({
        _tag: "PersistedReadError",
        file,
        format: "agent-binding",
        reason: "newer-release",
        message: `${file}: agent binding ${NEWER_RELEASE} is newer than this phax (${PHAX_RELEASE}) — upgrade phax to read it`,
      }),
    );
  });

  it("refuses a document without $schema that is not in the pre-schema shape, naming the file", () => {
    const read = readAgentBindingFile(file, binding);
    expect(Result.isFailure(read)).toBe(true);
    if (Result.isSuccess(read)) return;
    expect(read.failure.reason).toBe("unreadable");
    expect(read.failure.message.startsWith(`${file}: agent binding without $schema`)).toBe(true);
  });

  it("writes the spec's in-memory value as the before example without version, $schema first", () => {
    const written: unknown = JSON.parse(
      JSON.stringify(encodeAgentBindingFile(withSchemaUrl("agent-binding", binding))),
    );
    if (!isRecord(written)) throw new Error("the writer wrote no JSON object");
    expect(Object.keys(written)[0]).toBe("$schema");
    expect(written["$schema"]).toBe(currentSchemaUrl("agent-binding"));
    expect(withoutKey(written, "$schema")).toEqual(withoutKey(before, "version"));
  });
});

describe("model-resolution", () => {
  const file = "/work/garden/.phax/runs/garden-sync/phase-02/model-resolution.json";

  // The spec's §6 before example: phax wrote it with no schema and no version.
  const before = {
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
  const after = { $schema: currentSchemaUrl("model-resolution"), ...before };
  // A resolution phax wrote before 0.45.0: no route.
  const { route: _route, ...withoutRoute } = before;
  // One phax wrote before 0.6.0: no route, and the retired tier scale's tier.
  const withTier = { ...withoutRoute, normalizedTier: "strong" } as const;

  it("reads the spec's after document as current, without its $schema", () => {
    expect(readModelResolutionFile(file, after)).toEqual(
      Result.succeed({ shape: "current", value: before }),
    );
  });

  it("reads the spec's before document as pre-schema, to the after document's facts", () => {
    const read = readModelResolutionFile(file, before);
    expect(read).toEqual(Result.succeed({ shape: "pre-schema", value: before }));
    if (Result.isFailure(read)) return;
    expect(read.success.value).toEqual(withoutKey(after, "$schema"));
  });

  it.each([
    ["without route (0.6.0 to 0.44)", withoutRoute],
    ["without route, with its tier (before 0.6.0)", withTier],
  ])("reads a document written %s as pre-schema, never lifted", (_name, document) => {
    expect(readModelResolutionFile(file, document)).toEqual(
      Result.succeed({ shape: "pre-schema", value: document }),
    );
  });

  it.each([
    ["the current document", after],
    ["the spec's before document, with route", before],
    ["a document without route", withoutRoute],
    ["a document without route, with its tier", withTier],
  ])("gives the same provider, model and thinking for %s", (_name, document) => {
    const read = readModelResolutionFile(file, document);
    if (Result.isFailure(read)) throw new Error(read.failure.message);
    expect(modelResolutionSelection(read.success)).toEqual(before.selected);
  });

  it("refuses a pre-schema document with a key phax never wrote, naming the file", () => {
    const read = readModelResolutionFile(file, { ...before, note: "kept by hand" });
    expect(Result.isFailure(read)).toBe(true);
    if (Result.isSuccess(read)) return;
    expect(read.failure.reason).toBe("unreadable");
    expect(read.failure.message.startsWith(`${file}: model resolution without $schema`)).toBe(true);
  });

  it("refuses a document stamped at the current stamp that carries version, naming the file and version", () => {
    const read = readModelResolutionFile(file, { ...after, version: 1 });
    expect(Result.isFailure(read)).toBe(true);
    if (Result.isSuccess(read)) return;
    expect(read.failure.format).toBe("model-resolution");
    expect(read.failure.reason).toBe("unreadable");
    expect(read.failure.message.startsWith(`${file}: `)).toBe(true);
    expect(read.failure.message).toContain("version");
  });

  it("refuses a document stamped above the running phax as newer-release, saying to upgrade", () => {
    const read = readModelResolutionFile(file, {
      ...after,
      $schema: schemaUrl("model-resolution", NEWER_RELEASE),
    });
    expect(read).toEqual(
      Result.fail({
        _tag: "PersistedReadError",
        file,
        format: "model-resolution",
        reason: "newer-release",
        message: `${file}: model resolution ${NEWER_RELEASE} is newer than this phax (${PHAX_RELEASE}) — upgrade phax to read it`,
      }),
    );
  });

  it("writes the spec's in-memory value as the before example, $schema first", () => {
    const written: unknown = JSON.parse(
      JSON.stringify(encodeModelResolutionFile(withSchemaUrl("model-resolution", before))),
    );
    if (!isRecord(written)) throw new Error("the writer wrote no JSON object");
    expect(Object.keys(written)[0]).toBe("$schema");
    expect(written["$schema"]).toBe(currentSchemaUrl("model-resolution"));
    expect(withoutKey(written, "$schema")).toEqual(before);
    expect(Object.keys(withoutKey(written, "$schema"))).toEqual(Object.keys(before));
  });
});

describe("global-file-reconciliation", () => {
  const file = "/work/garden/.phax/runs/garden-sync/global-file-reconciliation.json";

  // The facts of the spec's §6 before and after examples.
  const entry = {
    path: "src/beds.ts",
    plannedInPhases: ["phase-01"],
    touchedInPhases: ["phase-01"],
    optionalInPhases: [],
    expectedActions: ["edit"],
    actualActions: ["modified"],
    planned: true,
    unplanned: false,
    missing: false,
    extraTouch: false,
    attention: "ok",
    reviewCorrectedInPhases: [],
    status: "matched",
  } as const;
  const before = { files: [entry], unplanned: [], missing: [], attentionPoints: [] };
  const after = { $schema: currentSchemaUrl("global-file-reconciliation"), ...before };

  // An entry phax wrote before review corrections: no reviewCorrectedInPhases.
  const olderEntry = withoutKey(entry, "reviewCorrectedInPhases");
  const older = {
    files: [olderEntry, { ...olderEntry, path: "src/compost.ts", status: "unplanned" }],
    unplanned: [{ ...olderEntry, path: "src/compost.ts", status: "unplanned" }],
    missing: [],
    attentionPoints: [olderEntry],
  };

  it("reads the spec's after document as current, without its $schema", () => {
    expect(readGlobalFileReconciliationFile(file, after)).toEqual(
      Result.succeed({ shape: "current", value: before }),
    );
  });

  it("reads the spec's before document as pre-schema, to the after document's facts", () => {
    const read = readGlobalFileReconciliationFile(file, before);
    expect(read).toEqual(Result.succeed({ shape: "pre-schema", value: before }));
    if (Result.isFailure(read)) return;
    expect(read.success.value).toEqual(withoutKey(after, "$schema"));
  });

  it("reads a document written after review corrections with a review-corrected entry as pre-schema", () => {
    const corrected = {
      ...entry,
      touchedInPhases: [],
      reviewCorrectedInPhases: ["phase-02"],
      status: "review-corrected",
    };
    const document = { ...before, files: [corrected], attentionPoints: [corrected] };
    expect(readGlobalFileReconciliationFile(file, document)).toEqual(
      Result.succeed({ shape: "pre-schema", value: document }),
    );
  });

  it("reads a document written before review corrections with reviewCorrectedInPhases [] on each entry", () => {
    const lifted = (e: Readonly<Record<string, unknown>>) => ({
      ...e,
      reviewCorrectedInPhases: [],
    });
    expect(readGlobalFileReconciliationFile(file, older)).toEqual(
      Result.succeed({
        shape: "pre-schema",
        value: {
          files: older.files.map(lifted),
          unplanned: older.unplanned.map(lifted),
          missing: [],
          attentionPoints: older.attentionPoints.map(lifted),
        },
      }),
    );
  });

  it("reads a pre-schema document with a key phax never named, as phax read it", () => {
    expect(readGlobalFileReconciliationFile(file, { ...before, note: "kept by hand" })).toEqual(
      Result.succeed({ shape: "pre-schema", value: before }),
    );
  });

  it("refuses a document stamped at the current stamp that carries version, naming the file and version", () => {
    const read = readGlobalFileReconciliationFile(file, { ...after, version: 1 });
    expect(Result.isFailure(read)).toBe(true);
    if (Result.isSuccess(read)) return;
    expect(read.failure.format).toBe("global-file-reconciliation");
    expect(read.failure.reason).toBe("unreadable");
    expect(read.failure.message.startsWith(`${file}: `)).toBe(true);
    expect(read.failure.message).toContain("version");
  });

  it("refuses a document stamped above the running phax as newer-release, saying to upgrade", () => {
    const read = readGlobalFileReconciliationFile(file, {
      ...after,
      $schema: schemaUrl("global-file-reconciliation", NEWER_RELEASE),
    });
    expect(read).toEqual(
      Result.fail({
        _tag: "PersistedReadError",
        file,
        format: "global-file-reconciliation",
        reason: "newer-release",
        message: `${file}: global file reconciliation ${NEWER_RELEASE} is newer than this phax (${PHAX_RELEASE}) — upgrade phax to read it`,
      }),
    );
  });

  it("refuses a document without $schema in neither pre-schema shape, naming the file", () => {
    const read = readGlobalFileReconciliationFile(file, {
      ...before,
      files: [{ ...entry, status: "bogus-value" }],
    });
    expect(Result.isFailure(read)).toBe(true);
    if (Result.isSuccess(read)) return;
    expect(read.failure.reason).toBe("unreadable");
    expect(
      read.failure.message.startsWith(`${file}: global file reconciliation without $schema`),
    ).toBe(true);
  });

  it("writes the spec's in-memory value as the before example, $schema first", () => {
    const written: unknown = JSON.parse(
      JSON.stringify(
        encodeGlobalFileReconciliationFile(withSchemaUrl("global-file-reconciliation", before)),
      ),
    );
    if (!isRecord(written)) throw new Error("the writer wrote no JSON object");
    expect(Object.keys(written)[0]).toBe("$schema");
    expect(written["$schema"]).toBe(currentSchemaUrl("global-file-reconciliation"));
    expect(Object.hasOwn(written, "version")).toBe(false);
    expect(withoutKey(written, "$schema")).toEqual(before);
  });
});

describe("config-snapshot", () => {
  const runPath = "/work/garden/.phax/runs/garden-sync";
  const file = configSnapshotPath(runPath);
  const target = { file, format: "config-snapshot", label: "config snapshot" } as const;

  // The facts of the spec's §6 before and after examples.
  const snapshot = {
    takenAt: "2026-12-10T09:14:03.000Z",
    sources: { project: "phax.json", localOverlay: null, globalOverlay: null },
    layers: {
      project: { version: 1, protectedPaths: ["phax.json"] },
      localOverlay: null,
      globalOverlay: null,
    },
    reloads: [],
  };
  const before = { version: 1, ...snapshot };
  const after = { $schema: currentSchemaUrl("config-snapshot"), ...snapshot };

  it("reads the spec's after document as current, without its $schema", () => {
    expect(readConfigSnapshotFile(file, after)).toEqual(
      Result.succeed({ shape: "current", value: snapshot }),
    );
  });

  it('reads a project layer key no phax.json defines, and refuses reloads[0].changed "yes" at reloads.0.changed', () => {
    const layered = {
      ...after,
      layers: { ...after.layers, project: { ...after.layers.project, gardenBeds: { north: 4 } } },
      reloads: [{ at: "2026-12-10T10:00:00.000Z", changed: true }],
    };
    const read = readConfigSnapshotFile(file, layered);
    expect(read).toEqual(
      Result.succeed({ shape: "current", value: withoutKey(layered, "$schema") }),
    );
    const refused = readConfigSnapshotFile(file, {
      ...layered,
      reloads: [{ at: "2026-12-10T10:00:00.000Z", changed: "yes" }],
    });
    expect(Result.isFailure(refused)).toBe(true);
    if (Result.isSuccess(refused)) return;
    expect(refused.failure.reason).toBe("unreadable");
    // The bridge names the path reloads.0.changed as its first violation renders paths.
    expect(refused.failure.message).toBe(
      `${file}: reloads[0].changed: Expected boolean, actual "yes"`,
    );
  });

  it("reads the spec's before document as pre-schema, in its frozen shape, never lifted", () => {
    expect(readConfigSnapshotFile(file, before)).toEqual(
      Result.succeed({ shape: "pre-schema", value: before }),
    );
  });

  it("refuses the pre-schema read in a live run with the live-run sentence naming the file, the shape and the version", () => {
    const read = readConfigSnapshotFile(file, before);
    if (Result.isFailure(read)) throw new Error(read.failure.message);
    expect(currentShapeOnly(read.success, target)).toEqual(
      Result.fail({
        _tag: "PersistedReadError",
        file,
        format: "config-snapshot",
        reason: "unreadable",
        message: `${file}: a config snapshot written before $schema (pre-schema, version 1) is read only as a record — finish this run with the phax that started it`,
      }),
    );
  });

  it("answers the current read's value in a live run", () => {
    const read = readConfigSnapshotFile(file, after);
    if (Result.isFailure(read)) throw new Error(read.failure.message);
    expect(currentShapeOnly(read.success, target)).toEqual(Result.succeed(snapshot));
  });

  it("refuses a document stamped at the current stamp that carries version, naming the file and version", () => {
    const read = readConfigSnapshotFile(file, { ...after, version: 1 });
    expect(Result.isFailure(read)).toBe(true);
    if (Result.isSuccess(read)) return;
    expect(read.failure.format).toBe("config-snapshot");
    expect(read.failure.reason).toBe("unreadable");
    expect(read.failure.message.startsWith(`${file}: `)).toBe(true);
    expect(read.failure.message).toContain("version");
  });

  it("refuses a document stamped above the running phax as newer-release, saying to upgrade", () => {
    const read = readConfigSnapshotFile(file, {
      ...after,
      $schema: schemaUrl("config-snapshot", NEWER_RELEASE),
    });
    expect(read).toEqual(
      Result.fail({
        _tag: "PersistedReadError",
        file,
        format: "config-snapshot",
        reason: "newer-release",
        message: `${file}: config snapshot ${NEWER_RELEASE} is newer than this phax (${PHAX_RELEASE}) — upgrade phax to read it`,
      }),
    );
  });

  it("refuses a document without $schema that is not in the pre-schema shape, naming the file", () => {
    const read = readConfigSnapshotFile(file, withoutKey(before, "version"));
    expect(Result.isFailure(read)).toBe(true);
    if (Result.isSuccess(read)) return;
    expect(read.failure.reason).toBe("unreadable");
    expect(read.failure.message.startsWith(`${file}: config snapshot without $schema`)).toBe(true);
  });

  it("writes the snapshot a run takes as the spec's before example without version, $schema first", () => {
    const fs = new FakeFileSystemImpl();
    const loaded = {
      layers: snapshot.layers,
      files: { project: "/work/garden/phax.json", localOverlay: null, globalOverlay: null },
    };
    Effect.runSync(
      writeConfigSnapshot(
        runPath,
        takeConfigSnapshot(loaded, "/work/garden", snapshot.takenAt),
      ).pipe(Effect.provide(Layer.succeed(FileSystem, fs))),
    );
    const written: unknown = JSON.parse(fs.getFile(file) ?? "null");
    if (!isRecord(written)) throw new Error("the writer wrote no JSON object");
    expect(Object.keys(written)[0]).toBe("$schema");
    expect(written["$schema"]).toBe(currentSchemaUrl("config-snapshot"));
    expect(Object.hasOwn(written, "version")).toBe(false);
    expect(withoutKey(written, "$schema")).toEqual(withoutKey(before, "version"));
  });
});

describe("security-posture", () => {
  const phaseFolder = "/work/garden/.phax/runs/example.garden-sync/phase-02";
  const file = `${phaseFolder}/security.json`;
  const target = { file, format: "security-posture", label: "security posture" } as const;

  // The facts of the spec's §6 before and after examples.
  const posture: SecurityPosture = {
    mode: "secure",
    provider: "claude-code",
    sandboxEnabled: true,
    filesystem: { allowRead: ["/work/garden"], allowWrite: ["/work/garden"] },
    network: { profile: "provider-only" },
    mcp: { mode: "disabled", allow: [] },
    downgraded: false,
    marks: [],
    agentCommands: [
      {
        command: "pnpm test",
        source: "gate",
        explicit: true,
        requiredByPlan: false,
        enforcement: "exact",
        degraded: false,
      },
    ],
    skillEditGrants: [],
    protectedPaths: { globs: [{ glob: "phax.json", origin: "config" }], enforcement: "enforced" },
    providerSkippedForSecurity: [],
    stop: null,
  };
  const before = { version: 5, ...posture };
  const after = { $schema: currentSchemaUrl("security-posture"), ...posture };
  const v4 = { ...before, version: 4 };

  it("reads the spec's after document as current, without its $schema", () => {
    expect(readSecurityPostureFile(file, after)).toEqual(
      Result.succeed({ shape: "current", value: posture }),
    );
  });

  it("refuses a document at the current stamp whose first glob has origin unrecorded, at protectedPaths.globs.0.origin", () => {
    const read = readSecurityPostureFile(file, {
      ...after,
      protectedPaths: {
        globs: [{ glob: "phax.json", origin: "unrecorded" }],
        enforcement: "enforced",
      },
    });
    expect(Result.isFailure(read)).toBe(true);
    if (Result.isSuccess(read)) return;
    expect(read.failure.reason).toBe("unreadable");
    // The bridge names the path protectedPaths.globs.0.origin as its first violation renders paths.
    expect(read.failure.message.startsWith(`${file}: protectedPaths.globs[0].origin: `)).toBe(true);
  });

  it("reads a version 4 document as pre-schema, in its frozen shape, never lifted", () => {
    expect(readSecurityPostureFile(file, v4)).toEqual(
      Result.succeed({ shape: "pre-schema", value: v4 }),
    );
  });

  it("refuses the version 4 read in a live run with the live-run sentence naming the file, the shape and the version", () => {
    const read = readSecurityPostureFile(file, v4);
    if (Result.isFailure(read)) throw new Error(read.failure.message);
    expect(currentShapeOnly(read.success, target)).toEqual(
      Result.fail({
        _tag: "PersistedReadError",
        file,
        format: "security-posture",
        reason: "unreadable",
        message: `${file}: a security posture written before $schema (pre-schema, version 4) is read only as a record — finish this run with the phax that started it`,
      }),
    );
  });

  it("answers the current read's value in a live run", () => {
    const read = readSecurityPostureFile(file, after);
    if (Result.isFailure(read)) throw new Error(read.failure.message);
    expect(currentShapeOnly(read.success, target)).toEqual(Result.succeed(posture));
  });

  it("refuses a document stamped at the current stamp that carries version, naming the file and version", () => {
    const read = readSecurityPostureFile(file, { ...after, version: 5 });
    expect(Result.isFailure(read)).toBe(true);
    if (Result.isSuccess(read)) return;
    expect(read.failure.format).toBe("security-posture");
    expect(read.failure.reason).toBe("unreadable");
    expect(read.failure.message.startsWith(`${file}: `)).toBe(true);
    expect(read.failure.message).toContain("version");
  });

  it("refuses a document stamped above the running phax as newer-release, saying to upgrade", () => {
    const read = readSecurityPostureFile(file, {
      ...after,
      $schema: schemaUrl("security-posture", NEWER_RELEASE),
    });
    expect(read).toEqual(
      Result.fail({
        _tag: "PersistedReadError",
        file,
        format: "security-posture",
        reason: "newer-release",
        message: `${file}: security posture ${NEWER_RELEASE} is newer than this phax (${PHAX_RELEASE}) — upgrade phax to read it`,
      }),
    );
  });

  it("refuses a document without $schema that is not in the pre-schema shape, naming the file", () => {
    const read = readSecurityPostureFile(file, withoutKey(before, "version"));
    expect(Result.isFailure(read)).toBe(true);
    if (Result.isSuccess(read)) return;
    expect(read.failure.reason).toBe("unreadable");
    expect(read.failure.message.startsWith(`${file}: security posture without $schema`)).toBe(true);
  });

  it("writes the posture as the spec's before example without version, $schema first", () => {
    const fs = new FakeFileSystemImpl();
    Effect.runSync(
      writeSecurityFile(phaseFolder, posture).pipe(Effect.provide(Layer.succeed(FileSystem, fs))),
    );
    const written: unknown = JSON.parse(fs.getFile(file) ?? "null");
    if (!isRecord(written)) throw new Error("the writer wrote no JSON object");
    expect(Object.keys(written)[0]).toBe("$schema");
    expect(written["$schema"]).toBe(currentSchemaUrl("security-posture"));
    expect(Object.hasOwn(written, "version")).toBe(false);
    expect(withoutKey(written, "$schema")).toEqual(withoutKey(before, "version"));
  });
});
