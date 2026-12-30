import { describe, expect, it, vi, beforeEach } from "vitest";
import { Effect, Result } from "effect";
import type { OutputPort } from "../../../src/ports/output.js";
import { phaxCall } from "../../helpers/runnerCall.js";
import type { RunReviewInfo } from "../../../src/domain/runReviewInfo.js";
import {
  DEFAULT_MODEL_ROUTING,
  DEFAULT_PROVIDER_CONFIG,
} from "../../../src/domain/routing/defaults.js";
import type { BranchName } from "../../../src/domain/branded.js";
import type { ResolvedConfig } from "../../../src/schemas/phaxConfig.js";

const FAKE_SHORT_NAME = "my-run";
const QUALIFIED_NAME = "louloupapers.article-series-taxonomy";

vi.mock("../../../src/app/loadConfig.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/app/loadConfig.js")>()),
  loadConfig: vi.fn(),
}));

vi.mock("../../../src/app/resolveRunRef.js", () => ({
  resolveRunRef: vi.fn(),
}));

vi.mock("../../../src/app/reviewCompliance.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/app/reviewCompliance.js")>()),
  reviewCompliance: vi.fn(),
  reviewComplianceAndRecord: vi.fn(),
}));

function noEntry(review: Record<string, unknown>) {
  return Effect.succeed({
    review,
    record: { kind: "no-entry" },
    push: { kind: "no-record" },
  } as never);
}

const GENERATED = {
  kind: "generated",
  review: { verdict: "conformant", perPhase: [] },
  mdArtifactPath: "/run/compliance-review.md",
  jsonArtifactPath: "/run/compliance-review.json",
};

vi.mock("../../../src/app/loadRouting.js", () => ({
  loadModelRouting: vi.fn(),
  loadProviderConfig: vi.fn(),
}));

vi.mock("../../../src/app/projectContext.js", () => ({
  effectiveStateRoot: vi.fn().mockReturnValue("/fake-state"),
}));

vi.mock("../../../src/domain/routing/resolve.js", () => ({
  resolveModel: vi
    .fn()
    .mockReturnValue({ kind: "resolved", provider: "claude", model: "claude-sonnet-4-6" }),
}));

/** Collects what `phax review-compliance` wrote: stdout as `lines`, stderr as `errors`. */
function makeOutput() {
  const lines: string[] = [];
  const errors: string[] = [];
  const out = {
    log: (m: string) => lines.push(m),
    warn: (m: string) => errors.push(m),
    error: (m: string) => errors.push(m),
  };
  return { out, lines, errors };
}

/** `phax review-compliance <name>` through the real program; its two streams are copied to `out`. */
async function runReviewCompliance(
  shortName: string,
  _opts: Record<string, never>,
  out: Pick<OutputPort, "log" | "error">,
): Promise<number> {
  const result = await phaxCall(["review-compliance", shortName]);
  for (const line of result.outLines) out.log(line);
  for (const line of result.errLines) out.error(line);
  return result.code;
}

function makeConfig(enabled: boolean): ResolvedConfig {
  return {
    raw: {} as ResolvedConfig["raw"],
    namespace: "louloupapers",
    stateRoot: "/fake-state",
    repoRoot: "/fake-repo",
    maxFixAttempts: 3,
    extractPlanModel: "claude-haiku-4-5-20251001",
    extractPlanEffort: "low",
    fileReconciliationMode: "report_only",
    security: {
      profile: "secure",
      filesystem: { allowRead: [], allowWrite: [] },
      network: { profile: "provider-only" },
      mcp: { mode: "disabled", allow: [] },
      agentCommands: [],
    },
    publish: {
      auto: false,
      remote: "origin",
      provider: "github",
      pushBranch: true,
      createPullRequest: true,
    },
    complianceReview: { enabled, model: "claude-sonnet-4-6", effort: "medium" },
    codeReview: { enabled: false, model: "claude-opus-5-5", effort: "high" },
    authoring: {
      spec: { model: "claude-opus-5-5", effort: "high" },
      plan: { model: "claude-opus-5-5", effort: "high" },
    },
    records: {
      enabled: false,
      transcript: false,
      destination: { kind: "in-repo" },
      autoPush: false,
    },
  };
}

