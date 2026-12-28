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

const SHORT_NAME = "my-run";

vi.mock("../../../src/app/loadConfig.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/app/loadConfig.js")>()),
  loadConfig: vi.fn(),
}));

vi.mock("../../../src/app/resolveRunRef.js", () => ({
  resolveRunRef: vi.fn(),
}));

vi.mock("../../../src/app/reviewCode.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../src/app/reviewCode.js")>()),
  reviewCodeAndRecord: vi.fn(),
  prepareCodeReviewSession: vi.fn(),
}));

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
    .mockReturnValue({ kind: "resolved", provider: "claude", model: "claude-opus-5-5" }),
}));

/** Collects what `phax review-code` wrote: stdout as `lines`, stderr as `errors`. */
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

/** `phax review-code <name> --headless` through the real program; its two streams are copied
 *  to `out`. */
async function runReviewCode(
  shortName: string,
  _opts: { readonly headless: true },
  out: Pick<OutputPort, "log" | "error">,
): Promise<number> {
  const result = await phaxCall(["review-code", shortName, "--headless"]);
  for (const line of result.outLines) out.log(line);
  for (const line of result.errLines) out.error(line);
  return result.code;
}

function makeConfig(): ResolvedConfig {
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
    complianceReview: { enabled: false, model: "claude-sonnet-4-6", effort: "medium" },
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

function makeInfo(runState: RunReviewInfo["runState"] = "review_open"): RunReviewInfo {
  return {
    namespace: "louloupapers",
    shortName: SHORT_NAME,
    runId: "run-999",
    runState,
    branch: `feature/${SHORT_NAME}`,
    runTitle: "My Run",
    finalPhaseBranch: `feature/${SHORT_NAME}--phase-01` as BranchName,
    stateRoot: "/fake-state",
    runPath: `/fake-state/runs/${SHORT_NAME}`,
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

const finding = (severity: "bug" | "concern", id = "F1") => ({
  id,
  severity,
  file: "src/a.ts",
  line: 3,
  message: "m",
  lens: "caller",
  escape: "tests-never-ran-it",
  criterion: null,
  suggestion: "s",
});

const accepted = (
  findings: readonly unknown[],
  extra: Record<string, unknown> = {},
  provider = "claude-code",
) =>
  Effect.succeed({
    review: {
      kind: "accepted",
      review: { $schema: "x", findings },
      reviewPath: "/run/code-review.json",
      sessionPath: "/run/code-review-session.json",
      session: { provider, sessionId: "session-cr", worktreePath: "/wt/phase-02" },
      doctrineFact: {
        source: "default",
        baseShort: "a1b2c3d",
        changedByRun: false,
        baseReadable: true,
      },
    },
    record: { kind: "no-entry" },
    push: { kind: "no-record" },
    ...extra,
  } as never);

async function setup(info: RunReviewInfo, crossProject = false, namespace = "louloupapers") {
  const { loadConfig } = vi.mocked(await import("../../../src/app/loadConfig.js"));
  loadConfig.mockReturnValue(Result.succeed(makeConfig()));
  const { resolveRunRef } = vi.mocked(await import("../../../src/app/resolveRunRef.js"));
  resolveRunRef.mockReturnValue(
    Result.succeed({ namespace, shortName: SHORT_NAME, info, crossProject }),
  );
  const { loadModelRouting, loadProviderConfig } = vi.mocked(
    await import("../../../src/app/loadRouting.js"),
  );
  loadModelRouting.mockReturnValue(Effect.succeed(DEFAULT_MODEL_ROUTING));
  loadProviderConfig.mockReturnValue(Effect.succeed(DEFAULT_PROVIDER_CONFIG));
  return vi.mocked(await import("../../../src/app/reviewCode.js"));
}

describe("runReviewCode --headless", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("prints the count line, a step per finding and the session's, and exits 0, with review.code.enabled absent", async () => {
    const mocks = await setup(makeInfo());
    mocks.reviewCodeAndRecord.mockReturnValue(accepted([finding("bug"), finding("concern", "F2")]));

    const { out, lines, errors } = makeOutput();
    const code = await runReviewCode(SHORT_NAME, { headless: true }, out);

    expect(code).toBe(0);
    expect(errors).toEqual([]);
    expect(lines).toEqual([
      "review doctrine: default",
      "Code review: 2 findings (1 bug, 1 concern)",
      "Findings: /run/code-review.json",
      ...["F1", "F2"].map(
        (id) =>
          `help: Fix ${id}, then commit and record it with \`phax finding fix ${SHORT_NAME} ${id} --by <who> -- <paths>\`: who fixes it and the paths.`,
      ),
      `help: phax review-code ${SHORT_NAME}`,
      "      Or fix the findings in the review session.",
    ]);
  });

  it("names the provider's own resume, with the session, when phax cannot resume it", async () => {
    const mocks = await setup(makeInfo());
    mocks.reviewCodeAndRecord.mockReturnValue(accepted([finding("bug")], {}, "codex-cli"));

    const { out, lines } = makeOutput();
    await runReviewCode(SHORT_NAME, { headless: true }, out);

    expect(lines.at(-1)).toBe(
      "help: Or fix the findings in the review session. codex-cli does not support interactive resume via phax. To resume manually, run: codex exec resume session-cr from /wt/phase-02.",
    );
  });

  it("prints no fix line when the review found nothing", async () => {
    const mocks = await setup(makeInfo());
    mocks.reviewCodeAndRecord.mockReturnValue(accepted([]));

    const { out, lines } = makeOutput();
    await runReviewCode(SHORT_NAME, { headless: true }, out);

    expect(lines).toEqual([
      "review doctrine: default",
      "Code review: 0 findings",
      "Findings: /run/code-review.json",
    ]);
  });

  it("exits 1 naming the state and starts no session when the run is not review_open", async () => {
    const mocks = await setup(makeInfo("running"));

    const { out, errors } = makeOutput();
    const code = await runReviewCode(SHORT_NAME, { headless: true }, out);

    expect(code).toBe(1);
    expect(errors.join("")).toContain("running");
    expect(mocks.reviewCodeAndRecord).not.toHaveBeenCalled();
  });

  it("exits 1 naming the refusal and the retry command when the review fails", async () => {
    const mocks = await setup(makeInfo());
    // The command hands a port of its own output to the use case, for the retry warning.
    mocks.reviewCodeAndRecord.mockImplementation(((...args: unknown[]) => {
      (args[5] as { output?: OutputPort } | undefined)?.output?.warn("the retry warning");
      return Effect.succeed({
        review: {
          kind: "failed",
          reason:
            "code-review answer rejected twice — first answer: findings[0].lens: not a lens; retry: the session's final message is not JSON",
        },
        record: { kind: "no-entry" },
        push: { kind: "no-record" },
      });
    }) as never);

    const { out, errors } = makeOutput();
    const code = await runReviewCode(SHORT_NAME, { headless: true }, out);

    expect(code).toBe(1);
    expect(errors).toEqual([
      "the retry warning",
      "the code review failed: code-review answer rejected twice — first answer: findings[0].lens: not a lens; retry: the session's final message is not JSON",
      `help: phax review-code ${SHORT_NAME} --headless`,
      "      Run the review again, once the cause is fixed.",
    ]);
  });

  it("names the qualified run in the retry command for a run of another project", async () => {
    const mocks = await setup({ ...makeInfo(), namespace: "other-ns" }, true, "other-ns");
    mocks.reviewCodeAndRecord.mockReturnValue(
      Effect.succeed({
        review: { kind: "failed", reason: "no answer" },
        record: { kind: "no-entry" },
        push: { kind: "no-record" },
      } as never),
    );

    const { out, errors } = makeOutput();
    await runReviewCode(SHORT_NAME, { headless: true }, out);

    expect(errors).toEqual([
      "the code review failed: no answer",
      `help: phax review-code other-ns.${SHORT_NAME} --headless`,
      "      Run the review again, once the cause is fixed.",
    ]);
  });

  it("exits 0 and prints the pending-entry warning when the records commit failed", async () => {
    const mocks = await setup(makeInfo());
    mocks.reviewCodeAndRecord.mockReturnValue(
      accepted([finding("bug")], {
        record: { kind: "write-failed", message: "disk full" },
      }),
    );

    const { out, lines, errors } = makeOutput();
    const code = await runReviewCode(SHORT_NAME, { headless: true }, out);

    expect(code).toBe(0);
    expect(lines[1]).toBe("Code review: 1 finding (1 bug)");
    const warning = errors[0];
    expect(warning).toContain("code-review");
    expect(warning).toContain("disk full");
    expect(warning).toContain(`phax review-code ${SHORT_NAME} --headless`);
  });
});
