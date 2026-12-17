import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { traceGitProcesses } from "../helpers/gitProcessTrace.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { removeTempDir } from "../helpers/tempGit.js";
import { configureTestRepo, initTestRepo, setLocalConfig } from "../helpers/testRepo.js";

// The shared test repository helper: one git process for any number of keys, every key
// readable back through git, and no read of the operator's global config or ~/.phax.

let root: string;
let restoreGit: () => void;
const cleanups: Array<() => void> = [];

const git = (cwd: string, ...args: string[]): string =>
  boundedOutput("git", args, { boundMs: GIT_BOUND_MS, cwd });

beforeEach(() => {
  restoreGit = isolateGit();
  root = realpathSync(mkdtempSync(join(tmpdir(), "phax-test-repo-setup-")));
});

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  restoreGit();
  removeTempDir(root);
});

function listed(dir: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of git(dir, "config", "--local", "--list").split("\n")) {
    const at = line.indexOf("=");
    if (at > 0) map.set(line.slice(0, at), line.slice(at + 1));
  }
  return map;
}

function makeDir(name: string): string {
  const dir = join(root, name);
  mkdirSync(dir);
  return dir;
}

describe("initTestRepo process count", () => {
  it("starts at most two git processes for 3 keys and for 8 keys, and lists every key", async () => {
    const three = { "core.autocrlf": "true", "core.quotePath": "false", "x.tricky": "a b \\ c" };
    const eight = {
      ...three,
      "core.fileMode": "true",
      "core.ignoreCase": "false",
      "a.b.c": "sub value",
      "color.ui": "never",
      "pull.rebase": "false",
    };
    for (const [name, keys] of [
      ["three", three],
      ["eight", eight],
    ] as const) {
      const dir = makeDir(name);
      const trace = await traceGitProcesses(() =>
        Promise.resolve(initTestRepo(dir, { initialBranch: "main", keys })),
      );
      expect(trace.processes.length).toBeLessThanOrEqual(2);
      expect(trace.processes).toHaveLength(1);
      const config = listed(dir);
      // git lists variable names in lower case.
      for (const [key, value] of Object.entries(keys)) {
        expect(config.get(key.toLowerCase())).toBe(value);
      }
      expect(config.get("maintenance.auto")).toBe("false");
      expect(config.get("gc.auto")).toBe("0");
      expect(config.get("commit.gpgsign")).toBe("false");
      expect(config.get("user.name")).toBe("Ada Example");
    }
  });
});

describe("initTestRepo isolation", () => {
  it("commits as the test identity, reads no global init key, and leaves the global config and ~/.phax untouched", () => {
    const home = makeDir("home");
    mkdirSync(join(home, ".phax"));
    writeFileSync(join(home, ".phax", "marker"), "keep\n");
    // A global config `git init` does read: a default branch and a template directory whose
    // marker file it would copy into .git/. Only initTestRepo's own isolation keeps them out.
    const template = makeDir("hostile-template");
    writeFileSync(join(template, "hostile-marker"), "planted\n");
    const globalConfig = join(root, "global.gitconfig");
    writeFileSync(
      globalConfig,
      `[user]\n\tname = Someone Else\n[init]\n\tdefaultBranch = hostile\n\ttemplateDir = ${template}\n`,
    );
    const watched = [globalConfig, join(home, ".phax"), join(home, ".phax", "marker")];
    const before = watched.map((p) => statSync(p).mtimeMs);
    const contents = readFileSync(globalConfig, "utf8");

    const saved = {
      HOME: process.env["HOME"],
      GIT_CONFIG_GLOBAL: process.env["GIT_CONFIG_GLOBAL"],
    };
    process.env["HOME"] = home;
    process.env["GIT_CONFIG_GLOBAL"] = globalConfig;
    cleanups.push(() => {
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    });

    const repo = makeDir("repo");
    initTestRepo(repo);
    expect(git(repo, "symbolic-ref", "HEAD").trim()).not.toBe("refs/heads/hostile");
    expect(existsSync(join(repo, ".git", "hostile-marker"))).toBe(false);
    writeFileSync(join(repo, "a.txt"), "a\n");
    git(repo, "add", "-A");
    git(repo, "commit", "-m", "chore: a");

    expect(git(repo, "log", "-1", "--format=%an <%ae>").trim()).toBe(
      "Ada Example <ada@example.test>",
    );
    expect(readFileSync(globalConfig, "utf8")).toBe(contents);
    expect(readFileSync(join(home, ".phax", "marker"), "utf8")).toBe("keep\n");
    expect(watched.map((p) => statSync(p).mtimeMs)).toEqual(before);
  });

  it.skipIf(process.getuid?.() === 0)(
    "makes a repository with an unreadable ~/.gitconfig and ~/.phax (skipped when run as root, which reads them anyway)",
    () => {
      const home = makeDir("locked-home");
      const gitconfig = join(home, ".gitconfig");
      const phaxDir = join(home, ".phax");
      writeFileSync(gitconfig, "[user]\n\tname = Locked\n");
      mkdirSync(phaxDir);
      chmodSync(gitconfig, 0o000);
      chmodSync(phaxDir, 0o000);
      cleanups.push(() => {
        chmodSync(gitconfig, 0o600);
        chmodSync(phaxDir, 0o700);
      });
      const saved = process.env["HOME"];
      process.env["HOME"] = home;
      cleanups.push(() => {
        if (saved === undefined) delete process.env["HOME"];
        else process.env["HOME"] = saved;
      });
      const repo = makeDir("repo");
      expect(() => initTestRepo(repo)).not.toThrow();
    },
  );
});

