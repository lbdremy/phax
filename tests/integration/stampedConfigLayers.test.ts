/**
 * phax.json as the stamped phax-config format, through the real commands (spec stamped-phax-json
 * §5.3, §5.15 and §5.17): `phax validate` refuses a stamped phax.json that still holds `version`,
 * `phax validate` and `phax artifact approve` refuse one stamped newer than this phax and leave
 * it byte for byte, a process repository whose phax.json has the 0.47 shape still records its
 * code link on a plan approval, `phax init` writes a stamped phax.json (ac-init-stamped), and a
 * run's config snapshot holds layers that each name their format (ac-snapshot-names), and
 * `phax ls --all` outside any repository refuses a phax home config.json in the 0.47 shape with
 * exit 2 (ac-upgrade-outside-project), and a completed run's folder holds no phax.json and only
 * JSON files that start with `$schema` (ac-no-run-copy). Each test builds its own temporary repository, with HOME and
 * PHAX_HOME temporary directories and git isolated, so no real ~/.phax, credential store or global
 * git config is read.
 */
import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Effect, Result, Schema } from "effect";
import { parseDocument } from "../../packages/schemas/src/index.js";
import { configSnapshotPath } from "../../src/app/configSnapshot.js";
import { loadConfigFromMainCheckout } from "../../src/app/loadConfig.js";
import { createRunFolder } from "../../src/app/runFolder.js";
import { decodeShortName } from "../../src/domain/branded.js";
import { approvalRecordPathFor } from "../../src/domain/artifact/approvalRecordFile.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import type { PhaxConfig } from "../../src/schemas/phaxConfig.js";
import type { PhaxPlan } from "../../src/schemas/phaxPlan.js";
import { PHAX_RELEASE } from "../../src/schemas/release.js";
import { schemaUrl } from "../../src/schemas/schemaUrl.js";
import { stampedOverlay, stampedPhaxJson } from "../helpers/configLayers.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { phaxCall } from "../helpers/runnerCall.js";
import { RECORDED_RUN } from "../helpers/runStatusFixture.js";
import { removeTempDir } from "../helpers/tempGit.js";
import { testHome } from "../helpers/testHome.js";
import { createPreflightRepo, removePreflightRepo } from "./helpers/preflightRepo.js";

// ac-no-run-copy's `phax run`: telemetry off and the recorded run's fake provider, which
// writes each phase's planned file and handoff. The other tests start no agent session.
vi.mock("../../src/app/loadTelemetryConfig.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/app/loadTelemetryConfig.js")>();
  const effect = await import("effect");
  return { ...actual, loadTelemetryConfig: vi.fn(() => effect.Result.succeed({ enabled: false })) };
});
vi.mock("../../src/infra/providers/dispatcher.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/infra/providers/dispatcher.js")>();
  const effect = await import("effect");
  const { Backend } = await import("../../src/ports/backend.js");
  const { recordedRunBackend } = await import("../helpers/recordedRunFixture.js");
  return {
    ...actual,
    makeNodeBackendLayer: vi.fn(() => effect.Layer.succeed(Backend, recordedRunBackend())),
  };
});

const SPEC = "docs/specs/2611181000-garden-sync.md";
const PLAN = "docs/plans/2611181001-garden-sync-plan.md";
const OPERATOR = "Ada Example";

const SPEC_MD = `---
status: Draft
date: 2026-11-18
audience: test
scope: test
---
# Garden sync

## Overview

Body text.
`;

const PLAN_MD = `---
status: Draft
source-spec: ${SPEC}
completes-spec: true
---
# Garden sync plan

## Overview

Sync the garden.

## Gate profile

\`standard\`

## Required commands

- pnpm check:full

## phase-01 — Sync {#phase-01-sync}

**Recommended model:** claude-sonnet-5
**Recommended effort:** medium

### Planned files to create

- (none)

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Commit subject

feat: sync the garden

### Commit body

Sync it.
`;

const KEYS = {
  name: "garden",
  beforeGate: [],
  gateProfiles: {
    standard: {
      protectedPaths: [],
      beforeGate: [],
      steps: [{ command: "pnpm test", surface: "local", firing: "every-phase" }],
    },
  },
};

/** KEYS as phax-config's current shape types them: the step names its output. */
const STEP_KEYS: PhaxConfig = {
  name: "garden",
  beforeGate: [],
  gateProfiles: {
    standard: {
      protectedPaths: [],
      beforeGate: [],
      steps: [{ command: "pnpm test", surface: "local", firing: "every-phase", output: "log" }],
    },
  },
};

