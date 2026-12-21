/**
 * Acceptance tests of `phax schema upgrade` and `phax init` on the stamped configuration layers
 * (spec stamped-phax-json §5.9 to §5.14, §6), frozen by phase-06 and passed by phase-07.
 *
 * ac-upgrade-rewrites: in a project whose phax.json, phax.local.json and phax home config.json are
 * in the 0.47 shape, `phax schema upgrade` stamps all three, keeping every other line, `phax
 * validate` then exits 0, and a second upgrade writes nothing and says every layer is current.
 * Under `--json` the first answers `upgraded` with each file and its format, the second `current`.
 *
 * ac-upgrade-outside-project: outside any repository, `phax ls --all` refuses a 0.47 phax home
 * config.json with exit 2; `phax schema upgrade` stamps that file alone, and `phax ls --all` then
 * exits 0.
 *
 * ac-upgrade-unreadable: a 0.47 phax.json its frozen module refuses (gate profile `standard` is a
 * list of steps) fails the upgrade, naming phax.json and `gateProfiles.standard`, and no layer is
 * written, not even the readable phax.local.json.
 *
 * ac-init-stamped: `phax init --yes --json` writes a phax.json stamped at phax-config's current
 * stamp, without `version`, records that format, writes no phax.schema.json nor
 * phax.user.schema.json, and `phax validate` accepts it.
 *
 * Each test spawns the phax CLI (`tsx src/cli/main.ts`) in its own temporary repository (or a
 * directory outside any repository) with its own HOME and PHAX_HOME. The 0.47 documents are
 * written literally, one member per line with two-space indentation; the stamps come from
 * `currentSchemaUrl`. Only paths, URLs, exit codes, the `current` statement's key word and file
 * bytes are asserted, never a sentence.
 *
 * Today the upgrade rewrites the local editor schemas and never touches the layers, and init writes
 * those schemas: every test carries `it.fails` until phase-07.
 */
import { mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { currentSchemaUrl } from "../../src/schemas/persisted.js";
import {
  CLI_BOUND_MS,
  CLI_LAUNCHER,
  GIT_BOUND_MS,
  boundedOutput,
  boundedSpawn,
  cliArgs,
  type BoundedExit,
} from "../helpers/boundedSpawn.js";
import { isolateGit } from "../helpers/isolateGit.js";
import { phaxHomeEnv } from "../helpers/isolatePhaxHome.js";
import { removeTempDir } from "../helpers/tempGit.js";
import { initTestRepo } from "../helpers/testRepo.js";

/** A 0.47 phax.json, frozen with this file: `$schema` names the local phax.schema.json and
 *  `version` is 1. Its body is valid at the current stamp. */
const OLDER_PHAX_JSON = `{
  "$schema": "./phax.schema.json",
  "version": 1,
  "name": "garden",
  "beforeGate": [],
  "gateProfiles": {
    "standard": {
      "protectedPaths": [],
      "beforeGate": [],
      "steps": [
        {
          "command": "true",
          "surface": "local",
          "firing": "every-phase"
        }
      ]
    }
  },
  "publish": {
    "auto": false
  }
}
`;

/** A 0.47 phax.json phax-config's frozen module refuses: gate profile `standard` is a list of
 *  steps, not a profile. */
const UNREADABLE_PHAX_JSON = `{
  "$schema": "./phax.schema.json",
  "version": 1,
  "name": "garden",
  "beforeGate": [],
  "gateProfiles": {
    "standard": [
      {
        "command": "true",
        "surface": "local",
        "firing": "every-phase"
      }
    ]
  }
}
`;

/** A 0.47 phax.local.json, frozen with this file: no `$schema`. */
function olderLocalJson(stateRoot: string): string {
  return `{
  "state": {
    "root": ${JSON.stringify(stateRoot)}
  }
}
`;
}

/** A 0.47 phax home config.json, frozen with this file: no `$schema`. */
function olderHomeConfig(stateRoot: string): string {
  return `{
  "agent": {
    "maxFixAttempts": 3
  },
  "state": {
    "root": ${JSON.stringify(stateRoot)}
  }
}
`;
}

const TOP_LEVEL_STAMP = /^ {2}"\$schema":/;
const TOP_LEVEL_VERSION = /^ {2}"version":/;

/** The lines of `text` without its top-level `$schema` and `version` members: what the upgrade
 *  keeps, byte for byte. */
function keptLines(text: string): readonly string[] {
  return text
    .split("\n")
    .filter((line) => !TOP_LEVEL_STAMP.test(line) && !TOP_LEVEL_VERSION.test(line));
}

/** The first member of the JSON object `text` holds, as `[key, value]`. */
function firstMember(text: string): readonly [string, unknown] | undefined {
  const value: unknown = JSON.parse(text);
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("the file holds no JSON object");
  }
  return Object.entries(value)[0];
}

