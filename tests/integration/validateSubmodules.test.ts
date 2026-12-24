import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import {
  CLI_BOUND_MS,
  CLI_LAUNCHER,
  GIT_BOUND_MS,
  boundedOutput,
  boundedSpawn,
  cliArgs,
} from "../helpers/boundedSpawn.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { isolatePhaxHome, phaxHomeEnv } from "../helpers/isolatePhaxHome.js";
import { removeTempDir } from "../helpers/tempGit.js";

// ac-validate-submodule: `phax validate` names the declared submodule each ** glob skips.

let root: string;
let repo: string;
let restoreGit: () => void;
let home: ReturnType<typeof isolatePhaxHome>;

beforeEach(() => {
  restoreGit = isolateGit();
  home = isolatePhaxHome();
  root = realpathSync(mkdtempSync(join(tmpdir(), "phax-validate-submodules-")));
  repo = join(root, "repo");
  mkdirSync(repo, { recursive: true });
  boundedOutput("git", ["init", "-q"], { boundMs: GIT_BOUND_MS, cwd: repo });
  writeFileSync(
    join(repo, ".gitmodules"),
    '[submodule "vendor/lint-rules"]\n\tpath = vendor/lint-rules\n\turl = https://example.invalid/lint-rules.git\n',
  );
  writeFileSync(
    join(repo, "phax.json"),
    JSON.stringify({
      $schema: currentSchemaUrl("phax-config"),
      name: "submodules",
      state: { root: join(root, "state") },
      protectedPaths: ["**/allow.json", "vendor/**/allow.json"],
      beforeGate: [],
      gateProfiles: {
        standard: {
          protectedPaths: [],
          beforeGate: [],
          steps: [{ command: "pnpm test", surface: "local", firing: "every-phase" }],
        },
      },
      publish: { auto: false },
      review: { compliance: { enabled: false } },
    }),
  );
});

afterEach(() => {
  home.restore();
  restoreGit();
  removeTempDir(root);
});

describe("phax validate and declared submodules", () => {
  it.fails("marks each ** glob (origin global, as validate prints it) with its submodule", () => {
    const result = boundedSpawn(CLI_LAUNCHER, cliArgs("validate"), {
      boundMs: CLI_BOUND_MS,
      cwd: repo,
      env: phaxHomeEnv(),
    });
    const lines = (result.stdout ?? "").split("\n");
    const line = lines.find((l) => l.startsWith("  protected paths:"));
    if (line === undefined) throw new Error(`no protected paths line in: ${result.stdout}`);
    expect(line).toContain("**/allow.json (global; skips submodule vendor/lint-rules)");
    expect(line).toContain("vendor/**/allow.json (global; skips submodule vendor/lint-rules)");
  });
});