/** A one-phase plan, as `phax run --plan` hands it to the run folder. */
function snapshotPlan(): PhaxPlan {
  return {
    run: {
      shortName: "garden-sync",
      title: "Garden sync",
      branch: "phax/garden-sync",
      requiredCommands: [],
      gateProfile: "standard",
    },
    phases: [
      {
        id: "phase-01",
        title: "Sync",
        model: "claude-sonnet-5-5",
        effort: "medium",
        planMarkdownAnchor: "#phase-01",
        plannedFilesToCreate: ["src/sync.ts"],
        plannedFilesToEdit: [],
        optionalFilesToEdit: [],
        mode: "headless",
        acceptance: null,
        testLines: [],
        commit: { subject: "feat: sync the garden", body: "Sync it." },
      },
    ],
  };
}

const isRecord = Schema.is(Schema.Record(Schema.String, Schema.Unknown));

/** The release one minor above this phax's. */
function nextMinor(release: string): string {
  const [major = 0, minor = 0] = release.split(".").map(Number);
  return `${String(major)}.${String(minor + 1)}.0`;
}

const NEWER = nextMinor(PHAX_RELEASE);

let base: string;
let repo: string;
let phaxHome: string;
let restoreGit: () => void;
let savedCwd: string;
let savedHome: string | undefined;

function sh(cwd: string, args: readonly string[]): string {
  return boundedOutput("git", [...args], { cwd, boundMs: GIT_BOUND_MS }).trim();
}

function identify(cwd: string): void {
  sh(cwd, ["config", "--local", "user.name", OPERATOR]);
  sh(cwd, ["config", "--local", "user.email", "ada@example.test"]);
}

function write(rel: string, content: string): void {
  const abs = join(repo, rel);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, content);
}

function read(rel: string): string {
  return readFileSync(join(repo, rel), "utf8");
}

function writeConfig(config: Readonly<Record<string, unknown>>): void {
  write("phax.json", `${JSON.stringify(config, null, 2)}\n`);
}

function phax(argv: ReadonlyArray<string>): ReturnType<typeof phaxCall> {
  return phaxCall(argv, { env: { PHAX_HOME: phaxHome } });
}

/** The spec and plan committed, then the spec approved and recorded. */
async function seedArtifacts(): Promise<void> {
  write(".gitignore", "/code/\n");
  write(SPEC, SPEC_MD);
  write(PLAN, PLAN_MD);
  sh(repo, ["add", "-A"]);
  sh(repo, ["commit", "-q", "-m", "seed"]);
  const spec = await phax(["artifact", "approve", SPEC, "--by", "operator"]);
  expect(spec.code).toBe(0);
}

beforeEach(() => {
  restoreGit = isolateGit();
  savedCwd = process.cwd();
  savedHome = process.env["HOME"];
  base = realpathSync(mkdtempSync(join(tmpdir(), "phax-stamped-config-")));
  process.env["HOME"] = join(base, "home");
  mkdirSync(process.env["HOME"]);
  phaxHome = join(base, "phax-home");
  mkdirSync(phaxHome);
  repo = join(base, "garden");
  mkdirSync(repo);
  sh(repo, ["init", "-q", "-b", "main"]);
  identify(repo);
  process.chdir(repo);
});

afterEach(() => {
  process.chdir(savedCwd);
  if (savedHome === undefined) delete process.env["HOME"];
  else process.env["HOME"] = savedHome;
  removeTempDir(base);
  restoreGit();
});

describe("phax validate on a stamped phax.json", { timeout: 30_000 }, () => {
  it("accepts a phax.json stamped at the current shape", async () => {
    writeConfig({ $schema: currentSchemaUrl("phax-config"), ...KEYS });
    const result = await phax(["validate"]);
    expect(result.code).toBe(0);
  });

  it("exits 2 on a stamped phax.json that still holds version, naming phax.json and version", async () => {
    writeConfig({ $schema: currentSchemaUrl("phax-config"), version: 1, ...KEYS });
    const result = await phax(["validate"]);
    expect(result.code).toBe(2);
    const text = result.err + result.out;
    expect(text).toContain(join(repo, "phax.json"));
    expect(text).toContain("version");
  });

  it("refuses a phax.json stamped newer than this phax, saying to upgrade phax", async () => {
    writeConfig({ $schema: schemaUrl("phax-config", NEWER), ...KEYS });
    const result = await phax(["validate"]);
    expect(result.code).toBe(2);
    const text = result.err + result.out;
    expect(text).toContain(join(repo, "phax.json"));
    expect(text).toContain(`phax.json ${NEWER} is newer than this phax`);
    expect(text).toContain("upgrade phax");
  });
});

