/**
 * Acceptance tests of the confirmation convention for `phax prune` and `phax agent setup
 * providers` (spec agent-cli-ergonomics): a call that would act without `--yes` refuses with exit
 * 15 (no terminal, terminal and `--json` alike) and never prompts, `--dry-run` is the only
 * preview, `--yes` the only write confirmation, `--write` is gone (exit 64), and both commands'
 * `--json-schema` contracts declare 15.
 *
 * Each test runs in its own temporary git repository with a made-up phax.json and a state root
 * outside it (pruneRepo), and a made-up phax home (isolatePhaxHome). prune drives the real
 * program in process (phaxCall), except the no-terminal call, which spawns the CLI with stdin
 * closed. Provider setup drives the `agent` group through the runner over the real file system
 * rooted in the temporary home and a fake Shell, so no real provider executable is probed.
 *
 * Every test is marked `it.fails`: today prune exits 1 without a terminal and 64 under --json,
 * `--dry-run` and `--yes` are unknown options of `agent setup providers` (64), a plain
 * `agent setup providers` previews with exit 0, and `--write` is accepted. The next phase removes
 * the markers.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { phaxHomeOf } from "../../src/app/phaxHome.js";
import { makeAgentGroup } from "../../src/cli/definitions/agent.js";
import { phaxHomeFile } from "../../src/domain/phaxHome.js";
import { DEFAULT_PROVIDER_CONFIG } from "../../src/domain/routing/defaults.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { makeFakeShell } from "../../src/infra/fakes/shell.js";
import type { ProviderConfig } from "../../src/schemas/providerConfig.js";
import { CLI_BOUND_MS, CLI_LAUNCHER, boundedSpawn, cliArgs } from "../helpers/boundedSpawn.js";
import { isolatePhaxHome, phaxHomeEnv } from "../helpers/isolatePhaxHome.js";
import { phaxCall, runnerCall } from "../helpers/runnerCall.js";
import {
  branchExists,
  createPruneRepo,
  findEntry,
  removePruneRepo,
  seedArchivedRun,
  type PruneRepo,
  type SeededRun,
} from "./helpers/pruneRepo.js";

// The phax home is a temporary one, per test.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);

// The prompt module: every question it would ask is recorded, and answered by a failure, so a
// call that reads input from the person shows in `prompts.asked`.
const prompts = vi.hoisted(() => ({ asked: [] as string[] }));
vi.mock("../../src/infra/prompt.js", async () => {
  const { Effect, Layer } = await import("effect");
  const { Prompt, PromptError } = await import("../../src/ports/prompt.js");
  const ask = (kind: string, message: string) => {
    prompts.asked.push(`${kind}: ${message}`);
    return Effect.fail(new PromptError({ message: "no prompt in this test" }));
  };
  const ops: import("../../src/ports/prompt.js").PromptOps = {
    text: (opts) => ask("text", opts.message),
    confirm: (opts) => ask("confirm", opts.message),
    select: (opts) => ask("select", opts.message),
    multiselect: (opts) => ask("multiselect", opts.message),
    note: (message) => ask("note", message),
    intro: (message) => ask("intro", message),
    outro: (message) => ask("outro", message),
  };
  return { makeClackPromptLayer: () => Layer.succeed(Prompt, ops) };
});

let roots: PruneRepo;
let home: ReturnType<typeof isolatePhaxHome>;
let originalIsTTY: PropertyDescriptor | undefined;

function setStdinTTY(value: boolean): void {
  Object.defineProperty(process.stdin, "isTTY", { value, configurable: true, writable: true });
}

beforeEach(() => {
  home = isolatePhaxHome();
  roots = createPruneRepo();
  vi.spyOn(process, "cwd").mockReturnValue(roots.repo);
  originalIsTTY = Object.getOwnPropertyDescriptor(process.stdin, "isTTY");
  setStdinTTY(false);
  prompts.asked = [];
});

afterEach(() => {
  if (originalIsTTY === undefined) delete (process.stdin as { isTTY?: boolean }).isTTY;
  else Object.defineProperty(process.stdin, "isTTY", originalIsTTY);
  vi.restoreAllMocks();
  removePruneRepo(roots);
  home.restore();
});

/** A JSON document a call wrote. */
const parsed = (text: string): unknown => JSON.parse(text);

/** A command's `--json-schema` contract lists an entry with exit 15 in its `errors`. */
async function expectContractDeclares15(argv: ReadonlyArray<string>): Promise<void> {
  const call = await phaxCall([...argv, "--json-schema"]);
  expect(call.code).toBe(0);
  expect(parsed(call.out)).toMatchObject({
    errors: expect.arrayContaining([expect.objectContaining({ exit: 15 })]),
  });
}

// ── prune ────────────────────────────────────────────────────────────────────────

/** The archived run every prune test selects: archive folder, registry entry and branches. */
const seedOldIdea = (): SeededRun => seedArchivedRun(roots, { shortName: "old-idea" });

function expectRunWhole(run: SeededRun): void {
  expect(findEntry(roots, run.entry.shortName, run.entry.namespace)).toEqual(run.entry);
  expect(existsSync(run.archivePath)).toBe(true);
  for (const branch of run.branches) expect(branchExists(roots, branch), branch).toBe(true);
}

