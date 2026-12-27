import { Effect, Result, Layer } from "effect";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runInitWizard } from "../../src/app/initWizard.js";
import { makeFakeFileSystem } from "../../src/infra/fakes/fs.js";
import { makeFakeGit } from "../../src/infra/fakes/git.js";
import { makeFakeGitHub } from "../../src/infra/fakes/github.js";
import { FAKE_PROMPT_CANCEL, makeFakePrompt } from "../../src/infra/fakes/prompt.js";
import { PromptCancelled } from "../../src/ports/prompt.js";
import { currentSchemaUrl, readPhaxConfigFile } from "../../src/schemas/persisted.js";
import type { UsableHome } from "../../src/app/phaxHome.js";
import { testHome } from "../helpers/testHome.js";

const CWD = "/test";
const CONFIG_PATH = "/test/phax.json";
const SCHEMA_PATH = "/test/phax.schema.json";
const USER_SCHEMA_PATH = "/test/phax.user.schema.json";
const PKG_PATH = "/test/package.json";
/** The phax home the wizard is handed, unless a test hands its own. */
const HOME = testHome("/phax-home");

const PKG_WITH_SCRIPTS = JSON.stringify({
  name: "@org/my-app",
  packageManager: "pnpm@9.0.0",
  scripts: {
    typecheck: "tsc --noEmit",
    lint: "eslint .",
    "test:unit": "vitest run unit",
  },
});

async function runWizard(
  fakeFs: ReturnType<typeof makeFakeFileSystem>,
  fakePrompt: ReturnType<typeof makeFakePrompt>,
  opts: { force?: boolean; interactive: boolean; home?: UsableHome },
  fakeGit = makeFakeGit(),
  fakeGitHub = makeFakeGitHub(),
) {
  return Effect.runPromise(
    Effect.result(
      runInitWizard({ cwd: CWD, home: HOME, ...opts }).pipe(
        Effect.provide(
          Layer.mergeAll(fakeFs.layer, fakePrompt.layer, fakeGit.layer, fakeGitHub.layer),
        ),
      ),
    ),
  );
}

