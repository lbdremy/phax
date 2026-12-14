/**
 * A hold comes only from `phax run --hold`: no configuration layer carries one.
 * The existing unknown-key refusal already exits 2; this pins it, and no schema
 * changes for it. Real config loading in a temporary repository, with the home
 * directory replaced so ~/.phax is never read.
 */
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import { GIT_BOUND_MS, boundedOutput } from "../helpers/boundedSpawn.js";
import { stampedPhaxJson } from "../helpers/configLayers.js";
import { phaxCall } from "../helpers/runnerCall.js";
import { disableGitAutoMaintenance, removeTempDir } from "../helpers/tempGit.js";

const home = vi.hoisted(() => ({ dir: "" }));

vi.mock("node:os", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:os")>()),
  homedir: () => home.dir,
}));

const PHAX_JSON = stampedPhaxJson({
  name: "invoice-export",
  beforeGate: [],
  gateProfiles: {
    standard: {
      protectedPaths: [],
      beforeGate: [],
      steps: [{ command: "true", surface: "local", firing: "every-phase", output: "log" }],
    },
  },
});

let repo: string;
let root: string;

function validate() {
  return phaxCall(["validate"]).then(({ code, errLines }) => ({ code, errors: errLines }));
}

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "phax-hold-config-")));
  repo = join(root, "repo");
  home.dir = join(root, "home");
  mkdirSync(repo);
  mkdirSync(join(home.dir, ".phax"), { recursive: true });
  boundedOutput("git", ["init", "--quiet"], { boundMs: GIT_BOUND_MS, cwd: repo });
  disableGitAutoMaintenance(repo);
  vi.spyOn(process, "cwd").mockReturnValue(repo);
});

afterEach(() => {
  vi.restoreAllMocks();
  removeTempDir(root);
});

describe("a hold in configuration", () => {
  it("accepts the project config without one (control)", async () => {
    writeFileSync(join(repo, "phax.json"), JSON.stringify(PHAX_JSON));
    expect((await validate()).code).toBe(0);
  });

  it("is refused in phax.json with exit 2, naming the unknown key", async () => {
    writeFileSync(
      join(repo, "phax.json"),
      JSON.stringify({ ...PHAX_JSON, review: { holdPhases: true } }),
    );
    const { code, errors } = await validate();
    expect(code).toBe(2);
    expect(errors.join("\n")).toContain("holdPhases");
  });

  it("is refused in the home config with exit 2, naming the unknown key", async () => {
    writeFileSync(join(repo, "phax.json"), JSON.stringify(PHAX_JSON));
    writeFileSync(
      join(home.dir, ".phax", "config.json"),
      JSON.stringify({ $schema: currentSchemaUrl("phax-user-overlay"), hold: true }),
    );
    const { code, errors } = await validate();
    expect(code).toBe(2);
    expect(errors.join("\n")).toContain("hold");
  });
});
