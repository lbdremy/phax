import { createHash } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  commitFiles,
  installStub,
  makeAuditRepo,
  runAudit,
  writeRepoFile,
} from "../fixtures/securityAudit/toolkit.js";
import type { AuditFinding, AuditRepo } from "../fixtures/securityAudit/toolkit.js";
import { removeTempDir } from "../helpers/tempGit.js";

// Acceptance tests for the security audit toolkit (scripts/security/), frozen as expected failures
// until the toolkit fails closed. Every run is in a temporary repository with stub tools on PATH.

const SEMGREP_ERRORS = 'echo "semgrep: rules could not be fetched" >&2\nexit 2';

const AUDIT_JSON = '{"metadata":{"vulnerabilities":{"critical":0,"high":0,"moderate":0,"low":0}}}';

// gitleaks: finds one secret, and exits 1, only when asked to scan without git history.
const GITLEAKS_NO_GIT = [
  'args="$*"',
  'report=""',
  'while [ "$#" -gt 0 ]; do',
  '  if [ "$1" = "--report-path" ]; then report="$2"; fi',
  "  shift",
  "done",
  'case " $args " in',
  "  *' --no-git '*)",
  '    if [ -n "$report" ]; then printf \'[{"RuleID":"generic-api-key"}]\\n\' > "$report"; fi',
  "    exit 1;;",
  "esac",
  'if [ -n "$report" ]; then printf \'[]\\n\' > "$report"; fi',
  "exit 0",
].join("\n");

let repo: AuditRepo | undefined;

function fresh(): AuditRepo {
  repo = makeAuditRepo();
  return repo;
}

afterEach(() => {
  removeTempDir(repo?.dir);
  repo = undefined;
});

function text(finding: AuditFinding): string {
  return `${finding.title} ${finding.detail}`;
}

describe("security audit toolkit: a failure is a finding (ac-audit-crash)", () => {
  it("a check that exits 3 and a semgrep that errors are high findings; the audit exits 1", () => {
    const r = fresh();
    writeFileSync(join(r.scriptsDir, "deps-audit.sh"), "exit 3\n");
    installStub(r, "semgrep", SEMGREP_ERRORS);

    const run = runAudit(r, ["deps", "code"]);

    expect(
      run.findings.some(
        (f) => f.check === "deps" && f.severity === "high" && text(f).includes("3"),
      ),
    ).toBe(true);
    expect(
      run.findings.some(
        (f) => f.check === "code" && f.severity === "high" && /semgrep/i.test(text(f)),
      ),
    ).toBe(true);
    expect(run.status).toBe(1);
  });

  // A check that crashes before finish_check exits 1 or 2 with no finding of its own: bash exits
  // 1 on an unbound variable under `set -u`, and 2 on a syntax error or builtin misuse.
  const unmatched = [
    {
      name: "dies on an unbound variable",
      script: 'set -uo pipefail\necho "$NOT_SET_ANYWHERE"\n',
      status: 1,
    },
    {
      name: "exits 1 with only a low finding",
      script: [
        "set -uo pipefail",
        'source "$(dirname "$0")/lib.sh"',
        'CHECK_NAME="deps"',
        'finding low "a low finding"',
        "exit 1",
        "",
      ].join("\n"),
      status: 1,
    },
    {
      name: "exits 2 with only a med finding",
      script: [
        "set -uo pipefail",
        'source "$(dirname "$0")/lib.sh"',
        'CHECK_NAME="deps"',
        'finding med "a med finding"',
        "exit 2",
        "",
      ].join("\n"),
      status: 2,
    },
    { name: "exits 2 with no finding", script: "exit 2\n", status: 2 },
  ];

  it.each(unmatched)("a check that $name is a high finding; the audit exits 1", (row) => {
    const r = fresh();
    writeFileSync(join(r.scriptsDir, "deps-audit.sh"), row.script);

    const run = runAudit(r, ["deps"]);

    expect(run.findings).toContainEqual({
      check: "deps",
      severity: "high",
      title: `check exited ${row.status} without a matching finding`,
      detail: expect.stringContaining("deps-audit.sh"),
    });
    expect(run.status).toBe(1);
  });

  it("a check that exits 1 with its own med finding adds no high finding", () => {
    const r = fresh();
    writeFileSync(
      join(r.scriptsDir, "deps-audit.sh"),
      [
        "set -uo pipefail",
        'source "$(dirname "$0")/lib.sh"',
        'CHECK_NAME="deps"',
        'finding med "a med finding"',
        "finish_check",
        "",
      ].join("\n"),
    );

    const run = runAudit(r, ["deps"]);

    expect(run.findings.map((f) => f.severity)).toEqual(["med"]);
    expect(run.status).toBe(0);
  });
});

describe("security audit toolkit: an unknown check (ac-audit-unknown)", () => {
  it("exits non-zero before running any check", () => {
    const r = fresh();
    for (const tool of ["pnpm", "npm", "semgrep", "gitleaks", "osv-scanner"]) {
      installStub(r, tool, "exit 0");
    }

    const run = runAudit(r, ["secretz"]);

    expect(run.status).not.toBe(0);
    expect(run.calls).toEqual([]);
  });
});

