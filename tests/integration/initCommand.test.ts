import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Result } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../../src/app/loadConfig.js";
import { phaxHomeOf } from "../../src/app/phaxHome.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { phaxCall } from "../helpers/runnerCall.js";
import { disableGitAutoMaintenance } from "../helpers/tempGit.js";
import { checkedHome } from "../helpers/testHome.js";

const PKG_WITH_SCRIPTS = JSON.stringify({
  name: "@org/my-app",
  packageManager: "pnpm@9.0.0",
  scripts: {
    typecheck: "tsc --noEmit",
    lint: "eslint .",
    "test:unit": "vitest run unit",
  },
});

let tmpDir: string;

beforeEach(async () => {
  tmpDir = await mkdtemp(join(tmpdir(), "phax-init-cmd-test-"));
});

afterEach(async () => {
  await rm(tmpDir, { recursive: true, force: true });
});

describe("phax init --yes (non-interactive)", () => {
  it("creates phax.json, phax.schema.json, and phax.user.schema.json from package.json", async () => {
    await writeFile(join(tmpDir, "package.json"), PKG_WITH_SCRIPTS, "utf8");

    const originalCwd = process.cwd();
    process.chdir(tmpDir);
    try {
      const { code, outLines: logs, errLines: errors } = await phaxCall(["init", "--yes"]);

      expect(code).toBe(0);
      expect(errors).toHaveLength(0);
      expect(logs.some((l) => l.includes("phax.json"))).toBe(true);

      const configText = await readFile(join(tmpDir, "phax.json"), "utf8");
      const config = JSON.parse(configText) as Record<string, unknown>;

      expect(config["name"]).toBe("my-app");
      expect(config).not.toHaveProperty("state");
      expect(config).not.toHaveProperty("project");
      expect(config).not.toHaveProperty("version");
      expect(Object.keys(config)[0]).toBe("$schema");
      expect(config["$schema"]).toBe(currentSchemaUrl("phax-config"));

      expect(config["beforeGate"]).toEqual([]);
      const gateProfiles = config["gateProfiles"] as Record<string, unknown>;
      const fast = gateProfiles["fast"] as {
        protectedPaths: unknown;
        beforeGate: unknown;
        steps: Array<{ command: string }>;
      };
      expect(fast.protectedPaths).toEqual([]);
      expect(fast.beforeGate).toEqual([]);
      const fastCommands = fast.steps;
      expect(fastCommands.some((s) => s.command.includes("typecheck"))).toBe(true);
      expect(fastCommands.some((s) => s.command.includes("lint"))).toBe(true);
      expect(fastCommands.some((s) => s.command.includes("test:unit"))).toBe(true);

      await readFile(join(tmpDir, "phax.schema.json"), "utf8");
      await readFile(join(tmpDir, "phax.user.schema.json"), "utf8");

      // The written config loads back.
      boundedOutput("git", ["init"], { boundMs: GIT_BOUND_MS, cwd: tmpDir });
      disableGitAutoMaintenance(tmpDir);
      const loaded = loadConfig(tmpDir, checkedHome(phaxHomeOf({}, tmpDir)));
      expect(Result.isSuccess(loaded)).toBe(true);
    } finally {
      process.chdir(originalCwd);
    }
  });

  it("falls back to slugified directory basename when package.json is absent", async () => {
    const originalCwd = process.cwd();
    process.chdir(tmpDir);
    try {
      const { code } = await phaxCall(["init", "--yes"]);

      expect(code).toBe(0);
      const configText = await readFile(join(tmpDir, "phax.json"), "utf8");
      const config = JSON.parse(configText) as Record<string, unknown>;
      expect(typeof config["name"]).toBe("string");
      expect(config["name"]).toMatch(/^[a-z][a-z0-9-]*$/);
    } finally {
      process.chdir(originalCwd);
    }
  });

  it("returns 1 and prints error when already initialized (no --force)", async () => {
    await writeFile(
      join(tmpDir, "phax.json"),
      JSON.stringify({
        $schema: currentSchemaUrl("phax-config"),
        name: "existing",
        beforeGate: [],
        gateProfiles: {
          fast: {
            protectedPaths: [],
            beforeGate: [],
            steps: [{ command: "echo ok", surface: "local", firing: "every-phase" }],
          },
        },
      }),
      "utf8",
    );

    const originalCwd = process.cwd();
    process.chdir(tmpDir);
    try {
      const { code, errLines: errors } = await phaxCall(["init", "--yes"]);

      expect(code).toBe(1);
      expect(errors.some((e) => e.includes("already initialized"))).toBe(true);
    } finally {
      process.chdir(originalCwd);
    }
  });

  it("overwrites existing phax.json with --force", async () => {
    await writeFile(
      join(tmpDir, "phax.json"),
      JSON.stringify({
        $schema: currentSchemaUrl("phax-config"),
        name: "old",
        beforeGate: [],
        gateProfiles: {
          fast: {
            protectedPaths: [],
            beforeGate: [],
            steps: [{ command: "echo old", surface: "local", firing: "every-phase" }],
          },
        },
      }),
      "utf8",
    );
    await writeFile(join(tmpDir, "package.json"), PKG_WITH_SCRIPTS, "utf8");

    const originalCwd = process.cwd();
    process.chdir(tmpDir);
    try {
      const { code, errLines: errors } = await phaxCall(["init", "--force", "--yes"]);

      expect(code).toBe(0);
      expect(errors).toHaveLength(0);
      const configText = await readFile(join(tmpDir, "phax.json"), "utf8");
      const config = JSON.parse(configText) as Record<string, unknown>;
      expect(config["name"]).toBe("my-app");
    } finally {
      process.chdir(originalCwd);
    }
  });
});
