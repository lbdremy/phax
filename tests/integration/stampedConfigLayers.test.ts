/**
 * phax.json as the stamped phax-config format, through the real commands (spec stamped-phax-json
 * §5.3, §5.15 and §5.17): `phax validate` refuses a stamped phax.json that still holds `version`,
 * `phax validate` and `phax artifact approve` refuse one stamped newer than this phax and leave
 * it byte for byte, and a process repository whose phax.json has the 0.47 shape still records its
 * code link on a plan approval. Each test builds its own temporary repository, with HOME and
 * PHAX_HOME temporary directories and git isolated, so no real ~/.phax, credential store or global
 * git config is read.
 */
import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { approvalRecordPathFor } from "../../src/domain/artifact/approvalRecordFile.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import { PHAX_RELEASE } from "../../src/schemas/release.js";
import { schemaUrl } from "../../src/schemas/schemaUrl.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { phaxCall } from "../helpers/runnerCall.js";
import { removeTempDir } from "../helpers/tempGit.js";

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
