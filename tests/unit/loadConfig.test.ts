import { mkdirSync, mkdtempSync, writeFileSync, rmSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { boundedOutput, GIT_BOUND_MS } from "../helpers/boundedSpawn.js";
import { Result } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadConfig, describeConfigSources } from "../../src/app/loadConfig.js";
import { phaxHomeOf } from "../../src/app/phaxHome.js";
import type { UsableHome } from "../../src/app/phaxHome.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { isolatePhaxHome } from "../helpers/isolatePhaxHome.js";
import {
  ConfigValidationError,
  OlderConfigLayersError,
  OlderStampConfigError,
} from "../../src/domain/errors.js";
import { effectiveProtectedList } from "../../src/domain/security/protectedPaths.js";
import {
  DEFAULT_EXTRACT_MODEL,
  DEFAULT_CODE_REVIEW_MODEL,
  DEFAULT_AUTHORING_MODEL,
  DEFAULT_AUTHORING_EFFORT,
  resolveAuthoringSelection,
  type ResolvedConfig,
} from "../../src/schemas/phaxConfig.js";
import { runKey } from "../../src/domain/runRef.js";
import { effortsFor, entryFor } from "../../src/domain/routing/catalog.js";
import { DEFAULT_PROVIDER_CONFIG } from "../../src/domain/routing/defaults.js";
import { checkedHome } from "../helpers/testHome.js";
import { stampedOverlay } from "../helpers/configLayers.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import { PHAX_RELEASE } from "../../src/schemas/release.js";
import { schemaUrl } from "../../src/schemas/schemaUrl.js";

// Spread into deliberately invalid configs too, so `$schema` is written inline.
const baseConfig = {
  $schema: currentSchemaUrl("phax-config"),
  name: "test",
  state: { root: "~/.phax" },
  beforeGate: [],
  gateProfiles: {
    fast: {
      protectedPaths: [],
      beforeGate: [],
      steps: [{ command: "pnpm test", surface: "local", firing: "every-phase" }],
    },
  },
};

// loadConfig reads homedir()/.phax/config.json: give it a temporary home.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);

let repoDir: string;
let home: ReturnType<typeof isolatePhaxHome>;

beforeEach(() => {
  home = isolatePhaxHome();
  repoDir = mkdtempSync(join(tmpdir(), "phax-loadconfig-test-"));
  boundedOutput("git", ["init"], { cwd: repoDir, boundMs: GIT_BOUND_MS });
});

afterEach(() => {
  rmSync(repoDir, { recursive: true, force: true });
  home.restore();
});

/** The default phax home under the suite's temporary user home: what a call without PHAX_HOME uses. */
function userHome(): UsableHome {
  return checkedHome(phaxHomeOf({}, home.home));
}

function writePhaxJson(config: object): void {
  writeFileSync(join(repoDir, "phax.json"), JSON.stringify(config));
}

describe("loadConfig namespace resolution", () => {
  it("exposes namespace from top-level name field", () => {
    writePhaxJson(baseConfig);
    const result = loadConfig(repoDir, userHome());
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.namespace).toBe("test");
    }
  });

  it("returns ConfigValidationError with path 'name' when name is missing", () => {
    const { name: _, ...noName } = baseConfig;
    writePhaxJson(noName);
    const result = loadConfig(repoDir, userHome());
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure.path).toBe("name");
    }
  });

  it("returns ConfigValidationError with path 'name' when name is empty", () => {
    writePhaxJson({ ...baseConfig, name: "" });
    const result = loadConfig(repoDir, userHome());
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure.path).toBe("name");
    }
  });

  it("returns ConfigValidationError with path 'name' when name contains a dot", () => {
    writePhaxJson({ ...baseConfig, name: "my.project" });
    const result = loadConfig(repoDir, userHome());
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure.path).toBe("name");
    }
  });

  it("returns ConfigValidationError with path 'name' when name has uppercase", () => {
    writePhaxJson({ ...baseConfig, name: "MyProject" });
    const result = loadConfig(repoDir, userHome());
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure.path).toBe("name");
    }
  });

  it("returns ConfigValidationError with path 'name' when name starts with a digit", () => {
    writePhaxJson({ ...baseConfig, name: "1project" });
    const result = loadConfig(repoDir, userHome());
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure.path).toBe("name");
    }
  });

  it("includes the spec error message when name is missing", () => {
    const { name: _, ...noName } = baseConfig;
    writePhaxJson(noName);
    const result = loadConfig(repoDir, userHome());
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure.message).toContain("the project name is missing in `phax.json`");
    }
  });
});

const OUTPUT_REFUSAL = 'gate step "node ./audit.mjs": output must be "log" or "gate-report"';

function auditStep(output: string) {
  return { command: "node ./audit.mjs", surface: "local", firing: "every-phase", output };
}