describe("phax artifact approve on a phax.json stamped newer than this phax", () => {
  it("refuses the approval and leaves phax.json byte for byte", { timeout: 30_000 }, async () => {
    writeConfig(KEYS);
    await seedArtifacts();
    writeConfig({ $schema: schemaUrl("phax-config", NEWER), ...KEYS, code: { root: "code" } });
    const before = read("phax.json");
    const planBefore = read(PLAN);

    const result = await phax(["artifact", "approve", PLAN, "--by", "operator"]);
    expect(result.code).toBe(2);
    const text = result.err + result.out;
    expect(text).toContain("phax.json");
    expect(text).toContain("upgrade phax");
    expect(read("phax.json")).toBe(before);
    expect(read(PLAN)).toBe(planBefore);
  });
});

describe("ac-newer: phax schema upgrade on a phax.json stamped newer than this phax", () => {
  it(
    "exits 2 naming phax.json, says to upgrade phax, and leaves it byte for byte",
    { timeout: 30_000 },
    async () => {
      writeConfig({ $schema: schemaUrl("phax-config", NEWER), ...KEYS });
      // A 0.47 overlay beside it, which the refusal leaves unwritten too.
      write("phax.local.json", '{\n  "agent": {\n    "maxFixAttempts": 3\n  }\n}\n');
      const before = read("phax.json");
      const localBefore = read("phax.local.json");

      const result = await phax(["schema", "upgrade"]);
      expect(result.code).toBe(2);
      const text = result.err + result.out;
      expect(text).toContain(join(repo, "phax.json"));
      expect(text).toContain("upgrade phax");
      expect(read("phax.json")).toBe(before);
      expect(read("phax.local.json")).toBe(localBefore);
    },
  );
});

describe("ac-init-stamped: phax init writes a stamped phax.json", { timeout: 30_000 }, () => {
  it("--yes --json writes $schema first at phax-config's current stamp and no version, records that format, and validates", async () => {
    const result = await phax(["init", "--yes", "--json"]);
    expect(result.code, result.err).toBe(0);

    const text = read("phax.json");
    const written: unknown = JSON.parse(text);
    if (typeof written !== "object" || written === null || Array.isArray(written)) {
      throw new Error("phax.json holds no JSON object");
    }
    expect(Object.keys(written)[0]).toBe("$schema");
    expect(Object.entries(written)[0]?.[1]).toBe(currentSchemaUrl("phax-config"));
    expect(Object.hasOwn(written, "version")).toBe(false);

    const answer: unknown = JSON.parse(result.out);
    expect(answer).toMatchObject({
      kind: "created",
      schemaReference: currentSchemaUrl("phax-config"),
      written: expect.arrayContaining([
        expect.objectContaining({ path: "phax.json", format: currentSchemaUrl("phax-config") }),
      ]),
    });

    const validated = await phax(["validate"]);
    expect(validated.code, validated.err + validated.out).toBe(0);
  });
});

describe("ac-snapshot-names: a run's config snapshot holds layers that name their formats", () => {
  it("keeps its own config-snapshot stamp while each non-null layer names its format", async () => {
    const stateRoot = join(base, "state");
    writeConfig(stampedPhaxJson({ ...STEP_KEYS, state: { root: stateRoot } }));
    write(
      "phax.local.json",
      `${JSON.stringify(stampedOverlay({ agent: { maxFixAttempts: 2 } }), null, 2)}\n`,
    );
    sh(repo, ["add", "phax.json"]);
    sh(repo, ["commit", "-q", "-m", "chore: configure"]);

    // `phax run --plan`'s own steps: the main checkout's layers loaded, then the run folder,
    // whose config-snapshot.json is written before any phase starts.
    const loaded = Result.getOrThrow(
      loadConfigFromMainCheckout(repo, testHome(join(base, "no-home"))),
    );
    const plan = snapshotPlan();
    const { runPath } = await Effect.runPromise(
      createRunFolder(
        Result.getOrThrow(decodeShortName(plan.run.shortName)),
        "# Garden sync\n",
        plan,
        loaded.config,
        RECORDED_RUN,
        undefined,
        true,
        { selection: "none" },
        loaded,
      ).pipe(Effect.provide(NodeFileSystemLayer)),
    );

    const snapshot: unknown = JSON.parse(readFileSync(configSnapshotPath(runPath), "utf8"));
    expect(snapshot).toMatchObject({
      $schema: currentSchemaUrl("config-snapshot"),
      layers: {
        project: { $schema: currentSchemaUrl("phax-config") },
        localOverlay: { $schema: currentSchemaUrl("phax-user-overlay") },
        globalOverlay: null,
      },
    });
    const layers = isRecord(snapshot) && isRecord(snapshot["layers"]) ? snapshot["layers"] : {};
    expect(parseDocument(layers["project"])).toMatchObject({ ok: true, format: "phax-config" });
    expect(parseDocument(layers["localOverlay"])).toMatchObject({
      ok: true,
      format: "phax-user-overlay",
    });
  });
});