describe("phax prune confirmation", { timeout: 30_000 }, () => {
  it.fails("prune-no-terminal: prune without a terminal and without --yes exits 15 and deletes nothing", () => {
    const run = seedOldIdea();

    // Spawned with stdin empty and closed: no terminal.
    const result = boundedSpawn(CLI_LAUNCHER, cliArgs("prune", "old-idea"), {
      boundMs: CLI_BOUND_MS,
      cwd: roots.repo,
      env: phaxHomeEnv(),
    });

    expect(result.status).toBe(15);
    expect(result.stderr).toContain("--yes");
    expect(result.stderr).toContain("--dry-run");
    expectRunWhole(run);
  });

  it.fails("terminal-refuses: prune on a terminal without --yes refuses with 15 and never prompts", async () => {
    const run = seedOldIdea();
    setStdinTTY(true);

    const call = await phaxCall(["prune", "old-idea"], { stdinIsTerminal: true });

    expect(call.code).toBe(15);
    expect(call.err).toContain("--yes");
    expect(call.err).toContain("--dry-run");
    expect(prompts.asked).toEqual([]);
    expectRunWhole(run);
  });

  it.fails("prune-json: prune --json without --yes is one error line with exit 15, not a refused line", async () => {
    const run = seedOldIdea();

    const call = await phaxCall(["prune", "old-idea", "--json"]);

    expect(call.code).toBe(15);
    expect(call.out).toBe("");
    expect(call.errLines).toHaveLength(1);
    expect(parsed(call.errLines[0] ?? "")).toMatchObject({ kind: "error", exit: 15 });
    expect(prompts.asked).toEqual([]);
    expectRunWhole(run);
  });

  it.fails("contract-lists-15: the prune contract declares exit 15", async () => {
    await expectContractDeclares15(["prune"]);
  });
});

// ── agent setup providers ────────────────────────────────────────────────────────

/** `phax agent <argv>` over a fake Shell that finds claude and vibe, and not codex, and the real
 *  file system rooted in the temporary home. */
function agent(argv: ReadonlyArray<string>) {
  const shell = makeFakeShell();
  for (const [executable, available] of [
    ["claude", true],
    ["vibe", true],
    ["codex", false],
  ] as const) {
    shell.impl.setResponse(`${executable} --version`, {
      exitCode: available ? 0 : 1,
      stdout: available ? `${executable} 1.0.0` : "",
      stderr: "",
    });
  }
  const group = makeAgentGroup({ shell: shell.layer, fileSystem: NodeFileSystemLayer });
  return runnerCall([group], ["agent", ...argv]);
}

/** The default phax home's providers.json: the calls hand no PHAX_HOME. */
const providersPath = (): string => phaxHomeFile(phaxHomeOf({}), "providers.json");

/** Every file under the temporary home, with its size, so a write shows. */
function homeListing(): string[] {
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      const stat = statSync(path);
      return stat.isDirectory()
        ? [`${relative(home.home, path)}/`, ...walk(path)]
        : [`${relative(home.home, path)} ${stat.size}`];
    });
  return walk(home.home).toSorted();
}

/** The built-in catalog with each provider enabled when its executable was found: the config a
 *  first write reconciles to under the fake Shell above. */
const FIRST_WRITE: ProviderConfig = {
  providers: Object.fromEntries(
    Object.entries(DEFAULT_PROVIDER_CONFIG.providers).map(([key, entry]) => [
      key,
      { ...entry, enabled: key === "claude-code" || key === "mistral-vibe" },
    ]),
  ),
};

describe("phax agent setup providers confirmation", () => {
  beforeEach(() => {
    expect(existsSync(providersPath())).toBe(false);
  });

  it.fails("contract-lists-15: the agent setup providers contract declares exit 15", async () => {
    await expectContractDeclares15(["agent", "setup", "providers"]);
  });

  it.fails("providers-dry-run: --dry-run prints the report, exits 0 and writes nothing", async () => {
    const before = homeListing();

    const call = await agent(["setup", "providers", "--dry-run"]);

    expect(call.code).toBe(0);
    expect(call.out).toContain("mistral-vibe");
    expect(homeListing()).toEqual(before);
    expect(existsSync(providersPath())).toBe(false);
  });

  it.fails("providers-unconfirmed: without --yes or --dry-run it refuses with 15 and writes nothing", async () => {
    const before = homeListing();

    const call = await agent(["setup", "providers"]);

    expect(call.code).toBe(15);
    expect(call.out).toBe("");
    expect(call.err).toContain("--yes");
    expect(call.err).toContain("--dry-run");
    expect(homeListing()).toEqual(before);
  });

  it.fails("providers-writes: --yes writes providers.json as --write did", async () => {
    const call = await agent(["setup", "providers", "--yes", "--json"]);

    expect(call.code).toBe(0);
    expect(parsed(call.out)).toMatchObject({
      written: [expect.objectContaining({ path: providersPath() })],
    });
    expect(readFileSync(providersPath(), "utf8")).toBe(JSON.stringify(FIRST_WRITE, null, 2));
  });

  it.fails("providers-write-gone: --write is refused with 64 and writes nothing", async () => {
    const before = homeListing();

    const call = await agent(["setup", "providers", "--write"]);

    expect(call.code).toBe(64);
    expect(call.out).toBe("");
    expect(homeListing()).toEqual(before);
  });
});
