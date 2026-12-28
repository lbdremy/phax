import { boundedOutput, GIT_BOUND_MS } from "../../helpers/boundedSpawn.js";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { Result } from "effect";
import { phaxHomeOf } from "../../../src/app/phaxHome.js";
import { exitCodeForError } from "../../../src/cli/commands/runLayers.js";
import { ConfigValidationError, PlanValidationError } from "../../../src/domain/errors.js";
import { currentSchemaUrl } from "../../../src/schemas/persisted.js";
import type { ResolvedConfig } from "../../../src/schemas/phaxConfig.js";
import type { PhaxPlan, PhaxPlanPhase } from "../../../src/schemas/phaxPlan.js";
import { schemaUrl } from "../../../src/schemas/schemaUrl.js";
import { stampedOverlay } from "../../helpers/configLayers.js";
import { phaxCall } from "../../helpers/runnerCall.js";
import { checkedHome } from "../../helpers/testHome.js";

vi.mock("../../../src/app/loadConfig.js", () => ({
  loadConfig: vi.fn(),
  describeConfigSources: vi.fn(),
}));

vi.mock("../../../src/app/loadPlan.js", () => ({
  loadPlan: vi.fn(),
}));

// The default catalog, so the bounds check never reads ~/.phax/providers.json.
vi.mock("../../../src/app/loadRouting.js", async (importOriginal) => {
  const { Effect } = await import("effect");
  const { DEFAULT_PROVIDER_CONFIG } = await import("../../../src/domain/routing/defaults.js");
  return {
    ...(await importOriginal<typeof import("../../../src/app/loadRouting.js")>()),
    loadProviderConfig: () => Effect.succeed(DEFAULT_PROVIDER_CONFIG),
  };
});

