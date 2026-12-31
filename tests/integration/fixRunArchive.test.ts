// `phax archive` and `phax prune` of a run that fix runs target: a fix run that has not landed
// blocks the archive, with or without --force, and the completed ones are archived and pruned with
// their run. Each call runs through the runner in the world of tests/fixtures/fixRun/fixRunWorld.ts
// (`gate-retry` in review with F2 and F5 open), and `phax prune` through a program of its own over
// the same repository.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Effect } from "effect";
import * as Schema from "effect/Schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runner } from "../../src/cli/commandLibrary/commander/index.js";
import { memoryIo } from "../../src/cli/commandLibrary/contract/conformance/memoryIo.js";
import { defineProgram } from "../../src/cli/commandLibrary/contract/index.js";
import { phaxProgram } from "../../src/cli/definitions/program.js";
import { pruneCommand } from "../../src/cli/definitions/prune.js";
import { makeNodeLockLayer } from "../../src/infra/lock.js";
import { Lock } from "../../src/ports/lock.js";
import {
  F2_LINE,
  F5_LINE,
  type FixRunWorld,
  makeFixRunWorld,
  RETRY_FILE,
  REVIEWED,
} from "../fixtures/fixRun/fixRunWorld.js";

// A temporary home for the modules that compute their ~/.phax paths.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);

let current: FixRunWorld | undefined;
const releases: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const release of releases.splice(0)) await release();
  vi.restoreAllMocks();
  current?.dispose();
  current = undefined;
});

const FIX_F2 = "fix-gate-retry-f2";
const FIX_F5 = "fix-gate-retry-f5";
/** The exit code of a run paused by a rate limit. */
const LIMITED = 8;

const fixes = (id: string) => ["do", "--fixes", REVIEWED, id, "--by", "operator"];

/** The state root the world's phax.json names. */
const stateRootOf = (world: FixRunWorld): string =>
  Schema.decodeUnknownSync(Schema.Struct({ state: Schema.Struct({ root: Schema.String }) }))(
    JSON.parse(readFileSync(join(world.repoDir, "phax.json"), "utf8")),
  ).state.root;

const Registry = Schema.Struct({
  runs: Schema.Array(Schema.Struct({ shortName: Schema.String, state: Schema.String })),
});

/** Each registry entry's state, by short name. */
const registryOf = (world: FixRunWorld): Readonly<Record<string, string>> => {
  const path = join(stateRootOf(world), "registry.json");
  const { runs } = Schema.decodeUnknownSync(Registry)(JSON.parse(readFileSync(path, "utf8")));
  return Object.fromEntries(runs.map((run) => [run.shortName, run.state]));
};

/** `phax prune <argv>` from the repository root, with no terminal. */
async function prune(world: FixRunWorld, argv: ReadonlyArray<string>) {
  const program = defineProgram({
    name: "phax",
    version: phaxProgram.version,
    messageFormat: phaxProgram.messageFormat,
    exits: phaxProgram.exits,
    refusalHint: "Run `phax --help` for usage.",
    ...(phaxProgram.env === undefined ? {} : { env: phaxProgram.env }),
    ...(phaxProgram.preflight === undefined ? {} : { preflight: phaxProgram.preflight }),
    commands: [pruneCommand],
  });
  const memory = memoryIo({ argv: ["prune", ...argv], stdin: "", stdinIsTerminal: false });
  const cwd = vi.spyOn(process, "cwd").mockReturnValue(world.repoDir);
  try {
    const code = await Effect.runPromise(runner.run(program, memory.io));
    return { code, stdout: memory.out(), stderr: memory.err() };
  } finally {
    cwd.mockRestore();
  }
}