function hasKey(text: string, key: string): boolean {
  const value: unknown = JSON.parse(text);
  return typeof value === "object" && value !== null && Object.hasOwn(value, key);
}

/** An answer's `--json` value, as a record. */
function answerOf(result: BoundedExit): Readonly<Record<string, unknown>> {
  const value: unknown = JSON.parse(result.stdout);
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`no JSON object on stdout: ${result.stdout}\n${result.stderr}`);
  }
  return Object.fromEntries(Object.entries(value));
}

let restoreGit: () => void;
const dirs: string[] = [];

beforeAll(() => {
  restoreGit = isolateGit();
});

afterAll(() => {
  restoreGit();
});

afterEach(() => {
  for (const dir of dirs.splice(0)) removeTempDir(dir);
});

function tempDir(prefix: string): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  dirs.push(dir);
  return dir;
}

/** `phax <argv>` as a process in `cwd`, with this test's PHAX_HOME. */
function phax(cwd: string, phaxHome: string, argv: readonly string[]): BoundedExit {
  return boundedSpawn(CLI_LAUNCHER, cliArgs(...argv), {
    boundMs: CLI_BOUND_MS,
    cwd,
    env: { ...phaxHomeEnv(), PHAX_HOME: phaxHome },
  });
}

/** A fresh git repository named garden, with one commit. */
function gardenRepo(): string {
  const repo = join(tempDir("phax-schema-upgrade-"), "garden");
  initTestRepo(repo, {
    initialBranch: "main",
    identity: { name: "Gardener", email: "gardener@example.test" },
  });
  return repo;
}

function commitAll(repo: string): void {
  const git = (...args: string[]) =>
    boundedOutput("git", args, { boundMs: GIT_BOUND_MS, cwd: repo });
  git("add", "-A");
  git("commit", "-q", "--allow-empty", "-m", "chore: garden");
}

interface OlderLayers {
  readonly repo: string;
  readonly phaxHome: string;
  readonly phaxJson: string;
  readonly localJson: string;
  readonly homeConfig: string;
}

/** A garden project with a 0.47 phax.json (committed), a 0.47 phax.local.json (excluded) and a
 *  PHAX_HOME whose config.json is in the 0.47 shape. */
function olderLayers(): OlderLayers {
  const repo = gardenRepo();
  const stateRoot = tempDir("phax-schema-upgrade-state-");
  const phaxHome = tempDir("phax-schema-upgrade-home-");
  const phaxJson = join(repo, "phax.json");
  const localJson = join(repo, "phax.local.json");
  const homeConfig = join(phaxHome, "config.json");
  writeFileSync(phaxJson, OLDER_PHAX_JSON);
  writeFileSync(localJson, olderLocalJson(stateRoot));
  writeFileSync(join(repo, ".git", "info", "exclude"), "phax.local.json\n");
  commitAll(repo);
  writeFileSync(homeConfig, olderHomeConfig(stateRoot));
  return { repo, phaxHome, phaxJson, localJson, homeConfig };
}