describe("runInitWizard — non-interactive path", () => {
  it("creates phax.json with detected name and recommended gate commands", async () => {
    const fakeFs = makeFakeFileSystem();
    fakeFs.impl.setFile(PKG_PATH, PKG_WITH_SCRIPTS);
    const fakePrompt = makeFakePrompt([]);

    const result = await runWizard(fakeFs, fakePrompt, { interactive: false });

    expect(Result.isSuccess(result)).toBe(true);
    if (!Result.isSuccess(result)) return;
    expect(result.success.kind).toBe("created");
    if (result.success.kind !== "created") return;

    const written = fakeFs.impl.getFile(CONFIG_PATH);
    expect(written).toBeDefined();
    const config = JSON.parse(written!);
    expect(config.name).toBe("my-app");
    expect(config.beforeGate).toEqual([]);
    expect(config.gateProfiles?.fast?.protectedPaths).toEqual([]);
    expect(config.gateProfiles?.fast?.beforeGate).toEqual([]);
    expect(config.gateProfiles?.fast?.steps).toContainEqual({
      command: "pnpm typecheck",
      surface: "local",
      firing: "every-phase",
      output: "log",
    });
    expect(config.gateProfiles?.fast?.steps).toContainEqual({
      command: "pnpm lint",
      surface: "local",
      firing: "every-phase",
      output: "log",
    });
    expect(config.gateProfiles?.fast?.steps).toContainEqual({
      command: "pnpm test:unit",
      surface: "local",
      firing: "every-phase",
      output: "log",
    });
  });

  it("does not write a state block", async () => {
    const fakeFs = makeFakeFileSystem();
    fakeFs.impl.setFile(PKG_PATH, PKG_WITH_SCRIPTS);
    const fakePrompt = makeFakePrompt([]);

    const result = await runWizard(fakeFs, fakePrompt, { interactive: false });
    expect(Result.isSuccess(result)).toBe(true);

    const config = JSON.parse(fakeFs.impl.getFile(CONFIG_PATH)!);
    expect(config.state).toBeUndefined();
  });

  it("does not enable compliance or publish by default", async () => {
    const fakeFs = makeFakeFileSystem();
    fakeFs.impl.setFile(PKG_PATH, PKG_WITH_SCRIPTS);
    const fakePrompt = makeFakePrompt([]);

    await runWizard(fakeFs, fakePrompt, { interactive: false });

    const config = JSON.parse(fakeFs.impl.getFile(CONFIG_PATH)!);
    expect(config.review).toBeUndefined();
    expect(config.publish).toBeUndefined();
  });

  it("writes neither phax.schema.json nor phax.user.schema.json", async () => {
    const fakeFs = makeFakeFileSystem();
    fakeFs.impl.setFile(PKG_PATH, PKG_WITH_SCRIPTS);
    const fakePrompt = makeFakePrompt([]);

    await runWizard(fakeFs, fakePrompt, { interactive: false });

    expect(fakeFs.impl.getFile(SCHEMA_PATH)).toBeUndefined();
    expect(fakeFs.impl.getFile(USER_SCHEMA_PATH)).toBeUndefined();
  });

  it("written phax.json is stamped, $schema first and no version, and reads as the current shape", async () => {
    const fakeFs = makeFakeFileSystem();
    fakeFs.impl.setFile(PKG_PATH, PKG_WITH_SCRIPTS);
    const fakePrompt = makeFakePrompt([]);

    const result = await runWizard(fakeFs, fakePrompt, { interactive: false });

    const config = JSON.parse(fakeFs.impl.getFile(CONFIG_PATH)!);
    expect(Object.keys(config)[0]).toBe("$schema");
    expect(config.$schema).toBe(currentSchemaUrl("phax-config"));
    expect(config).not.toHaveProperty("version");
    const decoded = readPhaxConfigFile(CONFIG_PATH, config);
    expect(Result.getOrThrow(decoded).shape).toBe("current");
    expect(Result.getOrThrow(result)).toMatchObject({
      kind: "created",
      schemaReference: currentSchemaUrl("phax-config"),
    });
  });

  it("uses cwd basename as name when package.json is absent", async () => {
    const fakeFs = makeFakeFileSystem();
    const fakePrompt = makeFakePrompt([]);

    await runWizard(fakeFs, fakePrompt, { interactive: false });

    const config = JSON.parse(fakeFs.impl.getFile(CONFIG_PATH)!);
    expect(config.name).toBe("test");
  });

  it("falls back to placeholder when no scripts present", async () => {
    const fakeFs = makeFakeFileSystem();
    fakeFs.impl.setFile(PKG_PATH, JSON.stringify({ name: "bare-pkg" }));
    const fakePrompt = makeFakePrompt([]);

    await runWizard(fakeFs, fakePrompt, { interactive: false });

    const config = JSON.parse(fakeFs.impl.getFile(CONFIG_PATH)!);
    expect(config.gateProfiles?.fast?.steps).toEqual([
      {
        command: "echo 'replace with your gate commands in phax.json'",
        surface: "local",
        firing: "every-phase",
        output: "log",
      },
    ]);
  });

  it("returns already_initialized when phax.json exists and no force", async () => {
    const fakeFs = makeFakeFileSystem();
    fakeFs.impl.setFile(CONFIG_PATH, JSON.stringify({ sentinel: true }));
    const fakePrompt = makeFakePrompt([]);

    const result = await runWizard(fakeFs, fakePrompt, { interactive: false });

    expect(Result.isSuccess(result)).toBe(true);
    if (!Result.isSuccess(result)) return;
    expect(result.success.kind).toBe("already_initialized");
    // file must not be overwritten
    expect(JSON.parse(fakeFs.impl.getFile(CONFIG_PATH)!)).toEqual({ sentinel: true });
  });

  it("overwrites existing phax.json when force is true", async () => {
    const fakeFs = makeFakeFileSystem();
    fakeFs.impl.setFile(CONFIG_PATH, JSON.stringify({ sentinel: true }));
    fakeFs.impl.setFile(PKG_PATH, PKG_WITH_SCRIPTS);
    const fakePrompt = makeFakePrompt([]);

    const result = await runWizard(fakeFs, fakePrompt, { force: true, interactive: false });

    expect(Result.isSuccess(result)).toBe(true);
    if (!Result.isSuccess(result)) return;
    expect(result.success.kind).toBe("created");
    const config = JSON.parse(fakeFs.impl.getFile(CONFIG_PATH)!);
    expect(config.$schema).toBe(currentSchemaUrl("phax-config"));
    expect(config).not.toHaveProperty("sentinel");
  });
});

