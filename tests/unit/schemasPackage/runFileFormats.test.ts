// The run files of spec stamped-run-files (and the adjust-plan session of spec
// stamped-run-files-follow-up) in @lbdremy/phax-schemas: each
// parse function reads the current document at its current shape and the
// document phax wrote before `$schema` as `pre-schema`, its upgrade gives both
// the same value, and parseDocument identifies a stamped document by its
// `$schema` alone. Stamps and shape names come from currentSchemaUrl and
// CURRENT_SHAPES, never named literally.
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CURRENT_SHAPES } from "../../../packages/schemas/src/generated/index.js";
import {
  parseAdjustPlanSession,
  parseAgentBinding,
  parseCodeReviewSession,
  parseConfigSnapshot,
  parseDocument,
  parseGlobalFileReconciliation,
  parseModelResolution,
  parsePublication,
  parseSecurityPosture,
  toLatestAdjustPlanSession,
  toLatestAgentBinding,
  toLatestCodeReviewSession,
  toLatestConfigSnapshot,
  toLatestGlobalFileReconciliation,
  toLatestModelResolution,
  toLatestPublication,
  toLatestSecurityPosture,
  UNKNOWN,
} from "../../../packages/schemas/src/index.js";
import { preSchemaUnsupportedMessage } from "../../../packages/schemas/src/shapes.js";
import { currentSchemaUrl } from "../../../src/schemas/persisted.js";
import { isRelease } from "../../../src/schemas/schemaUrl.js";
import { validDocuments } from "./documents.js";

describe("code-review-session", () => {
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
  const before = { version: 1, ...session } as const;
  const after = { $schema: currentSchemaUrl("code-review-session"), ...session };

  it("reads the after example at the current shape", () => {
    expect(parseCodeReviewSession(after)).toEqual({
      ok: true,
      shape: CURRENT_SHAPES["code-review-session"],
      value: after,
    });
  });

  it("reads the before example as pre-schema", () => {
    expect(parseCodeReviewSession(before)).toEqual({
      ok: true,
      shape: "pre-schema",
      value: before,
    });
  });

  it("upgrades both examples to the same value, with neither $schema nor version", () => {
    expect(toLatestCodeReviewSession(after)).toEqual(session);
    expect(toLatestCodeReviewSession(before)).toEqual(session);
  });

  it("refuses a stamped document carrying version at version", () => {
    const result = parseCodeReviewSession({ ...after, version: 1 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.path).toBe("version");
  });

  // Until a release renames `next`, no release has written its $schema: the
  // refusal names none. Once one has, it names that release.
  it("refuses a document without $schema outside the pre-schema shape as older than its first $schema release", () => {
    const current = CURRENT_SHAPES["code-review-session"];
    const result = parseCodeReviewSession(session);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.path).toBe("version");
    expect(result.error.message).toBe(
      preSchemaUnsupportedMessage(
        "code review session",
        "is missing",
        isRelease(current) ? current : null,
      ),
    );
  });

  it("is identified by parseDocument from its $schema as code-review-session", () => {
    expect(parseDocument(after)).toEqual({
      ok: true,
      format: "code-review-session",
      shape: CURRENT_SHAPES["code-review-session"],
      value: after,
    });
  });
});

