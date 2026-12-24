import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { installStub, makeAuditRepo, runAudit } from "../fixtures/securityAudit/toolkit.js";
import type { AuditRepo } from "../fixtures/securityAudit/toolkit.js";
import { removeTempDir } from "../helpers/tempGit.js";

// The exit status of run-audit.sh: 0 clean, 1 a finding at or above FAIL_ON, 2 usage.

const CLEAN_AUDIT = '{"metadata":{"vulnerabilities":{"critical":0,"high":0,"moderate":0,"low":0}}}';
const MODERATE_AUDIT =
  '{"metadata":{"vulnerabilities":{"critical":0,"high":0,"moderate":1,"low":0}}}';

let repo: AuditRepo | undefined;

// The run's PATH is the stub directory plus /usr/bin:/bin, so deps-audit.sh finds no node to read
// pnpm's counters. This stub hands over to the node that runs the tests.
function fresh(): AuditRepo {
  repo = makeAuditRepo();
  installStub(repo, "node", `exec '${process.execPath}' "$@"`);
  return repo;
}

afterEach(() => {
  removeTempDir(repo?.dir);
  repo = undefined;
});

describe("security audit exit status", () => {
  it("a clean run exits 0 with no high finding", () => {
    const r = fresh();
    installStub(r, "pnpm", `printf '%s\\n' '${CLEAN_AUDIT}'`);

    const run = runAudit(r, ["deps", "secrets"]);

    expect(run.status).toBe(0);
    expect(run.findings.some((f) => f.severity === "high")).toBe(false);
  });

  it.each([
    { failOn: "high", status: 0 },
    { failOn: "med", status: 1 },
    { failOn: "none", status: 0 },
  ])("a med-only run exits $status under FAIL_ON=$failOn", ({ failOn, status }) => {
    const r = fresh();
    installStub(r, "pnpm", `printf '%s\\n' '${MODERATE_AUDIT}'`);

    const run = runAudit(r, ["deps"], { FAIL_ON: failOn });

    expect(run.findings.some((f) => f.severity === "med")).toBe(true);
    expect(run.findings.some((f) => f.severity === "high")).toBe(false);
    expect(run.status).toBe(status);
  });

  it("an AUDIT_OUT_DIR at the repository root exits 2 and leaves the repository intact", () => {
    const r = fresh();

    const run = runAudit(r, ["deps"], { AUDIT_OUT_DIR: r.dir });

    expect(run.status).toBe(2);
    expect(existsSync(join(r.dir, "seed.txt"))).toBe(true);
    expect(readFileSync(join(r.dir, "seed.txt"), "utf8")).toBe("seed\n");
    expect(existsSync(join(r.dir, ".git"))).toBe(true);
    expect(existsSync(join(r.scriptsDir, "run-audit.sh"))).toBe(true);
  });

  it("an empty AUDIT_OUT_DIR exits 2", () => {
    const r = fresh();

    const run = runAudit(r, ["deps"], { AUDIT_OUT_DIR: "" });

    expect(run.status).toBe(2);
  });
});
