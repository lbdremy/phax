/**
 * A fresh `phax run` clears its plan once: the shared run preflight set probes the mcp.allow entry
 * once and the working tree is checked once, and the first phase still gates with the plan's
 * declared gate profile. Acceptance test of the cleared-plan migration (phase-07 passes it).
 *
 * Today the fresh-run preflight and executePlan each run the shared set, and prepareRunBranch
 * checks the tree again after the preflight's own check, so both counts are 2.
 *
 * phax's whole program runs through the runner from a temporary git repository with a separate
 * temporary state root and a temporary PHAX_HOME (no routing file: the real loader serves the
 * defaults). The counts are taken at the adapters: every FileSystem layer src/infra/fs.js builds
 * counts `exists` calls on the mcp.allow entry, and every Git layer src/infra/git.js builds counts
 * `workingTreeStatus` calls. Everything else delegates to the real adapters. The provider backend is a fake
 * that writes each phase's planned file and its handoff.
 */
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { Effect, Result } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decodeClaudeSessionId } from "../../src/domain/branded.js";
import { AgentInvocationError } from "../../src/domain/errors.js";
import { fillHandoffDraftIn } from "../../src/infra/fakes/backend.js";
import type { AgentRunOptions, BackendOps } from "../../src/ports/backend.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import { isolatePhaxHome } from "../helpers/isolatePhaxHome.js";
import { phaxCall } from "../helpers/runnerCall.js";
import { removeTempDir } from "../helpers/tempGit.js";
import {
  createPreflightRepo,
  git,
  type PreflightRepo,
  removePreflightRepo,
} from "./helpers/preflightRepo.js";

/** The mcp.allow entry, repository-relative, as phax.json lists it. */
const MCP_ENTRY = "mcp/server.json";

const counts = vi.hoisted(() => ({ mcpExists: 0, workingTreeStatus: 0 }));

/** Whether `path` names the mcp.allow entry, as given or resolved against a root. */
const isMcpEntry = (path: string): boolean =>
  path === "mcp/server.json" || path.endsWith("/mcp/server.json");

// HOME goes to a temporary folder, so nothing reaches the developer's dotfiles.
vi.mock("node:os", async (importOriginal) =>
  (await import("../helpers/isolatePhaxHome.js")).isolatedOs(await importOriginal()),
);
// Every FileSystem layer counts `exists` on the mcp.allow entry, rooted views included.
vi.mock("../../src/infra/fs.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/infra/fs.js")>();
  const { Context, Effect: E, Layer } = await import("effect");
  const { FileSystem } = await import("../../src/ports/fs.js");
  type Ops = import("../../src/ports/fs.js").FileSystemOps;
  const counting = (ops: Ops): Ops => ({
    ...ops,
    exists: (path) => {
      if (isMcpEntry(path)) counts.mcpExists += 1;
      return ops.exists(path);
    },
    rootedAt: (root) => counting(ops.rootedAt(root)),
  });
  const wrap = (layer: import("effect").Layer.Layer<import("../../src/ports/fs.js").FileSystem>) =>
    Layer.effectContext(
      E.map(Layer.build(layer), (ctx) =>
        Context.add(ctx, FileSystem, counting(Context.get(ctx, FileSystem))),
      ),
    );
  return {
    ...actual,
    NodeFileSystemLayer: wrap(actual.NodeFileSystemLayer),
    makeRootedNodeFileSystemLayer: (root: string) =>
      wrap(actual.makeRootedNodeFileSystemLayer(root)),
  };
});
// Every Git layer counts `workingTreeStatus`, the worktree guard it provides kept.
vi.mock("../../src/infra/git.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/infra/git.js")>();
  const { Context, Effect: E, Layer } = await import("effect");
  const { Git } = await import("../../src/ports/git.js");
  type Ops = import("../../src/ports/git.js").GitOps;
  const counting = (ops: Ops): Ops => ({
    ...ops,
    workingTreeStatus: (repo) => {
      counts.workingTreeStatus += 1;
      return ops.workingTreeStatus(repo);
    },
  });
  const wrap = (layer: import("effect").Layer.Layer<import("../../src/ports/git.js").Git>) =>
    Layer.effectContext(
      E.map(Layer.build(layer), (ctx) => Context.add(ctx, Git, counting(Context.get(ctx, Git)))),
    );
  return {
    ...actual,
    NodeGitLayer: wrap(actual.NodeGitLayer),
    makeNodeGitLayer: (options?: { readonly repoRoot: string }) =>
      wrap(actual.makeNodeGitLayer(options)),
  };
});
vi.mock("../../src/app/loadTelemetryConfig.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/app/loadTelemetryConfig.js")>();
  const effect = await import("effect");
  return { ...actual, loadTelemetryConfig: vi.fn(() => effect.Result.succeed({ enabled: false })) };
});
// No provider CLI is reachable: every session is played by `builderBackend`.
vi.mock("../../src/infra/providers/dispatcher.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/infra/providers/dispatcher.js")>();
  const effect = await import("effect");
  const { Backend } = await import("../../src/ports/backend.js");
  return {
    ...actual,
    makeNodeBackendLayer: vi.fn(() => effect.Layer.succeed(Backend, builderBackend())),
  };
});

/** What a phase's handoff turn delivers: the one entry it fills the draft with. */
const DELIVERED = "The step.";