describe("bare repositories, clones and refusals", () => {
  it("makes a bare repository and writes setLocalConfig into a fresh clone", () => {
    const bare = makeDir("remote.git");
    initTestRepo(bare, { bare: true, initialBranch: "main", identity: null });
    expect(listed(bare).get("gc.auto")).toBe("0");
    expect(listed(bare).has("user.name")).toBe(false);

    const clone = join(root, "clone");
    git(root, "clone", "--quiet", bare, clone);
    setLocalConfig(clone, {
      "maintenance.auto": "false",
      "gc.auto": "0",
      "remote.origin.note": "x",
    });
    const config = listed(clone);
    expect(config.get("gc.auto")).toBe("0");
    expect(config.get("remote.origin.note")).toBe("x");
  });

  it("creates a missing directory, nested ones included", () => {
    const repo = join(root, "not", "yet", "there");
    initTestRepo(repo, { initialBranch: "main" });
    expect(git(repo, "rev-parse", "--is-inside-work-tree").trim()).toBe("true");
  });

  it("gives a clone through configureTestRepo the keys initTestRepo gives, with no git process", async () => {
    const made = makeDir("made");
    initTestRepo(made, { initialBranch: "main", keys: { "core.quotePath": "false" } });
    const bare = makeDir("origin.git");
    initTestRepo(bare, { bare: true, initialBranch: "main", identity: null });
    const clone = join(root, "cloned");
    git(root, "clone", "--quiet", bare, clone);

    const trace = await traceGitProcesses(() =>
      Promise.resolve(configureTestRepo(clone, { keys: { "core.quotePath": "false" } })),
    );

    expect(trace.processes).toEqual([]);
    const cloned = listed(clone);
    for (const [key, value] of listed(made)) {
      if (key.startsWith("core.") && key !== "core.quotepath") continue;
      expect([key, cloned.get(key)]).toEqual([key, value]);
    }
  });

  it("refuses a bad key, a multi-line value and a directory that is no repository", () => {
    const repo = makeDir("repo");
    initTestRepo(repo);
    const before = readFileSync(join(repo, ".git", "config"), "utf8");
    expect(() => setLocalConfig(repo, { "ok.fine": "1", nodots: "x" })).toThrow(/"nodots"/);
    expect(() => setLocalConfig(repo, { "bad key.name": "x" })).toThrow(/"bad key\.name"/);
    expect(() => setLocalConfig(repo, { "a.b\nc.d": "x" })).toThrow(/unsafe|not a/);
    expect(() => setLocalConfig(repo, { "core.note": "one\ntwo" })).toThrow(/"core\.note"/);
    expect(readFileSync(join(repo, ".git", "config"), "utf8")).toBe(before);

    const plain = makeDir("plain");
    expect(() => setLocalConfig(plain, { "core.x": "1" })).toThrow(plain);
  });
});