describe(
  "ac-upgrade-rewrites: phax schema upgrade stamps the older layers",
  {
    timeout: 120_000,
  },
  () => {
    it("stamps all three layers keeping every other line, validate passes, and a second upgrade writes nothing", () => {
      const p = olderLayers();
      const files = [
        { path: p.phaxJson, format: "phax-config" },
        { path: p.localJson, format: "phax-user-overlay" },
        { path: p.homeConfig, format: "phax-user-overlay" },
      ] as const;
      const before = new Map(files.map((file) => [file.path, readFileSync(file.path, "utf8")]));

      const first = phax(p.repo, p.phaxHome, ["schema", "upgrade"]);
      const firstText = `${first.stdout}\n${first.stderr}`;
      expect(first.status, firstText).toBe(0);
      for (const file of files) expect(firstText).toContain(file.path);

      for (const file of files) {
        const text = readFileSync(file.path, "utf8");
        expect(firstMember(text), file.path).toEqual(["$schema", currentSchemaUrl(file.format)]);
        expect(hasKey(text, "version"), file.path).toBe(false);
        // The byte-keeping oracle: only the `$schema` and `version` members changed.
        expect(keptLines(text), file.path).toEqual(keptLines(before.get(file.path) ?? ""));
      }

      const validate = phax(p.repo, p.phaxHome, ["validate"]);
      expect(validate.status, `${validate.stdout}\n${validate.stderr}`).toBe(0);

      const upgraded = files.map((file) => readFileSync(file.path));
      const second = phax(p.repo, p.phaxHome, ["schema", "upgrade"]);
      const secondText = `${second.stdout}\n${second.stderr}`;
      expect(second.status, secondText).toBe(0);
      expect(secondText).toMatch(/current/i);
      files.forEach((file, index) => {
        expect(readFileSync(file.path).equals(upgraded[index] ?? Buffer.alloc(0)), file.path).toBe(
          true,
        );
      });
    });

    it("--json answers upgraded with each file and its format, then current with no files", () => {
      const p = olderLayers();

      const first = phax(p.repo, p.phaxHome, ["schema", "upgrade", "--json"]);
      expect(first.status, first.stderr).toBe(0);
      const upgraded = answerOf(first);
      expect(upgraded["kind"]).toBe("upgraded");
      expect(upgraded["files"]).toEqual(
        expect.arrayContaining([
          { path: p.phaxJson, format: "phax-config" },
          { path: p.localJson, format: "phax-user-overlay" },
          { path: p.homeConfig, format: "phax-user-overlay" },
        ]),
      );
      expect(upgraded["files"]).toHaveLength(3);
      expect(upgraded["written"]).toHaveLength(3);
      expect(upgraded["written"]).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ format: currentSchemaUrl("phax-config") }),
          expect.objectContaining({ format: currentSchemaUrl("phax-user-overlay") }),
        ]),
      );

      const second = phax(p.repo, p.phaxHome, ["schema", "upgrade", "--json"]);
      expect(second.status, second.stderr).toBe(0);
      expect(answerOf(second)).toMatchObject({ kind: "current", files: [], written: [] });
    });
  },
);

/** A phax.json stamped 0.48.0, the frozen phax-config shape: `$schema` first, no `version`. */
const STAMPED_0_48_0_PHAX_JSON = OLDER_PHAX_JSON.replace(
  `  "$schema": "./phax.schema.json",\n  "version": 1,\n`,
  `  "$schema": "https://docs.phax.run/schemas/phax-config/0.48.0.json",\n`,
);

describe(
  "a phax.json stamped 0.48.0: it loads, and phax schema upgrade restamps it",
  {
    timeout: 120_000,
  },
  () => {
    it("validates, then the upgrade changes only its $schema line, and a second upgrade writes nothing", () => {
      const repo = gardenRepo();
      const phaxHome = tempDir("phax-schema-upgrade-home-");
      const phaxJson = join(repo, "phax.json");
      writeFileSync(phaxJson, STAMPED_0_48_0_PHAX_JSON);
      commitAll(repo);

      const before = phax(repo, phaxHome, ["validate"]);
      expect(before.status, `${before.stdout}\n${before.stderr}`).toBe(0);

      const first = phax(repo, phaxHome, ["schema", "upgrade", "--json"]);
      expect(first.status, first.stderr).toBe(0);
      expect(answerOf(first)).toMatchObject({
        kind: "upgraded",
        files: [{ path: phaxJson, format: "phax-config" }],
      });

      const after = readFileSync(phaxJson, "utf8").split("\n");
      const original = STAMPED_0_48_0_PHAX_JSON.split("\n");
      expect(after).toHaveLength(original.length);
      const changed = after.flatMap((line, index) => (line === original[index] ? [] : [index]));
      expect(changed).toEqual([1]);
      expect(after[1]).toBe(`  "$schema": ${JSON.stringify(currentSchemaUrl("phax-config"))},`);

      const validate = phax(repo, phaxHome, ["validate"]);
      expect(validate.status, `${validate.stdout}\n${validate.stderr}`).toBe(0);

      const second = phax(repo, phaxHome, ["schema", "upgrade", "--json"]);
      expect(second.status, second.stderr).toBe(0);
      expect(answerOf(second)).toMatchObject({ kind: "current", files: [] });
    });
  },
);