describe("loadConfig gate step output", () => {
  it("refuses a diagnostics step in a project profile, naming the step and both values", () => {
    writePhaxJson({
      ...baseConfig,
      beforeGate: [],
      gateProfiles: {
        fast: { protectedPaths: [], beforeGate: [], steps: [auditStep("diagnostics")] },
      },
    });
    const result = loadConfig(repoDir, userHome());
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(ConfigValidationError);
      expect(result.failure.message).toContain(OUTPUT_REFUSAL);
    }
  });

  it("refuses any other output in a workspace profile", () => {
    writePhaxJson({
      ...baseConfig,
      workspaces: [
        {
          id: "ui",
          name: "UI",
          path: ".",
          gateProfiles: {
            fast: {
              protectedPaths: [],
              beforeGate: [],
              steps: [
                { command: "pnpm test", surface: "local", firing: "every-phase" },
                auditStep("json"),
              ],
            },
          },
        },
      ],
    });
    const result = loadConfig(repoDir, userHome());
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure.message).toContain(OUTPUT_REFUSAL);
    }
  });

  it("loads a gate-report step that declares no input", () => {
    writePhaxJson({
      ...baseConfig,
      beforeGate: [],
      gateProfiles: {
        fast: { protectedPaths: [], beforeGate: [], steps: [auditStep("gate-report")] },
      },
    });
    const result = loadConfig(repoDir, userHome());
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.raw.gateProfiles["fast"]?.steps[0]).toEqual({
        command: "node ./audit.mjs",
        surface: "local",
        firing: "every-phase",
        output: "gate-report",
      });
    }
  });
});

function logStep(command: string) {
  return { command, surface: "local", firing: "every-phase" };
}

describe("loadConfig duplicate gate commands", () => {
  it("refuses a profile that lists one command twice, naming the profile and the command", () => {
    writePhaxJson({
      ...baseConfig,
      beforeGate: [],
      gateProfiles: {
        default: {
          protectedPaths: [],
          beforeGate: [],
          steps: [logStep("pnpm test"), logStep("node scripts/audit.mjs"), logStep("pnpm  test")],
        },
      },
    });
    const result = loadConfig(repoDir, userHome());
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure).toBeInstanceOf(ConfigValidationError);
      expect(result.failure.message).toBe(
        'gateProfiles.default.steps lists the command "pnpm test" twice (steps 1 and 3)',
      );
      expect(result.failure.path).toBe("gateProfiles.default.steps");
    }
  });

  it("names a workspace profile by its workspace id", () => {
    writePhaxJson({
      ...baseConfig,
      workspaces: [
        {
          id: "ui",
          name: "UI",
          path: ".",
          gateProfiles: {
            fast: {
              protectedPaths: [],
              beforeGate: [],
              steps: [logStep("pnpm lint"), logStep(" pnpm lint ")],
            },
          },
        },
      ],
    });
    const result = loadConfig(repoDir, userHome());
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure.message).toBe(
        'workspaces[ui].gateProfiles.fast.steps lists the command "pnpm lint" twice (steps 1 and 2)',
      );
      expect(result.failure.path).toBe("workspaces[ui].gateProfiles.fast.steps");
    }
  });

  it("loads profiles whose commands are distinct", () => {
    writePhaxJson({
      ...baseConfig,
      beforeGate: [],
      gateProfiles: {
        default: {
          protectedPaths: [],
          beforeGate: [],
          steps: [logStep("pnpm test"), logStep("pnpm run test")],
        },
        fast: { protectedPaths: [], beforeGate: [], steps: [logStep("pnpm test")] },
      },
    });
    expect(Result.isSuccess(loadConfig(repoDir, userHome()))).toBe(true);
  });
});

const PUSH_REFUSAL = 'brief.push must be "findings" or "findings-and-rules"';

describe("loadConfig brief.push", () => {
  it.each([
    ["no push", { command: "node ./brief.mjs" }],
    ["push rules", { command: "node ./brief.mjs", push: "rules" }],
  ])(
    "refuses a phax.json brief with %s, naming the file, brief.push and both values",
    (_n, brief) => {
      writePhaxJson({ ...baseConfig, brief });
      const result = loadConfig(repoDir, userHome());
      expect(Result.isFailure(result)).toBe(true);
      if (Result.isFailure(result)) {
        expect(result.failure).toBeInstanceOf(ConfigValidationError);
        expect(result.failure.message).toContain(join(repoDir, "phax.json"));
        expect(result.failure.message).toContain(PUSH_REFUSAL);
      }
    },
  );

  it("loads a brief that pushes findings", () => {
    writePhaxJson({ ...baseConfig, brief: { command: "node ./brief.mjs", push: "findings" } });
    const result = loadConfig(repoDir, userHome());
    expect(Result.isSuccess(result) && result.success.brief).toEqual({
      command: "node ./brief.mjs",
      push: "findings",
    });
  });
});

describe("loadConfig extractPlan resolution", () => {
  it("defaults to DEFAULT_EXTRACT_MODEL and low effort when no extractPlan config", () => {
    writePhaxJson(baseConfig);
    const result = loadConfig(repoDir, userHome());
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.extractPlanModel).toBe(DEFAULT_EXTRACT_MODEL);
      expect(result.success.extractPlanEffort).toBe("low");
    }
  });

  it("uses model from agent.extractPlan.model when set", () => {
    writePhaxJson({
      ...baseConfig,
      agent: {
        extractPlan: { model: "claude-sonnet-4-6" },
      },
    });
    const result = loadConfig(repoDir, userHome());
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.extractPlanModel).toBe("claude-sonnet-4-6");
      expect(result.success.extractPlanEffort).toBe("low");
    }
  });

  it("uses effort from agent.extractPlan.effort when set", () => {
    writePhaxJson({
      ...baseConfig,
      agent: {
        extractPlan: { effort: "medium" },
      },
    });
    const result = loadConfig(repoDir, userHome());
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.extractPlanModel).toBe(DEFAULT_EXTRACT_MODEL);
      expect(result.success.extractPlanEffort).toBe("medium");
    }
  });

  it("uses both model and effort from agent.extractPlan when both set", () => {
    writePhaxJson({
      ...baseConfig,
      agent: {
        extractPlan: { model: "claude-opus-4-7", effort: "high" },
      },
    });
    const result = loadConfig(repoDir, userHome());
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.extractPlanModel).toBe("claude-opus-4-7");
      expect(result.success.extractPlanEffort).toBe("high");
    }
  });

  it("rejects agent.extractPlan with an invalid effort value", () => {
    writePhaxJson({
      ...baseConfig,
      agent: {
        extractPlan: { effort: "extreme" },
      },
    });
    const result = loadConfig(repoDir, userHome());
    expect(Result.isFailure(result)).toBe(true);
  });
});

