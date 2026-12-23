/**
 * `phax artifact approve` refuses only the plan-intrinsic lint errors (spec run-robustness §5.11):
 * a plan whose lint reports only warnings and errors of the other checks is approved, and the
 * approval never spawns the registered plan auditor.
 *
 * ac-approve-ignores-warnings-and-environment
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import { boundedOutput, GIT_BOUND_MS } from "../helpers/boundedSpawn.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { isolatePhaxHome } from "../helpers/isolatePhaxHome.js";
import { phaxCall } from "../helpers/runnerCall.js";
import { removeTempDir } from "../helpers/tempGit.js";
import { initTestRepo } from "../helpers/testRepo.js";

vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);

const SPEC = "docs/specs/2612230900-tally-counter.md";
const PLAN = "docs/plans/2612230902-tally-counter-plan.md";
const PLAN_RECORD = "docs/plans/approvals/2612230902-tally-counter-plan.json";
// A model id no catalog lists, so the lint's models check reports an error.
const UNROUTED_MODEL = "claude-nowhere-9-9";

const SPEC_BODY = `---
status: Draft
date: 2026-12-23
audience: maintainers
scope: a tally counter
---
# Tally counter

## Overview

Count things.
`;

// No plan-intrinsic error. The lint still warns about the instruction command and the protected
// planned path, and reports a commands error (the Required command nothing covers) and a models
// error (the model no catalog lists).
const PLAN_BODY = `---
status: Draft
source-spec: ${SPEC}
completes-spec: true
---
# Tally

Count things, as the spec says.

## Gate profile

\`standard\`

## Required commands

- \`make deploy\`

## phase-01 — Count {#phase-01-count}

**Recommended model:** ${UNROUTED_MODEL}
**Recommended effort:** medium
**Assignment reason:** A small change.

### Detailed instructions

- Add the counter, then run \`cargo build --release\` once.

### Planned files to create

- src/counter.ts

### Planned files to edit

- knip.json

### Optional files that may be edited

- (none)

### Test strategy

- the counter counts up — small · example · the count after two increments · in-phase

### Commit subject

feat: count

### Commit body

Adds the counter.
`;

let repo: string;
let markerDir: string;
let marker: string;
let restoreGit: () => void;
let phaxHome: ReturnType<typeof isolatePhaxHome>;
let origCwd: string;

function git(args: readonly string[]): string {
  return boundedOutput("git", [...args], { cwd: repo, boundMs: GIT_BOUND_MS });
}

function writeRepoFile(rel: string, content: string): void {
  const abs = join(repo, rel);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, content);
}

function phaxJson(): string {
  return (
    JSON.stringify(
      {
        $schema: currentSchemaUrl("phax-config"),
        name: "acme",
        state: { root: join(markerDir, "state") },
        beforeGate: [],
        gateProfiles: {
          standard: {
            protectedPaths: [],
            beforeGate: [],
            steps: [{ command: "pnpm test", surface: "local", firing: "every-phase" }],
          },
        },
        protectedPaths: ["knip.json"],
        // The auditor leaves a marker file each time it is spawned.
        planAuditor: { command: `touch ${marker}` },
        publish: { auto: false },
        review: { compliance: { enabled: false } },
      },
      null,
      2,
    ) + "\n"
  );
}

beforeEach(() => {
  origCwd = process.cwd();
  restoreGit = isolateGit();
  phaxHome = isolatePhaxHome();
  repo = mkdtempSync(join(tmpdir(), "phax-approve-env-"));
  markerDir = mkdtempSync(join(tmpdir(), "phax-approve-env-marker-"));
  marker = join(markerDir, "auditor-spawned");
  initTestRepo(repo, {
    initialBranch: "main",
    identity: { name: "phax test", email: "test@phax.test" },
  });
  writeRepoFile("README.md", "# fixture\n");
  writeRepoFile("knip.json", "{}\n");
  writeRepoFile("phax.json", phaxJson());
  writeRepoFile(SPEC, SPEC_BODY);
  writeRepoFile(PLAN, PLAN_BODY);
  git(["add", "-A"]);
  git(["commit", "-q", "-m", "chore: fixture"]);
  process.chdir(repo);
});

afterEach(() => {
  process.chdir(origCwd);
  removeTempDir(repo);
  removeTempDir(markerDir);
  phaxHome.restore();
  restoreGit();
});

describe("artifact approve ignores the lint's warnings and environment checks", () => {
  it(
    "approves a plan with only warnings and environment errors, and never spawns the auditor",
    { timeout: 60_000 },
    async () => {
      const spec = await phaxCall(["artifact", "approve", SPEC, "--by", "operator"]);
      expect(spec.code, spec.err).toBe(0);

      // The fixture holds what it claims: the lint reports each of these findings, and it spawns
      // the registered auditor.
      const lint = await phaxCall(["plans", "lint", PLAN]);
      expect(lint.out).toMatch(/warning\s+commands\s+phase-01\s+.*cargo build --release/);
      expect(lint.out).toMatch(/warning\s+files\s+phase-01\s+`knip.json` is planned but protected/);
      expect(lint.out).toMatch(/error\s+commands\s+-\s+.*make deploy/);
      expect(lint.out).toMatch(new RegExp(`error\\s+models\\s+phase-01\\s+.*${UNROUTED_MODEL}`));
      expect(lint.out).not.toMatch(/error\s+(structure|tests|interactive|acceptance)\s/);
      expect(existsSync(marker)).toBe(true);
      rmSync(marker);

      const result = await phaxCall(["artifact", "approve", PLAN, "--by", "operator"]);

      expect(result.code, result.err).toBe(0);
      expect(readFileSync(join(repo, PLAN), "utf8")).toMatch(/^status: Approved$/m);
      expect(existsSync(join(repo, PLAN_RECORD))).toBe(true);
      expect(existsSync(marker)).toBe(false);
    },
  );
});
