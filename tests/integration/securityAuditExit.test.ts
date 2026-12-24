import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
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
let sandbox: string | undefined;

// The run's PATH is the stub directory plus /usr/bin:/bin, so deps-audit.sh finds no node to read
// pnpm's counters. This stub hands over to the node that runs the tests.
function fresh(): AuditRepo {
  repo = makeAuditRepo();
  installStub(repo, "node", `exec '${process.execPath}' "$@"`);
  return repo;
}

afterEach(() => {
  removeTempDir(repo?.dir);
  removeTempDir(sandbox);
  repo = undefined;
  sandbox = undefined;
});

// A repository made inside a sandbox dir that holds a marker file. An AUDIT_OUT_DIR that names an
// ancestor of the repository then reaches the sandbox, never the system temp dir.
function sandboxed(): { readonly r: AuditRepo; readonly box: string; readonly marker: string } {
  const box = realpathSync(mkdtempSync(join(tmpdir(), "phax-audit-box-")));
  sandbox = box;
  const marker = join(box, "marker.txt");
  writeFileSync(marker, "keep\n");
  const r = makeAuditRepo(box);
  repo = r;
  installStub(r, "node", `exec '${process.execPath}' "$@"`);
  return { r, box, marker };
}

/** Every entry under `dir`, recursively, as sorted relative paths. */
function treeOf(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: "utf8" }).toSorted();
}

interface UnsafeRow {
  readonly name: string;
  /** AUDIT_OUT_DIR, the cwd of the run and any extra environment. */
  readonly setup: (
    r: AuditRepo,
    box: string,
  ) => { readonly out: string; readonly cwd: string; readonly env?: Record<string, string> };
}

// Every row names the repository, an ancestor of it, $HOME or an ancestor of $HOME, all inside the
// sandbox. `/` is refused by the same rule, but no row runs it, so that a regression cannot delete
// from the root of the machine.
const unsafeRows: readonly UnsafeRow[] = [
  { name: ". from the repository root", setup: (r) => ({ out: ".", cwd: r.dir }) },
  {
    name: ".. from a folder of the repository",
    setup: (r) => {
      const sub = join(r.dir, "sub");
      mkdirSync(sub);
      return { out: "..", cwd: sub };
    },
  },
  { name: "$REPO_ROOT/.", setup: (r) => ({ out: `${r.dir}/.`, cwd: r.dir }) },
  {
    name: "a symlink to the repository",
    setup: (r, box) => {
      const link = join(box, "repo-link");
      symlinkSync(r.dir, link);
      return { out: link, cwd: r.dir };
    },
  },
  {
    name: "a symlink to the repository with a trailing slash",
    setup: (r, box) => {
      const link = join(box, "repo-link");
      symlinkSync(r.dir, link);
      return { out: `${link}/`, cwd: r.dir };
    },
  },
  { name: ".. from the repository root", setup: (r) => ({ out: "..", cwd: r.dir }) },
  {
    name: "an ancestor of $HOME",
    setup: (r, box) => {
      const home = join(box, "h", "deeper");
      mkdirSync(home, { recursive: true });
      return { out: join(box, "h"), cwd: r.dir, env: { HOME: home } };
    },
  },
];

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

  it.each(unsafeRows)("an AUDIT_OUT_DIR of $name exits 2 and deletes nothing", ({ setup }) => {
    const { r, box, marker } = sandboxed();
    const { out, cwd, env } = setup(r, box);
    const before = treeOf(box);

    const run = runAudit(r, ["deps"], { AUDIT_OUT_DIR: out, ...env }, cwd);

    expect(run.status).toBe(2);
    expect(run.stderr).toContain("refusing to clear unsafe AUDIT_OUT_DIR");
    expect(treeOf(box)).toEqual(before);
    expect(readFileSync(marker, "utf8")).toBe("keep\n");
    expect(run.calls).toEqual([]);
  });

  it("a relative AUDIT_OUT_DIR inside the repository is emptied and holds the report", () => {
    const { r } = sandboxed();
    installStub(r, "pnpm", `printf '%s\\n' '${CLEAN_AUDIT}'`);
    mkdirSync(join(r.dir, "reports"));
    writeFileSync(join(r.dir, "reports", "stale.txt"), "old\n");

    const run = runAudit(r, ["deps"], { AUDIT_OUT_DIR: "reports" });

    expect(run.status).toBe(0);
    expect(existsSync(join(r.dir, "reports", "stale.txt"))).toBe(false);
    expect(existsSync(join(r.dir, "reports", "report.md"))).toBe(true);
    expect(readFileSync(join(r.dir, "seed.txt"), "utf8")).toBe("seed\n");
  });

  it("an empty AUDIT_OUT_DIR exits 2", () => {
    const r = fresh();

    const run = runAudit(r, ["deps"], { AUDIT_OUT_DIR: "" });

    expect(run.status).toBe(2);
  });
});
