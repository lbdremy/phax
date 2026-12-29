// `phax schema upgrade` and its use case, upgradeConfigLayers: the layers in the 0.47 shape are
// stamped, a refusal writes no layer, and outside a project only the home's config.json is read
// (ac-upgrade-unreadable, ac-upgrade-outside-project).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Layer } from "effect";
import { upgradeConfigLayers } from "../../../src/app/upgradeConfigLayers.js";
import { FakeFileSystemImpl } from "../../../src/infra/fakes/fs.js";
import { FileSystem, FsError } from "../../../src/ports/fs.js";
import { currentSchemaUrl } from "../../../src/schemas/persisted.js";
import { PHAX_RELEASE } from "../../../src/schemas/release.js";
import { schemaUrl } from "../../../src/schemas/schemaUrl.js";
import { boundedOutput, GIT_BOUND_MS } from "../../helpers/boundedSpawn.js";
import { isolateGit } from "../../helpers/isolateGit.js";
import { phaxCall } from "../../helpers/runnerCall.js";
import { removeTempDir } from "../../helpers/tempGit.js";
import { declaredSteps } from "../../helpers/declaredSteps.js";
import { testHome } from "../../helpers/testHome.js";

/** A phax.json in the 0.47 shape whose body is valid at the current stamp. */
const OLDER_PHAX_JSON = `{
  "$schema": "./phax.schema.json",
  "version": 1,
  "name": "garden",
  "beforeGate": [],
  "gateProfiles": {
    "standard": {
      "protectedPaths": [],
      "beforeGate": [],
      "steps": [{ "command": "true", "surface": "local", "firing": "every-phase" }]
    }
  }
}
`;

/** A phax.json in the 0.47 shape its frozen module refuses: a profile written as a list. */
const UNREADABLE_PHAX_JSON = `{
  "$schema": "./phax.schema.json",
  "version": 1,
  "name": "garden",
  "beforeGate": [],
  "gateProfiles": {
    "standard": [{ "command": "true", "surface": "local", "firing": "every-phase" }]
  }
}
`;

/** A user overlay in the 0.47 shape: no `$schema`. */
const OLDER_OVERLAY = `{
  "agent": {
    "maxFixAttempts": 3
  }
}
`;

/** The release one minor above this phax's. */
function nextMinor(release: string): string {
  const [major = 0, minor = 0] = release.split(".").map(Number);
  return `${String(major)}.${String(minor + 1)}.0`;
}

let base: string;
let restoreGit: () => void;

beforeEach(() => {
  restoreGit = isolateGit();
  base = realpathSync(mkdtempSync(join(tmpdir(), "phax-schema-upgrade-unit-")));
});

afterEach(() => {
  removeTempDir(base);
  restoreGit();
});

/** A git repository named garden under the test's folder, holding `phaxJson` as phax.json. */
function gardenRepo(phaxJson: string): string {
  const repo = join(base, "garden");
  mkdirSync(repo);
  boundedOutput("git", ["init", "-q"], { cwd: repo, boundMs: GIT_BOUND_MS });
  writeFileSync(join(repo, "phax.json"), phaxJson);
  return repo;
}

/** A fake FileSystem that logs the layer each write replaces: the target of every rename. One
 *  path in `failRenameTo` fails the rename onto it. */
class LoggingFileSystem extends FakeFileSystemImpl {
  readonly replaced: string[] = [];
  readonly failRenameTo = new Set<string>();

  override rename(from: string, to: string): Effect.Effect<void, FsError> {
    if (this.failRenameTo.has(to)) {
      return Effect.fail(new FsError({ message: `EACCES: cannot replace ${to}` }));
    }
    this.replaced.push(to);
    return super.rename(from, to);
  }
}

/** A fake FileSystem holding `files`, and the log of the layers replaced through it. */
function fakeFiles(files: Readonly<Record<string, string>>): {
  readonly fs: LoggingFileSystem;
  readonly writes: readonly string[];
  readonly layer: Layer.Layer<FileSystem>;
} {
  const fs = new LoggingFileSystem();
  for (const [path, text] of Object.entries(files)) fs.setFile(path, text);
  return { fs, writes: fs.replaced, layer: Layer.succeed(FileSystem, fs) };
}

