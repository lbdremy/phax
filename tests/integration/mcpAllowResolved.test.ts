import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Result } from "effect";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../../src/app/loadConfig.js";
import { phaxHomeOf } from "../../src/app/phaxHome.js";
import { claudePermissionFlags } from "../../src/domain/session/claudePermissionFlags.js";
import { resolveSecurityPolicy } from "../../src/domain/security/resolvePolicy.js";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { checkedHome } from "../helpers/testHome.js";

// ac-mcp-resolve: a relative mcp.allow entry is the main checkout's absolute path, in the
// loaded config and in the --mcp-config Claude is given.

let repoDir: string;
let tempHome: string;
let otherDir: string;
let originalHome: string | undefined;

beforeEach(() => {
  repoDir = realpathSync(mkdtempSync(join(tmpdir(), "phax-mcp-allow-")));
  boundedOutput("git", ["init"], { boundMs: GIT_BOUND_MS, cwd: repoDir });
  tempHome = realpathSync(mkdtempSync(join(tmpdir(), "phax-mcp-allow-home-")));
  otherDir = realpathSync(mkdtempSync(join(tmpdir(), "phax-mcp-allow-wt-")));
  originalHome = process.env["HOME"];
  process.env["HOME"] = tempHome;
});

afterEach(() => {
  if (originalHome === undefined) delete process.env["HOME"];
  else process.env["HOME"] = originalHome;
  for (const dir of [repoDir, tempHome, otherDir]) rmSync(dir, { recursive: true, force: true });
});

describe("mcp.allow resolved against the main checkout", () => {
  it.fails("loads a relative entry as an absolute path and hands it to Claude", () => {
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
    writeFileSync(join(repoDir, "mcp.json"), JSON.stringify({ mcpServers: {} }));

    const config = Result.getOrThrow(loadConfig(repoDir, checkedHome(phaxHomeOf({}, tempHome))));
    const expected = join(repoDir, "mcp.json");
    expect(config.security.mcp.allow).toEqual([expected]);

    const security = resolveSecurityPolicy({
      mode: "secure",
      worktreePath: otherDir,
      config: config.security,
    });
    const flags = claudePermissionFlags({
      security,
      cwd: otherDir,
      agentCommands: [],
      grantSettings: undefined,
    });
    const at = flags.indexOf("--mcp-config");
    expect(at).toBeGreaterThanOrEqual(0);
    expect(flags[at + 1]).toBe(expected);
  });
});
