// The npm launcher's update notice: `checkForUpdate` against a temporary home holding a fresh
// update cache (so no refresh starts) and a fixture server (so a stray refresh never leaves the
// machine), with stderr captured.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadLauncher, startFixtureServer, testConfig } from "../helpers/launcherFixture.js";

const launcher = loadLauncher();
const NPM_PATH = "/usr/local/lib/node_modules/@lbdremy/phax/bin/phax";

type Server = Awaited<ReturnType<typeof startFixtureServer>>;

const servers: Server[] = [];
const homes: string[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(servers.splice(0).map((server) => server.close()));
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true });
});

/** The stderr `checkForUpdate` writes with `version` running, `latest` cached and `launcherPath`. */
async function notice(
  version: string,
  latest: string,
  launcherPath: (home: string) => string = () => NPM_PATH,
): Promise<string> {
  const server = await startFixtureServer();
  servers.push(server);
  const home = mkdtempSync(join(tmpdir(), "phax-launcher-notice-"));
  homes.push(home);
  const binDir = join(home, ".phax", "bin");
  mkdirSync(binDir, { recursive: true });
  writeFileSync(
    join(binDir, ".update-check.json"),
    JSON.stringify({ latest, checkedAt: Date.now() }),
  );
  const config = testConfig(home, server, { version, launcherPath: launcherPath(home) });

  const written: string[] = [];
  vi.spyOn(process.stderr, "write").mockImplementation((chunk: string | Uint8Array) => {
    written.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8"));
    return true;
  });
  launcher.checkForUpdate(config);
  vi.restoreAllMocks();
  expect(server.log).toEqual([]);
  return written.join("");
}

describe("npm launcher: update notice", () => {
  it("prints nothing for a cache naming the previous release", async () => {
    const out = await notice("0.47.0", "0.46.0");
    expect(out).not.toContain("update available");
    expect(out).not.toContain("to update:");
  });

  it("prints nothing for a cache equal to the running version", async () => {
    expect(await notice("0.47.0", "0.47.0")).toBe("");
  });

  it("prints nothing for a cache holding not-a-version", async () => {
    expect(await notice("0.47.0", "not-a-version")).toBe("");
  });

  it("announces a newer release naming both versions, then the update command", async () => {
    expect(await notice("0.47.0", "0.48.0")).toBe(
      "\nphax: update available v0.47.0 → v0.48.0\n  to update: npm update -g @lbdremy/phax\n\n",
    );
  });

  it.each([
    ["0.47.0-rc.1", "0.47.0", true],
    ["0.47.0-rc.2", "0.47.0-rc.10", true],
    ["0.47.0-alpha", "0.47.0-alpha.1", true],
    ["0.47.0-1", "0.47.0-alpha", true],
    ["0.47.0", "0.47.1-rc.1", true],
    ["0.9.0", "0.10.0", true],
    ["0.47.0", "0.47.0-rc.1", false],
  ] as const)("running %s with %s cached announces: %s", async (version, latest, announced) => {
    const out = await notice(version, latest);
    if (announced) {
      expect(out).toContain(`phax: update available v${version} → v${latest}\n`);
      expect(out).toContain("  to update: ");
    } else {
      expect(out).toBe("");
    }
  });

  it("names mise for a launcher under a mise npm-backend install", async () => {
    const out = await notice("0.47.0", "0.48.0", (home) =>
      join(
        home,
        ".local",
        "share",
        "mise",
        "installs",
        "npm-lbdremy-phax",
        "0.47.0",
        "node_modules",
        ".bin",
        "phax",
      ),
    );
    expect(out).toContain("  to update: mise upgrade npm:@lbdremy/phax\n");
    expect(out).not.toContain("npm update -g");
  });

  it("names npm for a launcher under a global npm prefix", async () => {
    const out = await notice("0.47.0", "0.48.0", () => NPM_PATH);
    expect(out.split("\n")).toContain("  to update: npm update -g @lbdremy/phax");
  });
});