describe("loadConfig fileReconciliation resolution", () => {
  it("defaults fileReconciliationMode to report_only when not set", () => {
    writePhaxJson(baseConfig);
    const result = loadConfig(repoDir, userHome());
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.fileReconciliationMode).toBe("report_only");
    }
  });

  it("resolves fileReconciliationMode to warn when configured", () => {
    writePhaxJson({ ...baseConfig, fileReconciliation: { mode: "warn" } });
    const result = loadConfig(repoDir, userHome());
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.fileReconciliationMode).toBe("warn");
    }
  });

  it("resolves fileReconciliationMode to report_only when explicitly set", () => {
    writePhaxJson({ ...baseConfig, fileReconciliation: { mode: "report_only" } });
    const result = loadConfig(repoDir, userHome());
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.fileReconciliationMode).toBe("report_only");
    }
  });
});

describe("describeConfigSources", () => {
  it("returns undefined when no phax.json exists", () => {
    const result = describeConfigSources(repoDir, userHome());
    expect(result).toBeUndefined();
  });

  it("returns project path with undefined overlays when no overlays exist", () => {
    writePhaxJson(baseConfig);
    const result = describeConfigSources(repoDir, userHome());
    expect(result).toBeDefined();
    if (result) {
      expect(result.project).toBe(join(repoDir, "phax.json"));
      expect(result.localOverlay).toBeUndefined();
      // globalOverlay may or may not exist depending on the test machine; we just check it's string or undefined
      expect(typeof result.globalOverlay === "string" || result.globalOverlay === undefined).toBe(
        true,
      );
    }
  });

  it("sets localOverlay when phax.local.json exists", () => {
    writePhaxJson(baseConfig);
    const localPath = join(repoDir, "phax.local.json");
    writeFileSync(localPath, JSON.stringify(stampedOverlay({})));
    const result = describeConfigSources(repoDir, userHome());
    expect(result).toBeDefined();
    if (result) {
      expect(result.localOverlay).toBe(localPath);
    }
  });

  it("returns undefined when not inside a git repo", () => {
    const nonRepo = mkdtempSync(join(tmpdir(), "phax-no-git-"));
    try {
      const result = describeConfigSources(nonRepo, userHome());
      expect(result).toBeUndefined();
    } finally {
      rmSync(nonRepo, { recursive: true, force: true });
    }
  });
});

describe("loadConfig security resolution", () => {
  it("defaults security profile to secure when no security block", () => {
    writePhaxJson(baseConfig);
    const result = loadConfig(repoDir, userHome());
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.security.profile).toBe("secure");
    }
  });

  it("uses the profile from the security block when set", () => {
    writePhaxJson({ ...baseConfig, security: { profile: "secure" } });
    const result = loadConfig(repoDir, userHome());
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.security.profile).toBe("secure");
    }
  });

  it("defaults network profile to provider-only and mcp mode to disabled", () => {
    writePhaxJson(baseConfig);
    const result = loadConfig(repoDir, userHome());
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.security.network.profile).toBe("provider-only");
      expect(result.success.security.mcp.mode).toBe("disabled");
    }
  });

  it("defaults all allow-lists to empty arrays", () => {
    writePhaxJson(baseConfig);
    const result = loadConfig(repoDir, userHome());
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.security.filesystem.allowRead).toEqual([]);
      expect(result.success.security.filesystem.allowWrite).toEqual([]);
      expect(result.success.security.mcp.allow).toEqual([]);
    }
  });

  it("resolves relative filesystem allowWrite paths against gitRoot", () => {
    writePhaxJson({
      ...baseConfig,
      security: { filesystem: { allowWrite: ["relative/path"] } },
    });
    const result = loadConfig(repoDir, userHome());
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      const write = result.success.security.filesystem.allowWrite;
      // Use realpathSync to resolve macOS /tmp → /private/tmp symlink
      const realRepoDir = realpathSync(repoDir);
      expect(write.length).toBe(1);
      expect(write[0]).toBe(`${realRepoDir}/relative/path`);
    }
  });

  it("rejects an unknown security profile value", () => {
    writePhaxJson({ ...baseConfig, security: { profile: "super-safe" } });
    const result = loadConfig(repoDir, userHome());
    expect(Result.isFailure(result)).toBe(true);
  });
});