describe("runInitWizard — interactive path", () => {
  it("prompts for name and gate commands, writes config with user answers", async () => {
    const fakeFs = makeFakeFileSystem();
    fakeFs.impl.setFile(PKG_PATH, PKG_WITH_SCRIPTS);
    // Queue: name, multiselect commands, compliance, publish, records
    const fakePrompt = makeFakePrompt([
      "my-lib",
      ["pnpm typecheck"],
      false, // compliance
      false, // publish
      false, // records
    ]);

    const result = await runWizard(fakeFs, fakePrompt, { interactive: true });

    expect(Result.isSuccess(result)).toBe(true);
    if (!Result.isSuccess(result)) return;
    expect(result.success.kind).toBe("created");

    const config = JSON.parse(fakeFs.impl.getFile(CONFIG_PATH)!);
    expect(config.name).toBe("my-lib");
    expect(config.gateProfiles?.fast?.steps).toEqual([
      { command: "pnpm typecheck", surface: "local", firing: "every-phase", output: "log" },
    ]);
    expect(config.review).toBeUndefined();
    expect(config.publish).toBeUndefined();
    expect(config.records).toBeUndefined();
  });

  it("enables compliance when user toggles it on", async () => {
    const fakeFs = makeFakeFileSystem();
    fakeFs.impl.setFile(PKG_PATH, PKG_WITH_SCRIPTS);
    const fakePrompt = makeFakePrompt([
      "my-lib",
      ["pnpm typecheck"],
      true, // compliance enabled
      false, // publish
      false, // records
    ]);

    await runWizard(fakeFs, fakePrompt, { interactive: true });

    const config = JSON.parse(fakeFs.impl.getFile(CONFIG_PATH)!);
    expect(config.review?.compliance?.enabled).toBe(true);
  });

  it("enables publish with push/PR settings when user toggles it on", async () => {
    const fakeFs = makeFakeFileSystem();
    fakeFs.impl.setFile(PKG_PATH, PKG_WITH_SCRIPTS);
    const fakePrompt = makeFakePrompt([
      "my-lib",
      ["pnpm typecheck"],
      false, // compliance
      true, // publish
      true, // push branch
      false, // create PR
      false, // records
    ]);

    await runWizard(fakeFs, fakePrompt, { interactive: true });

    const config = JSON.parse(fakeFs.impl.getFile(CONFIG_PATH)!);
    expect(config.publish?.auto).toBe(true);
    expect(config.publish?.pushBranch).toBe(true);
    expect(config.publish?.createPullRequest).toBe(false);
  });

  it("uses a text prompt for gate command when no scripts are detected", async () => {
    const fakeFs = makeFakeFileSystem();
    fakeFs.impl.setFile(PKG_PATH, JSON.stringify({ name: "bare-pkg" }));
    const fakePrompt = makeFakePrompt([
      "bare-pkg", // name
      "pnpm run test", // gate command text prompt (no scripts)
      false, // compliance
      false, // publish
      false, // records
    ]);

    await runWizard(fakeFs, fakePrompt, { interactive: true });

    const config = JSON.parse(fakeFs.impl.getFile(CONFIG_PATH)!);
    expect(config.gateProfiles?.fast?.steps).toEqual([
      { command: "pnpm run test", surface: "local", firing: "every-phase", output: "log" },
    ]);
  });

  it("does not write a state block in interactive mode", async () => {
    const fakeFs = makeFakeFileSystem();
    fakeFs.impl.setFile(PKG_PATH, PKG_WITH_SCRIPTS);
    const fakePrompt = makeFakePrompt(["my-lib", ["pnpm typecheck"], false, false, false]);

    await runWizard(fakeFs, fakePrompt, { interactive: true });

    const config = JSON.parse(fakeFs.impl.getFile(CONFIG_PATH)!);
    expect(config.state).toBeUndefined();
  });

  it("writes no schema file in interactive mode", async () => {
    const fakeFs = makeFakeFileSystem();
    fakeFs.impl.setFile(PKG_PATH, PKG_WITH_SCRIPTS);
    const fakePrompt = makeFakePrompt(["my-lib", ["pnpm typecheck"], false, false, false]);

    await runWizard(fakeFs, fakePrompt, { interactive: true });

    expect(fakeFs.impl.getFile(SCHEMA_PATH)).toBeUndefined();
    expect(fakeFs.impl.getFile(USER_SCHEMA_PATH)).toBeUndefined();
  });

  it("enables records with an in-repo destination when the user opts in", async () => {
    const fakeFs = makeFakeFileSystem();
    fakeFs.impl.setFile(PKG_PATH, PKG_WITH_SCRIPTS);
    const fakePrompt = makeFakePrompt([
      "my-lib",
      ["pnpm typecheck"],
      false, // compliance
      false, // publish
      true, // records enabled
      true, // transcript
      true, // autoPush
    ]);

    await runWizard(fakeFs, fakePrompt, { interactive: true });

    const config = JSON.parse(fakeFs.impl.getFile(CONFIG_PATH)!);
    expect(config.records).toEqual({
      transcript: true,
      destination: { kind: "in-repo" },
      autoPush: true,
    });
  });
});