describe("adjust-plan-session", () => {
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
  const before = { version: 1, ...session } as const;
  const after = { $schema: currentSchemaUrl("adjust-plan-session"), ...session };

  it("reads the after example at the current shape", () => {
    expect(parseAdjustPlanSession(after)).toEqual({
      ok: true,
      shape: CURRENT_SHAPES["adjust-plan-session"],
      value: after,
    });
  });

  it("reads the before example as pre-schema", () => {
    expect(parseAdjustPlanSession(before)).toEqual({
      ok: true,
      shape: "pre-schema",
      value: before,
    });
  });

  it("upgrades both examples to the same value, with neither $schema nor version", () => {
    expect(toLatestAdjustPlanSession(after)).toEqual(session);
    expect(toLatestAdjustPlanSession(before)).toEqual(session);
  });

  it("refuses a stamped document carrying version at version", () => {
    const result = parseAdjustPlanSession({ ...after, version: 1 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.path).toBe("version");
  });

  // Until a release renames `next`, no release has written its $schema: the
  // refusal names none. Once one has, it names that release.
  it("refuses a document without $schema outside the pre-schema shape as older than its first $schema release", () => {
    const current = CURRENT_SHAPES["adjust-plan-session"];
    const result = parseAdjustPlanSession(session);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.path).toBe("version");
    expect(result.error.message).toBe(
      preSchemaUnsupportedMessage(
        "adjust-plan session",
        "is missing",
        isRelease(current) ? current : null,
      ),
    );
  });

  it("is identified by parseDocument from its $schema as adjust-plan-session", () => {
    expect(parseDocument(after)).toEqual({
      ok: true,
      format: "adjust-plan-session",
      shape: CURRENT_SHAPES["adjust-plan-session"],
      value: after,
    });
  });

  it("ships json/adjust-plan-session.schema.json and a snapshot of each shape", () => {
    const shipped: unknown = JSON.parse(
      readFileSync(new URL("../../../packages/schemas/shipped-json.json", import.meta.url), "utf8"),
    );
    expect(typeof shipped === "object" && shipped !== null ? Object.keys(shipped) : []).toContain(
      "adjust-plan-session.schema.json",
    );
    for (const shape of ["pre-schema", CURRENT_SHAPES["adjust-plan-session"]]) {
      const snapshot = new URL(
        `../../../packages/schemas/snapshots/adjust-plan-session/${shape}.schema.json`,
        import.meta.url,
      );
      expect(existsSync(snapshot), shape).toBe(true);
    }
  });
});

describe("publication", () => {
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
  const before = { version: 1, ...publication } as const;
  const after = { $schema: currentSchemaUrl("publication"), ...publication };

  it("reads the after example at the current shape", () => {
    expect(parsePublication(after)).toEqual({
      ok: true,
      shape: CURRENT_SHAPES.publication,
      value: after,
    });
  });

  it("reads the before example as pre-schema", () => {
    expect(parsePublication(before)).toEqual({ ok: true, shape: "pre-schema", value: before });
  });

  it("upgrades both examples to the same value, with neither $schema nor version", () => {
    expect(toLatestPublication(after)).toEqual(publication);
    expect(toLatestPublication(before)).toEqual(publication);
  });

  it("upgrades a failed publication without the keys it never had", () => {
    const failed = {
      version: 1,
      enabled: true,
      provider: "github",
      remote: "origin",
      branch: "phax/garden-sync",
      pushStatus: "failed",
      prStatus: "not_attempted",
      createdAt: "2026-12-10T10:02:11.000Z",
      failureReason: "the remote refused the push",
    } as const;
    const { version: _version, ...latest } = failed;
    expect(toLatestPublication(failed)).toStrictEqual(latest);
  });

  it("refuses a stamped document carrying version at version", () => {
    const result = parsePublication({ ...after, version: 1 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.path).toBe("version");
  });

  // Until a release renames `next`, no release has written its $schema: the
  // refusal names none. Once one has, it names that release.
  it("refuses a document without $schema outside the pre-schema shape as older than its first $schema release", () => {
    const current = CURRENT_SHAPES.publication;
    const result = parsePublication(publication);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.path).toBe("version");
    expect(result.error.message).toBe(
      preSchemaUnsupportedMessage(
        "publication record",
        "is missing",
        isRelease(current) ? current : null,
      ),
    );
  });

  it("is identified by parseDocument from its $schema as publication", () => {
    expect(parseDocument(after)).toEqual({
      ok: true,
      format: "publication",
      shape: CURRENT_SHAPES.publication,
      value: after,
    });
  });
});

