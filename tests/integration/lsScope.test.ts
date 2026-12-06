/**
 * Acceptance tests of `phax ls` scoping (spec agent-cli-ergonomics): plain `ls` lists the
 * current project (from a phase worktree too) and never reads the linked repository,
 * `--linked` adds the linked code repository's namespace, refusing a broken link or a missing
 * one, `--all` lists the whole registry, outside a project `ls` lists the phax home's registry,
 * a phax.json that does not load still refuses, state filters and `--complete` follow the
 * scope, and an empty listing points to `phax ls --all` or `phax ls --linked`.
 *
 * Every test spawns the real CLI with the made-up phax home as HOME and a fixture directory as
 * working directory (lsScopeFixture).
 *
 * Every test is marked `it.fails`: today `ls` lists every namespace of the registry, `--all`
 * and `--linked` are unknown options (exit 64), and outside a project `ls` exits 1. The next
 * phase removes the markers.
 *
 * ls-broken-config (a phax.json that is not valid JSON refuses with exit 1 and `Config error:`)
 * already holds today, so it cannot be an expected failure: it is not here. The fixture keeps
 * its layout (`cracked`) for the next phase, which adds it as an ordinary test.
 */
import { Result } from "effect";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { decodeRunListFile } from "../../src/schemas/runList.js";
import { CLI_BOUND_MS, CLI_LAUNCHER, boundedSpawn, cliArgs } from "../helpers/boundedSpawn.js";
import { phaxHomeEnv } from "../helpers/isolatePhaxHome.js";
import { createLsScopeWorld, type LsScopeWorld } from "./helpers/lsScopeFixture.js";

interface LsRow {
  readonly namespace: string;
  readonly shortName: string;
  readonly state: string;
}