describe("loadConfig codeReview defaults", () => {
  it("defaults DEFAULT_CODE_REVIEW_MODEL and DEFAULT_EXTRACT_MODEL to their catalog-pinned ids", () => {
    expect(DEFAULT_CODE_REVIEW_MODEL).toBe("claude-opus-5-6");
    expect(DEFAULT_EXTRACT_MODEL).toBe("claude-haiku-5-5");
    expect(entryFor(DEFAULT_CODE_REVIEW_MODEL, DEFAULT_PROVIDER_CONFIG)).toBeDefined();
    expect(entryFor(DEFAULT_EXTRACT_MODEL, DEFAULT_PROVIDER_CONFIG)).toBeDefined();
    expect(effortsFor(DEFAULT_EXTRACT_MODEL, DEFAULT_PROVIDER_CONFIG)).toContain("low");
  });

  it("resolves codeReview to DEFAULT_CODE_REVIEW_MODEL and high effort when no review.code block", () => {
    writePhaxJson(baseConfig);
    const result = loadConfig(repoDir, userHome());
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.codeReview.model).toBe(DEFAULT_CODE_REVIEW_MODEL);
      expect(result.success.codeReview.effort).toBe("high");
    }
  });

  it("honors review.code.model when set", () => {
    writePhaxJson({ ...baseConfig, review: { code: { model: "claude-sonnet-4-6" } } });
    const result = loadConfig(repoDir, userHome());
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.codeReview.model).toBe("claude-sonnet-4-6");
      expect(result.success.codeReview.effort).toBe("high");
    }
  });

  it("honors review.code.effort when set", () => {
    writePhaxJson({ ...baseConfig, review: { code: { effort: "medium" } } });
    const result = loadConfig(repoDir, userHome());
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.codeReview.model).toBe(DEFAULT_CODE_REVIEW_MODEL);
      expect(result.success.codeReview.effort).toBe("medium");
    }
  });

  it("keeps review.code.enabled from phax.json when phax.local.json exists", () => {
    writePhaxJson({ ...baseConfig, review: { code: { enabled: true } } });
    writeFileSync(
      join(repoDir, "phax.local.json"),
      JSON.stringify(stampedOverlay({ publish: { auto: false } })),
    );
    const result = loadConfig(repoDir, userHome());
    expect(Result.isSuccess(result) && result.success.codeReview.enabled).toBe(true);
  });

  it("takes review.code.enabled from phax.local.json alone", () => {
    writePhaxJson(baseConfig);
    writeFileSync(
      join(repoDir, "phax.local.json"),
      JSON.stringify(stampedOverlay({ review: { code: { enabled: true } } })),
    );
    const result = loadConfig(repoDir, userHome());
    expect(Result.isSuccess(result) && result.success.codeReview.enabled).toBe(true);
  });
});

describe("loadConfig authoring defaults", () => {
  it("resolves authoring.spec and authoring.plan to catalog defaults when no authoring block", () => {
    writePhaxJson(baseConfig);
    const result = loadConfig(repoDir, userHome());
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.authoring.spec.model).toBe(DEFAULT_AUTHORING_MODEL);
      expect(result.success.authoring.spec.effort).toBe(DEFAULT_AUTHORING_EFFORT);
      expect(result.success.authoring.plan.model).toBe(DEFAULT_AUTHORING_MODEL);
      expect(result.success.authoring.plan.effort).toBe(DEFAULT_AUTHORING_EFFORT);
    }
  });

  it("honors authoring.spec.model while keeping the effort default", () => {
    writePhaxJson({ ...baseConfig, authoring: { spec: { model: "claude-sonnet-5" } } });
    const result = loadConfig(repoDir, userHome());
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.authoring.spec.model).toBe("claude-sonnet-5");
      expect(result.success.authoring.spec.effort).toBe(DEFAULT_AUTHORING_EFFORT);
      expect(result.success.authoring.plan.model).toBe(DEFAULT_AUTHORING_MODEL);
    }
  });

  it("honors authoring.plan.effort independently of authoring.spec", () => {
    writePhaxJson({ ...baseConfig, authoring: { plan: { effort: "medium" } } });
    const result = loadConfig(repoDir, userHome());
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.authoring.plan.effort).toBe("medium");
      expect(result.success.authoring.plan.model).toBe(DEFAULT_AUTHORING_MODEL);
      expect(result.success.authoring.spec.effort).toBe(DEFAULT_AUTHORING_EFFORT);
    }
  });
});

function loadFailure(cwd: string): ConfigValidationError {
  const result = loadConfig(cwd, userHome());
  if (Result.isSuccess(result)) throw new Error("expected loadConfig to refuse the config");
  return result.failure;
}

