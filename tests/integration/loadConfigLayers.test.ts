import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { Result } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../../src/app/loadConfig.js";
import { phaxHomeOf } from "../../src/app/phaxHome.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import { checkedHome } from "../helpers/testHome.js";

let repoDir: string;
let tempHome: string;
let originalHome: string | undefined;

const baseConfig = {
  name: "test",
  beforeGate: [],
  gateProfiles: {
    fast: {
      protectedPaths: [],
      beforeGate: [],
      steps: [{ command: "pnpm test", surface: "local", firing: "every-phase" }],
    },
  },
};

beforeEach(() => {
  repoDir = mkdtempSync(join(tmpdir(), "phax-layers-test-"));
  boundedOutput("git", ["init"], { boundMs: GIT_BOUND_MS, cwd: repoDir });
  tempHome = mkdtempSync(join(tmpdir(), "phax-layers-home-"));
  originalHome = process.env["HOME"];
  process.env["HOME"] = tempHome;
});

afterEach(() => {
  if (originalHome === undefined) {
    delete process.env["HOME"];
  } else {
    process.env["HOME"] = originalHome;
  }
  rmSync(repoDir, { recursive: true, force: true });
  rmSync(tempHome, { recursive: true, force: true });
});

// Each layer is written stamped: `$schema` first, at its format's current stamp.
function writeProjectConfig(config: object): void {
  writeFileSync(
    join(repoDir, "phax.json"),
    JSON.stringify({ $schema: currentSchemaUrl("phax-config"), ...config }),
  );
}

function writeGlobalUserConfig(config: object): void {
  mkdirSync(join(tempHome, ".phax"), { recursive: true });
  writeFileSync(
    join(tempHome, ".phax", "config.json"),
    JSON.stringify({ $schema: currentSchemaUrl("phax-user-overlay"), ...config }),
  );
}

function writeLocalUserConfig(config: object): void {
  writeFileSync(
    join(repoDir, "phax.local.json"),
    JSON.stringify({ $schema: currentSchemaUrl("phax-user-overlay"), ...config }),
  );
}

describe("loadConfig with no user config files", () => {
  it("loads project config when neither user file exists", () => {
    writeProjectConfig(baseConfig);
    const result = loadConfig(repoDir, checkedHome(phaxHomeOf({}, tempHome)));
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.maxFixAttempts).toBe(1);
      expect(result.success.namespace).toBe("test");
    }
  });

  it("defaults stateRoot to tempHome/.phax when no layer sets it", () => {
    writeProjectConfig(baseConfig);
    const result = loadConfig(repoDir, checkedHome(phaxHomeOf({}, tempHome)));
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.stateRoot).toBe(join(tempHome, ".phax"));
    }
  });
});

describe("loadConfig phax.local.json scalar override", () => {
  it("overrides maxFixAttempts from project config", () => {
    writeProjectConfig({ ...baseConfig, agent: { maxFixAttempts: 2 } });
    writeLocalUserConfig({ agent: { maxFixAttempts: 5 } });
    const result = loadConfig(repoDir, checkedHome(phaxHomeOf({}, tempHome)));
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.maxFixAttempts).toBe(5);
    }
  });

  it("overrides fileReconciliationMode from project config", () => {
    writeProjectConfig({ ...baseConfig, fileReconciliation: { mode: "report_only" } });
    writeLocalUserConfig({ fileReconciliation: { mode: "warn" } });
    const result = loadConfig(repoDir, checkedHome(phaxHomeOf({}, tempHome)));
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.fileReconciliationMode).toBe("warn");
    }
  });

  it("overrides state.root, changing stateRoot", () => {
    writeProjectConfig(baseConfig);
    writeLocalUserConfig({ state: { root: "~/custom-root" } });
    const result = loadConfig(repoDir, checkedHome(phaxHomeOf({}, tempHome)));
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.stateRoot).toBe(join(tempHome, "custom-root"));
    }
  });
});