interface LsCall {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

function ls(cwd: string, ...args: string[]): LsCall {
  const result = boundedSpawn(CLI_LAUNCHER, cliArgs("ls", ...args), {
    boundMs: CLI_BOUND_MS,
    cwd,
    env: phaxHomeEnv(),
  });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

/** `phax ls --json <args>` from `cwd`: exits 0 and answers the rows. */
function lsRows(cwd: string, ...args: string[]): readonly LsRow[] {
  const call = ls(cwd, ...args, "--json");
  expect(call.code, call.stderr).toBe(0);
  return runsOf(call.stdout);
}

/** The rows of the run-list document printed by `phax ls --json`, decoded by its schema. */
function runsOf(stdout: string): readonly LsRow[] {
  const decoded = decodeRunListFile(JSON.parse(stdout));
  if (Result.isFailure(decoded)) throw new Error(`not a run-list document: ${stdout}`);
  return decoded.success.runs;
}

const namespaces = (rows: readonly LsRow[]): string[] =>
  [...new Set(rows.map((row) => row.namespace))].toSorted();

const shortNames = (rows: readonly LsRow[]): string[] =>
  rows.map((row) => row.shortName).toSorted();

describe("phax ls scoping", () => {
  let world: LsScopeWorld;

  beforeAll(() => {
    world = createLsScopeWorld();
  });

  afterAll(() => {
    world.dispose();
  });

  it("ls-lists-project: plain ls in a project lists exactly that project's runs", () => {
    const rows = lsRows(world.garden);

    expect(namespaces(rows)).toEqual(["garden"]);
    expect(shortNames(rows)).toEqual(world.shortNamesOf("garden"));
  });

  it("ls-phase-worktree: ls in a phase worktree lists the run's project", () => {
    const rows = lsRows(world.phaseWorktree);

    expect(namespaces(rows)).toEqual(["garden"]);
    expect(shortNames(rows)).toEqual(world.shortNamesOf("garden"));
  });

  it("ls-ignores-broken-link: plain ls never reads the linked repository", () => {
    const rows = lsRows(world.orchardProcess);

    expect(namespaces(rows)).toEqual(["orchard-process"]);
  });

  it("ls-linked-lists-both: ls --linked lists the current and the linked namespaces only", () => {
    const rows = lsRows(world.gardenProcess, "--linked");

    expect(namespaces(rows)).toEqual(["garden", "garden-process"]);
    expect(shortNames(rows)).toEqual(
      [...world.shortNamesOf("garden"), ...world.shortNamesOf("garden-process")].toSorted(),
    );
  });

  it("ls-linked-broken-refused: ls --linked with a broken link exits 1 naming it", () => {
    const call = ls(world.orchardProcess, "--linked");

    expect(call.code).toBe(1);
    expect(call.stdout).toBe("");
    expect(call.stderr).toContain("broken-code");
  });

  it("ls-linked-without-link: ls --linked without a link exits 1 saying so", () => {
    const call = ls(world.meadow, "--linked");

    expect(call.code).toBe(1);
    expect(call.stdout).toBe("");
    expect(call.stderr).toContain("links no code repository");
  });

  it("ls-all-lists-registry: ls --all lists every namespace of the registry", () => {
    const rows = lsRows(world.garden, "--all");

    expect(namespaces(rows)).toEqual(expect.arrayContaining(["demo", "garden", "refunds"]));
    expect(shortNames(rows)).toEqual(world.runs.map((run) => run.shortName).toSorted());
  });

  it("ls-outside-lists-all: ls outside a project lists the phax home's registry", () => {
    const call = ls(world.outside, "--json");

    expect(call.code, call.stderr).toBe(0);
    const rows = runsOf(call.stdout);
    expect(namespaces(rows)).toEqual(expect.arrayContaining(["demo", "garden", "refunds"]));
    expect(shortNames(rows)).toEqual(world.runs.map((run) => run.shortName).toSorted());
  });

  it("ls-filter-in-scope: state filters apply within the default and --all scopes", () => {
    expect(shortNames(lsRows(world.garden, "--failed"))).toEqual(["seed-beds"]);
    expect(shortNames(lsRows(world.garden, "--failed", "--all"))).toEqual([
      "demo-tour",
      "seed-beds",
    ]);
  });

  it("ls-complete-scoped: ls --complete offers only the project's runs", () => {
    const call = ls(world.garden, "--complete");

    expect(call.code, call.stderr).toBe(0);
    const lines = call.stdout.split("\n").filter((line) => line !== "");
    const expected = world.runs
      .filter((run) => run.namespace === "garden")
      .map((run) => `${run.shortName}:${run.state}`);
    expect(lines.toSorted()).toEqual(expected.toSorted());
  });

  it("ls-empty-names-linked: an empty process-repository listing names phax ls --linked", () => {
    const call = ls(world.gardenProcess, "--failed");

    expect(call.code, call.stderr).toBe(0);
    const line = call.stdout.split("\n").find((l) => l.includes("garden-process"));
    expect(line).toBeDefined();
    expect(line).toContain("phax ls --linked");
    expect(call.stdout).not.toContain("phax ls --all");
  });
});

describe("phax ls scoping, garden without a failed run", () => {
  let world: LsScopeWorld;

  beforeAll(() => {
    world = createLsScopeWorld({ withoutGardenFailure: true });
  });

  afterAll(() => {
    world.dispose();
  });

  it("ls-empty-names-all: an empty project listing names phax ls --all", () => {
    const call = ls(world.garden, "--failed");

    expect(call.code, call.stderr).toBe(0);
    const line = call.stdout.split("\n").find((l) => l.includes("garden"));
    expect(line).toBeDefined();
    expect(line).toContain("phax ls --all");
  });
});

describe("phax ls scoping, the registry under the home's configured state root", () => {
  let world: LsScopeWorld;

  beforeAll(() => {
    world = createLsScopeWorld({ stateRootInHomeConfig: true });
  });

  afterAll(() => {
    world.dispose();
  });

  it("ls-outside-home-state-root: ls outside a project reads the registry under the home config.json's state.root", () => {
    const rows = lsRows(world.outside);

    expect(shortNames(rows)).toEqual(world.runs.map((run) => run.shortName).toSorted());
  });

  it("ls-outside-home-state-root: ls --complete outside a project offers the runs of that registry", () => {
    const call = ls(world.outside, "--complete");

    expect(call.code, call.stderr).toBe(0);
    const lines = call.stdout.split("\n").filter((line) => line !== "");
    expect(lines.toSorted()).toEqual(
      world.runs.map((run) => `${run.shortName}:${run.state}`).toSorted(),
    );
  });

  it("ls-outside-home-state-root: a project without its own state.root reads the same registry", () => {
    expect(shortNames(lsRows(world.garden))).toEqual(world.shortNamesOf("garden"));
  });
});
