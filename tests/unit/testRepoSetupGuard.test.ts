import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// Test repositories get their local keys from tests/helpers/testRepo.ts (initTestRepo,
// configureTestRepo, setLocalConfig), with no git process per key. This test fails on a
// `git config <key> <value>` anywhere under tests/, whether the key is a literal or a variable and
// however the formatter splits the argv, unless the key is one a test plants on purpose (PLANTED)
// or the file still waits for its adoption phase (PENDING).

const TESTS = join(import.meta.dirname, "..");
// This file holds the matcher's own cases, which are config writes on purpose.
const SELF = relative(TESTS, import.meta.filename);

// The keys a test sets through git on purpose: the key is what the test is about. A key passed
// through a variable is listed as `<name>`, the variable's name.
const PLANTED: Readonly<Record<string, readonly string[]>> = {
  // A hook that refuses the commit is the behaviour under test.
  "integration/declaredStopClose.test.ts": ["core.hooksPath"],
  "integration/gitCommitTree.test.ts": ["core.hooksPath"],
  "integration/protectedPathsHandoff.test.ts": ["core.hooksPath"],
  // Hostile keys phax's git calls must ignore.
  "integration/gitWorktreeHardening.test.ts": [
    "core.hooksPath",
    "core.fsmonitor",
    "diff.external",
    "diff.planted.textconv",
  ],
  "integration/gitRecordsBranchContract.test.ts": [
    "log.showRoot",
    "core.quotePath",
    "log.showSignature",
  ],
  // A cleanup mode set mid-test, which the revision must survive.
  "integration/reviseArtifact.test.ts": ["commit.cleanup"],
  // The remote of a cached world, pointed at its copy.
  "integration/worldCache.test.ts": ["remote.origin.url"],
  // Each case sets the author identity key it reads back: the key is the behaviour under test.
  "integration/gitAuthorIdentity.test.ts": ["<key>"],
  // Each case sets the committer name key it reads back: the key is the behaviour under test.
  "integration/gitCommitterName.test.ts": ["<key>"],
  // Diff and colour keys a no-index diff must ignore: the keys are the behaviour under test.
  "integration/gitDiffNoIndex.test.ts": ["<key>"],
};

// The files the run's adoption phases have not converted yet. Each phase removes the files it
// converts; an entry whose file no longer sets a setup key fails below.
const PENDING: ReadonlySet<string> = new Set([]);

// A git argv that sets a key, matched over the whole file so a split argv still matches: a call to
// a git-named function or `sh` (with an optional cwd argument before the argv), or a call whose
// first argument is "git"; then "config", an optional "--local" or "--global", a key that is a
// non-flag string literal or an identifier, and a value after it. `--unset`, `--list`, `--get`
// and a read with no value do not match.
const CONFIG_WRITE = new RegExp(
  String.raw`(?:\b(?:\w*git\w*|sh)\s*\(\s*(?:[\w.]+\s*,\s*)?|\(\s*["']git["']\s*,\s*)` +
    String.raw`\[?\s*["']config["']\s*,\s*` +
    String.raw`(?:["']--(?:local|global)["']\s*,\s*)?` +
    String.raw`(?:["']([^"'\s-][^"'\s]*)["']|([A-Za-z_$][\w$.]*))` +
    String.raw`\s*,\s*[^\s\])]`,
  "gi",
);

interface ConfigWrite {
  readonly file: string;
  readonly line: number;
  readonly key: string;
}

/** The keys `text` sets through a git config argv, a variable key as `<name>`, with their lines. */
function writesIn(text: string): Array<{ readonly line: number; readonly key: string }> {
  return [...text.matchAll(CONFIG_WRITE)].map((match) => ({
    line: text.slice(0, match.index).split("\n").length,
    key: match[1] ?? `<${match[2] ?? ""}>`,
  }));
}

function sourceFiles(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...sourceFiles(path));
    else if (entry.name.endsWith(".ts")) found.push(path);
  }
  return found;
}

function configWrites(): ConfigWrite[] {
  const writes: ConfigWrite[] = [];
  for (const path of sourceFiles(TESTS)) {
    const file = relative(TESTS, path);
    if (file === SELF) continue;
    for (const write of writesIn(readFileSync(path, "utf8"))) writes.push({ file, ...write });
  }
  return writes;
}

describe("the config write matcher", () => {
  it.each([
    [
      "a literal key on one line",
      'gitIn(repo, "config", "--local", "core.hooksPath", hooks);',
      ["core.hooksPath"],
    ],
    ["a literal key with no scope flag", 'git("config", "user.name", "Ada");', ["user.name"]],
    [
      "a literal key in an argv split across lines",
      'git(\n  ["config", "--local", "remote.origin.url", url],\n  cwd,\n);',
      ["remote.origin.url"],
    ],
    [
      "a literal key with every token on its own line",
      'sh(\n  [\n    "config",\n    "--local",\n    "log.showRoot",\n    "false",\n  ],\n  repo,\n);',
      ["log.showRoot"],
    ],
    ["a variable key", 'git(["config", "--local", key, value]);', ["<key>"]],
    [
      "a variable key in an argv given to a git spawn",
      'boundedOutput("git", ["config", key, value], { cwd: repoDir });',
      ["<key>"],
    ],
    ["a source field", 'security: { mode: "secure", source: "config" },', []],
    ["an origin field", '{ glob: "phax.json", origin: "config" },', []],
    ["a name field", 'name: "config",', []],
    ["a path field", '{ type: "symlink", path: "config", source: "ignored" },', []],
    ["a usage declaration", 'root.push(declared("config", prop, fields));', []],
    ["a test table", 'it.each(["config", "gate", "partial", "brief"])(', []],
    ["a command table row", '["deno fmt", "config"],', []],
    ["--unset", 'git(["config", "--local", "--unset", "user.name"]);', []],
    ["--list", 'gitIn(repo, "config", "--global", "--list");', []],
    ["--get", 'git(["config", "--get", "user.name"]);', []],
    ["a read with no value", 'git(["config", "user.name"]);', []],
  ] as const)("%s", (_name, snippet, keys) => {
    expect(writesIn(snippet).map((write) => write.key)).toEqual(keys);
  });

  it("answers the line the argv starts on", () => {
    expect(writesIn('const a = 1;\n\ngit(\n  ["config", "a.b", "c"],\n);')).toEqual([
      { line: 3, key: "a.b" },
    ]);
  });
});

describe("test repository setup", () => {
  const writes = configWrites();
  const planted = (write: ConfigWrite): boolean => (PLANTED[write.file] ?? []).includes(write.key);

  it("sets no repository key one git process at a time", () => {
    const perKey = writes
      .filter((write) => !planted(write) && !PENDING.has(write.file))
      .map((write) => `${write.file}:${write.line} ${write.key}`);
    expect(
      perKey,
      "use initTestRepo, configureTestRepo or setLocalConfig from tests/helpers/testRepo.ts, " +
        "or list a key the test plants on purpose in PLANTED",
    ).toEqual([]);
  });

  it("lists no pending file that has been converted, and no planted key that is gone", () => {
    const pendingDone = [...PENDING].filter(
      (file) => !writes.some((write) => write.file === file && !planted(write)),
    );
    const plantedGone = Object.entries(PLANTED).flatMap(([file, keys]) =>
      keys
        .filter((key) => !writes.some((write) => write.file === file && write.key === key))
        .map((key) => `${file} ${key}`),
    );
    expect({ pendingDone, plantedGone }).toEqual({ pendingDone: [], plantedGone: [] });
  });
});