describe("loadConfig ~/.phax/config.json scalar override", () => {
  it("overrides maxFixAttempts from project config", () => {
    writeProjectConfig({ ...baseConfig, agent: { maxFixAttempts: 2 } });
    writeGlobalUserConfig({ agent: { maxFixAttempts: 4 } });
    const result = loadConfig(repoDir, checkedHome(phaxHomeOf({}, tempHome)));
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.maxFixAttempts).toBe(4);
    }
  });

  it("local user beats global user for scalar override", () => {
    writeProjectConfig({ ...baseConfig, agent: { maxFixAttempts: 1 } });
    writeGlobalUserConfig({ agent: { maxFixAttempts: 3 } });
    writeLocalUserConfig({ agent: { maxFixAttempts: 7 } });
    const result = loadConfig(repoDir, checkedHome(phaxHomeOf({}, tempHome)));
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.maxFixAttempts).toBe(7);
    }
  });

  it("local user beats global user for state.root", () => {
    writeProjectConfig(baseConfig);
    writeGlobalUserConfig({ state: { root: "~/global-root" } });
    writeLocalUserConfig({ state: { root: "~/local-root" } });
    const result = loadConfig(repoDir, checkedHome(phaxHomeOf({}, tempHome)));
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.success.stateRoot).toBe(join(tempHome, "local-root"));
    }
  });
});

describe("loadConfig allowlist union across layers", () => {
  it("unions allowWrite paths from all three layers", () => {
    writeProjectConfig({
      ...baseConfig,
      security: { filesystem: { allowWrite: ["/tmp/project-path"] } },
    });
    writeGlobalUserConfig({ security: { filesystem: { allowWrite: ["/tmp/global-path"] } } });
    writeLocalUserConfig({ security: { filesystem: { allowWrite: ["/tmp/local-path"] } } });
    const result = loadConfig(repoDir, checkedHome(phaxHomeOf({}, tempHome)));
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      const paths = result.success.security.filesystem.allowWrite;
      expect(paths).toContain("/tmp/project-path");
      expect(paths).toContain("/tmp/global-path");
      expect(paths).toContain("/tmp/local-path");
    }
  });

  it("deduplicates paths that appear in multiple layers", () => {
    writeProjectConfig({
      ...baseConfig,
      security: { filesystem: { allowWrite: ["/tmp/shared"] } },
    });
    writeLocalUserConfig({ security: { filesystem: { allowWrite: ["/tmp/shared"] } } });
    const result = loadConfig(repoDir, checkedHome(phaxHomeOf({}, tempHome)));
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      const paths = result.success.security.filesystem.allowWrite;
      expect(paths.filter((p) => p === "/tmp/shared")).toHaveLength(1);
    }
  });

  it("project allowWrite is preserved when local user adds additional paths", () => {
    writeProjectConfig({
      ...baseConfig,
      security: { filesystem: { allowWrite: ["/tmp/project-path"] } },
    });
    writeLocalUserConfig({ security: { filesystem: { allowWrite: ["/tmp/extra-path"] } } });
    const result = loadConfig(repoDir, checkedHome(phaxHomeOf({}, tempHome)));
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      const paths = result.success.security.filesystem.allowWrite;
      expect(paths).toContain("/tmp/project-path");
      expect(paths).toContain("/tmp/extra-path");
    }
  });

  it("unions agentCommands across all three layers", () => {
    writeProjectConfig({
      ...baseConfig,
      security: { agentCommands: ["pnpm test"] },
    });
    writeGlobalUserConfig({ security: { agentCommands: ["make build"] } });
    writeLocalUserConfig({ security: { agentCommands: ["cargo check"] } });
    const result = loadConfig(repoDir, checkedHome(phaxHomeOf({}, tempHome)));
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      const cmds = result.success.security.agentCommands;
      expect(cmds).toContain("pnpm test");
      expect(cmds).toContain("make build");
      expect(cmds).toContain("cargo check");
    }
  });
});

