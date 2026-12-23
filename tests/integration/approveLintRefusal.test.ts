/**
 * `phax artifact approve` refuses a plan with a plan-intrinsic lint error (spec run-robustness
 * §5.10): exit 12, the errors listed as `phax plans lint` words them, the lint named as the check
 * to rerun, and nothing written. Every test is frozen with `it.fails` until phase-10 passes it.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
const SPEC_RECORD = "docs/specs/approvals/2612230900-tally-counter.json";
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

const TEST_LINE_OK =
  "- the counter counts up — small · example · the count after two increments · in-phase";
const TEST_LINE_BAD =
  "- the counter counts up -- small · example · the count after two increments · in-phase";

function planMd(testLine: string): string {
  return `---
status: Draft
source-spec: ${SPEC}
completes-spec: true
---
# Tally

Count things, as the spec says.

## Gate profile

\`standard\`

## Required commands

- (none)

## phase-01 — Count {#phase-01-count}

**Recommended model:** claude-sonnet-5-5
**Recommended effort:** medium
**Assignment reason:** A small change.

### Detailed instructions

- Add the counter.

### Planned files to create

- src/counter.ts

### Planned files to edit

- (none)

### Optional files that may be edited

- (none)

### Test strategy

${testLine}

### Commit subject

feat: count

### Commit body

Adds the counter.
`;
}

let repo: string;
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

/** Commits both artifacts as Drafts, then approves the spec through the CLI, which records it. */
async function seed(planPath: string, testLine: string): Promise<void> {
  writeRepoFile(SPEC, SPEC_BODY);
  writeRepoFile(planPath, planMd(testLine));
  git(["add", "-A"]);
  git(["commit", "-q", "-m", "chore: fixture"]);
  const spec = await phaxCall(["artifact", "approve", SPEC, "--by", "operator"]);
  // The spec's approval must have recorded, or a refused plan below would prove nothing.
  expect(spec.code, spec.err).toBe(0);
  expect(existsSync(join(repo, SPEC_RECORD))).toBe(true);
}

beforeEach(() => {
  origCwd = process.cwd();
  restoreGit = isolateGit();
  phaxHome = isolatePhaxHome();
  repo = mkdtempSync(join(tmpdir(), "phax-approve-lint-"));
  initTestRepo(repo, {
    initialBranch: "main",
    identity: { name: "phax test", email: "test@phax.test" },
  });
  writeRepoFile("README.md", "# fixture\n");
  process.chdir(repo);
});

afterEach(() => {
  process.chdir(origCwd);
  removeTempDir(repo);
  phaxHome.restore();
  restoreGit();
});

describe("artifact approve refuses a plan-intrinsic lint error", { timeout: 60_000 }, () => {
  // ac-approve-refuses-slug
  it.fails("refuses a plan whose slug differs from its spec's, and writes nothing", async () => {
    const plan = "docs/plans/2612230901-tally-plan.md";
    await seed(plan, TEST_LINE_OK);
    const before = readFileSync(join(repo, plan), "utf8");
    const head = git(["rev-parse", "HEAD"]);

    const result = await phaxCall(["artifact", "approve", plan, "--by", "operator"]);

    expect(result.code).toBe(12);
    expect(result.err).toContain(
      "is not approved, because `phax plans lint` reports 1 error in it",
    );
    expect(result.err).toMatch(
      /error\s+structure\s+-\s+the slug `tally` differs from the source spec's slug `tally-counter`/,
    );
    expect(result.err).toContain(`phax plans lint ${plan}`);
    expect(readFileSync(join(repo, plan), "utf8")).toBe(before);
    expect(existsSync(join(repo, "docs/plans/approvals/2612230901-tally-plan.json"))).toBe(false);
    expect(git(["rev-parse", "HEAD"])).toBe(head);
  });

  // ac-approve-refuses-test-line
  it.fails("refuses a plan with a malformed test line, and writes nothing", async () => {
    const plan = "docs/plans/2612230902-tally-counter-plan.md";
    await seed(plan, TEST_LINE_BAD);
    const before = readFileSync(join(repo, plan), "utf8");
    const head = git(["rev-parse", "HEAD"]);

    const result = await phaxCall(["artifact", "approve", plan, "--by", "operator"]);

    expect(result.code).toBe(12);
    expect(result.err).toMatch(/error\s+tests\s+phase-01/);
    expect(readFileSync(join(repo, plan), "utf8")).toBe(before);
    expect(existsSync(join(repo, "docs/plans/approvals/2612230902-tally-counter-plan.json"))).toBe(
      false,
    );
    expect(git(["rev-parse", "HEAD"])).toBe(head);
  });
});