describe("agent-binding", () => {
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
  const before = { version: 1, ...binding } as const;
  const after = { $schema: currentSchemaUrl("agent-binding"), ...binding };

  it("reads the after example at the current shape", () => {
    expect(parseAgentBinding(after)).toEqual({
      ok: true,
      shape: CURRENT_SHAPES["agent-binding"],
      value: after,
    });
  });

  it("reads the before example as pre-schema", () => {
    expect(parseAgentBinding(before)).toEqual({ ok: true, shape: "pre-schema", value: before });
  });

  it("upgrades both examples to the same value, with neither $schema nor version", () => {
    expect(toLatestAgentBinding(after)).toStrictEqual(binding);
    expect(toLatestAgentBinding(before)).toStrictEqual(binding);
  });

  it("refuses a stamped document carrying version at version", () => {
    const result = parseAgentBinding({ ...after, version: 1 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.path).toBe("version");
  });

  // Until a release renames `next`, no release has written its $schema: the
  // refusal names none. Once one has, it names that release.
  it("refuses a document without $schema outside the pre-schema shape as older than its first $schema release", () => {
    const current = CURRENT_SHAPES["agent-binding"];
    const result = parseAgentBinding(binding);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.path).toBe("version");
    expect(result.error.message).toBe(
      preSchemaUnsupportedMessage(
        "agent binding",
        "is missing",
        isRelease(current) ? current : null,
      ),
    );
  });

  it("is identified by parseDocument from its $schema as agent-binding", () => {
    expect(parseDocument(after)).toEqual({
      ok: true,
      format: "agent-binding",
      shape: CURRENT_SHAPES["agent-binding"],
      value: after,
    });
  });
});