describe("loadConfig assignments", () => {
  const assignments = [
    {
      kind: "part",
      part: "core-decide",
      model: "claude-opus-5-5",
      effort: { min: "medium", max: "high" },
    },
    {
      kind: "globs",
      globs: ["src/*/schemas/**"],
      model: "claude-sonnet-5-5",
      effort: { min: "medium", max: "high" },
    },
  ];

  it("resolves the bounds from phax.json, in order", () => {
    writeProjectConfig({ ...baseConfig, assignments });
    writeLocalUserConfig({ agent: { maxFixAttempts: 2 } });
    const result = loadConfig(repoDir, checkedHome(phaxHomeOf({}, tempHome)));
    expect(Result.isSuccess(result) && result.success.assignments).toEqual(assignments);
  });

  it("leaves assignments unset when phax.json declares none", () => {
    writeProjectConfig(baseConfig);
    const result = loadConfig(repoDir, checkedHome(phaxHomeOf({}, tempHome)));
    expect(Result.isSuccess(result) && result.success.assignments).toBeUndefined();
  });

  it.each([
    [
      "phax.local.json",
      () => writeLocalUserConfig({ assignments }),
      () => join(repoDir, "phax.local.json"),
    ],
    [
      "~/.phax/config.json",
      () => writeGlobalUserConfig({ assignments }),
      () => join(tempHome, ".phax", "config.json"),
    ],
  ])("refuses bounds declared in %s, naming the file", (_label, write, path) => {
    writeProjectConfig({ ...baseConfig, assignments });
    write();
    const result = loadConfig(repoDir, checkedHome(phaxHomeOf({}, tempHome)));
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure.message).toBe('"assignments" is accepted only in phax.json');
      expect(result.failure.path).toBe(path());
    }
  });

  it("refuses an overlay's bounds even when they are malformed", () => {
    writeProjectConfig(baseConfig);
    writeLocalUserConfig({ assignments: [] });
    const result = loadConfig(repoDir, checkedHome(phaxHomeOf({}, tempHome)));
    expect(Result.isFailure(result) && result.failure.message).toBe(
      '"assignments" is accepted only in phax.json',
    );
  });

  it("refuses a malformed bound in phax.json, naming the file and the bound", () => {
    writeProjectConfig({
      ...baseConfig,
      assignments: [assignments[0], { ...assignments[1], globs: [] }],
    });
    const result = loadConfig(repoDir, checkedHome(phaxHomeOf({}, tempHome)));
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure.path).toBe(join(repoDir, "phax.json"));
      expect(result.failure.message).toContain("  assignments[1].globs: must not be empty");
    }
  });
});

describe("loadConfig invalid user file error handling", () => {
  it("returns ConfigValidationError naming the global user file on invalid JSON", () => {
    writeProjectConfig(baseConfig);
    mkdirSync(join(tempHome, ".phax"), { recursive: true });
    writeFileSync(join(tempHome, ".phax", "config.json"), "{ invalid json }");
    const result = loadConfig(repoDir, checkedHome(phaxHomeOf({}, tempHome)));
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure.path).toBe(join(tempHome, ".phax", "config.json"));
    }
  });

  it("returns ConfigValidationError naming the local user file on invalid JSON", () => {
    writeProjectConfig(baseConfig);
    writeFileSync(join(repoDir, "phax.local.json"), "{ invalid json }");
    const result = loadConfig(repoDir, checkedHome(phaxHomeOf({}, tempHome)));
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure.path).toBe(join(repoDir, "phax.local.json"));
    }
  });

  it("returns ConfigValidationError naming the global user file when it carries an excess property", () => {
    writeProjectConfig(baseConfig);
    writeGlobalUserConfig({ version: 1 });
    const result = loadConfig(repoDir, checkedHome(phaxHomeOf({}, tempHome)));
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure.path).toBe(join(tempHome, ".phax", "config.json"));
    }
  });

  it("returns ConfigValidationError naming the local user file when it carries an excess property", () => {
    writeProjectConfig(baseConfig);
    writeLocalUserConfig({ name: "other" });
    const result = loadConfig(repoDir, checkedHome(phaxHomeOf({}, tempHome)));
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure.path).toBe(join(repoDir, "phax.local.json"));
    }
  });

  it("refuses a diagnostics gate step in phax.local.json, naming the step and both values", () => {
    writeProjectConfig(baseConfig);
    writeLocalUserConfig({
      gateProfiles: {
        fast: {
          protectedPaths: [],
          beforeGate: [],
          steps: [
            {
              command: "node ./audit.mjs",
              surface: "local",
              firing: "every-phase",
              output: "diagnostics",
            },
          ],
        },
      },
    });
    const result = loadConfig(repoDir, checkedHome(phaxHomeOf({}, tempHome)));
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure.path).toBe(join(repoDir, "phax.local.json"));
      expect(result.failure.message).toContain(
        'gate step "node ./audit.mjs": output must be "log" or "gate-report"',
      );
    }
  });

  it("refuses a gate profile that lists one command twice only once phax.local.json is merged", () => {
    writeProjectConfig(baseConfig);
    const step = { surface: "local", firing: "every-phase" };
    writeLocalUserConfig({
      gateProfiles: {
        fast: {
          protectedPaths: [],
          beforeGate: [],
          steps: [
            { ...step, command: "pnpm lint" },
            { ...step, command: "pnpm test" },
            { ...step, command: "pnpm lint" },
          ],
        },
      },
    });
    const result = loadConfig(repoDir, checkedHome(phaxHomeOf({}, tempHome)));
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure.path).toBe("gateProfiles.fast.steps");
      expect(result.failure.message).toBe(
        'gateProfiles.fast.steps lists the command "pnpm lint" twice (steps 1 and 3)',
      );
    }
  });

  it("refuses a brief without push in phax.local.json, naming the file, brief.push and both values", () => {
    writeProjectConfig({ ...baseConfig, brief: { command: "node ./brief.mjs", push: "findings" } });
    writeLocalUserConfig({ brief: { command: "node ./local-brief.mjs" } });
    const result = loadConfig(repoDir, checkedHome(phaxHomeOf({}, tempHome)));
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure.path).toBe(join(repoDir, "phax.local.json"));
      expect(result.failure.message).toContain(join(repoDir, "phax.local.json"));
      expect(result.failure.message).toContain(
        'brief.push must be "findings" or "findings-and-rules"',
      );
    }
  });
});