function makeConfig(namespace = "myproject"): ResolvedConfig {
  return {
    raw: { beforeGate: [], gateProfiles: {} } as never,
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

// A phase as every plan before 0.33.0 wrote it: its acceptance tests under `oracle`.
function asOracleKey<P extends { acceptance: unknown }>(phase: Omit<P, never>) {
  const { acceptance, ...rest } = phase;
  return { ...rest, oracle: acceptance };
}

function makePhase(i: number): PhaxPlan["phases"][number] {
  return {
    id: `phase-0${i + 1}`,
    model: "claude-sonnet-4-6",
    effort: "medium",
    planMarkdownAnchor: `phase-0${i + 1}`,
    plannedFilesToCreate: [],
    plannedFilesToEdit: [],
    optionalFilesToEdit: [],
    mode: "headless",
    acceptance: null,
    testLines: [],
    commit: { subject: `feat: phase ${i + 1}`, body: "" },
    title: `Phase ${i + 1}`,
  };
}

function makePlan(shortName = "myrun", phaseCount = 2): PhaxPlan {
  return {
    run: {
      shortName,
      title: "My Run",
      requiredCommands: [],
      branch: `phax/${shortName}`,
      gateProfile: "standard",
    },
    phases: [makePhase(0), ...Array.from({ length: phaseCount - 1 }, (_, i) => makePhase(i + 1))],
  };
}

describe("runValidate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("config valid, no --plan: returns 0, logs config line and layer lines, loadPlan never called", async () => {
    const { loadConfig, describeConfigSources } = vi.mocked(
      await import("../../../src/app/loadConfig.js"),
    );
    const { loadPlan } = vi.mocked(await import("../../../src/app/loadPlan.js"));
    loadConfig.mockReturnValue(Result.succeed(makeConfig()));
    describeConfigSources.mockReturnValue({
      project: "/repo/phax.json",
      localOverlay: "/repo/phax.local.json",
      globalOverlay: undefined,
    });

    const { code, outLines: lines } = await phaxCall(["validate"]);

    expect(code).toBe(0);
    expect(lines.some((l) => l.includes("config is valid") && l.includes("myproject"))).toBe(true);
    expect(lines.some((l) => l.includes("/repo/phax.json"))).toBe(true);
    expect(lines.some((l) => l.includes("/repo/phax.local.json"))).toBe(true);
    expect(lines.some((l) => l.includes("(none)"))).toBe(true);
    expect(loadPlan).not.toHaveBeenCalled();
  });

  it("keeps its lines and order, with the home line right after the success line", async () => {
    const { loadConfig, describeConfigSources } = vi.mocked(
      await import("../../../src/app/loadConfig.js"),
    );
    loadConfig.mockReturnValue(
      Result.succeed({
        ...makeConfig(),
        protection: {
          configPath: "phax.json",
          global: ["phax.json"],
          beforeGate: [],
          profiles: {},
        },
      }),
    );
    describeConfigSources.mockReturnValue({
      project: "/repo/phax.json",
      localOverlay: "/repo/phax.local.json",
      globalOverlay: undefined,
    });

    const { code, outLines: lines, errLines: errors } = await phaxCall(["validate"]);

    expect(errors).toEqual([]);
    expect(code).toBe(0);
    expect(lines).toEqual([
      "✓ config is valid (project: myproject)",
      `  home:    ${join(homedir(), ".phax")} (default)`,
      "  project: /repo/phax.json",
      "  local:   /repo/phax.local.json",
      "  global:  (none)",
      // Declared globally too, the loaded phax.json keeps its first origin.
      "  protected paths: phax.json (global)",
    ]);
  });

  it("answers the home and its source in --json", async () => {
    const { loadConfig, describeConfigSources } = vi.mocked(
      await import("../../../src/app/loadConfig.js"),
    );
    loadConfig.mockReturnValue(Result.succeed(makeConfig()));
    describeConfigSources.mockReturnValue(undefined);

    const { code, outLines: lines } = await phaxCall(["validate", "--json"]);

    expect(code).toBe(0);
    const answer: unknown = JSON.parse(lines.join("\n"));
    expect(answer).toHaveProperty("home", { path: join(homedir(), ".phax"), from: "default" });
  });

  describe("protected paths with their origins", () => {
    // The spec's §6 example, with a global writer, a profile glob and a profile
    // that adds nothing.
    const protection = {
      configPath: "phax.json",
      global: [".ruleset.json"],
      beforeGate: [
        { id: "fmt" },
        { id: "prune-lock", protectedWrites: ["lock.json"], runsFrom: ["tools/lock.mjs"] },
      ],
      profiles: {
        standard: {
          protectedPaths: ["src/locked/**"],
          beforeGate: [
            {
              id: "prune-debt",
              protectedWrites: ["debt-baseline.json"],
              runsFrom: ["tools/prune-debt.mjs", "tools/debt/**"],
            },
            {
              id: "prune-other",
              protectedWrites: ["other-baseline.json"],
              runsFrom: ["tools/other-tool.config.json"],
            },
          ],
        },
        quick: { protectedPaths: [".ruleset.json"], beforeGate: [] },
      },
    };

    async function validate(args: readonly string[]) {
      const { loadConfig, describeConfigSources } = vi.mocked(
        await import("../../../src/app/loadConfig.js"),
      );
      loadConfig.mockReturnValue(Result.succeed({ ...makeConfig(), protection }));
      describeConfigSources.mockReturnValue({
        project: "/repo/phax.json",
        localOverlay: undefined,
        globalOverlay: undefined,
      });
      return phaxCall(["validate", ...args]);
    }

    it("prints the global list glob by glob, right after the global line, then each profile's additions grouped by origin", async () => {
      const { code, outLines: lines, errLines: errors } = await validate([]);

      expect(errors).toEqual([]);
      expect(code).toBe(0);
      const global =
        "  protected paths: .ruleset.json (global), tools/lock.mjs (beforeGate:prune-lock), lock.json (beforeGate:prune-lock), phax.json (config)";
      const standard =
        "  protected paths, profile standard: src/locked/** (profile), tools/prune-debt.mjs, tools/debt/**, debt-baseline.json (beforeGate:prune-debt), tools/other-tool.config.json, other-baseline.json (beforeGate:prune-other)";
      const at = lines.indexOf("  global:  (none)");
      expect(lines.slice(at + 1, at + 3)).toEqual([global, standard]);
      // A profile that adds nothing beyond the global list has no line.
      expect(lines.some((line) => line.includes("profile quick"))).toBe(false);
    });

    it("answers { glob, origin } entries and the per-profile additions in --json", async () => {
      const { code, outLines: lines } = await validate(["--json"]);

      expect(code).toBe(0);
      const answer: unknown = JSON.parse(lines.join("\n"));
      expect(answer).toHaveProperty("protectedPaths", [
        { glob: ".ruleset.json", origin: "global" },
        { glob: "tools/lock.mjs", origin: "beforeGate:prune-lock" },
        { glob: "lock.json", origin: "beforeGate:prune-lock" },
        { glob: "phax.json", origin: "config" },
      ]);
      expect(answer).toHaveProperty("profileProtectedPaths", [
        {
          profile: "standard",
          globs: [
            { glob: "src/locked/**", origin: "profile" },
            { glob: "tools/prune-debt.mjs", origin: "beforeGate:prune-debt" },
            { glob: "tools/debt/**", origin: "beforeGate:prune-debt" },
            { glob: "debt-baseline.json", origin: "beforeGate:prune-debt" },
            { glob: "tools/other-tool.config.json", origin: "beforeGate:prune-other" },
            { glob: "other-baseline.json", origin: "beforeGate:prune-other" },
          ],
        },
      ]);
    });
  });

  it("lists the prefixes each profile's partial commands allow", async () => {
    const { loadConfig, describeConfigSources } = vi.mocked(
      await import("../../../src/app/loadConfig.js"),
    );
    const lint = {
      command: "pnpm lint",
      surface: "local",
      firing: "every-phase",
      output: "log",
      partial: {
        files: "pnpm exec oxlint <files>",
        diff: "git diff --name-only --diff-filter=d | xargs -r pnpm exec oxlint",
      },
    };
    loadConfig.mockReturnValue(
      Result.succeed({
        ...makeConfig(),
        raw: {
          beforeGate: [],
          gateProfiles: {
            quick: { protectedPaths: [], beforeGate: [], steps: [] },
            standard: { protectedPaths: [], beforeGate: [], steps: [lint] },
          },
        } as never,
      }),
    );
    describeConfigSources.mockReturnValue({
      project: "/repo/phax.json",
      localOverlay: undefined,
      globalOverlay: undefined,
    });

    const { code, outLines: lines } = await phaxCall(["validate"]);

    expect(code).toBe(0);
    expect(lines).toContain(
      "  partial commands allow (standard): pnpm exec oxlint, git diff --name-only --diff-filter=d, xargs -r pnpm exec oxlint",
    );
    expect(lines.some((line) => line.includes("(quick)"))).toBe(false);
  });

  it("prints no protected paths line for a project that declares none", async () => {
    const { loadConfig, describeConfigSources } = vi.mocked(
      await import("../../../src/app/loadConfig.js"),
    );
    loadConfig.mockReturnValue(Result.succeed(makeConfig()));
    describeConfigSources.mockReturnValue(undefined);

    const { outLines: lines } = await phaxCall(["validate"]);

    expect(lines.some((l) => l.includes("protected paths"))).toBe(false);
  });

  it("config invalid: returns 1, prints config error, loadPlan never called", async () => {
    const { loadConfig } = vi.mocked(await import("../../../src/app/loadConfig.js"));
    const { loadPlan } = vi.mocked(await import("../../../src/app/loadPlan.js"));
    loadConfig.mockReturnValue(
      Result.fail(
        new ConfigValidationError({ message: "no phax.json found", path: "/repo/phax.json" }),
      ),
    );

    const { code, errLines: errors } = await phaxCall(["validate"]);

    expect(code).toBe(2);
    expect(errors.some((e) => e.startsWith("error: "))).toBe(true);
    expect(errors.some((e) => e.includes("/repo/phax.json"))).toBe(true);
    expect(loadPlan).not.toHaveBeenCalled();
  });

  it("config valid + --plan valid plan: returns 0, logs plan-valid line", async () => {
    const { loadConfig, describeConfigSources } = vi.mocked(
      await import("../../../src/app/loadConfig.js"),
    );
    const { loadPlan } = vi.mocked(await import("../../../src/app/loadPlan.js"));
    loadConfig.mockReturnValue(Result.succeed(makeConfig()));
    describeConfigSources.mockReturnValue({
      project: "/repo/phax.json",
      localOverlay: undefined,
      globalOverlay: undefined,
    });
    loadPlan.mockReturnValue(Result.succeed(makePlan("myrun", 3)));

    const { code, outLines: lines } = await phaxCall(["validate", "--plan", "phax-plan.json"]);

    expect(code).toBe(0);
    expect(
      lines.some(
        (l) => l.includes("phax-plan.json") && l.includes("myrun") && l.includes("3 phase"),
      ),
    ).toBe(true);
  });

  it("config valid + --plan invalid plan: returns 1, prints plan error", async () => {
    const { loadConfig, describeConfigSources } = vi.mocked(
      await import("../../../src/app/loadConfig.js"),
    );
    const { loadPlan } = vi.mocked(await import("../../../src/app/loadPlan.js"));
    loadConfig.mockReturnValue(Result.succeed(makeConfig()));
    describeConfigSources.mockReturnValue(undefined);
    loadPlan.mockReturnValue(
      Result.fail(
        new PlanValidationError({ message: "invalid plan schema", path: "phax-plan.json" }),
      ),
    );

    const {
      code,
      outLines: lines,
      errLines: errors,
    } = await phaxCall(["validate", "--plan", "phax-plan.json"]);

    expect(code).toBe(2);
    // The config's success line stays on stdout before the plan's error, as before the runner.
    expect(lines).toEqual([
      "✓ config is valid (project: myproject)",
      `  home:    ${join(homedir(), ".phax")} (default)`,
    ]);
    expect(errors.some((e) => e.includes("Plan validation failed"))).toBe(true);
    expect(errors.some((e) => e.includes("phax-plan.json"))).toBe(true);
  });

  // Literal releases: the answer must not change when a release is cut.
  it.each([
    {
      shape: "0.17.0",
      stamp: "0.25.0",
      older: ({
        mode: _mode,
        acceptance: _acceptance,
        testLines: _lines,
        ...phase
      }: PhaxPlanPhase) => phase,
    },
    {
      shape: "0.26.0",
      stamp: "0.26.0",
      older: ({ testLines: _lines, ...phase }: PhaxPlanPhase) => asOracleKey(phase),
    },
    // 0.28.0 up to 0.32.0 carried testLines in the loop `oracle`, and the
    // `oracle` key where the current shape has `acceptance`.
    { shape: "0.28.0", stamp: "0.28.0", older: asOracleKey },
    { shape: "0.32.0", stamp: "0.32.0", older: asOracleKey },
    // 0.38.0 up to 0.42.x is the current shape but the run's gate profile.
    { shape: "0.38.0", stamp: "0.38.0", older: (phase: PhaxPlanPhase) => phase },
  ])(
    "--plan on a phax-plan.json in the $shape shape: exits 2 naming the shape and the way out",
    async ({ shape, stamp, older }) => {
      const { loadConfig, describeConfigSources } = vi.mocked(
        await import("../../../src/app/loadConfig.js"),
      );
      const { loadPlan } = vi.mocked(await import("../../../src/app/loadPlan.js"));
      const actual = await vi.importActual<typeof import("../../../src/app/loadPlan.js")>(
        "../../../src/app/loadPlan.js",
      );
      loadConfig.mockReturnValue(Result.succeed(makeConfig()));
      describeConfigSources.mockReturnValue(undefined);
      loadPlan.mockImplementation(actual.loadPlan);

      const dir = mkdtempSync(join(tmpdir(), "phax-validate-older-"));
      try {
        const planPath = join(dir, "phax-plan.json");
        const {
          run: { gateProfile: _gateProfile, ...run },
          phases,
        } = makePlan("myrun", 2);
        writeFileSync(
          planPath,
          JSON.stringify({
            $schema: schemaUrl("phax-plan", stamp),
            run,
            phases: phases.map((phase) => ({
              ...older(phase),
              commit: { ...phase.commit, body: "Body." },
            })),
          }),
        );

        const { code, errLines: errors } = await phaxCall(["validate", "--plan", planPath]);

        expect(code).toBe(2);
        const combined = errors.join("\n");
        expect(combined).toContain("Plan validation failed");
        expect(combined).toContain(`\`${planPath}\` is a phax-plan in the ${shape} shape`);
        expect(combined.includes("it records no gate profile (`run.gateProfile`)")).toBe(
          shape === "0.38.0",
        );
        expect(combined).toContain("help: finish the run with the phax release that started it");
        expect(combined).toContain("`phax archive <run> --force`");
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );

  it("describeConfigSources returning undefined does not crash the success path", async () => {
    const { loadConfig, describeConfigSources } = vi.mocked(
      await import("../../../src/app/loadConfig.js"),
    );
    loadConfig.mockReturnValue(Result.succeed(makeConfig()));
    describeConfigSources.mockReturnValue(undefined);

    const { code, outLines: lines } = await phaxCall(["validate"]);

    expect(code).toBe(0);
    expect(lines.some((l) => l.includes("config is valid"))).toBe(true);
  });

  describe("--plan resolution against process.cwd()", () => {
    let cwdSpy: ReturnType<typeof vi.spyOn>;

    afterEach(() => {
      cwdSpy.mockRestore();
    });

    it("resolves a relative --plan path against process.cwd(), not an implicit relative read", async () => {
      const { loadConfig, describeConfigSources } = vi.mocked(
        await import("../../../src/app/loadConfig.js"),
      );
      const { loadPlan } = vi.mocked(await import("../../../src/app/loadPlan.js"));
      loadConfig.mockReturnValue(Result.succeed(makeConfig()));
      describeConfigSources.mockReturnValue(undefined);
      loadPlan.mockReturnValue(Result.succeed(makePlan("myrun", 1)));
      cwdSpy = vi.spyOn(process, "cwd").mockReturnValue("/some/other/dir");

      const { code, outLines: lines } = await phaxCall([
        "validate",
        "--plan",
        "sub/phax-plan.json",
      ]);

      expect(code).toBe(0);
      expect(loadPlan).toHaveBeenCalledWith(resolve("/some/other/dir", "sub/phax-plan.json"));
      // The success message still quotes the path as the user typed it.
      expect(lines.some((l) => l.includes("sub/phax-plan.json"))).toBe(true);
    });

    it("plan load failure: error output quotes the path as typed, not the resolved absolute path", async () => {
      const { loadConfig, describeConfigSources } = vi.mocked(
        await import("../../../src/app/loadConfig.js"),
      );
      const { loadPlan } = vi.mocked(await import("../../../src/app/loadPlan.js"));
      loadConfig.mockReturnValue(Result.succeed(makeConfig()));
      describeConfigSources.mockReturnValue(undefined);
      cwdSpy = vi.spyOn(process, "cwd").mockReturnValue("/repo/nested");
      const resolvedPath = resolve("/repo/nested", "phax-plan.json");
      loadPlan.mockReturnValue(
        Result.fail(
          new PlanValidationError({
            message: `Failed to read or parse "${resolvedPath}": ENOENT`,
            path: resolvedPath,
          }),
        ),
      );

      const { code, errLines: errors } = await phaxCall(["validate", "--plan", "phax-plan.json"]);

      expect(code).toBe(2);
      expect(loadPlan).toHaveBeenCalledWith(resolvedPath);
      const combined = errors.join("\n");
      expect(combined).toContain("phax-plan.json");
      expect(combined).not.toContain(resolvedPath);
      expect(combined).not.toContain("/repo/nested");
    });
  });

  // A gate step's `input` key, through the real config loader in a made-up
  // repository. HOME points at the temp dir so no user overlay is read.
  describe("gate step input", () => {
    let repoDir: string;
    let cwdSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(async () => {
      repoDir = mkdtempSync(join(tmpdir(), "phax-validate-input-"));
      boundedOutput("git", ["init"], { cwd: repoDir, boundMs: GIT_BOUND_MS });
      vi.stubEnv("HOME", repoDir);
      cwdSpy = vi.spyOn(process, "cwd").mockReturnValue(repoDir);
      const actual = await vi.importActual<typeof import("../../../src/app/loadConfig.js")>(
        "../../../src/app/loadConfig.js",
      );
      const { loadConfig, describeConfigSources } = vi.mocked(
        await import("../../../src/app/loadConfig.js"),
      );
      loadConfig.mockImplementation(actual.loadConfig);
      describeConfigSources.mockImplementation(actual.describeConfigSources);
    });

    afterEach(() => {
      cwdSpy.mockRestore();
      vi.unstubAllEnvs();
      rmSync(repoDir, { recursive: true, force: true });
    });

    function writeConfig(config: object): void {
      writeFileSync(join(repoDir, "phax.json"), JSON.stringify(config));
    }

    const logStep = { command: "pnpm test", surface: "local", firing: "every-phase" };

    it("refuses an unknown input value, naming the step path and gate-request (exit 2)", async () => {
      writeConfig({
        $schema: currentSchemaUrl("phax-config"),
        name: "example",
        beforeGate: [],
        gateProfiles: {
          standard: {
            protectedPaths: [],
            beforeGate: [],
            steps: [logStep, { ...logStep, command: "node ./audit.mjs", input: "stdin" }],
          },
        },
      });

      const { loadConfig } = await vi.importActual<typeof import("../../../src/app/loadConfig.js")>(
        "../../../src/app/loadConfig.js",
      );
      const refused = loadConfig(repoDir, checkedHome(phaxHomeOf({}, repoDir)));
      expect(Result.isFailure(refused)).toBe(true);
      if (Result.isFailure(refused)) {
        expect(exitCodeForError(refused.failure)).toBe(2);
      }

      const { code, errLines: errors } = await phaxCall(["validate"]);

      expect(code).toBe(2);
      const combined = errors.join("\n");
      expect(combined).toContain(
        'gateProfiles.standard.steps.1.input: Expected "gate-request", actual "stdin"',
      );
    });

    it("refuses a profile that lists one command twice (exit 2)", async () => {
      writeConfig({
        $schema: currentSchemaUrl("phax-config"),
        name: "example",
        beforeGate: [],
        gateProfiles: {
          standard: {
            protectedPaths: [],
            beforeGate: [],
            steps: [logStep, { ...logStep, command: "node ./audit.mjs" }, logStep],
          },
        },
      });

      const { loadConfig } = await vi.importActual<typeof import("../../../src/app/loadConfig.js")>(
        "../../../src/app/loadConfig.js",
      );
      const refused = loadConfig(repoDir, checkedHome(phaxHomeOf({}, repoDir)));
      expect(Result.isFailure(refused)).toBe(true);
      if (Result.isFailure(refused)) {
        expect(exitCodeForError(refused.failure)).toBe(2);
      }

      const { code, errLines: errors } = await phaxCall(["validate"]);

      expect(code).toBe(2);
      const combined = errors.join("\n");
      expect(combined).toContain(
        'gateProfiles.standard.steps lists the command "pnpm test" twice (steps 1 and 3)',
      );
      expect(combined).toContain("at: gateProfiles.standard.steps");
    });

    it("refuses a profile written as a list of steps (exit 2), naming it and the upgrading guide", async () => {
      writeConfig({
        $schema: currentSchemaUrl("phax-config"),
        name: "example",
        beforeGate: [],
        gateProfiles: { standard: [logStep] },
      });

      const { code, errLines: errors } = await phaxCall(["validate"]);

      expect(code).toBe(2);
      const combined = errors.join("\n");
      expect(combined).toContain("gateProfiles.standard is a list of steps");
      expect(combined).toContain("docs/upgrading.md");
    });

    it("accepts a workspace profile with a declaring log step", async () => {
      mkdirSync(join(repoDir, "packages", "app"), { recursive: true });
      writeConfig({
        $schema: currentSchemaUrl("phax-config"),
        name: "example",
        beforeGate: [],
        gateProfiles: { standard: { protectedPaths: [], beforeGate: [], steps: [logStep] } },
        workspaces: [
          {
            id: "app",
            name: "App",
            path: "packages/app",
            gateProfiles: {
              standard: {
                protectedPaths: [],
                beforeGate: [],
                steps: [{ ...logStep, command: "node ./audit.mjs", input: "gate-request" }],
              },
            },
          },
        ],
      });

      const { code, outLines: lines, errLines: errors } = await phaxCall(["validate"]);

      expect(errors).toEqual([]);
      expect(code).toBe(0);
      expect(lines.some((l) => l.includes("config is valid"))).toBe(true);
    });
  });

  // phax.json `assignments`, through the real config loader in a made-up
  // acme-billing repository, against the default catalog (loadProviderConfig
  // is mocked, so ~/.phax is never read).
  describe("assignment bounds", () => {
    let repoDir: string;
    let cwdSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(async () => {
      repoDir = realpathSync(mkdtempSync(join(tmpdir(), "phax-validate-bounds-")));
      boundedOutput("git", ["init"], { cwd: repoDir, boundMs: GIT_BOUND_MS });
      vi.stubEnv("HOME", repoDir);
      cwdSpy = vi.spyOn(process, "cwd").mockReturnValue(repoDir);
      const actual = await vi.importActual<typeof import("../../../src/app/loadConfig.js")>(
        "../../../src/app/loadConfig.js",
      );
      const { loadConfig, describeConfigSources } = vi.mocked(
        await import("../../../src/app/loadConfig.js"),
      );
      loadConfig.mockImplementation(actual.loadConfig);
      describeConfigSources.mockImplementation(actual.describeConfigSources);
    });

    afterEach(() => {
      cwdSpy.mockRestore();
      vi.unstubAllEnvs();
      rmSync(repoDir, { recursive: true, force: true });
    });

    const PART = {
      kind: "part",
      part: "core-decide",
      model: "claude-opus-5-5",
      effort: { min: "medium", max: "high" },
    };
    const GLOBS = {
      kind: "globs",
      globs: ["src/*/schemas/**"],
      model: "claude-sonnet-5-5",
      effort: { min: "medium", max: "high" },
    };
    const DOCS = {
      kind: "part",
      part: "docs",
      model: "claude-haiku-5-5",
      effort: { min: "low", max: "medium" },
    };

    function writeConfig(assignments: unknown): void {
      writeFileSync(
        join(repoDir, "phax.json"),
        JSON.stringify({
          $schema: currentSchemaUrl("phax-config"),
          name: "acme-billing",
          beforeGate: [],
          gateProfiles: {
            standard: {
              protectedPaths: [],
              beforeGate: [],
              steps: [{ command: "pnpm test", surface: "local", firing: "every-phase" }],
            },
          },
          ...(assignments !== undefined ? { assignments } : {}),
        }),
      );
    }

    it("counts the example bounds and exits 0", async () => {
      writeConfig([PART, GLOBS, DOCS]);
      const { code, outLines: lines, errLines: errors } = await phaxCall(["validate"]);

      expect(errors).toEqual([]);
      expect(code).toBe(0);
      expect(lines).toContain("  3 assignment bounds (2 part, 1 globs)");
    });

    it("prints no count line without bounds", async () => {
      writeConfig(undefined);
      const { code, outLines: lines } = await phaxCall(["validate"]);
      expect(code).toBe(0);
      expect(lines.some((l) => l.includes("assignment bounds"))).toBe(false);
    });

    it("exits 2 for a model the catalog lacks, naming the bound, the field and phax.json", async () => {
      writeConfig([GLOBS, { ...PART, model: "claude-opus-9" }]);
      const { code, outLines: lines, errLines: errors } = await phaxCall(["validate"]);

      expect(code).toBe(2);
      // A bad bound never follows a success line.
      expect(lines.some((l) => l.includes("config is valid"))).toBe(false);
      expect(errors).toEqual([
        "error: assignments[1].model: claude-opus-9 is not in the catalog",
        `  at: ${join(repoDir, "phax.json")}`,
      ]);
    });

    it("exits 2 for a min after max, naming the bound, the field and phax.json", async () => {
      writeConfig([{ ...PART, effort: { min: "high", max: "medium" } }]);
      const { code, errLines: errors } = await phaxCall(["validate"]);

      expect(code).toBe(2);
      expect(errors).toEqual([
        'error: assignments[0].effort: min "high" comes after max "medium" for claude-opus-5-5',
        `  at: ${join(repoDir, "phax.json")}`,
      ]);
    });

    it("exits 2 for a malformed bound, naming phax.json, the bound and the field", async () => {
      writeConfig([PART, { ...PART, kind: "path" }]);
      const { code, errLines: errors } = await phaxCall(["validate"]);

      expect(code).toBe(2);
      const combined = errors.join("\n");
      expect(combined).toContain(join(repoDir, "phax.json"));
      expect(combined).toContain('assignments[1].kind: Expected "part" | "globs", actual "path"');
    });

    it("exits 2 for bounds declared in phax.local.json, naming it", async () => {
      writeConfig([PART]);
      writeFileSync(
        join(repoDir, "phax.local.json"),
        JSON.stringify({ $schema: currentSchemaUrl("phax-user-overlay"), assignments: [GLOBS] }),
      );
      const { code, errLines: errors } = await phaxCall(["validate"]);

      expect(code).toBe(2);
      expect(errors).toEqual([
        'error: "assignments" is accepted only in phax.json',
        `  at: ${join(repoDir, "phax.local.json")}`,
        "help: phax validate",
        "      Check the configuration again, once it is fixed.",
      ]);
    });
  });

  describe("acceptance provider block", () => {
    let repoDir: string;
    let cwdSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(async () => {
      repoDir = realpathSync(mkdtempSync(join(tmpdir(), "phax-validate-acceptance-")));
      boundedOutput("git", ["init"], { cwd: repoDir, boundMs: GIT_BOUND_MS });
      vi.stubEnv("HOME", repoDir);
      cwdSpy = vi.spyOn(process, "cwd").mockReturnValue(repoDir);
      const actual = await vi.importActual<typeof import("../../../src/app/loadConfig.js")>(
        "../../../src/app/loadConfig.js",
      );
      const { loadConfig, describeConfigSources } = vi.mocked(
        await import("../../../src/app/loadConfig.js"),
      );
      loadConfig.mockImplementation(actual.loadConfig);
      describeConfigSources.mockImplementation(actual.describeConfigSources);
    });

    afterEach(() => {
      cwdSpy.mockRestore();
      vi.unstubAllEnvs();
      rmSync(repoDir, { recursive: true, force: true });
    });

    const STEP = { command: "pnpm test", surface: "local", firing: "every-phase" };

    function writeConfig(extra: Record<string, unknown>, step: object = STEP): void {
      writeFileSync(
        join(repoDir, "phax.json"),
        JSON.stringify({
          $schema: currentSchemaUrl("phax-config"),
          name: "acme-billing",
          beforeGate: [],
          gateProfiles: { standard: { protectedPaths: [], beforeGate: [], steps: [step] } },
          ...extra,
        }),
      );
    }

    it("accepts an acceptance block with a command", async () => {
      writeConfig({ acceptance: { command: "./fake-oracles" } });
      const { code, errLines: errors } = await phaxCall(["validate"]);
      expect(code).toBe(0);
      expect(errors).toEqual([]);
    });

    it("accepts the block in a user overlay", async () => {
      writeConfig({});
      writeFileSync(
        join(repoDir, "phax.local.json"),
        JSON.stringify(stampedOverlay({ acceptance: { command: "./fake-oracles" } })),
      );
      const { code, errLines: errors } = await phaxCall(["validate"]);
      expect(code).toBe(0);
      expect(errors).toEqual([]);
    });

    it("exits 2 for a timeout key, naming it", async () => {
      writeConfig({ acceptance: { command: "./fake-oracles", timeout: 30 } });
      const { code, errLines: errors } = await phaxCall(["validate"]);
      expect(code).toBe(2);
      expect(errors.join("\n")).toContain("timeout");
      expect(errors.join("\n")).toContain("acceptance");
    });

    it("exits 2 for an empty command, naming it", async () => {
      writeConfig({ acceptance: { command: "" } });
      const { code, errLines: errors } = await phaxCall(["validate"]);
      expect(code).toBe(2);
      expect(errors.join("\n")).toContain("acceptance.command");
    });

    // ac-provider-old: the retired key is refused naming its file and the new key.
    it("exits 2 for an oracles key in phax.local.json, naming the file and the new key", async () => {
      writeConfig({});
      writeFileSync(
        join(repoDir, "phax.local.json"),
        JSON.stringify({
          $schema: currentSchemaUrl("phax-user-overlay"),
          oracles: { command: "node scripts/acceptance-verdicts.mjs" },
        }),
      );
      const { code, errLines: errors } = await phaxCall(["validate"]);
      expect(code).toBe(2);
      expect(errors.join("\n")).toContain(
        "phax.local.json: `oracles` is no longer read\nhelp: write `acceptance` in its place",
      );
    });

    it("exits 2 for an oracles key in phax.json, naming the file and the new key", async () => {
      writeConfig({ oracles: { command: "node scripts/acceptance-verdicts.mjs" } });
      const { code, errLines: errors } = await phaxCall(["validate"]);
      expect(code).toBe(2);
      expect(errors.join("\n")).toContain(
        "phax.json: `oracles` is no longer read\nhelp: write `acceptance` in its place",
      );
    });

    it("exits 2 for a configured step with surface oracle, naming the surface", async () => {
      writeConfig({}, { ...STEP, surface: "oracle" });
      const { code, errLines: errors } = await phaxCall(["validate"]);
      expect(code).toBe(2);
      expect(errors.join("\n")).toContain("surface");
    });
  });
});
