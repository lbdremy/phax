import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { runner } from "../../src/cli/commandLibrary/commander/index.js";
import {
  type MemoryIo,
  memoryIo,
} from "../../src/cli/commandLibrary/contract/conformance/memoryIo.js";
import type { ExitCode } from "../../src/cli/commandLibrary/contract/index.js";
import { makePhaxProgram } from "../../src/cli/definitions/program.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { disableGitAutoMaintenance, removeTempDir } from "../helpers/tempGit.js";

// The environment a command reads is the runner's, not the process's (ac-injected-env). The
// process's PHAX_HOME names A, whose config.json overlay does not decode, so a command that read
// A would refuse validate; the runner's Io hands PHAX_HOME naming B. validate --json, run through
// phax's whole program from a temporary repository, answers home B from PHAX_HOME, exits 0 and
// leaves A as it was. The setup guard (tests/setup/phaxHomeGuard.ts) fails the test on any touch
// of the real ~/.phax.

const CONFIG = {
  $schema: currentSchemaUrl("phax-config"),
  name: "injected-env",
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
let homeA: string;
let homeB: string;
let savedCwd: string;
const dirs: string[] = [];

function tempDir(prefix: string): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  dirs.push(dir);
  return dir;
}

/** One call of phax's whole program over `io`, as main.ts hands it to the runner. */
function runPhax(io: MemoryIo["io"]): Promise<ExitCode> {
  const call: Effect.Effect<ExitCode> = runner.run(makePhaxProgram(), io);
  return Effect.runPromise(call);
}

/** Every entry directly under `dir`, with the sha256 of its content. */
function hashedListing(dir: string): ReadonlyArray<readonly [string, string]> {
  return readdirSync(dir)
    .toSorted()
    .map(
      (name) =>
        [
          name,
          createHash("sha256")
            .update(readFileSync(join(dir, name)))
            .digest("hex"),
        ] as const,
    );
}

beforeEach(() => {
  savedCwd = process.cwd();
  repo = tempDir("phax-injected-env-repo-");
  boundedOutput("git", ["init", "-q"], { cwd: repo, boundMs: GIT_BOUND_MS });
  disableGitAutoMaintenance(repo);
  writeFileSync(join(repo, "phax.json"), JSON.stringify(CONFIG, null, 2));
  homeA = tempDir("phax-injected-env-a-");
  // An overlay that does not decode: reading A refuses validate with exit 2.
  writeFileSync(
    join(homeA, "config.json"),
    `${JSON.stringify({ $schema: currentSchemaUrl("phax-user-overlay"), name: 42, unknownKey: true })}\n`,
  );
  homeB = tempDir("phax-injected-env-b-");
  vi.stubEnv("PHAX_HOME", homeA);
  process.chdir(repo);
});

afterEach(() => {
  process.chdir(savedCwd);
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) removeTempDir(dir);
});

describe("a command reads the runner's environment, not the process's", () => {
  it("validate --json answers the home the runner's PHAX_HOME names (ac-injected-env)", async () => {
    const before = hashedListing(homeA);
    const memory = memoryIo({ argv: ["validate", "--json"], env: { PHAX_HOME: homeB } });

    const code = await runPhax(memory.io);

    expect(memory.err()).not.toContain(homeA);
    expect(code).toBe(0);
    const answer: unknown = JSON.parse(memory.out());
    expect(answer).toMatchObject({ home: { path: homeB, from: "PHAX_HOME" } });
    expect(hashedListing(homeA)).toEqual(before);
  });

  it("refuses validate when the runner's PHAX_HOME names A, whose overlay does not decode", async () => {
    const memory = memoryIo({ argv: ["validate"], env: { PHAX_HOME: homeA } });

    const code = await runPhax(memory.io);

    expect(code).toBe(2);
    expect(memory.err()).toContain(join(homeA, "config.json"));
  });
});