describe("the acceptance provider key across the three layers (ac-provider-old)", () => {
  const COMMAND = "node scripts/acceptance-verdicts.mjs";

  it("merges acceptance with local over global over project", () => {
    writeProjectConfig({ ...baseConfig, acceptance: { command: "project-acceptance" } });
    const projectOnly = loadConfig(repoDir, checkedHome(phaxHomeOf({}, tempHome)));
    expect(Result.isSuccess(projectOnly) && projectOnly.success.acceptance).toEqual({
      command: "project-acceptance",
    });

    writeGlobalUserConfig({ acceptance: { command: "global-acceptance" } });
    const withGlobal = loadConfig(repoDir, checkedHome(phaxHomeOf({}, tempHome)));
    expect(Result.isSuccess(withGlobal) && withGlobal.success.acceptance).toEqual({
      command: "global-acceptance",
    });

    writeLocalUserConfig({ acceptance: { command: "local-acceptance" } });
    const withLocal = loadConfig(repoDir, checkedHome(phaxHomeOf({}, tempHome)));
    expect(Result.isSuccess(withLocal) && withLocal.success.acceptance).toEqual({
      command: "local-acceptance",
    });
    expect(Result.isSuccess(withLocal) && "oracles" in withLocal.success).toBe(false);
  });

  it("leaves acceptance unset when no layer declares it", () => {
    writeProjectConfig(baseConfig);
    const result = loadConfig(repoDir, checkedHome(phaxHomeOf({}, tempHome)));
    expect(Result.isSuccess(result) && result.success.acceptance).toBeUndefined();
  });

  it.each([
    [
      "phax.json",
      () => writeProjectConfig({ ...baseConfig, oracles: { command: COMMAND } }),
      () => join(repoDir, "phax.json"),
    ],
    [
      "phax.local.json",
      () => {
        writeProjectConfig(baseConfig);
        writeLocalUserConfig({ oracles: { command: COMMAND } });
      },
      () => join(repoDir, "phax.local.json"),
    ],
    [
      "~/.phax/config.json",
      () => {
        writeProjectConfig(baseConfig);
        writeGlobalUserConfig({ oracles: { command: COMMAND } });
      },
      () => join(tempHome, ".phax", "config.json"),
    ],
  ])("refuses an oracles key in %s, naming that file", (_layer, write, expectedPath) => {
    write();
    const result = loadConfig(repoDir, checkedHome(phaxHomeOf({}, tempHome)));
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      const path = expectedPath();
      expect(result.failure.path).toBe(path);
      expect(result.failure.message).toBe(
        `${path}: \`oracles\` is no longer read\nhelp: write \`acceptance\` in its place`,
      );
    }
  });

  it("refuses the key even when its block is malformed, and even beside a valid acceptance key", () => {
    writeProjectConfig({ ...baseConfig, acceptance: { command: "ok" }, oracles: "not a block" });
    const result = loadConfig(repoDir, checkedHome(phaxHomeOf({}, tempHome)));
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure.message).toBe(
        `${join(repoDir, "phax.json")}: \`oracles\` is no longer read\nhelp: write \`acceptance\` in its place`,
      );
    }
  });

  it("names the layer at fault when the other layers are fine", () => {
    writeProjectConfig({ ...baseConfig, acceptance: { command: "project-acceptance" } });
    writeGlobalUserConfig({ acceptance: { command: "global-acceptance" } });
    writeLocalUserConfig({ oracles: { command: COMMAND } });
    const result = loadConfig(repoDir, checkedHome(phaxHomeOf({}, tempHome)));
    expect(Result.isFailure(result) && result.failure.path).toBe(join(repoDir, "phax.local.json"));
  });
});