describe("security audit toolkit: a fresh output directory (ac-audit-fresh)", () => {
  it("removes a stale semgrep.json, and a failing semgrep is a high finding", () => {
    const r = fresh();
    mkdirSync(r.outDir, { recursive: true });
    const stale = join(r.outDir, "semgrep.json");
    writeFileSync(stale, '{"results":[{"check_id":"old"}]}');
    installStub(r, "semgrep", SEMGREP_ERRORS);

    const run = runAudit(r, ["code"]);

    expect(existsSync(stale)).toBe(false);
    expect(
      run.findings.some(
        (f) => f.check === "code" && f.severity === "high" && /semgrep/i.test(text(f)),
      ),
    ).toBe(true);
  });
});

describe("security audit toolkit: each check covers what it claims (ac-audit-coverage)", () => {
  it("(1) the built-in secret scan finds a committed private key header", () => {
    const r = fresh();
    writeRepoFile(
      r,
      "keys/id.txt",
      "-----BEGIN RSA PRIVATE KEY-----\nMIIB\n-----END RSA PRIVATE KEY-----\n",
    );
    commitFiles(r, ["keys/id.txt"], "add key");

    const run = runAudit(r, ["secrets"]);

    expect(
      run.findings.some(
        (f) => f.check === "secrets" && f.severity === "high" && text(f).includes("keys/id.txt"),
      ),
    ).toBe(true);
  });

  it("(2) gitleaks also scans uncommitted files (--no-git)", () => {
    const r = fresh();
    installStub(r, "gitleaks", GITLEAKS_NO_GIT);
    writeRepoFile(r, "notes/leak.txt", "not committed\n");

    const run = runAudit(r, ["secrets"]);

    expect(
      run.calls.some((line) => line.startsWith("gitleaks ") && line.includes("--no-git")),
    ).toBe(true);
    expect(run.findings.some((f) => f.check === "secrets" && f.severity === "high")).toBe(true);
  });

  it("(3) the code scan reads npm/bin/phax, a file with no extension", () => {
    const r = fresh();
    writeRepoFile(r, "npm/bin/phax", '#!/usr/bin/env node\neval("1 + 1");\n');
    commitFiles(r, ["npm/bin/phax"], "add launcher");

    const run = runAudit(r, ["code"]);

    expect(run.findings.some((f) => f.check === "code" && text(f).includes("npm/bin/phax"))).toBe(
      true,
    );
  });

  it("(4) the code scan reads a .mts source file", () => {
    const r = fresh();
    writeRepoFile(r, "src/x.mts", 'export const v = eval("1 + 1");\n');
    commitFiles(r, ["src/x.mts"], "add module");

    const run = runAudit(r, ["code"]);

    expect(run.findings.some((f) => f.check === "code" && text(f).includes("src/x.mts"))).toBe(
      true,
    );
  });

  it("(5) an installer that follows a redirect and names github.com gets a redirect finding", () => {
    const r = fresh();
    writeRepoFile(
      r,
      "npm/bin/phax",
      [
        "#!/usr/bin/env node",
        'const https = require("node:https");',
        'const { createHash } = require("node:crypto");',
        "// https://github.com/example/phax/releases/download/v1/phax",
        "https.get(url, (res) => {",
        "  if (res.headers.location) https.get(res.headers.location, () => createHash('sha256'));",
        "});",
        "",
      ].join("\n"),
    );
    commitFiles(r, ["npm/bin/phax"], "add installer");

    const run = runAudit(r, ["release"]);

    expect(run.findings.some((f) => f.check === "release" && /redirect/i.test(f.title))).toBe(true);
  });

  it("(6) a checksum sidecar naming a file outside dist/release is a high finding and is not hashed", () => {
    const r = fresh();
    const payload = "binary\n";
    writeRepoFile(r, "dist/x", payload);
    const sum = createHash("sha256").update(payload).digest("hex");
    writeRepoFile(r, "dist/release/x.sha256", `${sum}  ../x\n`);

    const run = runAudit(r, ["release"]);

    expect(
      run.findings.some(
        (f) => f.check === "release" && f.severity === "high" && text(f).includes("x.sha256"),
      ),
    ).toBe(true);
    expect(run.stderr).not.toMatch(/checksum (OK|MISMATCH)[^\n]*\.\.\/x/i);
  });

  it("(7) pnpm audit is not limited to production dependencies", () => {
    const r = fresh();
    installStub(r, "pnpm", `printf '%s\\n' '${AUDIT_JSON}'`);

    const run = runAudit(r, ["deps"]);

    const line = run.calls.find((call) => call.startsWith("pnpm audit"));
    if (line === undefined) throw new Error("pnpm audit was never run");
    expect(line).not.toContain("--prod");
  });

  it("(8) the release check no longer writes npm-pack.json", () => {
    const r = fresh();
    writeRepoFile(r, "npm/package.json", '{"name":"phax","version":"0.0.0"}\n');
    installStub(r, "npm", 'echo "npm notice package.json"');

    runAudit(r, ["release"]);

    expect(existsSync(join(r.outDir, "npm-pack.json"))).toBe(false);
  });
});