describe("runInitWizard — package manager detection", () => {
  const PKG_NO_FIELD = JSON.stringify({
    name: "plain",
    scripts: { typecheck: "tsc", lint: "eslint .", "test:unit": "vitest run unit" },
  });

  function stepsOf(fakeFs: ReturnType<typeof makeFakeFileSystem>): string[] {
    const config = JSON.parse(fakeFs.impl.getFile(CONFIG_PATH)!);
    return config.gateProfiles.fast.steps.map((s: { command: string }) => s.command);
  }

  it("--yes with package-lock.json writes npm run commands and no note", async () => {
    const fakeFs = makeFakeFileSystem();
    fakeFs.impl.setFile(PKG_PATH, PKG_NO_FIELD);
    fakeFs.impl.setFile("/test/package-lock.json", "{}");

    const result = await runWizard(fakeFs, makeFakePrompt([]), { interactive: false });

    expect(stepsOf(fakeFs)).toEqual(["npm run typecheck", "npm run lint", "npm run test:unit"]);
    if (!Result.isSuccess(result) || result.success.kind !== "created") throw new Error("created");
    expect(result.success.packageManager).toEqual({
      name: "npm",
      from: "lock-file",
      lockFiles: ["package-lock.json"],
      note: null,
    });
  });

  it("--yes with no field and no lock file assumes npm and carries the note", async () => {
    const fakeFs = makeFakeFileSystem();
    fakeFs.impl.setFile(PKG_PATH, PKG_NO_FIELD);

    const result = await runWizard(fakeFs, makeFakePrompt([]), { interactive: false });

    expect(stepsOf(fakeFs)).toEqual(["npm run typecheck", "npm run lint", "npm run test:unit"]);
    if (!Result.isSuccess(result) || result.success.kind !== "created") throw new Error("created");
    expect(result.success.packageManager.from).toBe("assumed");
    expect(result.success.packageManager.note).toContain("so it assumes the project uses npm");
  });

  it("--yes carries no note when it writes none of the project's scripts", async () => {
    const fakeFs = makeFakeFileSystem();
    fakeFs.impl.setFile(
      PKG_PATH,
      JSON.stringify({ name: "plain", scripts: { build: "tsc", format: "prettier ." } }),
    );

    const result = await runWizard(fakeFs, makeFakePrompt([]), { interactive: false });

    expect(stepsOf(fakeFs).filter((command) => command.startsWith("npm"))).toEqual([]);
    if (!Result.isSuccess(result) || result.success.kind !== "created") throw new Error("created");
    expect(result.success.packageManager.from).toBe("assumed");
    expect(result.success.packageManager.note).toBeNull();
  });

  it("--yes with bun.lock writes bun run commands", async () => {
    const fakeFs = makeFakeFileSystem();
    fakeFs.impl.setFile(PKG_PATH, PKG_NO_FIELD);
    fakeFs.impl.setFile("/test/bun.lock", "");

    await runWizard(fakeFs, makeFakePrompt([]), { interactive: false });

    expect(stepsOf(fakeFs)).toEqual(["bun run typecheck", "bun run lint", "bun run test:unit"]);
  });

  it("interactively shows the note before the gate selection, with npm run options", async () => {
    const fakeFs = makeFakeFileSystem();
    fakeFs.impl.setFile(PKG_PATH, PKG_NO_FIELD);
    const fakePrompt = makeFakePrompt(["plain", ["npm run typecheck"], false, false, false]);

    const result = await runWizard(fakeFs, fakePrompt, { interactive: true });

    if (!Result.isSuccess(result) || result.success.kind !== "created") throw new Error("created");
    const note = result.success.packageManager.note;
    expect(note).not.toBeNull();
    const asks = fakePrompt.impl.asks;
    expect(asks.indexOf(note ?? "")).toBeGreaterThan(-1);
    expect(asks.indexOf(note ?? "")).toBeLessThan(
      asks.indexOf("Select gate commands (run before merge)"),
    );
    expect(fakePrompt.impl.multiselects).toEqual([
      {
        offered: ["npm run typecheck", "npm run lint", "npm run test:unit"],
        preselected: ["npm run typecheck", "npm run lint", "npm run test:unit"],
      },
    ]);
    expect(stepsOf(fakeFs)).toEqual(["npm run typecheck"]);
  });

  it.each([
    { lockFile: "package-lock.json", example: "npm run test" },
    { lockFile: "bun.lock", example: "bun run test" },
    { lockFile: "pnpm-lock.yaml", example: "pnpm test" },
  ])("with no script to offer and $lockFile, asks with the example $example", async (row) => {
    const fakeFs = makeFakeFileSystem();
    fakeFs.impl.setFile(PKG_PATH, JSON.stringify({ name: "bare" }));
    fakeFs.impl.setFile(`/test/${row.lockFile}`, "");
    const fakePrompt = makeFakePrompt(["bare", "make check", false, false, false]);

    await runWizard(fakeFs, fakePrompt, { interactive: true });

    expect(fakePrompt.impl.asks).toContain(`Gate command (e.g. ${row.example})`);
    expect(fakePrompt.impl.placeholders).toContain(row.example);
    expect(stepsOf(fakeFs)).toEqual(["make check"]);
  });
});

