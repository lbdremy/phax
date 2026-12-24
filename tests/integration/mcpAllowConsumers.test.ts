import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Result } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../../src/app/loadConfig.js";
import { readCodexMcpAllowServers } from "../../src/app/mcpAllowServers.js";
import { phaxHomeOf } from "../../src/app/phaxHome.js";
import { mcpAllowlistPreflight } from "../../src/app/runPreflight.js";
import { NodeFileSystemLayer } from "../../src/infra/fs.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { checkedHome } from "../helpers/testHome.js";

// ac-mcp-resolve: the preflight and Codex read the main checkout's mcp.json, whatever the cwd.
// The path is absolute whatever Claude does with a relative `--mcp-config` (q-mcp-claude-relative).

let repoDir: string;
let tempHome: string;
let otherDir: string;
let originalHome: string | undefined;
let originalCwd: string;

beforeEach(() => {
  originalCwd = process.cwd();
  repoDir = realpathSync(mkdtempSync(join(tmpdir(), "phax-mcp-consumers-")));
  boundedOutput("git", ["init"], { boundMs: GIT_BOUND_MS, cwd: repoDir });
  tempHome = realpathSync(mkdtempSync(join(tmpdir(), "phax-mcp-consumers-home-")));
  otherDir = realpathSync(mkdtempSync(join(tmpdir(), "phax-mcp-consumers-wt-")));
  originalHome = process.env["HOME"];
  process.env["HOME"] = tempHome;
});

afterEach(() => {
  process.chdir(originalCwd);
  if (originalHome === undefined) delete process.env["HOME"];
  else process.env["HOME"] = originalHome;
  for (const dir of [repoDir, tempHome, otherDir]) rmSync(dir, { recursive: true, force: true });
});

describe("mcp.allow consumers", () => {
  it("read <repo>/mcp.json even with the cwd in another directory", async () => {
    writeFileSync(
      join(repoDir, "phax.json"),
      JSON.stringify({
        $schema: currentSchemaUrl("phax-config"),
        name: "test",
        beforeGate: [],
        gateProfiles: {
          fast: {
            protectedPaths: [],
            beforeGate: [],
            steps: [{ command: "pnpm test", surface: "local", firing: "every-phase" }],
          },
        },
        security: { mcp: { mode: "allowlist", allow: ["./mcp.json"] } },
      }),
    );
    writeFileSync(
      join(repoDir, "mcp.json"),
      JSON.stringify({ mcpServers: { local: { command: "node", args: ["server.js"] } } }),
    );

    const config = Result.getOrThrow(loadConfig(repoDir, checkedHome(phaxHomeOf({}, tempHome))));
    process.chdir(otherDir);

    const preflight = await Effect.runPromise(
      Effect.result(
        mcpAllowlistPreflight(config.security.mcp).pipe(Effect.provide(NodeFileSystemLayer)),
      ),
    );
    expect(Result.isSuccess(preflight)).toBe(true);

    const read = await Effect.runPromise(
      readCodexMcpAllowServers(config.security.mcp.allow).pipe(Effect.provide(NodeFileSystemLayer)),
    );
    if (read.kind !== "servers") throw new Error(`unexpected read: ${read.kind}`);
    expect(read.servers.map((server) => server.name)).toEqual(["local"]);
  });
});