// phax.json `protectedPaths`: the files whose change is the operator's decision.
describe("loadConfig protectedPaths", () => {
  /** The list a run under the `fast` profile protects, as loaded from `cwd`. */
  const fastList = (cwd: string) => {
    const result = loadConfig(cwd, userHome());
    if (Result.isFailure(result)) throw new Error(result.failure.message);
    const { protection } = result.success;
    return protection === undefined ? undefined : effectiveProtectedList(protection, "fast");
  };

  it("resolves no list for a project that declares none", () => {
    writePhaxJson(baseConfig);
    expect(fastList(repoDir)).toBeNull();
  });

  it("resolves the declared globs, then the loaded phax.json by its repo-relative path", () => {
    writePhaxJson({ ...baseConfig, protectedPaths: ["**/steme.baseline.json", "docs/*.md"] });
    expect(fastList(repoDir)).toEqual([
      { glob: "**/steme.baseline.json", entry: "protectedPaths[0]", origin: "global" },
      { glob: "docs/*.md", entry: "protectedPaths[1]", origin: "global" },
      { glob: "phax.json", entry: "phax.json", origin: "config" },
    ]);
  });

  it("does not repeat phax.json when a declared glob is exactly its path", () => {
    writePhaxJson({ ...baseConfig, protectedPaths: ["phax.json"] });
    expect(fastList(repoDir)).toEqual([
      { glob: "phax.json", entry: "protectedPaths[0]", origin: "global" },
    ]);
  });

  it("names a phax.json found below the git root by that path, not by a root phax.json", () => {
    mkdirSync(join(repoDir, "pkg"));
    writeFileSync(
      join(repoDir, "pkg", "phax.json"),
      JSON.stringify({ ...baseConfig, protectedPaths: ["**/steme.baseline.json"] }),
    );
    expect(fastList(join(repoDir, "pkg"))).toEqual([
      { glob: "**/steme.baseline.json", entry: "protectedPaths[0]", origin: "global" },
      { glob: "pkg/phax.json", entry: "pkg/phax.json", origin: "config" },
    ]);
  });

  it("keeps phax.json's own declarations when an overlay replaces the profile", () => {
    const writer = {
      id: "prune-debt",
      command: "node tools/prune-debt.mjs",
      protectedWrites: ["debt-baseline.json"],
      runsFrom: ["tools/prune-debt.mjs"],
    };
    writePhaxJson({
      ...baseConfig,
      beforeGate: [{ id: "fmt", command: "pnpm format" }],
      gateProfiles: {
        fast: { ...baseConfig.gateProfiles.fast, beforeGate: [writer] },
      },
    });
    writeFileSync(
      join(repoDir, "phax.local.json"),
      JSON.stringify({
        $schema: currentSchemaUrl("phax-user-overlay"),
        gateProfiles: { fast: baseConfig.gateProfiles.fast },
      }),
    );
    const result = loadConfig(repoDir, userHome());
    if (Result.isFailure(result)) throw new Error(result.failure.message);
    expect(result.success.raw.gateProfiles["fast"]?.beforeGate).toEqual([]);
    expect(result.success.beforeGate).toEqual([{ id: "fmt", command: "pnpm format" }]);
    expect(result.success.protection).toEqual({
      configPath: "phax.json",
      global: null,
      beforeGate: [{ id: "fmt", command: "pnpm format" }],
      profiles: { fast: { protectedPaths: [], beforeGate: [writer] } },
    });
  });

  it.each([
    ["an empty list", [], "protectedPaths: a non-empty list of globs is required"],
    ["a string", "phax.json", "protectedPaths: a non-empty list of globs is required"],
    [
      "a .. segment",
      ["a.json", "../shared/allow.json"],
      'protectedPaths[1]: "../shared/allow.json" has a .. segment',
    ],
    ["a leading /", ["/abs/x.json"], 'protectedPaths[0]: "/abs/x.json" starts with /'],
    ["braces", ["{a,b}.json"], 'protectedPaths[0]: "{a,b}.json" uses braces'],
    ["a non-string entry", ["a.json", 3], "protectedPaths[1]: a glob string is required"],
  ])(
    "refuses %s, naming the entry and the rule, at the phax.json path",
    (_name, value, message) => {
      writePhaxJson({ ...baseConfig, protectedPaths: value });
      const error = loadFailure(repoDir);
      expect(error.message).toBe(message);
      expect(error.path).toBe(join(repoDir, "phax.json"));
    },
  );

  it("refuses a glob inside a submodule .gitmodules declares", () => {
    writeFileSync(
      join(repoDir, ".gitmodules"),
      '[submodule "lint-rules"]\n\tpath = vendor/lint-rules\n\turl = https://example.test/lint-rules.git\n',
    );
    writePhaxJson({
      ...baseConfig,
      protectedPaths: ["**/steme.baseline.json", "vendor/lint-rules/**"],
    });
    const error = loadFailure(repoDir);
    expect(error.message).toBe(
      'protectedPaths[1]: "vendor/lint-rules/**" is inside the submodule vendor/lint-rules',
    );
    expect(error.path).toBe(join(repoDir, "phax.json"));
  });

  it("refuses a literal entry naming a directory on disk", () => {
    mkdirSync(join(repoDir, "vendor", "rules"), { recursive: true });
    writePhaxJson({ ...baseConfig, protectedPaths: ["**/steme.baseline.json", "vendor/rules"] });
    const error = loadFailure(repoDir);
    expect(error.message).toBe(
      'protectedPaths[1]: "vendor/rules" is a directory; protect its files with "vendor/rules/**"',
    );
    expect(error.path).toBe(join(repoDir, "phax.json"));
  });

  it("refuses a literal entry naming a directory in HEAD, absent from disk", () => {
    const restoreGit = isolateGit();
    try {
      mkdirSync(join(repoDir, "vendor", "rules"), { recursive: true });
      writeFileSync(join(repoDir, "vendor", "rules", "a.json"), "{}\n");
      const git = (...args: string[]): void => {
        boundedOutput("git", args, { cwd: repoDir, boundMs: GIT_BOUND_MS });
      };
      git("add", "-A");
      git("-c", "user.name=Ada", "-c", "user.email=ada@example.test", "commit", "-qm", "rules");
      rmSync(join(repoDir, "vendor"), { recursive: true, force: true });
      writePhaxJson({ ...baseConfig, protectedPaths: ["vendor/rules"] });
      expect(loadFailure(repoDir).message).toBe(
        'protectedPaths[0]: "vendor/rules" is a directory; protect its files with "vendor/rules/**"',
      );
    } finally {
      restoreGit();
    }
  });

  it("accepts a literal file path and a glob over a directory", () => {
    mkdirSync(join(repoDir, "vendor", "rules"), { recursive: true });
    writeFileSync(join(repoDir, "vendor", "rules", "a.json"), "{}\n");
    writePhaxJson({
      ...baseConfig,
      protectedPaths: ["vendor/rules/a.json", "vendor/rules/**", "vendor/rule?", "absent/dir"],
    });
    expect(Result.isSuccess(loadConfig(repoDir, userHome()))).toBe(true);
  });

  it("accepts globs outside every submodule", () => {
    writeFileSync(join(repoDir, ".gitmodules"), '[submodule "a"]\n\tpath = vendor/lint-rules\n');
    writePhaxJson({ ...baseConfig, protectedPaths: ["vendor/other/**", "**/lint-rules.json"] });
    expect(Result.isSuccess(loadConfig(repoDir, userHome()))).toBe(true);
  });

  it("refuses protectedPaths in phax.local.json, naming the overlay file", () => {
    writePhaxJson(baseConfig);
    writeFileSync(
      join(repoDir, "phax.local.json"),
      JSON.stringify({
        $schema: currentSchemaUrl("phax-user-overlay"),
        protectedPaths: ["a.json"],
      }),
    );
    const error = loadFailure(repoDir);
    expect(error.message).toBe('"protectedPaths" is accepted only in phax.json');
    expect(error.path).toBe(join(repoDir, "phax.local.json"));
  });

  it("refuses protectedPaths in ~/.phax/config.json, naming the overlay file", () => {
    writePhaxJson(baseConfig);
    const overlay = join(home.home, ".phax", "config.json");
    writeFileSync(
      overlay,
      JSON.stringify({
        $schema: currentSchemaUrl("phax-user-overlay"),
        protectedPaths: ["a.json"],
      }),
    );
    const error = loadFailure(repoDir);
    expect(error.message).toBe('"protectedPaths" is accepted only in phax.json');
    expect(error.path).toBe(overlay);
  });
});