describe("runInitWizard — cancel", () => {
  it("surfaces PromptCancelled when user cancels the name prompt", async () => {
    const fakeFs = makeFakeFileSystem();
    fakeFs.impl.setFile(PKG_PATH, PKG_WITH_SCRIPTS);
    const fakePrompt = makeFakePrompt([FAKE_PROMPT_CANCEL]);

    const result = await runWizard(fakeFs, fakePrompt, { interactive: true });

    expect(Result.isFailure(result)).toBe(true);
    if (!Result.isFailure(result)) return;
    expect(result.failure).toBeInstanceOf(PromptCancelled);
  });

  it("writes nothing to disk when cancelled", async () => {
    const fakeFs = makeFakeFileSystem();
    fakeFs.impl.setFile(PKG_PATH, PKG_WITH_SCRIPTS);
    const fakePrompt = makeFakePrompt([FAKE_PROMPT_CANCEL]);

    await runWizard(fakeFs, fakePrompt, { interactive: true });

    expect(fakeFs.impl.getFile(CONFIG_PATH)).toBeUndefined();
    expect(fakeFs.impl.getFile(SCHEMA_PATH)).toBeUndefined();
    expect(fakeFs.impl.getFile(USER_SCHEMA_PATH)).toBeUndefined();
  });
});