describe(
  "ac-upgrade-outside-project: outside a repository the upgrade stamps the home config alone",
  {
    timeout: 120_000,
  },
  () => {
    it("phax ls --all exits 2, the upgrade stamps config.json, and phax ls --all then exits 0", () => {
      const outside = tempDir("phax-schema-upgrade-outside-");
      const phaxHome = tempDir("phax-schema-upgrade-home-");
      const stateRoot = tempDir("phax-schema-upgrade-state-");
      const homeConfig = join(phaxHome, "config.json");
      const original = olderHomeConfig(stateRoot);
      writeFileSync(homeConfig, original);
      const listing = readdirSync(outside);

      const refused = phax(outside, phaxHome, ["ls", "--all"]);
      expect(refused.status, `${refused.stdout}\n${refused.stderr}`).toBe(2);

      const upgrade = phax(outside, phaxHome, ["schema", "upgrade"]);
      const upgradeText = `${upgrade.stdout}\n${upgrade.stderr}`;
      expect(upgrade.status, upgradeText).toBe(0);
      expect(upgradeText).toContain(homeConfig);

      const text = readFileSync(homeConfig, "utf8");
      expect(firstMember(text)).toEqual(["$schema", currentSchemaUrl("phax-user-overlay")]);
      expect(keptLines(text)).toEqual(keptLines(original));
      // Only config.json was written: nothing appears in the directory the upgrade ran from.
      expect(readdirSync(outside)).toEqual(listing);
      expect(readdirSync(phaxHome)).toEqual(["config.json"]);

      const listed = phax(outside, phaxHome, ["ls", "--all"]);
      expect(listed.status, `${listed.stdout}\n${listed.stderr}`).toBe(0);
    });
  },
);

describe(
  "ac-upgrade-unreadable: an older layer its frozen module refuses stops the upgrade",
  {
    timeout: 120_000,
  },
  () => {
    it("exits non-zero naming phax.json and gateProfiles.standard, and writes no layer", () => {
      const repo = gardenRepo();
      const phaxHome = tempDir("phax-schema-upgrade-home-");
      const stateRoot = tempDir("phax-schema-upgrade-state-");
      const phaxJson = join(repo, "phax.json");
      const localJson = join(repo, "phax.local.json");
      writeFileSync(phaxJson, UNREADABLE_PHAX_JSON);
      writeFileSync(localJson, olderLocalJson(stateRoot));
      writeFileSync(join(repo, ".git", "info", "exclude"), "phax.local.json\n");
      commitAll(repo);
      const phaxBefore = readFileSync(phaxJson);
      const localBefore = readFileSync(localJson);
      const listing = readdirSync(repo);

      const result = phax(repo, phaxHome, ["schema", "upgrade"]);
      const text = `${result.stdout}\n${result.stderr}`;
      expect(result.status, text).not.toBe(0);
      expect(text).toContain(phaxJson);
      expect(text).toContain("gateProfiles.standard");
      expect(readFileSync(phaxJson).equals(phaxBefore)).toBe(true);
      expect(readFileSync(localJson).equals(localBefore)).toBe(true);
      expect(readdirSync(repo)).toEqual(listing);
    });
  },
);

describe(
  "ac-init-stamped: phax init writes a stamped phax.json and no local schemas",
  {
    timeout: 120_000,
  },
  () => {
    it("init --yes --json writes $schema first and no version, no editor schemas, and validates", () => {
      const repo = gardenRepo();
      const phaxHome = tempDir("phax-schema-upgrade-home-");

      const result = phax(repo, phaxHome, ["init", "--yes", "--json"]);
      expect(result.status, result.stderr).toBe(0);

      const text = readFileSync(join(repo, "phax.json"), "utf8");
      expect(firstMember(text)).toEqual(["$schema", currentSchemaUrl("phax-config")]);
      expect(hasKey(text, "version")).toBe(false);
      expect(readdirSync(repo)).not.toContain("phax.schema.json");
      expect(readdirSync(repo)).not.toContain("phax.user.schema.json");

      const answer = answerOf(result);
      expect(answer["written"]).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ path: "phax.json", format: currentSchemaUrl("phax-config") }),
        ]),
      );

      const validate = phax(repo, phaxHome, ["validate"]);
      expect(validate.status, `${validate.stdout}\n${validate.stderr}`).toBe(0);
    });
  },
);
