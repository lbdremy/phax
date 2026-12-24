// A temporary repository that holds a copy of scripts/security/, with stub audit tools on PATH.
//
// The audit scripts resolve their repository root from their own location, so the copy under
// <tmp>/scripts/security/ audits <tmp>, never the real repository. A run gets an explicit
// environment: PATH is the stub directory plus /usr/bin:/bin, HOME is a directory under <tmp>,
// and the global and system git config are switched off. No test using this fixture runs a real
// audit tool, reads a token or reaches the network.
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  boundedOutput,
  boundedSpawn,
  GIT_BOUND_MS,
  SCRIPT_BOUND_MS,
} from "../../helpers/boundedSpawn.js";
import { initTestRepo } from "../../helpers/testRepo.js";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const BASH = "/bin/bash";

/** One line of findings.jsonl. */
export interface AuditFinding {
  readonly check: string;
  readonly severity: string;
  readonly title: string;
  readonly detail: string;
}

/** The temporary repository: every path is absolute and under `dir`. */
export interface AuditRepo {
  readonly dir: string;
  readonly home: string;
  /** Where the stub tools live; first on PATH. */
  readonly binDir: string;
  /** Every stub appends `<name> <args…>` here. */
  readonly callsLog: string;
  /** AUDIT_OUT_DIR of every run. */
  readonly outDir: string;
  /** The copy of scripts/security/. */
  readonly scriptsDir: string;
}

/** What a run of run-audit.sh answers. */
interface AuditRun {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
  /** The parsed lines of findings.jsonl; empty when the file does not exist. */
  readonly findings: readonly AuditFinding[];
  /** The lines of calls.log; empty when no stub ran. */
  readonly calls: readonly string[];
}

function git(repo: AuditRepo, ...args: readonly string[]): string {
  return boundedOutput("git", args, {
    boundMs: GIT_BOUND_MS,
    cwd: repo.dir,
    env: {
      PATH: process.env["PATH"] ?? "/usr/bin:/bin",
      HOME: repo.home,
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_NOSYSTEM: "1",
    },
  });
}

/**
 * Make the repository: a temp dir with a copy of the repository's scripts/security/*.sh (read at
 * call time, so a later change to a script is copied), `git init`, a local identity, and a commit
 * of one seed file. The copied scripts are not committed. The temp dir is made under `parent` when
 * one is given, and under the system temp dir otherwise.
 */
export function makeAuditRepo(parent: string = tmpdir()): AuditRepo {
  const dir = realpathSync(mkdtempSync(join(parent, "phax-audit-")));
  const repo: AuditRepo = {
    dir,
    home: join(dir, "home"),
    binDir: join(dir, "bin"),
    callsLog: join(dir, "calls.log"),
    outDir: join(dir, "out"),
    scriptsDir: join(dir, "scripts", "security"),
  };
  mkdirSync(repo.home, { recursive: true });
  mkdirSync(repo.binDir, { recursive: true });
  mkdirSync(repo.scriptsDir, { recursive: true });
  const source = join(REPO_ROOT, "scripts", "security");
  for (const name of readdirSync(source)) {
    if (name.endsWith(".sh")) copyFileSync(join(source, name), join(repo.scriptsDir, name));
  }
  initTestRepo(dir, { identity: { name: "Audit Test", email: "audit@example.invalid" } });
  writeRepoFile(repo, "seed.txt", "seed\n");
  commitFiles(repo, ["seed.txt"], "seed");
  return repo;
}

/** Write a file under the repository, creating its directories. Nothing is committed. */
export function writeRepoFile(repo: AuditRepo, rel: string, content: string): void {
  const path = join(repo.dir, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

/** Commit exactly the named files. */
export function commitFiles(repo: AuditRepo, rels: readonly string[], message: string): void {
  git(repo, "add", "--", ...rels);
  git(repo, "commit", "--quiet", "-m", message);
}

/**
 * Install an executable `#!/bin/sh` stub named `name` in the stub directory. Before `script` runs,
 * the stub appends `<name> <args…>` to calls.log. `script` sees the stub's own arguments.
 */
export function installStub(repo: AuditRepo, name: string, script: string): void {
  const body = ["#!/bin/sh", `printf '%s\\n' "${name} $*" >> '${repo.callsLog}'`, script, ""].join(
    "\n",
  );
  const path = join(repo.binDir, name);
  writeFileSync(path, body);
  chmodSync(path, 0o755);
}

function parseFinding(line: string): AuditFinding {
  const value: unknown = JSON.parse(line);
  if (typeof value !== "object" || value === null) throw new Error(`not an object: ${line}`);
  const field = (key: string): string => {
    const text: unknown = Reflect.get(value, key);
    if (typeof text !== "string") throw new Error(`findings.jsonl line lacks "${key}": ${line}`);
    return text;
  };
  return {
    check: field("check"),
    severity: field("severity"),
    title: field("title"),
    detail: field("detail"),
  };
}

function linesOf(path: string): string[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => line !== "");
}

/**
 * Run `bash <tmp>/scripts/security/run-audit.sh …args` from `cwd`, the temp dir by default. The
 * environment is explicit: PATH is the stub directory then /usr/bin:/bin, HOME is under the temp
 * dir, AUDIT_OUT_DIR is `<tmp>/out`, NO_COLOR=1, FAIL_ON=high, then `extraEnv`.
 */
export function runAudit(
  repo: AuditRepo,
  args: readonly string[],
  extraEnv: Readonly<Record<string, string>> = {},
  cwd: string = repo.dir,
): AuditRun {
  const result = boundedSpawn(BASH, [join(repo.scriptsDir, "run-audit.sh"), ...args], {
    boundMs: SCRIPT_BOUND_MS,
    cwd,
    env: {
      PATH: `${repo.binDir}:/usr/bin:/bin`,
      HOME: repo.home,
      AUDIT_OUT_DIR: repo.outDir,
      NO_COLOR: "1",
      FAIL_ON: "high",
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_NOSYSTEM: "1",
      ...extraEnv,
    },
  });
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
    findings: linesOf(join(repo.outDir, "findings.jsonl")).map(parseFinding),
    calls: linesOf(repo.callsLog),
  };
}