// ac-older-refused: each layer's stamp is classified through the bridge before any other check;
// every layer in the 0.47 shape is gathered into one refusal naming `phax schema upgrade`.
describe("loadConfig refuses layers in the 0.47 shape before any other check", () => {
  const { $schema: _stamp, ...unstamped } = baseConfig;
  const olderPhaxJson = { $schema: "./phax.schema.json", version: 1, ...unstamped };
  const [major = 0, minor = 0] = PHAX_RELEASE.split(".").map(Number);
  const newer = `${String(major)}.${String(minor + 1)}.0`;

  function globalOverlayPath(): string {
    return join(home.home, ".phax", "config.json");
  }

  it("names all three layers in one refusal", () => {
    writePhaxJson(olderPhaxJson);
    writeFileSync(
      join(repoDir, "phax.local.json"),
      JSON.stringify({ agent: { maxFixAttempts: 2 } }),
    );
    writeFileSync(globalOverlayPath(), JSON.stringify({ agent: { maxFixAttempts: 3 } }));

    const error = loadFailure(repoDir);
    expect(error).toBeInstanceOf(OlderConfigLayersError);
    const paths = [
      join(repoDir, "phax.json"),
      join(repoDir, "phax.local.json"),
      globalOverlayPath(),
    ];
    expect(error instanceof OlderConfigLayersError ? error.layers : []).toEqual([
      {
        path: paths[0],
        reason: '"version": 1, and $schema "./phax.schema.json" names no published format',
      },
      { path: paths[1], reason: "no $schema" },
      { path: paths[2], reason: "no $schema" },
    ]);
    for (const path of paths) expect(error.message).toContain(path);
    expect(error.message).toContain("phax schema upgrade");
  });

  it("names only the layers in the 0.47 shape", () => {
    const { $schema: _local, ...withoutSchema } = olderPhaxJson;
    writePhaxJson(withoutSchema);
    writeFileSync(globalOverlayPath(), JSON.stringify(stampedOverlay({})));

    const error = loadFailure(repoDir);
    expect(error instanceof OlderConfigLayersError ? error.layers : []).toEqual([
      { path: join(repoDir, "phax.json"), reason: '"version": 1, and no $schema' },
    ]);
    expect(error.message).not.toContain(globalOverlayPath());
  });

  it("refuses a layer stamped newer than this phax, naming that file and saying to upgrade phax", () => {
    writePhaxJson(olderPhaxJson);
    const local = join(repoDir, "phax.local.json");
    writeFileSync(local, JSON.stringify({ $schema: schemaUrl("phax-user-overlay", newer) }));

    const error = loadFailure(repoDir);
    expect(error).not.toBeInstanceOf(OlderConfigLayersError);
    expect(error.path).toBe(local);
    expect(error.message).toContain("phax.local.json");
    expect(error.message).toContain(`${newer} is newer than this phax`);
    expect(error.message).toContain("upgrade phax");
  });

  it("refuses a 0.47 phax.json carrying oracles for its shape, not for oracles", () => {
    const oracles = { oracles: { command: "./acceptance.sh" } };
    writePhaxJson({ ...olderPhaxJson, ...oracles });
    const older = loadFailure(repoDir);
    expect(older).toBeInstanceOf(OlderConfigLayersError);
    expect(older.message).not.toContain("oracles");

    // The same layer stamped: the oracles refusal, which the older-shape one ran ahead of.
    writePhaxJson({ ...baseConfig, ...oracles });
    const stamped = loadFailure(repoDir);
    expect(stamped).not.toBeInstanceOf(OlderConfigLayersError);
    expect(stamped.message).toContain("`oracles` is no longer read");
  });
});