describe("ac-upgrade-outside-project: phax ls outside any repository", { timeout: 30_000 }, () => {
  it("exits 2 on a phax home config.json without $schema, naming config.json and phax schema upgrade", async () => {
    const outside = join(base, "outside");
    mkdirSync(outside);
    process.chdir(outside);
    const config = join(phaxHome, "config.json");
    writeFileSync(config, `${JSON.stringify({ state: { root: join(base, "state") } }, null, 2)}\n`);
    const before = readFileSync(config);

    const result = await phax(["ls", "--all"]);
    const text = result.err + result.out;
    expect(result.code, text).toBe(2);
    expect(text).toContain(config);
    expect(text).toContain("phax schema upgrade");
    expect(readFileSync(config).equals(before)).toBe(true);
  });
});

describe("a 0.47 phax.json with code", () => {
  it("still records the code link's baseline on a plan approval", { timeout: 30_000 }, async () => {
    const codeDir = join(repo, "code");
    mkdirSync(codeDir);
    sh(codeDir, ["init", "-q", "-b", "main"]);
    identify(codeDir);
    writeFileSync(join(codeDir, "garden.ts"), "export const garden = 1;\n");
    sh(codeDir, ["add", "-A"]);
    sh(codeDir, ["commit", "-q", "-m", "code"]);
    const codeHead = sh(codeDir, ["rev-parse", "HEAD"]);
    // phax 0.47's shape, on purpose: a local editor $schema and the integer version.
    writeConfig({ $schema: "./phax.schema.json", version: 1, ...KEYS, code: { root: "code" } });
    await seedArtifacts();

    const result = await phax(["artifact", "approve", PLAN, "--by", "operator"]);
    expect(result.code).toBe(0);
    const recordPath = approvalRecordPathFor("plan", PLAN);
    if (recordPath === null) throw new Error("no record path");
    const record: unknown = JSON.parse(read(recordPath));
    expect(record).toMatchObject({ code: { root: "code", baseline: codeHead } });
  });
});

/** Every `*.json` file under `dir`, at any depth. */
function jsonFilesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map((entry) => join(entry.parentPath, entry.name));
}

describe("ac-no-run-copy: a run folder holds no copy of phax.json", () => {
  it(
    "completes a run on a stamped phax.json, and every JSON file in its folder starts with $schema",
    { timeout: 60_000 },
    async () => {
      const roots = createPreflightRepo({ files: { ".gitignore": ".phax-context/\n" } });
      try {
        process.chdir(roots.repo);
        const run = await phax(["run", "--plan", "plan.md"]);
        expect(run.code, run.err).toBe(0);

        // `phax run` ends with every phase done and the last one kept open for review.
        const runPath = join(roots.stateRoot, "runs", `${roots.namespace}.foo`);
        expect(JSON.parse(readFileSync(join(runPath, "run-status.json"), "utf8"))).toMatchObject({
          state: "review_open",
        });
        expect(existsSync(join(runPath, "phax.json"))).toBe(false);
        const files = jsonFilesUnder(runPath);
        expect(files).toContain(join(runPath, "config-snapshot.json"));
        for (const file of files) {
          expect(readFileSync(file, "utf8").trimStart(), file).toMatch(/^\{\s*"\$schema":/);
        }
      } finally {
        process.chdir(repo);
        removePreflightRepo(roots);
      }
    },
  );
});
