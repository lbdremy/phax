// The home is checked once per call and the home checked is the home used (ac-home-once).
// PHAX_HOME names a temporary directory B; `phax validate --json`, run through phax's whole
// program from a temporary repository, answers home B from PHAX_HOME, and the program preflight's
// filesystem was asked the kind of B exactly once: no command recomputes or rechecks the home.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Layer } from "effect";
import { runner } from "../../src/cli/commandLibrary/commander/index.js";
import { memoryIo } from "../../src/cli/commandLibrary/contract/conformance/memoryIo.js";
import type { ExitCode } from "../../src/cli/commandLibrary/contract/index.js";
import { makePhaxProgram } from "../../src/cli/definitions/program.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { FileSystem } from "../../src/ports/fs.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { disableGitAutoMaintenance, removeTempDir } from "../helpers/tempGit.js";

const CONFIG = {
  $schema: currentSchemaUrl("phax-config"),
  name: "home-checked-once",
  beforeGate: [],
  gateProfiles: {
    standard: {
      protectedPaths: [],
      beforeGate: [],
      steps: [{ command: "pnpm test", surface: "local", firing: "every-phase" }],
    },
  },
};

let repo: string;
let homeB: string;
let savedCwd: string;
const dirs: string[] = [];

function tempDir(prefix: string): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  dirs.push(dir);
  return dir;
}

/** The Node filesystem, recording every path its `entryKind` is asked about. */
function countingFileSystem(): {
  readonly entryKindCalls: string[];
  readonly layer: Layer.Layer<FileSystem>;
} {
  const entryKindCalls: string[] = [];
  const layer = Layer.effect(
    FileSystem,
    Effect.gen(function* () {
      const fs = yield* FileSystem;
      return FileSystem.of({
        ...fs,
        entryKind: (path) => {
          entryKindCalls.push(path);
          return fs.entryKind(path);
        },
      });
    }),
  ).pipe(Layer.provide(NodeFileSystemLayer));
  return { entryKindCalls, layer };
}

beforeEach(() => {
  savedCwd = process.cwd();
  repo = tempDir("phax-home-once-repo-");
  boundedOutput("git", ["init", "-q"], { cwd: repo, boundMs: GIT_BOUND_MS });
  disableGitAutoMaintenance(repo);
  writeFileSync(join(repo, "phax.json"), JSON.stringify(CONFIG, null, 2));
  homeB = tempDir("phax-home-once-b-");
  process.chdir(repo);
});

afterEach(() => {
  process.chdir(savedCwd);
  for (const dir of dirs.splice(0)) removeTempDir(dir);
});

describe("the home is checked once and handed to the command", () => {
  it("validate --json answers the PHAX_HOME home, read exactly once (ac-home-once)", async () => {
    const { entryKindCalls, layer } = countingFileSystem();
    const memory = memoryIo({ argv: ["validate", "--json"], env: { PHAX_HOME: homeB } });

    const call: Effect.Effect<ExitCode> = runner.run(
      makePhaxProgram({ fileSystemLayer: layer }),
      memory.io,
    );
    const code = await Effect.runPromise(call);

    expect(code).toBe(0);
    const answer: unknown = JSON.parse(memory.out());
    expect(answer).toMatchObject({ home: { path: homeB, from: "PHAX_HOME" } });
    expect(entryKindCalls.filter((path) => path === homeB)).toHaveLength(1);
  });
});