describe("model-resolution", () => {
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
  // A resolution phax wrote before 0.45.0: no route, and a provider skipped for security.
  const { route: _route, ...facts } = before;
  const withoutRoute = {
    ...facts,
    skippedForSecurity: [{ provider: "codex-cli", reason: "sandbox" }],
  } as const;

  it("reads the after example at the current shape", () => {
    expect(parseModelResolution(after)).toEqual({
      ok: true,
      shape: CURRENT_SHAPES["model-resolution"],
      value: after,
    });
  });

  it("reads the before example, and one written before route, as pre-schema", () => {
    expect(parseModelResolution(before)).toEqual({ ok: true, shape: "pre-schema", value: before });
    expect(parseModelResolution(withoutRoute)).toEqual({
      ok: true,
      shape: "pre-schema",
      value: withoutRoute,
    });
  });

  it("upgrades both examples to the same value, without $schema", () => {
    expect(toLatestModelResolution(after)).toStrictEqual(before);
    expect(toLatestModelResolution(before)).toStrictEqual(before);
  });

  it("upgrades a resolution written before route with route Unknown, keeping every other fact", () => {
    expect(toLatestModelResolution(withoutRoute)).toStrictEqual({
      ...withoutRoute,
      route: UNKNOWN,
    });
  });

  it("upgrades a resolution written before 0.6.0 without its retired tier", () => {
    const read = parseModelResolution({ ...withoutRoute, normalizedTier: "frontier-high" });
    if (!read.ok) throw new Error(read.error.message);
    expect(toLatestModelResolution(read.value)).toStrictEqual({
      ...withoutRoute,
      route: UNKNOWN,
    });
  });

  it("refuses a stamped document carrying version at version", () => {
    const result = parseModelResolution({ ...after, version: 1 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.path).toBe("version");
  });

  it("refuses a document without $schema with a key phax never wrote", () => {
    const result = parseModelResolution({ ...before, note: "kept by hand" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.path).toBe("note");
  });

  it("is identified by parseDocument from its $schema as model-resolution", () => {
    expect(parseDocument(after)).toEqual({
      ok: true,
      format: "model-resolution",
      shape: CURRENT_SHAPES["model-resolution"],
      value: after,
    });
  });
});

describe("global-file-reconciliation", () => {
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
  // A reconciliation phax wrote before review corrections: no reviewCorrectedInPhases.
  const { reviewCorrectedInPhases: _corrected, ...olderEntry } = entry;
  const older = { files: [olderEntry], unplanned: [], missing: [], attentionPoints: [olderEntry] };

  it("reads the after example at the current shape", () => {
    expect(parseGlobalFileReconciliation(after)).toEqual({
      ok: true,
      shape: CURRENT_SHAPES["global-file-reconciliation"],
      value: after,
    });
  });

  it("reads the before example, and one written before review corrections, as pre-schema", () => {
    expect(parseGlobalFileReconciliation(before)).toEqual({
      ok: true,
      shape: "pre-schema",
      value: before,
    });
    expect(parseGlobalFileReconciliation(older)).toEqual({
      ok: true,
      shape: "pre-schema",
      value: older,
    });
  });

  it("upgrades both examples to the same value, without $schema", () => {
    expect(toLatestGlobalFileReconciliation(after)).toStrictEqual(before);
    expect(toLatestGlobalFileReconciliation(before)).toStrictEqual(before);
  });

  it("upgrades an entry written before review corrections with reviewCorrectedInPhases [], as phax reads it", () => {
    expect(toLatestGlobalFileReconciliation(older)).toStrictEqual({
      files: [entry],
      unplanned: [],
      missing: [],
      attentionPoints: [entry],
    });
  });

  it("refuses a stamped document carrying version at version", () => {
    const result = parseGlobalFileReconciliation({ ...after, version: 1 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.path).toBe("version");
  });

  it("reads a document without $schema with a key phax never wrote, as phax read it", () => {
    expect(parseGlobalFileReconciliation({ ...before, note: "kept by hand" })).toEqual({
      ok: true,
      shape: "pre-schema",
      value: before,
    });
  });

  it("is identified by parseDocument from its $schema as global-file-reconciliation", () => {
    expect(parseDocument(after)).toEqual({
      ok: true,
      format: "global-file-reconciliation",
      shape: CURRENT_SHAPES["global-file-reconciliation"],
      value: after,
    });
  });
});

describe("config-snapshot", () => {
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
  const before = { version: 1, ...snapshot } as const;
  const after = { $schema: currentSchemaUrl("config-snapshot"), ...snapshot };

  it("reads the after example at the current shape", () => {
    expect(parseConfigSnapshot(after)).toEqual({
      ok: true,
      shape: CURRENT_SHAPES["config-snapshot"],
      value: after,
    });
  });

  it("reads the before example as pre-schema", () => {
    expect(parseConfigSnapshot(before)).toEqual({ ok: true, shape: "pre-schema", value: before });
  });

  it("upgrades both examples to the same value, with neither $schema nor version, the layers as read", () => {
    expect(toLatestConfigSnapshot(after)).toEqual(snapshot);
    expect(toLatestConfigSnapshot(before)).toEqual(snapshot);
  });

  it('reads a project layer key no phax.json defines, and refuses reloads[0].changed "yes" at reloads.0.changed', () => {
    const layered = {
      ...after,
      layers: { ...after.layers, project: { ...after.layers.project, gardenBeds: { north: 4 } } },
      reloads: [{ at: "2026-12-10T10:00:00.000Z", changed: true }],
    };
    expect(parseConfigSnapshot(layered)).toEqual({
      ok: true,
      shape: CURRENT_SHAPES["config-snapshot"],
      value: layered,
    });
    const result = parseConfigSnapshot({
      ...layered,
      reloads: [{ at: "2026-12-10T10:00:00.000Z", changed: "yes" }],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.path).toBe("reloads.0.changed");
  });

  it("refuses a stamped document carrying version at version", () => {
    const result = parseConfigSnapshot({ ...after, version: 1 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.path).toBe("version");
  });

  // Until a release renames `next`, no release has written its $schema: the
  // refusal names none. Once one has, it names that release.
  it("refuses a document without $schema outside the pre-schema shape as older than its first $schema release", () => {
    const current = CURRENT_SHAPES["config-snapshot"];
    const result = parseConfigSnapshot(snapshot);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.path).toBe("version");
    expect(result.error.message).toBe(
      preSchemaUnsupportedMessage(
        "config snapshot",
        "is missing",
        isRelease(current) ? current : null,
      ),
    );
  });

  it("is identified by parseDocument from its $schema as config-snapshot", () => {
    expect(parseDocument(after)).toEqual({
      ok: true,
      format: "config-snapshot",
      shape: CURRENT_SHAPES["config-snapshot"],
      value: after,
    });
  });
});

describe("security-posture", () => {
  // The facts of the spec's §6 before and after examples.
  const command = {
    command: "pnpm test",
    source: "gate",
    explicit: true,
    requiredByPlan: false,
    enforcement: "exact",
    degraded: false,
  } as const;
  const base = {
    mode: "secure",
    provider: "claude-code",
    sandboxEnabled: true,
    filesystem: { allowRead: ["/work/garden"], allowWrite: ["/work/garden"] },
    network: { profile: "provider-only" },
    mcp: { mode: "disabled", allow: [] },
    downgraded: false,
    marks: [],
    agentCommands: [command],
    skillEditGrants: [],
  } as const;
  const posture = {
    ...base,
    protectedPaths: { globs: [{ glob: "phax.json", origin: "config" }], enforcement: "enforced" },
    providerSkippedForSecurity: [],
    stop: null,
  } as const;
  const after = { $schema: currentSchemaUrl("security-posture"), ...posture };
  const closedStop = {
    cause: "declared",
    personWork: "outside-phax-enforcement",
    turns: [
      { turn: "turn-01", kind: "first-turn", narrowing: "read-only-tools", agentCommands: [] },
    ],
  } as const;
  const skipped = [{ provider: "codex-cli", reason: "codex-cli has no sandbox here" }] as const;

  // A file of each version, as that version wrote it.
  const v1 = { version: 1, ...base, providerSkippedForSecurity: skipped } as const;
  const v2 = {
    version: 2,
    ...base,
    providerSkippedForSecurity: skipped,
    stop: closedStop,
  } as const;
  const v3 = {
    version: 3,
    ...base,
    protectedPaths: { globs: ["phax.json", ".github/workflows/**"], enforcement: "partial" },
    providerSkippedForSecurity: skipped,
    stop: closedStop,
  } as const;
  const v4 = { version: 4, ...posture, stop: closedStop } as const;
  const v5 = {
    version: 5,
    ...posture,
    marks: ["mcp-narrowed"],
    agentCommands: [{ ...command, source: "handoff" }],
  } as const;
  const v3Globs = [
    { glob: "phax.json", origin: UNKNOWN },
    { glob: ".github/workflows/**", origin: UNKNOWN },
  ];

  it("reads a security.json stamped at the current stamp as the current shape", () => {
    expect(parseSecurityPosture(after)).toEqual({
      ok: true,
      shape: CURRENT_SHAPES["security-posture"],
      value: after,
    });
  });

  it("reads a version 3 file without $schema as pre-schema, and its upgrade gives each protected glob an Unknown origin", () => {
    const parsed = parseSecurityPosture(v3);
    expect(parsed).toEqual({ ok: true, shape: "pre-schema", value: v3 });
    if (!parsed.ok) return;
    expect(toLatestSecurityPosture(parsed.value).protectedPaths).toEqual({
      globs: v3Globs,
      enforcement: "partial",
    });
  });

  it("upgrades the after example and the spec's version 5 before example to the same value", () => {
    expect(toLatestSecurityPosture(after)).toEqual(posture);
    const before = parseSecurityPosture({ version: 5, ...posture });
    expect(before).toMatchObject({ ok: true, shape: "pre-schema" });
    if (before.ok) expect(toLatestSecurityPosture(before.value)).toEqual(posture);
  });

  // Each version's upgrade: Unknown exactly where the version recorded nothing,
  // and every recorded fact kept.
  it.each([
    {
      version: 1,
      file: v1,
      latest: {
        ...base,
        protectedPaths: UNKNOWN,
        providerSkippedForSecurity: skipped,
        stop: UNKNOWN,
      },
    },
    {
      version: 2,
      file: v2,
      latest: {
        ...base,
        protectedPaths: UNKNOWN,
        providerSkippedForSecurity: skipped,
        stop: closedStop,
      },
    },
    {
      version: 3,
      file: v3,
      latest: {
        ...base,
        protectedPaths: { globs: v3Globs, enforcement: "partial" },
        providerSkippedForSecurity: skipped,
        stop: closedStop,
      },
    },
    { version: 4, file: v4, latest: { ...posture, stop: closedStop } },
    {
      version: 5,
      file: v5,
      latest: {
        ...posture,
        marks: ["mcp-narrowed"],
        agentCommands: [{ ...command, source: "handoff" }],
      },
    },
  ])(
    "upgrades version $version with Unknown only for the facts it did not record",
    ({ file, latest }) => {
      const parsed = parseSecurityPosture(file);
      expect(parsed).toMatchObject({ ok: true, shape: "pre-schema" });
      if (parsed.ok) expect(toLatestSecurityPosture(parsed.value)).toEqual(latest);
    },
  );

  it("upgrades a version 1 file written before 0.16.0 with skillEditGrants Unknown, and keeps its orient command", () => {
    const { skillEditGrants: _grants, ...early } = v1;
    const orient = { ...command, command: "phax orient pull", source: "orient" } as const;
    const parsed = parseSecurityPosture({ ...early, agentCommands: [orient] });
    expect(parsed).toMatchObject({ ok: true, shape: "pre-schema" });
    if (!parsed.ok) return;
    expect(toLatestSecurityPosture(parsed.value)).toMatchObject({
      agentCommands: [orient],
      skillEditGrants: UNKNOWN,
      protectedPaths: UNKNOWN,
      stop: UNKNOWN,
    });
  });

  it("refuses a glob origin unrecorded in the current shape, at its path", () => {
    const result = parseSecurityPosture({
      ...after,
      protectedPaths: {
        globs: [{ glob: "phax.json", origin: "unrecorded" }],
        enforcement: "enforced",
      },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.path).toBe("protectedPaths.globs.0.origin");
  });

  it("refuses a stamped document carrying version at version", () => {
    const result = parseSecurityPosture({ ...after, version: 5 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.path).toBe("version");
  });

  // Until a release renames `next`, no release has written its $schema: the
  // refusal names none. Once one has, it names that release.
  it("refuses a document without $schema outside the pre-schema shape as older than its first $schema release", () => {
    const current = CURRENT_SHAPES["security-posture"];
    const result = parseSecurityPosture(posture);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.path).toBe("version");
    expect(result.error.message).toBe(
      preSchemaUnsupportedMessage(
        "security posture",
        "is missing",
        isRelease(current) ? current : null,
      ),
    );
  });
});

// The seven run files of spec stamped-run-files, together.
const RUN_FILE_FORMATS = [
  "security-posture",
  "config-snapshot",
  "publication",
  "code-review-session",
  "agent-binding",
  "global-file-reconciliation",
  "model-resolution",
] as const;

describe("the seven run-file formats", () => {
  it.each(RUN_FILE_FORMATS)(
    "parseDocument identifies a stamped %s document as its format",
    (id) => {
      const document = validDocuments[id];
      expect(parseDocument(document)).toEqual({
        ok: true,
        format: id,
        shape: CURRENT_SHAPES[id],
        value: document,
      });
    },
  );

  it("the package ships json/<id>.schema.json for each of the seven", () => {
    const shipped: unknown = JSON.parse(
      readFileSync(new URL("../../../packages/schemas/shipped-json.json", import.meta.url), "utf8"),
    );
    const files =
      typeof shipped === "object" && shipped !== null
        ? Object.keys(shipped).map((name) => `json/${name}`)
        : [];
    expect(files).toEqual(
      expect.arrayContaining(RUN_FILE_FORMATS.map((id) => `json/${id}.schema.json`)),
    );
  });
});
