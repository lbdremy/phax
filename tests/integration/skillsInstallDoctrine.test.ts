// `phax skills install --target claude` at project scope, through the real CLI: it writes each
// kind's contract skill and its default doctrine skill under `.claude/skills/`, never touches
// `.phax/doctrine/`, and each installed contract skill points an interactive agent to the project
// doctrine place and to the default doctrine skill. HOME, PHAX_HOME, GIT_CONFIG_GLOBAL and
// GIT_CONFIG_NOSYSTEM point into a temporary directory.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DOCTRINE_SKILLS,
  projectDoctrinePath,
  type DoctrineKind,
} from "../../src/domain/doctrine/kinds.js";
import { EXPOSED_SKILL_NAMES } from "../../src/domain/skills/catalog.js";
import { CLI_BOUND_MS, CLI_LAUNCHER, boundedSpawn, cliArgs } from "../helpers/boundedSpawn.js";
import { childEnvUnder } from "../helpers/providerStoreRoots.js";

const PROJECT_PLAN_DOCTRINE = "# Our plan doctrine\n\nSmall phases, always.\n";
const KINDS: readonly DoctrineKind[] = ["spec", "plan", "review", "decide-spec", "decide-plan"];

let base: string;
let repo: string;
let stdout: string;

function installedSkill(name: string): string {
  return readFileSync(join(repo, ".claude", "skills", name, "SKILL.md"), "utf8");
}

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), "phax-skills-install-doctrine-"));
  repo = join(base, "repo");
  const home = join(base, "home");
  mkdirSync(join(repo, ".phax", "doctrine"), { recursive: true });
  mkdirSync(home, { recursive: true });
  writeFileSync(join(base, "gitconfig"), "");
  writeFileSync(join(repo, ".phax", "doctrine", "plan.md"), PROJECT_PLAN_DOCTRINE);
  const result = boundedSpawn(
    CLI_LAUNCHER,
    cliArgs("skills", "install", "--target", "claude", "--scope", "project"),
    {
      boundMs: CLI_BOUND_MS,
      cwd: repo,
      env: childEnvUnder(home, {
        PHAX_HOME: join(home, ".phax"),
        GIT_CONFIG_GLOBAL: join(base, "gitconfig"),
        GIT_CONFIG_NOSYSTEM: "1",
      }),
    },
  );
  expect(result.status, result.stderr).toBe(0);
  stdout = result.stdout;
});

afterEach(() => {
  rmSync(base, { recursive: true, force: true });
});

describe("phax skills install, project scope (ac-install)", () => {
  it("writes every contract skill and default doctrine skill, each contract before its doctrine", () => {
    for (const name of EXPOSED_SKILL_NAMES) {
      expect(existsSync(join(repo, ".claude", "skills", name, "SKILL.md")), name).toBe(true);
    }
    for (const kind of KINDS) {
      const { contract, defaultDoctrine } = DOCTRINE_SKILLS[kind];
      const at = stdout.indexOf(`${contract}:`);
      expect(at, contract).toBeGreaterThanOrEqual(0);
      expect(stdout.indexOf(`${defaultDoctrine}:`), defaultDoctrine).toBeGreaterThan(at);
    }
  });

  it("leaves .phax/doctrine exactly as it was", () => {
    expect(readFileSync(join(repo, ".phax", "doctrine", "plan.md"), "utf8")).toBe(
      PROJECT_PLAN_DOCTRINE,
    );
    expect(readdirSync(join(repo, ".phax", "doctrine"))).toEqual(["plan.md"]);
    expect(readdirSync(join(repo, ".phax"))).toEqual(["doctrine"]);
  });
});

describe("the pointer in each installed contract skill (ac-interactive)", () => {
  it.each(KINDS)("%s names its project doctrine and its default doctrine skill", (kind) => {
    const { contract, defaultDoctrine } = DOCTRINE_SKILLS[kind];
    const text = installedSkill(contract).replace(/\s+/g, " ");
    expect(text).toContain(
      `\`${projectDoctrinePath(kind)}\`: when that file exists, follow it; otherwise follow the \`${defaultDoctrine}\` skill`,
    );
  });
});
