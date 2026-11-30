import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isolateGit } from "../helpers/isolateGit.js";
import { isolatePhaxHome, phaxHomeEnv } from "../helpers/isolatePhaxHome.js";
import { disableGitAutoMaintenance, removeTempDir } from "../helpers/tempGit.js";
import {
  type BoundedExit,
  CLI_BOUND_MS,
  CLI_LAUNCHER,
  GIT_BOUND_MS,
  boundedOutput,
  boundedSpawn,
  cliArgs,
} from "../helpers/boundedSpawn.js";

// PHAX_HOME at the CLI's edge: phax's program variable, decoded once by the runner. Every located
// command but `completions` refuses an empty or relative PHAX_HOME at the decode, and an existing
// non-directory in the program preflight, with exit 2 before it reads or writes anything; under
// --json the refusal is one refused line from source env. A set PHAX_HOME that passes is said once
// on stderr. Each test spawns `tsx src/cli/main.ts` in a temporary repository with a temporary
// HOME and git configuration.

let repo: string;
let home: string;
let restoreHome: () => void;
let restoreGit: () => void;
const extraDirs: string[] = [];

function runCli(args: readonly string[], phaxHome: string | undefined): BoundedExit {
  return boundedSpawn(CLI_LAUNCHER, cliArgs(...args), {
    boundMs: CLI_BOUND_MS,
    cwd: repo,
    env: { ...phaxHomeEnv(), ...(phaxHome === undefined ? {} : { PHAX_HOME: phaxHome }) },
  });
}

function tempDir(prefix: string): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  extraDirs.push(dir);
  return dir;
}

/** An existing regular file in the repository: a PHAX_HOME that names no directory. */
function regularFile(): string {
  const file = join(repo, "not-a-dir");
  writeFileSync(file, "x");
  return file;
}

/** Every entry under `dir`, recursively, sorted; the repository's `.git` folder left out. */
function listing(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((name) => name !== ".git" && !name.startsWith(".git/"))
    .toSorted();
}

/** Each non-empty line of a `--json` call's stderr, parsed. */
function jsonLines(stderr: string): unknown[] {
  return stderr
    .split("\n")
    .filter((each) => each !== "")
    .map((each): unknown => JSON.parse(each));
}

beforeEach(() => {
  restoreGit = isolateGit();
  ({ home, restore: restoreHome } = isolatePhaxHome());
  repo = tempDir("phax-home-env-repo-");
  boundedOutput("git", ["init", "-q"], { cwd: repo, boundMs: GIT_BOUND_MS });
  disableGitAutoMaintenance(repo);
});

afterEach(() => {
  restoreHome();
  restoreGit();
  for (const dir of extraDirs.splice(0)) removeTempDir(dir);
});

describe("an invalid PHAX_HOME", () => {
  it.each([
    ["empty", () => ""],
    ["a tilde path", () => "~/phax-ci"],
    ["a relative path", () => "relative/dir"],
    ["an existing regular file", () => regularFile()],
  ])("is refused as %s, exit 2, before anything is read or written", (_name, value) => {
    const phaxHome = value();
    const result = runCli(["validate"], phaxHome);
    expect(result.status).toBe(2);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain(
      `PHAX_HOME must be an absolute path to a directory, got "${phaxHome}"`,
    );
    expect(readdirSync(join(home, ".phax"))).toEqual([]);
    expect(existsSync(join(repo, "relative"))).toBe(false);
    expect(existsSync(join(repo, "~"))).toBe(false);
  });

  it.each([
    ["an unexpanded tilde path, at the decode", () => "~/phax-ci"],
    ["an existing regular file, in the preflight", () => regularFile()],
  ])("ac-refusal-json: is one refused line under --json from source env, as %s", (_name, value) => {
    const phaxHome = value();
    const result = runCli(["validate", "--json"], phaxHome);
    expect(result.status).toBe(2);
    expect(jsonLines(result.stderr)).toEqual([
      {
        kind: "refused",
        source: "env",
        path: ["PHAX_HOME"],
        expected: "an absolute path to a directory",
        text: `PHAX_HOME must be an absolute path to a directory, got "${phaxHome}"`,
        exit: 2,
      },
    ]);
  });

  it.each([
    ["a tilde path", () => "~/phax-ci"],
    ["empty", () => ""],
    ["an existing regular file", () => regularFile()],
  ])(
    "ac-home-refusal: refuses run --plan as %s, exit 2, with no run, lock or registry entry",
    (_name, value) => {
      const phaxHome = value();
      writeFileSync(join(repo, "plan.md"), "# A plan\n");
      const repoBefore = listing(repo);
      const result = runCli(["run", "--plan", "plan.md"], phaxHome);
      expect(result.status).toBe(2);
      expect(result.stdout).toBe("");
      expect(result.stderr).toContain(
        `PHAX_HOME must be an absolute path to a directory, got "${phaxHome}"`,
      );
      expect(listing(join(home, ".phax"))).toEqual([]);
      expect(listing(repo)).toEqual(repoBefore);
    },
  );

  it.each([
    [["completions", "zsh"]],
    [["--help"]],
    [["--version"]],
    [["--usage"]],
    [["--json-schema"]],
  ])("ac-home-free: neither refuses nor announces %j", (args) => {
    for (const phaxHome of ["relative/dir", regularFile()]) {
      const result = runCli(args, phaxHome);
      expect(result.status, `${args.join(" ")} under PHAX_HOME=${phaxHome}`).toBe(0);
      expect(result.stderr).not.toContain("must be an absolute path");
      expect(result.stderr).not.toContain("phax home:");
      expect(result.stdout).not.toContain("phax home:");
    }
  });
});

describe("the moved home's notice", () => {
  it("ac-notice: is exactly one stderr line naming the home, and stdout is unchanged", () => {
    const phaxHome = tempDir("phax-home-env-home-");
    const result = runCli(["ls"], phaxHome);
    const notice = `phax home: ${phaxHome} (PHAX_HOME)`;
    expect(result.stderr.split("\n").filter((each) => each.startsWith("phax home:"))).toEqual([
      notice,
    ]);
    expect(result.stdout).toBe(runCli(["ls"], undefined).stdout);
  });

  it("ac-notice: is one note line under --json, and stdout is unchanged", () => {
    const phaxHome = tempDir("phax-home-env-home-");
    const result = runCli(["ls", "--json"], phaxHome);
    const notes = jsonLines(result.stderr).filter((each) =>
      JSON.stringify(each).includes("phax home:"),
    );
    expect(notes).toEqual([{ kind: "note", text: `phax home: ${phaxHome} (PHAX_HOME)` }]);
    expect(result.stdout).toBe(runCli(["ls", "--json"], undefined).stdout);
  });

  it("ac-notice: is not written when the preflight refuses an existing file", () => {
    for (const args of [["ls"], ["ls", "--json"]]) {
      const result = runCli(args, regularFile());
      expect(result.status).toBe(2);
      expect(result.stderr).not.toContain("phax home:");
      expect(result.stdout).toBe("");
    }
  });

  it("is not written when PHAX_HOME is unset", () => {
    const result = runCli(["ls"], undefined);
    expect(result.stderr).not.toContain("phax home:");
    expect(result.stdout).not.toContain("phax home:");
  });
});
