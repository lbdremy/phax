/**
 * A fresh `phax run` the model preflight refuses asks nothing and leaves nothing: no run folder,
 * registry entry, branch, lock or semantic.jsonl. Recorded before the preflight-proofs migration
 * moves the preflight; later phases keep this file unedited.
 *
 * phax's whole program runs through the runner from a temporary git repository with a separate
 * temporary state root. The phax home is a temporary folder the runner's Io hands as PHAX_HOME;
 * stdin is not a terminal and yields nothing. Telemetry is on (the home holds no telemetry.json,
 * so the default applies), so a run that got as far as naming itself would leave a semantic.jsonl.
 */
import { existsSync, mkdtempSync, readdirSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isolatePhaxHome } from "../helpers/isolatePhaxHome.js";
import { phaxCall } from "../helpers/runnerCall.js";
import { removeTempDir } from "../helpers/tempGit.js";
import {
  createPreflightRepo,
  git,
  type PreflightRepo,
  removePreflightRepo,
} from "./helpers/preflightRepo.js";

// HOME goes to a temporary folder, so nothing reaches the developer's dotfiles.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);
// No provider CLI is reachable.
vi.mock("../../src/infra/providers/dispatcher.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/infra/providers/dispatcher.js")>();
  const fakes = await import("../../src/infra/fakes/backend.js");
  return { ...actual, makeNodeBackendLayer: vi.fn(() => fakes.makeFakeBackend().layer) };
});

const UNKNOWN_MODEL = "claude-nope-9";

/** Every file named `name` under `dir`, recursively. */
function filesNamed(dir: string, name: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, encoding: "utf8" }).filter(
    (entry) => entry === name || entry.endsWith(`/${name}`),
  );
}

/** The entries directly under `dir`, none when it does not exist. */
function entries(dir: string): string[] {
  return existsSync(dir) ? readdirSync(dir) : [];
}

describe("a fresh run the model preflight refuses", () => {
  let roots: PreflightRepo | undefined;
  let home: string | undefined;
  let origCwd: string;
  let isolation: ReturnType<typeof isolatePhaxHome>;

  beforeEach(() => {
    origCwd = process.cwd();
    isolation = isolatePhaxHome();
  });

  afterEach(() => {
    process.chdir(origCwd);
    removePreflightRepo(roots);
    removeTempDir(home);
    roots = undefined;
    home = undefined;
    isolation.restore();
  });

  it("exits 11 with today's sentence, prompts nothing and leaves nothing behind (ac-fresh-refusal)", async () => {
    roots = createPreflightRepo({ plan: { phases: [{}, { model: UNKNOWN_MODEL }] } });
    home = realpathSync(mkdtempSync(join(tmpdir(), "phax-leaves-nothing-home-")));
    process.chdir(roots.repo);
    const branchesBefore = git(["branch", "--list"], roots.repo);
    const worktreesBefore = git(["worktree", "list", "--porcelain"], roots.repo);

    const result = await phaxCall(["run", "--plan", "plan.md"], {
      env: { PHAX_HOME: home },
      stdin: "",
      stdinIsTerminal: false,
    });

    expect(result.code).toBe(11);
    // The home note PHAX_HOME brings comes first; the refusal follows it.
    expect(result.errLines[0]).toBe(`phax home: ${home} (PHAX_HOME)`);
    expect(result.errLines.slice(1).join("\n")).toMatch(
      /^phax run failed: Model preflight failed: 1 phase\(s\) have a model configuration that phax cannot run$/m,
    );
    // Nothing asked: stdin never read, nothing said on stdout.
    expect(result.stdinReads).toBe(0);
    expect(result.out).toBe("");

    // No run folder, registry entry, lock or telemetry file.
    expect(entries(join(roots.stateRoot, "runs"))).toEqual([]);
    expect(existsSync(join(roots.stateRoot, "registry.json"))).toBe(false);
    expect(entries(join(roots.stateRoot, "locks"))).toEqual([]);
    expect(filesNamed(roots.stateRoot, "semantic.jsonl")).toEqual([]);
    expect(filesNamed(home, "semantic.jsonl")).toEqual([]);
    // No branch phax/<slug>, no worktree.
    expect(git(["branch", "--list", "phax/*"], roots.repo)).toBe("");
    expect(git(["branch", "--list"], roots.repo)).toBe(branchesBefore);
    expect(git(["worktree", "list", "--porcelain"], roots.repo)).toBe(worktreesBefore);
  });
});