const phaseOf = (options: AgentRunOptions): string =>
  basename(options.phaseFolderPath ?? options.cwd);

/** A headless session writes its phase's planned file; its resume fills the phase's handoff draft. */
function builderBackend(): BackendOps {
  const unused = () => Effect.fail(new AgentInvocationError({ message: "not played here" }));
  return {
    runAgent: (_prompt, options) =>
      Effect.sync(() => {
        const n = phaseOf(options).slice("phase-".length);
        mkdirSync(join(options.cwd, "src"), { recursive: true });
        writeFileSync(join(options.cwd, "src", `step-${n}.ts`), `export const step = ${n};\n`);
        return {
          sessionId: Result.getOrThrow(decodeClaudeSessionId(`S-${n}`)),
          outputPath: "",
          finalText: "",
          structured: null,
        };
      }),
    resumeAgentSession: (sessionId, _prompt, options) =>
      Effect.sync(() => {
        fillHandoffDraftIn(options.cwd, DELIVERED);
        return { sessionId, outputPath: "", finalText: "", structured: null };
      }),
    complete: unused,
    confinementRefusal: () => Effect.succeed(null),
    probe: unused,
    captureTranscript: () =>
      Effect.succeed({ status: "missing", reason: "not-found", detail: "not played here" }),
  };
}

// `declared` appends the phase it gates to a marker file outside the repository; `other`, listed
// first, always fails. A step's command is split on whitespace, never run by a shell.
const MARK_SCRIPT =
  "import { appendFileSync } from 'node:fs';\n" +
  "import { basename } from 'node:path';\n" +
  "appendFileSync(process.argv[2], basename(process.cwd()) + '\\n');\n";
const FAIL_SCRIPT = "process.exit(1);\n";

function phaxJson(r: PreflightRepo, marker: string): string {
  return (
    JSON.stringify(
      {
        $schema: currentSchemaUrl("phax-config"),
        name: r.namespace,
        state: { root: r.stateRoot },
        beforeGate: [],
        gateProfiles: {
          other: {
            protectedPaths: [],
            beforeGate: [],
            steps: [
              { command: "node scripts/fail-gate.mjs", surface: "local", firing: "every-phase" },
            ],
          },
          standard: {
            protectedPaths: [],
            beforeGate: [],
            steps: [
              {
                command: `node scripts/mark-gate.mjs ${marker}`,
                surface: "local",
                firing: "every-phase",
              },
            ],
          },
        },
        publish: { auto: false },
        review: { compliance: { enabled: false } },
        security: { mcp: { mode: "allowlist", allow: [MCP_ENTRY] } },
      },
      null,
      2,
    ) + "\n"
  );
}

/** Every gate attempt log of a phase folder, in name order. */
function gateLogs(phaseFolder: string): readonly string[] {
  return readdirSync(phaseFolder)
    .filter((name) => /^checks-attempt-\d+\.log$/.test(name))
    .toSorted()
    .map((name) => readFileSync(join(phaseFolder, name), "utf8"));
}

let roots: PreflightRepo | undefined;
let home: string | undefined;
let origCwd: string;
let isolation: ReturnType<typeof isolatePhaxHome>;

beforeEach(() => {
  origCwd = process.cwd();
  isolation = isolatePhaxHome();
  counts.mcpExists = 0;
  counts.workingTreeStatus = 0;
});

afterEach(() => {
  process.chdir(origCwd);
  removePreflightRepo(roots);
  removeTempDir(home);
  roots = undefined;
  home = undefined;
  isolation.restore();
});

describe("a fresh phax run clears its plan once", { timeout: 120_000 }, () => {
  // ac-fresh-once
  it("probes its mcp.allow entry once and its working tree once, and gates phase-01 with the declared profile", async () => {
    const r = createPreflightRepo({
      plan: { phases: [{}, {}] },
      files: {
        ".gitignore": ".phax-context/\n",
        [MCP_ENTRY]: "{}\n",
        "scripts/mark-gate.mjs": MARK_SCRIPT,
        "scripts/fail-gate.mjs": FAIL_SCRIPT,
      },
    });
    roots = r;
    const marker = join(r.stateRoot, "gate-marker");
    writeFileSync(join(r.repo, "phax.json"), phaxJson(r, marker));
    git(["commit", "-q", "-am", "chore: gate profiles and mcp.allow"], r.repo);
    home = realpathSync(mkdtempSync(join(tmpdir(), "phax-clears-once-home-")));
    process.chdir(r.repo);
    counts.mcpExists = 0;
    counts.workingTreeStatus = 0;

    const run = await phaxCall(["run", "--plan", "plan.md"], { env: { PHAX_HOME: home } });

    expect(run.code, run.err).toBe(0);
    // The first phase gated with the declared `standard`, never with `other`.
    expect(readFileSync(marker, "utf8").split("\n")).toContain("phase-01");
    const logs = gateLogs(join(r.stateRoot, "runs", `${r.namespace}.foo`, "phase-01"));
    expect(logs.length).toBeGreaterThan(0);
    for (const log of logs) {
      expect(log).toContain("mark-gate.mjs");
      expect(log).not.toContain("fail-gate.mjs");
    }
    expect({ mcpExists: counts.mcpExists, workingTreeStatus: counts.workingTreeStatus }).toEqual({
      mcpExists: 1,
      workingTreeStatus: 1,
    });
  });
});
