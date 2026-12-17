import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// Test repositories get their local keys from tests/helpers/testRepo.ts (initTestRepo,
// configureTestRepo, setLocalConfig), with no git process per key. This test fails on a
// `git config <key> <value>` with a literal key anywhere under tests/, unless the key is one a
// test plants on purpose (PLANTED) or the file still waits for its adoption phase (PENDING).

const TESTS = join(import.meta.dirname, "..");

// The keys a test sets through git on purpose: the key is what the test is about.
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
};

// The files the run's adoption phases have not converted yet. Each phase removes the files it
// converts; an entry whose file no longer sets a setup key fails below.
const PENDING: ReadonlySet<string> = new Set([
  // phase-09
  "integration/perPhaseBranch.test.ts",
  "integration/phaseRecordAllowlist.test.ts",
  "integration/phaxContextIgnore.test.ts",
  "integration/phaxContextSymlink.test.ts",
  "integration/plansInspectionJson.test.ts",
  "integration/projectOnlyLaunch.test.ts",
  "integration/protectedPathsAdditive.test.ts",
  "integration/protectedPathsCheck.test.ts",
  "integration/protectedPathsGate.test.ts",
  "integration/protectedPathsNativeRules.test.ts",
  "integration/readFirstWriters.test.ts",
  "integration/recordsExplain.test.ts",
  "integration/recordsExplainStop.test.ts",
  "integration/recordsPush.test.ts",
  "integration/recordsStatusBranch.test.ts",
  "integration/recordsSync.test.ts",
  "integration/recordsWriteParent.test.ts",
  "integration/restoreCommandLiteralPathspec.test.ts",
  "integration/reviewCommandsJson.test.ts",
  "integration/reviewSkillBase.test.ts",
  "integration/runReviews.test.ts",
  "integration/schemaUpgradeLayers.test.ts",
  "integration/sessionHandoversJson.test.ts",
  "integration/specSurfaceSummary.test.ts",
  "integration/stampedConfigLayers.test.ts",
  "integration/stampedRunFiles.test.ts",
  "integration/stepCommits.test.ts",
  "integration/structuredAnswerFlags.test.ts",
  "integration/structuredOutputRead.test.ts",
  "integration/summaryPlaceholderRefusal.test.ts",
  "integration/vibeFreshStartNote.test.ts",
  "integration/vibeHomeUntouched.test.ts",
  "integration/vibeModelRecords.test.ts",
  "integration/worktreePointerRun.test.ts",
  "integration/worldCache.test.ts",
  "integration/writeAuthoringRecord.test.ts",
  "integration/writeDecisionRecord.test.ts",
  "integration/writeRecord.test.ts",
  "integration/writeReviewRecord.test.ts",
  "integration/writeRevisionRecord.test.ts",
]);

// "config", then an optional "--local" or "--global", then a quoted section.name key.
const CONFIG_WRITE =
  /["']config["']\s*,\s*(?:["']--(?:local|global)["']\s*,\s*)?["']([a-z][\w-]*(?:\.[\w-]+)+)["']/gi;

interface ConfigWrite {
  readonly file: string;
  readonly line: number;
  readonly key: string;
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
    readFileSync(path, "utf8")
      .split("\n")
      .forEach((text, index) => {
        for (const match of text.matchAll(CONFIG_WRITE)) {
          writes.push({ file, line: index + 1, key: match[1] ?? "" });
        }
      });
  }
  return writes;
}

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