describe("runInitWizard — existing config, interactive reconfigure", () => {
  it("returns already_initialized when user declines reconfiguration", async () => {
    const fakeFs = makeFakeFileSystem();
    fakeFs.impl.setFile(
      CONFIG_PATH,
      JSON.stringify({
        $schema: currentSchemaUrl("phax-config"),
        name: "old-name",
        beforeGate: [],
        gateProfiles: {
          fast: {
            protectedPaths: [],
            beforeGate: [],
            steps: [{ command: "pnpm test", surface: "local", firing: "every-phase" }],
          },
        },
      }),
    );
    const fakePrompt = makeFakePrompt([false]); // confirm(reconfigure) = false

    const result = await runWizard(fakeFs, fakePrompt, { interactive: true });

    expect(Result.isSuccess(result)).toBe(true);
    if (!Result.isSuccess(result)) return;
    expect(result.success.kind).toBe("already_initialized");
  });

  it("uses existing name as default when user confirms reconfiguration", async () => {
    const fakeFs = makeFakeFileSystem();
    // Deliberately the 0.47 shape: the wizard reads an existing name from phax.json in
    // either shape.
    fakeFs.impl.setFile(
      CONFIG_PATH,
      JSON.stringify({
        $schema: "./phax.schema.json",
        version: 1,
        name: "old-name",
        beforeGate: [],
        gateProfiles: {
          fast: {
            protectedPaths: [],
            beforeGate: [],
            steps: [{ command: "pnpm test", surface: "local", firing: "every-phase" }],
          },
        },
      }),
    );
    fakeFs.impl.setFile(PKG_PATH, PKG_WITH_SCRIPTS);
    // Queue: confirm(reconfigure)=true, name prompt shows "old-name" as default
    // We answer with a new name to prove default was passed through
    const fakePrompt = makeFakePrompt([
      true, // reconfigure
      "new-name", // name (overriding old-name default)
      ["pnpm typecheck"],
      false, // compliance
      false, // publish
      false, // records
    ]);

    const result = await runWizard(fakeFs, fakePrompt, { interactive: true });

    expect(Result.isSuccess(result)).toBe(true);
    if (!Result.isSuccess(result)) return;
    expect(result.success.kind).toBe("created");
    const config = JSON.parse(fakeFs.impl.getFile(CONFIG_PATH)!);
    expect(config.name).toBe("new-name");
  });
});

describe("runInitWizard — state root under PHAX_HOME", () => {
  let movedHome: string;

  beforeEach(() => {
    movedHome = mkdtempSync(join(tmpdir(), "phax-init-home-"));
  });

  afterEach(() => {
    rmSync(movedHome, { recursive: true, force: true });
  });

  it("uses PHAX_HOME as the state root for the records clone and writes no state key", async () => {
    const fakeFs = makeFakeFileSystem();
    fakeFs.impl.setFile(PKG_PATH, PKG_WITH_SCRIPTS);
    const fakeGit = makeFakeGit();
    const fakeGitHub = makeFakeGitHub();
    fakeGitHub.impl.setVisibility("public");
    const remote = "https://example.com/org/records.git";
    const fakePrompt = makeFakePrompt([
      "my-lib",
      ["pnpm typecheck"],
      false, // compliance
      false, // publish
      true, // records enabled
      true, // transcript
      remote, // records remote (the repo is public)
      true, // autoPush
    ]);

    const result = await runWizard(
      fakeFs,
      fakePrompt,
      { interactive: true, home: testHome(movedHome) },
      fakeGit,
      fakeGitHub,
    );

    expect(Result.isSuccess(result)).toBe(true);
    const clones = fakeGit.impl.calls.filter((c) => c.method === "cloneRepo");
    expect(clones).toEqual([
      { method: "cloneRepo", remote, path: join(movedHome, "records", "my-lib") },
    ]);
    const config = JSON.parse(fakeFs.impl.getFile(CONFIG_PATH)!);
    expect(config).not.toHaveProperty("state");
  });
});