function makeInfo(shortName = FAKE_SHORT_NAME): RunReviewInfo {
  return {
    namespace: "louloupapers",
    shortName,
    runId: "run-999",
    runState: "review_open",
    branch: `feature/${shortName}`,
    runTitle: "My Run",
    finalPhaseBranch: `feature/${shortName}--phase-01` as BranchName,
    stateRoot: "/fake-state",
    runPath: `/fake-state/runs/${shortName}`,
    finalPhaseId: "phase-01",
    finalPhaseTitle: "Phase One",
    worktreePath: "/wt",
    claudeSessionId: undefined,
    gateProfileId: "full",
    phaseStatuses: [],
    planPhases: [],
    updatedAt: "2026-06-12T00:00:00Z",
    stoppedReason: undefined,
    lastError: undefined,
  };
}

/** The run reference resolves to `info`, a run of this project. */
async function resolvesTo(info: RunReviewInfo): Promise<void> {
  const { resolveRunRef } = vi.mocked(await import("../../../src/app/resolveRunRef.js"));
  resolveRunRef.mockReturnValue(
    Result.succeed({
      namespace: info.namespace,
      shortName: info.shortName,
      info,
      crossProject: false,
    }),
  );
}

describe("runReviewCompliance", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 1 when compliance review is not enabled", async () => {
    const { loadConfig } = vi.mocked(await import("../../../src/app/loadConfig.js"));
    loadConfig.mockReturnValue(Result.succeed(makeConfig(false)));
    await resolvesTo(makeInfo());
    const { reviewComplianceAndRecord } = vi.mocked(
      await import("../../../src/app/reviewCompliance.js"),
    );

    const { out, errors } = makeOutput();
    const code = await runReviewCompliance(FAKE_SHORT_NAME, {}, out);
    expect(code).toBe(1);
    expect(errors.join("")).toContain("`review.compliance` is not enabled");
    expect(reviewComplianceAndRecord).not.toHaveBeenCalled();
  });

  it("runs the review the run's finish turned on over a project that has it off", async () => {
    const { loadConfig } = vi.mocked(await import("../../../src/app/loadConfig.js"));
    loadConfig.mockReturnValue(Result.succeed(makeConfig(false)));
    await resolvesTo({
      ...makeInfo(),
      finish: {
        id: "reviewed",
        complianceReview: { value: true, source: "finish" },
        codeReview: { value: false, source: "project" },
        publish: { value: "none", source: "project" },
        leftOut: [],
      },
    });
    const { reviewComplianceAndRecord } = vi.mocked(
      await import("../../../src/app/reviewCompliance.js"),
    );
    reviewComplianceAndRecord.mockReturnValue(noEntry(GENERATED));
    const { loadModelRouting, loadProviderConfig } = vi.mocked(
      await import("../../../src/app/loadRouting.js"),
    );
    loadModelRouting.mockReturnValue(Effect.succeed(DEFAULT_MODEL_ROUTING));
    loadProviderConfig.mockReturnValue(Effect.succeed(DEFAULT_PROVIDER_CONFIG));

    const { out, errors } = makeOutput();
    const code = await runReviewCompliance(FAKE_SHORT_NAME, {}, out);
    expect(code, errors.join("\n")).toBe(0);
    expect(reviewComplianceAndRecord.mock.calls[0]?.[1]).toMatchObject({ enabled: true });
  });

  it("regression: accepts qualified namespace.shortName without Invalid short name error", async () => {
    const { loadConfig } = vi.mocked(await import("../../../src/app/loadConfig.js"));
    loadConfig.mockReturnValue(Result.succeed(makeConfig(true)));

    const { resolveRunRef } = vi.mocked(await import("../../../src/app/resolveRunRef.js"));
    resolveRunRef.mockReturnValue(
      Result.succeed({
        namespace: "louloupapers",
        shortName: "article-series-taxonomy",
        info: makeInfo("article-series-taxonomy"),
        crossProject: false,
      }),
    );

    const { reviewComplianceAndRecord } = vi.mocked(
      await import("../../../src/app/reviewCompliance.js"),
    );
    reviewComplianceAndRecord.mockReturnValue(noEntry(GENERATED));

    const { loadModelRouting, loadProviderConfig } = vi.mocked(
      await import("../../../src/app/loadRouting.js"),
    );
    loadModelRouting.mockReturnValue(Effect.succeed(DEFAULT_MODEL_ROUTING));
    loadProviderConfig.mockReturnValue(Effect.succeed(DEFAULT_PROVIDER_CONFIG));

    const { out, errors } = makeOutput();
    const code = await runReviewCompliance(QUALIFIED_NAME, {}, out);

    expect(resolveRunRef).toHaveBeenCalledWith(
      QUALIFIED_NAME,
      expect.anything(),
      expect.anything(),
    );
    expect(errors.join("")).not.toContain("Invalid short name");
    expect(code).toBe(0);
  });

  it("returns 1 and renders refusal message when resolveRunRef fails", async () => {
    const { loadConfig } = vi.mocked(await import("../../../src/app/loadConfig.js"));
    loadConfig.mockReturnValue(Result.succeed(makeConfig(true)));

    const { resolveRunRef } = vi.mocked(await import("../../../src/app/resolveRunRef.js"));
    resolveRunRef.mockReturnValue(
      Result.fail({ variant: "not-found" as const, message: "Run not found in registry." }),
    );

    const { out, errors } = makeOutput();
    const code = await runReviewCompliance(FAKE_SHORT_NAME, {}, out);
    expect(code).toBe(1);
    expect(errors).toContain("Run not found in registry.");
  });

  it("logs Target: when crossProject is true", async () => {
    const { loadConfig } = vi.mocked(await import("../../../src/app/loadConfig.js"));
    loadConfig.mockReturnValue(Result.succeed(makeConfig(true)));

    const { resolveRunRef } = vi.mocked(await import("../../../src/app/resolveRunRef.js"));
    resolveRunRef.mockReturnValue(
      Result.succeed({
        namespace: "other-ns",
        shortName: FAKE_SHORT_NAME,
        info: { ...makeInfo(), namespace: "other-ns" },
        crossProject: true,
      }),
    );

    const { reviewComplianceAndRecord } = vi.mocked(
      await import("../../../src/app/reviewCompliance.js"),
    );
    reviewComplianceAndRecord.mockReturnValue(noEntry(GENERATED));

    const { loadModelRouting, loadProviderConfig } = vi.mocked(
      await import("../../../src/app/loadRouting.js"),
    );
    loadModelRouting.mockReturnValue(Effect.succeed(DEFAULT_MODEL_ROUTING));
    loadProviderConfig.mockReturnValue(Effect.succeed(DEFAULT_PROVIDER_CONFIG));

    const { out, lines } = makeOutput();
    await runReviewCompliance(FAKE_SHORT_NAME, {}, out);
    expect(lines.join("")).toContain(`Target: other-ns.${FAKE_SHORT_NAME}`);
  });

  it("exits 0 and prints the warning when the review was generated but its entry was not committed", async () => {
    const { loadConfig } = vi.mocked(await import("../../../src/app/loadConfig.js"));
    loadConfig.mockReturnValue(Result.succeed(makeConfig(true)));

    const { resolveRunRef } = vi.mocked(await import("../../../src/app/resolveRunRef.js"));
    resolveRunRef.mockReturnValue(
      Result.succeed({
        namespace: "louloupapers",
        shortName: FAKE_SHORT_NAME,
        info: makeInfo(),
        crossProject: false,
      }),
    );

    const { reviewComplianceAndRecord } = vi.mocked(
      await import("../../../src/app/reviewCompliance.js"),
    );
    reviewComplianceAndRecord.mockReturnValue(
      Effect.succeed({
        review: GENERATED,
        record: { kind: "write-failed", message: "disk full" },
        push: { kind: "no-record" },
      } as never),
    );

    const { loadModelRouting, loadProviderConfig } = vi.mocked(
      await import("../../../src/app/loadRouting.js"),
    );
    loadModelRouting.mockReturnValue(Effect.succeed(DEFAULT_MODEL_ROUTING));
    loadProviderConfig.mockReturnValue(Effect.succeed(DEFAULT_PROVIDER_CONFIG));

    const { out, errors } = makeOutput();
    const code = await runReviewCompliance(FAKE_SHORT_NAME, {}, out);
    expect(code).toBe(0);
    // The warning is on stderr, the only line there.
    expect(errors).toHaveLength(1);
    expect(errors.some((l) => l.includes("disk full"))).toBe(true);
    expect(
      errors.some((l) => l.includes(`rerun \`phax review-compliance ${FAKE_SHORT_NAME}\``)),
    ).toBe(true);
  });

  it("prints one line naming the entry when it was committed and pushed", async () => {
    const { loadConfig } = vi.mocked(await import("../../../src/app/loadConfig.js"));
    loadConfig.mockReturnValue(Result.succeed(makeConfig(true)));

    const { resolveRunRef } = vi.mocked(await import("../../../src/app/resolveRunRef.js"));
    resolveRunRef.mockReturnValue(
      Result.succeed({
        namespace: "louloupapers",
        shortName: FAKE_SHORT_NAME,
        info: makeInfo(),
        crossProject: false,
      }),
    );

    const { reviewComplianceAndRecord } = vi.mocked(
      await import("../../../src/app/reviewCompliance.js"),
    );
    reviewComplianceAndRecord.mockReturnValue(
      Effect.succeed({
        review: GENERATED,
        record: {
          kind: "written",
          commitSha: "0123456789abcdef",
          branch: "phax/records/v1",
          key: "2610270900-my-run/compliance-review",
          fileCount: 2,
        },
        push: { kind: "pushed", remote: "origin", path: "/repo" },
      } as never),
    );

    const { loadModelRouting, loadProviderConfig } = vi.mocked(
      await import("../../../src/app/loadRouting.js"),
    );
    loadModelRouting.mockReturnValue(Effect.succeed(DEFAULT_MODEL_ROUTING));
    loadProviderConfig.mockReturnValue(Effect.succeed(DEFAULT_PROVIDER_CONFIG));

    const { out, lines } = makeOutput();
    expect(await runReviewCompliance(FAKE_SHORT_NAME, {}, out)).toBe(0);
    expect(lines).toContain(
      "Recorded: 2610270900-my-run/compliance-review (01234567), pushed to origin",
    );
    expect(lines.some((l) => l.startsWith("WARN:"))).toBe(false);
  });

  async function runWith(
    outcome: unknown,
    options: {
      readonly crossProject?: boolean;
      readonly argument?: string;
      /** Lines the use case writes through the port it is handed, while it runs. */
      readonly throughPort?: (output: OutputPort) => void;
    } = {},
  ) {
    const { loadConfig } = vi.mocked(await import("../../../src/app/loadConfig.js"));
    loadConfig.mockReturnValue(Result.succeed(makeConfig(true)));
    const { resolveRunRef } = vi.mocked(await import("../../../src/app/resolveRunRef.js"));
    const crossProject = options.crossProject ?? false;
    resolveRunRef.mockReturnValue(
      Result.succeed({
        namespace: crossProject ? "other-ns" : "louloupapers",
        shortName: FAKE_SHORT_NAME,
        info: makeInfo(),
        crossProject,
      }),
    );
    const { reviewComplianceAndRecord } = vi.mocked(
      await import("../../../src/app/reviewCompliance.js"),
    );
    reviewComplianceAndRecord.mockImplementation(((...args: unknown[]) => {
      const output = (args[5] as { output?: OutputPort } | undefined)?.output;
      if (output !== undefined) options.throughPort?.(output);
      return outcome;
    }) as never);
    const { loadModelRouting, loadProviderConfig } = vi.mocked(
      await import("../../../src/app/loadRouting.js"),
    );
    loadModelRouting.mockReturnValue(Effect.succeed(DEFAULT_MODEL_ROUTING));
    loadProviderConfig.mockReturnValue(Effect.succeed(DEFAULT_PROVIDER_CONFIG));
    const printed = makeOutput();
    const code = await runReviewCompliance(options.argument ?? FAKE_SHORT_NAME, {}, printed.out);
    return { code, reviewComplianceAndRecord, ...printed };
  }

  const refusedTwice = Effect.succeed({
    review: {
      kind: "failed",
      failureReason: "compliance-review answer rejected twice — first answer: a; retry: b",
      earlierReviewKept: false,
    },
    record: { kind: "no-entry" },
    push: { kind: "no-record" },
  });

  it("says the earlier review is kept when one is in place", async () => {
    const { code, errors } = await runWith(
      Effect.succeed({
        review: {
          kind: "failed",
          failureReason: "the review could not be kept: disk full",
          earlierReviewKept: true,
        },
        record: { kind: "no-entry" },
        push: { kind: "no-record" },
      }),
    );

    expect(code).toBe(1);
    expect(errors).toEqual([
      "the compliance review failed: the review could not be kept: disk full; " +
        "the earlier review is kept (the run folder and the PR body still show it)",
      `help: phax review-compliance ${FAKE_SHORT_NAME}`,
      "      Run the review again, once the cause is fixed.",
    ]);
  });

  it("prints the failure and its retry command, exits 1 and never prints Verdict: unknown", async () => {
    const { code, lines, errors } = await runWith(refusedTwice);

    expect(code).toBe(1);
    expect(errors).toEqual([
      "the compliance review failed: compliance-review answer rejected twice — first answer: a; retry: b",
      `help: phax review-compliance ${FAKE_SHORT_NAME}`,
      "      Run the review again, once the cause is fixed.",
    ]);
    expect(lines.join("\n")).not.toContain("Verdict");
    expect(errors.join("\n")).not.toContain("unknown");
    expect(errors.join("\n")).not.toContain("earlier review");
  });

  it("names the run key in the retry command of a run of another project", async () => {
    const { errors } = await runWith(refusedTwice, { crossProject: true });

    expect(errors[1]).toBe(`help: phax review-compliance other-ns.${FAKE_SHORT_NAME}`);
  });

  it("names the same run key in the records warnings of a run of another project", async () => {
    const { errors } = await runWith(
      Effect.succeed({
        review: GENERATED,
        record: { kind: "write-failed", message: "disk full" },
        push: { kind: "no-record" },
      }),
      { crossProject: true },
    );

    expect(
      errors.some((l) =>
        l.includes(`rerun \`phax review-compliance other-ns.${FAKE_SHORT_NAME}\``),
      ),
    ).toBe(true);
  });

  it("says the earlier review is kept after a failed session's lines", async () => {
    const { code, errors } = await runWith(
      Effect.succeed({
        review: {
          kind: "failed",
          failureReason: "Agent invocation failed: crashed",
          earlierReviewKept: true,
          sessionFailure: {
            provider: "claude-code",
            kind: "provider-error",
            message: "crashed",
            sessionId: null,
            resetAt: null,
          },
          sessionFailureFiles: { agentErrorLog: null, transcript: null },
        },
        record: { kind: "no-entry" },
        push: { kind: "no-record" },
      }),
    );

    expect(code).toBe(1);
    expect(errors.at(-1)).toBe(
      "  the earlier review is kept (the run folder and the PR body still show it)",
    );
  });

  it("prints the verdict and the Markdown path of a generated review", async () => {
    const { code, lines } = await runWith(noEntry(GENERATED));

    expect(code).toBe(0);
    expect(lines).toContain("Verdict: conformant");
    expect(lines).toContain("Compliance review: /run/compliance-review.md");
  });

  it("hands the command's output port to the use case, for the refusal warning", async () => {
    // The runner builds the port from the call: its lines reach the command's output as they go.
    const { lines, errors } = await runWith(noEntry(GENERATED), {
      throughPort: (given) => {
        given.warn("the refusal warning");
        given.log("a said line");
      },
    });
    expect(errors).toContain("the refusal warning");
    expect(lines).toContain("a said line");
  });
});
