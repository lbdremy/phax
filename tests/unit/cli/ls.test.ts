import { describe, expect, it, vi, beforeEach } from "vitest";
import { Effect, Result } from "effect";
import { phaxCall } from "../../helpers/runnerCall.js";
import { ConfigValidationError } from "../../../src/domain/errors.js";
import { makeFakeLock } from "../../../src/infra/fakes/lock.js";
import type { ResolvedConfig } from "../../../src/schemas/phaxConfig.js";
import type { RegistryEntry } from "../../../src/schemas/registry.js";
import { fullName } from "../../../src/cli/commandLibrary/contract/index.js";
import { phaxProgram } from "../../../src/cli/definitions/program.js";

vi.mock("../../../src/app/loadConfig.js", () => ({
  loadConfig: vi.fn(),
}));

vi.mock("../../../src/app/registry.js", () => ({
  readRegistry: vi.fn(),
}));

vi.mock("../../../src/app/resolveRunInfo.js", () => ({
  resolveRun: vi.fn(() => Result.fail("not found")),
  findCurrentPhase: vi.fn(() => undefined),
}));

vi.mock("../../../src/infra/lock.js", () => ({
  makeNodeLockLayer: vi.fn(() => makeFakeLock().layer),
}));

function makeConfig(namespace = "myproject"): ResolvedConfig {
  return {
    raw: {} as never,
    namespace,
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
    complianceReview: {
      enabled: false,
      model: "claude-sonnet-4-6",
      effort: "medium",
    },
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

function makeRegistryEntry(
  namespace: string,
  shortName: string,
  state: RegistryEntry["state"] = "review_open",
): RegistryEntry {
  return {
    namespace,
    shortName,
    runId: `run-${shortName}`,
    state,
    branch: `phax/${shortName}`,
    projectName: namespace,
    phasesCount: 3,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T12:00:00Z",
  };
}

describe("runLs — qualified names", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows qualified run name as primary identity in table output", async () => {
    const { loadConfig } = vi.mocked(await import("../../../src/app/loadConfig.js"));
    loadConfig.mockReturnValue(Result.succeed(makeConfig()));

    const { readRegistry } = vi.mocked(await import("../../../src/app/registry.js"));
    readRegistry.mockReturnValue(
      Effect.succeed({ version: 1 as const, runs: [makeRegistryEntry("myproject", "fixbug")] }),
    );

    const { code, outLines: lines } = await phaxCall(["ls"]);

    expect(code).toBe(0);
    const text = lines.join("\n");
    expect(text).toContain("myproject.fixbug");
    expect(text).toContain("NAME");
  });

  it("lists only the current project's runs by default", async () => {
    const { loadConfig } = vi.mocked(await import("../../../src/app/loadConfig.js"));
    loadConfig.mockReturnValue(Result.succeed(makeConfig()));

    const { readRegistry } = vi.mocked(await import("../../../src/app/registry.js"));
    readRegistry.mockReturnValue(
      Effect.succeed({
        version: 1 as const,
        runs: [makeRegistryEntry("myproject", "fixbug"), makeRegistryEntry("other", "refactor")],
      }),
    );

    const { code, outLines: lines } = await phaxCall(["ls"]);

    expect(code).toBe(0);
    const text = lines.join("\n");
    expect(text).toContain("myproject.fixbug");
    expect(text).not.toContain("other.refactor");
  });

  it("shows two same-short-name runs in different namespaces as distinct rows with --all", async () => {
    const { loadConfig } = vi.mocked(await import("../../../src/app/loadConfig.js"));
    loadConfig.mockReturnValue(Result.succeed(makeConfig()));

    const { readRegistry } = vi.mocked(await import("../../../src/app/registry.js"));
    readRegistry.mockReturnValue(
      Effect.succeed({
        version: 1 as const,
        runs: [makeRegistryEntry("alpha", "fixbug"), makeRegistryEntry("beta", "fixbug")],
      }),
    );

    const { code, outLines: lines } = await phaxCall(["ls", "--all"]);

    expect(code).toBe(0);
    const text = lines.join("\n");
    expect(text).toContain("alpha.fixbug");
    expect(text).toContain("beta.fixbug");
  });

  it("includes namespace and qualifiedName in --json output", async () => {
    const { loadConfig } = vi.mocked(await import("../../../src/app/loadConfig.js"));
    loadConfig.mockReturnValue(Result.succeed(makeConfig()));

    const { readRegistry } = vi.mocked(await import("../../../src/app/registry.js"));
    readRegistry.mockReturnValue(
      Effect.succeed({
        version: 1 as const,
        runs: [makeRegistryEntry("myproject", "fixbug")],
      }),
    );

    const { code, outLines: lines } = await phaxCall(["ls", "--json"]);

    expect(code).toBe(0);
    const parsed = (JSON.parse(lines.join("\n")) as { runs: unknown[] }).runs;
    expect(parsed).toHaveLength(1);
    const row = parsed[0] as Record<string, unknown>;
    expect(row["namespace"]).toBe("myproject");
    expect(row["shortName"]).toBe("fixbug");
    expect(row["qualifiedName"]).toBe("myproject.fixbug");
    expect(row).toMatchObject({
      currentPhase: null,
      gateProfile: null,
      recordsPending: null,
      archivePath: null,
      stop: null,
    });
  });

  it("includes qualifiedName for both runs when namespaces differ in --json output", async () => {
    const { loadConfig } = vi.mocked(await import("../../../src/app/loadConfig.js"));
    loadConfig.mockReturnValue(Result.succeed(makeConfig()));

    const { readRegistry } = vi.mocked(await import("../../../src/app/registry.js"));
    readRegistry.mockReturnValue(
      Effect.succeed({
        version: 1 as const,
        runs: [makeRegistryEntry("proj-a", "myrun"), makeRegistryEntry("proj-b", "myrun")],
      }),
    );

    const { code, outLines: lines } = await phaxCall(["ls", "--all", "--json"]);

    expect(code).toBe(0);
    const parsed = (JSON.parse(lines.join("\n")) as { runs: unknown[] }).runs;
    expect(parsed).toHaveLength(2);
    const names = (parsed as Record<string, unknown>[]).map((r) => r["qualifiedName"]);
    expect(names).toContain("proj-a.myrun");
    expect(names).toContain("proj-b.myrun");
  });

  it("returns 1 and error when config load fails", async () => {
    const { loadConfig } = vi.mocked(await import("../../../src/app/loadConfig.js"));
    loadConfig.mockReturnValue(Result.fail(new ConfigValidationError({ message: "no phax.json" })));

    const { code, errLines: errors } = await phaxCall(["ls"]);
    expect(code).toBe(1);
    expect(errors.join("")).toContain("Config error");
  });

  it("--awaiting-review keeps only the runs awaiting review", async () => {
    const { loadConfig } = vi.mocked(await import("../../../src/app/loadConfig.js"));
    loadConfig.mockReturnValue(Result.succeed(makeConfig()));

    const { readRegistry } = vi.mocked(await import("../../../src/app/registry.js"));
    readRegistry.mockReturnValue(
      Effect.succeed({
        version: 1 as const,
        runs: [
          makeRegistryEntry("myproject", "invoice-export", "awaiting_review"),
          makeRegistryEntry("myproject", "credit-notes", "failed"),
          makeRegistryEntry("myproject", "payments-fix", "interrupted"),
        ],
      }),
    );

    const { code, outLines: lines } = await phaxCall(["ls", "--awaiting-review"]);

    expect(code).toBe(0);
    const text = lines.join("\n");
    expect(text).toContain("myproject.invoice-export");
    expect(text).not.toContain("credit-notes");
    expect(text).not.toContain("payments-fix");
  });

  it("returns 0 with a line naming the project and phax ls --all when its listing is empty", async () => {
    const { loadConfig } = vi.mocked(await import("../../../src/app/loadConfig.js"));
    loadConfig.mockReturnValue(Result.succeed(makeConfig()));

    const { readRegistry } = vi.mocked(await import("../../../src/app/registry.js"));
    readRegistry.mockReturnValue(Effect.succeed({ version: 1 as const, runs: [] }));

    const { code, outLines: lines } = await phaxCall(["ls"]);
    expect(code).toBe(0);
    expect(lines.join("")).toBe("(no runs in myproject; phax ls --all lists every project)");
  });

  it("keeps the run-list document's shape for an empty listing under --json", async () => {
    const { loadConfig } = vi.mocked(await import("../../../src/app/loadConfig.js"));
    loadConfig.mockReturnValue(Result.succeed(makeConfig()));

    const { readRegistry } = vi.mocked(await import("../../../src/app/registry.js"));
    readRegistry.mockReturnValue(Effect.succeed({ version: 1 as const, runs: [] }));

    const { code, outLines: lines } = await phaxCall(["ls", "--json"]);
    expect(code).toBe(0);
    const document: unknown = JSON.parse(lines.join("\n"));
    expect(document).toMatchObject({ runs: [] });
  });

  it("returns 0 with (no runs) when --all finds an empty registry", async () => {
    const { loadConfig } = vi.mocked(await import("../../../src/app/loadConfig.js"));
    loadConfig.mockReturnValue(Result.succeed(makeConfig()));

    const { readRegistry } = vi.mocked(await import("../../../src/app/registry.js"));
    readRegistry.mockReturnValue(Effect.succeed({ version: 1 as const, runs: [] }));

    const { code, outLines: lines } = await phaxCall(["ls", "--all"]);
    expect(code).toBe(0);
    expect(lines.join("")).toBe("(no runs)");
  });

  it("refuses --linked when phax.json links no code repository, exit 1", async () => {
    const { loadConfig } = vi.mocked(await import("../../../src/app/loadConfig.js"));
    loadConfig.mockReturnValue(Result.succeed(makeConfig()));

    const { code, outLines, errLines } = await phaxCall(["ls", "--linked"]);
    expect(code).toBe(1);
    expect(outLines).toEqual([]);
    expect(errLines.join("")).toBe("✗ ls refused: phax.json links no code repository");
  });
});

describe("phax ls help", () => {
  it("names both null cases of pullRequest", () => {
    const command = phaxProgram.commands.find((each) => fullName(each).join(" ") === "ls");
    const places = [
      command?.summary ?? "",
      command?.help ?? "",
      ...(command?.topics ?? []).map((topic) => topic.text),
    ];
    expect(places.join("\n")).toContain(
      "pullRequest is the URL of the pull request phax opened for the run, or null when it opened none or its publication record cannot be read.",
    );
  });
});