// phax.json `do`: how phax do bounds a task, kept as written in the resolved configuration.
describe("loadConfig do.maxFiles", () => {
  function loadedRaw(): ResolvedConfig["raw"] {
    const result = loadConfig(repoDir, userHome());
    if (Result.isFailure(result)) throw new Error(result.failure.message);
    return result.success.raw;
  }

  it("keeps do.maxFiles as phax.json declares it", () => {
    writePhaxJson({ ...baseConfig, do: { maxFiles: 3 } });
    expect(loadedRaw().do?.maxFiles).toBe(3);
  });

  it("keeps do.maxFiles when a user overlay is loaded too", () => {
    writePhaxJson({ ...baseConfig, do: { maxFiles: 3 } });
    writeFileSync(
      join(repoDir, "phax.local.json"),
      JSON.stringify(stampedOverlay({ agent: { maxFixAttempts: 2 } })),
    );
    const raw = loadedRaw();
    expect(raw.do).toEqual({ maxFiles: 3 });
    expect(raw.agent?.maxFixAttempts).toBe(2);
  });

  it("resolves with no do key when phax.json declares none", () => {
    writePhaxJson(baseConfig);
    expect(Object.hasOwn(loadedRaw(), "do")).toBe(false);
  });

  it("loads a phax.json stamped 0.48.0 as the same file at the current stamp", () => {
    writePhaxJson({ ...baseConfig, $schema: schemaUrl("phax-config", "0.48.0") });
    const frozen = loadConfig(repoDir, userHome());
    writePhaxJson(baseConfig);
    expect(frozen).toEqual(loadConfig(repoDir, userHome()));
    expect(Result.isSuccess(frozen)).toBe(true);
  });

  it("refuses do in a user overlay as an unknown key", () => {
    writePhaxJson(baseConfig);
    writeFileSync(
      join(repoDir, "phax.local.json"),
      JSON.stringify({ $schema: currentSchemaUrl("phax-user-overlay"), do: { maxFiles: 3 } }),
    );
    expect(loadFailure(repoDir).message).toContain("do: is unexpected");
  });
});

// phax.json `finishes`: the project's finishes, kept as written in the resolved configuration's
// raw value; a finish holding a key other than its three settings, or none, is refused before the
// decode, naming the finish and the key.
describe("loadConfig finishes", () => {
  const finishes = {
    light: { complianceReview: false, codeReview: false, publish: "none" },
    full: { codeReview: true, publish: "pull-request" },
  };

  function loadedRaw(): ResolvedConfig["raw"] {
    const result = loadConfig(repoDir, userHome());
    if (Result.isFailure(result)) throw new Error(result.failure.message);
    return result.success.raw;
  }

  it("keeps finishes as phax.json declares them", () => {
    writePhaxJson({ ...baseConfig, finishes });
    expect(loadedRaw().finishes).toEqual(finishes);
  });

  it("keeps finishes when a user overlay is loaded too", () => {
    writePhaxJson({ ...baseConfig, finishes });
    writeFileSync(
      join(repoDir, "phax.local.json"),
      JSON.stringify(stampedOverlay({ agent: { maxFixAttempts: 2 } })),
    );
    const raw = loadedRaw();
    expect(raw.finishes).toEqual(finishes);
    expect(raw.agent?.maxFixAttempts).toBe(2);
  });

  it("resolves with no finishes key when phax.json declares none", () => {
    writePhaxJson(baseConfig);
    expect(Object.hasOwn(loadedRaw(), "finishes")).toBe(false);
  });

  it.each([
    ["gate", { gate: "quick" }, 'finishes.light: "gate" is not a finish setting'],
    [
      "protectedPaths",
      { codeReview: false, protectedPaths: ["a.json"] },
      'finishes.light: "protectedPaths" is not a finish setting',
    ],
    [
      "security",
      { security: { profile: "unsafe" } },
      'finishes.light: "security" is not a finish setting',
    ],
    [
      "agentCommands",
      { publish: "none", agentCommands: ["curl"] },
      'finishes.light: "agentCommands" is not a finish setting',
    ],
  ])("refuses a finish holding %s, naming the finish and the key", (_key, finish, problem) => {
    writePhaxJson({ ...baseConfig, finishes: { light: finish } });
    const error = loadFailure(repoDir);
    expect(error).toBeInstanceOf(ConfigValidationError);
    expect(error.message).toBe(
      `${problem}; a finish sets only complianceReview, codeReview and publish`,
    );
    expect(error.path).toBe(join(repoDir, "phax.json"));
  });

  it("refuses a finish that sets nothing, naming the finish", () => {
    writePhaxJson({ ...baseConfig, finishes: { empty: {} } });
    const error = loadFailure(repoDir);
    expect(error).toBeInstanceOf(ConfigValidationError);
    expect(error.message).toBe(
      "finishes.empty sets nothing; a finish sets complianceReview, codeReview or publish",
    );
  });

  it("leaves a wrong value type to the decode", () => {
    writePhaxJson({ ...baseConfig, finishes: { light: { publish: "merge" } } });
    expect(loadFailure(repoDir).message).toContain("finishes.light.publish:");
  });

  it("refuses finishes in phax.local.json, naming the overlay file", () => {
    writePhaxJson(baseConfig);
    const local = join(repoDir, "phax.local.json");
    writeFileSync(
      local,
      JSON.stringify({ $schema: currentSchemaUrl("phax-user-overlay"), finishes }),
    );
    const error = loadFailure(repoDir);
    expect(error.message).toBe(`${local}: "finishes" is accepted only in phax.json`);
    expect(error.path).toBe(local);
  });

  it("refuses finishes in a phax.json stamped 0.51.0, naming phax schema upgrade", () => {
    writePhaxJson({ ...baseConfig, $schema: schemaUrl("phax-config", "0.51.0"), finishes });
    const error = loadFailure(repoDir);
    expect(error).toBeInstanceOf(OlderStampConfigError);
    expect(error.message).toContain("`finishes`");
    expect(error.message).toContain("phax schema upgrade");
  });

  it("loads a phax.json stamped 0.51.0 as the same file at the current stamp", () => {
    writePhaxJson({ ...baseConfig, $schema: schemaUrl("phax-config", "0.51.0") });
    const frozen = loadConfig(repoDir, userHome());
    writePhaxJson(baseConfig);
    expect(frozen).toEqual(loadConfig(repoDir, userHome()));
    expect(Result.isSuccess(frozen)).toBe(true);
  });
});