/** The error upgradeConfigLayers fails with from `cwd` and the home at `homePath`; a success
 *  fails the test. */
function refusalOf(
  cwd: string,
  homePath: string,
  layer: Layer.Layer<FileSystem>,
): Promise<{ readonly _tag: string; readonly message: string }> {
  return Effect.runPromise(
    upgradeConfigLayers({ cwd, home: testHome(homePath) }).pipe(Effect.flip, Effect.provide(layer)),
  );
}

describe("upgradeConfigLayers", () => {
  it("refuses a 0.47 phax.json its frozen module refuses, naming it and the violation, and writes no layer", async () => {
    const repo = gardenRepo(UNREADABLE_PHAX_JSON);
    const homePath = join(base, "phax-home");
    const fake = fakeFiles({
      [join(repo, "phax.json")]: UNREADABLE_PHAX_JSON,
      [join(repo, "phax.local.json")]: OLDER_OVERLAY,
      [join(homePath, "config.json")]: OLDER_OVERLAY,
    });

    const error = await refusalOf(repo, homePath, fake.layer);

    expect(error).toMatchObject({ _tag: "ConfigLayerUpgradeRefusedError" });
    expect(error.message.startsWith(join(repo, "phax.json"))).toBe(true);
    expect(error.message).toContain("gateProfiles.standard");
    expect(fake.writes).toEqual([]);
  });

  it("refuses a home config.json stamped newer than this phax after a readable 0.47 phax.json, and writes no layer", async () => {
    const repo = gardenRepo(OLDER_PHAX_JSON);
    const homePath = join(base, "phax-home");
    const newer = `{ "$schema": ${JSON.stringify(schemaUrl("phax-user-overlay", nextMinor(PHAX_RELEASE)))} }\n`;
    const fake = fakeFiles({
      [join(repo, "phax.json")]: OLDER_PHAX_JSON,
      [join(homePath, "config.json")]: newer,
    });

    const error = await refusalOf(repo, homePath, fake.layer);

    expect(error).toMatchObject({ _tag: "ConfigLayerUpgradeRefusedError" });
    expect(error.message.startsWith(join(homePath, "config.json"))).toBe(true);
    expect(error.message).toContain("upgrade phax");
    expect(fake.writes).toEqual([]);
    expect(fake.fs.getFile(join(repo, "phax.json"))).toBe(OLDER_PHAX_JSON);
  });

  it("refuses an overlay whose $schema names another format", async () => {
    const homePath = join(base, "phax-home");
    const fake = fakeFiles({
      [join(homePath, "config.json")]:
        `{ "$schema": ${JSON.stringify(currentSchemaUrl("phax-config"))} }`,
    });

    const error = await refusalOf(base, homePath, fake.layer);

    expect(error).toMatchObject({ _tag: "ConfigLayerUpgradeRefusedError" });
    expect(error.message.startsWith(join(homePath, "config.json"))).toBe(true);
    expect(fake.writes).toEqual([]);
  });

  it("refuses an overlay stamped with its own format where no shape is known, never calling it current", async () => {
    const homePath = join(base, "phax-home");
    const fake = fakeFiles({
      [join(homePath, "config.json")]:
        `{ "$schema": ${JSON.stringify(schemaUrl("phax-user-overlay", "0.47.0"))} }`,
    });

    const error = await refusalOf(base, homePath, fake.layer);

    expect(error).toMatchObject({ _tag: "ConfigLayerUpgradeRefusedError" });
    expect(error.message.startsWith(join(homePath, "config.json"))).toBe(true);
    expect(error.message).toContain("no phax-user-overlay shape is known");
    expect(fake.writes).toEqual([]);
  });

  // F6: every stamped text is staged before any layer is replaced, and a failure names the layers
  // rewritten and those not.
  describe("a failed write", () => {
    function threeOlderLayers() {
      const repo = gardenRepo(OLDER_PHAX_JSON);
      const homePath = join(base, "phax-home");
      const paths = [
        join(repo, "phax.json"),
        join(repo, "phax.local.json"),
        join(homePath, "config.json"),
      ];
      const fake = fakeFiles({
        [paths[0] ?? ""]: OLDER_PHAX_JSON,
        [paths[1] ?? ""]: OLDER_OVERLAY,
        [paths[2] ?? ""]: OLDER_OVERLAY,
      });
      return { repo, homePath, paths, fake };
    }

    function stagedLeft(fake: ReturnType<typeof fakeFiles>, paths: readonly string[]) {
      return paths.filter((path) => fake.fs.getFile(`${path}.phax-upgrade.tmp`) !== undefined);
    }

    it("leaves every layer as it was when the second layer cannot be written", async () => {
      const { repo, homePath, paths, fake } = threeOlderLayers();
      fake.fs.failWriteAtomic(`${paths[1] ?? ""}.phax-upgrade.tmp`, "ENOSPC: no space left");

      const error = await refusalOf(repo, homePath, fake.layer);

      expect(error).toMatchObject({
        _tag: "ConfigLayerWriteFailedError",
        file: paths[1],
        rewritten: [],
        notRewritten: paths,
      });
      expect(error.message.startsWith(`${paths[1] ?? ""}: cannot be written (ENOSPC`)).toBe(true);
      expect(error.message).toContain("Rewritten: none");
      expect(error.message).toContain(`Not rewritten: ${paths.join(", ")}`);
      expect(fake.writes).toEqual([]);
      expect(fake.fs.getFile(paths[0] ?? "")).toBe(OLDER_PHAX_JSON);
      expect(fake.fs.getFile(paths[1] ?? "")).toBe(OLDER_OVERLAY);
      expect(fake.fs.getFile(paths[2] ?? "")).toBe(OLDER_OVERLAY);
      expect(stagedLeft(fake, paths)).toEqual([]);
    });

    it("names the layers rewritten and those not when the second layer cannot be replaced", async () => {
      const { repo, homePath, paths, fake } = threeOlderLayers();
      fake.fs.failRenameTo.add(paths[1] ?? "");

      const error = await refusalOf(repo, homePath, fake.layer);

      expect(error).toMatchObject({
        _tag: "ConfigLayerWriteFailedError",
        file: paths[1],
        rewritten: [paths[0]],
        notRewritten: [paths[1], paths[2]],
      });
      expect(error.message).toContain(`Rewritten: ${paths[0] ?? ""}`);
      expect(error.message).toContain(`Not rewritten: ${paths[1] ?? ""}, ${paths[2] ?? ""}`);
      expect(fake.writes).toEqual([paths[0]]);
      expect(fake.fs.getFile(paths[1] ?? "")).toBe(OLDER_OVERLAY);
      expect(fake.fs.getFile(paths[2] ?? "")).toBe(OLDER_OVERLAY);
      expect(stagedLeft(fake, paths)).toEqual([]);
    });
  });

  it("outside a project reads and stamps the home's config.json alone", async () => {
    const outside = join(base, "outside");
    mkdirSync(outside);
    const homePath = join(base, "phax-home");
    const homeConfig = join(homePath, "config.json");
    // A phax.json the upgrade must not look for: no repository holds `outside`.
    const fake = fakeFiles({
      [homeConfig]: OLDER_OVERLAY,
      [join(outside, "phax.json")]: UNREADABLE_PHAX_JSON,
    });

    const result = await Effect.runPromise(
      upgradeConfigLayers({ cwd: outside, home: testHome(homePath) }).pipe(
        Effect.provide(fake.layer),
      ),
    );

    expect(result).toEqual({
      kind: "upgraded",
      files: [{ path: homeConfig, format: "phax-user-overlay" }],
    });
    expect(fake.writes).toEqual([homeConfig]);
    expect(fake.fs.getFile(homeConfig)).toBe(
      `{\n  "$schema": ${JSON.stringify(currentSchemaUrl("phax-user-overlay"))},\n  "agent": {\n    "maxFixAttempts": 3\n  }\n}\n`,
    );
  });

  it("restamps a phax.json stamped 0.48.0 that already carries do, keeping every other byte", async () => {
    const before = `{
  "$schema": ${JSON.stringify(schemaUrl("phax-config", "0.48.0"))},
  "name": "garden",
  "beforeGate": [],
  "gateProfiles": {},
  "do": { "maxFiles": 3 }
}
`;
    const repo = gardenRepo(before);
    const homePath = join(base, "phax-home");
    const phaxJson = join(repo, "phax.json");
    const fake = fakeFiles({ [phaxJson]: before });

    const result = await Effect.runPromise(
      upgradeConfigLayers({ cwd: repo, home: testHome(homePath) }).pipe(Effect.provide(fake.layer)),
    );

    expect(result).toEqual({
      kind: "upgraded",
      files: [{ path: phaxJson, format: "phax-config" }],
    });
    expect(fake.fs.getFile(phaxJson)).toBe(
      before.replace(schemaUrl("phax-config", "0.48.0"), currentSchemaUrl("phax-config")),
    );
  });

  it("answers current, writing nothing, when no layer is in the 0.47 shape or none is present", async () => {
    const homePath = join(base, "phax-home");
    const empty = fakeFiles({});
    const none = await Effect.runPromise(
      upgradeConfigLayers({ cwd: base, home: testHome(homePath) }).pipe(
        Effect.provide(empty.layer),
      ),
    );
    expect(none).toEqual({ kind: "current", files: [] });

    const stamped = fakeFiles({
      [join(homePath, "config.json")]:
        `{ "$schema": ${JSON.stringify(currentSchemaUrl("phax-user-overlay"))} }`,
    });
    const current = await Effect.runPromise(
      upgradeConfigLayers({ cwd: base, home: testHome(homePath) }).pipe(
        Effect.provide(stamped.layer),
      ),
    );
    expect(current).toEqual({ kind: "current", files: [] });
    expect(stamped.writes).toEqual([]);
  });
});