/** Holds the run's lock, as a running phax does, until the test ends. */
async function holdLock(world: FixRunWorld, shortName: string): Promise<void> {
  const layer = makeNodeLockLayer(stateRootOf(world));
  const key = `acme.${shortName}`;
  const withLock = <A, E>(use: (lock: Lock["Service"]) => Effect.Effect<A, E>) =>
    Effect.gen(function* () {
      return yield* use(yield* Lock);
    }).pipe(Effect.provide(layer));
  await Effect.runPromise(withLock((lock) => lock.acquire(key)));
  releases.push(() => Effect.runPromise(withLock((lock) => lock.release(key)).pipe(Effect.ignore)));
}

describe("phax archive of a run that fix runs target", { timeout: 240_000 }, () => {
  // ac-archive-guard
  it("is refused while a fix run has not landed, naming it, with or without --force", async () => {
    const world = (current = await makeFixRunWorld());
    world.rateLimitNextPhaseTurn();
    const paused = await world.call(fixes("F2"));
    expect(paused.code, paused.stderr).toBe(LIMITED);
    await holdLock(world, FIX_F2);

    for (const extra of [[], ["--force"]]) {
      const refused = await world.call(["archive", REVIEWED, ...extra]);

      expect(refused.code, refused.stdout).toBe(1);
      expect(refused.stderr).toContain(
        `fix run \`acme.${FIX_F2}\` targets \`acme.${REVIEWED}\` and has not landed`,
      );
      expect(refused.stderr).toContain(`phax archive ${FIX_F2} --force`);
      expect(world.runStatus(REVIEWED)["state"]).toBe("review_open");
      expect(registryOf(world)[REVIEWED]).toBe("review_open");
      expect(world.runFolders()).toContain(`acme.${REVIEWED}`);
    }
  });

  // ac-archive-with
  it("archives the run with its completed fix runs, and prune deletes all three", async () => {
    const world = (current = await makeFixRunWorld());
    world.agentWrites([{ path: RETRY_FILE, line: F2_LINE, text: "export const step77 = 60;" }]);
    const first = await world.call(fixes("F2"));
    expect(first.code, first.stderr).toBe(0);
    world.agentWrites([{ path: RETRY_FILE, line: F5_LINE, text: "export const step20 = 21;" }]);
    const second = await world.call(fixes("F5"));
    expect(second.code, second.stderr).toBe(0);
    expect(world.runStatus(FIX_F2)["state"]).toBe("completed");
    expect(world.runStatus(FIX_F5)["state"]).toBe("completed");

    const archived = await world.call(["archive", REVIEWED]);

    expect(archived.code, archived.stderr).toBe(0);
    expect(archived.stdout).toContain(
      `✓ archived acme.${REVIEWED} with its fix runs acme.${FIX_F2}, acme.${FIX_F5}`,
    );
    const stateRoot = stateRootOf(world);
    for (const run of [REVIEWED, FIX_F2, FIX_F5]) {
      expect(registryOf(world)[run], run).toBe("archived");
      expect(world.runFolders()).not.toContain(`acme.${run}`);
      expect(existsSync(join(stateRoot, "archive", `acme.${run}`, "runs", "run-status.json"))).toBe(
        true,
      );
      expect(existsSync(join(stateRoot, "worktrees", `acme.${run}`))).toBe(false);
    }

    // The world seeds the reviewed run's worktrees under worktrees/<short-name>/, outside the
    // worktrees/<namespace>.<short-name>/ that archive moves, so they still hold its branches:
    // removed here, as an archive of a run phax made would have moved them.
    for (const phase of ["phase-01", "phase-02", "phase-03"]) {
      world.git("worktree", "remove", "--force", join(stateRoot, "worktrees", REVIEWED, phase));
    }
    const pruned = await prune(world, [REVIEWED, "--yes"]);

    expect(pruned.code, `${pruned.stdout}\n${pruned.stderr}`).toBe(0);
    const left = registryOf(world);
    for (const run of [REVIEWED, FIX_F2, FIX_F5]) {
      expect(left[run], run).toBeUndefined();
      expect(existsSync(join(stateRoot, "archive", `acme.${run}`))).toBe(false);
    }
  });
});