// The state root, weakest first: the built-in ~/.phax, then PHAX_HOME when set, then an explicit
// state.root in any layer, read as written with `~` as the user's home.
describe("loadConfig phax home: state root and global layer", () => {
  const { state: _state, ...noStateConfig } = baseConfig;
  let movedHome: string;

  beforeEach(() => {
    movedHome = mkdtempSync(join(tmpdir(), "phax-moved-home-"));
  });

  afterEach(() => {
    rmSync(movedHome, { recursive: true, force: true });
  });

  /** The home a call uses: PHAX_HOME naming the moved home, or the default one. */
  function homeOf(phaxHome: boolean): UsableHome {
    return phaxHome ? checkedHome(phaxHomeOf({ PHAX_HOME: movedHome }, home.home)) : userHome();
  }

  function loaded(phaxHome = false): ResolvedConfig {
    const result = loadConfig(repoDir, homeOf(phaxHome));
    if (Result.isFailure(result)) throw new Error(result.failure.message);
    return result.success;
  }

  type Layer = "project" | "local" | "global";
  function writeStateRoot(layer: Layer, root: string, phaxHome: boolean): void {
    const state = { state: { root } };
    if (layer === "project") writePhaxJson({ ...noStateConfig, ...state });
    if (layer === "local") {
      writeFileSync(join(repoDir, "phax.local.json"), JSON.stringify(stampedOverlay(state)));
    }
    if (layer === "global") {
      writeFileSync(
        join(homeOf(phaxHome).path, "config.json"),
        JSON.stringify(stampedOverlay(state)),
      );
    }
  }

  it.each([
    { phaxHome: false, explicit: undefined, expected: () => join(home.home, ".phax") },
    { phaxHome: true, explicit: undefined, expected: () => movedHome },
    ...(["project", "local", "global"] as const).flatMap((layer) => [
      { phaxHome: false, explicit: layer, expected: () => join(home.home, "elsewhere") },
      { phaxHome: true, explicit: layer, expected: () => join(home.home, "elsewhere") },
    ]),
  ])(
    "PHAX_HOME set: $phaxHome, explicit state.root in: $explicit",
    ({ phaxHome, explicit, expected }) => {
      writePhaxJson(noStateConfig);
      if (explicit !== undefined) writeStateRoot(explicit, "~/elsewhere", phaxHome);
      expect(loaded(phaxHome).stateRoot).toBe(expected());
    },
  );

  it("keeps an explicit absolute state.root as written under PHAX_HOME", () => {
    writePhaxJson({ ...noStateConfig, state: { root: "/pinned/state" } });
    expect(loaded(true).stateRoot).toBe("/pinned/state");
  });

  it("derives the run folder under $PHAX_HOME/runs/ when no layer names state.root", () => {
    writePhaxJson(noStateConfig);
    const config = loaded(true);
    const runFolder = join(config.stateRoot, "runs", runKey(config.namespace, "my-run"));
    expect(runFolder.startsWith(join(movedHome, "runs") + "/")).toBe(true);
  });

  it("applies PHAX_HOME/config.json and not ~/.phax/config.json, and reports it as the global source", () => {
    writePhaxJson(noStateConfig);
    const movedGlobal = join(movedHome, "config.json");
    writeFileSync(movedGlobal, JSON.stringify(stampedOverlay({ agent: { maxFixAttempts: 3 } })));
    writeFileSync(
      join(home.home, ".phax", "config.json"),
      JSON.stringify(stampedOverlay({ agent: { maxFixAttempts: 5 } })),
    );

    expect(loaded(true).maxFixAttempts).toBe(3);
    expect(describeConfigSources(repoDir, homeOf(true))?.globalOverlay).toBe(movedGlobal);
  });

  it("reports ~/.phax/config.json as the global source when PHAX_HOME is unset", () => {
    writePhaxJson(noStateConfig);
    const defaultGlobal = join(home.home, ".phax", "config.json");
    writeFileSync(defaultGlobal, JSON.stringify(stampedOverlay({ agent: { maxFixAttempts: 5 } })));

    expect(loaded().maxFixAttempts).toBe(5);
    expect(describeConfigSources(repoDir, userHome())?.globalOverlay).toBe(defaultGlobal);
  });
});

describe("resolveAuthoringSelection", () => {
  const configured = { model: "configured-model", effort: "medium" as const };

  it("prefers the flag over the configured value for model and effort independently", () => {
    expect(resolveAuthoringSelection({ flagModel: "flag-model", configured })).toEqual({
      model: "flag-model",
      effort: "medium",
    });
    expect(resolveAuthoringSelection({ flagEffort: "high", configured })).toEqual({
      model: "configured-model",
      effort: "high",
    });
  });

  it("falls back to the configured value when no flag is given", () => {
    expect(resolveAuthoringSelection({ configured })).toEqual(configured);
  });
});