describe("phax schema upgrade", () => {
  let originalCwd: string;
  let phaxHome: string;

  beforeEach(() => {
    originalCwd = process.cwd();
    phaxHome = join(base, "phax-home");
    mkdirSync(phaxHome);
  });

  afterEach(() => {
    process.chdir(originalCwd);
  });

  const upgrade = (argv: readonly string[] = []) =>
    phaxCall(["schema", "upgrade", ...argv], { env: { PHAX_HOME: phaxHome } });

  it("prints one Upgraded line per stamped layer, then that every layer is current", async () => {
    const repo = gardenRepo(OLDER_PHAX_JSON);
    process.chdir(repo);

    const first = await upgrade();
    expect(first.code, first.err).toBe(0);
    expect(first.outLines).toEqual([
      `Upgraded ${join(repo, "phax.json")} to ${currentSchemaUrl("phax-config")}`,
      "  • Check the upgraded configuration.",
      "    phax validate",
    ]);
    expect(readdirSync(repo).toSorted()).toEqual([".git", "phax.json"]);

    const second = await upgrade();
    expect(second.code, second.err).toBe(0);
    expect(second.outLines).toEqual(["Every configuration layer is current"]);
  });

  it("answers the rewritten layers and their written-file records under --json", async () => {
    const repo = gardenRepo(OLDER_PHAX_JSON);
    writeFileSync(join(phaxHome, "config.json"), OLDER_OVERLAY);
    process.chdir(repo);

    const result = await upgrade(["--json"]);
    expect(result.code, result.err).toBe(0);
    expect(JSON.parse(result.out)).toEqual({
      kind: "upgraded",
      files: [
        { path: join(repo, "phax.json"), format: "phax-config" },
        { path: join(phaxHome, "config.json"), format: "phax-user-overlay" },
      ],
      written: [
        expect.objectContaining({ path: "phax.json", format: currentSchemaUrl("phax-config") }),
        expect.objectContaining({
          path: join(phaxHome, "config.json"),
          format: currentSchemaUrl("phax-user-overlay"),
        }),
      ],
      next: declaredSteps("schema upgrade", { upgraded: true }),
    });
  });

  // A phax.json with no `version` is not in the 0.47 shape, so neither command sends the user to
  // the other: both name the `$schema` to add, and once it is added the configuration loads.
  it.each([
    { name: "no $schema", stamp: {} },
    { name: "a local $schema", stamp: { $schema: "./phax.schema.json" } },
  ])(
    "a phax.json with $name and no version: validate and upgrade both name the stamp to add, never a loop",
    async ({ stamp }) => {
      const rest = {
        name: "garden",
        beforeGate: [],
        gateProfiles: {
          standard: {
            protectedPaths: [],
            beforeGate: [],
            steps: [{ command: "true", surface: "local", firing: "every-phase" }],
          },
        },
      };
      const text = `${JSON.stringify({ ...stamp, ...rest }, null, 2)}\n`;
      const repo = gardenRepo(text);
      process.chdir(repo);
      const add = `add "$schema": "${currentSchemaUrl("phax-config")}"`;

      const validate = await phaxCall(["validate"], { env: { PHAX_HOME: phaxHome } });
      expect(validate.code).toBe(2);
      expect(validate.err).toContain(join(repo, "phax.json"));
      expect(validate.err).toContain(add);
      expect(validate.err).not.toContain("phax schema upgrade");

      const upgraded = await upgrade();
      expect(upgraded.code).toBe(2);
      expect(upgraded.err).toContain(add);
      expect(upgraded.err).not.toContain("phax schema upgrade");
      expect(readFileSync(join(repo, "phax.json"), "utf8")).toBe(text);

      writeFileSync(
        join(repo, "phax.json"),
        JSON.stringify({ $schema: currentSchemaUrl("phax-config"), ...rest }),
      );
      const fixed = await phaxCall(["validate"], { env: { PHAX_HOME: phaxHome } });
      expect(fixed.code, fixed.err).toBe(0);
    },
  );

  it("exits 1 when a layer cannot be written, naming the layers rewritten and not under --json", async () => {
    const repo = gardenRepo(OLDER_PHAX_JSON);
    writeFileSync(join(phaxHome, "config.json"), OLDER_OVERLAY);
    process.chdir(repo);
    // The home folder takes no new file, so the home layer's stamped text cannot be staged.
    chmodSync(phaxHome, 0o555);
    try {
      const result = await upgrade(["--json"]);
      expect(result.code).toBe(1);
      const errorLine = result.err.trim().split("\n").at(-1) ?? "";
      expect(JSON.parse(errorLine)).toMatchObject({
        kind: "error",
        error: "ConfigLayerWriteFailedError",
        exit: 1,
        fields: {
          file: join(phaxHome, "config.json"),
          rewritten: [],
          notRewritten: [join(repo, "phax.json"), join(phaxHome, "config.json")],
        },
      });
    } finally {
      chmodSync(phaxHome, 0o755);
    }
    expect(readFileSync(join(repo, "phax.json"), "utf8")).toBe(OLDER_PHAX_JSON);
    expect(readFileSync(join(phaxHome, "config.json"), "utf8")).toBe(OLDER_OVERLAY);
    expect(readdirSync(repo).toSorted()).toEqual([".git", "phax.json"]);
  });

  it("exits 2 naming the file when a layer is refused, leaving every layer as it was", async () => {
    const repo = gardenRepo(UNREADABLE_PHAX_JSON);
    writeFileSync(join(phaxHome, "config.json"), OLDER_OVERLAY);
    process.chdir(repo);

    const result = await upgrade();
    expect(result.code).toBe(2);
    expect(result.err).toContain(join(repo, "phax.json"));
    expect(readFileSync(join(repo, "phax.json"), "utf8")).toBe(UNREADABLE_PHAX_JSON);
    expect(readFileSync(join(phaxHome, "config.json"), "utf8")).toBe(OLDER_OVERLAY);
  });
});
