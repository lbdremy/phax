/**
 * phax.json `finishes`, through the real `phax run --plan <plan> --dry-run` in a temporary git
 * repository: an overlay that declares finishes, and a finish holding a key other than its three
 * settings, are refused with exit 2 before anything runs, each naming what is at fault. HOME is a
 * temporary directory and git is isolated, so no real ~/.phax, credential store or global git
 * config is read.
 */
import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { phaxCall } from "../helpers/runnerCall.js";
import { removeTempDir } from "../helpers/tempGit.js";

const BASE_CONFIG = {
  $schema: currentSchemaUrl("phax-config"),
  name: "finish-repo",
  beforeGate: [],
  gateProfiles: {
    standard: {
      protectedPaths: [],
      beforeGate: [],
      steps: [{ command: "pnpm test", surface: "local", firing: "every-phase" }],
    },
  },
};

const PLAN = "phax-plan.json";

let base: string;
let repo: string;
let restoreGit: () => void;
let savedCwd: string;
let savedHome: string | undefined;

function writeConfig(extra: Record<string, unknown>, file = "phax.json"): void {
  const body =
    file === "phax.json"
      ? { ...BASE_CONFIG, ...extra }
      : { $schema: currentSchemaUrl("phax-user-overlay"), ...extra };
  writeFileSync(join(repo, file), JSON.stringify(body, null, 2));
}

beforeEach(() => {
  restoreGit = isolateGit();
  savedCwd = process.cwd();
  savedHome = process.env["HOME"];
  base = realpathSync(mkdtempSync(join(tmpdir(), "phax-finish-config-")));
  process.env["HOME"] = join(base, "home");
  mkdirSync(process.env["HOME"]);
  repo = join(base, "repo");
  mkdirSync(repo);
  boundedOutput("git", ["init"], { cwd: repo, boundMs: GIT_BOUND_MS });
  writeFileSync(join(repo, PLAN), "{}\n");
  process.chdir(repo);
});

afterEach(() => {
  process.chdir(savedCwd);
  if (savedHome === undefined) delete process.env["HOME"];
  else process.env["HOME"] = savedHome;
  removeTempDir(base);
  restoreGit();
});

describe("phax run --dry-run on a configuration declaring finishes", () => {
  it("exits 2 when phax.local.json declares finishes, naming phax.local.json", async () => {
    writeConfig({});
    writeConfig({ finishes: { light: { publish: "none" } } }, "phax.local.json");
    const result = await phaxCall(["run", "--plan", PLAN, "--dry-run"]);
    expect(result.code).toBe(2);
    expect(result.err).toContain(
      `${join(repo, "phax.local.json")}: "finishes" is accepted only in phax.json`,
    );
  });

  it("exits 2 when a finish in phax.json holds security, naming the finish and the key", async () => {
    writeConfig({ finishes: { light: { publish: "none", security: { profile: "unsafe" } } } });
    const result = await phaxCall(["run", "--plan", PLAN, "--dry-run"]);
    expect(result.code).toBe(2);
    expect(result.err).toContain(
      'finishes.light: "security" is not a finish setting; a finish sets only complianceReview, codeReview and publish',
    );
  });
});
